/**
 * Which advertisement, if any, brought this visitor to the site.
 *
 * An ad click arrives with identifiers in the address: a click ID from Google
 * or Meta, and the campaign tags the ad was set up with. They are read once on
 * arrival and kept in the visitor's own browser, so that an enquiry sent three
 * pages or three weeks later can still be credited to the ad that earned it.
 *
 * Two rules govern everything here.
 *
 * Only the names on the list below are ever read. Nothing else in an address
 * is kept, however it is spelled, so a name, an email address or anything a
 * person typed cannot travel this way.
 *
 * Nothing is trusted because the browser said it. The server runs the same
 * `sanitizeAttribution` on what it receives, since anyone can post anything.
 */

/** One per ad click. Google's three, and Meta's. */
const CLICK_ID_KEYS = ["gclid", "gbraid", "wbraid", "fbclid"] as const;

/** Campaign tags. Words chosen by whoever built the ad. */
const TAG_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

/** Numeric identifiers from the ad platform: Google's two, then Meta's. */
const PLATFORM_ID_KEYS = ["campaign_id", "adgroup_id", "adset_id", "ad_id"] as const;

export const ATTRIBUTION_PARAM_KEYS = [
  ...CLICK_ID_KEYS,
  ...TAG_KEYS,
  ...PLATFORM_ID_KEYS,
] as const;

export type AttributionParam = (typeof ATTRIBUTION_PARAM_KEYS)[number];

export type AdAttribution = Partial<Record<AttributionParam | "landing_page", string>>;

/*
 * What each kind of value may contain.
 *
 * Click IDs and platform IDs are machine made, so the pattern is tight. Meta's
 * click ID is the long one, which is why the limit is generous.
 *
 * Campaign tags are typed by a person and often carry the campaign's own name,
 * spaces and all ("PPD | Core | Search"), so they are allowed ordinary
 * punctuation. No "@", so an email address can never be a tag, and no control
 * characters, quotes or angle brackets.
 */
const CLICK_ID = /^[A-Za-z0-9_.~-]{1,500}$/;
const PLATFORM_ID = /^[A-Za-z0-9_.-]{1,64}$/;
const TAG = /^[\p{L}\p{N} _.~|+:,()/&'-]{1,150}$/u;
/** A path on this site, without the query string. */
const PATH = /^\/[A-Za-z0-9/_-]{0,200}$/;

function clean(key: string, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if ((CLICK_ID_KEYS as readonly string[]).includes(key)) return CLICK_ID.test(value) ? value : null;
  if ((PLATFORM_ID_KEYS as readonly string[]).includes(key)) return PLATFORM_ID.test(value) ? value : null;
  if ((TAG_KEYS as readonly string[]).includes(key)) return TAG.test(value) ? value : null;
  if (key === "landing_page") return PATH.test(value) ? value : null;
  return null;
}

/** Keeps the listed keys with well formed values and drops everything else. */
export function sanitizeAttribution(value: unknown): AdAttribution {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const result: AdAttribution = {};
  for (const key of [...ATTRIBUTION_PARAM_KEYS, "landing_page"] as const) {
    const cleaned = clean(key, source[key]);
    if (cleaned) result[key] = cleaned;
  }
  return result;
}

/** True when the visitor arrived from something that identifies an ad. */
function hasAdParams(attribution: AdAttribution): boolean {
  return ATTRIBUTION_PARAM_KEYS.some((key) => attribution[key]);
}

/**
 * An ad click is remembered for ninety days, which is the window Google Ads
 * itself uses to credit a click. It lives in this browser only.
 */
const AD_KEY = "ppd_ad_attribution";
const AD_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** The first page of an ordinary visit, kept until the tab is closed. */
const VISIT_KEY = "ppd_landing_page";

type StoredAd = { at: number; attribution: AdAttribution };

function readAd(): AdAttribution | null {
  try {
    const stored = JSON.parse(localStorage.getItem(AD_KEY) || "null") as StoredAd | null;
    if (!stored || typeof stored.at !== "number") return null;
    if (Date.now() - stored.at > AD_TTL_MS) {
      localStorage.removeItem(AD_KEY);
      return null;
    }
    const attribution = sanitizeAttribution(stored.attribution);
    return hasAdParams(attribution) ? attribution : null;
  } catch {
    return null;
  }
}

/**
 * Reads the address for ad identifiers, remembers them, and returns what is
 * known about this visitor's arrival.
 *
 * It runs on every page view and again at the moment a form is sent. A newer
 * ad click replaces an older one, so the lead is credited to the ad the person
 * most recently responded to. A visit with no ad behind it never erases one.
 *
 * Private windows and locked down browsers refuse storage. That must cost
 * nothing but the attribution, so every failure here ends in an empty answer
 * and the form carries on.
 */
export function captureAttribution(): AdAttribution {
  try {
    const path = sanitizeAttribution({ landing_page: window.location.pathname }).landing_page;
    const arrived = sanitizeAttribution(
      Object.fromEntries(new URLSearchParams(window.location.search)),
    );

    if (hasAdParams(arrived)) {
      const attribution: AdAttribution = { ...arrived, ...(path ? { landing_page: path } : {}) };
      try {
        localStorage.setItem(AD_KEY, JSON.stringify({ at: Date.now(), attribution } satisfies StoredAd));
      } catch {
        // Still returned for this page, which covers a form sent straight away.
      }
      return attribution;
    }

    const remembered = readAd();
    if (remembered) return remembered;

    /* No ad behind this visit. The page the person first landed on is still
       worth knowing, so it is kept for the length of the visit. */
    let landing: string | undefined;
    try {
      landing = sanitizeAttribution({ landing_page: sessionStorage.getItem(VISIT_KEY) }).landing_page;
      if (!landing && path) {
        sessionStorage.setItem(VISIT_KEY, path);
        landing = path;
      }
    } catch {
      landing = path;
    }
    return landing ? { landing_page: landing } : {};
  } catch {
    return {};
  }
}
