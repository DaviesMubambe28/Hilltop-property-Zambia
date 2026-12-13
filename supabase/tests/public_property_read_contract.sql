BEGIN;
SELECT plan(5);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.properties'::regclass),
  'properties row-level security is enabled'
);

SELECT ok(
  has_column_privilege('anon', 'public.properties', 'updated_at', 'SELECT'),
  'anonymous catalogue reads may select the public updated_at field'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'properties'
      AND policyname = 'properties_public_read'
      AND cmd = 'SELECT'
      AND 'anon' = ANY(roles)
      AND qual LIKE '%property_release_visible%'
  ),
  'anonymous read policy uses the staged publication visibility gate'
);

SELECT ok(
  pg_get_functiondef('public.property_release_visible(public.properties)'::regprocedure)
    LIKE '%review_status%' AND
  pg_get_functiondef('public.property_release_visible(public.properties)'::regprocedure)
    LIKE '%release_verified_at%',
  'visibility gate checks review and release verification'
);

SELECT ok(
  NOT has_column_privilege('anon', 'public.properties', 'created_by', 'SELECT'),
  'anonymous readers do not receive unrelated property columns'
);

SELECT * FROM finish();
ROLLBACK;
