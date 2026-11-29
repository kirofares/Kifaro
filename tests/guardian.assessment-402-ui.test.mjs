import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/assessment/AssessmentCenter.tsx', import.meta.url), 'utf8')

test('assessment loading distinguishes transport HTTP 402 from entitlement expiry', () => {
  assert.match(source, /const \{ data, error, status \} = await query/)
  assert.match(source, /setLoadStatus\(status\)/)
  assert.match(source, /status === 402/)
  assert.match(source, /status !== 402 && <small>\{message\}<\/small>/)
  assert.match(source, /This does not mean your subscription has expired/)
  assert.match(source, /هذا لا يعني انتهاء اشتراكك/)
  assert.equal((source.match(/<AssessmentLoadError message=\{loadError\} status=\{loadStatus\} retry=\{retry\} \/>/g) || []).length, 3)
  assert.match(source, /onClick=\{retry\}/)
})
