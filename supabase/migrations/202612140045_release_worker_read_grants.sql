-- The release worker reads staged inventory through PostgREST with the
-- server-side service_role key. Its write path remains restricted to the
-- release RPCs. Do not grant these tables to anon or authenticated.
begin;

grant select on public.properties, public.property_images,
  public.locations, public.property_types, public.agents,
  public.property_publication_requests to service_role;

do $$ begin
  if not has_table_privilege('service_role','public.properties','SELECT')
    or not has_table_privilege('service_role','public.property_images','SELECT')
    or not has_table_privilege('service_role','public.locations','SELECT')
    or not has_table_privilege('service_role','public.property_types','SELECT')
    or not has_table_privilege('service_role','public.agents','SELECT')
    or not has_table_privilege('service_role','public.property_publication_requests','SELECT')
    or has_table_privilege('anon','public.property_publication_requests','SELECT') then
    raise exception 'Release worker read grants are incomplete or public queue access was introduced';
  end if;
end $$;

commit;

