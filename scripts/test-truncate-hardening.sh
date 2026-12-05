#!/usr/bin/env bash
set -euo pipefail
# Disposable local fixture only. Never accept production URLs or application databases.
[[ "${PGHOST:-}" == 127.0.0.1 || "${PGHOST:-}" == localhost ]] || { echo 'Require loopback PGHOST'; exit 2; }
[[ -z "${PGHOSTADDR:-}" || "${PGHOSTADDR:-}" == 127.0.0.1 ]] || { echo 'Non-loopback PGHOSTADDR forbidden'; exit 2; }
[[ "${PGDATABASE:-}" == kifaro_truncate_test ]] || { echo 'Require disposable kifaro_truncate_test'; exit 2; }
[[ -z "${PGSERVICE:-}" && -z "${PGSERVICEFILE:-}" ]] || { echo 'Service overrides forbidden'; exit 2; }
cd "$(dirname "$0")/.."
[[ "$(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p')")" == 0 ]] || { echo 'Require empty public schema'; exit 2; }
psql -X -v ON_ERROR_STOP=1 -f tests/sql/truncate-hardening-setup.sql
psql -X -v ON_ERROR_STOP=1 -f docs/guardian/proposals/revoke-public-truncate.review.sql
psql -X -v ON_ERROR_STOP=1 -f tests/sql/truncate-hardening-verify.sql
# Idempotency.
psql -X -v ON_ERROR_STOP=1 -f docs/guardian/proposals/revoke-public-truncate.review.sql
# PUBLIC/inherited grants must abort, preserving the pre-change direct grant.
psql -X -v ON_ERROR_STOP=1 -c 'GRANT TRUNCATE ON public.guardian_acl_fixture TO PUBLIC, anon;'
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if psql -X -v ON_ERROR_STOP=1 -f docs/guardian/proposals/revoke-public-truncate.review.sql >"$log" 2>&1; then
  echo 'Expected inherited grant rejection'; exit 1
fi
grep -q 'TRUNCATE remains effective' "$log"
psql -X -v ON_ERROR_STOP=1 -c 'REVOKE TRUNCATE ON public.guardian_acl_fixture FROM PUBLIC;'
[[ "$(psql -XAt -c "select has_table_privilege('anon','public.guardian_acl_fixture','TRUNCATE')")" == t ]] || { echo 'Rollback failed'; exit 1; }
psql -X -v ON_ERROR_STOP=1 -c 'REVOKE TRUNCATE ON public.guardian_acl_fixture FROM anon; CREATE ROLE guardian_inherited; GRANT guardian_inherited TO anon; GRANT TRUNCATE ON public.guardian_acl_fixture TO guardian_inherited;'
if psql -X -v ON_ERROR_STOP=1 -f docs/guardian/proposals/revoke-public-truncate.review.sql >"$log" 2>&1; then
  echo 'Expected role membership rejection'; exit 1
fi
grep -q 'TRUNCATE remains effective' "$log"
psql -X -v ON_ERROR_STOP=1 -c 'REVOKE TRUNCATE ON public.guardian_acl_fixture FROM guardian_inherited; REVOKE guardian_inherited FROM anon; ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT TRUNCATE ON TABLES TO anon;'
if psql -X -v ON_ERROR_STOP=1 -f docs/guardian/proposals/revoke-public-truncate.review.sql >"$log" 2>&1; then
  echo 'Expected global default rejection'; exit 1
fi
grep -q 'TRUNCATE remains in effective public/global default privileges' "$log"
echo 'PASS: idempotency, inherited/global grant rejection and transaction rollback'
