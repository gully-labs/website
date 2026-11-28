// The design gate's status rule (owner, 2026-11-28: every service card on the landing said "Down" while the services
// were up). On the server-drawn pages a chip may say Down only when the status source (/api/hub) says so.
//   collectStatus  runs in the page: what the page shows, and what /api/hub says at that moment.
//   statusFindings pure: the findings, as [{ rule: 'status', note }]. scripts/test-status-chip.mjs checks it.

/** Runs in the page (Playwright page.evaluate). */
export async function collectStatus() {
  let hub = null
  try {
    const r = await fetch('/api/hub', { cache: 'no-store', headers: { accept: 'application/json' } })
    hub = r.ok ? await r.json() : null
  } catch {
    hub = null
  }
  let boot = {}
  try {
    boot = JSON.parse(document.getElementById('boot')?.textContent ?? '{}')
  } catch {
    boot = {}
  }
  const cards = (boot.app ?? []).map((a) => {
    const el = document.querySelector(`[data-sv-state="${a.key}"]`)
    return el ? { key: a.key, probes: a.probes ?? [], state: el.dataset.state ?? '', word: (el.querySelector('[data-sv-word]')?.textContent ?? '').trim() } : null
  }).filter(Boolean)
  // Every other mark that reads as an outage: tiles and badges (data-state=down), the map's tags, board cells.
  const marks = [...document.querySelectorAll('[data-state="down"]:not([data-sv-state]), .st.down, .cells .c.off')].map((el) => el.getAttribute('data-p') || el.getAttribute('data-mk') || el.getAttribute('title') || el.closest('[data-mk]')?.getAttribute('data-mk') || el.className.toString())
  return { hub: hub && Array.isArray(hub.services) ? hub.services.map((s) => ({ key: s.key, state: s.state })) : null, cards, marks }
}

/** `seen`: what collectStatus returned. */
export function statusFindings(seen) {
  const out = []
  const says = (c) => c.state === 'down' || /^down$/i.test(c.word)
  if (!seen.hub) {
    // The source cannot be read: nothing may be painted as an outage.
    for (const c of seen.cards.filter(says)) out.push({ rule: 'status', note: `card "${c.key}" says Down while /api/hub cannot be read` })
    return out
  }
  const st = new Map(seen.hub.map((s) => [s.key, s.state]))
  for (const c of seen.cards.filter(says)) {
    const up = c.probes.filter((k) => st.get(k) === 'up')
    const down = c.probes.filter((k) => st.get(k) === 'down')
    if (!c.probes.length) out.push({ rule: 'status', note: `card "${c.key}" says Down and has no status component` })
    else if (down.length < c.probes.length) out.push({ rule: 'status', note: `card "${c.key}" says Down while its status components are not all down (${c.probes.map((k) => `${k}: ${st.get(k) ?? 'not listed'}`).join(', ')}; ${up.length} up)` })
  }
  if (!seen.hub.some((s) => s.state === 'down') && seen.marks.length) out.push({ rule: 'status', note: `${seen.marks.length} marks read as an outage while /api/hub lists nothing down: ${seen.marks.slice(0, 4).join('; ')}` })
  return out
}
