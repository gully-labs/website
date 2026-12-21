#!/usr/bin/env node
// Approved pay run -> one team claims round: the Merkle tree (served to claimants) + the Safe Transaction Builder batch
// the owner signs from the Gully Labs Marketing Safe (approve + createRound). Reads Base only (next round id, the
// Safe's balance); sends nothing, holds no key.
//
//   node team/scripts/claims-round.mjs --run run.json --contract 0x... [--token usdc|eth] [--days 60] [--start <unix>]
//        [--label "2026-12 team payouts"] [--round <n>] [--rpc <Base RPC>] [--out <dir>]
//
// run.json: a portal run (GET /api/runs/<id>: lines with wallet + cents; USDC) or { "lines": [{ "account", "amount" }] }
// with amounts in base units (wei for --token eth). Without --round the next id is read from the contract on Base.
import fs from 'node:fs'
import path from 'node:path'
import { BASE_CHAIN_ID, BASE_RPC_DEFAULT, BASE_USDC } from '../server/chain.mjs'
import { NATIVE, SEL, buildRound, linesFromRun, safeBatchFile } from '../server/claims.mjs'

const MARKETING_SAFE = '0xCf59D67205ccCb93ac15F9B15074b15E64a2952B' // registry: Gully Labs Marketing Safe on Base

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? '1' : all[i + 1]]] : acc), []))
const die = (m) => { console.error(m); process.exit(2) }

async function rpc(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const j = await r.json()
  if (j.error) throw new Error(`${method}: ${j.error.message}`)
  return j.result
}

const main = async () => {
  if (!args.run || !args.contract) die('usage: --run <run.json> --contract <claims contract> [--token usdc|eth] [--days 60] [--start <unix>] [--label ...] [--round <n>] [--rpc <url>] [--out <dir>]')
  const run = JSON.parse(fs.readFileSync(args.run, 'utf8'))
  const eth = (args.token ?? 'usdc') === 'eth'
  const lines = run.lines?.[0]?.cents != null ? linesFromRun(run) : run.lines
  if (eth && run.lines?.[0]?.cents != null) die('A portal run is in USDC. ETH rounds need lines with amounts in wei.')
  const rpcUrl = args.rpc ?? process.env.TEAM_BASE_RPC ?? BASE_RPC_DEFAULT
  const chainId = Number(await rpc(rpcUrl, 'eth_chainId', []))
  if (chainId !== BASE_CHAIN_ID) die(`The RPC answers chain ${chainId}, not Base.`)
  const code = await rpc(rpcUrl, 'eth_getCode', [args.contract, 'latest'])
  if (code === '0x') die('There is no contract at --contract on Base.')
  const count = BigInt(await rpc(rpcUrl, 'eth_call', [{ to: args.contract, data: SEL.roundCount }, 'latest']))
  const roundId = args.round ? Number(args.round) : Number(count) + 1
  if (roundId !== Number(count) + 1) die(`The next round on chain is ${Number(count) + 1}, not ${roundId}.`)
  const now = Math.floor(Date.now() / 1000)
  const start = args.start ? Number(args.start) : 0 // 0 = claims open when the Safe batch executes
  const end = (start || now) + Number(args.days ?? 60) * 86400
  const r = buildRound({ chainId, contract: args.contract, roundId, token: eth ? NATIVE : BASE_USDC, lines, start, end, label: args.label ?? (run.month ? `${run.month} team payouts` : '') })
  const out = args.out ?? '.'
  fs.mkdirSync(out, { recursive: true })
  const treeFile = path.join(out, `team-claims-round-${roundId}.json`)
  const safeFile = path.join(out, `team-claims-round-${roundId}-safe-batch.json`)
  fs.writeFileSync(treeFile, JSON.stringify(r, null, 1) + '\n')
  fs.writeFileSync(safeFile, JSON.stringify(safeBatchFile(r, { safe: MARKETING_SAFE }), null, 1) + '\n')
  // Funding: what the Safe holds now (the batch reverts as a whole if it holds less).
  const bal = eth
    ? BigInt(await rpc(rpcUrl, 'eth_getBalance', [MARKETING_SAFE, 'latest']))
    : BigInt(await rpc(rpcUrl, 'eth_call', [{ to: BASE_USDC, data: '0x70a08231' + MARKETING_SAFE.slice(2).toLowerCase().padStart(64, '0') }, 'latest']))
  const unit = eth ? 'wei' : 'USDC base units (6 decimals)'
  console.log(`Round ${roundId}: ${r.claims.length} people, total ${r.total} ${unit}, root ${r.root}`)
  console.log(`Claims open ${start ? new Date(start * 1000).toISOString() : 'when the batch executes; sign it before ' + new Date(r.signBy * 1000).toISOString()}, end ${new Date(end * 1000).toISOString()} (the rest returns to the Marketing Safe)`)
  console.log(BigInt(r.total) > bal ? `FUND FIRST: the Marketing Safe holds ${bal}; send ${BigInt(r.total) - bal} more ${unit} before signing.` : `The Marketing Safe holds enough (${bal}).`)
  console.log(`Tree: ${treeFile}\nSafe batch (Transaction Builder, Base): ${safeFile}`)
}
main().catch((e) => die(e.code ? `${e.code}: ${e.message}` : e.message))
