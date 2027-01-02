// server/pay-hold.mjs: no second quote while a payment for the same thing is being checked, and no way to keep an invoice shut.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HOLD_MS, notePayHold, payHeld } from '../server/pay-hold.mjs'

const wait = (confirmations = 0) => ({ ok: false, status: 202, pending: true, confirmations })
const T = 1_800_000_000_000

test('held while unclear, for this invoice or this account and plan only; free on a clear answer', () => {
  const inv = { kind: 'invoice', invoiceId: 'a' }
  const plan = { kind: 'plan', address: '0x1', plan: 'pro' }
  for (const q of [inv, plan]) {
    for (const r of [wait(), wait(3), { ok: false, status: 502 }]) {
      notePayHold(q, 'h1', r, T)
      assert.equal(payHeld(q, T + 1000)?.status, 409)
    }
    notePayHold(q, 'h2', { ok: false, status: 422 }, T + 1000) // another hash says nothing about the first
    assert.ok(payHeld(q, T + 1000))
  }
  for (const other of [{ ...inv, invoiceId: 'b' }, { ...plan, plan: 'team' }, { ...plan, address: '0x2' }, { ...plan, kind: 'analytics' }]) assert.equal(payHeld(other, T), null)
  notePayHold(inv, 'h1', { ok: false, status: 422 }, T + 2000)
  notePayHold(plan, 'h1', { ok: true }, T + 2000)
  assert.deepEqual([payHeld(inv, T + 2000), payHeld(plan, T + 2000)], [null, null])
})

test('a seen payment holds as long as it is asked about; a hash nobody has seen for half an hour, once a day', () => {
  const seen = { kind: 'invoice', invoiceId: 'seen' }
  const made = { kind: 'invoice', invoiceId: 'made-up' }
  for (let t = 0; t <= 4 * HOLD_MS; t += HOLD_MS / 2) {
    notePayHold(seen, 's', wait(1), T + t)
    notePayHold(made, `m${t}`, wait(), T + t)
    assert.ok(payHeld(seen, T + t), String(t))
    assert.equal(!!payHeld(made, T + t), t < HOLD_MS, String(t))
  }
  notePayHold(seen, 'made up', wait(), T + 4 * HOLD_MS) // does not take over from the real one
  notePayHold(seen, 'made up', { ok: false, status: 422 }, T + 4 * HOLD_MS)
  assert.ok(payHeld(seen, T + 4.5 * HOLD_MS))
  assert.equal(payHeld(seen, T + 5.1 * HOLD_MS), null)
  notePayHold(made, 'later', wait(), T + 86_400_000 + HOLD_MS)
  assert.ok(payHeld(made, T + 86_400_000 + HOLD_MS))
})
