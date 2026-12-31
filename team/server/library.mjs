// Brand library (owner 2026-12-21: "add all branding kit promo videos ad to be accessible for all projects").
// The files live on the box under /srv/gullylabs-team/library (mounted read-only at TEAM_LIBRARY_DIR), never in the
// image. manifest.json lists every file with its source path and sha256 (team/scripts/build-library.mjs writes it from
// the official kits and the MARKETING folder; files are byte-identical copies). Only a file the manifest lists is ever
// served, so nothing else in that folder (or anywhere) can be fetched through it. Signed-in team members only.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', zip: 'application/zip', css: 'text/css; charset=utf-8', txt: 'text/plain; charset=utf-8' }
export const KINDS = ['logo', 'kit', 'video', 'banner', 'social']

/** A draft says so in its own file name, in the zip and as a single download: the label on the page does not travel with the file. */
export const saveName = (i) => {
  const parts = i.file.split('/').slice(1)
  const last = parts.pop()
  return [...parts, i.status === 'draft' ? `DRAFT-${last}` : last].join('/')
}
const NOTE = { name: 'READ-ME-DRAFTS.txt', body: Buffer.from('Files that start with DRAFT- have no approval on record. Do not post them.\r\nAsk a lead when you want to use one.\r\n') }
/** Every file of a product's zip: [name, bytes, crc32, source path or the note itself]. */
const zipParts = (items) => [...(items.some((i) => i.status === 'draft') ? [{ name: NOTE.name, bytes: NOTE.body.length, crc: zlib.crc32(NOTE.body), body: NOTE.body }] : []), ...items.map((i) => ({ name: saveName(i), bytes: i.bytes, crc: i.crc32, file: i.file }))]
/** The streamed zip's exact length: 30 + 46 bytes and the name twice per file, and 22 bytes at the end. */
export const zipBytes = (items) => zipParts(items).reduce((a, e) => a + 76 + 2 * Buffer.byteLength(e.name) + e.bytes, 22)

const DRAFT = 'No approval is on record. Do not post it.'
/** One file as a member sees it: only these fields leave the server. Sources and our own notes stay in the manifest. */
const itemView = (i) => ({ file: i.file, kind: i.kind, title: i.title, ext: i.ext, bytes: i.bytes, bg: i.bg ?? null, w: i.w ?? null, h: i.h ?? null, status: i.status, animated: i.animated, link: i.link, note: i.status === 'draft' ? DRAFT : i.comingSoon ? 'Coming soon: do not say it is open' : null })

export function createLibrary(dir) {
  let cache = null
  const file = dir ? path.join(dir, 'manifest.json') : null
  function load() {
    if (!file || !fs.existsSync(file)) return null
    const st = fs.statSync(file)
    if (cache && cache.mtime === st.mtimeMs) return cache.lib
    let lib
    try {
      lib = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return cache?.lib ?? null
    }
    const allowed = new Map()
    for (const p of lib.products ?? []) for (const it of p.items ?? []) allowed.set(it.file, it)
    // the banners of articles (articlepack.mjs): served like any library file, listed on the Articles page only
    for (const a of lib.articles ?? []) for (const f of Object.values(a.files ?? {})) allowed.set(f.file, { ...f, status: 'approved' })
    cache = { mtime: st.mtimeMs, lib, allowed }
    return lib
  }
  /** When the library last changed and when its words were last held against today's facts; null = never recorded. */
  const dates = (lib) => ({ builtAt: [lib.builtAt, lib.bannersAt].filter(Boolean).sort().at(-1) ?? null, checkedAt: lib.checkedAt ?? null })
  const summary = () => {
    const lib = load()
    if (!lib) return { ready: false, products: [] }
    return {
      ready: true,
      ...dates(lib),
      products: lib.products.map((p) => ({ id: p.id, name: p.name, counts: Object.fromEntries(KINDS.map((k) => [k, p.items.filter((i) => i.kind === k).length])), bytes: p.items.reduce((a, i) => a + (i.bytes || 0), 0), zip: p.zip ? { ...p.zip, bytes: zipBytes(p.items) } : null, cover: p.items.find((i) => i.kind === 'logo' && i.bg !== 'light')?.file ?? null, coverLight: p.items.find((i) => i.kind === 'logo' && i.bg === 'light')?.file ?? null })),
    }
  }
  /** The texts and banners of one article: { product, slug, pack, files }, or null. */
  const article = (id, slug) => (load()?.articles ?? []).find((a) => a.product === id && a.slug === slug) ?? null
  const product = (id) => load()?.products.find((p) => p.id === id) ?? null
  /** The product as members see it: the kit's rules added; no paths of our machines and no notes of ours. */
  const view = (id) => {
    const p = product(id)
    const rules = load()?.rules
    return p && { id: p.id, name: p.name, colours: p.colours ?? [], fonts: p.fonts ?? [], usage: p.usage ?? [], zip: p.zip ? { ...p.zip, bytes: zipBytes(p.items) } : null, rules: rules ? { do: rules.do ?? [], dont: rules.dont ?? [] } : null, ...dates(load()), items: p.items.map(itemView) }
  }
  /**
   * Banners, videos and social images for the Share kit, dealt out one product at a time so the first cards show a mix
   * of products (owner 2026-12-26). In each round the products with an approved file come first; drafts are labelled.
   */
  const shareItems = (limit = 4) => {
    const lib = load()
    if (!lib) return []
    const rank = (i) => (i.status === 'approved' ? 0 : 1)
    const hands = lib.products.map((p) => ['banner', 'video', 'social'].flatMap((k) => p.items.filter((i) => i.kind === k).sort((a, b) => rank(a) - rank(b)).slice(0, limit).map((i) => ({ ...itemView(i), product: p.id })))).filter((h) => h.length)
    const out = []
    for (let n = 0; hands.some((h) => h[n]); n++) out.push(...hands.map((h) => h[n]).filter(Boolean).sort((a, b) => rank(a) - rank(b)))
    return out
  }
  /** Streams one listed file; video and big files answer HTTP range requests (206). */
  function serve(req, res, rel, { download = false } = {}) {
    load()
    const it = cache?.allowed.get(rel)
    const full = it && path.normalize(path.join(dir, rel))
    if (!it || !full.startsWith(path.normalize(dir) + path.sep) || !fs.existsSync(full)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return res.end('Not found')
    }
    const size = fs.statSync(full).size
    const type = TYPES[path.extname(full).slice(1).toLowerCase()] ?? 'application/octet-stream'
    const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
    if (download) head['Content-Disposition'] = `attachment; filename="${path.basename(saveName(it)).replace(/[^\w.-]/g, '_')}"`
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''))
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
      let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      if (start >= size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` })
        return res.end()
      }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
      if (req.method === 'HEAD') return res.end()
      return fs.createReadStream(full, { start, end }).pipe(res)
    }
    res.writeHead(200, { ...head, 'Content-Length': size })
    if (req.method === 'HEAD') return res.end()
    fs.createReadStream(full).pipe(res)
  }
  /**
   * One product's whole library as a zip, streamed (store mode, no copy on disk). The CRC-32 and sizes come from the
   * manifest, so the length is known up front and the browser shows a real progress bar.
   */
  function zip(req, res, id) {
    const p = product(id)
    const items = (p?.items ?? []).filter((i) => i.crc32 != null && fs.existsSync(path.join(dir, i.file)))
    if (!p || !items.length) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Not found')
    }
    const parts = zipParts(items)
    const total = zipBytes(items)
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': total, 'Content-Disposition': `attachment; filename="${id}-brand-library.zip"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    if (req.method === 'HEAD') return res.end()
    const DOS = [0x21, 0x5a] // 2025-01-01 00:00 (fixed, so the same files always give the same zip)
    const central = []
    let off = 0
    const run = async () => {
      for (const i of parts) {
        const n = Buffer.from(i.name)
        const h = Buffer.alloc(30)
        h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(DOS[1] << 8 | DOS[0], 12)
        h.writeUInt32LE(i.crc >>> 0, 14); h.writeUInt32LE(i.bytes, 18); h.writeUInt32LE(i.bytes, 22); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28)
        if (!res.write(Buffer.concat([h, n]))) await new Promise((r) => res.once('drain', r))
        for await (const chunk of i.body ? [i.body] : fs.createReadStream(path.join(dir, i.file))) if (!res.write(chunk)) await new Promise((r) => res.once('drain', r))
        const c = Buffer.alloc(46)
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(DOS[1] << 8 | DOS[0], 14)
        c.writeUInt32LE(i.crc >>> 0, 16); c.writeUInt32LE(i.bytes, 20); c.writeUInt32LE(i.bytes, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42)
        central.push(Buffer.concat([c, n]))
        off += 30 + n.length + i.bytes
      }
      const cd = Buffer.concat(central)
      const e = Buffer.alloc(22)
      e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(parts.length, 8); e.writeUInt16LE(parts.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16)
      res.end(Buffer.concat([cd, e]))
    }
    run().catch(() => res.destroy())
  }
  return { article, summary, product, view, shareItems, dates: () => (load() ? dates(load()) : null), serve, zip, ready: () => !!load() }
}
