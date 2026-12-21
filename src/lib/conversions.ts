/**
 * Telling Google Ads that an enquiry was made.
 *
 * Google Ads needs its own conversion event or the campaigns cannot be judged
 * on cost per lead. GA4 and Vercel Analytics are told separately by useSubmit.
 *
 * The identifiers are not secret. They are visible in the page source of any
 * site that advertises, which is why they sit here rather than in an
 * environment variable. They belong to the Park Place Dental Google Ads
 * account and its "PPD | Website lead submitted" and "PPD | Calls from
 * website | 60s" conversion actions.
 */
export const GOOGLE_ADS_ID = "AW-18531628678";
export const GOOGLE_ADS_LEAD_LABEL = "V7DJCK_nrbodEIbtyIRF";
export const GOOGLE_ADS_PHONE_LABEL = "_3niCNTbtrodEIbtyIRF";

type Gtag = (...args: unknown[]) => void;

/**
 * Reports one lead to Google Ads, and nothing about the person.
 *
 * Called from exactly one place, useSubmit, and only after the server has
 * accepted a new-patient enquiry with Google attribution and CRM acceptance.
 * An earlier version was also called from the landing
 * page form, which counted every landing page lead twice and would have made
 * the campaigns look twice as effective as they are.
 *
 * The transaction ID is the random ID of this attempt. Google drops a second
 * conversion that carries the same one, so a retry or a double press cannot
 * inflate the count either.
 */
export function reportAdsConversion(transactionId: string): void {
  try {
    const gtag = (window as unknown as { gtag?: Gtag }).gtag;
    gtag?.("event", "conversion", {
      send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_LEAD_LABEL}`,
      transaction_id: transactionId,
    });
  } catch {
    // Measurement must never be the reason an enquiry fails.
  }
}
