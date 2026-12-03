import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

function runProbe(http, key = 'synthetic-test-public-key', networkError = false) {
  const folder = mkdtempSync(join(tmpdir(), 'kifaro-rest-probe-'))
  try {
    const stub = networkError
      ? "globalThis.fetch = async () => { throw new Error('network down') }"
      : `globalThis.fetch = async (url, options) => {
          if (options.method !== 'GET' || options.redirect !== 'manual') throw new Error('incorrect method');
          if (!String(url).includes('limit=0')) throw new Error('not an empty read');
          if (options.headers.apikey !== 'synthetic-test-public-key') throw new Error('missing key');
          return { status: ${http}, ok: ${http >= 200 && http < 300}, body: { cancel: async () => {} } };
        }`
    const child = spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(stub),
      fileURLToPath(new URL('../scripts/guardian/check-supabase-rest.mjs', import.meta.url)),
    ], { cwd: folder, encoding: 'utf8', timeout: 6000, env: {
      ...process.env, GUARDIAN_SUPABASE_URL: 'https://example.supabase.co',
      GUARDIAN_SUPABASE_API_KEY: key,
    } })
    assert.equal(child.status, 0, child.stderr)
    const report = JSON.parse(readFileSync(join(folder, 'guardian-supabase-result.json'), 'utf8'))
    assert.doesNotMatch(child.stdout, /synthetic-test-public-key/)
    assert.doesNotMatch(JSON.stringify(report), /synthetic-test-public-key/)
    return report
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

test('public Data API GET 200 is reachable, without implying paid student access', () => {
  const report = runProbe(200)
  assert.equal(report.status, 'PASS')
  assert.equal(report.detail, 'PUBLIC_READ_REACHABLE')
})
test('HTTP 402 fails and is distinct from OPTIONS success', () => {
  const report = runProbe(402)
  assert.equal(report.status, 'FAIL')
  assert.equal(report.http, 402)
  assert.equal(report.detail, 'SERVICE_RESTRICTED_402')
})
test('401 is not reported as a healthy Data API', () => {
  assert.equal(runProbe(401).status, 'FAIL')
})
test('missing key is UNKNOWN, never PASS', () => {
  const report = runProbe(200, '')
  assert.equal(report.status, 'UNKNOWN')
  assert.equal(report.detail, 'CONFIG_MISSING_KEY')
})
test('network error is UNKNOWN, never PASS', () => {
  assert.equal(runProbe(200, 'synthetic-test-public-key', true).status, 'UNKNOWN')
})
