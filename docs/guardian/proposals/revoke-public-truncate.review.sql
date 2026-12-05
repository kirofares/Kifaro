-- REVIEW-ONLY security candidate; not a migration and NOT automatically executed.
-- Related existing tracking: Issue #47; previously hardened five tables: PR #78.
-- Execution in production requires a NEW explicit owner approval and staged role testing.
-- Scope: tables in the exposed public schema. Retains SELECT/INSERT/UPDATE/DELETE/RLS.
BEGIN;

-- Supabase's public-schema defaults currently recreate the unsafe grants for
-- tables owned by postgres or supabase_admin. Revoke only this privilege in
-- public for every existing public-table/default-ACL owner, not other schemas.
DO $defaults$
DECLARE
  owner_name text;
BEGIN
  FOR owner_name IN
    SELECT DISTINCT pg_get_userbyid(owner_oid)
    FROM (
      SELECT relowner AS owner_oid FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
      UNION
      SELECT defaclrole FROM pg_default_acl
      WHERE defaclnamespace = 'public'::regnamespace AND defaclobjtype = 'r'
    ) owners
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE TRUNCATE ON TABLES FROM anon, authenticated', owner_name);
  END LOOP;
END
$defaults$;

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

  -- A global, PUBLIC or inherited default grant cannot safely be fixed by a
  -- public-schema revoke. Abort the whole transaction for explicit review.
  IF EXISTS (
    SELECT 1 FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    CROSS JOIN pg_roles r
    WHERE d.defaclobjtype = 'r'
      AND d.defaclnamespace IN (0, 'public'::regnamespace)
      AND r.rolname IN ('anon', 'authenticated')
      AND a.privilege_type = 'TRUNCATE'
      AND CASE WHEN a.grantee = 0 THEN true
          ELSE a.grantee = r.oid OR pg_has_role(r.oid, a.grantee, 'USAGE') END
  ) THEN
    RAISE EXCEPTION 'TRUNCATE remains in effective public/global default privileges; abort for review';
  END IF;
END
$review$;

COMMIT;
