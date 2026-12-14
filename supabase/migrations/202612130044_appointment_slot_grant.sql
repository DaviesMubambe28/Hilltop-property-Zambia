-- A table-level UPDATE grant overrides the earlier column-level revoke.
begin;

revoke update on public.viewing_appointments from public, anon, authenticated;
grant update (preferred_start) on public.viewing_appointments to authenticated;

do $$ begin
  if has_column_privilege('authenticated','public.viewing_appointments','appointment_slot','UPDATE')
    or not has_column_privilege('authenticated','public.viewing_appointments','preferred_start','UPDATE') then
    raise exception 'Viewing appointment slot grant hardening failed';
  end if;
end $$;

commit;
