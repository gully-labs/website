// One ad slot on the gullylabs.xyz home and on All projects (owner approval 2026-12-29, gully-protocol
// design/labs-ad-slot-2026-12-29/BUILD.md). OFF unless GULLY_AD_SLOT=on: the pages are then byte for byte what they are
// without it. The slot keeps its height in plain CSS (public/corp/ad-slot.css); public/corp/ad-slot.js asks Swoop.
const PLACES = { 'home-a': '<section class="sec" id="products">', 'projects-a': '<section class="s" id="build">' }
export const adSlotOn = (env = process.env) => env.GULLY_AD_SLOT === 'on'

/** The page with its one slot, or the page as it is: switched off, no such place, or a slot already there. */
export function withAdSlot(html, place, env = process.env) {
  const mark = PLACES[place]
  if (!adSlotOn(env) || !mark || html.includes('data-gl-ad')) return html
  const at = html.indexOf(mark)
  if (at < 0) return html
  return `${html.slice(0, at)}<aside class="gl-ad" data-gl-ad data-place="${place}" aria-label="Ad"></aside>\n${html.slice(at)}`
    .replace('</head>', () => '<link rel="stylesheet" href="/corp/ad-slot.css"></head>')
    .replace(/<\/body>(?![\s\S]*<\/body>)/, () => '<script src="/corp/ad-slot.js" defer></script></body>')
}
