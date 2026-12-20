// The gullylabs.xyz home Company menu (owner 2026-12-20, "nothing buried"): server/data/home-menu.json resolved against
// its sources. A registry host marked planned (team.gullylabs.xyz, verify.gullylabs.xyz until their DNS and sites are
// up) becomes a "Soon" row with no link; once the registry drops `planned` it is a plain link. Footer rows take their
// label and href from server/data/footer.json; bot rows from the registry's Gully Labs bots. A row whose source is
// missing throws: the page never draws a guessed link (scripts/test-reach.mjs pins every case).
import fs from 'node:fs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8'))
export const MAIL = 'team@gullylabs.xyz'

/** Pure: the resolved menu from the three files (injectable for tests). */
export function resolveMenu(menu = read('home-menu.json'), registry = read('registry-products.json'), footer = read('footer.json')) {
  const hosts = registry.labs?.hosts ?? []
  const bots = registry.labs?.bots ?? []
  const row = (r) => {
    const base = { id: r.id, label: r.label, line: r.line, icon: r.icon, status: r.chip === 'soon' ? 'soon' : 'live' }
    if (r.host) {
      const h = hosts.find((x) => x.url === r.host)
      if (!h) throw new Error(`home-menu ${r.id}: ${r.host} is not a Gully Labs host in the registry`)
      return h.planned ? { ...base, href: null, status: 'soon', host: r.host } : { ...base, href: r.host, ext: true }
    }
    if (r.footer) {
      const [col, label] = r.footer.split('/')
      const f = footer.columns.find((c) => c.id === col)?.links.find((l) => l.label === label)
      if (!f) throw new Error(`home-menu ${r.id}: footer ${r.footer} not found`)
      return { ...base, label: r.label ?? f.label, href: f.href, ext: /^https?:/.test(f.href) }
    }
    if (r.bot) {
      const b = bots.find((x) => x.username === r.bot)
      if (!b) throw new Error(`home-menu ${r.id}: bot @${r.bot} is not a Gully Labs bot in the registry`)
      return { ...base, href: `https://t.me/${b.username}`, ext: true }
    }
    if (r.mail !== undefined) return { ...base, href: `mailto:${MAIL}${r.mail ? `?subject=${encodeURIComponent(r.mail)}` : ''}` }
    if (r.page) return { ...base, href: r.page }
    throw new Error(`home-menu ${r.id}: no source`)
  }
  return menu.groups.map((g) => ({ id: g.id, title: g.title, icon: g.icon, rows: g.rows.map(row) }))
}

export const HOME_MENU = resolveMenu()
