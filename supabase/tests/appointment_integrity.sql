begin;
select plan(4);
select has_trigger('public','viewing_appointments','validate_viewing_assignment','viewing validator installed');
select has_trigger('public','viewing_appointments','set_viewing_appointment_slot','slot trigger installed');
select is(has_column_privilege('authenticated','public.viewing_appointments','appointment_slot','UPDATE'),false,'appointment slot protected');
select is(has_column_privilege('authenticated','public.viewing_appointments','preferred_start','UPDATE'),true,'preferred start writable for authorized workflow');
select * from finish();
rollback;
