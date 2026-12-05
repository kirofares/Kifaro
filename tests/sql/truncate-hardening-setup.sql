\set ON_ERROR_STOP on
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE supabase_admin;
GRANT USAGE, CREATE ON SCHEMA public TO supabase_admin;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
CREATE TABLE public.guardian_acl_fixture (id int primary key, owner_name text, value text);
ALTER TABLE public.guardian_acl_fixture ENABLE ROW LEVEL SECURITY;
CREATE POLICY owned_rows ON public.guardian_acl_fixture TO anon, authenticated
  USING (owner_name = current_setting('request.jwt.claim.sub', true))
  WITH CHECK (owner_name = current_setting('request.jwt.claim.sub', true));
INSERT INTO public.guardian_acl_fixture VALUES (1,'alpha','one'),(2,'beta','two');
SET ROLE supabase_admin;
CREATE TABLE public.guardian_admin_fixture (id int);
RESET ROLE;
CREATE SCHEMA guardian_test;
CREATE TABLE guardian_test.before_acl AS
SELECT c.oid, r.rolname, p.privilege, has_table_privilege(r.oid,c.oid,p.privilege) AS allowed
FROM pg_class c CROSS JOIN pg_roles r
CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('REFERENCES'),('TRIGGER')) p(privilege)
WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
AND r.rolname IN ('anon','authenticated','service_role');
CREATE TABLE guardian_test.before_policy AS SELECT * FROM pg_policies WHERE schemaname='public';
CREATE TABLE guardian_test.before_rows AS TABLE public.guardian_acl_fixture;
