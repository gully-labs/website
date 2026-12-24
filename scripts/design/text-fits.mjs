// The text-fit check, run inside a page (page.evaluate(textFits)). It returns one line per fault:
//   the page scrolls sideways · a control's text is wider than the control · text is cut by its box (dots included)
// Text in a scrolling row, a ticker, a screen-reader-only label or an aria-hidden drawing is not a fault.
export const WIDTHS = [[360, 780], [390, 844], [768, 1024], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1536, 730], [1920, 1080]]
export function textFits() {
  const out = new Set(), root = document.documentElement
  if (root.scrollWidth > root.clientWidth + 1) out.add(`the page is ${root.scrollWidth - root.clientWidth} px wider than the window`)
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement
    if (!n.data.trim() || !e || e.closest('svg,script,style,noscript,template,[aria-hidden="true"]') || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const range = document.createRange(); range.selectNodeContents(n)
    const t = range.getBoundingClientRect(), say = n.data.trim().slice(0, 50)
    if (!t.width) continue
    for (let p = e, wide = true; p && p !== document.body && wide; p = p.parentElement) {
      const s = getComputedStyle(p), r = p.getBoundingClientRect()
      if (s.clip !== 'auto' || s.clipPath !== 'none' || (s.position === 'absolute' && r.width <= 2)) break // screen-reader-only
      const over = t.right > r.right + 1.5 || t.left < r.left - 1.5
      if (over && s.display !== 'inline' && p.matches('button,a,summary,[role="button"],[role="tab"]')) { out.add(`"${say}" is wider than its button (${Math.round(t.width)} in ${Math.round(r.width)})`); break }
      if (/auto|scroll/.test(s.overflowX) || /ticker|marquee|tape|tp-/.test(String(p.className))) wide = false
      else if (over && /hidden|clip/.test(s.overflowX)) { out.add(`"${say}" is cut (${Math.round(t.width)} in ${Math.round(r.width)})`); break }
    }
  }
  return [...out]
}
