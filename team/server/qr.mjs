// QR codes for a member's own links, drawn on the server as SVG (vendor/qrcode.mjs: Kazuhiko Arase's QR Code
// Generator, MIT, npm qrcode-generator 2.0.4 dist/qrcode.mjs, sha256 ea91d7118a5395289170da848b7c6758b996163bfbccf312591ab65a4911b7c0).
import { qrcode } from './vendor/qrcode.mjs'

/** One SVG, black modules on white with the 4-module quiet zone scanners need (readable in both themes). */
export function qrSvg(text, { size = 192 } = {}) {
  const q = qrcode(0, 'M')
  q.addData(String(text).slice(0, 600), 'Byte')
  q.make()
  const n = q.getModuleCount()
  const quiet = 4
  const dim = n + quiet * 2
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
