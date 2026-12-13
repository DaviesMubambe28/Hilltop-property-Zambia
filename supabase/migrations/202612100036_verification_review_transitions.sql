begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create function public.enforce_verification_review_transition()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and not (
    (old.status = 'submitted' and new.status in ('under_review', 'approved', 'rejected', 'expired'))
    or (old.status = 'under_review' and new.status in ('approved', 'rejected', 'expired'))
  ) then
    raise exception 'Verification review cannot transition from % to %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger enforce_verification_review_transition
before update of status on public.property_verification_requests
for each row execute function public.enforce_verification_review_transition();

commit;
