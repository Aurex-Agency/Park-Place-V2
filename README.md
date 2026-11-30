# Park Place Dental

Website for Park Place Dental, 403 N 3rd St, Booneville, Mississippi.

Production domain: **parkplacedentist.com**. The practice's previous site is at
parkplace-dental.com, which is where the approved copy was ported from.

Next.js 16 (App Router), React 19, Tailwind v4, and Motion.

## Getting started

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run check:copy` | Fails if an em dash reaches the copy |
| `npm run check` | Copy check, then TypeScript, then lint |

## What is here

All 37 pages, the full design system, and every link on the site resolving.

- The design system, documented at [`docs/DESIGN.md`](docs/DESIGN.md) and
  rendered as a live reference at `/style-guide`.
- The homepage, complete, with all ten sections and their motion.
- Every interior page: five service categories, fourteen treatment pages,
  three about pages, the technology page, new patient pages, patient
  resources, contact, booking, and the legal pages.
- A sitemap and robots file generated from the same data the pages are built
  from, so a new service cannot ship without appearing in both.
- All approved copy, ported from the live site.
- Twenty photographs from the practice, plus the logo prepared as a mask.

### How the pages are built

Interior pages are data, not markup. `src/content/services.ts` and
`src/content/pages.ts` hold the copy as a small block vocabulary: running
prose, a plain list, defined terms, a numbered sequence. `Blocks.tsx` renders
those four shapes, and `SimplePageView.tsx` composes a header, blocks and a
closing band.

Keeping the vocabulary that small is deliberate. It is what stops thirty pages
drifting into thirty layouts, and it means a copy change is a text edit rather
than a component edit. The service routes are dynamic with
`generateStaticParams`, so adding a treatment is one entry in the data file and
it appears in the navigation, the category page, the sibling links and the
sitemap at once.

## Where things live

```
src/
  app/
    globals.css        the design system, all tokens and primitives
    layout.tsx         fonts, metadata, local business structured data
    page.tsx           homepage composition
    style-guide/       live design system reference, noindex
  components/
    site/              header and footer
    home/              the ten homepage sections
    ui/                Button, Eyebrow, MetalMark, Reveal
  lib/
    content.ts         every word on the site, in one file
    motion.ts          shared variants, easing, viewport config
scripts/
  check-copy.mjs       the em dash guard
docs/
  DESIGN.md            the design system, written out
```

All copy lives in `src/lib/content.ts`. Components never hardcode a sentence.
Change it there and it changes everywhere.

## Domain and absolute URLs

Canonical tags, the share card image, the sitemap and robots all resolve their
origin through `src/lib/site.ts`. Nothing hardcodes a domain in a page.

| Where | Origin used |
| --- | --- |
| Production | `https://parkplacedentist.com` |
| Preview | that deployment's own URL |
| Local | `http://localhost:3000` |

Previews deliberately stay on their own URL. A preview whose share card points
at production shows the production image, not the build being reviewed.

`NEXT_PUBLIC_SITE_URL` overrides all of it. Set it in Vercel if you need to pin
the origin, for example to keep production on the vercel.app URL while DNS for
the real domain is still propagating.

Two things worth doing at launch, both outside this repository:

- Point parkplacedentist.com at the Vercel project.
- 301 redirect the old parkplace-dental.com to the matching page here, so the
  years of history on the old domain follow the practice across rather than
  competing with the new site.

## Two things to know before editing

**No em dashes.** House rule. `npm run check:copy` enforces it and exits
non-zero, so it can gate a deploy. It also catches en dashes used as
punctuation between words, double hyphens, and HTML em dash entities.

**The doctor is Dr. Ken Goodwin.** The current live site says Kevin on the
homepage. That is wrong, and it is corrected here.

## The hero image

The entryway render is in place at `public/images/hero-entryway.png`.

It is kept as a PNG because the image is mostly dark with wide, smooth
gradients, which is where a re-encoded JPEG would band. Next serves AVIF and
WebP from it either way.

The file is 1672px wide, which is its native size. The srcset is capped there
so Next does not upscale. If a larger export exists it is worth dropping in,
since 1672px is a little soft on a high density desktop display. Same filename,
no code change.

The hero layout is tuned to this specific frame. If the image is ever swapped
for a different composition, re-check the copy against it. There is a note in
[`docs/DESIGN.md`](docs/DESIGN.md) explaining how the safe text zone was
measured.

## Photographs

Most of the site now uses a professional shoot taken in the office in
September 2026: portraits of both dentists and eleven team members, group photos, clinical work, the lab and
imaging equipment, the waiting areas and the building. Captions, alt text and
intrinsic sizes for all of it live in `src/content/photography.ts`.

The files in `public/images` are web masters, not camera originals: long edge
2000 to 2400px (portraits 1000px), quality 80, metadata stripped. Next resizes
and re-encodes them to AVIF or WebP at the width each slot draws, so the size on
disk is not what a visitor downloads.

**Patient details were removed from four screens before export.** The X-Guide
screen in `goodwin-guided-implant-station.jpg` showed a patient's full name and
date of birth, `implant-planning-screen.jpg` and `restoration-design-screen.jpg`
had name labels, and `cbct-3d-imaging.jpg` had a name and chart number in its
toolbar (that one is cropped). The pixels were painted over in the files
themselves, so nothing is recoverable from the published images. Any future
photo of a screen needs the same check before it goes in.

Dr. Rebecca McDougald is identified in her portrait and the three surgical cap
photographs, confirmed by the practice. Only her name and the credentials on
the sign are published; add education or specialty to `associateDoctor` in
`src/lib/content.ts` once the practice supplies them.

The other team portraits have no names attached, because nothing in the shoot
says which face is which. Add `name` and `role` to `teamPortraits` and both the
homepage and the team page show them.

From the earlier set, still worth flagging:

- `smile-before-after-2.jpg` carries a visible "PicCollage" watermark.
- `goodwin-treating-patient.jpg` has a social media sticker burned into it. It
  is unused for that reason.

## Website enquiry confirmations in GHL

`/api/submit` sends the office notice and the visitor receipt through Resend.
After the office notice succeeds, every form (contact, appointment and the five
landing pages) also POSTs to one server-only webhook URL,
`GHL_APPOINTMENT_WEBHOOK_URL`. The name is historical: it is the single GHL
intake for all forms. `GHL_CONTACT_WEBHOOK_URL` is no longer read.

Every submission is forwarded, even without SMS consent or a phone number. The
payload carries contact details, the form and page, the ad source, the
submission ID, the server receipt time and the consent choices. What a visitor
writes about their teeth stays in the email to the front desk and is never sent
to GHL. No webhook URL or patient payload is exposed to analytics or logged on
webhook failure.

Office status is calculated on the server at submission time in
`America/Chicago`: Monday–Thursday, 09:00 inclusive to 17:00 exclusive. Friday,
Saturday and Sunday are closed. The GHL workflows branch on `office_status` and
require `sms_informational_consent` to equal `yes`; marketing consent alone never
sends the confirmation. GHL's existing SMS DND/STOP handling remains in place.

GHL workflows in Park Place Dental:
- `PPD | Website Contact | SMS Confirmation`
- `PPD | Website Appointment | SMS Confirmation`

Both create/update the contact, record the submission, notify account users,
and send the appropriate confirmation from the account's approved number.
The `PPD Last Website Submission ID` field suppresses an immediate replay of the
last texted submission. The browser preserves its attempt ID across network
retries. This is a last-submission check, not an unlimited historical replay
ledger; a replay after a different submission can send again.

Webhook errors are logged with the Resend office-notice reference. They do not
remove the existing email receipt or report the already-emailed enquiry as lost.
There is no automatic webhook retry on ambiguous timeouts, to avoid duplicate
texts. Check GHL execution logs and the Resend reference before manually replaying
an unsuccessful CRM delivery. A 2xx webhook response means accepted for workflow
processing, not proof of carrier delivery.

Validation: `npm run check`, `npm run test:sms`, `npm run test:seo`, and
`npm run test:ghl`. Production and preview need both webhook environment variables
before the PR is deployed.
