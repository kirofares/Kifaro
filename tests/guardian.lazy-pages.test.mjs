import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
test('student assessment and MCQ modules load on demand without static page imports', () => {
  assert.doesNotMatch(app, /import\s+\{[^}]+\}\s+from\s+'\.\/mcq\/MCQBankPage'/)
  assert.doesNotMatch(app, /import\s+\{[^}]+\}\s+from\s+'\.\/assessment\/AssessmentCenter'/)
  for (const name of ['MCQBankPage','MCQModulePage','MCQLecturePage']) {
    assert.match(app, new RegExp('const '+name+' = lazyPage'))
  }
  for (const name of ['AssessmentCenterPage','AssessmentItemPage','CasesPage','OSCEPage','SpottersPage','VivaBankPage']) {
    assert.match(app, new RegExp('const '+name+' = lazyPage'))
  }
})
