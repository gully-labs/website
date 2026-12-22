// /downloads: the manifest the page draws, built from the registry copy (server/data/registry-products.json, vendored by
// scripts/sync-registry-products.mjs). No list of products or packages lives here (scripts/test-downloads.mjs fails on one):
//   packages  the registry's npm list per product: a published version = an "Available" card with that version and the
//             npm link; no published version = "Coming soon" with no link
//   files     plugin and template zips with their sha256 (server/data/download-files.json, keyed by registry product id)
//   apps      the registry's surfaces that wait on a store or an installer = "Coming soon". No app of ours is in a store,
//             so no card links to one and no store badge is drawn (owner 2026-12-21).
//   extras    the agent skill pack (install line only when the registry says live), the MCP server, Telegram bots and the
//             web app, each as one line under the product
// A retired product is left out. Items have the shape of the shared downloads kit (server/vendor/gully-downloads).
import fs from 'node:fs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8'))
const REG = read('registry-products.json')
const FILES = read('download-files.json').files

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const host = (u) => { try { return new URL(u).host } catch { return '' } }

/** How a package is used: a starter is created, a command line or MCP server is run, the rest are installed. */
export function installLine(name) {
  const base = name.split('/').pop()
  if (/^create-/.test(base)) return `npm create ${name.replace(/create-/, '')}`
  if (/^(cli|mcp)$/.test(base)) return `npx ${name}`
  return `npm i ${name}`
}

// a store or installer named by a registry surface -> the kit's platform key (stores, not products)
const STORE = [[/chrome web store/i, 'chrome'], [/edge add-ons/i, 'edge'], [/firefox add-ons/i, 'firefox'], [/app store/i, 'ios'], [/google play/i, 'android'], [/windows/i, 'windows'], [/\bmac\b|macos/i, 'macos'], [/linux/i, 'linux'], [/vs code/i, 'vscode']]
const PLATFORM_NAME = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', ios: 'iPhone and iPad', android: 'Android', windows: 'Windows', macos: 'Mac', linux: 'Linux', vscode: 'VS Code' }

function group(p) {
  const docs = p.links?.developer ?? p.docs ?? p.site
  const first = (p.packages ?? []).find((k) => k.version)
  const items = []
  for (const k of p.packages ?? []) {
    items.push(k.version
      ? { id: slug(k.name), platform: 'npm', state: 'live', name: k.name, url: `https://www.npmjs.com/package/${k.name}`, version: k.version, install: installLine(k.name), ...(docs ? { docs } : {}) }
      : { id: slug(k.name), platform: 'npm', state: 'soon', name: k.name, willDo: `The ${k.name} package for ${p.name}, installed from npm.`, today: first ? `Not on npm yet. ${first.name} is.` : `Not on npm yet. ${p.name} works in the browser.`, ...(docs ? { docs } : {}) })
  }
  for (const f of FILES[p.id] ?? []) items.push({ ...f, state: 'live', file: true })
  const web = (p.surfaces ?? []).find((s) => s.id === 'web' && s.status === 'live')
  for (const s of (p.surfaces ?? []).filter((x) => x.status === 'stores')) {
    for (const where of s.where.split(/,\s*/)) {
      const platform = STORE.find(([re]) => re.test(where))?.[1]
      if (!platform) continue
      items.push({ id: `${p.id}-${s.id}-${platform}`, platform, state: 'soon', name: `${p.name} for ${PLATFORM_NAME[platform]}`, willDo: `${p.name} on ${PLATFORM_NAME[platform]}, from ${where}.`, today: web ? `Use ${p.name} in the browser at ${web.where.split(',')[0]}.` : `Use ${p.name} in the browser.`, ...(docs ? { docs } : {}) })
    }
  }
  const extras = []
  if (p.skill?.status === 'live') extras.push({ kind: 'skill', label: 'Agent skill pack', code: p.skill.install, href: p.skill.page, state: 'live' })
  else if (p.skill) extras.push({ kind: 'skill', label: 'Agent skill pack', state: 'soon' })
  if (p.mcp) extras.push({ kind: 'mcp', label: 'MCP server', text: host(p.mcp), href: docs, state: 'live' })
  for (const b of p.bots ?? []) extras.push({ kind: 'bot', label: 'Telegram bot', text: `@${b.username}`, href: `https://t.me/${b.username}`, state: 'live' })
  if (p.links?.app && (items.length || extras.length)) extras.push({ kind: 'app', label: 'Web app', text: host(p.links.app), href: p.links.app, state: 'live' })
  return { id: p.id, title: p.name, items, extras }
}

/** The whole page's manifest: one group per product of the registry that is not retired and has something to list. */
export function downloadsManifest(reg = REG) {
  const groups = reg.products.filter((p) => p.status !== 'retired').map(group).filter((g) => g.items.length || g.extras.some((e) => e.kind !== 'app'))
  return { product: 'gully', title: 'Gully Labs', source: reg.source, sha256: reg.sha256, groups }
}
