// History for the home page charts (owner 2026-12-18: every product tile has a 24 h / 7 d / 30 d chart). Most product
// feeds publish only one window (24 hourly buckets, or 30 daily ones). This store keeps the points the feeds really
// published, as they were read, so the longer windows fill up from real reads over time. It never makes a point up:
// a range that has fewer than three points is not offered, and a range shorter than its window says since when it was
// recorded. File: DATA_DIR/labs-history.json ({ v: 1, series: { "<product>:<metric>": { "<iso t>": v } } }), points older
// than 32 days are pruned, one write per SAVE_MS at most.

import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './http.mjs'

const KEEP_MS = 32 * 86_400_000
const SAVE_MS = 5 * 60_000

/** A store over a plain object; `file` null = memory only (tests). */
export function historyStore({ file = path.join(DATA_DIR, 'labs-history.json'), now = () => Date.now() } = {}) {
  let data = { v: 1, series: {} }
  if (file) {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (j && j.v === 1 && j.series && typeof j.series === 'object') data = j
    } catch {}
  }
  let dirty = false
  let savedAt = 0
  const put = (key, points) => {
    const s = (data.series[key] ||= {})
    for (const p of points ?? []) {
      const t = Date.parse(p.t)
      if (!Number.isFinite(t) || typeof p.v !== 'number' || !Number.isFinite(p.v)) continue
      const k = new Date(t).toISOString()
      if (s[k] !== p.v) (s[k] = p.v), (dirty = true)
    }
  }
  const get = (key, sinceMs = 0) =>
    Object.entries(data.series[key] ?? {})
      .map(([t, v]) => ({ t, v, ms: Date.parse(t) }))
      .filter((p) => p.ms >= sinceMs)
      .sort((a, b) => a.ms - b.ms)
      .map(({ t, v }) => ({ t, v }))
  const prune = () => {
    const cut = now() - KEEP_MS
    for (const [key, s] of Object.entries(data.series)) {
      for (const t of Object.keys(s)) if (Date.parse(t) < cut) (delete s[t]), (dirty = true)
      if (!Object.keys(s).length) delete data.series[key]
    }
  }
  const save = (force = false) => {
    if (!file || !dirty || (!force && now() - savedAt < SAVE_MS)) return false
    prune()
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file + '.tmp', JSON.stringify(data))
      fs.renameSync(file + '.tmp', file)
      dirty = false
      savedAt = now()
      return true
    } catch {
      return false
    }
  }
  return { put, get, save, prune, raw: () => data }
}

/* ------------------------------------------------------------------------------------------------- ranges --- */

const H = 3_600_000
const D = 86_400_000
export const WINDOWS = { '24h': D, '7d': 7 * D, '30d': 30 * D }
export const MIN_POINTS = 3

/** Hourly points summed into PT-independent UTC days (a day is shown only when it has at least one recorded hour). */
export function dailySum(points) {
  const m = new Map()
  for (const p of points) {
    const d = p.t.slice(0, 10)
    m.set(d, (m.get(d) ?? 0) + p.v)
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([t, v]) => ({ t, v: +v.toFixed(4) }))
}

/** Points averaged per bucket (for rates such as requests per second). */
export function bucketAvg(points, ms) {
  const m = new Map()
  for (const p of points) {
    const b = Math.floor(Date.parse(p.t) / ms) * ms
    const a = m.get(b) ?? [0, 0]
    m.set(b, [a[0] + p.v, a[1] + 1])
  }
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([b, [s, n]]) => ({ t: new Date(b).toISOString(), v: +(s / n).toFixed(4) }))
}

/** One range for the page: null when there is not enough real data for a chart. */
export function range(points, { now, window, unit, label, step, source, recorded = false }) {
  const since = now - WINDOWS[window]
  const pts = points.filter((p) => {
    const t = Date.parse(p.t.length === 10 ? p.t + 'T00:00:00Z' : p.t)
    // a daily point covers its whole day: keep the day the window starts in
    return t >= (step === 'day' ? since - D + 1 : since) && t <= now + H
  })
  if (pts.length < MIN_POINTS) return null
  const first = pts[0].t.length === 10 ? Date.parse(pts[0].t + 'T00:00:00Z') : Date.parse(pts[0].t)
  const partial = recorded && first - since > (step === 'day' ? D : step === 'hour' ? 2 * H : 30 * 60_000)
  return { points: pts, unit, label, step, source, ...(recorded ? { recorded: true } : {}), ...(partial ? { since: new Date(first).toISOString() } : {}) }
}
