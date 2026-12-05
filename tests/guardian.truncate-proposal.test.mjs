import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const candidate = readFileSync(new URL('../docs/guardian/proposals/revoke-public-truncate.review.sql', import.meta.url), 'utf8')

test('review-only TRUNCATE proposal does not run as a migration or broaden data grants', () => {
  assert.match(candidate, /REVIEW-ONLY/)
  assert.match(candidate, /REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;/)
  assert.match(candidate, /has_table_privilege\(r\.oid, c\.oid, 'TRUNCATE'\)/)
  assert.match(candidate, /RAISE EXCEPTION/)
  assert.doesNotMatch(candidate, /\b(?:DROP|DELETE|UPDATE|INSERT|GRANT|ALTER\s+DEFAULT\s+PRIVILEGES)\s+(?:TABLE|ON|FROM|INTO|DEFAULT)/i)
  assert.doesNotMatch(candidate, /\b(?:auth|storage)\s*\./i)
})
