# Wedora

Wedora hosts localized wedding pages for seating lookup, personal guest RSVPs and photo uploads. Platform operators manage weddings in `/[locale]/admin`. The couple portal supports read-only seating, photo moderation and photo exports on eligible plans. The seven locales are English, German, French, Italian, Macedonian, Albanian and Turkish.

## Local development

Use Node.js 22.12 or later within the 22.x series, or Node.js 24. Use a disposable local Supabase for database-backed testing.

```sh
npm ci --legacy-peer-deps
npm run dev
```

Copy `.env.example` to `.env.local` and supply local connection values. Create a Supabase Auth user and add their user ID and email to `public.admins` to sign in as an operator. That row is the only thing that grants staff access: delete it and the account loses access to every wedding, including ones it created. The demo's sample seating is built into the app and its upload screen simulates the upload in the browser.

### Environment

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser-safe Supabase connection values. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for tenant-scoped operations and Storage. |
| `NEXT_PUBLIC_APP_URL` | Public base URL for generated share links. Also used for canonical links, `sitemap.xml`, `robots.txt` and link-preview images, so set it to the public origin. |
| `CRON_SECRET` | Bearer credential for Vercel's two schedules. Use at least 16 random characters (`openssl rand -base64 32`). Empty, short or placeholder values are ignored, so the endpoints stay closed. |
| `ZIP_WORKER_SECRET` | Optional separate bearer credential for an external ZIP worker scheduler. |
| `LOGIN_RATE_LIMIT_SECRET`, `UPLOAD_RATE_LIMIT_SECRET` | Optional dedicated HMAC secrets. The service-role key is the fallback, also when a variable is set but empty or still holds the `.env.example` placeholder. |
| `TRUSTED_CLIENT_IP_HEADER` | Self-hosted ingress header containing one normalized client IP. Configure it only when the ingress strips external values and supplies its own. Vercel uses its platform-provided forwarded header. Without it, guest lookups fall back to per-browser and per-wedding limits and logins to a per-account limit. IPv6 clients are counted per /64 network. |
| `MAX_FILE_SIZE_MB` | Optional upload limit up to 4 MiB. |
| `ZIP_PART_SIZE_MB` | Optional size of each file in a large album export, 5 to 300 (default 45). Supabase Free accepts at most 50 MB per file; on a paid plan raise the Storage "Global file size limit" first. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Optional notifications and verified sender. RSVP emails, photo digests and reminders use each wedding's email language. Without a key nothing is sent or marked as sent. |

Keep production values in hosting configuration. CI builds use loopback placeholders. The locale proxy sets CSP and request nonces. Credentialed API responses use no-store. Gallery images may be kept by the viewer's own browser for five minutes (`private`), never by a shared cache. Configure HTTPS at the production ingress.

### Database setup and upgrades

On an empty Supabase project, apply `supabase/schema.sql` and `supabase/schema-additions.sql`, then apply every file under `supabase/migrations/` in filename order. The bootstrap creates no example users or weddings. Legacy databases with multiple events or owners need an explicit ownership mapping before applying the original multi-tenancy backfill. Apply only unapplied migrations on an existing database and take a backup before any migration that changes existing assignments or RSVP fields.

The December migrations remove legacy public gallery-token and Storage policies, restrict direct Data API writes, and add tenant constraints, tracked deletions, archive leases and RSVP audit history. Confirm effective policies and grants in a staging project before switching traffic. `npm run test:db` replays the SQL in embedded PostgreSQL and runs the functions the app calls, using lightweight Auth and Storage schemas. It does not exercise a hosted Supabase Auth or Storage API.

Reconcile any historical photo keys that differ from `<event-id>/<photo-id>/original.webp` and `<event-id>/<photo-id>/thumbnail.webp` before enabling access to those files. The application verifies both keys against the photo and event IDs before issuing downloads.

The staff and couple pages read guest data uncached. Only the public floor plan (tables and venue elements) and the public wedding page are cached, for five minutes, and erasing a wedding expires both.

The browser uses the published Supabase key for Auth and never receives the service-role credential. Privileged actions verify the current user and wedding before mutating data. Signed-in accounts can read only `admins` and `weddings` directly through the Data API, and only as operators; guests, photos, seating and links are read on the server after an access check. Logins are limited per network, per account within a network, and per account overall; a browser that has signed in before has its own budget, so guessing from outside cannot lock its owner out. Supabase Auth can also be called directly with the public key, so turn off public sign-ups and turn on CAPTCHA and leaked-password protection in the Supabase dashboard. Couple access also checks the current wedding email and enabled setting. Creating a couple account with an existing email reports the conflict to the operator. New accounts must choose a different password before viewing wedding data.

## Guest features

- **Seat lookup.** Enter a first and last name. The lookup returns a unique matching assignment with a venue map. Limits apply per browser (20 a minute), per network address (120) and per wedding (600), so guests sharing venue Wi-Fi are not blocked by each other. When a limit is hit, the page says so and retries by itself. For duplicate names, the organizer can share a personal link on entitled weddings. Those links are bearer credentials.
- **Photo upload.** Input files are limited to 4 MiB by default. JPEG, PNG, WebP and supported single-image HEIF are decoded with pixel and time limits and saved as optimized WebP plus a 300×300 thumbnail. Uploads start private. The gallery includes only photos that are approved, marked public and visible. Auto-approval is an explicit per-wedding setting. Anonymous limits are 5 a minute per browser and 180 per network address, so a party on one Wi-Fi is not blocked, with a hard cap per wedding.
- **Shared gallery.** New links expire after 30 days by default. The gallery validates the token, expiry and current entitlement on each page and media request. Revocation, hiding and retirement take effect for new media requests at once; a browser that already loaded an image may show it for up to five more minutes. Users can retain already-downloaded photos. Signed links issued by earlier releases can remain usable until they expire, and operators should replace any links known to have been exposed.
- **Exports.** The dashboard streams smaller archives and queues large albums. Archive downloads are limited to the original requesting user, their current permission and the export's expiry. Completed jobs are retained for 24 hours. Large albums are split into several files; a run that reaches its time limit keeps the finished files and the next run continues.

## RSVP API

Create or revoke an integration credential in the Admin wedding settings. The raw key is displayed once. Send it as `Authorization: Bearer <key>` or `X-Api-Key: <key>`. Query strings are reserved for non-credential parameters. Rotate credentials formerly sent in URLs.

| Request | Inputs and behavior |
| --- | --- |
| `GET /api/public/rsvp` | Supply `weddingSlug` with `guestId` or both `firstName` and `lastName`. Matching ignores case and combining accents. Ambiguous names return 409 and require an ID. |
| `POST /api/public/rsvp` | Supply the same identity in JSON, plus `status`, optional `partySize`, `note` and `expectedVersion`. Status is `pending`, `confirmed` or `declined`. Confirmed RSVPs default to one person. Other responses clear the party size. Resetting to pending clears the response timestamp and note. After the wedding's reply deadline, changes return 409 with code `RSVP_CLOSED`. |
| `GET /api/public/rsvp/list` | Supply `weddingSlug`, optional `status`, and `limit` from 1 to 500. Results are ordered by guest ID. Follow `nextCursor` using `after`. A bounded `offset` is supported for existing clients. |

Responses include a guest version. Send it in `expectedVersion` to detect concurrent edits. Repeating an unchanged submission is idempotent. Application budgets are separate for lookups (60/min), list calls (30/min) and writes (20/min), per key. Attempts with structurally valid credentials also consume a pre-auth source budget. A 429 includes `Retry-After`.

## Photo retention and data requests

The retention policy calculates the expiry date from the wedding date plus its configured retention period and uses the UTC calendar. Changing the plan or the date never ends the storage at once: two weeks remain (`lib/plan-check.ts`). Expired weddings stop accepting uploads. Object removal is queued with the database deletion and retried separately to protect against partial failures. The worker also recovers interrupted uploads.

For an authorized data request, an operator can export wedding details, seating, RSVPs and photo metadata from **Wedding settings → Wedding data**. Use the authorized photo view to retrieve the requested media, including private or unapproved photos as appropriate to the verified request. Share exports through a secure channel. The deletion action closes access immediately, removes the tenant's database data and schedules object and dedicated couple-account cleanup. Verify queue completion and handle any existing provider backups, CDN copies or historical orphan objects according to the project's documented retention and data-processing arrangements.

Before reopening any wedding affected by the original public-roster or gallery exposure, assess affected links and replace them through the project's authorized incident process. Scope that decision per wedding because previously distributed links can stop working when rotated.

## Deployment and checks

`vercel.json` schedules photo retention at 03:00 UTC and the export/cleanup worker every minute. The worker also sends the couple's emails: RSVPs collected for up to 10 minutes into one email per wedding, and new photos as one digest per wedding at most every 15 minutes. Between 07:00 and 17:00 UTC it also sends reminders: open replies in the last 7 days before the reply deadline, the final count after it, the week before the wedding, and warnings 14 and 3 days before an album is deleted. `wedding_reminders` records what was sent; the operator can switch all but the album warnings off per wedding. Use a Vercel plan that supports minute-level cron, or use an authenticated external scheduler and adjust the deployment configuration. Confirm the project's Storage object-size limit and function runtime budgets with representative wedding assets in staging.

```sh
npx tsc --noEmit
npm run lint
npm test
npm run test:db
npm run test:i18n
npm run build
npm audit
```

Watch mode and coverage are also available through `npm run test:watch` and `npm run test:coverage`. The GitHub Actions workflow runs unit tests, the migration replay, translation key parity, the dependency audit and a production build.
