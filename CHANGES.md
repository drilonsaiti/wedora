# Fourth round: event details, reply deadline, guest page, reminders

On top of the third review below. Two more migrations: `20261225190000_event_details_and_reminders.sql` and `20261226090000_plan_check.sql`. They add columns, one table and functions. The second also corrects data: see "Weddings reset by Quick edit".

## Weddings reset by Quick edit
"Quick edit" on the weddings list did not load the plan, add-ons, language, colour and moderation setting. Saving there reset them to Basic, English, rose and "off", and shortened photo storage to 30 days, after which photos are deleted.

- The migration keeps the album of every wedding that has photos, is on Basic and was set to 30 days, for 365 days. Basic does not include photos, so these were reset.
- After deploying, the weddings list shows which weddings use more than their plan includes (photos, tables, shared galleries, personal links, the RSVP API, more guests than allowed), suggests a plan and saves it with one click. The same plan can be confirmed too; the question is then gone.
- The old colour, email language and photo approval cannot be recovered. Check them in the settings of the listed weddings.
- A reset wedding that has not used anything beyond Basic yet cannot be recognized.

So that it cannot happen again:
- The settings form sends only the fields that were changed. An old open form no longer overwrites newer values.
- Changing the plan or the wedding date never deletes an album right away. If its time would be over, two weeks remain, and the couple gets the warning emails.
- The form shows until when photos are kept with the selected plan.

## New
- Guests see place, start time, programme, directions and a calendar entry on the wedding page and on their personal link. Filled in under Settings, "Event details", or by the couple on their new "Details" page; guests see changes at once. Nothing is shown until something is filled in.
- "Replies until": after that day guests can no longer change their reply, on the site or through the RSVP API (`409 RSVP_CLOSED`). Operators still can.
- Couples have a "Guests" page: how many people are coming, who has not replied, notes from guests, search, CSV download, and a ready message with the guest's own link for WhatsApp, Viber, SMS or copying. Links need the personal-links feature of the plan.
- All pages for couples share one menu: photos, guests, seating, details. Links in emails open the right page after the login.
- Automatic emails to the couple in their language: open replies (from 7 days before the deadline), final count (after it), week before the wedding, and two warnings before an album is deleted (14 and 3 days). Sent between 07:00 and 17:00 UTC by the existing worker.
- The operator's CSV export also has the guest's note and personal link. Lists exported in any app language can be imported again.
- Web addresses are made from Cyrillic and Turkish names too: "Марија" and "Ѓорѓи" become `marija-gjorgji`.

## Behavior that changes for existing weddings
- The email in the week before the wedding goes to every couple with confirmed guests. Switch it off per wedding with "Reminder emails to the couple".
- The two warnings before an album is deleted always go out.

## Fixed
| Problem | Fix |
| --- | --- |
| Quick edit overwrote plan, add-ons, storage time, colour, language and moderation | The list loads every field, the compiler requires it, and only changes are saved |
| The settings page always showed the default colour and saved it | Reads the stored colour |
| Dates on Albanian and Macedonian pages appeared in English in Chrome | `lib/dates.ts` writes them the same on the server and in the browser |
| Very long guest names pushed the personal page sideways | They wrap |
| "Quick edit" and "RSVP API key" were in Italian on the Macedonian site | Translated |

---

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
