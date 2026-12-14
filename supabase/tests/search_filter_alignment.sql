BEGIN;
SELECT plan(6);

SELECT has_function('public', 'search_property_ids_v3', 'unified catalogue search RPC exists');
SELECT ok(has_function_privilege('anon',
  'public.search_property_ids_v3(text,uuid,text,uuid,uuid,uuid,uuid[],public.listing_type,char(3),numeric,numeric,integer,integer,numeric,numeric,text,text,text,text[],text,integer,integer)',
  'EXECUTE'), 'anonymous visitors may search published inventory');

INSERT INTO public.property_types(name,slug) VALUES('Synthetic CI Plot','ci-synthetic-plot')
ON CONFLICT(slug) DO NOTHING;
ALTER TABLE public.properties DISABLE TRIGGER enforce_property_review_workflow;
INSERT INTO public.properties(reference,slug,title,description,listing_type,status,
  review_status,is_available,property_type_id,land_size,land_unit)
VALUES
  ('CI-PLOT-001','ci-published-plot','Synthetic CI plot',
    'Synthetic land listing for isolated search tests.','sale','draft','draft',true,
    (SELECT id FROM public.property_types WHERE slug='ci-synthetic-plot'),1500,'sqm'),
  ('CI-DRAFT-001','ci-draft-plot','Synthetic CI draft plot',
    'Unpublished synthetic land listing for search tests.','sale','draft','draft',true,
    (SELECT id FROM public.property_types WHERE slug='ci-synthetic-plot'),1500,'sqm');
SET LOCAL hilltop.publication_request='on';
UPDATE public.properties SET status='published',review_status='published'
  WHERE reference='CI-PLOT-001';
ALTER TABLE public.properties ENABLE TRIGGER enforce_property_review_workflow;

SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'CI-PLOT-001', p_property_type_ids => ARRAY[(SELECT id FROM public.property_types WHERE slug='ci-synthetic-plot')],
  p_min_land_size_sqm => 1000)), 1, 'land taxonomy and square metre filters match a synthetic published plot');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'CI-PLOT-001', p_property_type_ids => ARRAY[(SELECT id FROM public.property_types WHERE slug='ci-synthetic-plot')],
  p_min_land_size_sqm => 2000)), 0, 'land size excludes a smaller plot');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'CI-PLOT-001', p_amenities => ARRAY['swimming-pool'])), 0,
  'required amenities exclude listings without them');
SELECT is((SELECT count(*)::integer FROM public.search_property_ids_v3(
  p_query => 'CI-DRAFT-001')), 0, 'unpublished listings never appear in catalogue search');

SELECT * FROM finish();
ROLLBACK;
