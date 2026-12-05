import { writeFileSync } from 'node:fs'

// Anonymous, bounded metadata read only. Never log keys, response bodies or student data.
const key = process.env.GUARDIAN_SUPABASE_API_KEY || ''
const base = process.env.GUARDIAN_SUPABASE_URL || ''
const path = '/rest/v1/lecture_settings_public?select=*&limit=0'
const result = {
  checked_at: new Date().toISOString(), service: 'Anatomate Supabase Data API',
  probe: `GET ${path}`, status: 'UNKNOWN', http: null, detail: 'NOT_TESTED',
}

function anonymousKey(value) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return true
  // Decode only to reject privileged/misconfigured keys; this does not authenticate a JWT.
  try {
    const parts = value.split('.')
    return parts.length === 3 && parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))
      && JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'anon'
  } catch { return false }
}

let response
try {
  let url
  try { url = new URL(base) } catch { throw new Error('CONFIG_INVALID') }
  if (url.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)
      || url.port || url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    throw new Error('CONFIG_INVALID')
  }
  if (!key) throw new Error('CONFIG_MISSING_KEY')
  if (!anonymousKey(key)) throw new Error('CONFIG_NOT_ANONYMOUS')
  const headers = { apikey: key, Accept: 'application/json' }
  if (!key.startsWith('sb_publishable_')) headers.Authorization = `Bearer ${key}`
  response = await fetch(new URL(path, url), {
    method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  })
  result.http = response.status
  result.status = 'FAIL'
  result.detail = response.status === 402 ? 'SERVICE_RESTRICTED_402' : 'PUBLIC_READ_HTTP_ERROR'
  if (response.ok) {
    result.detail = 'UNEXPECTED_PUBLIC_READ_RESPONSE'
    if (/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) {
      const reader = response.body?.getReader()
      if (reader) {
        let size = 0
        const chunks = []
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            size += value.byteLength
            if (size > 1024) throw new Error('RESPONSE_TOO_LARGE')
            chunks.push(Buffer.from(value))
          }
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (Array.isArray(payload) && payload.length === 0) {
            result.status = 'PASS'
            result.detail = 'PUBLIC_READ_REACHABLE'
          }
        } catch (e) {
          if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw e
          // Invalid, nonempty or oversized bodies must not become false positives.
        } finally { await reader.cancel().catch(() => {}) }
      }
    }
  }
} catch (e) {
  result.status = 'UNKNOWN'
  result.detail = ['CONFIG_MISSING_KEY', 'CONFIG_INVALID', 'CONFIG_NOT_ANONYMOUS'].includes(e?.message)
    ? e.message : 'NETWORK_OR_TIMEOUT'
} finally { await response?.body?.cancel?.().catch(() => {}) }
writeFileSync('guardian-supabase-result.json', JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
// The workflow uploads this sanitized report before assert-reports enforces the result.
