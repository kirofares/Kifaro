# Review-only proposal: remove effective TRUNCATE from API roles

**Date:** 2026-11-29  
**Issue:** [#47](https://github.com/kirofares/Kifaro/issues/47)  
**Previous narrow hardening:** [PR #78](https://github.com/kirofares/Kifaro/pull/78)  
**Status:** proposed only; **not approved for production execution**.

## Read-only evidence

A direct production catalog query over the 42 ordinary/partitioned tables in `public` found effective `TRUNCATE` for `anon` on 24 tables and `authenticated` on 28 tables on 29 November. These are **effective grants**, not evidence of SQL exposure or exploitation; PostgREST ordinary REST endpoints do not directly expose TRUNCATE. PostgreSQL RLS does not enforce row policies on TRUNCATE. The five tables separately hardened earlier remain out of the effective-grant sets.

Do not confuse `information_schema.role_table_grants` row counts (which can include other relations) with `has_table_privilege()` on `pg_class.relkind IN ('r','p')`.

## Proposed change

`docs/guardian/proposals/revoke-public-truncate.review.sql` contains a transactional **candidate** `REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated`, with a postcondition that rolls the transaction back if inherited grants still leave effective TRUNCATE on any public base table. It is **intentionally outside** `supabase/migrations` and is never loaded by deployment/CLI migration replay.

No SELECT, INSERT, UPDATE, DELETE or RLS permissions are changed by this SQL. No changes are proposed to `auth`, `storage`, privileged function grants, pricing, content or payment operations.

## Preconditions before owner approval and staging

1. Review all direct and inherited grants, role memberships, PUBLIC grants, future/default privileges, and the functions or administrator processes that may rely on TRUNCATE.
2. Apply only in a dedicated isolated staging database with matching schema and sanitized synthetic data. Never run the proposal on production as a test.
3. Verify with roles `anon`, `authenticated`, `service_role`, and internal privileged owner that intended reading, inserts and updates still work. Prove all API roles have zero effective TRUNCATE on public base tables, including newly created objects; confirm internal maintenance is unaffected.
4. Re-run Supabase security advisors and fresh-install migration replay; confirm protected assessments, payment entitlements, student progress, and media access are unchanged.
5. Only after successful staged tests, create the official migration with the project's Supabase CLI migration workflow and request **separate owner approval** for rollout.

## Verification queries (read-only, after staged change)

```sql
SELECT r.rolname, count(*) FILTER (
  WHERE has_table_privilege(r.oid, c.oid, 'TRUNCATE')
) AS effective_truncate_tables, count(*) AS public_tables
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
  AND r.rolname IN ('anon','authenticated')
GROUP BY r.rolname ORDER BY r.rolname;
```

Expected: zero for both roles. The repository's static regression only checks proposal scope and cannot prove database integration or runtime app behavior.

## Rollback

Keep an exact pre-change snapshot of GRANTs (including their grantors and inherited relationships). If privileged maintenance breaks, stop rollout and restore **only** the necessary, explicitly approved original grants from this snapshot in a controlled migration. Never blanket-GRANT TRUNCATE to PUBLIC or all API roles. Review logs before rollback and rerun entitlement isolation checks.

**Decision required:** Approve / Revise / Reject after staging evidence. No production change in this PR.

## 5 December update: future tables and executable role regression

The read-only production default-ACL audit also found public table defaults for
both postgres and supabase_admin granting TRUNCATE to API roles. A one-time
REVOKE would therefore reintroduce the problem on new tables. The candidate now
revokes only TRUNCATE in public-schema table defaults for existing table/default
owners. Other schemas, CRUD privileges, policies and data are retained.

The transactional postcondition also rejects unsafe global, PUBLIC or inherited
default grants. It does not silently widen the fix to other schemas or shared
roles. The executor must have permission to alter defaults for each owner;
otherwise the transaction fails. This requires a staged privilege review before
production approval, especially for supabase_admin-owned defaults.

The new isolated PostgreSQL test runs the actual proposal, then verifies:
- no row/policy changes and identical SELECT/INSERT/UPDATE/DELETE/REFERENCES/TRIGGER;
- authenticated and anon row isolation, functioning CRUD, and denied TRUNCATE;
- new tables created by both postgres and supabase_admin also deny API TRUNCATE;
- service_role maintenance still works;
- repeated application is safe;
- PUBLIC, role-membership and global-default grants abort, including rollback.

Local PostgreSQL 15.19 and 17.11 both pass. A dedicated PR-only Actions matrix
runs the same fixtures on PostgreSQL 15 and 17. It uses only a disposable local
service, no Supabase credentials, and never runs on push/deployment. The test
runner rejects non-loopback hosts, service overrides and non-test/nonempty DBs.
These are PostgreSQL permission tests, NOT Supabase Auth/PostgREST or full-schema
replay certification. PR #75's remaining bootstrap blocker is independent.

No production SQL, migration, permission or billing change was performed.
