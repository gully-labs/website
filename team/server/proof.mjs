// Proof screenshots: size-limited and scanned before anything is stored.
//   - PNG, JPEG or WebP only, told by the file's own bytes (never by its name or the browser's type);
//   - 2 MB at most, 8000 px a side at most;
//   - the file must END where the image ends (bytes after the image are how a second file is hidden in a picture);
//   - no markup or script markers anywhere in the bytes (an "image" that is also HTML, SVG, PHP or a PDF is refused).
// A stored file gets a random name and is only ever served back as an image, with nosniff and a sandbox policy, to the
// task's own member and to leads/the owner (app.mjs).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const MAX_PROOF_BYTES = 2 * 1024 * 1024
const MAX_SIDE = 8000
const MARKERS = ['<script', '<svg', '<html', '<!doctype', '<?php', '<?xml', '<iframe', 'javascript:', '%pdf-']

const bad = (why) => ({ ok: false, why })

function png(b) {
  if (b.length < 45) return bad('The picture is cut off.')
  let o = 8
  let w = 0
  let h = 0
  let end = -1
  while (o + 12 <= b.length) {
    const len = b.readUInt32BE(o)
    const type = b.toString('latin1', o + 4, o + 8)
    if (o === 8) {
      if (type !== 'IHDR' || len !== 13) return bad('This is not a real PNG.')
      w = b.readUInt32BE(o + 8)
      h = b.readUInt32BE(o + 12)
    }
    o += 12 + len
    if (type === 'IEND') {
      end = o
      break
    }
  }
  if (end < 0) return bad('The picture is cut off.')
  if (end !== b.length) return bad('The file has extra data after the picture.')
  return { ok: true, type: 'image/png', ext: 'png', w, h }
}

function jpeg(b) {
  let o = 2
  let w = 0
  let h = 0
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return bad('This is not a real JPEG.')
    const m = b[o + 1]
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      o += 2
      continue
    }
    const len = b.readUInt16BE(o + 2)
    if (len < 2) return bad('This is not a real JPEG.')
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      h = b.readUInt16BE(o + 5)
      w = b.readUInt16BE(o + 7)
    }
    if (m === 0xda) break // image data follows; the end marker is checked below
    o += 2 + len
  }
  if (!w || !h) return bad('This is not a real JPEG.')
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return bad('The file has extra data after the picture.')
  return { ok: true, type: 'image/jpeg', ext: 'jpg', w, h }
}

function webp(b) {
  if (b.length < 30) return bad('The picture is cut off.')
  const size = b.readUInt32LE(4) + 8
  if (size !== b.length && size + 1 !== b.length) return bad('The file has extra data after the picture.')
  const kind = b.toString('latin1', 12, 16)
  let w = 0
  let h = 0
  if (kind === 'VP8X') {
    w = 1 + b.readUIntLE(24, 3)
    h = 1 + b.readUIntLE(27, 3)
  } else if (kind === 'VP8 ') {
    w = b.readUInt16LE(26) & 0x3fff
    h = b.readUInt16LE(28) & 0x3fff
  } else if (kind === 'VP8L') {
    const v = b.readUInt32LE(21)
    w = 1 + (v & 0x3fff)
    h = 1 + ((v >> 14) & 0x3fff)
  } else return bad('This is not a real WebP.')
  return { ok: true, type: 'image/webp', ext: 'webp', w, h }
}

/** Checks one uploaded file. -> { ok: true, type, ext, w, h } | { ok: false, why } */
export function scanProof(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return bad('No file came through.')
  if (buf.length > MAX_PROOF_BYTES) return bad('The screenshot is over 2 MB. Crop it or save it smaller.')
  let r
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) r = png(buf)
  else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) r = jpeg(buf)
  else if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') r = webp(buf)
  else return bad('Only PNG, JPEG or WebP screenshots are taken.')
  if (!r.ok) return r
  if (!(r.w > 0 && r.h > 0) || r.w > MAX_SIDE || r.h > MAX_SIDE) return bad(`The picture must be at most ${MAX_SIDE} px a side.`)
  const text = buf.toString('latin1').toLowerCase()
  if (MARKERS.some((m) => text.includes(m))) return bad('The file carries code or markup, so it was refused.')
  return r
}

export function storeProof(dir, buf, scan) {
  fs.mkdirSync(dir, { recursive: true })
  const name = `${crypto.randomBytes(16).toString('hex')}.${scan.ext}`
  fs.writeFileSync(path.join(dir, name), buf, { mode: 0o600 })
  return name
}
export const PROOF_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }
export function proofPath(dir, name) {
  return /^[0-9a-f]{32}\.(png|jpg|webp)$/.test(String(name)) ? path.join(dir, name) : null
}
