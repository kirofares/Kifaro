// Server-owned configuration only. Missing configuration fails closed.
// This guards routing, not Paymob account mode: verify test keys/IDs in Dashboard.
export function checkoutRouting(get: (name: string) => string | undefined) {
  const rawReturn = get('PAYMOB_RETURN_URL')
  const expected = get('PAYMOB_EXPECTED_SUPABASE_URL')
  const actual = get('SUPABASE_URL')
  const mode = get('PAYMOB_MODE')
  if (!rawReturn || !expected || !actual || !['sandbox', 'live'].includes(mode || '')) return null
  try {
    const target = new URL(rawReturn)
    const backend = new URL(actual)
    if (target.protocol !== 'https:' || target.username || target.password || target.search
      || target.hash !== '#/payment/return') return null
    if (backend.protocol !== 'https:' || backend.username || backend.password || backend.search
      || backend.hash || backend.pathname !== '/' || backend.href !== new URL(expected).href) return null
    if (mode === 'sandbox' && (['kifaroedu.com', 'www.kifaroedu.com', 'kirofares.github.io'].includes(target.hostname.replace(/\.$/, ''))
      || backend.hostname.replace(/\.$/, '') === 'gwwauaybbqmzbwvpbxly.supabase.co')) return null
    return { returnUrl: target.href, notificationUrl: backend.origin + '/functions/v1/paymob-webhook' }
  } catch { return null }
}
