-- Close broad default table grants while preserving the authenticated fields
-- used by existing agent and staff workspaces. Apply only after staging review.
begin;

revoke update on public.agents from public, anon, authenticated;
revoke update (branch_id) on public.agents from public, anon, authenticated;
grant update (name,title,email,phone,bio,is_published,photo_path)
  on public.agents to authenticated;

revoke select on public.branches from public, anon;

revoke update on public.pages, public.articles from public, anon, authenticated;

revoke select on public.audit_logs from public, anon, authenticated;
grant select (id,actor_id,action,table_name,created_at)
  on public.audit_logs to authenticated;

do $$ begin
  if has_column_privilege('authenticated','public.agents','branch_id','UPDATE')
    or not has_column_privilege('authenticated','public.agents','name','UPDATE')
    or has_column_privilege('anon','public.branches','id','SELECT')
    or has_column_privilege('authenticated','public.pages','is_published','UPDATE')
    or has_column_privilege('authenticated','public.articles','is_published','UPDATE')
    or has_column_privilege('authenticated','public.audit_logs','old_data','SELECT')
    or has_column_privilege('authenticated','public.audit_logs','new_data','SELECT')
    or not has_column_privilege('authenticated','public.audit_logs','actor_id','SELECT') then
    raise exception 'Protected column grant hardening failed';
  end if;
end $$;

commit;
