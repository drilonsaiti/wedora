-- Event details for guests, an RSVP deadline and automatic reminder emails.
--
-- Only adds columns, one table and functions. Every new detail is empty, so
-- existing weddings look the same to guests until an operator fills one in.
-- Two emails start for existing weddings too: the final numbers in the week
-- before the wedding, and the warning before an album is deleted.

begin;

-- 1. Settings. event_time is the local time at the venue, without a zone.
alter table public.wedding_settings
    add column venue_name text check (char_length(venue_name) between 1 and 120),
    add column venue_address text check (char_length(venue_address) between 1 and 200),
    add column event_time time(0),
    add column program text check (char_length(program) between 1 and 1000),
    add column rsvp_deadline date,
    add column enable_reminders boolean not null default true;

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
        notification_locale = coalesce(v_settings.notification_locale, 'en'),
        venue_name = v_settings.venue_name,
        venue_address = v_settings.venue_address,
        event_time = v_settings.event_time,
        program = v_settings.program,
        rsvp_deadline = v_settings.rsvp_deadline,
        enable_reminders = coalesce(v_settings.enable_reminders, true)
    where wedding_id = v_id;

    return v_id;
end;
$$;

-- 2. After the deadline guests can no longer change their reply. The whole
--    deadline day still counts (UTC). Operators can always record one.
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
    if p_source <> 'admin' and exists (
        select 1 from public.wedding_settings
        where wedding_id = p_wedding_id and rsvp_deadline < (pg_catalog.now() at time zone 'UTC')::date
    ) then
        raise exception 'RSVP deadline has passed' using errcode = 'WD001';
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

-- 3. Which reminder was sent for which date. Moving a deadline or a wedding
--    changes due_on, so the couple is reminded again for the new date.
create table public.wedding_reminders (
    wedding_id uuid not null references public.weddings (id) on delete cascade,
    kind text not null check (kind in ('rsvp_reminder', 'rsvp_closed', 'wedding_week', 'album_two_weeks', 'album_last_days')),
    due_on date not null,
    attempts integer not null default 1,
    retry_at timestamptz not null,
    sent_at timestamptz,
    primary key (wedding_id, kind, due_on)
);
alter table public.wedding_reminders enable row level security;
revoke all on public.wedding_reminders from public, anon, authenticated;
grant select, insert, update, delete on public.wedding_reminders to service_role;

-- Returns the reminders due today that nobody has sent yet, and reserves
-- them, so overlapping workers cannot send one twice.
create function public.claim_wedding_reminders(p_today date, p_limit integer)
returns table (wedding_id uuid, kind text, due_on date, attempts integer)
language sql set search_path = ''
as $$
    with due as (
        select s.wedding_id, 'rsvp_reminder' as kind, s.rsvp_deadline as due_on
        from public.wedding_settings s
        where s.enable_reminders and s.rsvp_deadline - p_today between 1 and 7
          and exists (select 1 from public.guests g where g.wedding_id = s.wedding_id and g.rsvp_status = 'pending')
        union all
        select s.wedding_id, 'rsvp_closed', s.rsvp_deadline
        from public.wedding_settings s join public.weddings w on w.id = s.wedding_id
        where s.enable_reminders and p_today - s.rsvp_deadline between 1 and 3 and w.wedding_date >= p_today
          and exists (select 1 from public.guests g where g.wedding_id = s.wedding_id)
        union all
        select w.id, 'wedding_week', w.wedding_date
        from public.weddings w join public.wedding_settings s on s.wedding_id = w.id
        where s.enable_reminders and w.wedding_date - p_today between 1 and 7
          and exists (select 1 from public.guests g where g.wedding_id = w.id and g.rsvp_status = 'confirmed')
        union all
        -- Not optional: without this email an album would disappear unannounced.
        select w.id, case when d.delete_on - p_today <= 3 then 'album_last_days' else 'album_two_weeks' end, d.delete_on
        from public.weddings w join public.wedding_settings s on s.wedding_id = w.id
        cross join lateral (select w.wedding_date + coalesce(s.photo_retention_days, 90) as delete_on) d
        where d.delete_on - p_today between 1 and 14
          and exists (select 1 from public.photos p where p.wedding_id = w.id)
    ), waiting as (
        select d.* from due d
        where not exists (
            select 1 from public.wedding_reminders r
            where r.wedding_id = d.wedding_id and r.kind = d.kind and r.due_on = d.due_on
              and (r.sent_at is not null or r.retry_at > pg_catalog.now() or r.attempts >= 6))
        order by d.due_on, d.wedding_id, d.kind limit p_limit
    )
    insert into public.wedding_reminders as r (wedding_id, kind, due_on, retry_at)
    select w.wedding_id, w.kind, w.due_on, pg_catalog.now() + interval '15 minutes' from waiting w
    -- Tries again after 15 minutes, then 30, 60 and so on, about 8 hours in total.
    on conflict on constraint wedding_reminders_pkey do update
        set attempts = r.attempts + 1,
            retry_at = pg_catalog.now() + interval '15 minutes' * pg_catalog.power(2, r.attempts)
        where r.sent_at is null and r.retry_at <= pg_catalog.now() and r.attempts < 6
    returning r.wedding_id, r.kind, r.due_on, r.attempts;
$$;
revoke all on function public.claim_wedding_reminders(date, integer) from public, anon, authenticated;
grant execute on function public.claim_wedding_reminders(date, integer) to service_role;

-- The numbers a couple passes on to the venue.
create function public.wedding_rsvp_totals(p_wedding_id uuid)
returns table (invited integer, confirmed integer, declined integer, pending integer, people integer, unseated integer, notes integer)
language sql stable set search_path = ''
as $$
    select count(*)::integer,
        (count(*) filter (where g.rsvp_status = 'confirmed'))::integer,
        (count(*) filter (where g.rsvp_status = 'declined'))::integer,
        (count(*) filter (where g.rsvp_status = 'pending'))::integer,
        coalesce(sum(coalesce(g.rsvp_party_size, 1)) filter (where g.rsvp_status = 'confirmed'), 0)::integer,
        (count(*) filter (where g.rsvp_status = 'confirmed' and g.table_id is null))::integer,
        (count(*) filter (where g.rsvp_note is not null))::integer
    from public.guests g where g.wedding_id = p_wedding_id;
$$;
revoke all on function public.wedding_rsvp_totals(uuid) from public, anon, authenticated;
grant execute on function public.wedding_rsvp_totals(uuid) to service_role;

commit;
