import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clientIpFromHeaders, evidenceFromDesignated } from '../evidence'

test('cf-connecting-ip wins over x-forwarded-for', () => {
  assert.equal(
    clientIpFromHeaders({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }),
    '203.0.113.9',
  )
})

test('falls back to the first hop of x-forwarded-for', () => {
  assert.equal(clientIpFromHeaders({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }), '198.51.100.1')
})

test('missing both yields null instead of throwing', () => {
  assert.equal(clientIpFromHeaders({}), null)
  assert.equal(clientIpFromHeaders({ 'cf-connecting-ip': '', 'x-forwarded-for': '  ' }), null)
})

test('reads a real Headers object too', () => {
  const headers = new Headers({ 'cf-connecting-ip': '203.0.113.9' })
  assert.equal(clientIpFromHeaders(headers), '203.0.113.9')
})

test('an email reply from the designated person is flagged true', () => {
  assert.equal(
    evidenceFromDesignated({ requestedToId: 'u1' }, { userId: 'u1', email: null }, 'client@example.com'),
    true,
  )
  assert.equal(
    evidenceFromDesignated({ requestedToId: 'u1' }, { userId: null, email: 'Client@Example.com ' }, 'client@example.com'),
    true,
  )
})

test('an email reply from another colleague is flagged false, not rejected', () => {
  assert.equal(
    evidenceFromDesignated({ requestedToId: 'u1' }, { userId: 'u2', email: 'cfo@example.com' }, 'client@example.com'),
    false,
  )
})

test('an unknown sender with no designated email on file is flagged false', () => {
  assert.equal(evidenceFromDesignated({ requestedToId: 'u1' }, { userId: null, email: 'x@y.gr' }, null), false)
})
