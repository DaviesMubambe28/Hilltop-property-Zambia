begin;
select plan(10);

select set_config('hilltop.avatar_profile', gen_random_uuid()::text, true);
insert into auth.users(id, instance_id, aud, role, email, encrypted_password,
                       raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (current_setting('hilltop.avatar_profile')::uuid,
        '00000000-0000-0000-0000-000000000000'::uuid,
        'authenticated','authenticated','avatar-test@example.invalid','',
        '{}'::jsonb,'{"full_name":"Avatar Test Agent"}'::jsonb,now(),now());
update public.profiles set role='agent' where id=current_setting('hilltop.avatar_profile')::uuid;
update public.agents set is_published=true where profile_id=current_setting('hilltop.avatar_profile')::uuid;

select is((select email::text from public.agents where profile_id=current_setting('hilltop.avatar_profile')::uuid),
  null::text,'new agent does not publish the account sign-in email');

select is(public.agent_public_eligible(current_setting('hilltop.avatar_profile')::uuid),true,
  'active agent profile is eligible');
select is((select a.public_card_visible from public.agents a
  where a.profile_id=current_setting('hilltop.avatar_profile')::uuid),true,
  'published active agent is visible on public cards');

update public.profiles set is_active=false where id=current_setting('hilltop.avatar_profile')::uuid;
select is(public.agent_public_eligible(current_setting('hilltop.avatar_profile')::uuid),false,
  'inactive agent profile is ineligible');
select is((select a.public_card_visible from public.agents a
  where a.profile_id=current_setting('hilltop.avatar_profile')::uuid),false,
  'inactive agent is hidden from public cards');

select is((select file_size_limit from storage.buckets where id='agent-avatars'),5242880::bigint,
  'avatar bucket enforces the 5 MB limit');
select is((select public from storage.buckets where id='agent-avatars'),false,
  'avatar bucket is private');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
  and policyname='agent_avatars_admin_insert'),'avatar insert policy is installed');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
  and policyname='agent_avatars_admin_delete'),'avatar delete policy is installed');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
  and policyname='agent_avatars_public_select'),'published avatar read policy is installed');

select * from finish();
rollback;
