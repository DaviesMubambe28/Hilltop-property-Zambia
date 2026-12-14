begin;

-- Profiles own staff eligibility and names. Keep the existing agents.id values:
-- properties.agent_id references those values, including historic assignments.
create or replace function public.sync_agent_from_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_name text;
begin
  if new.role <> 'agent' then return new; end if;
  select u.email into v_email from auth.users u where u.id = new.id;
  v_name := coalesce(nullif(btrim(new.full_name), ''), v_email, 'Agent');
  insert into public.agents(profile_id, branch_id, name, slug, title, email, phone, is_published)
  values (new.id, new.branch_id, v_name, 'staff-' || new.id::text,
          'Property agent', v_email, new.phone, false)
  on conflict (profile_id) do update
    set name = excluded.name, branch_id = excluded.branch_id;
  return new;
end $$;

drop trigger if exists sync_agent_from_profile on public.profiles;
create trigger sync_agent_from_profile
after insert or update of role, full_name, branch_id on public.profiles
for each row execute function public.sync_agent_from_profile();

-- The agent contact editor also changes the public name. Feed that change back
-- to the authoritative profile; the profile trigger then sees the same name.
create or replace function public.sync_profile_name_from_agent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is not null and new.name is distinct from old.name then
    update public.profiles set full_name = new.name
    where id = new.profile_id and full_name is distinct from new.name;
  end if;
  return new;
end $$;

drop trigger if exists sync_profile_name_from_agent on public.agents;
create trigger sync_profile_name_from_agent
after update of name on public.agents
for each row execute function public.sync_profile_name_from_agent();

-- Repair profiles created directly in Supabase before the trigger existed.
insert into public.agents(profile_id, branch_id, name, slug, title, email, phone, is_published)
select p.id, p.branch_id,
       coalesce(nullif(btrim(p.full_name), ''), u.email, 'Agent'),
       'staff-' || p.id::text, 'Property agent', u.email, p.phone, false
from public.profiles p join auth.users u on u.id = p.id
where p.role = 'agent'
on conflict (profile_id) do nothing;

update public.agents a set name = p.full_name
from public.profiles p
where a.profile_id = p.id and p.role = 'agent'
  and nullif(btrim(p.full_name), '') is not null
  and a.name is distinct from p.full_name;

-- Keep row security enabled and explicitly allow active administrators to read
-- all profiles and linked agent records used by the assignment query.
create policy profiles_agent_directory_admin_read on public.profiles
for select to authenticated using (public.is_admin());
create policy agents_directory_admin_read on public.agents
for select to authenticated using (public.is_admin());
grant select on public.profiles, public.agents to authenticated;

-- The staff access RPC used to demand a manually created agent row before
-- granting the role. The profile trigger now creates it in the same transaction.
create or replace function public.set_staff_access(
  target_user uuid, target_role public.app_role, target_branch uuid, active boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare existing public.profiles;
begin
  perform pg_catalog.pg_advisory_xact_lock(812047001);
  if not public.is_admin() then raise exception 'administrator required' using errcode='42501'; end if;
  if target_user is null or target_role is null or active is null then raise exception 'invalid access parameters' using errcode='22023'; end if;
  if target_user=auth.uid() then raise exception 'another administrator must manage your access' using errcode='42501'; end if;
  select * into existing from public.profiles where id=target_user for update;
  if not found then raise exception 'profile not found' using errcode='P0002'; end if;
  if target_branch is not null and not exists(select 1 from public.branches where id=target_branch and is_active) then raise exception 'invalid active branch' using errcode='22023'; end if;
  if existing.role='admin' and existing.is_active and (target_role<>'admin' or not active)
    and (select count(*) from public.profiles where role='admin' and is_active)<=1 then raise exception 'last administrator cannot be removed' using errcode='42501'; end if;
  if existing.role='agent' and target_role<>'agent' then raise exception 'agent offboarding required' using errcode='42501'; end if;
  update public.profiles set role=target_role,branch_id=target_branch,is_active=active where id=target_user;
  if target_role='agent' then
    update public.agents set branch_id=target_branch,is_published=case when active then is_published else false end where profile_id=target_user;
  end if;
  if existing.branch_id is distinct from target_branch then
    insert into public.audit_logs(actor_id,action,table_name,record_id,old_data,new_data)
    values(auth.uid(),'staff_branch_update','profiles',target_user,jsonb_build_object('branch_id',existing.branch_id),jsonb_build_object('branch_id',target_branch));
  end if;
end $$;

commit;
