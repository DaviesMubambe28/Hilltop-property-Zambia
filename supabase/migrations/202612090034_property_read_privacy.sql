-- Apply only after hosted staging verification. Preserve existing RLS and review triggers.
-- This migration deliberately removes table-level SELECT and every historical column grant.
begin;

do $$
declare columns_sql text;
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version='202612090033') then
    raise exception 'Expected migration 202612090033 is missing';
  end if;
  select string_agg(format('%I', column_name), ',') into columns_sql
  from information_schema.columns
  where table_schema='public' and table_name='properties';
  if columns_sql is null then raise exception 'public.properties is missing'; end if;
  execute format('revoke select (%s) on public.properties from public, anon, authenticated', columns_sql);
end $$;
revoke select on public.properties from public, anon, authenticated;

-- Only listing and search fields. Never grant exact address/coordinates, review feedback,
-- reviewer identity, audit metadata, or ownership identifiers to browser roles.
grant select (
  id,reference,slug,title,summary,description,listing_type,status,category_id,
  property_type_id,location_id,agent_id,price,price_period,currency,bedrooms,
  bathrooms,parking_spaces,land_size,land_unit,floor_size,furnished_status,
  condition,verification_status,verified_at,is_available,
  is_featured,show_on_homepage,published_at,created_at,updated_at,
  search_document,review_status
) on public.properties to anon, authenticated;

-- The view owner must be a trusted migration owner with RLS bypass. Its own predicate
-- mirrors the existing staff SELECT policies, including assigned-agent access.
create or replace view public.staff_properties with (security_barrier=true) as
select p.* from public.properties p
where auth.uid() is not null and (
  public.is_staff() or public.is_admin()
  or (public.is_agent() and (
    p.created_by=auth.uid()
    or exists(select 1 from public.agents a
      where a.id=p.agent_id and a.profile_id=auth.uid())
  ))
);
revoke all on public.staff_properties from public, anon, authenticated;
grant select on public.staff_properties to authenticated;

-- Realtime row payloads are a separate disclosure path; this app has no
-- properties postgres_changes subscription.
do $$ begin
  if exists(select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='properties') then
    alter publication supabase_realtime drop table public.properties;
  end if;
end $$;

do $$
begin
  if has_table_privilege('anon','public.properties','SELECT')
    or has_table_privilege('authenticated','public.properties','SELECT')
    or has_column_privilege('anon','public.properties','address','SELECT')
    or has_column_privilege('authenticated','public.properties','address','SELECT')
    or has_column_privilege('anon','public.properties','latitude','SELECT')
    or has_column_privilege('authenticated','public.properties','longitude','SELECT')
    or has_column_privilege('authenticated','public.properties','review_feedback','SELECT') then
    raise exception 'Property SELECT privilege boundary is unsafe';
  end if;
end $$;
commit;
