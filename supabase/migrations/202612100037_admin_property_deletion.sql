-- Retain media cleanup work if Storage is temporarily unavailable after a property is deleted.
create table if not exists public.admin_property_media_cleanup (
  storage_path text primary key,
  property_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.admin_property_media_cleanup enable row level security;
revoke all on public.admin_property_media_cleanup from public, anon, authenticated;
grant select, delete on public.admin_property_media_cleanup to authenticated;

create policy admin_property_media_cleanup_read on public.admin_property_media_cleanup
  for select to authenticated using (public.is_admin());
create policy admin_property_media_cleanup_delete on public.admin_property_media_cleanup
  for delete to authenticated using (public.is_admin());

-- The original property's row and image metadata no longer exist when cleanup runs.
create policy property_media_admin_cleanup_read on storage.objects
  for select to authenticated
  using (bucket_id = 'property-media' and public.is_admin());
create policy property_media_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'property-media' and public.is_admin());

create or replace function public.admin_delete_property(p_id uuid, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.properties%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into target from public.properties where id = p_id for update;
  if not found then
    raise exception 'Property no longer exists' using errcode = 'P0002';
  end if;
  if target.reference <> p_reference then
    raise exception 'Property reference changed; reload before deleting' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.enquiries where property_id = p_id)
    or exists (select 1 from public.viewing_appointments where property_id = p_id)
    or exists (select 1 from public.leases where property_id = p_id)
    or exists (select 1 from public.property_offers where property_id = p_id)
    or exists (select 1 from public.property_ownerships where property_id = p_id)
    or exists (select 1 from public.property_verification_requests where property_id = p_id)
  then
    raise exception 'This property has customer or business history. Archive it instead.' using errcode = '23503';
  end if;

  insert into public.admin_property_media_cleanup (storage_path, property_id)
  select storage_path, p_id from public.property_images where property_id = p_id
  union
  select name, p_id from storage.objects
  where bucket_id = 'property-media' and name like p_id::text || '/%'
  on conflict (storage_path) do nothing;

  delete from public.properties where id = p_id;
end;
$$;

revoke all on function public.admin_delete_property(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_delete_property(uuid, text) to authenticated;
