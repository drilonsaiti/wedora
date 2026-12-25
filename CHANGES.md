# Third review: uploads, access, speed

On top of `f8ab7a2`. One database migration: `20261225150000_audit_fixes.sql`.

## Deploy
1. `supabase db push`
2. Deploy the app right after. Until then exports pause and the old dashboard shows 0 guests and photos. Exports made in the last 24 hours are removed; people can start them again.
3. In Vercel, purge the Data Cache once (project settings, Caches). Guest lists cached by earlier versions stay there otherwise.
4. Optional, paid Supabase plans: raise the Storage "Global file size limit" and set `ZIP_PART_SIZE_MB` (up to 300) for fewer, larger export files.
5. In Supabase Auth: turn off public sign-ups, turn on CAPTCHA and leaked-password protection.

## Behavior that changes
- Only accounts in `public.admins` are operators. Having created a wedding grants nothing by itself.
- RSVP emails wait up to 10 minutes and share one email per wedding.
- Large albums download as several files (45 MB each by default).
- Signed-in accounts can no longer query guests, photos, tables or settings through the Data API. The app never did this from the browser.
- `getSignedUrlAction`, `getBatchSignedUrlsAction`, `getGuests`, `getTables`, `getVenueElements`, `getRsvpTrend` and `getAdminDashboardStats` are no longer callable server actions.

## Fixed
| Problem | Fix |
| --- | --- |
| Every guest photo upload failed: ambiguous column in `begin_guest_photo_upload` | Function rewritten; `npm run test:db` now runs it |
| Tables and Designer tabs were hidden for every wedding since 23 September | The page loads the plan again, and the compiler requires it |
| Access rules ran three functions per row; the dashboard timed out and showed 0 photos | Rules run once per query |
| Removed operators kept access to weddings they had created | Access checks and database rules use `admins` only |
| Login and search limits reset for every new address | IPv6 counted per network, plus a cap per account. Browsers that signed in before keep their own budget, so nobody can lock you out |
| Erased weddings stayed in the server cache | Guest data is no longer cached; erasing expires the floor plan |
| Added or deleted guests showed up one step late | Lists are read fresh and returned with the action |
| Guest lists and CSV exports stopped at 1,000 | Read page by page |
| Albums above 350 MB could not be exported | Built in parts that survive time limits and crashes |
| 70 of 100 guests on one Wi-Fi were refused; two photos at once per server | Limit of 180 a minute per network; photos wait for their turn |
| Every photo action reloaded the page, dropped loaded photos and closed the viewer | The page keeps its state |
| Deleting a photo waited for the whole deletion queue | Only its own two files; the worker removes 500 per run in batches |
| Private photos went through the image optimizer | Loaded directly |
| Couples' browsers received private guest links and notes | Not sent any more; the list renders only visible rows |
| Database errors in logs could contain guest rows | `lib/log.ts` logs code and message only |
| Addresses with an encoded `%` answered 500 | Normal 404 page |
| Photo card buttons had no names for screen readers | Labeled |

Removed: `REVIEW.md`, `wedora-review-fixes.patch`, `lib/compress.ts`.
