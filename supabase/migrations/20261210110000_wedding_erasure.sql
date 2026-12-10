begin;

create table public.couple_account_deletions (
    user_id uuid primary key,
    wedding_id uuid not null
);
alter table public.couple_account_deletions enable row level security;
revoke all on public.couple_account_deletions from public, anon, authenticated;
grant select, insert, delete on public.couple_account_deletions to service_role;

create function public.erase_wedding(p_wedding_id uuid, p_actor_id uuid, p_slug text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
    v_wedding public.weddings;
begin
    if not exists (select 1 from public.admins where id = p_actor_id) then return false; end if;
    select * into v_wedding from public.weddings where id = p_wedding_id and slug = p_slug for update;
    if not found then return false; end if;

    insert into public.couple_account_deletions (user_id, wedding_id)
    select u.id, p_wedding_id from auth.users u
    where u.raw_app_meta_data ->> 'role' = 'couple'
      and u.raw_app_meta_data ->> 'wedding_id' = p_wedding_id::text
      and not exists (select 1 from public.admins a where a.id = u.id)
      and not exists (select 1 from public.weddings w where w.owner_user_id = u.id)
    on conflict do nothing;

    delete from public.weddings where id = p_wedding_id and slug = p_slug;
    return found;
end;
$$;
revoke execute on function public.erase_wedding(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.erase_wedding(uuid, uuid, text) to service_role;

commit;
