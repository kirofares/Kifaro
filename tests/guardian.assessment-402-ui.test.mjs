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

// Execute the actual component's TSX with isolated translation/JSX adapters.
// This verifies rendered messages and Retry behavior; it is not browser/Auth E2E.
const { default: ts } = await import('typescript')
const { default: vm } = await import('node:vm')
const compiled = ts.transpileModule(source + '\nexport { AssessmentLoadError }', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText
function render(status, ar = false) {
  let retried = 0
  const exports = {}
  const jsx = (type, props) => ({ type, props })
  vm.runInNewContext(compiled, { exports, require: name => name === '../i18n'
    ? { useTr: () => (en, arabic) => ar ? arabic : en }
    : name === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : {} })
  const tree = exports.AssessmentLoadError({ status, message: 'synthetic_backend_storage_details', retry: () => retried++ })
  const all = node => !node || typeof node !== 'object' ? [] : [node, ...[node.props?.children].flat(Infinity).flatMap(all)]
  const nodes = all(tree)
  return { text: JSON.stringify(tree), alert: nodes.find(n => n.props?.role === 'alert'),
    retry() { nodes.find(n => n.type === 'button').props.onClick(); return retried } }
}
test('402 renders bilingual service guidance, hides backend details and keeps Retry working', () => {
  for (const ar of [false, true]) {
    const view = render(402, ar)
    assert.ok(view.alert)
    assert.doesNotMatch(view.text, /synthetic_backend_storage_details/)
    assert.match(view.text, ar ? /خدمة التعلم غير متاحة مؤقتًا/ : /learning service is temporarily unavailable/)
    assert.equal(view.retry(), 1)
  }
})
test('non-402 errors retain their existing message and Retry behavior', () => {
  const view = render(500)
  assert.match(view.text, /synthetic_backend_storage_details/)
  assert.doesNotMatch(view.text, /subscription has expired/)
  assert.equal(view.retry(), 1)
})
