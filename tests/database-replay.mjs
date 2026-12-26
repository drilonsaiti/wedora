import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

const db = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
try {
    await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        create schema auth;
        create schema storage;
        create table auth.users (
            id uuid primary key default gen_random_uuid(), email text, raw_app_meta_data jsonb default '{}'
        );
        create function auth.uid() returns uuid language sql stable
            as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
        create function auth.jwt() returns jsonb language sql stable
            as 'select coalesce(nullif(current_setting(''request.jwt.claims'', true), '''')::jsonb, ''{}''::jsonb)';
        create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
        create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
        alter table storage.objects enable row level security;
        grant usage on schema public, auth, storage to anon, authenticated, service_role;
        alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
    `);
    const migrations = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
    for (const file of ["schema.sql", "schema-additions.sql", ...migrations.map((name) => "migrations/" + name)]) {
        try {
            await db.exec(await readFile("supabase/" + file, "utf8"));
        } catch (error) {
            throw new Error(file + ": " + error.message, { cause: error });
        }
    }

    const rights = await db.query(`
        select
            not has_table_privilege('anon', 'public.gallery_tokens', 'select') as tokens_private,
            not has_table_privilege('authenticated', 'public.photos', 'select,insert,update,delete') as photos_private,
            not has_table_privilege('authenticated', 'public.guests', 'select,insert,update,delete') as guests_private,
            not has_function_privilege('anon', 'public.lookup_wedding_guest_ids(uuid,text,boolean)', 'execute') as lookup_private,
            not has_function_privilege('authenticated', 'public.finalize_guest_photo_upload(uuid,uuid,uuid,text,text,text,text,text,bigint,integer,integer,boolean)', 'execute') as upload_private,
            not exists (select from pg_policies where schemaname = 'storage' and cmd = 'INSERT') as storage_private
    `);
    assert.ok(Object.values(rights.rows[0]).every(Boolean), "Tenant and Storage grants are restricted");

    const [{ id: operator }] = (await db.query("insert into auth.users (email) values ('operator@example.test') returning id")).rows;
    await db.query("insert into public.admins (id, email) values ($1, 'operator@example.test')", [operator]);
    const create = async (slug, date) => (await db.query(
        "select public.save_wedding_configuration(null, $1, $2, $3) as id",
        [operator, { slug, wedding_date: date, plan: "unlimited", addons: [], groom_name: "Alex", bride_name: "Sam" },
            { enable_find_seat: true, enable_photo_upload: true }],
    )).rows[0].id;
    const wedding = await create("synthetic-one", "2099-01-01");
    const other = await create("synthetic-two", "2099-01-01");

    const coupleMetadata = { role: "couple", wedding_id: wedding };
    const [{ id: couple }] = (await db.query(
        "insert into auth.users (email, raw_app_meta_data) values ('couple@example.test', $1) returning id", [coupleMetadata],
    )).rows;
    await db.query("update public.weddings set groom_email = 'couple@example.test' where id = $1", [wedding]);
    await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
        [couple, JSON.stringify({ app_metadata: coupleMetadata })]);
    const coupleAccess = async () => (await db.query("select public.is_couple_for_wedding($1) as allowed", [wedding])).rows[0].allowed;
    assert.equal(await coupleAccess(), false);
    await db.query("update public.wedding_settings set enable_couple_login = true where wedding_id = $1", [wedding]);
    assert.equal(await coupleAccess(), true);
    await db.query("update auth.users set raw_app_meta_data = $1 where id = $2", [{ ...coupleMetadata, wedding_id: other }, couple]);
    assert.equal(await coupleAccess(), false);

    const { rows: [{ id: table }] } = await db.query(
        "select id from public.save_wedding_table($1, null, $2, $3)",
        [wedding, { number: 1, seats: 1, shape: "square", width: 100, height: 100 },
            [{ seat_index: 0, relative_x: 0, relative_y: 0 }]],
    );
    const [{ id: seat }] = (await db.query("select id from public.table_seats where table_id = $1", [table])).rows;
    const guests = await db.query("select public.insert_wedding_guests($1, 1, $2) as count", [
        wedding, [{ first_name: "Besartë", last_name: "Çela", table_id: table }, { first_name: "Next", last_name: "Guest" }],
    ]);
    assert.equal(guests.rows[0].count, 1);
    const lookup = await db.query("select id from public.lookup_wedding_guest_ids($1, 'besarte cela', true)", [wedding]);
    assert.equal(lookup.rows.length, 1);
    const guest = lookup.rows[0].id;
    await db.query("update public.guests set seat_id = $1 where id = $2", [seat, guest]);
    await db.query("select public.save_wedding_table($1, $2, $3, $4)", [
        wedding, table, { number: 1, seats: 1, label: "Updated", shape: "square", width: 100, height: 100 },
        [{ seat_index: 0, relative_x: 12, relative_y: 8 }],
    ]);
    assert.equal((await db.query("select seat_id from public.guests where id = $1", [guest])).rows[0].seat_id, seat);
    assert.equal((await db.query("select id from public.lookup_wedding_guest_ids($1, 'besarte cela', true)", [other])).rows.length, 0);

    const change = "select rsvp_version as version from public.record_guest_rsvp($1,$2,'confirmed',null,null,'admin',$3,null,null,0)";
    assert.equal((await db.query(change, [wedding, guest, operator])).rows[0].version, 1);
    assert.equal((await db.query(change, [wedding, guest, operator])).rows[0].version, 1);
    assert.equal((await db.query("select count(*)::int as count from public.rsvp_changes")).rows[0].count, 1);

    const enqueue = "select public.enqueue_photo_zip_export($1,$2,'all',150) as id";
    const pending = (await db.query(enqueue, [wedding, operator])).rows[0].id;
    assert.equal((await db.query(enqueue, [wedding, operator])).rows[0].id, pending);
    const claim = async () => (await db.query("select id, attempts, lease_id from public.claim_photo_zip_export()")).rows[0];
    const savePart = async (lease, path, last) => (await db.query(
        "select public.save_photo_zip_part($1, $2, 75, 1000, $3) as saved", [lease, path, last])).rows[0].saved;
    const reserve = (path) => db.query(
        "insert into public.storage_deletions (bucket, object_path, retry_at) values ('photo-exports', $1, now() + interval '1 hour')", [path]);
    const deletions = async () => (await db.query(
        "select object_path from public.storage_deletions where bucket = 'photo-exports' and retry_at <= now() order by object_path")).rows.map((row) => row.object_path);

    const first = await claim();
    assert.equal(first.id, pending);
    assert.equal(first.attempts, 1);
    assert.equal(await claim(), undefined, "a running export cannot be claimed twice");
    await reserve("export/one.zip");
    assert.equal(await savePart(first.lease_id, "export/one.zip", pending), true);
    assert.equal((await db.query("select count(*)::int as count from public.storage_deletions")).rows[0].count, 0, "a saved part is kept");
    await db.query("update public.photo_zip_exports set status = 'queued', lease_id = null, available_at = now() where id = $1", [pending]);
    const second = await claim();
    assert.equal(second.attempts, 1, "progress resets the attempt counter");
    assert.equal(await savePart(first.lease_id, "export/late.zip", pending), false, "a run that lost its lease cannot add parts");
    assert.equal(await savePart(second.lease_id, "export/two.zip", pending), true);
    assert.deepEqual((await db.query("select part_number from public.photo_zip_parts order by part_number")).rows, [{ part_number: 1 }, { part_number: 2 }]);
    await db.query(`update public.photo_zip_exports set status = 'ready', lease_id = null, completed_at = now(),
        archive_photo_count = 150 where id = $1`, [pending]);
    assert.equal((await db.query(enqueue, [wedding, operator])).rows[0].id, pending, "a fresh export is offered again");
    await db.query("delete from public.photo_zip_exports where id = $1", [pending]);
    assert.deepEqual(await deletions(), ["export/one.zip", "export/two.zip"], "removing an export queues its files");

    // Guest upload, exactly as the app runs it. Definitions alone are not
    // enough: this function once failed on every call without a test noticing.
    const [{ id: uploadEvent }] = (await db.query("select id from public.events where wedding_id = $1", [wedding])).rows;
    const begin = async (session, network = "n".repeat(32)) => (await db.query(
        "select ok, wedding_id, code from public.begin_guest_photo_upload($1, $2, $3, $4, 5, 6, 60)",
        [uploadEvent, session, session.padEnd(32, "-"), network])).rows[0];
    assert.deepEqual(await begin("browser-one"), { ok: true, wedding_id: wedding, code: null });
    for (let i = 0; i < 4; i++) await begin("browser-one");
    assert.equal((await begin("browser-one")).code, "RATE_LIMITED", "one browser is limited");
    assert.equal((await begin("browser-two")).ok, true, "another browser on the same network is not");
    assert.equal((await begin("browser-three")).code, "RATE_LIMITED", "the network limit applies");
    const upload = (await db.query("select gen_random_uuid() as id")).rows[0].id;
    const uploadPaths = ["original", "thumbnail"].map((name) => `${uploadEvent}/${upload}/${name}.webp`);
    await db.query("select public.register_photo_upload_cleanup_job($1, $2, $3)", [upload, ...uploadPaths]);
    assert.deepEqual((await db.query("select * from public.finalize_guest_photo_upload($1,$2,$3,'browser-one','Ana','Congratulations',$4,$5,1000,10,10,true)",
        [upload, uploadEvent, wedding, ...uploadPaths])).rows, [{ ok: true, code: null }]);
    await db.query("select public.complete_photo_upload_cleanup_job($1)", [upload]);
    assert.equal((await db.query("select * from public.get_stale_photo_upload_cleanup_jobs(10, 0)")).rows.length, 0);
    await db.query("update public.wedding_settings set max_photos_per_guest = 1 where wedding_id = $1", [wedding]);
    assert.equal((await begin("browser-one", null)).code, "PHOTO_LIMIT_REACHED");

    // RSVP emails: replies of one wedding are collected and claimed once.
    const replies = async () => (await db.query("select * from public.claim_rsvp_notifications(20, 600)")).rows;
    const token = (await db.query("select guest_token from public.guests where id = $1", [guest])).rows[0].guest_token;
    const reply = (status, version) => db.query(
        "select public.record_guest_rsvp($1,$2,$3,null,null,'find_seat',null,null,$4,$5)", [wedding, guest, status, token, version]);
    await reply("declined", 1);
    await reply("confirmed", 2);
    assert.deepEqual(await replies(), [], "replies wait before they are sent");
    await db.query("update public.rsvp_changes set notify_at = now() where version = 2");
    const claimed = await replies();
    assert.deepEqual(claimed.map((row) => [row.status, row.is_current]), [["declined", false], ["confirmed", true]]);
    assert.deepEqual(await replies(), [], "a second worker cannot send the same replies");
    await db.query("select public.finish_rsvp_notifications($1, true)", [claimed.map((row) => row.change_id)]);
    assert.equal((await db.query("select count(*)::int as count from public.rsvp_changes where notify_at is not null")).rows[0].count, 0);

    // Direct Data API access as each kind of account (policies checked with the grants restored).
    await db.query("grant select on public.guests, public.photos, public.wedding_settings to authenticated");
    const [{ id: creator }] = (await db.query("insert into auth.users (email) values ('former@example.test') returning id")).rows;
    await db.query("update public.weddings set owner_user_id = $1 where id = $2", [creator, wedding]);
    await db.query("update auth.users set raw_app_meta_data = $1 where id = $2", [coupleMetadata, couple]);
    const visible = async (id, metadata = {}) => {
        await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
            [id, JSON.stringify({ app_metadata: metadata })]);
        await db.exec("set role authenticated");
        const { rows: [row] } = await db.query(`select (select count(*)::int from public.weddings) as weddings,
            (select count(*)::int from public.guests) as guests, (select count(*)::int from public.photos) as photos,
            (select count(*)::int from public.wedding_settings) as settings`);
        await db.exec("reset role");
        return row;
    };
    assert.deepEqual(await visible(operator), { weddings: 2, guests: 1, photos: 1, settings: 2 });
    assert.deepEqual(await visible(couple, coupleMetadata), { weddings: 0, guests: 1, photos: 1, settings: 1 });
    assert.deepEqual(await visible(couple, { ...coupleMetadata, wedding_id: other }), { weddings: 0, guests: 0, photos: 0, settings: 0 });
    assert.deepEqual(await visible(creator), { weddings: 0, guests: 0, photos: 0, settings: 0 }, "creating a wedding grants no access by itself");
    await db.query("revoke select on public.guests, public.photos, public.wedding_settings from authenticated");
    await assert.rejects(db.query("select public.record_guest_rsvp($1,$2,'declined',null,null,'admin',$3,null,null,null)",
        [wedding, guest, creator]), /not authorized/);
    await db.query("update public.weddings set owner_user_id = $1 where id = $2", [operator, wedding]);

    const [{ id: event }] = (await db.query("select id from public.events where wedding_id = $1", [other])).rows;
    const [{ id: photoId }] = (await db.query("select gen_random_uuid() as id")).rows;
    const original = event + "/" + photoId + "/original.webp";
    const thumbnail = event + "/" + photoId + "/thumbnail.webp";
    await db.query(`insert into public.photos (id, wedding_id, event_id, uploaded_by_session,
        original_path, thumbnail_path, mime_type, file_size)
        values ($1,$2,$3,'synthetic-session',$4,$5,'image/webp',100)`, [photoId, other, event, original, thumbnail]);
    await db.query("update public.weddings set wedding_date = '2000-01-01' where id = $1", [other]);
    assert.equal((await db.query("select public.expire_wedding_photos($1, 100) as count", [other])).rows[0].count, 1);
    assert.equal((await db.query("select active from public.events where id = $1", [event])).rows[0].active, false);
    assert.equal((await db.query("select count(*)::int as count from public.storage_deletions where object_path in ($1,$2)",
        [original, thumbnail])).rows[0].count, 2);
    assert.equal((await db.query("select public.erase_wedding($1, $2, 'synthetic-two') as erased", [other, operator])).rows[0].erased, true);
    assert.equal((await db.query("select id from public.weddings where id = $1", [wedding])).rows.length, 1);
    await db.query("select public.prune_wedora_rate_limits()");

    // Photo-upload emails: uploads join one pending digest per wedding.
    const queued = async () => (await db.query(
        "select pending_count, latest_guest_name from public.photo_upload_notifications where wedding_id = $1", [wedding],
    )).rows[0];
    await db.query("select public.enqueue_photo_upload_notification($1, 'Ana', 900)", [wedding]);
    await db.query("select public.enqueue_photo_upload_notification($1, null, 900)", [wedding]);
    await db.query("select public.enqueue_photo_upload_notification($1, ' Ben ', 900)", [wedding]);
    assert.deepEqual(await queued(), { pending_count: 3, latest_guest_name: "Ben" });
    await db.query("select public.complete_photo_upload_notification($1, 2, 900)", [wedding]);
    assert.equal((await queued()).pending_count, 1, "uploads during a send stay queued");
    await db.query("select public.complete_photo_upload_notification($1, 5, 900)", [wedding]);
    assert.equal(await queued(), undefined, "a fully delivered digest is removed");
    assert.ok(!(await db.query(`select has_function_privilege('anon', 'public.enqueue_photo_upload_notification(uuid,text,integer)', 'execute')
        or has_table_privilege('authenticated', 'public.photo_upload_notifications', 'select') as open`)).rows[0].open,
        "notification queue is private");

    const emailLocale = async () => (await db.query(
        "select notification_locale from public.wedding_settings where wedding_id = $1", [wedding])).rows[0].notification_locale;
    assert.equal(await emailLocale(), "en");
    await db.query("select public.save_wedding_configuration($1, $2, '{}', $3)", [wedding, operator, { notification_locale: "mk" }]);
    assert.equal(await emailLocale(), "mk");
    await assert.rejects(db.query("select public.save_wedding_configuration($1, $2, '{}', $3)",
        [wedding, operator, { notification_locale: "xx" }]), "unknown email languages are rejected");

    // Event details, the reply deadline and reminders.
    {
        const saveSettings = (settings) => db.query("select public.save_wedding_configuration($1, $2, '{}', $3)", [wedding, operator, settings]);
        const storedSettings = async () => (await db.query("select * from public.wedding_settings where wedding_id = $1", [wedding])).rows[0];
        await saveSettings({ venue_name: "Hotel Panorama", event_time: "16:00", program: "16:00 Ceremony", theme_hue: 210 });
        await saveSettings({ venue_address: "Tetovo" });
        const kept = await storedSettings();
        assert.deepEqual([kept.venue_name, kept.venue_address, kept.event_time, kept.program, kept.theme_hue, kept.notification_locale, kept.enable_reminders],
            ["Hotel Panorama", "Tetovo", "16:00:00", "16:00 Ceremony", 210, "mk", true], "saving one detail keeps the others");
        await saveSettings({ venue_name: null });
        assert.equal((await storedSettings()).venue_name, null, "a detail can be cleared");
        await assert.rejects(saveSettings({ program: "x".repeat(1001) }), "a programme has a maximum length");

        const token = (await db.query("select guest_token from public.guests where id = $1", [guest])).rows[0].guest_token;
        const reply = (status, source = "find_seat") => db.query(
            "select rsvp_status, rsvp_version from public.record_guest_rsvp($1,$2,$3,2,null,$4,$5,null,$6,null)",
            [wedding, guest, status, source, source === "admin" ? operator : null, source === "admin" ? null : token]);
        const deadline = (days) => db.query("update public.wedding_settings set rsvp_deadline = (now() at time zone 'UTC')::date + $2::int where wedding_id = $1", [wedding, days]);
        await saveSettings({ enable_find_seat: true });
        await deadline(0);
        await reply("declined");
        const lastDay = (await reply("confirmed")).rows[0];
        await deadline(-1);
        await assert.rejects(reply("declined"), (error) => error.code === "WD001", "replies are closed the day after the deadline");
        assert.deepEqual((await reply("confirmed")).rows[0], lastDay, "sending the same answer again is still fine");
        assert.equal((await reply("declined", "admin")).rows[0].rsvp_status, "declined", "staff can still record a late change");

        await db.query("update public.weddings set wedding_date = '2030-06-20' where id = $1", [wedding]);
        await db.query("update public.wedding_settings set rsvp_deadline = '2030-05-20', photo_retention_days = 90 where wedding_id = $1", [wedding]);
        await db.query("insert into public.guests (wedding_id, first_name, last_name, initials) values ($1, 'Open', 'Reply', 'OR')", [wedding]);
        const claim = async (today) => (await db.query("select kind, due_on::text, attempts from public.claim_wedding_reminders($1, 50) where wedding_id = $2",
            [today, wedding])).rows;
        assert.deepEqual(await claim("2030-05-10"), [], "nothing is due ten days before the deadline");
        assert.deepEqual(await claim("2030-05-13"), [{ kind: "rsvp_reminder", due_on: "2030-05-20", attempts: 1 }]);
        assert.deepEqual(await claim("2030-05-13"), [], "a second worker does not get the same reminder");
        await db.query("update public.wedding_reminders set retry_at = now() - interval '1 second'");
        assert.equal((await claim("2030-05-14"))[0].attempts, 2, "an unsent reminder is tried again");
        await db.query("update public.wedding_reminders set sent_at = now(), retry_at = now() - interval '1 second'");
        assert.deepEqual(await claim("2030-05-15"), [], "a sent reminder is never repeated");
        await db.query("update public.wedding_settings set rsvp_deadline = '2030-05-25' where wedding_id = $1", [wedding]);
        assert.equal((await claim("2030-05-20"))[0].due_on, "2030-05-25", "a moved deadline is announced again");
        assert.deepEqual((await claim("2030-05-26")).map((row) => row.kind), ["rsvp_closed"]);
        await saveSettings({ enable_reminders: false });
        assert.deepEqual(await claim("2030-06-15"), [], "reminders can be switched off");
        await db.query(`insert into public.photos (id, wedding_id, event_id, uploaded_by_session, original_path, thumbnail_path, mime_type, file_size)
            select p.id, $1, e.id, 's', e.id || '/' || p.id || '/original.webp', e.id || '/' || p.id || '/thumbnail.webp', 'image/webp', 1
            from public.events e cross join (select gen_random_uuid() as id) p where e.wedding_id = $1`, [wedding]);
        assert.deepEqual((await claim("2030-09-04")).map((row) => [row.kind, row.due_on]), [["album_two_weeks", "2030-09-18"]],
            "the album warning is sent even when reminders are off");
        assert.deepEqual((await claim("2030-09-15")).map((row) => row.kind), ["album_last_days"]);
        assert.deepEqual((await db.query("select * from public.wedding_rsvp_totals($1)", [wedding])).rows[0],
            { invited: 2, confirmed: 0, declined: 1, pending: 1, people: 0, unseated: 0, notes: 0 });
        assert.ok(!(await db.query(`select has_table_privilege('authenticated', 'public.wedding_reminders', 'select')
            or has_function_privilege('authenticated', 'public.wedding_rsvp_totals(uuid)', 'execute')
            or has_function_privilege('anon', 'public.claim_wedding_reminders(date,integer)', 'execute') as open`)).rows[0].open,
            "reminders are private");

        const usage = async () => (await db.query("select photos, guests, seating, personal_links from public.wedding_plan_usage() where wedding_id = $1", [wedding])).rows[0];
        assert.deepEqual([(await usage()).photos, (await usage()).guests, (await usage()).personal_links], [true, 2, false],
            "the last reply came from staff, not through a personal link");
        await deadline(5);
        await reply("confirmed");
        assert.equal((await usage()).personal_links, true, "a reply through a personal link is recognized");
        await db.query("update public.wedding_settings set plan_confirmed_at = now() where wedding_id = $1", [wedding]);
        assert.equal(await usage(), undefined, "a chosen plan is not questioned again");
        assert.ok(!(await db.query("select has_function_privilege('authenticated', 'public.wedding_plan_usage()', 'execute') as open")).rows[0].open);
    }

    console.log(`Replayed ${migrations.length} migrations and verified permissions, access rules, seating, uploads, RSVP, multi-part exports, email digests, reply deadlines, reminders and plan use.`);
} catch (error) {
    console.error(error.message);
    if (error.where) console.error(error.where);
    process.exitCode = 1;
} finally {
    await db.close();
}

