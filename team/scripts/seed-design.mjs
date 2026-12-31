// Sample data for the DESIGN PACK and the browser tests only (never production: it needs TEAM_DEV_LOGIN, which
// createApp refuses in production). Every person, site and number below is made up; the pack says so on each shot set.
// Run: node team/scripts/seed-design.mjs <data dir>
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as c from '../server/core.mjs'
import * as chat from '../server/chat.mjs'
import { all, openDb, run, one } from '../server/db.mjs'
import { setBacklog } from '../server/backlog.mjs'
import { closeMissed, generate, seedStarter } from '../server/routines.mjs'

/** `names`: other names for the same six people (the Learn pictures show nobody by name). */
export async function seed(dir, now = Date.now(), names = {}) {
  fs.rmSync(path.join(dir, 'team.sqlite'), { force: true })
  const db = openDb(path.join(dir, 'team.sqlite'))
  const D = 86_400_000
  const ownerId = c.ensureOwner(db, now - 40 * D, { sub: 'design-owner', email: 'owner@gullylabs.xyz', name: '' })
  const owner = one(db, 'select * from members where id = ?', ownerId)
  const mk = (email, name, role, daysAgo) => {
    name = names[name] ?? name
    const m = c.invite(db, now - daysAgo * D, owner, { email, name, role })
    c.memberForSignIn(db, now - daysAgo * D + 3_600_000, { sub: `design-${m.id}`, email, emailVerified: true, name })
    return one(db, 'select * from members where id = ?', m.id)
  }
  const lead = mk('maya@example.com', 'Maya Okafor', 'lead', 38)
  const staff = mk('jonas@example.com', 'Jonas Weber', 'staff', 35)
  const staff2 = mk('priya@example.com', 'Priya Nair', 'staff', 30)
  const seo = mk('tomas@example.com', 'Tomas Lind', 'seo', 28)
  const amb = mk('lena@example.com', 'Lena Park', 'ambassador', 33)
  const amb2 = mk('diego@example.com', 'Diego Ramos', 'ambassador', 20)
  c.invite(db, now - D, owner, { email: 'sam@example.com', name: 'Sam Cole', role: 'ambassador' })
  c.setVerifiedWallet(db, now - 30 * D, amb.id, '0x52908400098527886E0F7030069857D2E4169EE7')
  c.setVerifiedWallet(db, now - 18 * D, amb2.id, '0x8617E340B3D01FA5F11F306F4090FD50E238070D')
  c.saveSettings(db, now - 36 * D, owner, { rate_usd_per_point: 0.25, min_payout_usd: 10, marketing_safe: '0xde709f2102306220921060314715629080e2fb77' })

  c.addListings(db, now - 34 * D, owner, [
    ['routerhouse', 'alternativeto.net', 'AlternativeTo'], ['routerhouse', 'producthunt.com', 'Product Hunt'], ['routerhouse', 'dappradar.com', 'DappRadar'], ['routerhouse', 'defillama.com', 'DefiLlama'], ['routerhouse', 'coingecko.com', 'CoinGecko'], ['routerhouse', 'saashub.com', 'SaaSHub'],
    ['gullycore', 'dappradar.com', 'DappRadar'], ['gullycore', 'defillama.com', 'DefiLlama'], ['gullycore', 'alchemy.com', 'Alchemy Dapp Store'], ['gullycore', 'producthunt.com', 'Product Hunt'],
    ['zayden', 'theresanaiforthat.com', "There's An AI For That"], ['zayden', 'futuretools.io', 'Future Tools'], ['zayden', 'producthunt.com', 'Product Hunt'],
    ['gullyrpc', 'chainlist.org', 'Chainlist'], ['gullyrpc', 'rpc.info', 'RPC Info'], ['oriden', 'passkeys.directory', 'Passkeys Directory'], ['cairn', 'defillama.com', 'DefiLlama oracles'],
  ].map(([product, site, siteName]) => ({ product, site, siteName, submitUrl: `https://${site}/submit`, source: 'design sample' })))
  c.addTexts(db, now - 34 * D, owner, [
    { product: 'routerhouse', title: 'Swap routing question', body: 'I have been testing RouterHouse for swaps on Base and BNB. It checks several venues and shows the route before I sign. Has anyone compared the quotes with what they get elsewhere? I can share my numbers from last week.' },
    { product: 'routerhouse', title: 'Integration note for builders', body: 'For anyone building a wallet or a bot: RouterHouse has a quote and swap API that is free to integrate. The docs list the chains and the fee. I wired it into a small Telegram bot in an afternoon and can answer questions here.' },
    { product: 'zayden', title: 'Reading a transaction before signing', body: 'Zayden explains what a transaction will do in plain words before you sign it. I pasted a few approvals from my own wallet and it flagged an unlimited allowance I had forgotten. It is in early access, so expect gaps.' },
    { product: 'gullycore', title: 'Launch fee and pool fee', body: 'Gully Core charges a $2 launch fee per chain and 0.30% on pools made by outside builders. The fee schedule is the same on every chain and is in the docs. Sharing because I could not find it in one place before.' },
    { product: 'oriden', title: 'Passkey sign-in', body: 'Oriden lets an app offer passkey sign-in plus Google, X and wallets from one integration. I moved a side project to it last month. Happy to share what the setup looked like and what I would do differently.' },
  ].map((t) => ({ ...t, source: 'design sample' })))
  c.addAssets(db, now - 34 * D, owner, [
    { product: 'routerhouse', kind: 'post', title: 'Quote comparison', body: 'Checked the same 500 USDC to ETH swap on Base across four venues this morning. RouterHouse showed me each quote before I signed. Screenshot below.' },
    { product: 'routerhouse', kind: 'banner', title: 'Route view, 1200 x 675', file: 'routerhouse/route-view-1200x675.png' },
    { product: 'routerhouse', kind: 'video', title: 'A swap in 20 seconds', file: 'routerhouse/swap-20s.mp4' },
    { product: 'zayden', kind: 'post', title: 'Before you sign', body: 'Pasted an approval into Zayden before signing. It told me in one line what the contract could move. Early access is open.' },
    { product: 'zayden', kind: 'banner', title: 'Answer card, 1200 x 675', file: 'zayden/answer-card-1200x675.png' },
    { product: 'gullycore', kind: 'post', title: 'Fee schedule', body: 'Gully Core: $2 to launch on a chain, 0.30% pool fee for outside builders. One schedule on every chain.' },
    { product: 'gullycore', kind: 'video', title: 'Launch walk-through', file: 'gullycore/launch-45s.mp4' },
  ].map((a) => ({ ...a, source: 'design sample' })))

  // Tasks over the last month, some decided, some waiting, two due today, one overdue.
  const due = (h) => { const d = new Date(now); d.setUTCHours(h + 8, 0, 0, 0); return d.getTime() }
  let n = 0
  const doTask = (who, body, daysAgo, outcome) => {
    const at = now - daysAgo * D + (n++ % 7) * 3_600_000
    const t = c.createTask(db, at, lead, { ...body, assigneeId: who?.id })
    if (!who || outcome === 'open') return t
    c.submitProof(db, at + 4 * 3_600_000, who, t.id, { url: body.site === 'x.com' ? `https://x.com/sample/status/${1869000000000000000n + BigInt(t.id)}` : `https://${body.site ?? 'example.com'}/item/${1000 + t.id}`, note: '' })
    if (outcome === 'approved') c.decideTask(db, Math.min(now - 60_000, at + 9 * 3_600_000), lead, t.id, { approve: true })
    if (outcome === 'rejected') c.decideTask(db, at + 9 * 3_600_000, lead, t.id, { approve: false, reason: 'The link opens the draft, not the public page. Send the public link.' })
    return t
  }
  const T = (template, title, product, site, extra = {}) => ({ template, title, product, site, ...extra })
  for (let d = 29; d >= 1; d--) {
    if (d % 2) doTask(staff, T('data_entry', `Enter venue list, week ${Math.ceil((30 - d) / 7)}, part ${d}`, 'routerhouse'), d, 'approved')
    if (d % 3 === 0) doTask(staff2, T('social_share', `Share the route view post (${d})`, 'routerhouse', 'x.com'), d, 'approved')
    if (d % 4 === 0) doTask(amb, T('social_share', `Share the Zayden answer card (${d})`, 'zayden', 'x.com'), d, 'approved')
    if (d % 5 === 0) doTask(amb2, T('social_share', `Share the fee schedule post (${d})`, 'gullycore', 'x.com'), d, 'approved')
    if (d % 6 === 0) doTask(seo, T('seo_fix', `Fix titles on docs pages, batch ${d}`, 'gullyrpc'), d, 'approved')
  }
  doTask(staff, T('listing', 'List RouterHouse on AlternativeTo', 'routerhouse', 'alternativeto.net'), 9, 'approved')
  doTask(staff2, T('listing', 'List RouterHouse on DappRadar', 'routerhouse', 'dappradar.com'), 7, 'approved')
  doTask(staff, T('listing', 'List Gully Core on DefiLlama', 'gullycore', 'defillama.com'), 6, 'approved')
  doTask(seo, T('listing', 'List Railhaus on Chainlist', 'gullyrpc', 'chainlist.org'), 5, 'approved')
  doTask(staff, T('listing', 'List RouterHouse on Product Hunt', 'routerhouse', 'producthunt.com', { dueAt: due(15) }), 2, 'submitted')
  doTask(staff, T('submission', 'Submit Zayden to Future Tools', 'zayden', 'futuretools.io', { dueAt: due(11) }), 1, 'open')
  doTask(staff, T('data_entry', 'Check 40 venue logos against the official files', 'routerhouse', null, { dueAt: now - 2 * D, details: 'Use the sheet in the marketing folder. Mark each logo as official or wrong.' }), 4, 'open')
  doTask(staff, T('sign_up', 'Make the RouterHouse account on SaaSHub', 'routerhouse', 'saashub.com', { dueAt: due(17) }), 1, 'rejected')
  doTask(staff2, T('data_entry', 'Enter the December listing replies', 'gullycore', null, { dueAt: due(13) }), 1, 'submitted')
  doTask(null, T('social_share', 'Share the launch walk-through video', 'gullycore', 'x.com', { dueAt: now + 2 * D }), 1)
  doTask(null, T('data_entry', 'Tag 60 forum threads by topic', 'zayden', null, { dueAt: now + 3 * D }), 1)
  const post = c.startPost(db, now - 3 * D, amb, { textId: 1, site: 'reddit.com' })
  c.submitProof(db, now - 3 * D + 3_600_000, amb, post.id, { url: 'https://reddit.com/r/defi/comments/sample1' })
  c.decideTask(db, now - 2 * D, lead, post.id, { approve: true })
  const post2 = c.startPost(db, now - D, amb, { textId: 3, site: 'bitcointalk.org' })
  c.submitProof(db, now - 20 * 3_600_000, amb, post2.id, { url: 'https://bitcointalk.org/index.php?topic=sample2' })

  // Clicks and sign-ups on personal links.
  const key = Object.fromEntries(['routerhouse', 'zayden', 'gullycore'].map((p) => [p, c.setEventKey(db, now - 33 * D, owner, p).key]))
  let k = 0
  for (const [m, base] of [[amb, 9], [amb2, 5], [staff2, 2]]) {
    for (let d = 29; d >= 0; d--) {
      const clicks = Math.max(0, Math.round(base + 4 * Math.sin(d / 3 + base) + (d % 5)))
      for (let i = 0; i < clicks; i++) run(db, 'insert into clicks (ts, member_id, product, ip_hash, device_hash) values (?,?,?,?,?)', now - d * D - i * 600_000, m.id, ['routerhouse', 'zayden', 'gullycore'][i % 3], `ip${k}`, `dev${k++}`)
      if (m.role === 'ambassador' && d % (m === amb ? 2 : 3) === 0) {
        const at = now - d * D - 7_200_000
        const prod = ['routerhouse', 'zayden', 'gullycore'][d % 3]
        const bad = d === 12 ? { email: `x${d}@mailinator.com` } : d === 18 ? { ip: 'same-ip' } : {}
        const ev = { ref: m.ref_code, account: `acct-${m.id}-${d}`, email: `user${d}@example.org`, ip: `10.0.${m.id}.${d}`, device: `d-${m.id}-${d}`, ...bad }
        if (d === 18) c.reportSignup(db, at - 1000, prod, { ...ev, account: `acct-${m.id}-${d}-b` })
        c.reportSignup(db, at, prod, ev)
        if (d !== 4) c.reportSignup(db, at + 3_600_000, prod, { ...ev, firstAction: true })
      }
    }
  }
  void key
  // Wallets are signed with public test keys (anvil 1 and 2), never funded.
  const { addressOfKeyForTest, signPersonalForTest } = await import('../server/vendor/evm-sig.mjs')
  const pay = await import('../server/pay.mjs')
  for (const [m, k] of [[amb, '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'], [amb2, '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a']]) {
    const mm = one(db, 'select * from members where id = ?', m.id)
    const ch = pay.walletChallenge(db, now - 5 * D, mm, addressOfKeyForTest(k))
    pay.setPayoutWallet(db, now - 5 * D, mm, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, k) })
  }
  // Weekly pay and this Monday's run (fixedpay.mjs), waiting to be paid: sample amounts, a test key as the paying wallet
  const fixed = await import('../server/fixedpay.mjs')
  const { registerPayer } = await import('./pay-helpers.mjs')
  const { addDays, laDay, mondayOf } = await import('../server/time.mjs')
  registerPayer(db, now - 5 * D, owner)
  pay.setPayoutsOpen(db, now - 5 * D, owner, true)
  const cut = mondayOf(laDay(now))
  for (const [m, usd, from, payout] of [[amb, 100, -7, 'weekly'], [amb2, 40, -14, 'weekly'], [staff2, 150, -7, 'monthly']]) fixed.setPlan(db, now - 3_600_000, owner, m.id, { weeklyUsd: usd, startDay: addDays(cut, from), payout })
  fixed.buildRun(db, now, { cutDay: cut, fromBlock: 40_000_000, ownerId: owner.id, auto: true })

  // SEO
  const kws = [['routerhouse', 'dex aggregator base', 14, 1900], ['routerhouse', 'swap api', 22, 2400], ['routerhouse', 'best route swap bnb', 8, 720], ['zayden', 'explain crypto transaction', 6, 1300], ['zayden', 'what does this approval do', 11, 880], ['gullycore', 'launch token base', 31, 3600], ['gullyrpc', 'base rpc endpoint', 19, 5400], ['oriden', 'passkey login for dapps', 9, 590], ['cairn', 'hyperevm price oracle', 4, 320]]
  for (const [product, keyword, pos, volume] of kws) for (let w = 3; w >= 0; w--) c.saveKeyword(db, now - w * 7 * D, seo, { product, keyword, position: pos + w * (keyword.length % 4) - (w ? 0 : 0), volume, targetUrl: `https://${one(db, 'select 1') && ''}${{ routerhouse: 'routerhouse.xyz', zayden: 'askzayden.xyz', gullycore: 'gullycore.xyz', gullyrpc: 'railhaus.xyz', oriden: 'oriden.xyz', cairn: 'cairnfeeds.xyz' }[product]}/` })
  for (const [product, url] of [['routerhouse', 'https://routerhouse.xyz/'], ['routerhouse', 'https://docs.routerhouse.xyz/api'], ['zayden', 'https://askzayden.xyz/'], ['gullyrpc', 'https://railhaus.xyz/pricing']]) c.addFixPage(db, now - 20 * D, seo, { product, url })
  let f = 0
  for (const row of db.prepare('select id from seo_fixes order by id').all()) if (f++ % 3 !== 2) c.setFix(db, now - (f % 14) * D, seo, row.id, true)
  for (let i = 0; i < 14; i++) {
    const id = c.addBacklink(db, now - (i * 2 + 1) * D, seo, { product: ['routerhouse', 'zayden', 'gullycore', 'gullyrpc'][i % 4], sourceUrl: `https://${['alternativeto.net', 'dappradar.com', 'dev.to', 'medium.com', 'defillama.com', 'chainlist.org', 'reddit.com'][i % 7]}/sample-page-${i}`, targetUrl: 'https://routerhouse.xyz/', anchor: ['RouterHouse', 'swap router', 'Zayden', 'Gully Core', 'Railhaus RPC'][i % 5] })
    c.setBacklinkStatus(db, now - 3_600_000 * (i + 1), id, i === 5 ? 'lost' : 'live')
  }
  c.saveBrief(db, now - 6 * D, seo, { product: 'routerhouse', title: 'How a swap router picks a route', keyword: 'dex aggregator base', outline: 'What a route is. Why one venue is not enough. How quotes are compared. What the user sees before signing. Fees.', status: 'writing', dueAt: now + 4 * D })
  c.saveBrief(db, now - 12 * D, seo, { product: 'zayden', title: 'What an unlimited approval means', keyword: 'what does this approval do', outline: 'Approvals in plain words. Exact amount against unlimited. How to check yours. How to remove one.', status: 'published', url: 'https://blog.gullylabs.xyz/sample-approval-post' })
  c.saveBrief(db, now - 2 * D, seo, { product: 'gullyrpc', title: 'Picking an RPC endpoint for Base', keyword: 'base rpc endpoint', outline: 'Public against private endpoints. Limits. Latency. What to measure.', status: 'draft', dueAt: now + 9 * D })

  // Work release: X handles, one post held for its 7-day check, pay plans of each kind
  c.setXHandle(db, now - 20 * D, one(db, 'select * from members where id = ?', amb.id), 'lena_sample')
  const held = c.createTask(db, now - 2 * D, owner, { template: 'social_share', product: 'routerhouse', title: 'Post the router launch on X', assigneeId: amb.id, requireText: 'routerhouse.xyz' })
  const xid = ((BigInt(now - 2 * D + 3_600_000) - 1288834974657n) << 22n).toString()
  run(db, "update tasks set status = 'submitted', proof_url = ?, submitted_at = ?, verify_kind = 'x', verify_state = 'holding', verify_note = ?, verify_at = ?, recheck_at = ?, post_id = ? where id = ?", `https://x.com/lena_sample/status/${xid}`, now - 2 * D + 2 * 3_600_000, 'Posted by @lena_sample and carries routerhouse.xyz. Read again in 7 days; points are paid if it is still up.', now - 2 * D + 2 * 3_600_000, now + 5 * D, xid, held.id)
  run(db, 'insert or ignore into used_posts (post_id, member_id, task_id, at, state) values (?,?,?,?,?)', xid, amb.id, held.id, now - 2 * D, 'holding')
  // an on-chain task the chain check proved (a real recorded RouterHouse swap), waiting for a lead's approve
  const { loadFixtures } = await import('./fixture-rpc.mjs')
  const { explorerTx, ONCHAIN } = await import('../server/onchain.mjs')
  // the last recorded swap: the journey gate uses the first ones (journey-picks.mjs)
  const fx = loadFixtures().filter((f) => f.action === 'rh_swap' && !f.expect).at(-1)
  if (fx) {
    const ch = c.createTask(db, now - 3 * D, owner, { template: 'rh_swap', title: 'One swap through RouterHouse', assigneeId: amb.id })
    const h = fx.tx.hash.toLowerCase()
    run(db, "update tasks set status = 'submitted', proof_url = ?, submitted_at = ?, verify_kind = 'chain', verify_state = 'verified', verify_note = ?, verify_at = ?, verified_at = ?, chain_id = ?, tx_hash = ?, chain_result = 'verified', explorer_url = ?, post_id = ? where id = ?", h, now - 3_600_000, `A swap through the RouterHouse router on ${ONCHAIN.chains[fx.chainId].name}, sent by your wallet ${fx.tx.from.slice(0, 6)}…${fx.tx.from.slice(-4)}.`, now - 3_600_000, now - 3_600_000, fx.chainId, h, explorerTx(fx.chainId, h), `tx:${fx.chainId}:${h}`, ch.id)
    run(db, 'insert or ignore into used_posts (post_id, member_id, task_id, at, state) values (?,?,?,?,?)', `tx:${fx.chainId}:${h}`, amb.id, ch.id, now - 3_600_000, 'verified')
  }
  const payx = await import('../server/pay.mjs')
  payx.setPlans(db, now - 3 * D, owner, [staff2.id], { schedule: 'per_task', amountType: 'per_task', amountUsd: 18, holdDays: 2 })
  payx.setPlans(db, now - 3 * D, owner, [seo.id], { schedule: 'weekly', amountType: 'salary', amountUsd: 450 })
  payx.setPlans(db, now - 3 * D, owner, [staff.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 1200, currency: 'native' })
  // one run waiting to be signed, in USDC and ETH (made-up price for the design shots; production prices come from Base)
  const bid = Number(run(db, "insert into batches (month, created_at, created_by, status, total_cents, safe, file_json) values (?,?,?,'ready',?,?,'{}')", '2026-11', now - 2 * D, owner.id, 132500, '0xde709f2102306220921060314715629080e2fb77').lastInsertRowid)
  run(db, "insert into payouts (member_id, batch_id, kind, cents, wallet, status, created_at, basis, currency, asset, token, units, decimals, price_e8, price_source, price_feed, price_at, price_read_at) values (?,?,'fixed',120000,?,'ready',?,'salary','native','ETH',null,'797350000000000000',18,'150498160000','Chainlink ETH / USD on Base','0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70',?,?)", staff.id, bid, '0x52908400098527886E0F7030069857D2E4169EE7', now - 2 * D, now - 2 * D - 120_000, now - 2 * D)
  run(db, "insert into payouts (member_id, batch_id, kind, points, cents, wallet, status, created_at, basis, currency, asset, token, units, decimals, price_e8, price_source, price_at, price_read_at) values (?,?,'points',500,12500,?,'ready',?,'points','USDC','USDC','0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913','125000000',6,'100000000','1 USDC per $1 owed',?,?)", amb.id, bid, '0x8617E340B3D01FA5F11F306F4090FD50E238070D', now - 2 * D, now - 2 * D, now - 2 * D)
  // Open sign-up: applications in every state for the owner's Applications screen (sample people, never production).
  const appRow = (i, status, h, followers, ageDays, extra = {}) =>
    run(db, 'insert into applications (sub, email, name, status, created_at, updated_at, ip_hash, device_hash, x_user_id, x_handle, x_shown, x_name, x_created_at, x_followers, x_connected_at, verify_code, x_verified_at, post_id, post_url, wallet, wallet_msg, wallet_sig, wallet_at, submitted_at, decided_at, decided_by, reason) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      `design-app-${i}`, `${h ?? `visitor${i}`}@example.com`, extra.name ?? '', status, now - (i + 1) * 7_200_000, now, extra.ip ?? `ip${i}`, `dev${i}`, h ? String(9000 + i) : null, h ? h.toLowerCase() : null, h, extra.name ?? '', h ? now - ageDays * D : null, h ? followers : null, h ? now - i * 7_200_000 : null, h ? `GL-DEMO${i}` : null,
      status === 'draft' ? null : now - i * 7_000_000, status === 'draft' ? null : String(8000 + i), status === 'draft' ? null : `https://x.com/${h}/status/${8000 + i}`, status === 'draft' ? null : `0x${String(i).repeat(40)}`, status === 'draft' ? null : 'design sample', status === 'draft' ? null : '0x00', status === 'draft' ? null : now - i * 6_900_000,
      status === 'draft' ? null : now - i * 6_800_000, status === 'rejected' ? now - 3_600_000 : null, status === 'rejected' ? owner.id : null, extra.reason ?? null)
  appRow(1, 'submitted', 'NoraWrites', 18400, 2210, { name: 'Nora Lindqvist' })
  appRow(2, 'submitted', 'defi_kofi', 1260, 412, { name: 'Kofi Mensah', ip: 'shared' })
  appRow(3, 'submitted', 'Lena0nchain', 140, 96, { name: 'Lena', ip: 'shared' })
  appRow(4, 'rejected', 'quickflipz', 310, 120, { reason: 'Mostly reposts. Apply again with your own posts.', ip: 'shared' })
  appRow(5, 'draft', null, 0, 0, { name: 'Sam Ortega' })

  // Routines: four days of the starter set with some work sent in, some not, and today half taken
  seedStarter(db, now - 4 * D)
  const crew = [owner, lead, staff, staff2, seo, amb, amb2]
  for (let d = 4; d >= 0; d--) {
    const at = now - d * D
    closeMissed(db, at)
    generate(db, at)
    all(db, "select * from tasks where routine_id is not null and assignee_id is null and status = 'open' and closed_at is null and created_at = ? order by id", at).forEach((t, i) => {
      const fits = crew.filter((m) => t.for_roles.split(',').includes(m.role))
      if ((i + d) % (d ? 5 : 2) === 0 || !fits.length) return
      const m = fits[(i + d) % fits.length]
      run(db, 'update tasks set assignee_id = ? where id = ?', m.id, t.id)
      if ((i + d) % 7 === 3) return
      const sent = Math.min(now - 1000, at + 60_000 * (i + 5))
      run(db, "update tasks set status = ?, submitted_at = ?, proof_note = 'Did every step. One link on the page was old, now fixed.', verify_kind = 'hand', verify_state = 'needs_review', decided_by = ?, decided_at = ? where id = ?", d ? 'approved' : 'submitted', sent, d ? lead.id : null, d ? sent : null, t.id)
    })
  }
  setBacklog(db, now - 3 * D, owner, true)
  all(db, "select id from tasks where period = 'launch' and listing_id is null order by id").forEach((t, i) => {
    if (i % 4 > 1) return
    const m = crew[1 + (i % 6)]
    run(db, "update tasks set assignee_id = ?, status = ?, submitted_at = ?, proof_note = 'Went through every page. Three wrong lines, listed here.', verify_kind = 'hand', verify_state = 'needs_review', decided_by = ?, decided_at = ? where id = ?", m.id, i % 8 === 1 ? 'submitted' : 'approved', now - D, i % 8 === 1 ? null : owner.id, i % 8 === 1 ? null : now - D / 2, t.id)
  })
  seedChat(db, now, { owner, lead, staff, staff2, seo, amb, amb2 })
  return db
}

/** Conversations, a task thread, announcements and who is online (sample people and words). Room 1 is the Team room, room 2 is the owner and Maya. */
function seedChat(db, now, { owner, lead, staff, staff2, seo, amb, amb2 }) {
  const M = 60_000
  // Jonas has linked his Telegram (no bot is connected in the sample, so nothing is ever sent)
  run(db, "update members set tg_user_id = '7700100', tg_username = 'jonas_w', tg_linked_at = ? where id = ?", now - 20 * 86_400_000, staff.id)
  // the team group, registered, with two posts, and three questions (one waits)
  run(db, "insert or replace into tg_group (id, state, chat_id, title, confirmed_at, announce, people_count) values (1, 'on', '-1001', 'Gully Labs Team', ?, 1, 6)", now - 86_400_000)
  run(db, "insert into tg_group_people (tg_user_id, member_id, name, username, tg_status, in_group, seen_at) values ('7700100', ?, 'Jonas', 'jonas_w', 'member', 1, ?)", staff.id, now)
  run(db, "insert into tg_group_posts (key, text, button, start, created_at, sent_at) values ('tasks:1', '3 new tasks are open to take.', 'See tasks', 'tm-open', ?, ?), ('payrun:1', 'Monday''s pay run is sent.', 'My pay', 'tm-pay', ?, null)", now - 7_200_000, now - 7_200_000, now - 60_000)
  run(db, "insert into team_questions (member_id, text, created_at, answer, answered_at) values (?, 'Can I post the same reply on two forums?', ?, 'No. Write each one for that thread.', ?), (?, 'Which screenshot do you need for a listing?', ?, null, null)", staff.id, now - 90_000_000, now - 80_000_000, staff.id, now - 3_600_000)
  let n = 0
  const say = (room, who, minAgo, text, more = {}) => chat.send(db, now - minAgo * M, who, room, { text, nonce: `design-${++n}-xx`, ...more })
  const team = chat.listRooms(db, now - 9000 * M, owner)[0].id
  say(team, lead, 1530, 'Listings for RouterHouse are open again. Take one from the board and paste the link when it is live.')
  say(team, seo, 1522, 'I have DefiLlama. They ask for the contract addresses, I will use the ones in the docs.')
  const q = say(team, amb, 1490, 'Which banner should we use for the Base posts this week?')
  say(team, staff2, 1484, 'The route view one, 1200 x 675. It is in the Share kit.', { replyTo: q.id })
  say(team, amb, 1482, 'Got it, thank you.')
  say(team, staff, 190, `@${amb2.name} can you check the link in your last post? It opens the old docs page.`, { mentions: [amb2.id] })
  say(team, amb2, 171, 'Fixed, it was https://docs.routerhouse.xyz without the page.')
  say(team, lead, 34, `@${amb.name} @${staff.name} two forum posts are still open for today.`, { mentions: [amb.id, staff.id] })
  say(team, staff, 31, 'I take the one on r/ethdev.')
  const dm = chat.openDirect(db, now - 400 * M, owner, lead.id).id
  say(dm, owner, 390, 'How far are we with the listings?')
  say(dm, lead, 372, 'Eleven live, four sent and waiting for the sites. Product Hunt needs your OK on the date.')
  const mine = one(db, "select id, title from tasks where assignee_id = ? and status in ('open','submitted') order by id desc limit 1", staff.id)
  say(dm, owner, 368, 'Tuesday works.')
  say(dm, lead, 21, 'Good. Jonas is on it, here is his task.', { taskId: mine?.id })
  say(dm, lead, 20, 'I will tell you when it is up.')
  chat.markRead(db, owner, team, q.id + 4)
  for (const m of [staff, staff2, seo]) chat.markRead(db, m, team, 1e9)
  const dm2 = chat.openDirect(db, now - 300 * M, amb, lead.id).id
  say(dm2, amb, 260, 'My post on X was sent back. What should I change?')
  say(dm2, lead, 244, 'Say in the text that you are a Gully Labs ambassador, then send it again.')
  if (mine) {
    chat.comment(db, now - 95 * M, staff, mine.id, { text: 'The site wants a square logo. Which file do I use?', nonce: 'design-task-1' })
    chat.comment(db, now - 88 * M, lead, mine.id, { text: 'The mark in the Brand library, 512 px, dark version.', nonce: 'design-task-2' })
  }
  const old = chat.announce(db, now - 4300 * M, owner, { title: 'New proof rule for posts', text: 'Every post must say in its own text that you work with Gully Labs.\n\nPosts without it are sent back. The rule is on each task as a tick box.' })
  for (const m of [lead, staff, staff2, seo, amb]) chat.readNews(db, now - 4000 * M, m, old.id)
  const fresh = chat.announce(db, now - 130 * M, lead, { title: 'Weekly call moves to Thursday', text: 'From this week the team call is on Thursday at 9:00 AM Pacific.\n\nThe link stays the same: https://gullylabs.xyz' })
  for (const m of [staff2, seo]) chat.readNews(db, now - 100 * M, m, fresh.id)
  for (const [m, min] of [[lead, 0], [staff2, 0], [amb, 0], [staff, 14], [seo, 190], [amb2, 1700]]) chat.here(db, now - min * M, m)

  // Our articles on other sites: real articles of two blogs, with posts in each state a row can be in
  const D = 86_400_000
  const add = (product, url, title, days) => run(db, 'insert into articles (product, url, title, published_at, first_seen, read_at) values (?,?,?,?,?,?)', product, url, title, now - days * D, now, now)
  add('routerhouse', 'https://blog.routerhouse.xyz/feature-widgets-2026-12-23/', 'The swap widget: a swap box on your site in one script tag', 7)
  add('routerhouse', 'https://blog.routerhouse.xyz/feature-plans-2026-12-29/', 'Plans: free without a key, higher limits on a Railhaus plan', 1)
  add('peddleswap', 'https://blog.peddleswap.xyz/peddleswap-on-base/', 'PeddleSwap on Base: swap, launch, lock and trade stocks', 4)
  const post = (site, url, state, checks, note) => run(db, 'insert into article_posts (article_id, site, live_url, url_key, state, checks, note, checked_at, by_id, at) values (1,?,?,?,?,?,?,?,?,?)', site, url, url, state, JSON.stringify(checks), note, now, staff.id, now)
  post('devto', 'https://dev.to/routerhouse/example-post', 'live', { title: true, link: true, original: true }, null)
  post('hashnode', 'https://routerhouse.hashnode.dev/example-post', 'wrong', { title: true, link: true, original: false }, 'Not right yet: the original address is not ours.')
  post('medium', 'https://medium.com/routerhouse/example-post', 'unread', { title: true, link: true }, 'Medium does not let us open the post (403). Its feed was read instead. A lead opens it and confirms.')
}

// run as a script only (seed-journeys.mjs imports seed() without running it)
if (process.argv[2] && path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  await seed(process.argv[2])
  console.log('seeded', process.argv[2])
}
