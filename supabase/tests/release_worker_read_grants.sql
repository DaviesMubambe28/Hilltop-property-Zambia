begin;
select plan(8);
select is(has_table_privilege('service_role','public.properties','SELECT'),true,'release worker can read property inventory');
select is(has_table_privilege('service_role','public.property_images','SELECT'),true,'release worker can read photographs');
select is(has_table_privilege('service_role','public.locations','SELECT'),true,'release worker can read locations');
select is(has_table_privilege('service_role','public.property_types','SELECT'),true,'release worker can read property types');
select is(has_table_privilege('service_role','public.agents','SELECT'),true,'release worker can read public agent fields');
select is(has_table_privilege('service_role','public.property_publication_requests','SELECT'),true,'release worker can read staged requests');
select is(has_table_privilege('anon','public.property_publication_requests','SELECT'),false,'anonymous queue access stays denied');
select is(has_table_privilege('authenticated','public.property_publication_requests','SELECT'),false,'staff direct queue access stays denied');
select * from finish();
rollback;

