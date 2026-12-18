# Wedora application and security review

Reviewed `main` at `01d43e3efa6c4c5be717df8372806496b9d2b207` on 2026-12-10. File and line references are relative to that revision. Confirmed means the behavior is visible in the reviewed code or was observed in a local check. Database findings identify the policy or grant specified by the checked-in SQL. Deployment state and database runtime are **UNVERIFIED**.

## 1. Executive summary

**Critical risk. Hold launch with real guest data.** Three issues drive that assessment:

1. **Public seating discloses the guest roster and personal RSVP credentials.** The browser receives full guest records before anyone searches. A guest-link token is a write capability on entitled weddings, so this can lead to false RSVPs as well as disclosure of names, seats and notes. See W01.
2. **Wedding provisioning can reset an unrelated Supabase account.** Wedding ownership authorizes the wedding row, then the service-role fallback changes an existing user's password and wedding claims based solely on their email. Platform-admin membership is stored separately by user ID. See W02.
3. **The published schema exposes live gallery tokens through an unrestricted read policy.** The September RLS hardening omits the gallery-token table. If the documented grants and policies are deployed, uninvited users can discover links across weddings and retrieve shared photos. See W03.

Before launch, also remove direct public Storage writes, verify the full schema on an empty local Supabase, and repair large ZIP export and photo retention. Use synthetic fixtures for acceptance and review historical data exposure through the project's authorized incident process if the affected paths have been live.

## 2. Architecture map and authorization matrix

### Routes, actors and trust boundaries

| Entry point | Boundary and evidence |
| --- | --- |
| `/[locale]`, `/success`, localized errors | Localized public landing and presentation routes. Locale list in `lib/i18n.ts:1–12`. |
| `/[locale]/[slug]`, `/find-seat`, `/upload`, `/g/[token]` | Public wedding layout and pages load the slug with the service role. Find-seat and upload use wedding settings. The personal link binds the credential to the wedding and checks the feature and plan. See `app/[locale]/[slug]/layout.tsx:12–28`, `app/[locale]/[slug]/page.tsx:22–42`, `app/[locale]/[slug]/find-seat/page.tsx:8–28`, `app/[locale]/[slug]/upload/page.tsx:11–31`, `app/[locale]/[slug]/g/[token]/page.tsx:29–58`. |
| `/[locale]/demo`, `/demo/find-seat`, `/demo/upload` | Demo seating loads a real database slug. Demo upload simulates progress in the browser. See `app/[locale]/demo/page.tsx:11–39`, `app/[locale]/demo/find-seat/page.tsx:8–32`, `components/demo/upload-form-demo.tsx:314–359`. |
| `/[locale]/gallery/[token]` | Bearer link. Live token, wedding plan and expiry checks precede the count and page fetch. The Server Action repeats token and expiry checks. See `app/[locale]/gallery/[token]/page.tsx:15–103`, W11 for the action's missing plan check. |
| `/[locale]/admin` | Public login, recovery, reset and unauthorized pages. Protected dashboard, weddings, new, settings, photos and seating inherit a layout that checks Auth and `public.admins`. Wedding-scoped data pages repeat user/admin/ownership checks and/or use the RLS client. See `app/[locale]/admin/(protected)/layout.tsx:13–47`, `app/[locale]/admin/(protected)/weddings/[weddingId]/layout.tsx:10–43`, and the wedding dashboard, photos and settings pages at lines 29–77, 27–76 and 23–67 respectively. Layout rendering and proxy redirects are separate from action and handler authorization. |
| `/[locale]/couple` | Public login/recovery/reset. Wedding index just redirects to photos. Seating and photos independently verify Auth, the assigned wedding and the live login switch. See `app/[locale]/couple/weddings/[weddingId]/page.tsx:5–8`, `app/[locale]/couple/weddings/[weddingId]/seating/page.tsx:22–69`, `app/[locale]/couple/weddings/[weddingId]/photos/page.tsx:24–69`. |
| `proxy.ts:18–109` | Next.js 16 entry point for locale routing and Supabase cookie refresh. The matcher excludes the unlocalized API paths and dot paths. Within the matcher, locale routing runs first, `auth.getUser()` runs on matched requests, and the optimistic user/role redirects apply to wedding paths. The API handlers supply their own gates. Redirect responses constructed separately do not copy refresh cookies from the localized response. [Next.js Proxy documentation](https://nextjs.org/docs/app/getting-started/proxy). |

**Identity and secrets.** Admin means a current `public.admins` row keyed to the authenticated Supabase user ID. The service-role lookups are made on each relevant call, outside the data caches. The SQL helper also uses `auth.uid()`, and the admins table has a SELECT-only policy for these roles. No user-editable `user_metadata` role check was found. Owner means `weddings.owner_user_id = user.id`. Assigned couple means server-set `app_metadata.role/wedding_id` plus a live enable switch wherever implemented. The browser publishes the Supabase URL and anon key (`lib/supabase/client.ts:4–8`). The server holds the service-role key and uses a separate cookieless client (`lib/supabase/server.ts:37–54`). Other server secrets are the upload/login HMAC keys, the cron/worker bearer secrets, and the Resend key (`actions/upload.ts:141–175`, `lib/login-rate-limit.ts:23–40`, `app/api/cron/cleanup-photos/route.ts:12–25`, `app/api/internal/photo-zip-worker/route.ts:50–64`, `lib/email.ts:20–43`). RSVP key material and gallery/personal links are separate bearer credentials. **RLS does not restrict service-role operations.**

### Server Actions, all 42 exports

**S** denotes service-role access, **R** the RLS client. **Admin/owner** means fresh Supabase Auth and admin membership or ownership of the requested wedding. **Photo access** adds an assigned couple with the live switch on (`actions/admin.ts:27–146`). **Seating read** allows public access for the exact wedding when find-seat is enabled, otherwise admin/owner or a matching couple claim, with the gap in W08 (`actions/seating.ts:117–227`).

| Action | Caller / client | Wedding and secondary ID checks |
| --- | --- | --- |
| `actions/admin.ts:250 updatePhotoAction` | Photo access, S | Schema parses the update. Actual photo wedding must equal supplied wedding, and the write filters by both IDs. Assigned couples can moderate. |
| `actions/admin.ts:328 deletePhotoAction` | Photo access, S | Resolves actual photo, compares wedding, deletes with both IDs and removes row-derived object paths. See W07. |
| `actions/admin.ts:409 getSignedUrlAction` | Photo access, S | Resolves a stored original or thumbnail path to a photo wedding before signing. Validate the bucket at runtime as in W20. |
| `actions/admin.ts:443 getPhotoSignedUrlsAction` | Photo access, S | Resolves photo's actual wedding and signs its row-derived paths. |
| `actions/admin.ts:495 getBatchSignedUrlsAction` | Photo access, S | Deduplicates and caps IDs, requires returned rows and authorizes every distinct actual wedding before signing. |
| `actions/admin.ts:634 getPhotosAction` | Photo access, S | Reads only the requested, authorized wedding. Pagination validation in W20. |
| `actions/admin.ts:726 createGalleryTokenAction` | Photo access with gallery entitlement, S | Checks chosen event ID against authorized wedding or selects an event from it. |
| `actions/admin.ts:819 listGalleryTokensAction` | Photo access, S | Token list scoped by authorized wedding. |
| `actions/admin.ts:872 deleteGalleryTokenAction` | Photo access, S | Token lookup and delete both bind token ID to the authorized wedding. |
| `actions/admin.ts:951 signOutAction` | Current cookie session, R | Signs out caller and selects one of two fixed destinations. |
| `actions/admin.ts:968 getAdminDashboardStats` | Signed-in user, R | RLS scopes visible wedding rows and related counts. The page adds an admin guard. |
| `actions/auth.ts:164 loginAdmin` | Public entry, S limiter and membership, R password Auth | Valid credentials and admins row for authenticated user required. See W09. |
| `actions/auth.ts:196 loginCouple` | Public entry, S limiter, R password Auth | Requires server-set role and wedding ID. Login itself skips live wedding/settings lookup. See W08. |
| `actions/gallery.ts:164 getGalleryPhotosAction` | Public bearer token, S | Resolves exact token, checks expiry and scopes photos by its wedding and filter. Missing live plan check. See W11. |
| `actions/rsvp.ts:109 createRsvpApiKeyAction` | Admin/owner, S | Checks exact wedding and API entitlement. Stores hash and returns raw key once. |
| `actions/rsvp.ts:194 listRsvpApiKeysAction` | Admin/owner, S | Lists only the authorized wedding, prefixed metadata without hash or full key. |
| `actions/rsvp.ts:240 revokeRsvpApiKeyAction` | Admin/owner, S | Key ID and authorized wedding ID both constrain update. |
| `actions/rsvp.ts:286 updateGuestRsvpAction` | Admin/owner, S | Parsed guest ID and authorized wedding ID both constrain update. |
| `actions/rsvp.ts:421 submitGuestRsvpByTokenAction` | Public personal bearer token, S | Parser and live token/wedding/feature/plan checks. Write binds guest ID, wedding and token. See W01 and W13. |
| `actions/seating.ts:340 getGuests` | Seating read, S | Wedding-filtered full guest rows, nested table/seat. Same projection for all roles. See W01/W08. |
| `actions/seating.ts:435 getGuestByToken` | Public personal bearer token, S | UUID shape, slug, live setting and plan, then exact wedding and token. Returns a full row. |
| `actions/seating.ts:573 addGuest` | Admin/owner, S | Exact wedding and optional table ownership. Capacity read and insert are separate. |
| `actions/seating.ts:653 bulkImportGuestsAction` | Admin/owner, S | Exact wedding, validated names, input cap and available-guest check. Inserts owned wedding ID into every row. |
| `actions/seating.ts:762 updateGuest` | Admin/owner, S | Resolves guest's wedding and checks destination table. Write uses both IDs. Existing seat can persist across table change. |
| `actions/seating.ts:808 deleteGuest` | Admin/owner, S | Resolves actual wedding, writes with both IDs. |
| `actions/seating.ts:824 assignGuestToTable` | Admin/owner, S | Resolves actual guest wedding, verifies the destination if supplied, clears seat. |
| `actions/seating.ts:873 getTables` | Seating read, S | Exact wedding, nested seats under its tables. See W08. |
| `actions/seating.ts:911 addTable` | Admin/owner, S | Exact wedding and arrangement entitlement. Generated seats use the inserted table ID. |
| `actions/seating.ts:1021 assignGuestToSeat` | Admin/owner, S | Full assignment verifies all relationships. Partial assignment writes supplied IDs before validating them. See W10. |
| `actions/seating.ts:1100 updateTable` | Admin/owner, S | Resolves actual wedding, updates by both IDs, rebuilds seats by resolved table ID. See W14. |
| `actions/seating.ts:1214 deleteTable` | Admin/owner, S | Resolves actual wedding and deletes by both IDs. |
| `actions/seating.ts:1230 updateTablePosition` | Admin/owner, S | Resolves actual wedding, checks entitlement and updates by both IDs. |
| `actions/seating.ts:1268 createVenueElement` | Admin/owner, S | Resolves exact wedding and adds row using authorized wedding ID. |
| `actions/seating.ts:1347 updateVenueElementPosition` | Admin/owner, S | Resolves actual wedding, checks entitlement and updates by both IDs. |
| `actions/seating.ts:1382 deleteVenueElement` | Admin/owner, S | Resolves actual wedding and deletes by both IDs. |
| `actions/seating.ts:1397 getVenueElements` | Seating read, S | Filters by exact wedding. See W08. |
| `actions/seating.ts:1478 getRsvpTrend` | Admin/owner, S | Uses mutation-grade wedding authorization before reading and caching date/status aggregates. |
| `actions/upload.ts:510 uploadPhotoAction` | Anonymous guest, S | Event ID resolved server-side by preflight, wedding settings and plan checked, event/wedding re-bound under finalize lock. Storage paths generated server-side. See W04/W06. |
| `actions/wedding.ts:11 getWeddingBySlug` | Public helper, S | Slug equality is the only gate. Full wedding/settings data returned to server call sites. Direct action exposure is qualified in W19. |
| `actions/wedding.ts:29 getWeddingById` | Unguarded helper, S | ID equality only. No repo call site found. Build reachability qualified in W19. |
| `actions/wedding.ts:53 createWedding` | Any signed-in user who passes owner RLS, R + S | Parses form and sets owner from Auth. Service-role provisioning does not establish ownership of an existing Auth account. See W02. |
| `actions/wedding.ts:228 updateWedding` | Admin or owner per RLS, R + S | Wedding row edits bind ID and RLS. Provisioning matches existing accounts globally by email without ownership checks. See W02. |

### Route Handlers, all nine files and 11 explicitly implemented methods

| Method and path | Authentication | Scope and behavior |
| --- | --- | --- |
| GET `/api/admin/zip` | `auth.getUser()`, admin membership, owner ID or matching enabled couple | Wedding query and exports use authorized wedding. Approved and non-hidden originals. Separate entitlement issue and large-job gap in W05. `app/api/admin/zip/route.ts:51–248`. |
| GET `/[locale]/admin/weddings/[weddingId]/photos/zip` | Public redirect wrapper | Only redirects to same-origin canonical ZIP route with wedding/filter. Canonical route authorizes data. `app/[locale]/admin/(protected)/weddings/[weddingId]/photos/zip/route.ts:15–35`. |
| GET `/[locale]/couple/weddings/[weddingId]/photos/zip` | Public redirect wrapper | Same delegation and no direct data access. `app/[locale]/couple/weddings/[weddingId]/photos/zip/route.ts:15–35`. |
| GET `/[locale]/couple/weddings/[weddingId]/photos/zip/exports/[exportId]` | `getPhotoZipActor` with live admin, owner or enabled couple and paid export | Authorizes the actual job wedding. The path wedding ID and requesting user are ignored. Same-wedding users share access. The action refuses expired jobs and signs for five minutes. `app/[locale]/couple/weddings/[weddingId]/photos/zip/exports/[exportId]/route.ts:36–177`, `lib/photo-zip-auth.ts:38–145`. |
| GET `/api/auth/callback` | Public callback, Supabase PKCE code exchange | No wedding target. Redirect handling in W18. `app/api/auth/callback/route.ts:4–26`. |
| GET `/api/cron/cleanup-photos` | `CRON_SECRET` bearer | Global retention service role. Refuses unset/mismatched secret before creating client. `app/api/cron/cleanup-photos/route.ts:5–31`. |
| GET `/api/internal/photo-zip-worker` | `ZIP_WORKER_SECRET` or `CRON_SECRET` fallback bearer | Global scheduled worker. Job, paths and wedding come from server storage/database, no caller-supplied tenant. `app/api/internal/photo-zip-worker/route.ts:38–64,304–352,485–523`. |
| POST `/api/internal/photo-zip-worker` | Same handler and secret | Same global scope. |
| GET `/api/public/rsvp` | Valid, active, entitled RSVP API key | Slug resolves wedding, then key and guest lookup scoped to that exact wedding. `app/api/public/rsvp/route.ts:185–237`, `lib/rsvp-auth.ts:153–256`. |
| POST `/api/public/rsvp` | Same RSVP API key | Guest resolution and final update scoped to actor wedding, with actual guest ID. `app/api/public/rsvp/route.ts:253–342`. |
| GET `/api/public/rsvp/list` | Same RSVP API key | Scoped roster projection, pagination and status filter. `app/api/public/rsvp/list/route.ts:40–113`. |

Next.js can derive protocol-level HEAD/OPTIONS handling from route modules. The matrix counts checked-in implementations. The two RSVP routes have no explicit cross-origin allow policy. Authentication is by credential rather than browser cookie and responses containing data have `Cache-Control: no-store`.

### Tables, RLS and Storage

| Object | Checked-in effective intent and exceptions |
| --- | --- |
| `admins` | RLS on. Own row or global-admin SELECT. No caller-facing write policy. `supabase/schema.sql:86–102,164–170`. |
| `weddings`, `wedding_settings` | RLS on. Authenticated owning user or admin has ALL with matching USING and WITH CHECK. Couple can read claimed wedding's settings, including when disabled. Wedding INSERT by a signed-in owner is permitted. `supabase/migrations/20260803000000_multi_tenancy_foundation.sql:132–145,263–269`. |
| `guests`, `tables`, `venue_elements`, `events` | RLS on with scoped owner/admin USING and WITH CHECK. Claimed couple guest/table SELECT additionally checks the live switch. The September hardening drops the five unscoped policies (including the seat policy) and revokes anon privileges. Direct owner writes do not enforce tenant consistency of foreign keys or plan limits. `supabase/migrations/20260803000000_multi_tenancy_foundation.sql:147–178,219–239`, `supabase/migrations/20260920090000_harden_public_rls_leaks.sql:35–69`. |
| `table_seats` | RLS on. Authenticated owner/admin scoped through parent table for both USING and WITH CHECK. Public SELECT dropped. `supabase/migrations/20260805150237_add_new_column_to_tables.sql:17–57` and September migration lines 41–42, 67. |
| `photos` | RLS on. Owner/admin ALL. Couple SELECT and DELETE when assigned and enabled. Original public INSERT policy remains in the files, but its event subquery depends on `events`, whose anon privileges were revoked. Effective anon insert outcome depends on grants and policy evaluation. Objects have independent Storage RLS and row DELETE does not delete them. `supabase/schema.sql:132–162`, foundation migration lines 180–190, 241–261, September migration lines 65–69. |
| `gallery_tokens` | RLS on. Owner/admin ALL **and** the bootstrap expiry-only public SELECT policy, which the checked-in migrations leave in place. See W03. `supabase/schema-additions.sql:7–37`, foundation migration lines 192–198. |
| `photo_upload_rate_limits`, `photo_upload_cleanup_jobs` | RLS on, explicit table revokes for anon/authenticated. Seven-day rate-bucket cleanup is opportunistic per active wedding. Cleanup jobs track pending object paths independently of wedding row lifetime. `supabase/migrations/20260825_photo_upload_hardening.sql:12–110,325–330,557–643`. |
| `photo_zip_exports` | RLS on, no anon/authenticated policy. Pending job dedupe by wedding/requester/filter via partial unique index. `supabase/migrations/20260826_photo_zip_exports.sql:7–105`. |
| `wedding_rsvp_api_keys`, `rsvp_api_rate_limits` | RLS on with anon/authenticated table revokes. Key hash is unique, with active prefix and wedding indexes. Rate bucket per wedding/key, with seven-day opportunistic pruning for active weddings. `supabase/migrations/20260920093000_rsvp_api.sql:41–133,179–182`. |
| `login_rate_limits` | RLS on with anon/authenticated table revokes. HMAC key is the primary key, indexed cleanup runs on subsequent calls. `supabase/migrations/20260922084600_login_rate_limit.sql:28–39,77–78`. |
| Storage `photos`, `thumbnails` | Private on new insertion, admin read/delete, public INSERT by bucket alone. Bootstrap `ON CONFLICT DO NOTHING` preserves an existing bucket's settings. No public UPDATE or SELECT policy for these buckets in source. See W04. `supabase/schema.sql:182–251`. |
| Storage `photo-exports` | Migration sets private even if the bucket exists. No caller object policy found. Service-role uploads and signs. `supabase/migrations/20260826_photo_zip_exports.sql:107–114`. |

For PostgreSQL ALL/UPDATE policies the USING clause is reused as WITH CHECK where an explicit one is omitted. The active tenant-write policies specify both. Historical `USING (true)` policies on the seating tables are dropped by name. The active gallery policy derives from the bootstrap file and is independent of those drops. No metadata-based policy uses `user_metadata`.

### SQL function and EXECUTE inventory

| SQL functions | Definer and search path | EXECUTE and boundary |
| --- | --- | --- |
| `is_admin()`, `is_wedding_owner(uuid)`, `is_platform_admin()` | DEFINER, no explicit search path. Privileged relation references are qualified. | No explicit EXECUTE revoke in source. Evaluate the caller's own Auth UID or wrap its admin check. No data-returning privileged write. Pin the path and verify least-privilege grants. `supabase/schema.sql:91–102`, foundation lines 106–129. |
| `is_couple_for_wedding(uuid)` | DEFINER, `search_path = public`. Intended to read signed claims. | No explicit revoke. Intended boolean claim comparison with the live switch checked by most policies separately. Fix malformed operator and safe UUID handling, then verify grants. Foundation lines 206–217. |
| `generate_initials`, `handle_guest_initials` | Invoker functions. Trigger generates initials on insert/update. | Public defaults present without explicit override. Review which helpers need RPC exposure. `supabase/migrations/20260706124500_guest_seating.sql:64–92`. |
| `consume_photo_upload_rate_bucket`, `begin_guest_photo_upload`, `finalize_guest_photo_upload` | DEFINER, `public, pg_temp`. Fixed search path and qualified relation reads/writes. | Explicit revokes from PUBLIC, anon and authenticated for all three. Service role explicitly gets preflight/finalize and preflight calls the internal bucket. Rate inputs validated, event linked to wedding, quotas and auto-approve read from DB. Finalize replacement preserves the signature and privileges. Upload hardening lines 120–244, 255–400, 649–666 and `supabase/migrations/20260921092209_auto_approve_uploads.sql:22–162`. |
| `register_photo_upload_cleanup_job`, `complete_photo_upload_cleanup_job`, `get_stale_photo_upload_cleanup_jobs`, `mark_photo_upload_cleanup_failed` | DEFINER, `public, pg_temp`. Object paths and IDs from the service. Stale job limit is bounded. | Explicit PUBLIC/anon/authenticated revokes and service-role grants. Pending SQL defect in W15. Upload hardening lines 556–674. |
| `claim_photo_zip_export()` | DEFINER, `public`, atomic `FOR UPDATE SKIP LOCKED` claim. | Explicit PUBLIC/anon/authenticated revokes and service-role grant. Recovery and lease caveats in W27. ZIP migration lines 116–184. |
| `consume_rsvp_rate_bucket`, `consume_login_rate_bucket` | DEFINER, `public, pg_temp`. Validate inputs, serialize bucket updates, constrain work to bucket. | Explicit PUBLIC/anon/authenticated revokes and service-role grants. RSVP migration lines 144–245 and login migration lines 49–130. |

**Not an issue in intended SQL:** There is no source evidence of direct anon/authenticated EXECUTE on the privileged upload, ZIP claim, RSVP or login RPCs after successful migrations. Actual effective grants, schema exposure and policy evaluation require a local and deployed-catalog comparison by the operator. PostgreSQL's default EXECUTE is important for the boolean helpers above. [Supabase database-function privileges](https://supabase.com/docs/guides/database/functions).

## 3. Findings table

| ID | Severity | Category | Location (file:line) | One-line summary |
| --- | --- | --- | --- | --- |
| W01 | Critical | Guest privacy and RSVP integrity | `actions/seating.ts:340–398` | Public pages serialize the full guest roster, including mutable RSVP bearer tokens. |
| W02 | Critical | Account authorization | `actions/wedding.ts:184–208,372–396` | An authorized wedding write can recredential an unrelated Auth account, including an admin. |
| W03 | High | Gallery credential exposure | `supabase/schema-additions.sql:30–37` | Bootstrap policy permits broad reads of all live gallery tokens under normal API grants. |
| W04 | High | Storage abuse | `supabase/schema.sql:197–230` | Public bucket INSERT policies bypass the upload pipeline entirely. |
| W05 | High | Export correctness and entitlement | `app/api/admin/zip/route.ts:183–248` | Large albums never enqueue, and the sync route skips the paid entitlement. |
| W06 | High | Upload availability and cost | `lib/sharp.ts:63–101` | Anonymous image processing lacks an application pixel or HEIC decode budget. |
| W07 | High | Retention and durable deletion | `app/api/cron/cleanup-photos/route.ts:50–74` | Retention can orphan objects and remove rows it never selected. |
| W10 | High | Tenant data integrity | `actions/seating.ts:1021–1046` | Partial assignment writes an unchecked table or seat ID across wedding boundaries. |
| W15 | High | Database deployment | `supabase/migrations/20260803000000_multi_tenancy_foundation.sql:208–217` | Malformed SQL and incomplete replay can block a fresh Supabase deployment. |
| W16 | High | Background reliability | `README.md:614–624` | Both advertised schedules are absent from the tracked configuration. |
| W28 | High | Supply chain | `package.json:40,49–56` | npm reports affected Next.js and Sharp versions on public application surfaces. |
| W29 | High | Storage tenant authorization | `actions/admin.ts:369–373` | Owner-writable photo paths can direct privileged signing or deletion outside the owner's wedding. |
| W08 | Medium | Couple access revocation | `actions/seating.ts:138–179` | Seating read actions still accept couple claims when the live login switch is off. |
| W09 | Medium | Login availability | `actions/auth.ts:76–122` | Global per-email limits can deny a legitimate login and cover only the Wedora forms. |
| W11 | Medium | Gallery authorization and caching | `actions/gallery.ts:164–229` | Pagination checks expiry, but skips the current plan, and issued image URLs survive revocation. |
| W12 | Medium | RSVP credentials and abuse | `lib/rsvp-auth.ts:109–224` | URL keys leak into URL-handling systems, while failed auth can incur unmetered DB work. |
| W13 | Medium | RSVP integrity | `app/api/public/rsvp/route.ts:97–125,302–337` | Different writers allow inconsistent status/party size, lost updates and duplicate mail. |
| W14 | Medium | Seating integrity | `actions/seating.ts:1167–1206` | A table edit replaces all seat IDs, and assignments lack occupancy constraints. |
| W17 | Medium | Demo isolation | `app/[locale]/demo/find-seat/page.tsx:8–26` | Demo seating reads from an ordinary database wedding. |
| W18 | Medium | Callback redirect | `app/api/auth/callback/route.ts:12–21` | Prefix validation and URL concatenation can change the redirect authority. |
| W21 | Medium | Privacy operations | `messages/en.json:644` | Guest notice understates access and the application lacks a complete tenant deletion workflow. |
| W23 | Medium | Performance and correctness | `app/api/public/rsvp/route.ts:97–115` | RSVP name resolution reads a full wedding result set, with correctness dependent on the API row cap. |
| W24 | Medium | CSV output | `components/admin/seating-management.tsx:100–125` | Quoting cells preserves formulas entered as guest names. |
| W25 | Medium | Browser defense | `next.config.js:42–55` | The CSP builder is tested but never applied by the active proxy. |
| W26 | Medium | Settings consistency | `actions/wedding.ts:271–324` | Limits-only edits can be ignored and public wedding settings remain stale after edits. |
| W27 | Medium | ZIP lifecycle | `app/api/internal/photo-zip-worker/route.ts:81–108,381–468` | Cleanup can orphan archives and retries lack a lease token. |
| W19 | Medium | Data minimization | `actions/wedding.ts:11–44` | The server manifest registers two unguarded service-role actions that return full wedding rows. |
| W30 | Low | Build portability | `app/globals.css:1–6` | Webpack could not resolve the JS-only animation package as CSS. |
| W20 | Low | Validation and errors | `schemas/index.ts:195–204` | Static types are used as input validation on several actions, and slugs can collide with app routes. |
| W22 | Low | CI, i18n and dependencies | `.github/workflows/ci.yml:21–83` | Build secrets, unpinned workflows and undiscovered tests weaken the local and CI checks. |

## 4. Detailed findings

### W01 — Critical — Public seating includes personal RSVP bearer credentials

`actions/seating.ts:366–375`

```ts
const { data, error } = await supabase
    .from("guests")
    .select(
        `
            *,
            tables (
                id,
                number,
                shape,
                label
```

**Impact and flow.** A public visitor opens a find-seat-enabled wedding. The public branch of `requireWeddingReadAccess` authorizes the call. The query returns the guest row plus its table and seat, and the page passes the array to a client component before searching (`app/[locale]/[slug]/find-seat/page.tsx:13–29`, `app/[locale]/[slug]/page.tsx:33–38,82–89`). Browser delivery includes names, seat/table, RSVP status, party size, note, audit fields and `guest_token`. The personal-link update then treats that token as write authority for the one guest on entitled weddings (`actions/rsvp.ts:421–462`, `types/database.ts:136–150`). This can corrupt the couple's attendance/catering headcount. The UI substring search has a minimum and displayed-result cap (`components/find-seat-client.tsx:76–112`), with literal matching rather than SQL wildcards. Those controls do not reduce what arrives in the browser. Anonymous enumeration and timing controls are absent at the data boundary.

**Minimal fix.** Split authenticated roster reads from a public server-side lookup. Return only the fields needed for one matched guest's seat, use a bounded/rate-limited query, and require a personal link or secondary proof for ambiguous matches. Return a minimal DTO from the personal-link action and rotate affected tokens when deploying the fix. Use explicit no-store behavior for private bearer-link responses. **Regression.** A synthetic public page must omit tokens, notes, other guests and RSVP audit fields. A valid personal link must resolve and change only its intended guest, and a rotated token must fail. **Confidence: Confirmed.**

### W02 — Critical — Couple provisioning resets unrelated Auth accounts

`actions/wedding.ts:193–201` (the edit action repeats this at 381–389)

```ts
const { error: updateError } =
    await serviceSupabase.auth.admin.updateUserById(existingUser.id, {
        password,
        app_metadata: {
            wedding_id: wedding.id,
            role: "couple",
            couple_role: role,
        },
    });
```

**Impact and flow.** A signed-in wedding owner may create their own row under RLS (`actions/wedding.ts:62–67,102–116`, foundation migration lines 135–139). The service attempts to create the designated account and on any error checks global Auth users by email. If that email matches an existing account in the returned page, it changes the password/claims and gives the new password to the caller. For a couple on another wedding this displaces their account. For a matched platform admin, the same user ID still has a `public.admins` row and admin checks rely on that row, allowing impact across tenants. Existing sign-up configuration and Auth enumeration pages influence reachability. An operator reusing an email can trigger this accidentally without any external account. Password generation uses `crypto.getRandomValues` (`lib/generate-password.ts:1–6`). The create/edit UIs show returned credentials. No forced first-login reset or returned credential logging was found in those paths.

**Minimal fix.** Require platform-admin membership for provisioning through these actions and remove the global password-reset fallback. Use an invited, verified user plus a per-wedding membership table keyed to user ID. Revoke the prior membership on email change and keep auth provisioning outcome consistent with the wedding transaction. **Regression.** Mock an existing unrelated user and an existing platform admin. Neither account should receive a service-role password or metadata update. Allow a verified existing couple only through the explicit membership path. **Confidence: Confirmed in code. Production account eligibility, membership and reachability UNVERIFIED.**

### W03 — High — Gallery token RLS permits discovery across weddings

`supabase/schema-additions.sql:31–37`

```sql
create
policy "Public can read valid gallery tokens"
  on public.gallery_tokens for
select
    using (
    expires_at is null or expires_at > now()
    );
```

**Impact and flow.** A public database caller with the normal anon table SELECT grant can see every unexpired token row allowed by this predicate. The rule has no condition tied to possession of a specific token or membership in a wedding. Later migrations replace admin policies and remove five other public reads, leaving this rule in place. Gallery token entropy and exact matching cannot protect a credential that the table itself reveals. This affects photos marked approved/public/non-hidden across entitled weddings, with messages exposed for tokens configured to show them. Non-expiring links remain eligible until deleted.

**Minimal fix.**

```sql
drop policy if exists "Public can read valid gallery tokens" on public.gallery_tokens;
revoke select on public.gallery_tokens from anon;
```

Keep the privileged server-side validation path. Verify normal authenticated owner/admin permissions and rotate previously exposed links with short-lived object signing. **Regression.** Catalog assertions should confirm anonymous SELECT denial and removal of the PUBLIC policy. A synthetic valid bearer still opens the intended gallery through the application. **Confidence: Confirmed in repository SQL. Effective grants and live tokens UNVERIFIED.**

### W04 — High — Direct Storage writes bypass photo quotas and moderation

`supabase/schema.sql:196–202` and the parallel thumbnail policy at 226–230.

```sql
-- Storage RLS: photos bucket
-- Anyone can upload (INSERT) to photos/
create
policy "Public can upload photos"
  on storage.objects for insert
  with check (bucket_id = 'photos');
```

**Impact and flow.** A public Storage insert is authorized by bucket alone if this policy is active. The route through object insertion has no wedding/active-event verification, per-guest cap, approved state, re-encode, cleanup marker or expiration. Stored bytes can therefore accumulate with no photo rows to reconcile. The public policies are INSERT-only, so listing, downloading or overwriting existing objects is not shown by these rules. Private bucket flags control downloads but do not remove the insert policy. App uploads use generated paths, the service role and `upsert: false` (`actions/upload.ts:660–717`).

**Minimal fix.** Drop both broad Storage INSERT policies. Retain service-only uploads or use tightly scoped signed upload intents with a durable pending record and limits. Verify bucket privacy on existing projects and reconcile objects with known rows/markers. **Regression.** Verify both Storage insert policies are absent for browser roles, normal upload still works, and a simulated interrupted upload is reconciled. **Confidence: Confirmed policy in repository. Effective Storage grants and configuration UNVERIFIED.**

### W05 — High — The synchronous route rejects large albums instead of creating a job

`app/api/admin/zip/route.ts:244–250`

```ts
if (photos.length > MAX_SYNC_PHOTOS) {
    return jsonError(
        413,
        "EXPORT_TOO_LARGE",
        `This album contains more than ${MAX_SYNC_PHOTOS} photos and requires a queued export`
    );
}
```

**Impact and flow.** An authorized couple or operator selects a wedding album. The canonical route loads at most 121 qualifying rows and rejects anything above 120, while the dashboard only begins polling on a queued response (`components/admin/dashboard.tsx:815–848`). The only other checked-in queue code updates, reads, deletes or claims existing jobs. There is no enqueue producer. The canonical synchronous route authorizes the tenant but skips the `bulkPhotoExport` check present in `lib/photo-zip-auth.ts:129–139`. A couple entitled to see photos can thus bulk-export a small album even if the plan excludes it. This matters both to paid plans and delivery of a wedding's full archive.

**Minimal fix.** Use the shared ZIP gate in the canonical handler and make the over-threshold branch create/reuse a request-scoped job atomically, returning the UI's existing 202 payload. Decide whether poll access is all authorized wedding members or the requester, and verify the path wedding matches the row. Consider a byte limit alongside row count. **Regression.** Cover 120 vs. 121 photos, unsupported plan, duplicate submit and other-tenant status access. **Confidence: Confirmed.**

### W06 — High — Image decode work is weakly bounded before expensive processing

`lib/sharp.ts:75–90` (excerpt)

```ts
if (isHeicBuffer(buffer)) {
    try {
        sourceBuffer = await decodeHeicToJpeg(buffer)
    } catch (error) {
        console.error('HEIC decode failed:', error)

        throw new Error('Unable to decode HEIC/HEIF image')
    }
}
```

**Impact and flow.** An anonymous upload passes the compressed byte check and rate preflight, then fully buffers the file. The HEIC detector checks the primary BMFF brand, and `heic-convert` decodes before Sharp can apply its own pixel limit. Other formats go directly to Sharp and use its defaults. The app supplies no lower pixel limit, decoder allowlist beyond the browser MIME gate, container frame/dimension ceiling, concurrency control or decode deadline. Valid but unusually large camera images can exhaust CPU or memory as well as crafted inputs. Re-encoding to WebP keeps a raw client file or filename out of Storage. The `wp_session` tab identifier is resettable and untrusted server input. Per-wedding total cap is optional, per-guest quota is effectively per session, and upload IP selection trusts unsanitized provider-dependent header values. See `actions/upload.ts:20–34,157–175,519–549,584–640`, `lib/utils.ts:19–33`, upload hardening lines 291–399 and finalize lines 60–126.

**Minimal fix.** Bound accepted container dimensions and page count before full decode, enforce a lower `limitInputPixels`, and isolate HEIC processing behind concurrency, memory and time budgets. Add a hard per-wedding byte/object budget and use a platform-verified IP signal. Align the advertised 10 MB file cap with multipart overhead and the Vercel ingress limit. The default Vercel function body limit is 4.5 MB. A higher limit depends on account/runtime configuration, which remains UNVERIFIED. **Regression.** Check supported single-frame files, oversize header metadata, rate-bucket behavior without trusted IP, and representative iPhone uploads around the configured ingress limit. Record peak RSS and p95 decode time on the deployed function shape. [Vercel function limits](https://vercel.com/docs/functions/limitations) and [payload limit details](https://vercel.com/docs/errors/function_payload_too_large). **Confidence: Confirmed control gaps. Resource impact and platform options UNVERIFIED.**

### W07 — High — Photo deletion can lose the only reference to retained objects

`app/api/cron/cleanup-photos/route.ts:60–66`

```ts
await supabase.storage.from('photos').remove(originalPaths)
await supabase.storage.from('thumbnails').remove(thumbnailPaths)

const {error: deleteError} = await supabase
    .from('photos')
    .delete()
    .eq('wedding_id', wedding.id)
```

**Impact and flow.** The scheduled job reads a wedding's photos in one unpaginated API response. A storage failure is ignored, then a broad wedding-wide DELETE removes photo records that still have objects. An API row cap or upload between SELECT and DELETE creates the same orphan state even when selected Storage requests succeed. A DB delete failure after Storage deletion leaves broken rows instead. Manual deletion has the inverse sequence and logs Storage failures after the row is gone (`actions/admin.ts:328–394`). The couple's direct photo DELETE RLS policy likewise removes only a row (foundation lines 252–261). Wedding FKs cascade rows for settings, guests, tables, events, photos, gallery tokens, RSVP keys and ZIP records. SQL cascades do not delete Storage objects or the separate couple Auth accounts (foundation lines 6–38, RSVP migration lines 41–54, ZIP migration lines 17–25). No app-level deletion flow covers these together. Retention starts from wedding date, null/missing settings mean 90 days, zero qualifies immediately at the wedding-date boundary, and a null date skips cleanup. Mixed UTC date parsing and server-local `setDate` can shift the intended local cutoff.

**Minimal fix.** Mark a wedding or bounded photo batch deletion-pending in a transaction, preserve the exact IDs and object paths in an idempotent durable queue, and finalize only those rows after Storage results are reconciled. Stop new writes when a wedding is beyond its defined retention cutoff. Specify positive retention in wedding-local days with explicit nullable behavior. **Regression.** Inject timeout in either bucket and DB delete failure. Cover a photo arriving after selection, multiple pages, concurrent cleanup, missing/zero retention and rollover near the wedding's local midnight. **Confidence: Confirmed.**

### W10 — High — Partial seating assignment permits foreign references

`actions/seating.ts:1031–1039`

```ts
if (!seatId || !tableId) {
    const { error } = await supabase
        .from("guests")
        .update({
            table_id: tableId,
            seat_id: seatId,
        })
        .eq("id", guestId)
        .eq("wedding_id", weddingId);
```

**Impact and flow.** The action authorizes a guest's actual wedding. When one of the destination fields is absent, it persists the other field before doing destination validation. The DB foreign keys require existence and do not require the same wedding (`supabase/migrations/20260706124500_guest_seating.sql:17–25`, `supabase/migrations/20260805150237_add_new_column_to_tables.sql:17–35`). An owner who knows a foreign destination ID, or an admin with a stale UI selection, can create an inconsistent relationship. The nested service-role roster projection in W01 can then include foreign table metadata or seat index. A destination table deletion in another wedding can also change the guest's assignment. Owner-facing RLS predicates check the guest's own wedding row but do not enforce the cross-row relationship. Couple-only users cannot edit another party's seating because write actions demand owner/admin authority.

**Minimal fix.** Require a valid same-wedding destination whenever either ID is set. Canonicalize unassigning both to null, or accept an explicitly validated table-only assignment. Make the invariant a DB constraint using tenant-aware foreign keys plus a seat/table match. **Regression.** Two synthetic weddings, plus an assertion that every accepted non-null reference belongs to the authorized wedding and the seat's parent is the selected table. **Confidence: Confirmed in code/DDL.**

### W15 — High — The checked-in SQL does not reliably replay cleanly

`supabase/migrations/20260803000000_multi_tenancy_foundation.sql:210–217`

```sql
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
SELECT (auth.jwt() - > 'app_metadata' ->> 'wedding_id') ::uuid = target_wedding_id
    AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'couple';
$$;
```

**Impact and flow.** An operator following README setup reaches a split JSON operator in the foundation migration and a split named-argument operator at `supabase/migrations/20260825_photo_upload_hardening.sql:622`. Depending on the runner's transaction behavior, fresh replay fails or an environment remains partly provisioned. Migrations assume the two manually applied bootstrap files. `supabase/schema-additions.sql:11` uses a `base64url` encoder that must be checked against the target Postgres version. Foundation lines 40–93 assign all legacy rows to a wedding under the first admin and require the column even when no admin exists. This can misassign guest data on an already populated database or fail the migration entirely. Several operations require one-time application, including adding unique constraints and the table-number constraint replacement. `diff-db.txt:1–3` is a three-line binary-diff notice for generated types and contains no database dump or row data.

**Minimal fix.** Establish one fresh baseline and a separately tracked forward repair for already deployed projects. Correct both operators, use a compatible token default, audit/backfill existing tenant IDs explicitly, and define strict preconditions before any destructive rollout. **Regression.** Replay on an empty local Supabase and a seeded legacy snapshot with and without an admin. Verify function compilation, exact policies and constraints under pgTAP. [PostgreSQL binary encoding formats](https://www.postgresql.org/docs/current/functions-binarystring.html). **Confidence: Confirmed text defects and ordering assumptions. Actual runtime and deployed SQL UNVERIFIED.**

### W16 — High — No tracked Vercel schedules for retention or ZIP processing

`README.md:619–624`

```text
3. Deploy. Vercel handles the App Router and Server Actions automatically; Sharp
   needs the Node.js runtime, which is the default here (nothing to change).
4. `vercel.json` already wires up the two cron jobs:
    - `/api/cron/cleanup-photos` — daily at 03:00, deletes photos past each wedding's
      retention window
    - `/api/internal/photo-zip-worker` — every minute, processes queued ZIP exports
```

**Impact and flow.** With a deployment based only on this checkout, the two handlers exist and neither gets a tracked scheduled invocation. This leaves expired reception photos in Storage and any existing export jobs idle. An external scheduler or a distinct production revision may account for production behavior. The worker declares `maxDuration = 300` (`app/api/internal/photo-zip-worker/route.ts:14–16`), while retention has no explicit duration and processes wedding batches sequentially with no time guard. Both routes refuse unset and incorrect bearer secrets and use length checks plus `timingSafeEqual`. Vercel's minute schedule requires a plan with minute frequency. If using Vercel Cron, check how automatic `CRON_SECRET` authorization interacts with the worker's preference for a separate secret.

**Minimal fix.** Track the actual schedules and select matching authentication and a supported Vercel plan, or document the authorized external scheduler. Report last successful run, oldest pending job and retention backlog. **Regression.** Integration test missing/invalid/valid bearer, assert definitions point at real handlers, and verify a staging run records progress with synthetic jobs. [Vercel cron plan and duration limits](https://vercel.com/docs/cron-jobs/usage-and-pricing). **Confidence: Confirmed in checkout. Production scheduler, plan, max duration and invocation history UNVERIFIED.**

### W28 — High — Audited Next.js and Sharp versions have advisories on used surfaces

`package.json:37–44`

```json
"jsdom": "^30.1.0",
"lint-staged": "^17.5.1",
"lucide-react": "^0.454.0",
"next": "^16.3.5",
"next-intl": "^4.13.7",
"next-themes": "^0.4.6",
"qrcode.react": "^4.2.0",
"radix-ui": "^1.6.1",
```

**Impact and flow.** The registry audit returned 30 flagged packages: three critical, nine high and 18 moderate. Next.js 16.3.5 is in the affected App Router Server Action denial-of-service range, and the app exposes anonymous actions including photo upload and token pagination. The audit also flagged Next.js Image Optimization with a high-severity advisory. Gallery/admin components use `next/image` and `next.config.js:28–35` permits all Supabase project hostnames. The Next.js critical advisories involve runtime conditions such as `next/og`, specific `use cache` behavior or SVG optimization. Searches found no `next/og` use, no `"use cache"` directive in production code and no `dangerouslyAllowSVG` setting. Wedora-specific critical-advisory reachability stays UNVERIFIED. Sharp 0.35.4 is flagged high and processes anonymous image bytes. The other npm critical entries are transitive `cross-spawn` and `proxy-addr`, and `zod`, `shadcn` and dev-server `vite` also have high audit entries. Audit severity measures the dependency advisory. Wedora's affected configuration and reachability determine app severity.

**Minimal fix.** Upgrade Next and Sharp to releases clear of all applicable ranges and regenerate the lockfile. Prioritize public Server Action/image surfaces, check transitive parents and separate build-tool dependencies from production. Narrow image hosts and inspect the optimized-image cache policy for private media. **Regression.** Require an audited lockfile and run production-build, photo, gallery and Server Action regression checks. [Next Server Actions advisory](https://github.com/advisories/GHSA-p3m5-59mp-jv5r), [Next Image Optimization advisory](https://github.com/advisories/GHSA-cjq9-62q9-8jv4) and [Sharp advisory](https://github.com/advisories/GHSA-wq5f-xc86-pv6w). **Confidence: Confirmed package versions, advisories and used features. Vulnerability reachability beyond that remains UNVERIFIED.**

### W29 — High — Photo-row authorization does not prove ownership of the Storage object

`actions/admin.ts:369–373`

```ts
const [originalCleanup, thumbnailCleanup] = await Promise.all([
    supabase.storage.from("photos").remove([photo.original_path]),

    supabase.storage.from("thumbnails").remove([photo.thumbnail_path]),
]);
```

**Impact and flow.** The owned-photo RLS policy grants an authenticated owner writes to their wedding's photo rows (`supabase/migrations/20260803000000_multi_tenancy_foundation.sql:186–190`). Neither it nor the photo schema binds the object path or event to that wedding (`supabase/schema.sql:26–43`). The service-role methods authorize the row's wedding, then trust its path when signing or deleting (`actions/admin.ts:148–187,369–373,443–461`, `app/api/cron/cleanup-photos/route.ts:50–66`). An owner who can write their own row and knows a foreign path, such as one previously shared with them, can therefore cause a service operation against another wedding's object. This can keep access to an older shared photo or destroy the other couple's only stored copy. Current grants and existing path conventions must be verified. Authenticated owner privilege is narrower than anonymous access.

**Minimal fix.** Remove direct authenticated writes to privileged path columns. Bind row, event, wedding and generated object namespace in the DB, and verify the binding again before signing, deleting or exporting stored objects. Migrate legacy paths before strict enforcement. **Regression.** With synthetic two-tenant data, enforce DB path/tenant invariants and assert service Storage methods receive only paths under the authorized tenant's canonical namespace. **Confidence: Confirmed missing binding in application and SQL. Effective table grants UNVERIFIED.**

### W08 — Medium — Disabling a couple's login leaves a seating read path

`actions/seating.ts:175–180`

```ts
if (appMetadata.role === "couple" && appMetadata.wedding_id === weddingId) {
    return {
        user,
        role: "couple" as const,
    };
}
```

**Impact and flow.** When the public setting is false, the seating read helper permits a matching Auth user without reading the live login switch. A couple with a still-valid account can retain access to the full guest list and layout via the action boundary when the UI and photo handlers deny them. `loginCouple` itself also accepts a stale association, and `proxy.ts:91–97` redirects such a user away from login based solely on claims, which can conflict with the protected photo page redirect. An actually deleted wedding has FK cascades and the uncached data query validates the row, but cached seating can outlive direct SQL deletes because the settings absence is followed by the couple-claim branch before the cache read. Whether a deleted wedding's old cache is served depends on cache state and session. An account change also leaves the prior email account's claims in place (W02).

**Minimal fix.** Centralize the couple gate on current Auth membership, existing wedding and live switch before any private cache read, including login/redirect handling. Keep public seating permission distinct at the data boundary. Revoke membership when replacing a login. **Regression.** Assert denial for a disabled/deleted wedding with a warm cache and an otherwise-valid session. Assert couple-only seating mutations fail before service-role writes. **Confidence: Confirmed gate omission. Cache and JWT runtime behavior UNVERIFIED.**

### W09 — Medium — The application can lock out a real admin by email

`actions/auth.ts:86–93`

```ts
const { data: emailRetry, error: emailError } = await rpc.rpc<number>(
    "consume_login_rate_bucket",
    {
        p_key_hash: emailKey,
        p_limit: LOGIN_EMAIL_RATE_LIMIT_MAX,
        p_window_seconds: LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    }
);
```

**Impact and flow.** Every submitted attempt consumes the shared per-email bucket before IP validation and before knowing whether credentials are correct. An anonymous caller who knows the wedding operator's email can exhaust the app login budget for that operator, and busy Wi-Fi users can share the looser IP budget. Five email attempts and 20 IP attempts per 15 minutes are role-namespaced. Correct credentials are rejected during the email lockout, and even an IP-blocked attempt can consume another email's budget. Errors from the limiter fail closed. The app also ships a Supabase browser key and the forms invoke the same Auth service server-side, so the app limiter applies only to those Server Actions. Whether the Supabase password grant, sign-up, CAPTCHA and rate controls are enabled in the target project is UNVERIFIED. Both roles return a common invalid-credential error before role evaluation. Real timing, provider feedback and password-recovery enumeration depend on deployment and should be measured locally.

**Minimal fix.** Rate-limit trusted actor/IP before touching an email bucket and use progressive, risk-based verification to protect legitimate sign-ins. Enforce platform-side password-path controls in Supabase, apply appropriate recovery limits, and parse/normalize credentials with bounded lengths. **Regression.** Mock shared-IP, wrong-password and valid-credential paths, and assert backend RPC failures fail closed and a blocked source cannot drain unrelated email budgets. [Supabase password sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithpassword). **Confidence: Confirmed for form login. Supabase settings and header normalization UNVERIFIED.**

### W11 — Medium — Gallery token revocation and plan changes do not revoke signed images

`actions/gallery.ts:199–203`

```ts
const {photos, error} = await getCachedGalleryPage(
    galleryToken.wedding_id,
    galleryToken.photo_filter as GalleryPhotoFilter,
    offset,
);
```

**Impact and flow.** Initial page requests check plan plus expiry, and pagination checks that a live token exists and is unexpired before calling `unstable_cache`. Deletion takes effect for future authorization checks. Shared cache keys include wedding, photo filter and offset. `show_messages` redaction is applied per request (lines 212–229), so warm caches do not leak a message or author through a redacted token. Pagination omits the page's plan check, so a bearer who already used the gallery can retain pagination after entitlement changes. Moderation uses stale-while-revalidate tags (`actions/admin.ts:228–236`), allowing an old list during refresh. More importantly, the thumb and original URL TTLs are 86,400 seconds (`actions/gallery.ts:89–107`), measured from signing. After hiding a photo or revoking a token, a previously issued URL can therefore remain valid for up to nearly 24 hours if the object stays at the same path. The one-hour cache freshness setting does not shorten signed URL expiry. Failure paths distinguish invalid and expired for exact tokens. The database default is 24 random bytes if supported, so token guessing is secondary to W03. Nullable expiry permits indefinite sharing.

**Minimal fix.** Share the fresh plan/token gate with every gallery read, cap/validate pagination, expire credentials by default, invalidate moderation lists immediately, and sign for minutes or fetch through a revocable application authorization layer. Cap short signed URL TTL by the remaining token life when possible. **Regression.** Warm two caches for redacted/unredacted credentials, then assert no redaction loss, cold or warm denial after token revocation/plan downgrade, and bounded signed-file lifetime after hide. [Supabase signed-URL revocation](https://supabase.com/docs/guides/storage/security/signing-keys). **Confidence: Confirmed code. CDN and issued-URL behavior in deployment UNVERIFIED.**

### W12 — Medium — RSVP keys in URLs and unmetered failed auth

`lib/rsvp-auth.ts:126–133`

```ts
try {
    const { searchParams } = new URL(request.url);
    const fromQuery = searchParams.get("api_key")?.trim();

    if (fromQuery) {
        return fromQuery;
    }
} catch {
```

**Impact and flow.** An integration following the README can pass a wedding credential in a request URL. Browser history, same-origin Referer and operational systems that record full URLs can retain it, even though application responses use no-store. Exposure gives the recipient both read and write access to a wedding's RSVP records until revocation. A caller presenting an invalid key with a nonempty slug creates service-role DB work before throttling. Existing and missing wedding slugs yield different responses (`lib/rsvp-auth.ts:172–224`), while guest missing/ambiguous differences are available only after key authorization. Keys have 32 bytes of randomness, SHA-256 storage and a constant-time hash compare for candidate rows. Guessing full keys is not a practical primary risk. The account DB bucket is keyed only by wedding/key, so ostensibly different read/write limits share a single counter and the lower per-route threshold can unexpectedly block a mixed integration (`supabase/migrations/20260920093000_rsvp_api.sql:96–132,184–235`). The key lookup includes revoked rows and uses a four-character random lookup prefix without a uniqueness constraint, so matching prefixes can produce a multiple-row error even if one is revoked. Postgres primary/partial indexes support the intended keyed access.

**Minimal fix.** Require header credentials, retire query support compatibly and rotate keys sent through URLs. Apply a bounded trusted-IP/slug budget before auth, use uniform rejected-credential errors, and use direct indexed wedding/hash lookup or unique selector with active/revoked semantics. Separate route buckets if independent limits are promised. **Regression.** Assert query-only credentials are rejected, failed auth is throttled without a costly guest read, revoked keys fail, and mixed read/write traffic satisfies documented budgets. **Confidence: Confirmed. Historical URL logging and key exposure UNVERIFIED.**

### W13 — Medium — RSVP transitions and notifications have no shared transaction

`app/api/public/rsvp/route.ts:303–313`

```ts
.from("guests")
.update({
    rsvp_status: parsed.data.status,
    rsvp_party_size: parsed.data.partySize ?? null,
    rsvp_note: parsed.data.note ? parsed.data.note : null,
    rsvp_responded_at: new Date().toISOString(),
    rsvp_source: "api",
    rsvp_updated_by_key_id: actor.apiKeyId,
})
.eq("id", result.guest.id)
.eq("wedding_id", actor.wedding.id)
```

**Impact and flow.** The external integration, personal-link holder and admin can all write a guest RSVP. They can submit inconsistent party-size/status combinations because both schema and SQL validate eligible values individually. `pending` still receives a new response timestamp, which can be misleading for wedding planning. Concurrent writers replace the row, each public writer can notify after successful commit, and the audit records only final source and key, without an admin user ID or change history. The personal-link route does not rate-limit its writes or notifications after successful token resolution (`actions/rsvp.ts:448–489`). Normal browser/API retries can therefore produce repeated notifications and stale views. The date trend filters responses by status in its helper, so pending timestamps do not automatically imply a false trend count.

**Minimal fix.** Share a transition validator and transactional update with concurrency/version handling. Clear inappropriate fields consistently, define pending timestamp semantics, record actor/source/change in an append-only log and enqueue deduplicated notifications. **Regression.** Run table-driven transitions across all three writers, retry idempotency, outbound notification rates and a concurrent admin/integration test against synthetic data. **Confidence: Confirmed.**

### W14 — Medium — Editing a table can drop every seat assignment

`actions/seating.ts:1168–1177`

```ts
 * Rebuild seat positions.
 */
const { error: deleteSeatsError } = await supabase
    .from("table_seats")
    .delete()
    .eq("table_id", id);

if (deleteSeatsError) {
    throw new Error(deleteSeatsError.message);
}
```

**Impact and flow.** An admin edits a table. The action updates the parent, deletes the table's seat records and inserts new ones with new IDs. `ON DELETE SET NULL` drops existing guest seat assignments even if the edit only changes layout or label. A later insert failure leaves the table without seats. Separate assignment actions verify membership without checking occupancy, and no unique guest `seat_id` constraint or transactional capacity invariant appears. UI checks in `components/admin/designer/seating-designer.tsx:190–245,368–428` can be stale across two designers. `updateGuest` changes the table without clearing its old seat, and guest-plan cap reads can race concurrent inserts (`actions/seating.ts:531–550,581–619,653–759,789–799`). Table deletion intentionally leaves guests unassigned through FK actions. Table seat counts and rectangle sides should be bounded integers and verified near rounding and zero-side edges (`schemas/index.ts:133–171`, `lib/seat-generator.ts:22–76`).

**Minimal fix.** Use stable seat identities and a transaction for table changes. Constrain one guest per seat and apply capacity and plan limits under a lock. Move or clear assignments explicitly when resizing, and reject malformed or excessive side counts. **Regression.** Preserve assignments on label/layout-only edits, rollback a failed seat write, test shrinking or deleting an occupied table and prove two concurrent assignments cannot occupy the same seat. **Confidence: Confirmed.**

### W17 — Medium — The demo is connected to ordinary wedding data

`app/[locale]/demo/find-seat/page.tsx:11–17`

```ts
export default async function DemoFindSeatPage() {
    const wedding =
        await getWeddingBySlug(DEMO_WEDDING_SLUG)

    if (!wedding) {
        notFound()
    }
```

**Impact and flow.** The demo home and find-seat pages resolve a fixed slug from the same application database and load actual guests, tables and venue layout through the public seating gate. The slug matches the legacy backfill's wedding (`supabase/migrations/20260803000000_multi_tenancy_foundation.sql:48–76`). If a tenant or seeded project has actual guest rows there and enables find-seat, they appear on the public demo even if a visitor never learned the wedding URL. The demo upload form separately simulates upload in-browser, with no production storage write in its path. An operator may assume the whole section is sandboxed.

**Minimal fix.** Use immutable synthetic local data for demo seating and reuse only the view components. Remove the dependence on the historical backfill slug. **Regression.** Render both demo pages with Supabase offline and assert no calls to real data adapters and no mutations from the demo upload form. **Confidence: Confirmed code path. Identity of production demo records UNVERIFIED.**

### W18 — Medium — Auth callback uses prefix checks and unsafe string concatenation

`app/api/auth/callback/route.ts:14–21`

```ts
let safeNext = '/admin/dashboard'
if (next && (next.startsWith('/') || next.startsWith(origin))) {
    // Additional check: prevent double slashes or protocol-relative URLs
    if (!next.startsWith('//')) {
        safeNext = next
    }
}
return NextResponse.redirect(`${origin}${safeNext}`)
```

**Impact and flow.** After a successful Supabase code exchange, the callback accepts both relative and origin-prefixed values, then concatenates either to the origin. The absolute branch can change the parsed authority. A user following a successful recovery link can land away from the expected reset page after session creation. No credential-forwarding, cookie cross-domain transfer or standalone unauthenticated compromise is established. Legitimate forgot-password forms use fixed local paths (`components/admin/forgot-password-form.tsx:40–48` and the couple equivalent).

**Minimal fix.** Use an allowlist of reset/dashboard destinations and generate the final URL with `new URL(allowedPath, trustedOrigin)`. If arbitrary local routes are required, parse the final target once, require exact origin equality and validate the normalized path before redirecting. **Regression.** Unit-test the destination selector for fixed valid paths, invalid origins and malformed URL input. Simulate a successful PKCE exchange with a mock. **Confidence: Confirmed unsafe URL construction. Production PKCE and link configuration UNVERIFIED.**

### W21 — Medium — Guest notice understates who can see uploaded photos

`components/upload-form.tsx:977–984`

```tsx
<span className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">
    {t("isPublicLabel")}
</span>

<input
    {...register("isPublic")}
    id="isPublic"
    type="checkbox"
```

**Impact and flow.** A guest sees copy saying private photos are only seen by the couple (`messages/en.json:644`). The moderation and ZIP paths also authorize a platform admin and wedding owner, and issued signed URLs are usable independently of a session. Uploads default to private and require an explicit public checkbox in the normal UI (`components/upload-form.tsx:404–410,646–656`, `actions/upload.ts:536–549`). The tab-level session is stored in `sessionStorage` and the raw session ID is persisted on photo rows. The app HMACs IPs for limits and does not deliberately persist raw IPs in those tables. Provider logging and backup retention are UNVERIFIED. The app offers a seating CSV and photo ZIP, but no complete export or erasure flow covering notes, Storage, job rows, links, caches and Auth membership. The landing footer provides a contact email without linking to a privacy notice (`components/landing/SiteFooter.tsx:21–25`).

**Minimal fix.** Describe actual recipients, publication choice, retention and access/deletion contact in seating and upload flows across seven locales. Provide a tenant export/erasure workflow and document the relevant processing locations, subprocessors and terms with the project's privacy owner for EU and Swiss use. Check Supabase, Vercel and the Resend notification path (`lib/email.ts:20–43,70–84`). **Regression.** Assert opt-in copy in every locale and synthetic-tenant erasure across DB, Storage, memberships and jobs. [Supabase data residency and transfers](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq) and [Vercel data processing addendum](https://vercel.com/legal/dpa). **Confidence: Confirmed product gaps in source. Deployed contracts and policy UNVERIFIED.**

### W23 — Medium — RSVP name resolution reads an entire roster before filtering

`app/api/public/rsvp/route.ts:97–102`

```ts
const { data, error } = await service
    .from("guests")
    .select(
        "id, first_name, last_name, rsvp_status, rsvp_party_size, rsvp_note, rsvp_responded_at",
    )
    .eq("wedding_id", weddingId);
```

**Impact and flow.** Every keyed name lookup or write loads the tenant roster, then compares normalized full names in JS. A guest outside the configured API row ceiling can appear missing, or a truncated duplicate can make an ambiguous name appear unique. Every call transfers data about unrelated guests even below that ceiling. `lib/utils.ts:66–73` strips combining marks and lowercases in the server default locale. Albanian `ë/ç` and Turkish dotted capital `İ` can fold, dotless `ı` stays distinct, and Cyrillic isn't transliterated. Concatenation can also collapse different first/last splits. The existing names btree is unused by this JS comparison, and the checked-in SQL has no normalized/unaccent/trigram index.

**Minimal fix.** Accept stable guest IDs for integration writes and use an indexed normalized exact search with bounded candidates for name-only clients. Document the normalization contract and preserve ambiguous matches. **Regression and measurement.** Seed 300, 1,000 and beyond the local API row limit. Compare Unicode matches, returned bytes, p95 API time and `EXPLAIN (ANALYZE, BUFFERS)`. **Confidence: Confirmed full-roster lookup. Target row cap and query plan UNVERIFIED.**

| Performance check | Evidence and measurement |
| --- | --- |
| Gallery/slideshow | Offset pagination and only `created_at` order, two batch signing calls and repeated path scans on a cache miss (`actions/gallery.ts:37–64,81–161`). Initial page does exact count and repeats token validation (`app/[locale]/gallery/[token]/page.tsx:20–103`). Measure near/far offsets, count/signing calls, cache hit rate and time to preview. Use a cursor with `(created_at,id)` and assess a partial index on `(wedding_id,created_at,id)` for approved/public/non-hidden rows. |
| Admin moderation | Initial pages load 50 rows. `getPhotosAction` uses offset and exact count, and the dashboard batches signed URLs (`actions/admin.ts:495–623,634–699`, `components/admin/dashboard.tsx:106,937–949`). Indexes cover event, creation date, favourites and wedding independently (`supabase/schema.sql:45–47`, foundation lines 98–104). Measure DB plans and sign-request rate at 50, 500 and 1,000 photos and assert stable ties. |
| Seating designer | Dashboard fetches guests, tables and venue elements in parallel, and the admin guest list is virtualized (`app/[locale]/admin/(protected)/weddings/[weddingId]/page.tsx:82–88`, `components/admin/seating-management.tsx:417–429`). Profile RSC size, React commits and drag dropped frames for 300+ guests on mobile hardware. |
| Mobile LCP and JS | Root layout loads three font families and sends all current-locale messages. Gallery marks the main `next/image` priority, while the upload form imports compression and blueimp at module scope (`app/[locale]/layout.tsx:2–28,62–89`, `app/[locale]/gallery/[token]/slideshow-client.tsx:710–717`, `components/upload-form.tsx:25–26`). Sharp and HEIC conversion are top-level server dependencies (`lib/sharp.ts:1–2`). Measure Lighthouse LCP on throttled 4G, route chunks, translations and the contributions of framer-motion, dnd-kit and image modules. |
| Round trips, cold start, jobs | Proxy does Auth on matched requests and seating actions repeat access checks for parallel guest/table/layout queries. Admin dashboard already parallelizes its three exact counts without per-guest N+1 (`proxy.ts:18–53`, `actions/admin.ts:979–1027`). Measure warm/cold round trips, upload RSS, worker temp space, oldest-job age and limiter growth. Indexes for login/photo/RSVP bucket lookups and cleanup exist, but pruning depends on incoming traffic. See the RLS inventory and W27. |

### W24 — Medium — CSV export preserves formula-like guest names

`components/admin/seating-management.tsx:100–106`

```ts
function escapeCsvField(value: string): string {
    if (/[",\n\r]/.test(value)) {
        return `"${value.replace(/"/g, '""')}"`;
    }

    return value;
}
```

**Impact and flow.** An imported or manually entered guest name is saved as text. Export quotes for CSV shape and leaves formula-leading values for spreadsheet software to interpret when a planner opens the guest list. Fields include guest names, RSVP status, party size and table number. RSVP notes and table labels are outside this CSV (`components/admin/seating-management.tsx:108–125,644–660`). On inspected admin and gallery paths, React renders guest messages as text, and email HTML escapes guest names.

**Minimal fix.** Use a serializer with formula escaping or explicitly escape formula-leading and control characters before CSV quoting. **Regression.** Check accented names, commas and newlines round-trip, and formula-leading fields are treated as literal cells. **Confidence: Confirmed CSV behavior. Client impact depends on spreadsheet policy.**

### W25 — Medium — The active proxy does not emit the intended CSP

`next.config.js:46–54`

```js
headers: [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
    // Content-Security-Policy is set per-request in
    // middleware.ts instead (needs a fresh nonce every
    // time -- see lib/csp.ts).
],
```

**Impact and flow.** A guest or operator receives the four configured headers, while the active proxy never calls the CSP builder and never forwards the nonce that the layout reads (`proxy.ts:18–101`, `app/[locale]/layout.tsx:66–89`). This weakens protection for Auth sessions and wedding data if script injection occurs. The SSR package's installed defaults are SameSite=Lax and `httpOnly: false` (`node_modules/@supabase/ssr/dist/main/utils/constants.js:4–9` at 0.12.4). App constructors leave flags to the library. Browser recovery uses `getSession` and `updateUser`, so any cookie-model change needs an end-to-end recovery check. Hosting-layer CSP, Secure flag and HSTS are UNVERIFIED.

**Minimal fix.** Generate/apply CSP and the render nonce in the active proxy. Use a stricter referrer policy on bearer pages and verify production auth-cookie handling with the recovery flow. **Regression.** Inspect actual response headers and nonce agreement on two distinct requests. Confirm redirect responses preserve refresh cookies. **Confidence: Confirmed missing application CSP. Hosting headers and runtime cookies UNVERIFIED.**

### W26 — Medium — Photo limit edits can be ignored and public settings stay stale

`actions/wedding.ts:271–280`

```ts
const planChanged = input.plan !== undefined || input.addons !== undefined;

if (
    input.theme_hue !== undefined ||
    input.enable_find_seat !== undefined ||
    input.enable_photo_upload !== undefined ||
    input.auto_approve_uploads !== undefined ||
    input.photo_retention_days !== undefined ||
    planChanged
) {
```

**Impact and flow.** A limits-only update skips the branch where the limits are written. An edit form that always sends other fields can hide the defect. Wedding row, settings and Auth writes can partly commit if later operations fail. The update revalidates admin paths only, while public wedding cache entries use independent hourly tags (`actions/wedding.ts:11–44,259–324,407–413`). Guests can see obsolete controls until refresh. The write paths still check fresh settings for upload and personal-link RSVP. Auto-approval is disabled by default and consulted at finalize, but after opt-in any public upload for that wedding can enter the approved gallery without review (`supabase/migrations/20260921092209_auto_approve_uploads.sql:10–13,60–95,131–160`). That is the implemented product behavior.

**Minimal fix.** Parse a server-side partial schema, transact wedding/settings writes, handle limits independently and invalidate affected wedding tags. Keep Auth provisioning durable and separately recoverable. **Regression.** Save each setting by itself, fail the second update, confirm public cache refresh, and verify approved/public flags for an opted-in wedding and a moderated wedding. **Confidence: Confirmed.**

### W27 — Medium — ZIP cleanup and retries can strand or race archives

`app/api/internal/photo-zip-worker/route.ts:99–107`

```ts
for (const row of data ?? []) {
    try {
        if (row.storage_path) {
            await service.storage.from(EXPORT_BUCKET).remove([row.storage_path]);
        }

        await queueDb.from("photo_zip_exports").delete().eq("id", row.id);
    } catch (cleanupError) {
        console.error("ZIP expiry cleanup error:", {
```

**Impact and flow.** Worker GC reads expired ready jobs only. A returned SDK error can disappear into the value response and the row can be deleted while the object remains. Expired queued and failed rows have no GC here. Expired queued rows can still block the active-job unique index. SQL atomically claims with `SKIP LOCKED`, recovers stale jobs after 20 minutes and caps attempts at three. Some final writes check processing status but none fence an older claim against a newer attempt (`app/api/internal/photo-zip-worker/route.ts:381–468`). Function maxDuration of 300 seconds narrows that overlap under expected hosting. The worker buffers each photo, writes to a temporary archive with drain handling, then streams it to Storage. It has no total byte ceiling or explicit source pagination. The sync route also buffers one object at a time and pushes chunks without checking backpressure (`app/api/admin/zip/route.ts:261–401`). Both sanitize guest-derived ZIP entry names to indexed ASCII and use fixed archive attachment names. Zip-slip and user-controlled response header injection were not found in these builders (`app/api/admin/zip/route.ts:36–48`, worker lines 66–79). A status response issued before job expiry signs for five minutes, so it can outlast row expiry unless the object is removed first. Ready expiry is 24 hours after completion.

**Minimal fix.** Check SDK errors and persist retry state, GC all terminal/expired job categories, fence writes with a claimed attempt ID, limit bytes and use bounded pagination and streaming backpressure. **Regression.** Simulate returned SDK errors, concurrent claims, stale leases, expiration while polling, partial download and slow consumers. **Confidence: Confirmed code. Platform resource limits and timing windows UNVERIFIED.**

### W19 — Medium — Registered wedding actions return full rows without authorization

`actions/wedding.ts:14–22`

```ts
const supabase = createServiceClient();
const { data, error } = await supabase
    .from("weddings")
    .select("*, wedding_settings(*)")
    .eq("slug", s)
    .single();

if (error) return null;
return data;
```

**Impact and flow.** Public microsite and demo servers receive wedding emails, owner IDs and configuration with the service role. Inspected call sites select props before sending data onward. The by-ID export does the same projection with no source call site. The compiled server manifest registers both Server Actions in seven worker entries each. Neither reference identifier appeared in the 56 compiled static JS chunks. A Client Component importing either action could expose the whole row, and the registered actions lack their own caller checks. Public reference delivery and direct HTTP invocation remain UNVERIFIED.

**Minimal fix.** Move the public lookup to a server-only data module with an explicit public projection. Drop the unused by-ID export or add exact-wedding authorization if needed. Add a server-only dependency guard around the service client. **Regression.** Verify absence of owner/contact fields in public RSC and check that private helpers are absent from the generated action references. **Confidence: Confirmed privileged projections and build registration. Public reference exposure UNVERIFIED.**

### W30 — Low — Webpack cannot resolve a JavaScript plugin imported as CSS

`app/globals.css:1–6`

```css
@import "tailwindcss-animate";
@import "shadcn/tailwind.css";

@tailwind base;
@tailwind components;
@tailwind utilities;
```

**Impact and flow.** Webpack failed to resolve `tailwindcss-animate` from the stylesheet. The lockfile's v1.0.7 package publishes a JS plugin and type declaration, with no CSS entry. The Tailwind config already loads it as a JS plugin (`tailwind.config.ts:82`). That blocks the Webpack fallback for a wedding release. The default Turbopack compiler passed with the offline font fixture once Windows junction creation was available. See the verification log.

**Minimal fix.** Remove the invalid CSS-level import or use a compatible CSS animation package and one consistent Tailwind setup after checking the intended plugin behavior. **Regression.** Run the default production build and smoke-test upload, gallery and dialog animations. **Confidence: Confirmed Webpack compiler failure and package contents.**


### W20 — Low — Runtime validation and slug reservations are incomplete

`schemas/index.ts:199–204`

```ts
slug: z
    .string()
    .trim()
    .min(3, "validation.minThreeChars")
    .max(60, "validation.maxSixtyChars")
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "validation.invalidSlug"),
```

**Impact and flow.** An operator can save a slug where a static app segment wins, such as `admin`, `couple`, `gallery`, `demo` or `success`. The regex rejects Unicode and DB enforces exact uniqueness. It has no reserved list for service paths and locale codes. Test paths including `api` and `en/de/fr/it/tr/sq/mk` through both redirect and localized dispatch. Login, updateWedding, photo path/bucket, gallery offset, several seating coordinates, and ZIP IDs lack equivalent runtime schemas. The photo path helper treats any bucket except `thumbnails` as an original path before signing with the supplied bucket (`actions/admin.ts:190–220,409–421`). Current known bucket paths do not demonstrate a foreign file from that mismatch. RSVP list pagination permits effectively unbounded offsets and fractional values before reaching the DB. Some actions propagate DB exception text (`actions/rsvp.ts:230–236`, `actions/seating.ts:95–99`). Next's origin/host CSRF default applies because the app sets no `allowedOrigins` override.

**Minimal fix.** Apply shared input schemas with finite bounds and reserved slugs, derive Storage bucket names from validated photo type, validate supported UUIDs and normalize errors into stable public codes. **Regression.** Reserved routing cases and bad buckets, offsets, coordinates and IDs return safe errors before mutation. [Next.js Server Action configuration](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions). **Confidence: Confirmed omissions. Additional impact UNVERIFIED.**

### W22 — Low — CI and test discovery miss critical coverage

`.github/workflows/ci.yml:73–79`

```yaml
          # time. Set the matching repo secrets to override with
          # real values if that ever changes.
          NEXT_PUBLIC_SUPABASE_URL: ${{ secrets.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co' }}
          NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ secrets.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key' }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-service-role-key' }}
          NEXT_PUBLIC_APP_URL: ${{ secrets.NEXT_PUBLIC_APP_URL || 'https://example.com' }}
          NEXT_PUBLIC_EVENT_ID: ${{ secrets.NEXT_PUBLIC_EVENT_ID || '00000000-0000-0000-0000-000000000000' }}
```

**Impact and flow.** A build can receive real repository secrets where placeholders suffice. Actions are pinned by version tag, and workflow-level permissions depend on repository defaults. CI has no migration replay, grant test or dependency audit gate. Vitest discovers only `*.test.ts`, excluding `tests/lib/login-rate-limit-test.ts` and `tests/lib/plans.ts` (`vitest.config.mts:15`). Mocked action tests already exist in `tests/actions/auth.test.ts:3–14` and `tests/actions/seating.test.ts:3–19`. Hand-maintained Supabase types cause cast gaps around upload, login and ZIP (`actions/auth.ts:54–61`, `actions/upload.ts:93–99`, worker lines 309–312). Tracked IDE metadata, `diff-db.txt`, `nvmrc` and legacy `.eslintrc.json` coexist with the active ESLint flat config and increase drift.

**Minimal fix.** Use placeholder-only build settings, explicit least-privilege permissions and commit-pinned workflow actions. Discover the excluded tests, regenerate DB types from the verified local schema and add migration/ACL, translation and audit gates. Normalize the Node version file and remove stale scaffolding. **Regression.** CI passes without real secrets and includes both previously excluded suites, a clean locale-key comparison and SQL baseline replay. **Confidence: Confirmed.**

### Checklist disposition and scope

| Checklist area | Disposition |
| --- | --- |
| Service-role authorization and IDOR | **Confirmed** gaps for wedding Auth provisioning, private seating reads, partial assignments, gallery plan checks and photo path ownership (W02, W08, W10, W11, W29). Other explicit action/handler boundaries are in section 2. Photo ID, guest ID, event ID, API key ID and token ID checks use actual tenant matches in the normal checked paths. |
| Couple mutations, admin spoofing and proxy | **Not an issue** for a couple-only identity mutating seats in normal app actions. Write authorization requires owner/admin. Couples can deliberately moderate permitted photos and manage gallery tokens for their wedding. **Not an issue** for admin spoofing via editable user metadata, with the membership table checked live. W02 bypasses that identity assumption by changing the account itself. **Confirmed** proxy coverage is partial and API handlers authorize independently. Loopback confirmed anonymous locale/role redirects and handler guards. Authenticated refresh cookies remain UNVERIFIED. |
| RLS and DEFINER | **Confirmed** RLS declarations on every application table, public gallery and Storage policy exceptions in W03/W04, explicit sensitive RPC revokes on successful migration, and SQL replay defects W15. **Not an issue** for SQL string interpolation with request data in inspected RPCs. Database runtime permissions are UNVERIFIED. |
| Guest search and personal links | **Confirmed** roster disclosure in W01. Public UI substring search treats wildcard characters literally, caps suggestions and displays only match details, but browser props carry the roster. Personal token lookup returns one row and a uniform null for malformed, missing and disabled cases. Timing indistinguishability is UNVERIFIED. |
| Upload integrity and controls | **Confirmed** client MIME and byte limit are checked. Actual content is decoded and re-encoded, and only HEIC's principal brand is sniffed explicitly. Sharp's installed default pixel limit is 268,402,689, with no site-specific lower bound. Authoritative finalization serializes per wedding via an advisory transaction lock and rechecks settings/quotas. Marker-before-write, single original/thumbnail pair and ambiguous-commit check reduce crash risk (`actions/upload.ts:660–806`). If processing fails before marker creation, no objects are written. Orphans remain possible when no later successful preflight drains cleanup, malformed SQL impedes it or failures persist. Concurrent stale drains lack an explicit claim. Neither preflight nor finalize checks `events.active` in the event query (upload hardening lines 297–320 and auto-approve migration lines 67–93). The live wedding setting is the effective switch. Rate/IP, public moderation and cost findings are W04/W06/W26. |
| Vercel IP forwarding | **Confirmed** application precedence is `cf-connecting-ip`, then `x-real-ip`, then first `x-forwarded-for` element. Vercel documents standard forwarding normalization and that `x-real-ip` matches `x-forwarded-for`, with a separate trusted-proxy feature. Its docs do not establish provenance for the app's preferred Cloudflare header. Actual spoofability or shared address layout on the target deployment is UNVERIFIED. [Vercel request headers](https://vercel.com/docs/headers/request-headers). |
| Gallery links and signed URLs | **Not an issue** for sharing cached message redaction or serving a page through the action with a revoked/expired token after its DB check. **Confirmed** policy leak, entitlement gap and residual independently valid signed URLs (W03/W11). Token comparisons are exact indexed equality, and there is no custom timing-safe comparison for the DB token. |
| RSVP API | **Not an issue** for brute-force of generated full keys, plaintext key persistence or using one wedding's key for another wedding in the checked logic. Revocation verified via current key row before the write. **Confirmed** URL key leakage risk, failed-auth throttling gap, response differences, collision and audit/transition issues (W12/W13/W23). No app CORS allowlist or permissive Access-Control-Allow-Origin was found. Actual proxy CORS configuration and production logs are UNVERIFIED. |
| Cron, ZIP and retention | **Not an issue** for unauthenticated handler work when bearer secret is missing or mismatched in code, or for common ZIP entry/path/header injection within generated filenames. **Confirmed** scheduler absence, missing enqueue, inline versus queued differences, cleanup errors, retries and expiry assumptions (W05/W07/W16/W27). |
| Authentication and credentials | **Confirmed** provider-specific IP trust and race/lockout issues (W09), missing live access in seating/login (W08), unsafe callback handling (W18) and account-reuse issue (W02). Password is CSPRNG-generated and shown to the operator in create/edit UI (`components/admin/create-wedding-form.tsx`, `components/admin/edit-wedding-form.tsx`). Forgot-password forms use client Supabase recovery with a fixed callback and display provider errors. Recovery enumerability and actual Secure/HSTS settings are UNVERIFIED. |
| Input validation and transport | **Confirmed** configuration uses Next default Server Action origin check, 10 MB total parser cap, broad Supabase image host/path rule and four static security headers. CSP is missing on active code path (W25). **Not an issue** for direct JSX/HTML injection in inspected gallery/modal guest messages, which render as text. `dangerouslySetInnerHTML` renders demo/slug theme CSS from controlled theme values (`app/[locale]/[slug]/layout.tsx:19–28`, `lib/theme.ts`). CSV is W24. Casts, runtime validation and reserved slugs are W20/W22. |
| Demo and supply chain | **Confirmed** demo reads regular database seating data and fakes photo upload, package and release gaps W17/W22/W28/W30. **Not an issue** for a service-role key configured with a `NEXT_PUBLIC_` prefix in checked-in code. Import review found it in server code only. The placeholder build found no service-role value in static client JS. Hosted bundles and live RSC payloads remain UNVERIFIED. |
| Privacy and performance | **Confirmed** guest PII exposure, application policy and data lifecycle gaps (W01/W07/W21) plus the data-volume and pagination issues in W23. Production content, cache retention, consent/policy agreements, provider logs and runtime performance remain UNVERIFIED. |

## 5. README claims audit

| Claim and location | Result | Evidence |
| --- | --- | --- |
| Multi-tenant locale-aware wedding pages and three roles (3–7, 54–61, 158–177) | **Partially** | Segment tree and `lib/i18n.ts` establish seven locales. Tenant ownership works in many actions. Couple switch enforcement is inconsistent (W08) and multiple trust-boundary findings qualify multi-tenancy. |
| Anonymous photo flow, optimized original and 400×400 thumbnail (36–41) | **Partially** | Upload action and `lib/sharp.ts:73–105` implement compression, HEIC detection/conversion and moderation. Output thumbnail is 300×300. App limits have the gaps in W04/W06. |
| Small-album streaming and large queued ZIP (42–43) | **Partially** | Small ZIP stream and queue consumer/status implementation exist. Over-limit route returns 413 and no producer was found (W05). |
| Find-my-seat by name and drag/drop designer (44–46) | **Confirmed** | `components/find-seat-client.tsx:76–112` and `components/admin/designer/seating-designer.tsx:190–245,543` implement these. Full client roster and seating-integrity gaps remain (W01/W14). |
| Tokenized slideshow, per-link message/favourite options (47–48, 369–395) | **Partially** | Code handles photo filters, shared cache and redaction. Token exposure, stale moderation results, plan recheck gap and signed URLs qualify protection (W03/W11). |
| Every table/venue/photo mutation checks the tenant, uses service role, and is backed by RLS (66–81, 168–170) | **Partially** | Most application writes authenticate and scope. W10 and W29 leave target-reference gaps, RLS is bypassed by S, and owner/couple PostgREST policies permit some direct writes. `updateWedding` and others use the RLS client rather than a uniform action-only approach. |
| Zod is used for all input validation (78, 134) | **False** | Server exports accept runtime inputs via TS signatures or hand-written checks, e.g. `actions/wedding.ts:228–257` and `actions/gallery.ts:164–203` (W20). |
| Folder map includes `middleware.ts` and `vercel.json`, and demo uses no real data (106, 143–144) | **False** | Active file is `proxy.ts`. `vercel.json` was removed in `1ddf0fe`. Demo seating reads an ordinary slug (W17). The folder map also omits personal guest links, login Server Actions, the localized ZIP paths and status handler. |
| `types/database.ts` is hand-maintained and types lag schema (147–154) | **Confirmed** | Upload and ZIP still cast RPC/table calls. Generating types from the verified local baseline is the right comparison. |
| Role-specific behavior (164–193) and admin console restriction | **Partially** | Admin layouts check `public.admins`. Owners have RLS and action rights. Couple-only seating mutations are denied. Live read/role flaws in W02/W08 and protected photo/gallery permissions in the matrix qualify the description. |
| Environment setup list and private Storage buckets (197–247) | **Partially** | Code reads documented key classes plus `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `MAX_FILE_SIZE_MB`. Bootstrap marks all three buckets private if created as directed, and the export migration enforces existing bucket privacy. Two older inserts preserve existing flags. Exact deployed values UNVERIFIED. |
| Bootstrap then apply every migration in order (216–244) | **Partially** | The manual bootstrap is a dependency, but the list gives the wrong auto-approval migration filename and omits login, personal link and plan migrations. Malformed SQL and backfill assumptions block faithful deployment (W15). |
| Public anon key cannot read anything, and RSVP only via trusted key or admin (259–275) | **False** | Five broad reads were removed as claimed. Gallery token policy remains, public app seating ships full guest rows, and personal links can update RSVP (W01/W03). |
| Both app sign-in forms throttle five per email and 20 per IP per 15 minutes, fail closed and can't be bypassed by direct Auth (279–316) | **Partially** | Form actions implement the constants and fail closed. Email-first lockout, proxy-dependent IP and separately exposed Supabase Auth remain (W09). The actual migration is `20260922084600_login_rate_limit.sql`. |
| Moderated by default and on-demand automatic approval (322–344) | **Partially** | RPC checks live setting under quota lock and defaults false. Uploads can be seen by permitted moderation roles before approval, and auto-approve plus `is_public` publishes without review. Migration filename is stale. |
| HEIC/HEIF support with fallback (346–367) | **Confirmed** | `lib/sharp.ts:41–105` detects primary HEIC/HEIF brand and converts before Sharp. Specific device/container compatibility and runtime CPU limits remain UNVERIFIED. |
| RSVP endpoints, auth formats, write/read/list limits, revoke and errors (396–550) | **Partially** | Handlers support the documented shapes, exact per-wedding scope, active key validation, no-store and revocation. Shared bucket means thresholds are interdependent. Existing-key callers can list the full scoped roster. Plan permission errors, failed auth and personal-link behavior are missing or incomplete in README (W12/W13/W23). |
| Local scripts and change from legacy ESLint (554–568) | **Partially** | Scripts exist in `package.json:5–12` and lint passed with flat config. Old file remains. Turbopack passed with a local font fixture. The Webpack fallback fails as documented in W30. |
| Tests are only pure logic and RSVP auth (572–589) | **Partially** | Suite is offline but also mocks Auth and seating Server Actions. Two files miss discovery. No route-as-HTTP, live RLS or SQL replay coverage found. |
| Two CI jobs trigger on main pushes and PRs, with build placeholders (594–610) | **Confirmed** | Workflow triggers and steps match. Build can override placeholders with real secrets if configured. Branch-protection enforcement and deployment integration are UNVERIFIED. |
| Configured daily retention and minute worker (614–625) | **False** | The tracked config is absent (W16). |
| QR URL can use unlocalized slug (628–632) | **Partially** | Canonical paths include a locale. Proxy can redirect the bare slug, and the QR generator takes a locale. Verify browser redirect and reserved slugs on the target host. `proxy.ts:7–11,104–109`, `components/admin/qr-code-card.tsx`. |

## 6. What is done well

- Fresh Supabase session validation and current platform admin membership checks support many actions. Artifact signing generally resolves actual photo/job ownership, and RSVP writes bind target IDs to the authenticated wedding. See section 2 and W29 for the path-level exception.
- The app upload path re-encodes original and thumbnail to WebP, uses random IDs, prevents overwrites, registers a durable marker before Storage writes and preserves objects when DB commit status is ambiguous. Quota finalization uses an advisory lock and rechecks settings. `actions/upload.ts:660–806`, `supabase/migrations/20260921092209_auto_approve_uploads.sql:60–160`.
- RSVP API keys are strong, generated with cryptographic entropy and stored as hashes. A live per-wedding key check, explicit revocation and no-store responses are the right primitives. `lib/rsvp-auth.ts:25–51,197–239`, `app/api/public/rsvp/route.ts:339–342`.
- Gallery token and expiry checks are outside the shared listing/signing cache, and message redaction is applied after reading that cache for the particular token. `actions/gallery.ts:164–229`.
- Worker bearer checks fail closed and compare bytes in constant time after a length check. The SQL ZIP claim skips rows already locked by another worker. `app/api/internal/photo-zip-worker/route.ts:38–64`, `supabase/migrations/20260826_photo_zip_exports.sql:146–169`.
- Tests already cover mocked Auth/seating behavior, key hashing, HEIC detection, validation and email escaping. This suite provides useful regression points for the missing full-boundary coverage.

## 7. Roadmap

**Quick wins.** Remove public fields/tokens from guest responses and disable the unsafe provisioning fallback. Add the gallery/Storage ACL repair and remove direct writes to privileged photo paths. Patch Next/Sharp and the stylesheet import. Resolve the malformed SQL and pin recovery redirects.

**Before launch.** Replay the local schema from scratch, confirm all role and path invariants with two synthetic weddings and exercise gallery/key revocation. Build with deployment-equivalent settings. Repair retention, export enqueue, byte limits, worker scheduling and lease handling. Exercise photo crash recovery and establish privacy copy and an export/erasure process.

**Next iteration.** Consolidate memberships and validation, normalize RSVP state and idempotency with event history, add indexed search and cursor pagination, run mobile profiling, and block missing translation keys and schema drift in CI.

### Ten highest-value tests

1. **Public payload privacy.** Render find-seat and home with a synthetic wedding. Verify the page and RSC omit roster data, tokens, notes and audit fields, and public search returns the minimum authorized DTO.
2. **Auth provisioning isolation.** Mock existing admin and couple accounts in other weddings. Ensure creating/updating a wedding cannot modify those accounts or return their replacement credentials.
3. **SQL replay and grants.** Start local Supabase with the bootstrap and migrations. Assert every table has RLS. Verify policy/role ACLs and service-only DEFINER execute permissions via pgTAP, including Storage insert restrictions.
4. **Action authorization matrix.** Mock anonymous, couple, owner and global admin across two synthetic weddings. Include disabled/deleted wedding, mixed table/seat IDs, photo path binding and matching/wrong RSVP key or token IDs.
5. **Gallery cache and bearer lifecycle.** Warm all/favourites and redacted/unredacted requests, then check plan downgrade, revocation, expiry, hidden-photo behavior and the configured object URL TTL.
6. **RSVP HTTP and key boundaries.** Test GET, POST and list for invalid/revoked/wrong-wedding keys, no-store, auth rate limits, pagination bounds, Unicode ambiguity and wrong or stale guest identity.
7. **RSVP mutation integrity.** Verify shared transitions, version/concurrency handling, audit actor, quota and deduplicated notification for personal link, API and admin.
8. **Upload concurrency and compensation.** Verify byte/dimension/frame limits, trusted limiter signals, concurrent quotas, thumbnail write failure and uncertain finalize commit using synthetic images and mock Storage.
9. **ZIP and retention lifecycle.** Cover missing/invalid/matching cron/worker bearer, exactly one concurrent claim, large-job creation and poll scope, expired/partial Storage failure, and unselected rows surviving cleanup.
10. **Seating integrity under concurrency.** Enforce one guest per seat, correct same-wedding foreign keys and capacity. Preserve seat IDs across label changes and verify table deletion leaves affected guests unassigned.

## 8. Verification log

All application commands used a git-archived source copy at the reviewed revision, copied installed dependencies, loopback Supabase/App URL and placeholder environment values. No real project connection, real credential use, source file change or commit was made. Registry audit used only the dependency manifest. This review records source behavior, impact and defensive regression assertions.

### Type checking

`npx.cmd --no-install tsc --noEmit` passed (exit 0) with TypeScript 5.9.3 from the lockfile.

### Lint

`npm.cmd run lint` passed (exit 0), using ESLint 9.39.5 and the active flat config.

### Unit tests

`npm.cmd test` passed (exit 0), **113 tests in 9 files** on Vitest 4.1.11. The two excluded names and existing mocks are documented in W22.

### Production build

`npm.cmd run build` using Next.js 16.3.5 passed with junction creation available and an offline Google Fonts fixture (exit 0). Turbopack compiled the application, checked types and generated routes. The initial run in the default sandbox failed at a Windows junction for Sharp. `npm.cmd run build -- --webpack` failed first at restricted DNS for Google Fonts, then at the CSS import of `tailwindcss-animate` with font responses mocked (W30). The stock build with real Google font responses remains UNVERIFIED.

### Compiled Server Actions and client chunks

The passing build reported the proxy and all nine Route Handler files in its route inventory. The server manifest contained 42 exports, including both full-row wedding helpers (W19). The service-role sentinel and its environment variable name were absent from all 56 static JS chunks scanned. The public anon sentinel appeared in a client chunk as intended. Hosted builds and all client RSC payloads remain UNVERIFIED.

### Loopback routes and headers

Started the isolated production build on loopback with placeholder values and a loopback-only Supabase URL. The root redirected to `/en`, and anonymous admin/couple wedding requests redirected to their corresponding login pages. The code-less callback reached its fixed login failure route. The canonical ZIP route, cleanup cron and both worker methods returned 401 without credentials. The English landing returned 200. Sampled responses sent `X-Frame-Options: DENY` and `Referrer-Policy: strict-origin-when-cross-origin` and lacked CSP. Supabase-backed sessions were outside the loopback check.

### Dependency audit

`npm.cmd audit --json --registry=https://registry.npmjs.org/` finished with advisories (exit 1). Restricted DNS and default certificate validation blocked earlier attempts. The retry used Windows' trusted certificate store. Results were **30 packages**, with **3 critical, 9 high and 18 moderate**. Installed and locked versions matched for Next 16.3.5, Sharp 0.35.4, heic-convert 2.1.0, blueimp-load-image 5.16.0, browser-image-compression 2.0.2, Supabase SSR 0.12.4 and the verified toolchain. Every HTTP(S) lockfile tarball had an integrity field. Registry release listings show the three image helpers at their listed latest versions with releases several years old. That establishes slow release cadence. Maintenance status remains UNVERIFIED. [blueimp-load-image](https://www.npmjs.com/package/blueimp-load-image), [browser-image-compression](https://www.npmjs.com/package/browser-image-compression), and [heic-convert](https://www.npmjs.com/package/heic-convert?activeTab=versions).

### Database runtime

`docker info --format '{{.ServerVersion}}'` found the Docker CLI but no reachable Docker Desktop Linux engine. Supabase CLI exists, but even its version command attempted a blocked telemetry-cache write. The local `supabase start` and `supabase db lint` checks were therefore skipped. Static review covered both bootstrap SQL files and all 19 tracked migrations, with all table/policy/function families inventoried in section 2. Runtime grants, Data API behavior, Auth/Storage settings and any externally managed schema deltas require an isolated local replay or a sanitized catalog supplied by the owner.

### Translation key parity

A Node script walked leaf keys in each tracked message JSON file and compared with English (889 keys). This checks key presence, not translation meaning or ICU placeholder parity.

| Locale | Missing | Extra | Missing keys |
| --- | ---: | ---: | --- |
| de | 1 | 9 | `landing.preview.yourTable` |
| fr | 3 | 0 | `landing.preview.yourTable`, `weddings.settingsPage.rsvpApiKeyLink`, `weddings.settingsPage.rsvpApiKeyLinkDescription` |
| it | 1 | 0 | `landing.preview.yourTable` |
| mk | 1 | 0 | `landing.preview.yourTable` |
| sq | 1 | 0 | `landing.preview.yourTable` |
| tr | 1 | 0 | `landing.preview.yourTable` |

`components/landing/DashboardMetric.tsx:212` and `components/admin/edit-wedding-form.tsx:623–627` call the missing keys.

### Secrets and Git hygiene

`Get-Command` found neither gitleaks nor trufflehog. A redaction-only pattern scan used `git rev-list --objects --all` and `git cat-file --batch` to inspect 1,002 readable text blob versions among 1,012 named blob versions in 70 locally reachable commits. The only historically tracked dotenv path identified was `.env.example`. The 20 hits were example assignments or credential-shaped historical README examples. No confirmed live secret was found. Historical README candidates were at blob locations `efa1c9bb45:447`, `499640f2c8:446`, `2788283a27:406`, `d29ebcd73a:377`, `4a0810c395:380`. No candidates were tested against an external system. Unreachable objects, untracked files including local `.env`, provider configuration and binary blob content were outside this scan.

### Completion and remaining verification

Inventoried all 42 action exports across seven modules and all nine checked-in Route Handler files with 11 explicit methods. Reviewed relevant helper, query, migration/config and client serialization paths. Remaining UNVERIFIED items include the stock remote-font build, authenticated refresh cookies, hosting-layer headers, public action-reference delivery, RLS and grants, image resource budgets, production cron/plan, provider/privacy configuration and performance. Validate the regression assertions with synthetic data after correcting the release blockers.





