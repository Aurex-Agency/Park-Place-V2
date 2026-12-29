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

/**
 * Google supplies separate display and dial strings. Keep the real office
 * line in the HTML and leave it alone unless both callback values agree.
 * A literal "Call" link still needs its dial target changed on mobile.
 */
export function registerWebsiteCalls(office: { phone: string; phoneHref: string }) {
  const tag = (window as Window & { gtag?: Gtag }).gtag;
  if (!tag) return;
  let active = true;
  let observer: MutationObserver | undefined;
  let last = { display: office.phone, href: office.phoneHref };

  function replaceNumber(formatted: string, dial: string) {
    if (!active || typeof formatted !== "string" || typeof dial !== "string") return;
    if (!/^\+?1?\d{10}$/.test(dial) || !/^[+()0-9 .-]{10,25}$/.test(formatted)) return;
    const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (digits(formatted) !== digits(dial)) return;
    const href = "tel:+1" + digits(dial);

    function updateLinks() {
      document.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]').forEach((link) => {
        const current = link.getAttribute("href");
        if (current !== office.phoneHref && current !== last.href) return;
        const previous = current === office.phoneHref ? office.phone : last.display;
        const text = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          if (node.nodeValue?.includes(previous)) {
            node.nodeValue = node.nodeValue.replaceAll(previous, formatted);
          }
        }
        const label = link.getAttribute("aria-label");
        if (label?.includes(previous)) link.setAttribute("aria-label", label.replaceAll(previous, formatted));
        if (current !== href) link.setAttribute("href", href);
      });
      last = { display: formatted, href };
    }

    observer?.disconnect();
    updateLinks();
    // App Router adds new links without loading a new document.
    observer = new MutationObserver((changes) => {
      if (changes.some(change => change.addedNodes.length)) updateLinks();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  try {
    tag("config", GOOGLE_ADS_ID + "/" + GOOGLE_ADS_PHONE_LABEL, {
      phone_conversion_number: office.phone,
      phone_conversion_callback: replaceNumber,
    });
  } catch {
    // A blocked tag must not disable the normal dialer or click listener.
  }
  return () => {
    active = false;
    observer?.disconnect();
  };
}
