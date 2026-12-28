// The small board of open jobs on the sign-in page. One renderer for both sides: the server draws it into the page
// (server/join.mjs) and the page draws it again when a count changes (signin.js). It takes the public answer of
// /api/public/join, the same source as the jobs page, and nothing else. No answer = "Not connected", never a number.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (n) => `<i class="ji" data-i="${n}" aria-hidden="true"></i>`
const n0 = (n) => Number(n).toLocaleString('en-US')
export const ROWS = 4

/** `d`: the public join answer, or null when it could not be read. */
export function signinBoardHtml(d) {
  const j = d?.jobs
  const ok = j && Number.isFinite(j.forYou) && Array.isArray(j.products)
  const head = `<div class="j-bh"><h2 id="h-board">${ic('target')}Open jobs</h2>${ok ? `<span class="j-count"><b class="mono" data-total>${n0(j.forYou)}</b> <span data-unit>${j.forYou === 1 ? 'job' : 'jobs'}</span></span>` : ''}</div>`
  if (!ok) return `${head}<div class="j-none" data-off>${ic('circle-alert')}<p><b>Not connected.</b> The open jobs could not be read just now. Signing in still works.</p></div><p class="j-bf"><a class="sg-all" href="/apply">${ic('arrow-right')}Open the jobs page</a></p>`
  const rows = j.products.slice(0, ROWS).map((p) => {
    // one line a product: the job that says most (a plain "Team job" only when there is nothing else)
    const k = p.kinds?.find((x) => x.label !== 'Team job') ?? p.kinds?.[0]
    return `<li data-p="${esc(p.id)}"><span class="j-mark"><img class="on-dark" src="${esc(p.mark)}" alt="" width="24" height="24"><img class="on-light" src="${esc(p.markLight)}" alt="" width="24" height="24"></span><div class="j-what"><b>${esc(p.name)}${p.soon ? ' <span class="chip">Soon</span>' : ''}</b>${k ? `<span>${ic(k.icon)}<span>${esc(k.label)}</span></span>` : ''}</div><span class="j-n"><b class="mono">${n0(p.count)}</b><small>open</small></span></li>`
  }).join('')
  const body = j.products.length
    ? `<ul class="j-rows sg-rows">${rows}</ul>`
    : `<div class="j-none">${ic('clock')}<p><b>Every job is taken right now.</b> New ones are added each morning, Pacific time.</p></div>`
  return `${head}${body}<p class="j-bf"><a class="sg-all" href="/apply">${ic('arrow-right')}See all open jobs</a><span data-read></span></p>`
}
