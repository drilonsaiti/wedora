-- Audit follow-ups, all found by running the app against a real database:
--   1. guest photo uploads failed on every request
--   2. access rules ran three functions per row, so counting photos timed out
--   3. removed operators kept access to weddings they had created
--   4. albums above 350 MB could never be exported
--   5. every RSVP sent its own email
--
-- Safe to apply to a live database. Deploy the app right after: until then
-- photo exports pause and the old dashboard shows 0 guests and photos.

begin;

-- 1. "wedding_id" is also an output column of this function, so the
--    unqualified "where wedding_id = ..." was ambiguous and raised an error.
--    Every column now names its table. Old rate-limit rows are removed by
--    prune_wedora_rate_limits(), so uploads no longer do that themselves.
create or replace function public.begin_guest_photo_upload(
    p_event_id uuid,
    p_session_id text,
    p_session_key_hash text,
    p_ip_key_hash text default null,
    p_session_limit integer default 5,
    p_ip_limit integer default 180,
    p_window_seconds integer default 60
)
returns table (ok boolean, wedding_id uuid, code text, retry_after_seconds integer)
language plpgsql security definer set search_path = ''
as $$
declare
    v_wedding_id uuid;
    v_enabled boolean;
    v_max_total integer;
    v_max_per_guest integer;
    v_retry integer;
begin
    if p_session_id is null or pg_catalog.length(pg_catalog.btrim(p_session_id)) < 8 then
        return query select false, null::uuid, 'INVALID_FILE'::text, null::integer;
        return;
    end if;

    select e.wedding_id, s.enable_photo_upload, s.max_photos_total, s.max_photos_per_guest
    into v_wedding_id, v_enabled, v_max_total, v_max_per_guest
    from public.events e
    left join public.wedding_settings s on s.wedding_id = e.wedding_id
    where e.id = p_event_id;
    if not found then
        return query select false, null::uuid, 'INVALID_EVENT'::text, null::integer;
        return;
    end if;
    if not coalesce(v_enabled, false) then
        return query select false, v_wedding_id, 'UPLOAD_DISABLED'::text, null::integer;
        return;
    end if;

    -- Early answers for the guest. finalize_guest_photo_upload() repeats both
    -- checks under a lock, so parallel uploads cannot slip past them.
    if v_max_total is not null
       and (select count(*) from public.photos p where p.wedding_id = v_wedding_id) >= v_max_total then
        return query select false, v_wedding_id, 'WEDDING_LIMIT_REACHED'::text, null::integer;
        return;
    end if;
    if v_max_per_guest is not null
       and (select count(*) from public.photos p
            where p.wedding_id = v_wedding_id and p.uploaded_by_session = p_session_id) >= v_max_per_guest then
        return query select false, v_wedding_id, 'PHOTO_LIMIT_REACHED'::text, null::integer;
        return;
    end if;

    v_retry := public.consume_photo_upload_rate_bucket(
        v_wedding_id, 'session', p_session_key_hash, p_session_limit, p_window_seconds);
    if v_retry = 0 and p_ip_key_hash is not null then
        v_retry := public.consume_photo_upload_rate_bucket(
            v_wedding_id, 'ip', p_ip_key_hash, p_ip_limit, p_window_seconds);
    end if;
    if v_retry > 0 then
        return query select false, v_wedding_id, 'RATE_LIMITED'::text, v_retry;
        return;
    end if;

    return query select true, v_wedding_id, null::text, null::integer;
end;
$$;
revoke all on function public.begin_guest_photo_upload(uuid, text, text, text, integer, integer, integer)
    from public, anon, authenticated;
grant execute on function public.begin_guest_photo_upload(uuid, text, text, text, integer, integer, integer)
    to service_role;

-- 2 + 3. Access rules. "(select ...)" runs once per query instead of once
--    per row: counting 300,000 photos went from 25 seconds to under one.
--    Having created a wedding no longer grants access on its own; only
--    accounts listed in public.admins are operators.
create function public.couple_wedding_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
    select w.id from public.weddings w
    where w.id = nullif(auth.jwt() -> 'app_metadata' ->> 'wedding_id', '')::uuid
      and public.is_couple_for_wedding(w.id);
$$;
revoke all on function public.couple_wedding_id() from public, anon;
grant execute on function public.couple_wedding_id() to authenticated, service_role;

do $$
declare
    v_policy record;
    v_table text;
begin
    for v_policy in
        select tablename, policyname from pg_catalog.pg_policies
        where schemaname = 'public' and tablename in ('events', 'gallery_tokens', 'guests', 'photos',
            'table_seats', 'tables', 'venue_elements', 'wedding_settings', 'weddings')
    loop
        execute pg_catalog.format('drop policy %I on public.%I', v_policy.policyname, v_policy.tablename);
    end loop;

    foreach v_table in array array['events', 'gallery_tokens', 'guests', 'photos', 'table_seats', 'tables',
        'venue_elements', 'wedding_settings', 'weddings']
    loop
        execute pg_catalog.format('create policy operators_manage on public.%I for all to authenticated
            using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()))', v_table);
    end loop;

    foreach v_table in array array['guests', 'photos', 'tables', 'wedding_settings']
    loop
        execute pg_catalog.format('create policy couple_read on public.%I for select to authenticated
            using (wedding_id = (select public.couple_wedding_id()))', v_table);
    end loop;
end;
$$;
drop function if exists public.is_wedding_owner(uuid);

drop policy if exists "Admins can read admins" on public.admins;
create policy "Admins can read admins" on public.admins
    for select to authenticated
    using ((select public.is_admin()) or id = (select auth.uid()));

--    The app reads guests, photos and plans on the server after its own
--    access check. No browser needs these tables, so signed-in accounts can
--    no longer query them directly (guest notes, private links, load).
revoke all on public.events, public.gallery_tokens, public.guests, public.photos, public.table_seats,
    public.tables, public.venue_elements, public.wedding_settings, public.photo_zip_exports from authenticated;
revoke all on public.admins, public.weddings from authenticated;
grant select on public.admins, public.weddings to authenticated;

-- 4. Exports are built in parts that fit Storage and the server's disk. A
--    run that hits its time limit saves what it has and the next continues.
delete from public.photo_zip_exports where storage_path is not null;
drop trigger if exists retire_zip_object on public.photo_zip_exports;
drop function if exists public.enqueue_retired_zip_object();
alter table public.photo_zip_exports drop column storage_path, add column lease_id uuid;

create table public.photo_zip_parts (
    export_id uuid not null references public.photo_zip_exports (id) on delete cascade,
    part_number integer not null check (part_number > 0),
    object_path text not null unique,
    photo_count integer not null check (photo_count > 0),
    byte_size bigint not null check (byte_size > 0),
    last_photo_id uuid not null,
    primary key (export_id, part_number)
);
alter table public.photo_zip_parts enable row level security;
revoke all on public.photo_zip_parts from public, anon, authenticated;
grant select, insert, update, delete on public.photo_zip_parts to service_role;

create function public.enqueue_retired_zip_part()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    insert into public.storage_deletions (bucket, object_path) values ('photo-exports', old.object_path)
    on conflict (bucket, object_path) do update set retry_at = pg_catalog.now();
    return null;
end;
$$;
revoke all on function public.enqueue_retired_zip_part() from public, anon, authenticated;
create trigger retire_zip_part after delete on public.photo_zip_parts
    for each row execute function public.enqueue_retired_zip_part();

create or replace function public.claim_photo_zip_export()
returns setof public.photo_zip_exports
language plpgsql security definer set search_path = ''
as $$
declare
    v_id uuid;
begin
    update public.photo_zip_exports set
        status = case when attempts >= 3 then 'failed' else 'queued' end,
        error_code = 'WORKER_TIMEOUT', heartbeat_at = null, lease_id = null
    where status = 'processing' and heartbeat_at < pg_catalog.now() - interval '15 minutes';

    select id into v_id from public.photo_zip_exports
    where status = 'queued' and available_at <= pg_catalog.now() and expires_at > pg_catalog.now() and attempts < 3
    order by available_at, created_at, id for update skip locked limit 1;
    if not found then return; end if;

    return query update public.photo_zip_exports set
        status = 'processing', attempts = attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
        started_at = coalesce(started_at, pg_catalog.now()), heartbeat_at = pg_catalog.now(),
        error_code = null, error_detail = null
    where id = v_id returning *;
end;
$$;

--    Records a stored part. The worker reserves the object in
--    storage_deletions before uploading it, so a crash in between never
--    leaves a forgotten file; this call lifts that reservation.
create function public.save_photo_zip_part(
    p_lease_id uuid, p_object_path text, p_photo_count integer, p_byte_size bigint, p_last_photo_id uuid
)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
    v_export uuid;
begin
    update public.photo_zip_exports set attempts = 0, heartbeat_at = pg_catalog.now()
    where lease_id = p_lease_id and status = 'processing' returning id into v_export;
    if not found then return false; end if;

    insert into public.photo_zip_parts (export_id, part_number, object_path, photo_count, byte_size, last_photo_id)
    select v_export, coalesce(max(p.part_number), 0) + 1, p_object_path, p_photo_count, p_byte_size, p_last_photo_id
    from public.photo_zip_parts p where p.export_id = v_export;
    delete from public.storage_deletions where bucket = 'photo-exports' and object_path = p_object_path;
    return true;
end;
$$;
revoke all on function public.save_photo_zip_part(uuid, text, integer, bigint, uuid) from public, anon, authenticated;
grant execute on function public.save_photo_zip_part(uuid, text, integer, bigint, uuid) to service_role;

--    Asking again shortly after an export finished returns that export
--    instead of building the same album a second time.
create or replace function public.enqueue_photo_zip_export(
    p_wedding_id uuid, p_requested_by uuid, p_filter text, p_count integer
)
returns uuid
language plpgsql set search_path = ''
as $$
declare
    v_id uuid;
begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
        'wedora:zip:' || p_wedding_id::text || ':' || p_requested_by::text || ':' || p_filter, 0));
    update public.photo_zip_exports set status = 'failed', error_code = 'EXPORT_EXPIRED'
    where wedding_id = p_wedding_id and requested_by = p_requested_by and filter = p_filter
      and status in ('queued', 'processing') and expires_at <= pg_catalog.now();

    select e.id into v_id from public.photo_zip_exports e
    where e.wedding_id = p_wedding_id and e.requested_by = p_requested_by and e.filter = p_filter
      and e.expires_at > pg_catalog.now()
      and (e.status in ('queued', 'processing')
           or (e.status = 'ready' and e.archive_photo_count = p_count
               and e.completed_at > pg_catalog.now() - interval '30 minutes'))
    order by e.created_at desc limit 1;
    if found then return v_id; end if;

    insert into public.photo_zip_exports (wedding_id, requested_by, filter, requested_photo_count)
    values (p_wedding_id, p_requested_by, p_filter, p_count) returning id into v_id;
    return v_id;
end;
$$;

-- 5. Replies wait up to ten minutes and share one email per wedding.
--    Recording an RSVP as staff now requires an operator account (see 3).
create or replace function public.record_guest_rsvp(
    p_wedding_id uuid, p_guest_id uuid, p_status text, p_party_size integer, p_note text, p_source text,
    p_actor_user_id uuid, p_actor_key_id uuid, p_token uuid, p_expected_version integer
)
returns setof public.guests
language plpgsql set search_path = ''
as $$
declare
    v_guest public.guests;
    v_before text;
    v_party integer := case when p_status = 'confirmed' then greatest(1, coalesce(p_party_size, 1)) end;
    v_note text := case when p_status <> 'pending' then nullif(pg_catalog.btrim(p_note), '') end;
begin
    select * into v_guest from public.guests
    where wedding_id = p_wedding_id and id = p_guest_id for update;
    if not found then raise exception 'Guest not found' using errcode = 'P0002'; end if;

    if not coalesce(case p_source
      when 'admin' then exists (select 1 from public.admins where id = p_actor_user_id)
      when 'api' then exists (select 1 from public.wedding_rsvp_api_keys
           where id = p_actor_key_id and wedding_id = p_wedding_id and revoked_at is null)
      when 'find_seat' then p_token = v_guest.guest_token and exists (
           select 1 from public.wedding_settings where wedding_id = p_wedding_id and enable_find_seat)
      else false end, false) then raise exception 'RSVP not authorized' using errcode = '42501';
    end if;

    if v_guest.rsvp_status = p_status and v_guest.rsvp_party_size is not distinct from v_party
       and v_guest.rsvp_note is not distinct from v_note then
        return next v_guest;
        return;
    end if;
    if p_expected_version is not null and p_expected_version <> v_guest.rsvp_version then
        raise exception 'RSVP was changed elsewhere' using errcode = '40001';
    end if;

    v_before := v_guest.rsvp_status;
    update public.guests set
        rsvp_status = p_status, rsvp_party_size = v_party, rsvp_note = v_note,
        rsvp_responded_at = case when p_status <> 'pending' then pg_catalog.now() end,
        rsvp_source = p_source, rsvp_updated_by_key_id = p_actor_key_id,
        rsvp_version = v_guest.rsvp_version + 1
    where id = p_guest_id and wedding_id = p_wedding_id
    returning * into v_guest;

    insert into public.rsvp_changes (wedding_id, guest_id, version, previous_status, status, party_size,
        source, actor_user_id, actor_key_id, notify_at)
    values (p_wedding_id, p_guest_id, v_guest.rsvp_version, v_before, p_status, v_party,
        p_source, p_actor_user_id, p_actor_key_id,
        case when p_source <> 'admin' then pg_catalog.now() + interval '10 minutes' end);
    return next v_guest;
end;
$$;

--    Takes every waiting reply of the weddings whose oldest one is due, and
--    marks them as being sent so an overlapping run cannot send them too.
create function public.claim_rsvp_notifications(p_weddings integer, p_claim_seconds integer)
returns table (wedding_id uuid, change_id uuid, attempts integer, is_current boolean,
    guest_name text, status text, party_size integer)
language sql set search_path = ''
as $$
    with due as (
        select c.wedding_id from public.rsvp_changes c
        where c.notify_at <= pg_catalog.now()
        group by c.wedding_id order by min(c.notify_at) limit p_weddings
    ), claimed as (
        update public.rsvp_changes c
        set notify_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_claim_seconds),
            notification_attempts = c.notification_attempts + 1
        from due
        where c.wedding_id = due.wedding_id and c.notify_at is not null
          and (c.notify_at <= pg_catalog.now() or c.notification_attempts = 0)
        returning c.id, c.wedding_id, c.guest_id, c.version, c.status, c.party_size, c.created_at, c.notification_attempts
    )
    select c.wedding_id, c.id, c.notification_attempts, g.rsvp_version = c.version,
        g.first_name || ' ' || g.last_name, c.status, c.party_size
    from claimed c join public.guests g on g.id = c.guest_id
    order by c.wedding_id, c.created_at, c.id;
$$;
revoke all on function public.claim_rsvp_notifications(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_rsvp_notifications(integer, integer) to service_role;

create function public.finish_rsvp_notifications(p_change_ids uuid[], p_delivered boolean)
returns void
language sql set search_path = ''
as $$
    update public.rsvp_changes
    set notify_at = case when not p_delivered and notification_attempts < 6
        then pg_catalog.now() + pg_catalog.make_interval(mins => (2 ^ notification_attempts)::integer) end
    where id = any (p_change_ids);
$$;
revoke all on function public.finish_rsvp_notifications(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.finish_rsvp_notifications(uuid[], boolean) to service_role;

commit;
