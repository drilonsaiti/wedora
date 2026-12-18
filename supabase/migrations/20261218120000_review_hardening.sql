-- Review follow-ups: tighter grants, faster policies, missing foreign-key
-- indexes, and a digest queue for photo-upload emails.
--
-- Safe to apply to a live database: it only revokes grants nothing uses,
-- recreates two policies with identical meaning, adds indexes and a new
-- table. Index builds on large tables briefly block writes to that table;
-- apply outside a busy upload window.

begin;

-- 1. The anonymous role reads nothing directly: public pages use the
--    service role on the server. RLS already denied every row; removing
--    the grants matches the other tenant tables.
revoke all on public.admins, public.weddings, public.wedding_settings, public.photo_zip_exports from anon;

-- 2. Same rules, but auth.uid() is evaluated once per statement instead
--    of once per row ("(select auth.uid())" lets Postgres cache it).
drop policy if exists "Admins can read admins" on public.admins;
create policy "Admins can read admins" on public.admins
    for select to authenticated
    using (public.is_admin() or id = (select auth.uid()));

drop policy if exists admins_manage_own_wedding on public.weddings;
create policy admins_manage_own_wedding on public.weddings
    for all to authenticated
    using (owner_user_id = (select auth.uid()) or public.is_platform_admin())
    with check (owner_user_id = (select auth.uid()) or public.is_platform_admin());

-- 3. Foreign keys without an index make deletes of the parent row (and
--    cascades from wedding erasure) scan the whole child table.
create index if not exists weddings_owner_user_id_idx on public.weddings (owner_user_id);
create index if not exists gallery_tokens_event_id_idx on public.gallery_tokens (event_id);
create index if not exists gallery_tokens_created_by_idx on public.gallery_tokens (created_by);
create index if not exists guests_rsvp_updated_by_key_id_idx on public.guests (rsvp_updated_by_key_id)
    where rsvp_updated_by_key_id is not null;
create index if not exists rsvp_changes_wedding_id_idx on public.rsvp_changes (wedding_id);
create index if not exists rsvp_changes_actor_user_id_idx on public.rsvp_changes (actor_user_id)
    where actor_user_id is not null;
create index if not exists rsvp_changes_actor_key_id_idx on public.rsvp_changes (actor_key_id)
    where actor_key_id is not null;
create index if not exists photo_zip_exports_requested_by_idx on public.photo_zip_exports (requested_by);
create index if not exists wedding_rsvp_api_keys_created_by_idx on public.wedding_rsvp_api_keys (created_by);

-- 4. The unique constraint on gallery_tokens.token already has an index.
drop index if exists public.gallery_tokens_token_idx;

-- 5. Photo-upload emails are batched per wedding. The first upload
--    schedules a digest; later uploads join it until the worker sends it.
create table public.photo_upload_notifications (
    wedding_id uuid primary key references public.weddings (id) on delete cascade,
    pending_count integer not null default 0 check (pending_count >= 0),
    latest_guest_name text check (latest_guest_name is null or char_length(latest_guest_name) <= 120),
    notify_at timestamptz not null,
    attempts integer not null default 0,
    updated_at timestamptz not null default now()
);
create index photo_upload_notifications_due_idx on public.photo_upload_notifications (notify_at);
alter table public.photo_upload_notifications enable row level security;
revoke all on public.photo_upload_notifications from public, anon, authenticated;
grant select, insert, update, delete on public.photo_upload_notifications to service_role;

create function public.enqueue_photo_upload_notification(p_wedding_id uuid, p_guest_name text, p_delay_seconds integer)
returns void
language sql security invoker set search_path = ''
as $$
    insert into public.photo_upload_notifications as n (wedding_id, pending_count, latest_guest_name, notify_at)
    values (
        p_wedding_id, 1,
        nullif(pg_catalog.btrim(pg_catalog.left(p_guest_name, 120)), ''),
        pg_catalog.now() + pg_catalog.make_interval(secs => greatest(p_delay_seconds, 0))
    )
    on conflict (wedding_id) do update
        set pending_count = n.pending_count + 1,
            latest_guest_name = coalesce(excluded.latest_guest_name, n.latest_guest_name),
            updated_at = pg_catalog.now();
$$;
revoke execute on function public.enqueue_photo_upload_notification(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.enqueue_photo_upload_notification(uuid, text, integer) to service_role;

-- Removes the photos a sent digest covered. Uploads that arrived while it
-- was being sent stay queued for the next digest.
create function public.complete_photo_upload_notification(p_wedding_id uuid, p_delivered integer, p_delay_seconds integer)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    update public.photo_upload_notifications
       set pending_count = pending_count - least(greatest(p_delivered, 0), pending_count),
           attempts = 0,
           notify_at = pg_catalog.now() + pg_catalog.make_interval(secs => greatest(p_delay_seconds, 0)),
           updated_at = pg_catalog.now()
     where wedding_id = p_wedding_id;
    delete from public.photo_upload_notifications where wedding_id = p_wedding_id and pending_count = 0;
end;
$$;
revoke execute on function public.complete_photo_upload_notification(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.complete_photo_upload_notification(uuid, integer, integer) to service_role;

-- 6. Language of the emails sent to the couple (RSVPs and photo digests).
alter table public.wedding_settings
    add column if not exists notification_locale text not null default 'en'
    check (notification_locale in ('en', 'de', 'fr', 'it', 'mk', 'sq', 'tr'));

-- Same function as before, now also saving notification_locale.
create or replace function public.save_wedding_configuration(
    p_wedding_id uuid, p_actor_id uuid, p_wedding jsonb, p_settings jsonb
)
returns uuid
language plpgsql set search_path = ''
as $$
declare
    v_id uuid := p_wedding_id;
    v_wedding public.weddings;
    v_settings public.wedding_settings;
begin
    if not exists (select 1 from public.admins where id = p_actor_id) then
        raise exception 'Forbidden' using errcode = '42501';
    end if;

    if v_id is null then
        v_wedding := pg_catalog.jsonb_populate_record(null::public.weddings, p_wedding);
        insert into public.weddings (owner_user_id, groom_name, bride_name, groom_email, bride_email,
            slug, wedding_date, plan, addons)
        values (p_actor_id, v_wedding.groom_name, v_wedding.bride_name, v_wedding.groom_email,
            v_wedding.bride_email, v_wedding.slug, v_wedding.wedding_date, v_wedding.plan, v_wedding.addons)
        returning id into v_id;

        insert into public.wedding_settings (wedding_id) values (v_id);
        insert into public.events (wedding_id, name, slug, date)
        values (v_id, v_wedding.groom_name || ' & ' || v_wedding.bride_name, v_wedding.slug, v_wedding.wedding_date);
    else
        select * into strict v_wedding from public.weddings where id = v_id for update;
        v_wedding := pg_catalog.jsonb_populate_record(v_wedding, p_wedding);
        update public.weddings set
            groom_name = v_wedding.groom_name, bride_name = v_wedding.bride_name,
            groom_email = v_wedding.groom_email, bride_email = v_wedding.bride_email,
            wedding_date = v_wedding.wedding_date, plan = v_wedding.plan, addons = v_wedding.addons
        where id = v_id;
        update public.events set name = v_wedding.groom_name || ' & ' || v_wedding.bride_name,
            date = v_wedding.wedding_date where wedding_id = v_id;
    end if;

    select * into strict v_settings from public.wedding_settings where wedding_id = v_id for update;
    v_settings := pg_catalog.jsonb_populate_record(v_settings, p_settings);
    update public.wedding_settings set
        theme_hue = v_settings.theme_hue,
        enable_find_seat = v_settings.enable_find_seat,
        enable_photo_upload = v_settings.enable_photo_upload,
        auto_approve_uploads = v_settings.auto_approve_uploads,
        max_photos_total = coalesce(v_settings.max_photos_total, 10000),
        max_photos_per_guest = v_settings.max_photos_per_guest,
        photo_retention_days = v_settings.photo_retention_days,
        notification_locale = coalesce(v_settings.notification_locale, 'en')
    where wedding_id = v_id;

    return v_id;
end;
$$;
revoke execute on function public.save_wedding_configuration(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_wedding_configuration(uuid, uuid, jsonb, jsonb) to service_role;

commit;
