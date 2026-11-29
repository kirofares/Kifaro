-- REVIEW-ONLY security candidate; not a migration and NOT automatically executed.
-- Related existing tracking: Issue #47; previously hardened five tables: PR #78.
-- Execution in production requires a NEW explicit owner approval and staged role testing.
-- Scope: tables in the exposed public schema. Retains SELECT/INSERT/UPDATE/DELETE/RLS.
BEGIN;

REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- Fail closed if inherited grants (e.g. PUBLIC/other memberships) leave TRUNCATE effective.
DO $review$
DECLARE
  remaining integer;
BEGIN
  SELECT count(*) INTO remaining
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN pg_roles r
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND r.rolname IN ('anon', 'authenticated')
    AND has_table_privilege(r.oid, c.oid, 'TRUNCATE');

  IF remaining <> 0 THEN
    RAISE EXCEPTION 'TRUNCATE remains effective on % public role/table pairs; abort for review', remaining;
  END IF;
END
$review$;

COMMIT;
