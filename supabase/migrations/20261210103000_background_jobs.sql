begin;

grant select, insert, update, delete on public.storage_deletions to service_role;

create function public.list_due_photo_retention()
returns table (id uuid)
language sql stable set search_path = ''
as $$
    select w.id from public.weddings w
    left join public.wedding_settings s on s.wedding_id = w.id
    where w.wedding_date + coalesce(s.photo_retention_days, 90) <= (pg_catalog.now() at time zone 'UTC')::date
      and (exists (select 1 from public.photos p where p.wedding_id = w.id)
        or exists (select 1 from public.events e where e.wedding_id = w.id and e.active))
    order by w.wedding_date, w.id limit 25;
$$;
revoke execute on function public.list_due_photo_retention() from public, anon, authenticated;
grant execute on function public.list_due_photo_retention() to service_role;

create function public.guard_photo_upload()
returns trigger language plpgsql set search_path = ''
as $$
begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wedora:photo-finalize:' || new.wedding_id::text, 0));
    if not exists (
        select 1 from public.events e
        join public.weddings w on w.id = e.wedding_id
        join public.wedding_settings s on s.wedding_id = w.id
        where e.id = new.event_id and w.id = new.wedding_id and e.active and s.enable_photo_upload
          and (w.wedding_date is null or w.wedding_date + coalesce(s.photo_retention_days, 90) >
               (pg_catalog.now() at time zone 'UTC')::date)
    ) then raise exception 'Upload window is closed' using errcode = '23514'; end if;

    if (select count(*) from public.photos where wedding_id = new.wedding_id) >= 10000 then
        raise exception 'Wedding photo quota reached' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger guard_photo_upload before insert on public.photos
for each row execute function public.guard_photo_upload();

alter table public.photo_zip_exports add column available_at timestamptz not null default now();
create index photo_zip_exports_available_idx on public.photo_zip_exports (available_at, created_at)
    where status = 'queued';

create function public.enqueue_photo_zip_export(p_wedding_id uuid, p_requested_by uuid, p_filter text, p_count integer)
returns uuid language plpgsql set search_path = ''
as $$
declare
    v_id uuid;
begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
        'wedora:zip:' || p_wedding_id::text || ':' || p_requested_by::text || ':' || p_filter, 0));
    update public.photo_zip_exports set status = 'failed', error_code = 'EXPORT_EXPIRED'
    where wedding_id = p_wedding_id and requested_by = p_requested_by and filter = p_filter
      and status in ('queued', 'processing') and expires_at <= pg_catalog.now();

    select id into v_id from public.photo_zip_exports
    where wedding_id = p_wedding_id and requested_by = p_requested_by and filter = p_filter
      and status in ('queued', 'processing') and expires_at > pg_catalog.now();
    if found then return v_id; end if;

    insert into public.photo_zip_exports (wedding_id, requested_by, filter, requested_photo_count)
    values (p_wedding_id, p_requested_by, p_filter, p_count) returning id into v_id;
    return v_id;
end;
$$;
revoke execute on function public.enqueue_photo_zip_export(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.enqueue_photo_zip_export(uuid, uuid, text, integer) to service_role;

create or replace function public.claim_photo_zip_export()
returns setof public.photo_zip_exports language plpgsql security definer set search_path = ''
as $$
declare
    v_id uuid;
begin
    update public.photo_zip_exports set
        status = case when attempts >= 3 then 'failed' else 'queued' end,
        error_code = 'WORKER_TIMEOUT',
        heartbeat_at = null, storage_path = null
    where status = 'processing' and heartbeat_at < pg_catalog.now() - interval '15 minutes';

    select id into v_id from public.photo_zip_exports
    where status = 'queued' and available_at <= pg_catalog.now() and expires_at > pg_catalog.now() and attempts < 3
    order by available_at, created_at, id for update skip locked limit 1;
    if not found then return; end if;

    return query update public.photo_zip_exports set status = 'processing',
        attempts = attempts + 1, started_at = pg_catalog.now(), heartbeat_at = pg_catalog.now(),
        error_code = null, error_detail = null,
        storage_path = wedding_id::text || '/' || id::text || '/' || (attempts + 1)::text || '.zip'
    where id = v_id returning *;
end;
$$;
revoke execute on function public.claim_photo_zip_export() from public, anon, authenticated;
grant execute on function public.claim_photo_zip_export() to service_role;

create function public.enqueue_retired_zip_object()
returns trigger language plpgsql set search_path = ''
as $$
begin
    if old.storage_path is not null and (tg_op = 'DELETE' or old.storage_path is distinct from new.storage_path)
       and old.storage_path in (
            old.wedding_id::text || '/' || old.id::text || '.zip',
            old.wedding_id::text || '/' || old.id::text || '/' || old.attempts::text || '.zip'
       ) then
        insert into public.storage_deletions (bucket, object_path) values ('photo-exports', old.storage_path)
        on conflict do nothing;
    end if;
    return null;
end;
$$;
create trigger retire_zip_object after update of storage_path or delete on public.photo_zip_exports
for each row execute function public.enqueue_retired_zip_object();

create function public.prune_wedora_rate_limits()
returns void language sql set search_path = ''
as $prune$
    delete from public.login_rate_limits where ctid in (
        select ctid from public.login_rate_limits where updated_at < pg_catalog.now() - interval '7 days'
        order by updated_at limit 500 for update skip locked);
    delete from public.photo_upload_rate_limits where ctid in (
        select ctid from public.photo_upload_rate_limits where updated_at < pg_catalog.now() - interval '7 days'
        order by updated_at limit 500 for update skip locked);
    delete from public.rsvp_api_rate_limits where ctid in (
        select ctid from public.rsvp_api_rate_limits where updated_at < pg_catalog.now() - interval '7 days'
        order by updated_at limit 500 for update skip locked);
$prune$;
revoke execute on function public.prune_wedora_rate_limits() from public, anon, authenticated;
grant execute on function public.prune_wedora_rate_limits() to service_role;

commit;

