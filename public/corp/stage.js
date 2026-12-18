// gullylabs.xyz home: one fixed 16:9 stage (owner 2026-12-18: "the page the exact same size on all browsers").
// The page is laid out once at 1536 x 864 design units (= 1920 x 1080 on the owner's 125 % display) and scaled as a
// whole to fit the window: s = min(width / 1536, height / 864), centred, the rest of the window is page ground. Every
// browser therefore shows the same layout at the same proportions. Phones, portrait screens and windows too small for
// readable text (s < 0.6, e.g. 200 % browser zoom on a laptop) get the native stacked layout instead (html.flow), which
// scrolls and reflows like any page. Runs in <head> before the first paint (no inline script: the CSP allows none).
;(() => {
  const W = 1536, H = 864, MIN = 0.6
  const root = document.documentElement
  try { const t = localStorage.getItem('gl-theme'); if (t === 'dark' || t === 'light' || t === 'system') root.dataset.theme = t } catch {}
  function fit() {
    const vw = root.clientWidth || innerWidth, vh = innerHeight
    const s = Math.min(vw / W, vh / H)
    const flow = vw < 768 || vh > vw || s < MIN
    root.classList.toggle('flow', flow)
    root.classList.toggle('fit', !flow)
    root.style.setProperty('--s', flow ? '1' : String(s))
    root.style.setProperty('--ox', flow ? '0px' : `${Math.round((vw - W * s) / 2)}px`)
    root.style.setProperty('--oy', flow ? '0px' : `${Math.round((vh - H * s) / 2)}px`)
    window.GL_STAGE = { s: flow ? 1 : s, flow }
    dispatchEvent(new CustomEvent('gl-stage'))
  }
  fit()
  addEventListener('resize', fit)
  addEventListener('DOMContentLoaded', fit)
})()
