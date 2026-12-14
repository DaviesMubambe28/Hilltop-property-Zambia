begin;

-- The earlier profile-sync trigger used the sign-in email as a public contact
-- default. Public contact email must instead be set deliberately by staff.
create or replace function public.sync_agent_from_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role <> 'agent' then return new; end if;
  insert into public.agents(profile_id, branch_id, name, slug, title, email, phone, is_published)
  values (new.id, new.branch_id, coalesce(nullif(btrim(new.full_name), ''), 'Agent'),
          'staff-' || new.id::text, 'Property agent', null, new.phone, false)
  on conflict (profile_id) do update
    set name = excluded.name, branch_id = excluded.branch_id;
  return new;
end $$;

update public.agents a set email = null
from auth.users u where a.profile_id = u.id and a.email = u.email;

-- Keep existing agents.photo_path and property assignments intact.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agent-avatars', 'agent-avatars', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create policy agent_avatars_admin_insert on storage.objects for insert to authenticated
with check (bucket_id = 'agent-avatars' and (storage.foldername(name))[1] = 'avatars' and public.is_admin());
create policy agent_avatars_admin_delete on storage.objects for delete to authenticated
using (bucket_id = 'agent-avatars' and public.is_admin());
create policy agent_avatars_admin_select on storage.objects for select to authenticated
using (bucket_id = 'agent-avatars' and public.is_admin());

grant update (photo_path) on public.agents to authenticated;

-- A self-managed agent profile may not change the approved public photograph.
create or replace function public.enforce_agent_photo_admin()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.photo_path is distinct from old.photo_path and not public.is_admin() then
    raise exception 'administrator required to change agent photograph' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger enforce_agent_photo_admin before update of photo_path on public.agents
for each row execute function public.enforce_agent_photo_admin();

create or replace function public.agent_public_eligible(agent_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select agent_profile is null or exists (
    select 1 from public.profiles p where p.id = agent_profile and p.role = 'agent' and p.is_active
  );
$$;
revoke all on function public.agent_public_eligible(uuid) from public;
grant execute on function public.agent_public_eligible(uuid) to anon, authenticated;

-- A visible flag lets public pages apply the same rule even when a signed-in
-- administrator has broader agent read access. Triggers keep it synchronized.
alter table public.agents add column public_card_visible boolean not null default false;
create or replace function public.set_agent_public_card_visible()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.public_card_visible := new.is_published and public.agent_public_eligible(new.profile_id);
  return new;
end $$;
create trigger set_agent_public_card_visible before insert or update of is_published, profile_id
on public.agents for each row execute function public.set_agent_public_card_visible();

create or replace function public.sync_agent_public_card_visibility()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.agents a set public_card_visible = a.is_published and new.role = 'agent' and new.is_active
  where a.profile_id = new.id;
  return new;
end $$;
create trigger sync_agent_public_card_visibility after update of role, is_active
on public.profiles for each row execute function public.sync_agent_public_card_visibility();
update public.agents a set public_card_visible = a.is_published and public.agent_public_eligible(a.profile_id);
grant select (public_card_visible) on public.agents to anon;

drop policy if exists agents_public_read on public.agents;
create policy agents_public_read on public.agents for select to anon, authenticated
using (public_card_visible);

create policy agent_avatars_public_select on storage.objects for select to anon, authenticated
using (bucket_id = 'agent-avatars' and exists (
  select 1 from public.agents a where a.photo_path = storage.objects.name and a.public_card_visible
));

commit;
