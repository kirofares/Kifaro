# Bounded REST monitoring — 5 December 2026

Existing PR #86 / Issue #79. Includes the reviewed dependency candidate from #85
so the monitor's regression tests are no longer blocked by unrelated advisories.

The probe performs only anonymous GET lecture_settings_public?select=*&limit=0.
It rejects privileged sb_secret keys and JWT roles other than anon before any
request. It validates the HTTPS Supabase origin (no userinfo, port, path, query,
or fragment), never follows redirects, and times out after ten seconds.

A reachable result now requires bounded empty JSON as well as successful HTTP.
HTML, nonempty data, invalid JSON, oversized responses and HTTP 204 do not pass.
Response bodies and credentials are never retained. 402 is FAIL; invalid config
or network failure is UNKNOWN. Only PUBLIC_READ_REACHABLE means PASS; it never
certifies student authentication, RLS, payments or private media.

The scheduled probe runs even when an earlier build/test fails, and saves its
sanitized report before the final gate. PRs run synthetic tests only. Existing
Issue #79 remains the availability tracker; no duplicate issue is created.

## Verification

Local Node 24.22.3: 33 Guardian tests passed, including 11 probe tests with
multiple HTTP, response-body, anonymous/privileged key and URL fixtures.
A bounded real read at 2026-12-05T06:41:41.746Z returned HTTP 402 and
SERVICE_RESTRICTED_402. The probe correctly detects the outage; service recovery
has NOT occurred. The live probe used the already public deployed publishable
key in memory, without printing or retaining it.

## Release constraint

The workflow still needs a configured anonymous/publishable
VITE_SUPABASE_ANON_KEY secret. Its value is not inspected by this PR. Missing or
privileged configuration fails closed. No secret is created, no production
workflow is deployed, and no quota/billing setting is changed by this review.
