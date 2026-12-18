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
            not has_table_privilege('authenticated', 'public.photos', 'insert,update,delete') as paths_private,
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
    const job = (await db.query("select id, attempts, storage_path from public.claim_photo_zip_export()")).rows[0];
    assert.equal(job.id, pending);
    assert.equal(job.attempts, 1);
    await db.query("delete from public.photo_zip_exports where id = $1", [job.id]);
    assert.equal((await db.query("select object_path from public.storage_deletions")).rows[0].object_path, job.storage_path);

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

    console.log(`Replayed ${migrations.length} migrations and verified permissions, seating, RSVP, ZIP lifecycle and photo email digests.`);
} catch (error) {
    console.error(error.message);
    if (error.where) console.error(error.where);
    process.exitCode = 1;
} finally {
    await db.close();
}

