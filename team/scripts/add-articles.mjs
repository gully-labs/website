// Puts the texts and banners of articles into the brand library. Run by team/ops/add-banners.sh <checkout> --articles <packs>.
//   node team/scripts/add-articles.mjs --library <copy of library/current> --banners <packs dir>
// <packs dir>/<product>/<slug>/pack.json + still.png [+ still-1600x840.png, still-1000x420.png, banner.gif, banner.mp4]
// A pack the portal would not use (server/articlepack.mjs) does not go in, and says why. Everything else stays as it is.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { packProblems, PICTURES, sha256 } from '../server/articlepack.mjs'
import { SITES } from '../server/articles.mjs'
import { productById } from '../server/products.mjs'

/** Width and height as the file itself says them: PNG and GIF. */
export const sizeOf = (name, b) => (name.endsWith('.png') && b.toString('latin1', 1, 4) === 'PNG' ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : name.endsWith('.gif') && b.toString('latin1', 0, 3) === 'GIF' ? { w: b.readUInt16LE(6), h: b.readUInt16LE(8) } : {})
export function readPack(dir, product, slug) {
  const pack = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'))
  const files = {}
  for (const name of Object.values(PICTURES)) {
    const from = path.join(dir, name)
    if (!fs.existsSync(from)) continue
    const b = fs.readFileSync(from)
    files[name] = { file: `${product}/article/${slug}/${name}`, ext: path.extname(name).slice(1), bytes: b.length, sha256: sha256(b), ...sizeOf(name, b) }
  }
  const p = productById(product)
  const own = p && productById(pack.product)?.id === p.id && p.id === product && new URL(pack.url).pathname.split('/').filter(Boolean).at(-1) === slug
  return { product, slug, files, pack, problems: [...(own ? [] : ['the folder is not the product and the address of the article']), ...packProblems(pack, { sites: SITES, files })] }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => process.argv[process.argv.indexOf(k) + 1]
  const lib = arg('--library')
  const src = arg('--banners')
  // the library copy is made of hard links: a file is written next to its place and renamed, never written through a link
  const put = (dst, body) => (fs.mkdirSync(path.dirname(dst), { recursive: true }), fs.writeFileSync(`${dst}.new`, body), fs.renameSync(`${dst}.new`, dst))
  const manifest = JSON.parse(fs.readFileSync(path.join(lib, 'manifest.json'), 'utf8'))
  const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  let refused = 0
  for (const product of dirs(src)) for (const slug of dirs(path.join(src, product))) {
    const { problems, ...a } = readPack(path.join(src, product, slug), product, slug)
    if (problems.length) {
      refused++
      console.log(`refused ${product}/${slug}: ${problems.join('; ')}`)
      continue
    }
    for (const [name, f] of Object.entries(a.files)) put(path.join(lib, f.file), fs.readFileSync(path.join(src, product, slug, name)))
    manifest.articles = [...(manifest.articles ?? []).filter((x) => !(x.product === product && x.slug === slug)), a]
    console.log(`in      ${product}/${slug}`)
  }
  put(path.join(lib, 'manifest.json'), JSON.stringify(manifest, null, 1))
  if (refused) process.exitCode = 1
}
