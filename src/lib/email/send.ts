/**
 * A very small Resend client.
 *
 * This is one HTTP POST, so it is written as one HTTP POST rather than pulling
 * in the SDK. Nothing here has to be kept in step with a package version, and
 * it runs unchanged on any runtime that has fetch.
 *
 * Configuration, all server side. Only the key is required:
 *   RESEND_API_KEY      the sending key from the Resend dashboard
 *   CONTACT_TO_EMAIL    where submissions land, defaults to the practice inbox
 *   CONTACT_FROM_EMAIL  the verified sender, defaults to the team subdomain
 */
import { practice } from "@/lib/content";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/*
 * `||` rather than `??`, deliberately. A variable that exists but is empty is
 * the likelier mistake here: a dashboard field saved blank, or a value cleared
 * while rotating a key. `??` treats that empty string as a considered choice,
 * hands it to Resend as the destination, and every enquiry from that moment
 * fails. Falling back on any falsy value means the worst case is mail going to
 * the practice's own address, which is where it was going anyway.
 */
export const CONTACT_TO = process.env.CONTACT_TO_EMAIL || practice.email;

export const CONTACT_FROM =
  process.env.CONTACT_FROM_EMAIL ||
  "Park Place Dental <support@team.parkplacedentist.com>";

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; error: string; uncertain?: boolean };

export type Email = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey: string;
};

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export async function sendEmail(email: Email): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set" };

  const post = () => fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      "Idempotency-Key": email.idempotencyKey,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: CONTACT_FROM,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.replyTo ? { reply_to: [email.replyTo] } : {}),
    }),
    // A visitor is staring at a spinner. Give up rather than hang.
    signal: AbortSignal.timeout(10_000),
  });
  let response: Response;
  try {
    // The same payload and provider key make one transport retry safe.
    response = await post().catch(() => post());
  } catch {
    return {
      ok: false,
      error: "Resend network error", uncertain: true,
    };
  }

  const payload = (await response.json().catch(() => null)) as
    | { id?: string; message?: string; name?: string }
    | null;

  if (!response.ok) {
    return {
      ok: false,
      error: "Resend HTTP " + response.status,
      uncertain: response.status === 409 || response.status >= 500,
    };
  }

  if (typeof payload?.id !== "string" || !payload.id) {
    return { ok: false, error: "Missing Resend receipt", uncertain: true };
  }
  return { ok: true, id: payload.id };
}
