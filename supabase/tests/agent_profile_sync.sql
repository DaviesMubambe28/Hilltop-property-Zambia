begin;
select plan(10);

-- Register a synthetic user through the same auth.users trigger as Supabase Auth.
select set_config('hilltop.test_agent_id', gen_random_uuid()::text, true);
insert into auth.users(id, instance_id, aud, role, email, encrypted_password,
                       raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (current_setting('hilltop.test_agent_id')::uuid,
        '00000000-0000-0000-0000-000000000000'::uuid,
        'authenticated', 'authenticated',
        'agent-sync-test@example.invalid', '', '{}'::jsonb,
        '{"full_name":"Zelda Test Agent"}'::jsonb, now(), now());

select is((select role::text from public.profiles
           where id = current_setting('hilltop.test_agent_id')::uuid),
          'customer', 'new auth user receives a profile');

update public.profiles set role = 'agent'
where id = current_setting('hilltop.test_agent_id')::uuid;
select is((select count(*)::integer from public.agents
           where profile_id = current_setting('hilltop.test_agent_id')::uuid),
          1, 'agent role automatically creates one related record');
select is((select name from public.agents
           where profile_id = current_setting('hilltop.test_agent_id')::uuid),
          'Zelda Test Agent', 'agent name comes from the profile');
select is((select count(*)::integer from public.agents a
           join public.profiles p on p.id = a.profile_id
           where p.id = current_setting('hilltop.test_agent_id')::uuid
             and p.role = 'agent' and p.is_active),
          1, 'new active agent is returned by the assignment eligibility query');
select set_config('hilltop.test_agent_record_id',
  (select id::text from public.agents
   where profile_id = current_setting('hilltop.test_agent_id')::uuid), true);

update public.profiles set full_name = 'Amy Test Agent'
where id = current_setting('hilltop.test_agent_id')::uuid;
select is((select name from public.agents
           where profile_id = current_setting('hilltop.test_agent_id')::uuid),
          'Amy Test Agent', 'profile name changes are synchronised');
select is((select id::text from public.agents
           where profile_id = current_setting('hilltop.test_agent_id')::uuid),
          current_setting('hilltop.test_agent_record_id'),
          'name changes preserve the property assignment identifier');

update public.agents set name = 'Beatrice Test Agent'
where profile_id = current_setting('hilltop.test_agent_id')::uuid;
select is((select full_name from public.profiles
           where id = current_setting('hilltop.test_agent_id')::uuid),
          'Beatrice Test Agent', 'agent editor names update the profile');

update public.profiles set is_active = false
where id = current_setting('hilltop.test_agent_id')::uuid;
select is((select count(*)::integer from public.agents a
           join public.profiles p on p.id = a.profile_id
           where p.id = current_setting('hilltop.test_agent_id')::uuid
             and p.role = 'agent' and p.is_active),
          0, 'inactive agents are absent from the assignment query');

update public.profiles set role = 'customer'
where id = current_setting('hilltop.test_agent_id')::uuid;
select is((select count(*)::integer from public.agents a
           join public.profiles p on p.id = a.profile_id
           where p.id = current_setting('hilltop.test_agent_id')::uuid
             and p.role = 'agent' and p.is_active),
          0, 'role changes remove agents from available assignments');
select is((select id::text from public.agents
           where profile_id = current_setting('hilltop.test_agent_id')::uuid),
          current_setting('hilltop.test_agent_record_id'),
          'historic agent records remain linked for existing properties');

select * from finish();
rollback;
