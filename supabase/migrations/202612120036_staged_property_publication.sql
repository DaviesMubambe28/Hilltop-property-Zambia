-- Staged publication. Install in an isolated database first. Activation is separate.
begin;

alter table public.properties add column if not exists release_verified_at timestamptz;
alter table public.properties add column if not exists release_fingerprint text;

-- Verification markers are operational metadata. Do not make a released page's
-- visible "record updated" date drift after its HTML was generated.
create function public.set_property_content_updated_at() returns trigger
language plpgsql set search_path='' as $$
begin
  if (to_jsonb(new)-'updated_at'-'updated_by'-'release_verified_at'-'release_fingerprint')
    is distinct from (to_jsonb(old)-'updated_at'-'updated_by'-'release_verified_at'-'release_fingerprint') then
    new.updated_at:=coalesce(nullif(current_setting('hilltop.release_candidate_updated_at',true),'')::timestamptz,now());
  else
    new.updated_at:=old.updated_at;
  end if;
  return new;
end $$;
drop trigger if exists set_properties_updated_at on public.properties;
create trigger set_properties_updated_at before update on public.properties
  for each row execute function public.set_property_content_updated_at();

create table public.property_publication_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id),
  kind text not null check (kind in ('create','update','retire')),
  state text not null default 'pending' check (state in ('pending','processing','awaiting_verification','verified','failed','superseded')),
  expected_updated_at timestamptz not null,
  changes jsonb not null default '{}'::jsonb check (jsonb_typeof(changes)='object'),
  amenities uuid[],
  images jsonb,
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  attempt_count integer not null default 0,
  last_error text,
  release_fingerprint text,
  claim_token uuid,
  verified_at timestamptz
);
create index property_publication_requests_queue on public.property_publication_requests(state,requested_at,id);
create unique index property_publication_one_open_request on public.property_publication_requests(property_id)
  where state in ('pending','processing','awaiting_verification','failed');
alter table public.property_publication_requests enable row level security;
revoke all on public.property_publication_requests from public, anon, authenticated;
grant select (id,property_id,kind,state,requested_at,attempt_count,last_error,verified_at)
  on public.property_publication_requests to authenticated;
create policy property_publication_staff_read on public.property_publication_requests
  for select to authenticated using (public.is_admin() or public.is_staff());

create table public.property_release_control (
  singleton boolean primary key default true check (singleton),
  gate_active boolean not null default false,
  claim_token uuid,
  claim_expires_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.property_release_control(singleton) values(true);
revoke all on public.property_release_control from public,anon,authenticated;
alter table public.property_release_control enable row level security;

-- The gate is deliberately inactive until the deployed inventory has been audited
-- and every existing URL has a verified marker. No migration guesses this state.
create or replace function public.property_release_visible(p public.properties)
returns boolean language sql stable security definer set search_path='' as $$
  select p.review_status='published' and
    ((p.status='published' and p.is_available and
      (not (select gate_active from public.property_release_control where singleton)
        or p.release_verified_at is not null))
     or (p.status in ('sold','rented') and not p.is_available and p.release_verified_at is not null
       and (select gate_active from public.property_release_control where singleton)))
$$;
revoke all on function public.property_release_visible(public.properties) from public,anon,authenticated;
grant execute on function public.property_release_visible(public.properties) to anon,authenticated,service_role;

alter policy properties_public_read on public.properties
  using (public.property_release_visible(properties));
-- Staff use staff_properties for private work. The public table must give the
-- same released inventory to staff sessions that it gives anonymous visitors.
drop policy if exists properties_admin_all on public.properties;
drop policy if exists properties_editor_read on public.properties;
drop policy if exists properties_agent_read on public.properties;
drop policy if exists properties_agent_assigned_read on public.properties;
create policy properties_admin_insert on public.properties for insert to authenticated
  with check (public.is_admin());
create policy properties_admin_update on public.properties for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy properties_admin_delete on public.properties for delete to authenticated
  using (public.is_admin());
create policy properties_staff_released_or_draft_read on public.properties for select to authenticated
  using ((public.is_admin() or public.is_staff() or
    (public.is_agent() and (created_by=auth.uid() or exists (
      select 1 from public.agents a where a.id=properties.agent_id and a.profile_id=auth.uid()))))
    and (status in ('draft','archived') or public.property_release_visible(properties)));
alter policy property_images_public_read on public.property_images
  using (exists (select 1 from public.properties p where p.id=property_id
    and public.property_release_visible(p)));
alter policy property_amenities_public_read on public.property_amenities
  using (exists (select 1 from public.properties p where p.id=property_id
    and public.property_release_visible(p)));
alter policy property_features_public_read on public.property_features
  using (exists (select 1 from public.properties p where p.id=property_id
    and public.property_release_visible(p)));
alter policy property_media_published_read on storage.objects
  using (bucket_id='property-media' and exists (
    select 1 from public.property_images i join public.properties p on p.id=i.property_id
    where i.storage_path=storage.objects.name and public.property_release_visible(p)));

-- Security-definer service endpoints and saved-reference inserts can bypass a
-- public SELECT policy, so enforce the same gate at those write boundaries.
create function public.guard_public_property_reference() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.property_id is not null and not exists (
    select 1 from public.properties p where p.id=new.property_id
      and public.property_release_visible(p)
      and (tg_table_name not in ('viewing_appointments','property_offers')
        or (p.status='published' and p.is_available))) then
    raise exception 'Property is not publicly released' using errcode='23514';
  end if;
  return new;
end $$;
create trigger gate_saved_property_reference before insert or update of property_id
  on public.saved_properties for each row execute function public.guard_public_property_reference();
create trigger gate_viewing_property_reference before insert or update of property_id
  on public.viewing_appointments for each row execute function public.guard_public_property_reference();
create trigger gate_offer_property_reference before insert or update of property_id
  on public.property_offers for each row execute function public.guard_public_property_reference();
create trigger gate_enquiry_property_reference before insert or update of property_id
  on public.enquiries for each row execute function public.guard_public_property_reference();
create trigger gate_view_count_property_reference before insert or update of property_id
  on public.property_views for each row execute function public.guard_public_property_reference();
create trigger gate_alert_property_reference before insert or update of property_id
  on public.property_alert_matches for each row execute function public.guard_public_property_reference();
revoke all on function public.guard_public_property_reference() from public,anon,authenticated;
alter policy saved_properties_owner on public.saved_properties
  using (user_id=auth.uid() and exists (
    select 1 from public.properties p where p.id=property_id and public.property_release_visible(p)))
  with check (user_id=auth.uid() and exists (
    select 1 from public.properties p where p.id=property_id and public.property_release_visible(p)));

-- Direct browser-side approval must never bypass the staged request.
create function public.guard_property_release() returns trigger language plpgsql
security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    if old.release_verified_at is not null or old.status='published' then
      raise exception 'Retire the released page before deleting its record' using errcode='42501';
    end if;
    return old;
  end if;
  if tg_op='INSERT' then
    if new.status='published' then
      raise exception 'Use the publication request' using errcode='42501';
    end if;
    if new.release_verified_at is not null or new.release_fingerprint is not null then
      raise exception 'Release verification is controlled by the release worker' using errcode='42501';
    end if;
    return new;
  end if;
  if (new.release_verified_at is distinct from old.release_verified_at
      or new.release_fingerprint is distinct from old.release_fingerprint)
    and current_setting('hilltop.release_finalize',true) is distinct from 'on' then
    raise exception 'Release verification is controlled by the release worker' using errcode='42501';
  end if;
  if old.release_verified_at is not null and
    (to_jsonb(new)-'updated_at'-'updated_by'-'release_verified_at'-'release_fingerprint')
      is distinct from (to_jsonb(old)-'updated_at'-'updated_by'-'release_verified_at'-'release_fingerprint')
    and current_setting('hilltop.release_finalize',true) is distinct from 'on' then
    raise exception 'Stage released property changes through the publication request' using errcode='42501';
  end if;
  if old.status<>'published' and new.status='published' then
    if current_setting('hilltop.publication_request',true) is distinct from 'on'
      and current_setting('hilltop.release_finalize',true) is distinct from 'on' then
      raise exception 'Use the publication request' using errcode='42501';
    end if;
    new.release_verified_at:=null;
    new.release_fingerprint:=null;
  elsif old.status='published' and new.status<>'published' then
    if current_setting('hilltop.release_finalize',true) is distinct from 'on' then
      raise exception 'Released properties require an approved retirement release' using errcode='42501';
    end if;
  elsif old.status='published' and new.status='published'
    and (to_jsonb(new)-'updated_at'-'release_verified_at'-'release_fingerprint')
        is distinct from (to_jsonb(old)-'updated_at'-'release_verified_at'-'release_fingerprint') then
    if current_setting('hilltop.release_finalize',true) is distinct from 'on' then
      raise exception 'Stage published updates through the publication request' using errcode='42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard_property_release before insert or update or delete on public.properties
for each row execute function public.guard_property_release();

-- This wraps the existing validation-rich publication RPC. The property enters
-- published workflow state, but the active gate keeps it outside public RLS.
create function public.admin_request_property_publication(
  p_property_id uuid,p_expected_updated_at timestamptz,
  p_show_on_homepage boolean,p_is_featured boolean
) returns public.property_publication_requests language plpgsql
security definer set search_path='' as $$
declare v_request public.property_publication_requests%rowtype; v_published record;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if not (select gate_active from public.property_release_control where singleton) then
    raise exception 'Publication gate is not active' using errcode='55000';
  end if;
  if exists(select 1 from public.property_publication_requests
    where property_id=p_property_id and state in ('pending','processing','awaiting_verification','failed')) then
    raise exception 'A publication request already exists' using errcode='23505';
  end if;
  perform set_config('hilltop.publication_request','on',true);
  select * into strict v_published from public.admin_publish_property(
    p_property_id,p_expected_updated_at,p_show_on_homepage,p_is_featured);
  insert into public.property_publication_requests
    (property_id,kind,expected_updated_at,requested_by)
  values(p_property_id,'create',v_published.updated_at,auth.uid()) returning * into v_request;
  return v_request;
end $$;
revoke all on function public.admin_request_property_publication(uuid,timestamptz,boolean,boolean) from public,anon,authenticated;
grant execute on function public.admin_request_property_publication(uuid,timestamptz,boolean,boolean) to authenticated;

-- Existing public fields stay unchanged while the next revision is awaiting release.
create function public.admin_request_published_update(
  p_property_id uuid,p_expected_updated_at timestamptz,p_changes jsonb,
  p_amenities uuid[],p_images jsonb
) returns public.property_publication_requests language plpgsql
security definer set search_path='' as $$
declare v_property public.properties%rowtype; v_candidate public.properties%rowtype;
  v_request public.property_publication_requests%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if not (select gate_active from public.property_release_control where singleton) then
    raise exception 'Publication gate is not active' using errcode='55000';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' or jsonb_typeof(p_images) is distinct from 'array'
    or jsonb_array_length(p_images) not between 1 and 30 or p_amenities is null then
    raise exception 'Invalid staged update' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_object_keys(p_changes) as k(key) where k.key not in
    ('reference','slug','title','summary','description','listing_type','property_type_id','location_id',
     'agent_id','price','currency','bedrooms','bathrooms','parking_spaces','floor_size','land_size',
     'land_unit','is_featured','show_on_homepage')) then
    raise exception 'Unsupported published property field' using errcode='22023';
  end if;
  select * into v_property from public.properties where id=p_property_id for update;
  if not found or v_property.status<>'published' or v_property.review_status<>'published'
    or not v_property.is_available then
    raise exception 'Published property not found' using errcode='P0002';
  end if;
  if v_property.updated_at is distinct from p_expected_updated_at then
    raise exception 'Property version conflict' using errcode='40001';
  end if;
  if p_changes->>'slug' is distinct from v_property.slug
    or p_changes->>'reference' is distinct from v_property.reference then
    raise exception 'Published identity cannot change' using errcode='22023';
  end if;
  select * into v_candidate from jsonb_populate_record(v_property,p_changes);
  if char_length(trim(v_candidate.title))<5 or char_length(trim(v_candidate.description))<20
    or v_candidate.price<0 or v_candidate.currency not in ('ZMW','USD')
    or v_candidate.property_type_id is null or v_candidate.location_id is null
    or v_candidate.agent_id is null
    or not exists (select 1 from public.locations where id=v_candidate.location_id and is_published)
    or not exists (select 1 from public.property_types where id=v_candidate.property_type_id)
    or not exists (select 1 from public.agents a join public.profiles p on p.id=a.profile_id
      where a.id=v_candidate.agent_id and p.role='agent' and p.is_active) then
    raise exception 'Updated listing details are incomplete' using errcode='23514';
  end if;
  if cardinality(p_amenities)>100 or (select count(*) from jsonb_array_elements(p_images) image
    where image->>'primary'='true')<>1
    or exists (select 1 from jsonb_array_elements(p_images) image
      where image->>'path' is null or split_part(image->>'path','/',1)<>p_property_id::text
      or not exists (select 1 from storage.objects object
        where object.bucket_id='property-media' and object.name=image->>'path')) then
    raise exception 'Updated photographs or amenities are invalid' using errcode='23514';
  end if;
  insert into public.property_publication_requests
    (property_id,kind,expected_updated_at,changes,amenities,images,requested_by)
  values(p_property_id,'update',p_expected_updated_at,p_changes,p_amenities,p_images,auth.uid())
  returning * into v_request;
  return v_request;
end $$;
revoke all on function public.admin_request_published_update(uuid,timestamptz,jsonb,uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.admin_request_published_update(uuid,timestamptz,jsonb,uuid[],jsonb) to authenticated;

create function public.admin_request_property_placement(p_property_id uuid,p_featured boolean)
returns public.property_publication_requests language plpgsql
security definer set search_path='' as $$
declare v_property public.properties%rowtype; v_amenities uuid[]; v_images jsonb;
begin
  if auth.uid() is null or not public.is_admin() or p_featured is null then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  select * into v_property from public.properties where id=p_property_id for update;
  if not found or v_property.status<>'published' then
    raise exception 'Published property not found' using errcode='P0002';
  end if;
  select coalesce(array_agg(amenity_id),array[]::uuid[]) into v_amenities
    from public.property_amenities where property_id=p_property_id;
  select coalesce(jsonb_agg(jsonb_build_object('path',storage_path,'alt',alt_text,
    'primary',is_primary) order by position,id),'[]'::jsonb) into v_images
    from public.property_images where property_id=p_property_id;
  return public.admin_request_published_update(p_property_id,v_property.updated_at,
    jsonb_build_object('reference',v_property.reference,'slug',v_property.slug,
      'is_featured',p_featured,'show_on_homepage',v_property.show_on_homepage),
    v_amenities,v_images);
end $$;
revoke all on function public.admin_request_property_placement(uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_request_property_placement(uuid,boolean) to authenticated;

-- Retirement is staged against the same verified static artifact as publication.
-- Sold/rented detail pages are retained with noindex; archive removes the page.
create function public.admin_request_property_retirement(
  p_property_id uuid,p_expected_updated_at timestamptz,p_status public.property_status
) returns public.property_publication_requests language plpgsql
security definer set search_path='' as $$
declare v_property public.properties%rowtype;
  v_request public.property_publication_requests%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if not (select gate_active from public.property_release_control where singleton) then
    raise exception 'Publication gate is not active' using errcode='55000';
  end if;
  if p_status not in ('sold','rented','archived') or p_status is null then
    raise exception 'Unsupported retirement state' using errcode='22023';
  end if;
  select * into v_property from public.properties where id=p_property_id for update;
  if not found or v_property.status not in ('published','sold','rented')
    or (p_status in ('sold','rented') and v_property.status<>'published')
    or v_property.review_status<>'published' or v_property.release_verified_at is null then
    raise exception 'Released property not found' using errcode='P0002';
  end if;
  if v_property.updated_at is distinct from p_expected_updated_at then
    raise exception 'Property version conflict' using errcode='40001';
  end if;
  insert into public.property_publication_requests
    (property_id,kind,expected_updated_at,changes,requested_by)
  values(p_property_id,'retire',p_expected_updated_at,
    jsonb_build_object('status',p_status::text,'is_available',false,
      'is_featured',false,'show_on_homepage',false),auth.uid())
  returning * into v_request;
  return v_request;
end $$;
revoke all on function public.admin_request_property_retirement(uuid,timestamptz,public.property_status)
  from public,anon,authenticated;
grant execute on function public.admin_request_property_retirement(uuid,timestamptz,public.property_status)
  to authenticated;

-- The release worker has exclusive access to this queue. The installed
-- function remains inaccessible to browsers even if PostgREST exposes its name.
create function public.release_pending_publications()
returns setof public.property_publication_requests language sql stable
security definer set search_path='' as $$
  select r.* from public.property_publication_requests r
  cross join public.property_release_control c
  where c.singleton and (r.state in ('pending','failed','awaiting_verification')
    or (r.state='processing' and c.claim_expires_at<now()))
  order by r.requested_at,r.id
$$;
revoke all on function public.release_pending_publications() from public,anon,authenticated;
grant execute on function public.release_pending_publications() to service_role;

create function public.release_claim_publications(p_ids uuid[],p_token uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer; v_control public.property_release_control%rowtype;
begin
  if auth.role() is distinct from 'service_role' or p_token is null
    or p_ids is null or cardinality(p_ids)=0 then
    raise exception 'Authorized release claim required' using errcode='42501';
  end if;
  select * into v_control from public.property_release_control where singleton for update;
  if not v_control.gate_active then raise exception 'Publication gate inactive' using errcode='55000'; end if;
  if v_control.claim_token is not null and v_control.claim_expires_at>now() then
    raise exception 'Another release is processing' using errcode='55P03';
  end if;
  -- Expired work remains retryable. A new worker must build and verify again.
  update public.property_publication_requests set state='pending',claim_token=null
  where state='processing' and claim_token=v_control.claim_token;
  update public.property_publication_requests set
    state='processing',claim_token=p_token,attempt_count=attempt_count+1,last_error=null
  where id=any(p_ids) and state in ('pending','failed','awaiting_verification');
  get diagnostics v_count=row_count;
  if v_count<>cardinality(p_ids) then
    raise exception 'Publication queue changed; retry claim' using errcode='40001';
  end if;
  update public.property_release_control set claim_token=p_token,
    claim_expires_at=now()+interval '45 minutes',updated_at=now() where singleton;
  return v_count;
end $$;
revoke all on function public.release_claim_publications(uuid[],uuid) from public,anon,authenticated;
grant execute on function public.release_claim_publications(uuid[],uuid) to service_role;

create function public.release_finish_publications(p_ids uuid[],p_token uuid,p_fingerprint text)
returns integer language plpgsql security definer set search_path='' as $$
declare v_request public.property_publication_requests%rowtype; v_count integer:=0;
  v_updated jsonb; v_claim uuid;
begin
  if auth.role() is distinct from 'service_role' or p_token is null
    or p_ids is null or cardinality(p_ids)=0
    or p_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Authorized verified release required' using errcode='42501';
  end if;
  select claim_token into v_claim from public.property_release_control where singleton for update;
  if v_claim is distinct from p_token then
    raise exception 'Release claim changed' using errcode='40001';
  end if;
  if (select count(*) from public.property_publication_requests
    where id=any(p_ids) and claim_token=p_token and state='processing')<>cardinality(p_ids) then
    raise exception 'Release requests changed' using errcode='40001';
  end if;
  perform set_config('hilltop.release_finalize','on',true);
  for v_request in select * from public.property_publication_requests
    where id=any(p_ids) order by requested_at,id for update loop
    perform set_config('request.jwt.claims',
      jsonb_build_object('sub',v_request.requested_by::text,'role','authenticated')::text,true);
    perform set_config('request.jwt.claim.sub',v_request.requested_by::text,true);
    perform set_config('request.jwt.claim.role','authenticated',true);
    if v_request.kind='create' and not exists (
      select 1 from public.properties p where p.id=v_request.property_id
        and p.status='published' and p.review_status='published' and p.is_available
        and p.release_verified_at is null and p.updated_at=v_request.expected_updated_at
    ) then
      raise exception 'New publication revision changed before reconciliation' using errcode='40001';
    end if;
    if v_request.kind='retire' then
      if not exists(select 1 from public.properties p where p.id=v_request.property_id
        and p.status in ('published','sold','rented') and p.review_status='published'
        and p.release_verified_at is not null and p.updated_at=v_request.expected_updated_at) then
        raise exception 'Retired property revision changed before reconciliation' using errcode='40001';
      end if;
      if v_request.changes->>'status' not in ('sold','rented','archived') then
        raise exception 'Invalid retirement request' using errcode='22023';
      end if;
      update public.properties set status=(v_request.changes->>'status')::public.property_status,
        is_available=false,is_featured=false,show_on_homepage=false
      where id=v_request.property_id;
    end if;
    if v_request.kind='update' then
      -- Reuse the existing validated update transaction after Hosting verification.
      perform set_config('hilltop.release_candidate_updated_at',v_request.requested_at::text,true);
      select public.admin_update_published_property(
        v_request.property_id,v_request.expected_updated_at,v_request.changes,
        v_request.amenities,v_request.images) into v_updated;
      if v_updated->>'id' is distinct from v_request.property_id::text then
        raise exception 'Published revision update failed' using errcode='23514';
      end if;
    end if;
    update public.properties set release_verified_at=now(),release_fingerprint=p_fingerprint
      where id=v_request.property_id;
    update public.property_publication_requests set state='verified',verified_at=now(),
      release_fingerprint=p_fingerprint,claim_token=null where id=v_request.id;
    v_count:=v_count+1;
  end loop;
  update public.property_release_control set claim_token=null,claim_expires_at=null,updated_at=now()
    where singleton;
  return v_count;
end $$;
revoke all on function public.release_finish_publications(uuid[],uuid,text) from public,anon,authenticated;
grant execute on function public.release_finish_publications(uuid[],uuid,text) to service_role;

create function public.release_fail_publications(p_ids uuid[],p_token uuid,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer; v_claim uuid;
begin
  if auth.role() is distinct from 'service_role' or p_token is null
    or p_ids is null or cardinality(p_ids)=0 then
    raise exception 'Authorized release failure required' using errcode='42501';
  end if;
  select claim_token into v_claim from public.property_release_control where singleton for update;
  if v_claim is distinct from p_token then return 0; end if;
  update public.property_publication_requests set state='failed',claim_token=null,
    last_error=left(coalesce(p_reason,'Release failed'),500)
  where id=any(p_ids) and claim_token=p_token and state='processing';
  get diagnostics v_count=row_count;
  update public.property_release_control set claim_token=null,claim_expires_at=null,updated_at=now()
    where singleton;
  return v_count;
end $$;
revoke all on function public.release_fail_publications(uuid[],uuid,text) from public,anon,authenticated;
grant execute on function public.release_fail_publications(uuid[],uuid,text) to service_role;

-- An administrator can requeue a failed request without changing its approved
-- candidate. The UPDATE dispatch trigger is installed separately at activation.
create function public.admin_retry_property_publication(p_request_id uuid)
returns public.property_publication_requests language plpgsql
security definer set search_path='' as $$
declare v_request public.property_publication_requests%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if not (select gate_active from public.property_release_control where singleton) then
    raise exception 'Publication gate is not active' using errcode='55000';
  end if;
  update public.property_publication_requests
    set state='pending',last_error=null
    where id=p_request_id and state='failed' and claim_token is null
    returning * into v_request;
  if not found then
    raise exception 'Failed publication request is no longer retryable' using errcode='40001';
  end if;
  return v_request;
end $$;
revoke all on function public.admin_retry_property_publication(uuid) from public,anon,authenticated;
grant execute on function public.admin_retry_property_publication(uuid) to authenticated;

commit;
