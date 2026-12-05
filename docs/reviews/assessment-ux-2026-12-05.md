# Assessment outage UX and route bundles — 5 December 2026

Existing PR #84. Updated on main and the dependency fix from #85; no release.

HTTP 402 shows bilingual temporary-service guidance, keeps Retry and suppresses
raw backend quota/billing details. Other errors keep the existing behavior.
Runtime component tests now check the actual compiled TSX with isolated
translation/JSX adapters, including Arabic/English rendering and Retry callbacks.
These are not browser, login, entitlement or payment tests.

The existing lazy MCQ/assessment routes preserve route names, named exports and
stale-chunk handling. The web build emits separate MCQ and assessment chunks.

## Measured local comparison

Same Linux / Node 24.22.3 / npm 11.19.1, patched dependencies and build environment:

| Entry JavaScript | Before lazy routes | After lazy routes |
| --- | ---: | ---: |
| Bytes | 885130 | 705326 |
| gzip (Python gzip default, same method) | 317931 | 207112 |

This is a 179804-byte reduction in the entry chunk; it is NOT a measured loading
latency or total download improvement. The deferred MCQ chunk is still large
and will download when visited. Large bundle warnings remain.

Guardian's original 24 tests passed, and the two added runtime component tests
passed. TypeScript and production build passed. Hosted CI/native compilation
and any live browser smoke results must be read separately for the final commit.
No claim of production UX improvement or authentication certification is made.
