/** All forms use the same validation and delivery pipeline. */
import { NextResponse } from "next/server";
import { parseSubmission, HONEYPOT_FIELD } from "@/lib/forms";
import { verifyFormToken, isTokenConfigured } from "@/lib/formToken";
import { assessSubmission } from "@/lib/spam";
import { practice } from "@/lib/content";
import { isEmailConfigured } from "@/lib/email/send";
import { deliver } from "@/lib/deliver";

export const runtime = "nodejs";
// Nothing about a submission is cacheable or knowable ahead of time.
export const dynamic = "force-dynamic";

/**
 * A coarse throttle. Serverless instances do not share memory, so this is a
 * speed bump for naive floods rather than a real limiter. It is worth having
 * anyway: it costs nothing and it stops one script from burning the sending
 * quota in a loop. The honeypot does the heavier lifting.
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);

  // Keep the map from growing without bound on a long lived instance.
  if (hits.size > 500) {
    for (const [k, times] of hits) {
      if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
    }
  }

  return recent.length > MAX_PER_WINDOW;
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

/**
 * One honest answer for every block, and a log line naming the actual reason.
 *
 * The visitor is told plainly that it did not go through and is given the
 * phone number, so a wrongly blocked person has a way through. The specific
 * reason stays in the log: a bot that learns which check it tripped simply
 * comes back in a different shape.
 */
function reject(reason: string, retry = false) {
  console.warn("[submit] rejected:", reason);
  return NextResponse.json(
    {
      ok: false,
      error: `We could not accept that message. Please call the office on ${practice.phone} during office hours.`,
      // Set only where a second attempt can honestly succeed. See the token
      // check below for the one case that qualifies.
      ...(retry ? { retry: true } : {}),
    },
    { status: 400 },
  );
}

const GENERIC_FAILURE =
  "We could not confirm delivery. Please call the office during office hours before trying again.";

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return new Response("This form requires JavaScript. Please call " + practice.phone + " during office hours.", {
      status: 415, headers: { "Cache-Control": "no-store" },
    });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "We could not read that submission." },
      { status: 400 },
    );
  }

  /*
   * The honeypot rejects again.
   *
   * It briefly only flagged, because its field was named "company" and browser
   * autofill was filling it, so blocking on it threw away real enquiries. The
   * field is now named and labelled so that nothing can recognise it, which
   * makes a filled honeypot a genuine bot signal once more. Flagging alone was
   * never a stable answer: it delivered every bot straight to the practice.
   */
  const honeypot = (body as Record<string, unknown>)?.[HONEYPOT_FIELD];
  if (typeof honeypot === "string" && honeypot.trim() !== "") {
    return reject("honeypot");
  }

  /*
   * The form token proves the page was actually loaded. A script that POSTs
   * straight at this endpoint has no token and cannot forge one. If the secret
   * is missing the check is skipped rather than failing closed, because a
   * configuration slip must never cost a patient.
   */
  if (isTokenConfigured()) {
    const verdict = verifyFormToken((body as Record<string, unknown>)?.formToken);
    /*
     * An expired token is the one rejection worth telling the browser about.
     * It is correctly signed, so it can only have come from a page this
     * server rendered: a form left open on a desk past the four hour window,
     * not a forgery. Saying "ask for a fresh one and send it again" therefore
     * gives a script nothing it did not already have, and it stops a real
     * enquiry being thrown away for the sin of being typed slowly. Every
     * other verdict stays silent, because every other verdict means the token
     * was absent, malformed or forged.
     */
    if (verdict !== "ok") return reject(`token:${verdict}`, verdict === "expired");
  } else {
    console.error("[submit] FORM_TOKEN_SECRET is not set, token check skipped");
  }

  if (rateLimited(clientKey(request))) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "That is a few messages in quick succession. Please give it a minute, or call the office.",
      },
      { status: 429 },
    );
  }

  const parsed = parseSubmission(body);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  }
  const data = parsed.data;

  const assessment = assessSubmission(data);
  if (assessment.reject) {
    return reject(`content:${assessment.reasons.join("|")}`);
  }

  if (!isEmailConfigured()) {
    console.error("[submit] RESEND_API_KEY is missing, submission not sent");
    return NextResponse.json({ ok: false, error: GENERIC_FAILURE }, { status: 500 });
  }

  const result = await deliver(data, (body as Record<string, unknown>).submissionId);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: GENERIC_FAILURE }, { status: 502 });
  }
  return NextResponse.json(result, { status: result.crmAccepted ? 200 : 202 });
}
