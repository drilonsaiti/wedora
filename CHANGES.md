# Review fixes

Branch `fix/review-findings`, on top of `81da5aa`.

## Before you deploy

1. **Apply the new migration** `supabase/migrations/20261218120000_review_hardening.sql` (after a backup, like the other December migrations). It adds indexes, so run it outside a busy upload window.
2. **Check your secrets.** `CRON_SECRET` and `ZIP_WORKER_SECRET` must now be at least 16 characters and not a placeholder from `.env.example`, otherwise the cron endpoints stay closed. The error log names the variable if one is rejected. Generate with `openssl rand -base64 32`.
3. **Reinstall dependencies** (`npm ci --legacy-peer-deps`); the lockfile changed.

## What changed

### Fix first
| Finding | Change |
| --- | --- |
| CI audit failing | `npm audit fix` (Vite 7.3.8, semver). `npm audit` now reports 0 vulnerabilities. |
| Guests told "no match" when rate-limited | `findPublicSeat` returns `found / not_found / rate_limited / error`. Limits are now per browser (20/min), per network address (120/min) and per wedding (600/min), narrowest first. The page shows a "busy" or "couldn't search" message and retries automatically after the wait. Search waits 650 ms after typing and never repeats a lookup it already answered. The guest session cookie is now also set on the wedding home and find-seat pages. The public floor plan is cached per wedding and refreshed when tables or venue elements change. |
| Admin photo grid loads thumbnails one at a time | `getPhotosAction` signs every thumbnail on the page in one Storage call; full-size links are created only when a photo is opened. The URL callback is now stable, so cards no longer re-render and re-arm their observers for every URL. Paging continues from the last photo instead of an offset, so approving or deleting photos never skips or repeats one; the total is counted on the first page only. |
| One email per uploaded photo | Uploads join a per-wedding queue (`photo_upload_notifications`); the minute worker sends one digest ("12 new photos for …") at most every 15 minutes. |
| Every gallery image hits the database twice and is never cached | Token and plan are read in one query. Images may be kept by the viewer's own browser for 5 minutes (`Cache-Control: private, max-age=300`); new requests still check the link every time. |

### Medium
| Finding | Change |
| --- | --- |
| Dates differ between server and browser | next-intl now uses a fixed `UTC` time zone; the guest RSVP page, API key list and RSVP chart format dates with the page language. The chart no longer shows the previous day for viewers west of UTC. |
| Garbled names in email subjects | Subjects are plain text; only HTML bodies are escaped. |
| Emails English-only | New per-wedding **Email language** setting (create and edit forms, defaults to the operator's language). RSVP and photo emails are translated into all 7 languages. |
| API key revoked instantly, English-only manager | Revoking asks for confirmation; the whole manager uses the existing translations. The help text no longer suggests `?api_key=`, which the API stopped accepting. |
| Gallery lightbox not accessible | `role="dialog"`, `aria-modal`, label, focus moves in and back out, Tab stays inside, background scroll locked. |
| Self-hosted login had no rate limit without an IP header | Falls back to a per-account limit (10 attempts per 15 minutes). |
| Secrets easy to get wrong | New `lib/secrets.ts`: empty values fall back correctly, placeholders are ignored, bearer secrets need 16+ characters. `.env.example` no longer contains usable-looking values. |

### Database (`20261218120000_review_hardening.sql`)
- Revokes the leftover `anon` grants on `admins`, `weddings`, `wedding_settings`, `photo_zip_exports`.
- Recreates the `admins` and `weddings` policies with `(select auth.uid())` (same rules, evaluated once per query).
- Adds indexes for all 9 unindexed foreign keys; drops the duplicate `gallery_tokens_token_idx`.
- Adds the photo email queue and `wedding_settings.notification_locale`, and updates `save_wedding_configuration` to save it.

### Page size and cleanup
- Image libraries load when a guest picks a photo (warmed while idle), CSV parsing loads on import, the RSVP chart loads after the page, and framer-motion uses its lightweight `m` + `LazyMotion` only on pages that animate.
- Removed unused `radix-ui`, `tw-animate-css`, `@radix-ui/react-toast`, `uuid` (now `crypto.randomUUID`) and the unused `lib/compress.ts`.
- Removed the `gallery-*` cache calls that targeted nothing and the `console.log('no user')` (that layout now redirects with the locale).
- "…" instead of "..." in all translations; `transition-all` replaced with specific transitions; keyboard focus rings use `focus-visible`.

Measured JavaScript loaded up front (gzip, webpack production build):

| Page | Before | After |
| --- | ---: | ---: |
| Wedding home / find seat | 264 / 266 KB | 254 / 257 KB |
| Guest upload | 339 KB | 302 KB |
| Admin wedding (seating) | 451 KB | 326 KB |
| Admin photos | 474 KB | 351 KB |
| Admin wedding settings | 465 KB | 342 KB |
| Gallery, wedding list, new wedding | — | within 0.4 KB |

## Checks run
`tsc`, `eslint`, `vitest` (165 tests, 20 new), migration replay (now also covers the email queue and email language), translation parity, `npm audit` (0), clean `npm ci` from the lockfile, and a production build.

Not tested here, because it needs your Supabase project, Resend and a browser: sending real emails, signing real Storage URLs, and how the new messages, email language picker and lightbox look. Worth a quick pass in staging.

Not included: multi-photo upload (a new feature rather than a fix).
