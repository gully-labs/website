// Builds the submission pack for every product on every catalogue site it fits (owner 2026-12-21: "we provide all our
// branding graphics, text etc, for all projects"). Runs on the build laptop; it submits nothing anywhere.
//
//   node team/scripts/build-listing-packs.mjs --out "C:\Users\Admin\Desktop\MARKETING" [--product tendra] [--no-shots] [--modules <node_modules>]
//
// Per product:  <out>/<Product>/listings/_assets/   the official mark (byte-identical) + square PNGs at the sizes the
//                                                   sites ask for + screenshots of the live site + SOURCES.json (sha256)
//   --box-dir <dir>   screenshots and home-page text taken on our own box by team/scripts/box-shots.mjs, used only for
//                     a host this laptop's network cannot open (the source line says so)
//   --plan            print the hosts and sizes box-shots.mjs needs, build nothing
//               <out>/<Product>/listings/<site>/    pack.txt (plain text for Notepad) + hard links to the files that site needs
// Every word comes from the Gully registry, the hub product list and the product's own home page (the same sitePack the
// portal shows); every text passes the banned-phrase check or the pack is not written. Logos are only ever scaled down
// from the official file onto a square, never redrawn, recoloured or enlarged past a PNG's own size.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { openDb } from '../server/db.mjs'
import * as lst from '../server/listings.mjs'
import { bannedHits } from '../server/phrases.mjs'
import { PRODUCTS } from '../server/products.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null)
const MARKS = path.join(here, '../../public/corp/marks')
export const FOLDER = { gullylabs: 'GullyLabs', routerhouse: 'RouterHouse', gullycore: 'GullyCore', peddleswap: 'PeddleSwap', peddles: 'Peddles', tendra: 'Tendra', oriden: 'Oriden', zayden: 'Zayden', morion: 'Morion', morionsafe: 'MorionSafe', railhaus: 'Railhaus', cairn: 'Cairn', gullysecurity: 'GullySecurity', kre8: 'Kre8', swoop: 'SwoopAds', icekut: 'ICEKUT' }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const TODAY = new Date().toISOString().slice(0, 10)

/** Square sizes a site asks for, read from its own words ("240x240", "512 px"); 512 when it names none. */
export const logoSizes = (site) => {
  const t = `${site.requirements?.logo ?? ''}`
  const n = [...t.matchAll(/(\d{2,4})\s*(?:x|×|by)\s*(\d{2,4})/gi)].filter((m) => m[1] === m[2]).map((m) => Number(m[1]))
  const one = [...t.matchAll(/(\d{2,4})\s*px/gi)].map((m) => Number(m[1]))
  const all = [...new Set([...n, ...one])].filter((x) => x >= 32 && x <= 2048)
  return all.length ? all.slice(0, 3) : [512]
}
/** Screenshot sizes a site asks for; 1280 x 800 when it names none. */
export const shotSizes = (site) => {
  const t = `${site.requirements?.screenshots ?? ''}`
  const all = [...t.matchAll(/(\d{3,4})\s*(?:x|×|by)\s*(\d{3,4})/gi)].map((m) => [Number(m[1]), Number(m[2])]).filter(([w, h]) => w >= 320 && w <= 2560 && h >= 200 && h <= 1600)
  return all.length ? all.slice(0, 2) : [[1280, 800]]
}
const pngSize = (buf) => (buf.subarray(1, 4).toString() === 'PNG' ? buf.readUInt32BE(16) : null)

/** The official file drawn by the browser, fitted inside a clear square: scaled only, its shape and colours untouched. */
async function renderLogo(browser, file, size) {
  const type = /\.svg$/i.test(file) ? 'image/svg+xml' : 'image/png'
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.setContent(`<style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px;object-fit:contain}</style><img src="data:${type};base64,${fs.readFileSync(file).toString('base64')}">`)
  await page.waitForFunction(() => document.images[0].complete && document.images[0].naturalWidth > 0)
  const png = await page.screenshot({ type: 'png', omitBackground: true })
  await ctx.close()
  return png
}
const link = (from, to) => {
  fs.rmSync(to, { force: true })
  try {
    fs.linkSync(from, to)
  } catch {
    fs.copyFileSync(from, to)
  }
}
const wrap = (s, n = 100) => String(s).split('\n').map((l) => l.replace(new RegExp(`(.{1,${n}})(\\s+|$)`, 'g'), '$1\n').trimEnd()).join('\n')
const stated = (v) => v && !/^not stated/i.test(v)

/** The plain-text pack a member reads in Notepad. Only fields with a source are written. */
export function packText(p, site, sp, files) {
  const L = []
  const add = (k, v) => v && L.push(`${k}\n${wrap(v)}\n`)
  const title = `${p.name} on ${site.name}`
  L.push(title, '='.repeat(title.length), '')
  L.push(`Submit here (by hand, with your own account): ${site.submitUrl}`)
  L.push(`Cost: ${sp.cost?.label ?? 'not stated'}${stated(sp.cost?.priceText) && sp.cost.type !== 'free' ? `\n  The site says: ${sp.cost.priceText}` : ''}`)
  if (sp.cost?.paidOnly) L.push('  DO NOT PAY OR SUBMIT until the owner has approved this cost in the team portal.')
  const gate = site.gate && lst.CATALOG.gates[site.gate]?.product === p.id ? lst.CATALOG.gates[site.gate] : null
  if (gate) L.push(`  DO NOT SUBMIT YET. ${gate.label}. The team portal opens this site by itself; copy the final text there.`)
  L.push(`Product status today: ${p.status === 'live' ? 'Live' : sp.statusLabel}`, '')
  add(`NAME${sp.limits.name ? ` (limit ${sp.limits.name})` : ''}`, sp.name)
  add(`ONE-LINE PITCH${sp.limits.tagline ? ` (limit ${sp.limits.tagline}, this is ${sp.pitch?.length})` : ''}`, sp.pitch)
  add(`SHORT DESCRIPTION (${sp.short.length} characters)`, sp.short)
  add(`LONG DESCRIPTION${sp.limits.description ? ` (limit ${sp.limits.description}, this is ${sp.long.length})` : ` (${sp.long.length} characters)`}`, sp.long)
  for (const t of gate ? lst.siteTexts(site, { open: false, supportedUrl: gate.supportedUrl }) : []) add(`TEXT FOR THIS SITE: ${t.label.toUpperCase()}`, t.text)
  add('CATEGORY', [sp.category && `Ours: ${sp.category}`, stated(sp.siteCategories) && `This site offers: ${sp.siteCategories}`, 'Pick the closest one the form shows.'].filter(Boolean).join('\n'))
  add('LINKS', sp.links.map(([k, v]) => `${k}: ${v}`).join('\n'))
  if (sp.chains) add('LIVE CHAINS', sp.chains)
  add('TEAM / FOUNDER FIELDS', `Company: ${sp.team.company}\nContact email: ${sp.team.contact}`)
  add('IF THE SITE ASKS', `Audit: ${sp.audit}\nToken: ${p.name} has no token of its own. Leave token fields empty; if the form requires one, stop and tell a lead.\nNever write: audited, cheapest, best price, first, only.${p.status !== 'live' ? `\nSay "${sp.statusLabel}" wherever the form asks for status.` : ''}`)
  const r = site.requirements ?? {}
  add('WHAT THIS SITE ASKS FOR', [['Account', r.account], ['Logo', r.logo], ['Screenshots', r.screenshots], ['Review time', r.reviewTime], ['Also', r.other], ['Link type', site.rel]].filter(([, v]) => stated(v)).map(([k, v]) => `${k}: ${v}`).join('\n') || 'Nothing stated on its pages.')
  add('FILES IN THIS FOLDER', files.length ? files.join('\n') : 'None.')
  add('STEPS', [...site.steps, `In the team portal: Listings, ${p.name}, ${site.name}, paste the link of the listing. The portal checks it.`].map((s, i) => `${i + 1}. ${s}`).join('\n'))
  add('SOURCES', `Text: ${sp.sources.name}; ${sp.sources.pitch}; ${sp.sources.description}.\nSite facts: read from ${site.sourceUrl} on ${site.readAt} (${site.verified}).\nBuilt ${TODAY} by team/scripts/build-listing-packs.mjs. Nothing in this file was typed by hand.`)
  return L.join('\n').replace(/\n/g, '\r\n')
}

async function main() {
  const OUT = arg('--out') ?? (() => { console.error('usage: --out <MARKETING folder>'); process.exit(2) })()
  const ONLY = arg('--product')
  const SHOTS = !process.argv.includes('--no-shots')
  const need = createRequire(path.join(arg('--modules') ?? path.join(here, '../../node_modules'), 'x.js'))
  const REG = JSON.parse(fs.readFileSync(path.join(here, '../../server/data/registry-products.json'), 'utf8'))
  const BOX = arg('--box-dir')
  if (process.argv.includes('--plan')) {
    const plan = PRODUCTS.filter((p) => !ONLY || ONLY.split(',').includes(p.id)).map((p) => {
      const r = REG.products.find((x) => x.id === p.registry || x.id === p.id) ?? {}
      const sizes = [...new Set(lst.CATALOG.sites.filter((s) => lst.fits(s, p)).flatMap((s) => shotSizes(s).map((x) => x.join('x'))))]
      return { id: p.id, pages: { home: p.url, app: r.links?.app ?? null, docs: r.docs ?? r.links?.developer ?? null }, sizes }
    })
    return console.log(JSON.stringify(plan))
  }
  const db = openDb()
  const now = Date.now()
  let browser = null
  const report = { built: {}, skipped: [], failed: [] }
  for (const p of PRODUCTS) {
    if (ONLY && !ONLY.split(',').includes(p.id)) continue
    const sites = lst.CATALOG.sites.filter((s) => lst.fits(s, p))
    if (!sites.length) continue
    const folder = FOLDER[p.id]
    if (!folder) { report.skipped.push(`${p.id}: no MARKETING folder name`); continue }
    const root = path.join(OUT, folder, 'listings')
    const assets = path.join(root, '_assets')
    fs.mkdirSync(assets, { recursive: true })
    const r = REG.products.find((x) => x.id === p.registry || x.id === p.id) ?? {}
    let copy = await lst.productCopy(db, now, p)
    const boxCopy = BOX && fs.existsSync(path.join(BOX, 'copy.json')) ? JSON.parse(fs.readFileSync(path.join(BOX, 'copy.json'), 'utf8'))[p.id] : null
    if (!copy.ok && boxCopy?.description) copy = { ok: 1, at: Date.parse(boxCopy.at), title: boxCopy.title, description: boxCopy.description.slice(0, 600), image: null }
    if (!copy.ok) report.failed.push(`${p.id}: home page not read (${copy.why}); descriptions use the product list line`)
    const sources = { product: p.id, built: TODAY, files: [] }
    const marks = [...new Set([p.mark.dark, p.mark.light])].map((m) => path.join(MARKS, m))
    const official = []
    for (const m of marks) {
      const name = `logo-official-${path.basename(m)}`
      fs.copyFileSync(m, path.join(assets, name))
      official.push(name)
      sources.files.push({ file: name, kind: 'official mark, byte-identical', source: `website public/corp/marks/${path.relative(MARKS, m).replace(/\\/g, '/')}`, sha256: sha(fs.readFileSync(m)) })
    }
    const src = marks[0]
    const srcBuf = fs.readFileSync(src)
    const maxPng = /\.png$/i.test(src) ? pngSize(srcBuf) : Infinity
    const logoFor = async (size) => {
      if (size > maxPng) return null // never enlarge a PNG
      const name = `logo-${size}x${size}.png`
      if (!sources.files.some((x) => x.file === name)) {
        browser ??= await need('playwright').chromium.launch()
        const png = await renderLogo(browser, src, size)
        fs.writeFileSync(path.join(assets, name), png)
        sources.files.push({ file: name, kind: `scaled from the official mark to ${size} px square, not altered`, source: `website public/corp/marks/${p.mark.dark}`, sourceSha256: sha(srcBuf), sha256: sha(png) })
      }
      return name
    }
    const tried = new Map()
    const boxed = new Set()
    // the home page at every size a site asks for; the app and the docs too (their own pages, same day)
    const pages = [['home', p.url], ['app', r.links?.app], ['docs', r.docs ?? r.links?.developer]].filter(([, u], i, a) => u && a.findIndex(([, v]) => v && new URL(v).href === new URL(u).href) === i)
    const shotFor = async (w, h, which = 'home') => {
      const url = pages.find(([k]) => k === which)[1]
      const name = `screenshot-${w}x${h}${which === 'home' ? '' : `-${which}`}.png`
      if (tried.has(name)) return tried.get(name)
      const f = path.join(assets, name)
      let got = null
      if (!SHOTS) {
        if (fs.existsSync(f)) got = name
      } else {
        try {
          browser ??= await need('playwright').chromium.launch()
          const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', deviceScaleFactor: 1 })
          const page = await ctx.newPage()
          const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => page.goto(url, { waitUntil: 'load', timeout: 30_000 }))
          if (!res || res.status() !== 200) throw new Error(`answered ${res?.status()}`)
          await page.waitForTimeout(1500)
          const png = await page.screenshot({ type: 'png' })
          await ctx.close()
          fs.writeFileSync(f, png)
          got = name
        } catch (e) {
          const fromBox = BOX ? path.join(BOX, `${p.id}__${name}`) : null
          if (fromBox && fs.existsSync(fromBox)) {
            fs.copyFileSync(fromBox, f)
            got = name
            boxed.add(name)
          } else report.failed.push(`${p.id}: screenshot ${w}x${h} of ${url} not taken (${String(e.message).split('\n')[0].slice(0, 100)})`)
        }
      }
      if (got) sources.files.push({ file: name, kind: `the live ${which} page at ${w} x ${h}, dark mode${boxed.has(name) ? ', taken on the gully box (this laptop cannot open the host)' : ''}`, source: url, takenAt: fs.statSync(f).mtime.toISOString(), sha256: sha(fs.readFileSync(f)) })
      tried.set(name, got)
      return got
    }
    const working = p.status === 'live' || lst.factsOf(p).testnet
    let n = 0
    for (const site of sites) {
      // The product's own name is not a claim (Morion Safe is a name): it is masked for the phrase check. A home-page
      // description the check refuses is not used: the pack falls back to the product-list line and says so.
      const hitsOf = (k) => [k.pitch, k.short, k.long].flatMap((t) => (t ? bannedHits(t.replaceAll(p.name, 'Product')) : []))
      let sp = lst.sitePack(p, r, copy, site)
      let hits = hitsOf(sp)
      if (hits.length && copy.ok) {
        if (!report.failed.some((x) => x.startsWith(`${p.id}: home-page description refused`))) report.failed.push(`${p.id}: home-page description refused by the banned-phrase check (${[...new Set(hits.map(String))].join('; ').slice(0, 120)}); packs use the product-list line`)
        sp = lst.sitePack(p, r, { ok: 0 }, site)
        hits = hitsOf(sp)
      }
      if (hits.length) { report.skipped.push(`${p.id} on ${site.id}: text refused by the banned-phrase check (${[...new Set(hits.map(String))].join('; ').slice(0, 160)})`); continue }
      const dir = path.join(root, site.id)
      fs.mkdirSync(dir, { recursive: true })
      const files = []
      for (const o of official) { link(path.join(assets, o), path.join(dir, o)); files.push(`${o}  (the official file as it is)`) }
      for (const size of logoSizes(site)) {
        const name = await logoFor(size)
        if (name) { link(path.join(assets, name), path.join(dir, name)); files.push(`${name}  (square logo)`) }
        else files.push(`(no ${size} px logo: the official PNG is ${maxPng} px and is never enlarged; take the larger official file from the portal's Brand page)`)
      }
      if (working) {
        for (const [w, h] of shotSizes(site)) {
          for (const [which] of pages) {
            const name = await shotFor(w, h, which)
            if (name) { link(path.join(assets, name), path.join(dir, name)); files.push(`${name}  (the live ${which} page)`) }
          }
        }
      }
      fs.writeFileSync(path.join(dir, 'pack.txt'), packText(p, site, sp, files))
      n++
    }
    fs.writeFileSync(path.join(assets, 'SOURCES.json'), JSON.stringify(sources, null, 1))
    fs.writeFileSync(path.join(root, 'README.txt'), [`${p.name}: listing packs`, '', `One folder per site (${n} sites). Open the folder, read pack.txt, submit by hand, then paste the listing link in the team portal (Listings).`, 'Files in _assets are the originals; SOURCES.json records where each came from and its sha256.', 'Paid sites: wait for the owner to approve the cost in the portal.', 'Animated banners and videos: the portal Brand page (approved files only).', `Built ${TODAY} from the Gully registry and ${new URL(p.url).host}.`].join('\r\n'))
    report.built[p.id] = n
    console.error(`${p.name}: ${n} packs`)
  }
  await browser?.close()
  console.log(JSON.stringify(report, null, 1))
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
