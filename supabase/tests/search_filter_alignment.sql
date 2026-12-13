BEGIN;
SELECT plan(6);

SELECT has_function('public', 'search_property_ids_v3', 'unified catalogue search RPC exists');
SELECT ok(has_function_privilege('anon',
  'public.search_property_ids_v3(text,uuid,text,uuid,uuid,uuid,uuid[],public.listing_type,char(3),numeric,numeric,integer,integer,numeric,numeric,text,text,text,text[],text,integer,integer)',
  'EXECUTE'), 'anonymous visitors may search published inventory');

SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'DEMO-PLOT-001', p_property_type_ids => ARRAY[(SELECT id FROM public.property_types WHERE slug='plot')],
  p_min_land_size_sqm => 1000)), 1, 'land taxonomy and square metre filters match the published demo plot');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'DEMO-PLOT-001', p_property_type_ids => ARRAY[(SELECT id FROM public.property_types WHERE slug='plot')],
  p_min_land_size_sqm => 2000)), 0, 'land size excludes a smaller plot');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'DEMO-PLOT-001', p_amenities => ARRAY['swimming-pool'])), 0,
  'required amenities exclude listings without them');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'DEMO-DRAFT-001')), 0, 'unpublished listings never appear in catalogue search');

SELECT * FROM finish();
ROLLBACK;
