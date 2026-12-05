\set ON_ERROR_STOP on
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM guardian_test.before_acl b JOIN pg_roles r ON r.rolname=b.rolname
      WHERE b.allowed IS DISTINCT FROM has_table_privilege(r.oid,b.oid,b.privilege)) THEN
    RAISE EXCEPTION 'Unrelated table permissions changed';
  END IF;
  IF EXISTS ((SELECT * FROM guardian_test.before_policy EXCEPT SELECT * FROM pg_policies WHERE schemaname='public')
    UNION ALL (SELECT * FROM pg_policies WHERE schemaname='public' EXCEPT SELECT * FROM guardian_test.before_policy)) THEN
    RAISE EXCEPTION 'Policies changed';
  END IF;
  IF EXISTS ((SELECT * FROM guardian_test.before_rows EXCEPT SELECT * FROM public.guardian_acl_fixture)
    UNION ALL (SELECT * FROM public.guardian_acl_fixture EXCEPT SELECT * FROM guardian_test.before_rows)) THEN
    RAISE EXCEPTION 'Data changed';
  END IF;
END $$;
SET ROLE authenticated;
SET request.jwt.claim.sub='alpha';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.guardian_acl_fixture) <> 1 THEN RAISE EXCEPTION 'RLS isolation failed'; END IF;
  UPDATE public.guardian_acl_fixture SET value='changed' WHERE id=1;
  INSERT INTO public.guardian_acl_fixture VALUES (3,'alpha','new');
  DELETE FROM public.guardian_acl_fixture WHERE id=3;
  BEGIN
    TRUNCATE public.guardian_acl_fixture;
    RAISE EXCEPTION 'Authenticated TRUNCATE unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.guardian_acl_fixture) <> 1 THEN RAISE EXCEPTION 'Anon RLS isolation failed'; END IF;
  BEGIN
    TRUNCATE public.guardian_acl_fixture;
    RAISE EXCEPTION 'Anonymous TRUNCATE unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
CREATE TABLE public.guardian_future_postgres (id int);
SET ROLE supabase_admin;
CREATE TABLE public.guardian_future_admin (id int);
RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN pg_roles r
      WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
      AND r.rolname IN ('anon','authenticated') AND has_table_privilege(r.oid,c.oid,'TRUNCATE')) THEN
    RAISE EXCEPTION 'Existing or future table grants are unsafe';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p(privilege)
      WHERE NOT has_table_privilege('authenticated','public.guardian_future_admin',p.privilege)) THEN
    RAISE EXCEPTION 'Future CRUD permissions removed';
  END IF;
END $$;
SET ROLE service_role;
TRUNCATE public.guardian_acl_fixture;
RESET ROLE;
SELECT 'PASS: existing/future TRUNCATE denied; CRUD, RLS, policies and maintenance preserved' AS result;
