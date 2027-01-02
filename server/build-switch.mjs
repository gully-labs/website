// "Build with us" (page, brief form, booking, requests board): ONE switch for all of it, BUILD_WITH_US in the box's .env, read by
// this server at the time of the request. Off is the default: no page, no menu row, no API, no admin section, nothing stored.
export const BUILD_PATH = '/build-with-us'
export const buildOn = (env = process.env) => /^(on|1|true|yes)$/i.test(String(env.BUILD_WITH_US ?? '').trim())

/** Pure: the site menu with the switch on. Two rows change and none goes: Build names the new page, Help keeps the way to /services. */
export function menuWithBuild(menu) {
  const swap = {
    services: { id: 'build-with-us', page: BUILD_PATH, label: 'Build with us', line: 'Hire us, send a brief', icon: 'hammer' },
    'contact-form': { id: 'services', footer: 'company/Services', line: 'What we build, typical timelines', icon: 'briefcase' },
  }
  return { ...menu, groups: menu.groups.map((g) => ({ ...g, rows: g.rows.map((r) => swap[r.id] ?? r) })) }
}
/** Pure: the footer catalog with the switch on. */
export const footerWithBuild = (foot) => ({ ...foot, columns: foot.columns.map((c) => (c.id === 'company' ? { ...c, links: [{ label: 'Build with us', href: BUILD_PATH, icon: 'rocket' }, ...c.links.filter((l) => l.label !== 'Contact')] } : c)) })
