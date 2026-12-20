// RouterHouse stock swaps (src/components/swap/routerhouse.ts; node strips the types). Run: npm run test:routerhouse-swap
// Owner 2026-12-20: every swap on gullylabs.xyz goes through RouterHouse. These pin the request (the Gully Labs fee goes
// only to the Gully Labs Safe, only on EVM chains) and the pre-wallet checks of an order (only the RouterHouse router,
// exact-amount approvals, the quoted value). FORK=1 also asks the live API and simulates the order on a fork (anvil).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkEvmOrder, feeFrom, feeText, impactPct, NATIVE, RH_ROUTER, rhQuery, routeText } from '../src/components/swap/routerhouse.ts'

const SAFE = '0xCaf7C1ce6F234bED687264cBE6210a4ab5c12fd6'
const NVDA = '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC'
const fee = feeFrom('30', SAFE)

test('fee settings: both bps (1..100) and a 0x recipient, else none', () => {
  assert.deepEqual(fee, { bps: 30, recipient: SAFE })
  assert.equal(feeFrom('30', ''), null)
  assert.equal(feeFrom('', SAFE), null)
  assert.equal(feeFrom('101', SAFE), null)
  assert.equal(feeFrom('0.5', SAFE), null)
  assert.equal(feeFrom('30', '7S9b5c2vEYhiVzqijW2SehGzJ5DAio1X2KdN2fEXgykX'), null)
})

test('EVM query carries the Gully Labs fee to the Safe; Solana carries none', () => {
  const evm = rhQuery({ chainId: 4663, inputToken: NATIVE, outputToken: NVDA, amount: '1000', taker: '0x000000000000000000000000000000000000dEaD' }, fee)
  assert.equal(evm.get('platformFeeBps'), '30')
  assert.equal(evm.get('integrator'), SAFE)
  assert.equal(evm.get('checkFunds'), 'true')
  assert.equal(evm.get('slippageBps'), 'auto')
  const sol = rhQuery({ chainId: 'solana', inputToken: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', outputToken: 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp', amount: '10', slippageBps: 50 }, fee)
  assert.equal(sol.get('platformFeeBps'), null)
  assert.equal(sol.get('integrator'), null)
  assert.equal(sol.get('feeAccount'), null)
  assert.equal(sol.get('slippageBps'), '50')
  assert.match(feeText(true, fee), /Gully Labs adds no fee/)
  assert.match(feeText(false, fee), /Gully Labs adds 0\.3 %/)
})

const p = { chainId: 4663, inputToken: NVDA, outputToken: NATIVE, amount: '100' }
const approve = (over = {}) => ({ kind: 'erc20-approve', token: NVDA, spender: RH_ROUTER, amount: '100', transaction: { to: NVDA, data: '0x095ea7b3' + '0'.repeat(128) }, ...over })

test('an order may only call the RouterHouse router, with exact approvals and the quoted value', () => {
  assert.equal(checkEvmOrder({ approvals: [approve()], transaction: null }, p), null)
  assert.equal(checkEvmOrder({ approvals: [], transaction: { to: RH_ROUTER, data: '0x', value: '0' } }, p), null)
  assert.match(checkEvmOrder({ approvals: [approve({ spender: '0x1111111111111111111111111111111111111111' })] }, p), /not the RouterHouse router/)
  assert.match(checkEvmOrder({ approvals: [approve({ amount: '115792089237316195423570985008687907853269984665640564039457584007913129639935' })] }, p), /exact amount/)
  assert.match(checkEvmOrder({ approvals: [approve({ transaction: { to: NVDA, data: '0xa9059cbb' } })] }, p), /plain approve/)
  assert.match(checkEvmOrder({ transaction: { to: '0x2222222222222222222222222222222222222222', data: '0x', value: '0' } }, p), /does not call/)
  assert.match(checkEvmOrder({ transaction: { to: RH_ROUTER, data: '0x', value: '5' } }, p), /different amount/)
  const buy = { chainId: 4663, inputToken: NATIVE, outputToken: NVDA, amount: '1000' }
  assert.equal(checkEvmOrder({ transaction: { to: RH_ROUTER, data: '0x', value: '1000' } }, buy), null)
  assert.match(checkEvmOrder({ transaction: { to: RH_ROUTER, data: '0x', value: '999' } }, buy), /different amount/)
})

test('route line and price impact read both chain families', () => {
  assert.equal(routeText({ venues: [{ venue: 'RAMSES_CL', name: 'Ramses CL' }], route: { legs: [{ venue: 'RAMSES_CL', shareBps: 10000 }] } }), 'Ramses CL')
  assert.equal(routeText({ venues: [{ venue: 'A', name: 'Uni' }, { venue: 'B', name: 'Ram' }], route: { legs: [{ venue: 'A', shareBps: 6000 }, { venue: 'B', shareBps: 4000 }] } }), 'Uni 60 % · Ram 40 %')
  assert.equal(routeText({ routePlan: [{ venue: 'Raydium CLMM' }] }), 'Raydium CLMM')
  assert.equal(impactPct({ priceImpactBps: 3 }), 0.03)
  assert.equal(impactPct({ priceImpactPct: '0.0012' }), 0.12)
})
