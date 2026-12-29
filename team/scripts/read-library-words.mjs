// Reads the words on banners, clips and social pictures, so the library build can hold them against today's facts.
//   node team/scripts/read-library-words.mjs --out <words.json> --tmp <empty folder> <file or folder> [...]
// Windows only (its own text reader, read-words.ps1); ffmpeg and ffprobe for clips: up to 14 pictures over the length of a
// clip, up to 4 of a GIF. Adds to words.json by sha256 and skips what is already there, one process at a time.
// A reader misses words: look at the pictures too before a file is called true.
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const take = (k) => { const i = args.indexOf(k); if (i < 0) throw new Error(`${k} is needed`); return args.splice(i, 2)[1] }
const out = path.resolve(take('--out'))
const tmp = path.resolve(take('--tmp'))
const words = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {}
const files = args.flatMap((p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)) : [path.resolve(p)]))
fs.mkdirSync(tmp, { recursive: true })
const shots = new Map()
for (const f of files) {
  const ext = path.extname(f).toLowerCase()
  const sha = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
  if (sha in words || shots.has(sha)) continue
  if (ext === '.svg') words[sha] = [...fs.readFileSync(f, 'utf8').matchAll(/<(text|title|desc)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2].replace(/<[^>]+>/g, ' ').trim()).join(' ')
  else if (['.png', '.jpg', '.jpeg'].includes(ext)) shots.set(sha, [path.resolve(f)])
  else if (['.mp4', '.gif', '.webp'].includes(ext)) {
    const long = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' })) || 0
    const n = !long ? 1 : ext === '.mp4' ? Math.min(14, Math.max(3, Math.floor(long / 2))) : 4
    const pics = []
    for (let i = 0; i < n; i++) {
      const png = path.join(tmp, `${sha.slice(0, 16)}-${i}.png`)
      execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', '-ss', (((i + 0.6) * long) / n).toFixed(2), '-i', f, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-y', png])
      if (fs.existsSync(png)) pics.push(png)
    }
    if (!pics.length) throw new Error(`${f}: no picture came out of it`)
    shots.set(sha, pics)
  }
}
if (shots.size) {
  const list = path.join(tmp, 'list.txt')
  const read = path.join(tmp, 'read.tsv')
  fs.writeFileSync(list, [...shots.values()].flat().join('\n'))
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'read-words.ps1'), '-List', list, '-Out', read], { stdio: 'inherit' })
  const got = new Map(fs.readFileSync(read, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/\r$/, '').split('\t')))
  for (const [sha, pics] of shots) words[sha] = [...new Set(pics.map((p) => got.get(p) ?? ''))].join(' | ')
}
fs.writeFileSync(out, JSON.stringify(words, null, 1) + '\n')
console.log(`${Object.keys(words).length} files with words, ${shots.size} read now`)
