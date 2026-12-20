// One JSON file on disk that holds money records (billing.json: payments, quotes, invoices, links).
//
// Read: only "no file and no previous copy" is a first start. A read error, a cut-off or empty file, JSON that is not
// an object, or a file that vanished while its .bak is still there throws, so the server refuses to start instead of
// running on an empty ledger and saving it over the real one (backend audit 2026-12-20).
// Write: temp file in the same folder + fsync + atomic rename; the previous copy is kept as <file>.bak.

import fs from 'node:fs'
import path from 'node:path'

/** The parsed object, or null on a true first start. Throws on anything else. */
export function readJsonFile(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (e?.code !== 'ENOENT') throw new Error(`${file} cannot be read (${e?.code || e?.message}); refusing to start on an empty ledger`, { cause: e })
    if (fs.existsSync(`${file}.bak`)) throw new Error(`${file} is missing but ${file}.bak exists; restore it (or remove it for a true fresh start), refusing to start on an empty ledger`)
    return null
  }
  let j
  try {
    j = JSON.parse(text)
  } catch (e) {
    throw new Error(`${file} is not valid JSON (${text.length} bytes); the previous copy is ${file}.bak, refusing to start on an empty ledger`, { cause: e })
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error(`${file} does not hold an object; the previous copy is ${file}.bak, refusing to start on an empty ledger`)
  return j
}

/** A crash at any point leaves either the old file or the new one, whole. */
export function writeJsonFile(file, data) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const text = JSON.stringify(data)
  const tmp = `${file}.tmp`
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeFileSync(fd, text)
    fs.fsyncSync(fd)
  } catch (e) {
    fs.closeSync(fd)
    fs.rmSync(tmp, { force: true })
    throw e
  }
  fs.closeSync(fd)
  if (fs.existsSync(file)) {
    const bakTmp = `${file}.bak.tmp`
    fs.rmSync(bakTmp, { force: true })
    try {
      fs.linkSync(file, bakTmp)
    } catch {
      fs.copyFileSync(file, bakTmp)
    }
    fs.renameSync(bakTmp, `${file}.bak`)
  }
  fs.renameSync(tmp, file)
  try {
    const d = fs.openSync(dir, 'r')
    try {
      fs.fsyncSync(d)
    } finally {
      fs.closeSync(d)
    }
  } catch {
    /* folders cannot be fsynced on every platform */
  }
}
