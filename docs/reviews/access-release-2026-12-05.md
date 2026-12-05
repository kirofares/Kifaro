# Checkout, assessment and staging routing review — 5 December 2026

Existing PR #71, no production rollout. Updated on main 4acc41f1 and the
reviewed candidates from #85 (dependencies) and #84 (outage UX/lazy routes).
Existing year/entitlement, checkout delivery and verified-callback rules are
preserved. The October report remains historical, not current evidence.

## Additional routing fix

A previously prepared local routing patch is now integrated and tested in this
branch rather than duplicated in another PR. Both lecture and module checkout
now require server-owned PAYMOB_MODE, PAYMOB_RETURN_URL and
PAYMOB_EXPECTED_SUPABASE_URL. Missing/invalid config returns 503 before Paymob.
Client-supplied return URLs, notification URLs, years and prices cannot replace
server values. The helper rejects HTTP, credentials/query injection, wrong hash
routes, a mismatched Supabase backend and known production frontend/backend
hosts in sandbox mode (including DNS trailing-dot aliases).

PAYMOB_MODE is a routing guard, not proof of the Paymob account's real mode.
The operator must independently verify provider test credentials/integrations.
The key-name heuristic in the existing frontend notice is not mode certification.

## Verification

Local Linux / Node 24.22.3 / npm 11.19.1:
- Combined changes passed 177 tests before routing: 147 Guardian, 11 Auth,
  6 Viva, 11 presence and 2 native toolchain fixtures; TypeScript/build passed.
- After adding routing, 168 Guardian tests passed. Two further DNS-alias cases
  are included in the final focused routing/checkout verification.
- Provider/Auth/database/storage/Bunny calls in handler tests are synthetic.
  No real student access, payment intention, callback or file delivery occurred.
- Current shared dependency tree audit reports zero findings; fresh hosted
  checks must validate the exact final commit. Large bundle warnings remain.

## Required release configuration and acceptance

Five Edge entrypoints plus the shared helper now belong to the release:
paymob-create-checkout, paymob-module-checkout, paymob-webhook, assessment-item,
assessment-submit. Deploying Pages alone does not deploy these functions.
**Do not deploy checkout functions before configuring and verifying all three
server routing settings.** Otherwise checkout correctly fails closed with 503.

Use a separately verified staging Supabase project and frontend with
PAYMOB_MODE=sandbox, matching PAYMOB_EXPECTED_SUPABASE_URL, and an HTTPS return
URL ending in #/payment/return. Use provider test keys and integration IDs;
never reuse the production database or execute live charges to test this code.

Still required: real guest/correct-year/wrong-year/unsubscribed/expired/revoked
sessions, account switching, free-lecture exceptions, provider Sandbox success,
decline, duplicate callback and resulting PDF/video delivery. An empty/failed
Data API response does not prove authorization enforcement. Quota issue #79,
public imagery #43, content completeness #41 and full bootstrap #75 remain open.

No production secrets/configuration, database, prices, permissions or content
were changed. Keep draft until environment-dependent gates and owner review.
