begin;
select plan(20);

select has_function('public','admin_publish_property','publication RPC exists');
select has_function('public','submit_enquiry_with_notification','atomic enquiry RPC exists');
select has_function('public','claim_enquiry_email_notifications','notification claim RPC exists');
select has_function('public','resolve_enquiry_email_notification','notification resolution RPC exists');
select is(
  has_function_privilege('anon','public.admin_publish_property(uuid,timestamptz,boolean,boolean)','EXECUTE'),
  false,
  'anonymous publication is denied'
);
select is(
  has_function_privilege('anon','public.submit_enquiry_with_notification(text,uuid,uuid,text,text,text,text,timestamptz,uuid)','EXECUTE'),
  false,
  'anonymous enquiry RPC is denied'
);
select is(
  has_function_privilege('authenticated','public.admin_publish_property(uuid,timestamptz,boolean,boolean)','EXECUTE'),
  true,
  'authenticated administrator role can invoke publication RPC'
);
select is(
  has_function_privilege('service_role','public.submit_enquiry_with_notification(text,uuid,uuid,text,text,text,text,timestamptz,uuid)','EXECUTE'),
  true,
  'service role can submit atomic enquiries'
);
select is(
  has_function_privilege('service_role','public.claim_enquiry_email_notifications(uuid,integer)','EXECUTE'),
  true,
  'service role can claim notifications'
);
select is(
  has_function_privilege('service_role','public.resolve_enquiry_email_notification(uuid,uuid,boolean,text)','EXECUTE'),
  true,
  'service role can resolve claimed notifications'
);
select is(
  to_regprocedure('public.resolve_enquiry_email_notification(uuid,boolean,text)') is null,
  true,
  'obsolete claimant-less resolution overload is removed'
);
select is(public.valid_listing_transition('admin','draft','submitted'),true,'administrator can submit a draft');
select is(public.valid_listing_transition('admin','submitted','approved'),true,'administrator can approve a submitted draft');
select is(public.valid_listing_transition('admin','approved','published'),true,'administrator can publish an approved draft');
select is(public.valid_listing_transition('admin','draft','published'),false,'direct draft-to-published transition remains prohibited');
select is(public.valid_listing_transition('agent','submitted','approved'),false,'agent cannot approve');
select is(public.valid_listing_transition('editor','under_review','approved'),false,'editor cannot approve');
select is(
  (select recipient from public.enquiry_email_notifications where false),
  null,
  'outbox recipient column is available'
);
select has_column('public','enquiry_email_notifications','provider_response_id','provider response reconciliation column exists');
select is(
  (select count(*) from pg_constraint
   where conrelid='public.enquiry_email_notifications'::regclass
     and pg_get_constraintdef(oid) like '%admin@hilltopproperties.co.zm%')>=1,
  true,
  'outbox recipient is constrained to the approved administrator'
);

select * from finish();
rollback;
