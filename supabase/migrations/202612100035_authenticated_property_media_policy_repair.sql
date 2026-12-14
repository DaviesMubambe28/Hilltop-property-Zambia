-- Keep the limited properties column grants. Authenticated RLS policies must
-- read private listing fields through the role-scoped staff_properties view.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.staff_properties') is null
    or not has_table_privilege('authenticated', 'public.staff_properties', 'SELECT')
    or has_table_privilege('anon', 'public.staff_properties', 'SELECT')
    or has_table_privilege('authenticated', 'public.properties', 'SELECT') then
    raise exception 'Protected staff_properties view and limited properties grants are required';
  end if;
end $$;

alter policy property_images_agent_all on public.property_images
  using (
    public.is_agent() and exists (
      select 1 from public.staff_properties p
      where p.id = property_images.property_id
        and p.created_by = auth.uid()
        and p.status = 'draft'
        and p.review_status in ('draft', 'changes_requested')
    )
  )
  with check (
    public.is_agent() and exists (
      select 1 from public.staff_properties p
      where p.id = property_images.property_id
        and p.created_by = auth.uid()
        and p.status = 'draft'
        and p.review_status in ('draft', 'changes_requested')
    )
  );

alter policy property_amenities_agent_read on public.property_amenities
  using (
    public.is_agent() and exists (
      select 1 from public.staff_properties p
      where p.id = property_amenities.property_id and p.created_by = auth.uid()
    )
  );

alter policy property_media_staff_read on storage.objects
  using (bucket_id = 'property-media' and exists (
    select 1 from public.staff_properties p
    where p.id::text = split_part(storage.objects.name, '/', 1)
      and (public.is_admin() or public.is_staff()
        or (public.is_agent() and p.created_by = auth.uid()))
  ));

alter policy property_media_draft_insert on storage.objects
  with check (bucket_id = 'property-media' and exists (
    select 1 from public.staff_properties p
    where p.id::text = split_part(storage.objects.name, '/', 1)
      and p.status = 'draft'
      and p.review_status in ('draft', 'changes_requested')
      and (public.is_admin() or (public.is_agent() and p.created_by = auth.uid()))
  ));

-- Some hosted projects intentionally omit draft-object deletion. Preserve that
-- restriction; repair the policy only on projects where it already exists.
do $repair$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'property_media_draft_cleanup'
  ) then
    execute $policy$
      alter policy property_media_draft_cleanup on storage.objects
        using (bucket_id = 'property-media' and not exists (
          select 1 from public.property_images i where i.storage_path = storage.objects.name
        ) and exists (
          select 1 from public.staff_properties p
          where p.id::text = split_part(storage.objects.name, '/', 1)
            and p.status = 'draft'
            and p.review_status in ('draft', 'changes_requested')
            and (public.is_admin() or (public.is_agent() and p.created_by = auth.uid()))
        ))
    $policy$;
  end if;
end $repair$;

-- A full-table grant would expose private address, owner and review fields.
do $$
begin
  if has_table_privilege('anon', 'public.properties', 'SELECT')
    or has_table_privilege('authenticated', 'public.properties', 'SELECT') then
    raise exception 'Full properties SELECT must remain denied to browser roles';
  end if;
end $$;

commit;
