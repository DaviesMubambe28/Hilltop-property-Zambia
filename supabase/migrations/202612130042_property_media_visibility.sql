-- Repair public child-row visibility without broadening properties column grants.
-- Apply to an isolated database first; production application requires approval.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create schema hilltop_security;
alter schema hilltop_security owner to postgres;
revoke all on schema hilltop_security from public, anon, authenticated;
grant usage on schema hilltop_security to anon, authenticated;

-- A UUID input avoids passing an entire properties row through a caller-context
-- RLS policy. The trusted owner reads the two protected tables without invoking
-- their RLS policies again. Missing property/control rows yield false.
create function hilltop_security.property_release_visible(p_property_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.properties p
    join public.property_release_control c on c.singleton = true
    where p.id = p_property_id
      and p.review_status = 'published'
      and (
        (p.status = 'published' and p.is_available = true
          and (c.gate_active = false or p.release_verified_at is not null))
        or (p.status in ('sold', 'rented') and p.is_available = false
          and c.gate_active = true and p.release_verified_at is not null)
      )
  );
$$;
alter function hilltop_security.property_release_visible(uuid) owner to postgres;
revoke all on function hilltop_security.property_release_visible(uuid) from public, anon, authenticated;
grant execute on function hilltop_security.property_release_visible(uuid) to anon, authenticated;

-- Storage's public read must not run a caller-context SELECT over image rows.
-- The helper discloses only whether the named object belongs to a visible row.
create function hilltop_security.property_media_visible(p_storage_path text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.property_images i
    where i.storage_path = p_storage_path
      and hilltop_security.property_release_visible(i.property_id)
  );
$$;
alter function hilltop_security.property_media_visible(text) owner to postgres;
revoke all on function hilltop_security.property_media_visible(text) from public, anon, authenticated;
grant execute on function hilltop_security.property_media_visible(text) to anon, authenticated;

alter policy property_images_public_read on public.property_images
  using (hilltop_security.property_release_visible(property_images.property_id));
alter policy property_amenities_public_read on public.property_amenities
  using (hilltop_security.property_release_visible(property_amenities.property_id));
alter policy property_features_public_read on public.property_features
  using (hilltop_security.property_release_visible(property_features.property_id));
alter policy property_media_published_read on storage.objects
  using (bucket_id = 'property-media'
    and hilltop_security.property_media_visible(storage.objects.name));
alter policy saved_properties_owner on public.saved_properties
  using (user_id = auth.uid()
    and hilltop_security.property_release_visible(saved_properties.property_id))
  with check (user_id = auth.uid()
    and hilltop_security.property_release_visible(saved_properties.property_id));

-- Refuse to finish if this repair accidentally widens protected table grants.
do $$
begin
  if has_table_privilege('anon', 'public.properties', 'SELECT')
    or has_table_privilege('authenticated', 'public.properties', 'SELECT')
    or exists (
      select 1 from unnest(array[
        'address','latitude','longitude','branch_id','created_by','updated_by',
        'review_feedback','reviewed_at','reviewed_by','release_verified_at',
        'release_fingerprint'
      ]) as protected(column_name)
      where has_column_privilege('anon', 'public.properties', protected.column_name, 'SELECT')
        or has_column_privilege('authenticated', 'public.properties', protected.column_name, 'SELECT')
    ) then
    raise exception 'Protected property grants changed';
  end if;
end $$;
commit;
