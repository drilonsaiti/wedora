begin;

alter table public.tables add column if not exists label text;

-- Repair orphaned assignments from older application versions before enforcing
-- the same-wedding and unique-occupant invariants on new writes.
update public.guests g set table_id = null, seat_id = null
where g.table_id is not null and not exists (
    select 1 from public.tables t where t.id = g.table_id and t.wedding_id = g.wedding_id
);
update public.guests g set seat_id = null
where g.seat_id is not null and not exists (
    select 1 from public.table_seats s where s.id = g.seat_id and s.table_id = g.table_id
);
with duplicates as (
    select id, row_number() over (partition by seat_id order by created_at nulls last, id) as rank
    from public.guests where seat_id is not null
)
update public.guests g set seat_id = null from duplicates d where d.id = g.id and d.rank > 1;
create unique index guests_one_occupant_per_seat on public.guests (seat_id) where seat_id is not null;

create function public.guard_guest_assignment()
returns trigger language plpgsql set search_path = ''
as $$
declare
    v_capacity integer;
begin
    if new.table_id is null then
        new.seat_id := null;
        return new;
    end if;
    if tg_op = 'UPDATE' and new.table_id is distinct from old.table_id
       and new.seat_id is not distinct from old.seat_id then
        new.seat_id := null;
    end if;
    if tg_op = 'UPDATE' and new.wedding_id = old.wedding_id and new.table_id = old.table_id
       and new.seat_id is not distinct from old.seat_id then
        return new;
    end if;

    select seats into v_capacity from public.tables
    where id = new.table_id and wedding_id = new.wedding_id for update;
    if not found then
        raise exception 'Table does not belong to this wedding' using errcode = '23514';
    end if;
    if new.seat_id is not null and not exists (
        select 1 from public.table_seats where id = new.seat_id and table_id = new.table_id
    ) then
        raise exception 'Seat does not belong to this table' using errcode = '23514';
    end if;
    if (tg_op = 'INSERT' or old.table_id is distinct from new.table_id)
       and (select count(*) from public.guests where table_id = new.table_id and id <> new.id) >= v_capacity then
        raise exception 'Table is full' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger guard_guest_assignment before insert or update of wedding_id, table_id, seat_id
on public.guests for each row execute function public.guard_guest_assignment();

create function public.save_wedding_table(
    p_wedding_id uuid, p_table_id uuid, p_table jsonb, p_positions jsonb
)
returns setof public.tables
language plpgsql set search_path = ''
as $$
declare
    v_table public.tables := pg_catalog.jsonb_populate_record(null::public.tables, p_table);
begin
    if p_table_id is null then
        insert into public.tables (wedding_id, number, seats, label, shape, width, height, pos_x, pos_y)
        values (p_wedding_id, v_table.number, v_table.seats, v_table.label, v_table.shape,
            v_table.width, v_table.height, 200, 200)
        returning * into v_table;
    else
        perform 1 from public.tables where id = p_table_id and wedding_id = p_wedding_id for update;
        if not found then
            raise exception 'Table not found' using errcode = 'P0002';
        end if;
        if (select count(*) from public.guests where table_id = p_table_id) > v_table.seats then
            raise exception 'Unseat guests before shrinking this table' using errcode = '23514';
        end if;
        update public.tables set number = v_table.number, seats = v_table.seats, label = v_table.label,
            shape = v_table.shape, width = v_table.width, height = v_table.height
        where id = p_table_id and wedding_id = p_wedding_id returning * into v_table;
    end if;

    insert into public.table_seats (table_id, seat_index, relative_x, relative_y)
    select v_table.id, p.seat_index, p.relative_x, p.relative_y
    from pg_catalog.jsonb_to_recordset(p_positions) as p(seat_index integer, relative_x integer, relative_y integer)
    on conflict (table_id, seat_index) do update
        set relative_x = excluded.relative_x, relative_y = excluded.relative_y;

    delete from public.table_seats s where s.table_id = v_table.id and not exists (
        select 1 from pg_catalog.jsonb_to_recordset(p_positions) as p(seat_index integer)
        where p.seat_index = s.seat_index
    );

    return next v_table;
end;
$$;
revoke execute on function public.save_wedding_table(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_wedding_table(uuid, uuid, jsonb, jsonb) to service_role;

create function public.insert_wedding_guests(p_wedding_id uuid, p_guest_limit integer, p_rows jsonb)
returns integer language plpgsql set search_path = ''
as $$
declare
    v_remaining integer := least(pg_catalog.jsonb_array_length(p_rows), 500);
    v_inserted integer;
begin
    perform 1 from public.weddings where id = p_wedding_id for update;
    if not found then return 0; end if;
    if p_guest_limit is not null then
        v_remaining := greatest(0, least(v_remaining,
            p_guest_limit - (select count(*) from public.guests where wedding_id = p_wedding_id)));
    end if;

    insert into public.guests (wedding_id, first_name, last_name, initials, table_id)
    select p_wedding_id, r.first_name, r.last_name, '', r.table_id
    from pg_catalog.jsonb_to_recordset(p_rows) as r(first_name text, last_name text, table_id uuid)
    limit v_remaining;
    get diagnostics v_inserted = row_count;
    return v_inserted;
end;
$$;
revoke execute on function public.insert_wedding_guests(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.insert_wedding_guests(uuid, integer, jsonb) to service_role;

-- Refuse a Storage reference unless its photo and event own the object key.
alter table public.events add constraint events_wedding_identity unique (wedding_id, id);
alter table public.photos add constraint photo_event_tenant_fkey
    foreign key (wedding_id, event_id) references public.events (wedding_id, id) on delete cascade not valid;
alter table public.photos add constraint photo_object_keys_match
    check (original_path = event_id::text || '/' || id::text || '/original.webp'
       and thumbnail_path = event_id::text || '/' || id::text || '/thumbnail.webp') not valid;

create table public.storage_deletions (
    bucket text not null check (bucket in ('photos', 'thumbnails', 'photo-exports')),
    object_path text not null,
    retry_at timestamptz not null default now(),
    attempts integer not null default 0,
    primary key (bucket, object_path)
);
create index storage_deletions_retry_idx on public.storage_deletions (retry_at);
alter table public.storage_deletions enable row level security;
revoke all on public.storage_deletions from public, anon, authenticated;

create function public.enqueue_deleted_photo_objects()
returns trigger language plpgsql set search_path = ''
as $$
begin
    -- Queue canonical keys derived from the deleted row, never its stored path fields.
    insert into public.storage_deletions (bucket, object_path)
    values ('photos', old.event_id::text || '/' || old.id::text || '/original.webp'),
           ('thumbnails', old.event_id::text || '/' || old.id::text || '/thumbnail.webp')
    on conflict do nothing;
    return old;
end;
$$;
create trigger deleted_photos_enqueue_storage after delete on public.photos
for each row execute function public.enqueue_deleted_photo_objects();

-- Same advisory lock as finalize_guest_photo_upload prevents a concurrent
-- finalize from creating a new row while a wedding's album is expiring.
create function public.expire_wedding_photos(p_wedding_id uuid, p_batch integer)
returns integer language plpgsql set search_path = ''
as $$
declare
    v_count integer;
begin
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('wedora:photo-finalize:' || p_wedding_id::text, 0)) then
        return 0;
    end if;
    if not exists (
        select 1 from public.weddings w left join public.wedding_settings s on s.wedding_id = w.id
        where w.id = p_wedding_id
          and w.wedding_date + coalesce(s.photo_retention_days, 90) <= (pg_catalog.now() at time zone 'UTC')::date
    ) then return 0; end if;

    update public.events set active = false where wedding_id = p_wedding_id and active;
    with batch as (
        select id from public.photos where wedding_id = p_wedding_id
        order by created_at, id limit greatest(1, least(p_batch, 500))
    )
    delete from public.photos p using batch b where p.id = b.id;
    get diagnostics v_count = row_count;
    return v_count;
end;
$$;
revoke execute on function public.expire_wedding_photos(uuid, integer) from public, anon, authenticated;
grant execute on function public.expire_wedding_photos(uuid, integer) to service_role;

commit;

