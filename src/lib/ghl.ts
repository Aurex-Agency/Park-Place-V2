import { describe, type Submission } from "@/lib/forms";
import { ATTRIBUTION_PARAM_KEYS, type AdAttribution } from "@/lib/adAttribution";
import { smsConsentRows } from "@/lib/smsConsent";

export const OFFICE_TIMEZONE = "America/Chicago";

/** Evaluate the submission instant, not the later workflow execution time. */
export function officeStatus(at: Date): "open" | "closed" {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OFFICE_TIMEZONE,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const day = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return ["Mon", "Tue", "Wed", "Thu"].includes(day ?? "") && hour >= 9 && hour < 17
    ? "open" : "closed";
}

/**
 * What GHL is given when a value is absent.
 *
 * A webhook that simply omits a key leaves the contact's previous value in
 * place, so a repeat enquiry with no ad behind it would inherit the last
 * enquiry's campaign. Saying "not_provided" out loud overwrites it. It is a
 * marker for reports only and must never be used as a click ID.
 */
const MISSING = "not_provided";

const META_SOURCES = ["facebook", "fb", "instagram", "ig", "meta"];

/** Which ad platform the lead came from, so a workflow can branch on one value. */
function adPlatform(attribution: AdAttribution): "google" | "meta" | "other" | "none" {
  const source = attribution.utm_source?.toLowerCase() ?? "";
  if (attribution.gclid || attribution.gbraid || attribution.wbraid) return "google";
  if (attribution.fbclid || META_SOURCES.includes(source)) return "meta";
  if (source === "google" && /^(cpc|ppc|paid)/.test(attribution.utm_medium?.toLowerCase() ?? "")) return "google";
  return ATTRIBUTION_PARAM_KEYS.some((key) => attribution[key]) ? "other" : "none";
}

/**
 * The campaign form questions that say how to reach someone. These are safe
 * to pass on. Every other answer describes a dental problem and is not.
 */
const REACHABILITY_ANSWERS: Record<string, string> = {
  contactPreference: "contact_preference",
  reachTime: "reach_time",
};

/**
 * Everything GHL receives about an enquiry.
 *
 * Contact details, where the lead came from, and the text message choices.
 * That is the whole list, and it is deliberate.
 *
 * What a person writes about their teeth is health information. The message,
 * the reason for a visit, the notes and the answers about symptoms all stay in
 * the email to the front desk and never reach the CRM. This object is built
 * field by field for that reason, rather than from the description the emails
 * use, so that a field added to a form later cannot leak into GHL by default.
 */
export function webhookPayload(data: Submission, submissionId: string) {
  const [firstName, ...lastName] = data.name.split(/\s+/);
  const digits = data.phone.replace(/\D/g, "");
  const phone = digits.length === 10 ? `+1${digits}`
    : digits.length === 11 && digits.startsWith("1") ? `+${digits}`
    : data.phone.startsWith("+") ? `+${digits}` : data.phone;

  const attribution = data.attribution ?? {};
  const formPage = data.smsConsent.source;
  const landingPage = attribution.landing_page ?? formPage;
  const platform = adPlatform(attribution);

  const reachability: Record<string, string> = {};
  if (data.kind === "campaign") {
    for (const answer of data.answers) {
      const key = REACHABILITY_ANSWERS[answer.name];
      if (key) reachability[key] = answer.value;
    }
  }

  const reporting: Record<string, string> = {};
  for (const key of ATTRIBUTION_PARAM_KEYS) {
    reporting[`reporting_${key}`] = attribution[key] || MISSING;
  }

  return {
    first_name: firstName,
    last_name: lastName.join(" "),
    email: data.email,
    ...(phone ? { phone } : {}),
    form_source: data.kind,
    form_page: formPage,
    campaign_page: data.kind === "campaign" ? data.campaign : "",
    landing_page: landingPage,
    ad_platform: platform,
    // The raw identifiers, present only when the visitor arrived with them.
    // A click ID sent back to an ad platform must come from one of these.
    ...Object.fromEntries(ATTRIBUTION_PARAM_KEYS.flatMap((key) => attribution[key] ? [[key, attribution[key]]] : [])),
    attribution_source: attribution.utm_source
      || (platform === "google" ? "google" : platform === "meta" ? "facebook" : "website_unattributed"),
    ...reporting,
    ...reachability,
    submission_id: submissionId,
    submitted_at: data.smsConsent.recordedAt,
    office_status: officeStatus(new Date(data.smsConsent.recordedAt)),
    office_timezone: OFFICE_TIMEZONE,
    // Each choice is its own value, so a workflow can check it. A note cannot
    // be checked.
    sms_informational_consent: data.smsConsent.informational ? "yes" : "no",
    sms_marketing_consent: data.smsConsent.marketing ? "yes" : "no",
    consent_version: data.smsConsent.version,
    consent_source: data.smsConsent.source,
    consent_recorded_at: data.smsConsent.recordedAt,
    // Saved on the contact as a note. Source and consent evidence only.
    submission_summary: [
      describe(data).title,
      `Submission ID: ${submissionId}`,
      `Form page: ${formPage}`,
      `Landing page: ${landingPage}`,
      ...ATTRIBUTION_PARAM_KEYS.flatMap((key) => attribution[key] ? [`Ad attribution ${key}: ${attribution[key]}`] : []),
      ...smsConsentRows(data.smsConsent).map(([label, value]) => `${label}: ${value}`),
      "The enquiry itself was emailed to the front desk.",
    ].join("\n"),
  };
}

/**
 * Every form reaches GHL, even when neither SMS checkbox is checked.
 *
 * The contact form has its own webhook. The appointment form and the five
 * landing pages share the other, because both are a request to be booked and
 * GHL handles them as one kind of lead. `form_source` and `campaign_page` in
 * the payload say which form it was.
 */
export async function sendToGhl(data: Submission, submissionId: string): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const url = data.kind === "contact"
    ? process.env.GHL_CONTACT_WEBHOOK_URL : process.env.GHL_APPOINTMENT_WEBHOOK_URL;
  if (!url) return { ok: false, error: `Missing ${data.kind} webhook configuration` };
  try {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.hostname !== "services.leadconnectorhq.com") {
      return { ok: false, error: "Invalid GHL webhook host" };
    }
    const response = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(webhookPayload(data, submissionId)),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    if (!response.ok) return { ok: false, error: `GHL HTTP ${response.status}` };
    return { ok: true };
  } catch {
    // Never log the webhook URL or patient data. Do not blindly retry an
    // ambiguous delivery: GHL may have accepted it before the timeout.
    return { ok: false, error: "GHL network error or timeout" };
  }
}
