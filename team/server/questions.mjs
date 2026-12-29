// Questions to the team (owner 2026-12-28): the bot's Help button opens a private form (/ask); the owner has the list and
// answers there; the answer reaches the person in private and stays on their page. Nobody else sees either.
import { audit, fail } from './core.mjs'
import { all, one, run } from './db.mjs'
import { callName, queue } from './telegram.mjs'

export const MAX = 1000
const clean = (s, what) => {
  const t = String(s ?? '').replace(/\r/g, '').trim()
  if (t.length < 3) fail(400, 'too_short', `${what} is empty.`)
  if (t.length > MAX) fail(400, 'too_long', `${what} is over ${MAX} characters.`)
  return t
}
// a private key and a bare transaction hash look the same, so a transaction is taken only as a link
const SECRET = /(?<!\/tx\/)\b(?:0x)?[0-9a-f]{64}\b/i
export function ask(db, now, me, body) {
  const text = clean(body.text, 'The question')
  if (SECRET.test(text)) fail(400, 'looks_secret', 'That looks like a private key. Never send one to anyone, not even to us. Nothing was saved. If it is a transaction, paste its Basescan link.')
  if (Number(one(db, 'select count(*) n from team_questions where member_id = ? and created_at > ?', me.id, now - 3_600_000).n) >= 5) fail(429, 'slow_down', 'Five questions in an hour is the limit. Try again later.')
  const id = Number(run(db, 'insert into team_questions (member_id, text, created_at) values (?,?,?)', me.id, text, now).lastInsertRowid)
  const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
  if (owner && owner.id !== me.id) queue(db, now, owner.id, 'question', String(id), `${callName(me)} asked a question. Read and answer it in the portal.`, '/ask')
  audit(db, now, me.id, 'question.ask', id)
  return list(db, me)
}
export function answer(db, now, me, body) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can answer.')
  const q = one(db, 'select * from team_questions where id = ?', Number(body.id) || 0) ?? fail(404, 'not_found', 'No such question.')
  if (q.answered_at) fail(409, 'answered', 'This one has an answer already.')
  const text = clean(body.text, 'The answer')
  run(db, 'update team_questions set answer = ?, answered_at = ? where id = ?', text, now, q.id)
  queue(db, now, q.member_id, 'answer', String(q.id), `Your question: ${q.text.length > 120 ? `${q.text.slice(0, 119)}…` : q.text}\n\n${text}`, '/ask', 1400)
  audit(db, now, me.id, 'question.answer', q.id)
  return list(db, me)
}
/** The owner sees every question, waiting ones first; anyone else only their own. */
export function list(db, me) {
  const mine = me.role !== 'owner'
  const rows = all(db, `select q.*, m.name, m.email from team_questions q join members m on m.id = q.member_id ${mine ? 'where q.member_id = ?' : ''} order by q.answered_at is not null, q.created_at desc limit 60`, ...(mine ? [me.id] : []))
  return { items: rows.map((q) => ({ id: q.id, text: q.text, at: q.created_at, answer: q.answer, answeredAt: q.answered_at, ...(mine ? {} : { who: q.name || q.email }) })), max: MAX }
}
