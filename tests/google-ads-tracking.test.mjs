import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, URLSearchParams, Date, ...globals });
  return exports;
}

function storage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

/** A browser with an address, and the two kinds of storage. */
function browser(pathname, search = '') {
  const window = { location: { pathname, search } };
  const localStorage = storage();
  const sessionStorage = storage();
  const api = load('src/lib/adAttribution.ts', { window, localStorage, sessionStorage });
  return { window, localStorage, sessionStorage, ...api };
}

test('Ads lead event contains only destination and stable deduplication ID', () => {
  const events = [];
  const { reportAdsConversion } = load('src/lib/conversions.ts', { window: { gtag: (...args) => events.push(args) } });
  reportAdsConversion('test-submission-id');
  assert.equal(events.length, 1);
  assert.equal(events[0][1], 'conversion');
  assert.equal(events[0][2].send_to, 'AW-18531628678/V7DJCK_nrbodEIbtyIRF');
  assert.equal(events[0][2].transaction_id, 'test-submission-id');
  assert.deepEqual(Object.keys(events[0][2]).sort(), ['send_to', 'transaction_id']);
});

test('blocked Ads cannot prevent submission success', () => {
  assert.doesNotThrow(() => load('src/lib/conversions.ts', { window: { gtag: () => { throw Error('blocked'); } } }).reportAdsConversion('id'));
  assert.doesNotThrow(() => load('src/lib/conversions.ts', { window: {} }).reportAdsConversion('id'));
});

test('a lead is reported to Google Ads from one place only', () => {
  const callers = [];
  for (const file of ['src/components/page/useSubmit.ts', 'src/components/campaign/CampaignForm.tsx', 'src/components/page/AppointmentForm.tsx', 'src/components/page/ContactForm.tsx', 'src/components/campaign/Confirmation.tsx']) {
    const calls = readFileSync(file, 'utf8').match(/reportAdsConversion\(/g) ?? [];
    if (calls.length) callers.push([file, calls.length]);
  }
  assert.deepEqual(callers, [['src/components/page/useSubmit.ts', 1]]);
});

test('Google and Meta click IDs, campaign tags and the landing page are captured on arrival', () => {
  const google = browser('/implants', '?gclid=abc-123&gbraid=gb1&wbraid=wb1&utm_source=google&utm_medium=cpc&utm_campaign=ppd_core&utm_term=dental+implants&utm_content=718&campaign_id=24475705847&adgroup_id=99');
  assert.deepEqual({ ...google.captureAttribution() }, {
    gclid: 'abc-123', gbraid: 'gb1', wbraid: 'wb1',
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'ppd_core', utm_term: 'dental implants', utm_content: '718',
    campaign_id: '24475705847', adgroup_id: '99', landing_page: '/implants',
  });
  const meta = browser('/smile-makeover', '?fbclid=IwAR0_x-Y&utm_source=facebook&utm_campaign=PPD%20%7C%20Smile&adset_id=12&ad_id=34');
  assert.deepEqual({ ...meta.captureAttribution() }, {
    fbclid: 'IwAR0_x-Y', utm_source: 'facebook', utm_campaign: 'PPD | Smile', adset_id: '12', ad_id: '34', landing_page: '/smile-makeover',
  });
});

test('attribution survives navigation and a later visit, and expires after ninety days', () => {
  const b = browser('/new-patient-offer', '?gclid=abc-123&utm_campaign=ppd_core&email=patient%40example.com');
  assert.equal(b.captureAttribution().gclid, 'abc-123');
  // On to the booking page: the address no longer carries anything.
  b.window.location.pathname = '/book-an-appointment'; b.window.location.search = '';
  const later = b.captureAttribution();
  assert.equal(later.utm_campaign, 'ppd_core');
  assert.equal(later.landing_page, '/new-patient-offer');
  assert.equal(later.email, undefined);
  // A new tab days later starts a new session and still knows the ad.
  b.sessionStorage.map.clear();
  assert.equal(b.captureAttribution().gclid, 'abc-123');
  // Ninety one days on, it is forgotten.
  const stored = JSON.parse(b.localStorage.map.get('ppd_ad_attribution'));
  b.localStorage.map.set('ppd_ad_attribution', JSON.stringify({ ...stored, at: Date.now() - 91 * 24 * 60 * 60 * 1000 }));
  assert.deepEqual({ ...b.captureAttribution() }, { landing_page: '/book-an-appointment' });
  assert.equal(b.localStorage.map.has('ppd_ad_attribution'), false);
});

test('a newer ad click replaces an older one, and an untagged visit never erases one', () => {
  const b = browser('/implants', '?gclid=first');
  b.captureAttribution();
  b.window.location.pathname = '/'; b.window.location.search = '';
  assert.equal(b.captureAttribution().gclid, 'first');
  b.window.location.pathname = '/emergency'; b.window.location.search = '?fbclid=second&utm_source=facebook';
  const latest = b.captureAttribution();
  assert.equal(latest.gclid, undefined);
  assert.equal(latest.fbclid, 'second');
  assert.equal(latest.landing_page, '/emergency');
});

test('a visit with no ad behind it still reports the page it landed on', () => {
  const b = browser('/patient-resources/blog', '');
  assert.deepEqual({ ...b.captureAttribution() }, { landing_page: '/patient-resources/blog' });
  b.window.location.pathname = '/contact-us';
  assert.deepEqual({ ...b.captureAttribution() }, { landing_page: '/patient-resources/blog' });
  assert.equal(b.localStorage.map.size, 0);
});

test('storage that refuses to work costs the attribution and nothing else', () => {
  const broken = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); }, removeItem() { throw Error('denied'); } };
  const window = { location: { pathname: '/implants', search: '?gclid=abc' } };
  const { captureAttribution } = load('src/lib/adAttribution.ts', { window, localStorage: broken, sessionStorage: broken });
  assert.equal(captureAttribution().gclid, 'abc');
  window.location.search = '';
  assert.deepEqual({ ...captureAttribution() }, { landing_page: '/implants' });
  assert.deepEqual({ ...load('src/lib/adAttribution.ts', {}).captureAttribution() }, {});
});

test('only listed identifiers with well formed values are kept', () => {
  const { sanitizeAttribution } = load('src/lib/adAttribution.ts');
  assert.deepEqual(Object.keys(sanitizeAttribution({
    gclid: 'a'.repeat(501), fbclid: 'has space', utm_source: 'bad\nvalue', utm_campaign: 'patient@example.com',
    utm_content: '<script>', campaign_id: '12 34', landing_page: 'https://evil.example/x', name: 'patient', phone: '6625550100',
  })), []);
  assert.deepEqual({ ...sanitizeAttribution({ landing_page: '/implants?gclid=1' }) }, {});
  assert.deepEqual({ ...sanitizeAttribution({ fbclid: 'IwAR' + 'x'.repeat(300), landing_page: '/' }) }, { fbclid: 'IwAR' + 'x'.repeat(300), landing_page: '/' });
  for (const junk of [null, undefined, 'gclid=abc', 42, []]) assert.deepEqual({ ...sanitizeAttribution(junk) }, {});
});
