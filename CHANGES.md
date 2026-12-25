# Second review: landing page, guest pages and SEO

On top of `7b1286b`. No database migration and no new environment variables.

## Before you deploy
- `NEXT_PUBLIC_APP_URL` must be the public origin (for example `https://your-domain.com`). It now feeds canonical links, `sitemap.xml`, `robots.txt` and link previews.
- Check that `contact@wedora.com` (footer, pricing buttons) and `wedora.app` (shown in the hero mockup) are addresses you own.
- `REVIEW.md` in this public repository describes past security findings in detail. They are fixed, but consider moving the file out of the repo.

## Bugs fixed
| Problem | Fix |
| --- | --- |
| Wedding pages in dark mode used light-mode theme colors: near-white icon tiles, a grey haze at the top, a dim "&" | `weddingThemeCss()` in `lib/theme.ts` now writes a second, dark palette under `:root.dark`. Applies to every wedding page and the demo. |
| Unknown addresses such as `/en/foo/bar` showed the unstyled default 404 with its scripts blocked by the CSP | New catch-all `app/[locale]/[...rest]` renders the translated not-found page. |
| No page told search engines to stay away: wedding pages, personal RSVP links, galleries and the admin area all were indexable | `noindex` is now the default in the root layout; only the landing page and the demo opt in. |
| Every page was titled "Wedding Photos" | Localized titles and descriptions. Wedding pages are titled with the couple's names, so shared links preview properly. |
| Guest search field showed two clear buttons in Chrome and Safari | The browser's own button is hidden. |
| Demo banner was white text on a pale bar in dark mode | Uses the fixed dark surface color. |
| Leftover `console.log` in the admin seating page; a 364 KB patch file and the unused `lib/compress.ts` were committed | Removed. `*.patch` is now ignored by git. |

## Landing page
- Headline sits on two lines, one sentence each, in every language.
- The floating "Your seat" card is no longer cut off by the browser frame.
- Feature cards show small sketches of the real screens (seat search, floor plan, RSVP list, photo tiles) in their own space. Before, the decorations ran underneath the text on phones.
- **Custom Theme** is now a working sample: picking a color re-tints the whole page with the same palette generator wedding pages use.
- Sample labels in the mockups are translated (they were English in all seven languages), and "Four tools" now says five.
- Footer gained links to the FAQ, the demo and the couple login, which was unreachable from the home page. The last section has a second button to pricing.
- Dark mode: readable call-to-action block, themed badges and avatars. Typed `--` dashes in the translations are now real dashes.
- Internal links use the locale-aware `Link`, so "View demo" no longer goes through a redirect.

## Demo
The demo wedding had one table in the corner of an empty map. It now has six tables, a couple table, bar, music, an entrance and twelve guests, so the map draws the route to the seat.

## Search engines and sharing
- `robots.txt`, `sitemap.xml` (landing and demo pages in all languages, with hreflang), canonical links, Open Graph and Twitter tags, and `SoftwareApplication` structured data.
- A link-preview image per language, drawn in the brand serif from fonts in `assets/fonts` (no network request).

## Performance and headers
- Guest-facing pages no longer receive the admin translations. The home page HTML went from 31.3 KB to 27.4 KB gzipped even with the added content. `tests/i18n-parity.mjs` now fails if a guest-facing component uses a namespace that is not sent.
- The Geist font was downloaded on every page and never used. Removed.
- `X-Powered-By` is off and `Strict-Transport-Security` is set.

## Checks run
`tsc`, `eslint`, `vitest` (171 tests, 6 new), migration replay, translation checks, `npm audit` (0), a production build, and a browser pass over the landing page (three widths, light and dark, four languages), the demo flow, login pages and the 404 page with no console errors.

Not tested here, because it needs your Supabase project: real wedding pages, galleries and the signed-in admin and couple areas. The translation scoping affects those areas most, so open a wedding dashboard, the seating designer and a couple login once in staging.

Left as is: admin pages redirect to `/admin/login` without the language prefix (one extra redirect, works), and patch updates are available for Next.js (16.5.3) and others, none with known vulnerabilities.

---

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
