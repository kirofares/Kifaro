import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))

test('React Router security patch is locked consistently across app and transitive packages', () => {
  const direct = pkg.dependencies['react-router-dom']
  const root = lock.packages[''].dependencies['react-router-dom']
  const dom = lock.packages['node_modules/react-router-dom']
  const router = lock.packages['node_modules/react-router']
  assert.equal(direct, '7.18.7')
  assert.equal(root, direct)
  assert.equal(dom.version, '7.18.7')
  assert.equal(dom.dependencies['react-router'], '7.18.7')
  assert.equal(router.version, '7.18.7')
  for (const dep of [dom, router]) {
    assert.match(dep.resolved, /^https:\/\/registry\.npmjs\.org\/react-router(?:-dom)?\/-\/react-router(?:-dom)?-7\.18\.7\.tgz$/)
    assert.match(dep.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/)
  }
})
