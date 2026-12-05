import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const publicKey = 'sb_publishable_synthetic_guardian_fixture'
const jwt = role => ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'signature'].join('.')
function runProbe({ http = 200, key = publicKey, body = '[]', type = 'application/json', network = false,
  base = 'https://example.supabase.co', noFetch = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'kifaro-rest-probe-'))
  try {
    const stub = `globalThis.fetch = async (url, options) => {
      if (${noFetch}) { process.stderr.write('UNEXPECTED_FETCH'); throw new Error('unexpected fetch'); }
      if (${network}) throw new Error('network contains secret ${publicKey}');
      if (String(url) !== 'https://example.supabase.co/rest/v1/lecture_settings_public?select=*&limit=0'
          || options.method !== 'GET' || options.redirect !== 'manual' || !options.signal) throw new Error('wrong request');
      if (options.headers.apikey !== ${JSON.stringify(key)}) throw new Error('missing key');
      if (options.headers.Authorization !== ${JSON.stringify(key.startsWith('sb_publishable_') ? undefined : 'Bearer ' + key)}) throw new Error('wrong bearer');
      return new Response(${http === 204 ? 'null' : JSON.stringify(body)}, { status: ${http}, headers: { 'content-type': ${JSON.stringify(type)} } });
    }`
    const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub),
      fileURLToPath(new URL('../scripts/guardian/check-supabase-rest.mjs', import.meta.url))], {
      cwd: folder, encoding: 'utf8', timeout: 6000,
      env: { ...process.env, GUARDIAN_SUPABASE_URL: base, GUARDIAN_SUPABASE_API_KEY: key },
    })
    assert.equal(child.status, 0, child.stderr)
    assert.equal(child.stderr, '')
    const reportText = readFileSync(join(folder, 'guardian-supabase-result.json'), 'utf8')
    for (const output of [reportText, child.stdout]) {
      if (key) assert.ok(!output.includes(key), 'key must not be logged')
      assert.ok(!output.includes('synthetic-student'), 'response must not be logged')
    }
    return JSON.parse(reportText)
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

test('anonymous public GET accepts only bounded empty JSON, not student access certification', () => {
  assert.equal(runProbe().status, 'PASS')
  assert.equal(runProbe({ key: jwt('anon') }).status, 'PASS')
})
for (const http of [301, 401, 402, 403, 429, 500]) test(`HTTP ${http} cannot pass`, () => {
  const r = runProbe({ http })
  assert.equal(r.status, 'FAIL')
  assert.equal(r.http, http)
  if (http === 402) assert.equal(r.detail, 'SERVICE_RESTRICTED_402')
})
test('successful HTTP with HTML, invalid JSON, nonempty data, huge data or no body cannot pass', () => {
  for (const fixture of [ { type: 'text/html', body: '<html>proxy</html>' }, { body: '{}' },
    { body: 'broken' }, { body: '[{"id":"synthetic-student"}]' }, { body: ' '.repeat(2048) + '[]' }, { http: 204 } ]) {
    assert.equal(runProbe(fixture).status, 'FAIL')
  }
})
test('missing, privileged and malformed keys are rejected before any request', () => {
  for (const key of ['', 'sb_secret_synthetic', jwt('service_role'), jwt('authenticated'), 'invalid']) {
    const r = runProbe({ key, noFetch: true })
    assert.equal(r.status, 'UNKNOWN')
    assert.equal(r.detail, key ? 'CONFIG_NOT_ANONYMOUS' : 'CONFIG_MISSING_KEY')
  }
})
test('invalid URLs cannot send an API key elsewhere', () => {
  for (const base of ['', 'http://example.supabase.co', 'https://evil.example', 'https://example.supabase.co:8443',
    'https://example.supabase.co/path', 'https://user:password@example.supabase.co', 'https://example.supabase.co?token=x']) {
    assert.equal(runProbe({ base, noFetch: true }).detail, 'CONFIG_INVALID')
  }
})
test('network failures stay UNKNOWN and never leak exception messages', () => {
  const r = runProbe({ network: true })
  assert.equal(r.status, 'UNKNOWN')
  assert.equal(r.detail, 'NETWORK_OR_TIMEOUT')
})
