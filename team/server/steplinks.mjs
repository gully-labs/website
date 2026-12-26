// The button beside a step of a routine task: it opens the page the step talks about. The routine says WHICH place per
// step (starter.mjs `links`, one entry per line of its steps); the address itself is always read here from the registry
// or the hub's product list, never typed. A place the registry does not carry gives no button, and a portal page the
// person's role does not open gives none either. A web address written in the step itself gets a button as well.
import { regOf } from './listings.mjs'
import { productById, PRODUCTS } from './products.mjs'

const PAGES = { listings: ['Listings', 'globe'], week: ['Weekly', 'chart-bar'], share: ['Share kit', 'share-2'], brand: ['Brand library', 'package'], seo: ['SEO', 'search'], routines: ['Routines', 'calendar'], posts: ['Forum posts', 'message-circle'] }
const SOCIAL = { x: 'X', telegram: 'Telegram', telegramGroup: 'Telegram group', discord: 'Discord', youtube: 'YouTube', github: 'GitHub' }
const web = (u) => {
  try {
    const x = new URL(String(u))
    return x.protocol === 'https:' ? x.href : null
  } catch {
    return null
  }
}
const out = (url, product, more = {}) => {
  const href = web(url)
  return href ? [{ href, label: new URL(href).hostname.replace(/^www\./, ''), product, ...more }] : []
}
const linksOf = (p) => regOf(p)?.links ?? {}
// what people wrote to the account, newest first
const mentionsOf = (x) => {
  const handle = web(x) && new URL(x).pathname.split('/')[1]
  return handle ? `https://x.com/search?q=${encodeURIComponent(`@${handle}`)}&f=live` : null
}
const socials = (keys) => PRODUCTS.flatMap((p) => keys.filter((k) => linksOf(p)[k]).flatMap((k) => out(linksOf(p)[k], p.id, { label: `${p.name} ${SOCIAL[k]}`, brand: k === 'telegramGroup' ? 'telegram' : k })))
const KINDS = {
  site: (p) => out(p.url, p.id),
  app: (p) => out(linksOf(p).app ?? p.url, p.id),
  docs: (p) => out(regOf(p)?.docs ?? p.url, p.id),
  groups: () => socials(['telegram', 'telegramGroup', 'discord']),
  mentions: () => PRODUCTS.flatMap((p) => out(mentionsOf(linksOf(p).x), p.id, { label: `${p.name} mentions`, brand: 'x' })),
  socials: () => socials(['x', 'telegram', 'discord', 'youtube', 'github']),
}
/** True for a place a routine may name for one of its steps. */
export const isPlace = (k) => Object.hasOwn(KINDS, k) || k === 'kit' || (k.startsWith('page:') && Object.hasOwn(PAGES, k.slice(5)))
export const stepLines = (s) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean)

/** The steps of a task with the buttons each one gets for this person. `opens(area)`: whether their role opens a page. */
export function stepsOf(t, opens) {
  let keys = []
  try {
    keys = JSON.parse(t.step_links ?? '[]')
  } catch {
    /* a broken value means no buttons, never a broken task */
  }
  const p = productById(t.product)
  return stepLines(t.details).map((text, i) => {
    const named = [keys[i] ?? []].flat().flatMap((k) => {
      if (k === 'kit') return t.listing_id && opens('listings') ? [{ kit: true, label: 'Listing kit', icon: 'globe' }] : []
      if (k.startsWith('page:')) {
        const page = k.slice(5)
        return PAGES[page] && opens(page) ? [{ href: `/${page}`, label: PAGES[page][0], icon: PAGES[page][1] }] : []
      }
      return p && KINDS[k] ? KINDS[k](p) : []
    })
    const written = [...text.matchAll(/https:\/\/[^\s<>"']+/g)].flatMap(([u]) => out(u.replace(/[.,;:)]+$/, ''), null))
    return { text, links: [...named, ...written] }
  })
}
