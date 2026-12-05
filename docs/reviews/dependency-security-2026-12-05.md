# Dependency remediation — 5 December 2026

Related: Issue #50, existing PR #85. This extends the Router 7.18.7 candidate;
it does not release the site or modify payment/access rules.

## Reproduced and repaired

A fresh full registry audit of PR #85 found four affected packages: cross-spawn
(critical), tar and DOMPurify (high), minimatch (low). This is newer evidence
than the 3 December CI snapshot. Findings are package totals, not unique CVEs.

| Package | Before | After | Scope |
| --- | --- | --- | --- |
| cross-spawn | 7.0.6 | 7.1.2 | Existing compatible Ionic subprocess range |
| DOMPurify | 3.4.17 | 3.5.1 | Existing optional jsPDF range |
| minimatch | 11.0.9 | 11.0.10 | Existing glob range |
| tar | 7.5.22 | 8.1.3 | Override scoped to @capacitor/cli |

The checked Capacitor 8.x CLI releases still request tar ^7.5.3. The current
tar advisories require v8; pinning only @capacitor/cli's tar to 8.1.3 avoids
an unrelated Capacitor SDK/CLI upgrade or a project-wide override. tar v8
requires Node >=22, compatible with this project's engines and CI. The
existing native project generation/sync regression actually extracts both
Capacitor templates using this dependency. It passed for Android and iOS.
Native compiler CI remains a separate required check; local scaffolding is
not native compilation or a Windows command-injection reproduction.

## Local validation

Linux, Node 24.22.3, npm 11.19.1: fresh npm ci; full npm audit: zero findings.
52 tests passed: 22 Guardian, 11 Auth, 6 Viva, 11 presence, 2 toolchain.
TypeScript and production web build passed. No real student login or payment was performed.

CI retains full audit JSON even on failure; its moderate-or-higher gate is
unchanged. Guardian's production-only audit remains independently enforced.
Use fresh hosted results and their exact commit before accepting the candidate.
Zero findings describes this audit snapshot, not perpetual security.

## Release and rollback

Keep the existing PR for review. No main merge or production deployment is
included. Review native builds and navigation before a separately approved
release. If the scoped tar override breaks a supported native workflow,
hold the release and repair the integration; do not bypass the audit gate or
silently restore a known-vulnerable dependency. Remove the override only when
an upstream compatible CLI resolves to a patched tar and the same tests pass.
