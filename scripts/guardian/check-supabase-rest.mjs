import { writeFileSync } from 'node:fs'

// Anonymous read-only probe. Do not check student data, paid files, or payment flows.
// No credential values, response bodies, request IDs, or URLs with secrets are logged.
const KEY = process.env.GUARDIAN_SUPABASE_API_KEY || ''
const BASE = process.env.GUARDIAN_SUPABASE_URL || ''
const result = {
  checked_at: new Date().toISOString(),
  service: 'Anatomate Supabase Data API',
  probe: 'GET /rest/v1/lecture_settings_public?select=*&limit=0',
  status: 'UNKNOWN',
  http: null,
  detail: 'NOT_TESTED',
}
try {
  const url = new URL(BASE)
  if (url.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)
      || url.username || url.password || url.search || url.hash) {
    throw new Error('CONFIG_INVALID')
  }
  if (!KEY || /\s/.test(KEY)) throw new Error('CONFIG_MISSING_KEY')
  const headers = { apikey: KEY, Accept: 'application/json' }
  // Legacy anon JWTs may be used as a bearer; sb_publishable keys are not JWTs.
  if (KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + KEY
  const resp = await fetch(new URL('/rest/v1/lecture_settings_public?select=*&limit=0', url), {
    method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  })
  result.http = resp.status
  // A 2xx means the public read path is reachable, NOT that student content works.
  result.status = resp.ok ? 'PASS' : 'FAIL'
  result.detail = resp.ok ? 'PUBLIC_READ_REACHABLE' : resp.status === 402 ? 'SERVICE_RESTRICTED_402' : 'PUBLIC_READ_HTTP_ERROR'
  await resp.body?.cancel?.().catch(() => {})
} catch (e) {
  result.detail = e?.message === 'CONFIG_MISSING_KEY' || e?.message === 'CONFIG_INVALID'
    ? e.message : 'NETWORK_OR_TIMEOUT'
}
writeFileSync('guardian-supabase-result.json', JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
// Exit zero: the workflow uploads evidence first, then assert-reports enforces status.
