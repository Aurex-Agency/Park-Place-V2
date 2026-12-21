import { createHash, randomUUID } from "node:crypto";
import type { Submission } from "@/lib/forms";
import { noticeEmail, confirmationEmail } from "@/lib/email/templates";
import { sendEmail, CONTACT_TO } from "@/lib/email/send";
import { sendToGhl } from "@/lib/ghl";

type Result =
  | { ok: false }
  | { ok: true; confirmed: boolean; crmAccepted: boolean; newPatientLead: boolean; adsEligible: boolean; ref: string };

// Coalesce in-flight requests and recent retries in this worker. Cache only
// opaque references and flags. Resend keys protect mail across cold starts.
const recent = new Map<string, { until: number; result: Promise<Result> }>();
const RETENTION = 4 * 60 * 60 * 1000;

export async function deliver(data: Submission, requestedId: unknown): Promise<Result> {
  const attempt = typeof requestedId === "string" && /^[a-f0-9-]{36}$/i.test(requestedId)
    ? requestedId : randomUUID();
  const id = createHash("sha256").update(JSON.stringify({
    ...data, attempt, attribution: undefined,
    smsConsent: { ...data.smsConsent, recordedAt: undefined },
  })).digest("hex");

  const now = Date.now();
  for (const [key, entry] of recent) {
    if (entry.until <= now) recent.delete(key);
  }
  const previous = recent.get(id);
  if (previous) return previous.result;
  const oldest = recent.keys().next().value;
  if (recent.size >= 2000 && oldest) recent.delete(oldest);
  const result = deliverOnce(data, id);
  recent.set(id, { until: now + RETENTION, result });
  try {
    const outcome = await result;
    if (!outcome.ok) recent.delete(id);
    return outcome;
  } catch (error) {
    recent.delete(id);
    throw error;
  }
}

async function flagForReview(id: string, reason: string) {
  // Match this reference against the practice notice and the GHL note before
  // doing anything manually. No patient data in the alert or server logs.
  console.error("[submit] reconciliation required", id, reason);
  const text = `Find website request ${id} in the practice inbox. Check the same submission ID in GoHighLevel before entering a missing enquiry. Follow up directly if needed. Check text permission before texting.`;
  const alert = await sendEmail({
    to: CONTACT_TO, subject: `Check website intake ${id.slice(0, 12)}`,
    text, html: `<p>${text}</p>`, idempotencyKey: `review/${id}`,
  });
  if (!alert.ok) console.error("[submit] review alert failed", id);
}

async function deliverOnce(data: Submission, id: string): Promise<Result> {
  const notice = await sendEmail({
    ...noticeEmail(data, id), to: CONTACT_TO, replyTo: data.email,
    idempotencyKey: `notice/${id}`,
  });
  if (!notice.ok) {
    console.error("[submit] notice not confirmed", id, notice.error);
    // A different worker can receive a retry with a new consent timestamp.
    // A provider key conflict must never lead to a second webhook or a sale.
    if (notice.uncertain) await flagForReview(id, notice.error);
    return { ok: false };
  }

  const crm = await sendToGhl(data, id);
  if (!crm.ok) await flagForReview(id, crm.error);
  const receipt = data.email ? await sendEmail({
    ...confirmationEmail(data), to: data.email, replyTo: CONTACT_TO,
    idempotencyKey: `receipt/${id}`,
  }) : null;
  if (receipt && !receipt.ok) console.error("[submit] receipt not confirmed", id);

  const newPatientLead = crm.ok && data.kind !== "contact" && data.newPatient === "Yes";
  const a = data.attribution;
  const google = Boolean(a?.gclid || a?.gbraid || a?.wbraid ||
    (a?.utm_source?.toLowerCase() === "google" && /^(cpc|ppc|paid)/i.test(a.utm_medium ?? "")));
  console.info("[submit] practice notice accepted", id, "crmAccepted", crm.ok);
  return {
    ok: true, confirmed: receipt?.ok === true, crmAccepted: crm.ok,
    newPatientLead, adsEligible: newPatientLead && google, ref: notice.id,
  };
}
