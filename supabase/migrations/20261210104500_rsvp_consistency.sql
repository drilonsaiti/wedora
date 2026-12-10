begin;

alter table public.guests add column rsvp_version integer not null default 0;
update public.guests set rsvp_responded_at = null, rsvp_note = null
where rsvp_status = 'pending';
update public.guests set rsvp_party_size = case when rsvp_status = 'confirmed'
    then greatest(1, least(50, coalesce(rsvp_party_size, 1))) else null end;
alter table public.guests add constraint guest_rsvp_consistent check (
    (rsvp_status = 'confirmed' and rsvp_party_size is not null and rsvp_party_size between 1 and 50
        or rsvp_status <> 'confirmed' and rsvp_party_size is null)
    and (rsvp_status <> 'pending' or (rsvp_responded_at is null and rsvp_note is null))
);

create table public.rsvp_changes (
    id uuid primary key default gen_random_uuid(),
    wedding_id uuid not null references public.weddings(id) on delete cascade,
    guest_id uuid not null references public.guests(id) on delete cascade,
    version integer not null,
    previous_status text not null,
    status text not null,
    party_size integer,
    source text not null check (source in ('admin', 'api', 'find_seat')),
    actor_user_id uuid references auth.users(id) on delete set null,
    actor_key_id uuid references public.wedding_rsvp_api_keys(id) on delete set null,
    created_at timestamptz not null default now(),
    notify_at timestamptz,
    notification_attempts integer not null default 0,
    unique (guest_id, version)
);
create index rsvp_changes_due_idx on public.rsvp_changes (notify_at) where notify_at is not null;
alter table public.rsvp_changes enable row level security;
revoke all on public.rsvp_changes from public, anon, authenticated;
grant select, insert, update, delete on public.rsvp_changes to service_role;

create function public.record_guest_rsvp(
    p_wedding_id uuid, p_guest_id uuid, p_status text, p_party_size integer, p_note text,
    p_source text, p_actor_user_id uuid, p_actor_key_id uuid, p_token uuid, p_expected_version integer
)
returns setof public.guests language plpgsql set search_path = ''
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
           or exists (select 1 from public.weddings where id = p_wedding_id and owner_user_id = p_actor_user_id)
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
        p_source, p_actor_user_id, p_actor_key_id, case when p_source <> 'admin' then pg_catalog.now() end);
    return next v_guest;
end;
$$;
revoke execute on function public.record_guest_rsvp(uuid, uuid, text, integer, text, text, uuid, uuid, uuid, integer)
    from public, anon, authenticated;
grant execute on function public.record_guest_rsvp(uuid, uuid, text, integer, text, text, uuid, uuid, uuid, integer)
    to service_role;

commit;

