BEGIN;
SELECT plan(8);

-- Self-contained synthetic fixture. The isolated staging copy intentionally
-- excludes seed.sql, so this test must not depend on DEMO records.
ALTER TABLE public.properties DISABLE TRIGGER enforce_property_review_workflow;
INSERT INTO public.properties(reference,slug,title,summary,description,listing_type,status,review_status,is_available)
VALUES ('STAGING-PLOT-001','staging-synthetic-plot','[STAGING] Synthetic plot',
  'Synthetic publication gate fixture.','Only for isolated database tests.',
  'sale','draft','draft',true);
SET LOCAL hilltop.publication_request='on';
UPDATE public.properties SET status='published',review_status='published'
WHERE reference='STAGING-PLOT-001';
ALTER TABLE public.properties ENABLE TRIGGER enforce_property_review_workflow;

SELECT has_table('public','property_publication_requests','publication requests are persisted');
SELECT ok(not has_table_privilege('anon','public.property_publication_requests','SELECT'),
  'anonymous visitors cannot read the publication queue');

UPDATE public.property_release_control SET gate_active=true WHERE singleton;
SELECT is((SELECT count(*)::integer FROM public.properties WHERE reference='STAGING-PLOT-001'
  AND public.property_release_visible(properties)),0,'an unverified legacy row is excluded after activation');
SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::integer FROM public.properties WHERE reference='STAGING-PLOT-001'),0,
  'anonymous public table reads exclude an unverified listing');
RESET ROLE;
ALTER TABLE public.properties DISABLE TRIGGER enforce_property_review_workflow;
SELECT throws_ok($$UPDATE public.properties SET release_verified_at=now()
  WHERE reference='STAGING-PLOT-001'$$,'42501',
  'Release verification is controlled by the release worker',
  'a direct verification marker write is rejected');
SET LOCAL hilltop.release_finalize='on';
UPDATE public.properties SET release_verified_at=now(),release_fingerprint=repeat('a',64)
  WHERE reference='STAGING-PLOT-001';
ALTER TABLE public.properties ENABLE TRIGGER enforce_property_review_workflow;
SELECT is((SELECT count(*)::integer FROM public.properties WHERE reference='STAGING-PLOT-001'
  AND public.property_release_visible(properties)),1,'a verified existing row remains available');
SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::integer FROM public.properties WHERE reference='STAGING-PLOT-001'),1,
  'anonymous public table reads preserve a verified existing listing');
RESET ROLE;
ALTER TABLE public.properties DISABLE TRIGGER enforce_property_review_workflow;
UPDATE public.properties SET status='sold',is_available=false WHERE reference='STAGING-PLOT-001';
ALTER TABLE public.properties ENABLE TRIGGER enforce_property_review_workflow;
SELECT is((SELECT count(*)::integer FROM public.properties WHERE reference='STAGING-PLOT-001'
  AND public.property_release_visible(properties)),1,'a verified sold page remains reachable but unavailable');

SELECT * FROM finish();
ROLLBACK;
