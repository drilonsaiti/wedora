-- Repairs what "Quick edit" on the weddings list could overwrite: the plan,
-- the add-ons and with them how long photos are kept.

begin;

-- 1. Basic keeps albums for 30 days but does not include photos. A wedding
--    with photos, on Basic, with exactly 30 days was therefore reset. Keep its
--    album until an operator has chosen the right plan. Only makes it longer.
update public.wedding_settings s set photo_retention_days = 365
from public.weddings w
where w.id = s.wedding_id and w.plan = 'basic' and s.photo_retention_days = 30
  and not w.addons && array['photoGallery', 'extendedStorage']
  and exists (select 1 from public.photos p where p.wedding_id = w.id);

-- 2. Set once an operator has chosen the plan, which ends the check below.
alter table public.wedding_settings add column plan_confirmed_at timestamptz;

-- What each wedding has actually used. lib/plan-check.ts compares it with the
-- plan: Basic, for example, never lets anyone add tables or photos.
create function public.wedding_plan_usage()
returns table (wedding_id uuid, photos boolean, guests integer, seating boolean, gallery boolean, personal_links boolean, api boolean)
language sql stable set search_path = ''
as $$
    select s.wedding_id,
        exists (select 1 from public.photos p where p.wedding_id = s.wedding_id),
        coalesce(g.total, 0),
        exists (select 1 from public.tables t where t.wedding_id = s.wedding_id)
            or exists (select 1 from public.venue_elements v where v.wedding_id = s.wedding_id),
        exists (select 1 from public.gallery_tokens k where k.wedding_id = s.wedding_id),
        coalesce(g.replied_by_link, false),
        exists (select 1 from public.wedding_rsvp_api_keys a where a.wedding_id = s.wedding_id and a.revoked_at is null)
    from public.wedding_settings s
    left join (
        select wedding_id, count(*)::integer as total, bool_or(rsvp_source = 'find_seat') as replied_by_link
        from public.guests group by wedding_id
    ) g on g.wedding_id = s.wedding_id
    where s.plan_confirmed_at is null;
$$;
revoke all on function public.wedding_plan_usage() from public, anon, authenticated;
grant execute on function public.wedding_plan_usage() to service_role;

commit;
