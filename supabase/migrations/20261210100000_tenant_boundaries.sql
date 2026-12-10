begin;

drop policy if exists "Public can read valid gallery tokens" on public.gallery_tokens;
drop policy if exists "Public can upload photos" on storage.objects;
drop policy if exists "Public can upload thumbnails" on storage.objects;
drop policy if exists "Public can insert photos" on public.photos;
drop policy if exists "couple_delete_photos" on public.photos;

revoke all on public.gallery_tokens, public.photos from anon;
revoke insert, update, delete, truncate on public.weddings, public.wedding_settings,
    public.events, public.guests, public.tables, public.table_seats,
    public.venue_elements, public.photos, public.gallery_tokens from authenticated;

update storage.buckets set public = false where id in ('photos', 'thumbnails', 'photo-exports');

alter function public.is_admin() set search_path = '';
-- Some deployed baselines use is_admin directly and omit the wrapper.
create or replace function public.is_platform_admin()
returns boolean language sql stable security invoker set search_path = ''
as $$ select public.is_admin() $$;
alter function public.is_wedding_owner(uuid) set search_path = '';
revoke execute on function public.is_admin(), public.is_platform_admin(),
    public.is_wedding_owner(uuid) from public, anon;
grant execute on function public.is_admin(), public.is_platform_admin(),
    public.is_wedding_owner(uuid) to authenticated, service_role;

create or replace function public.is_couple_for_wedding(target_wedding_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
    select (auth.jwt() -> 'app_metadata' ->> 'role') = 'couple'
       and (auth.jwt() -> 'app_metadata' ->> 'wedding_id') = target_wedding_id::text
       and exists (
           select 1
           from public.weddings w
           join public.wedding_settings s on s.wedding_id = w.id
           join auth.users u on u.id = auth.uid()
           where w.id = target_wedding_id and s.enable_couple_login
             and u.raw_app_meta_data ->> 'role' = 'couple'
             and u.raw_app_meta_data ->> 'wedding_id' = target_wedding_id::text
             and u.raw_app_meta_data ->> 'must_change_password' is distinct from 'true'
             and pg_catalog.lower(u.email) in (pg_catalog.lower(w.groom_email), pg_catalog.lower(w.bride_email))
       );
$$;
revoke execute on function public.is_couple_for_wedding(uuid) from public, anon;
grant execute on function public.is_couple_for_wedding(uuid) to authenticated, service_role;

-- Both the index and the input use the same Unicode folding rules.
create function public.normalize_wedora_guest_name(value text)
returns text
language sql immutable strict set search_path = ''
as $$
    select pg_catalog.btrim(pg_catalog.lower(pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(normalize(value, NFD), U&'[\0300-\036f]', '', 'g'),
        '[[:space:]]+', ' ', 'g'
    )));
$$;
create index guests_wedding_normalized_name_idx
on public.guests (wedding_id, public.normalize_wedora_guest_name(first_name || ' ' || last_name));

create function public.lookup_wedding_guest_ids(p_wedding_id uuid, p_name text, p_public boolean)
returns table (id uuid)
language sql stable set search_path = ''
as $$
    select g.id from public.guests g
    where g.wedding_id = p_wedding_id
      and pg_catalog.char_length(p_name) between 3 and 150
      and public.normalize_wedora_guest_name(g.first_name || ' ' || g.last_name)
          = public.normalize_wedora_guest_name(p_name)
      and (not p_public or exists (
          select 1 from public.wedding_settings s
          where s.wedding_id = g.wedding_id and s.enable_find_seat
      ))
    limit 2;
$$;
revoke execute on function public.lookup_wedding_guest_ids(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.lookup_wedding_guest_ids(uuid, text, boolean) to service_role;

create index photos_moderation_page_idx
on public.photos (wedding_id, created_at desc, id desc);
create index photos_public_gallery_page_idx
on public.photos (wedding_id, created_at, id)
where approved and is_public and not hidden;

-- Null retention historically meant 90 days. Zero and negative values are invalid,
-- and must not cause an immediate retrospective purge.
update public.wedding_settings set photo_retention_days = 90 where photo_retention_days <= 0;
update public.wedding_settings set max_photos_total = 10000 where max_photos_total is null;
alter table public.wedding_settings add constraint wedding_settings_retention_positive
    check (photo_retention_days is null or photo_retention_days between 1 and 3650) not valid;
alter table public.wedding_settings add constraint wedding_settings_photo_limits_positive
    check ((max_photos_total is null or max_photos_total between 1 and 10000)
        and (max_photos_per_guest is null or max_photos_per_guest between 1 and 100)) not valid;

create function public.save_wedding_configuration(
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
        photo_retention_days = v_settings.photo_retention_days
    where wedding_id = v_id;

    return v_id;
end;
$$;
revoke execute on function public.save_wedding_configuration(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_wedding_configuration(uuid, uuid, jsonb, jsonb) to service_role;

commit;

