import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SYSTEM_MODULES, projectUsesModules } from '../system-modules'

test('system module codes sort before REQ- so the REQ sequence is not reset', () => {
  for (const m of SYSTEM_MODULES) assert.ok(m.code < 'REQ-', `${m.code} must sort before REQ-`)
})

test('system module codes do not match the REQ-NNN sequence pattern', () => {
  for (const m of SYSTEM_MODULES) assert.equal(/^REQ-(\d+)$/.test(m.code), false)
})

test('there are exactly two system modules, one per kind', () => {
  assert.deepEqual(SYSTEM_MODULES.map((m) => m.kind), ['out_of_contract', 'out_of_scope'])
})

test('system modules carry the Greek titles the UI shows', () => {
  assert.deepEqual(SYSTEM_MODULES.map((m) => m.title), ['Εκτός σύμβασης', 'Εκτός scope έργου'])
})

test('internal projects and projects without a client do not use modules', () => {
  assert.equal(projectUsesModules({ isInternal: true, primaryCompanyId: 'c1' }), false)
  assert.equal(projectUsesModules({ isInternal: false, primaryCompanyId: null }), false)
  assert.equal(projectUsesModules({ isInternal: false, primaryCompanyId: 'c1' }), true)
})
