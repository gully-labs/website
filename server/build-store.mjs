// Project requests from /build-with-us, their calls and the free times the owner set: one SQLite file (node:sqlite, built in) in
// DATA_DIR/build, folder 0700 and file 0600. SQLite and not a JSON file, because during a deploy two containers serve at once: every
// write is its own transaction, and a unique index (not a check in memory) is what makes a double booking impossible.
// Personal data. It is read by server/build-desk.mjs only; nothing here is logged.
import { DatabaseSync } from 'node:sqlite'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './http.mjs'

const SCHEMA = `
create table if not exists settings (k text primary key, v text not null);
create table if not exists leads (
  id text primary key, form_id text not null unique,
  created_at integer not null, updated_at integer not null,
  stage text not null default 'new' check (stage in ('new','talked','quoted','won','lost')),
  what text not null, chains text not null, state text not null, budget text not null, timing text not null,
  details text not null default '', name text not null default '',
  contact_kind text not null check (contact_kind in ('email','telegram','discord')), contact text not null, email text not null default '',
  next_step text not null default '', next_at text not null default '',
  flagged integer not null default 0
);
create table if not exists events (id integer primary key, lead_id text not null references leads(id) on delete cascade, at integer not null, kind text not null, text text not null);
create index if not exists events_lead on events (lead_id, id);
create table if not exists calls (
  id text primary key, lead_id text not null references leads(id) on delete cascade,
  start_at integer not null, end_at integer not null, state text not null default 'booked' check (state in ('booked','cancelled')),
  seq integer not null default 0, set_at integer not null, reminded integer not null default 0
);
create unique index if not exists calls_slot on calls (start_at) where state = 'booked';
create unique index if not exists calls_one_per_lead on calls (lead_id) where state = 'booked';
create table if not exists mails (
  id text primary key, lead_id text not null references leads(id) on delete cascade, call_id text not null default '',
  kind text not null, seq integer not null default 0, created_at integer not null, next_at integer not null, tries integer not null default 0,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped'))
);
create index if not exists mails_due on mails (status, next_at);
-- one line per email, for the limits (build-desk.mjs mayMail): a keyed hash of the address, never the address. Gone after seven days.
create table if not exists mail_log (who text not null, at integer not null);
create index if not exists mail_log_who on mail_log (who, at);
`
/** There is a file, so there may be people's data in it: the yearly deletion and the private delete link hold, also with the switch off. */
export const buildKept = () => fs.existsSync(path.join(process.env.DATA_DIR ?? DATA_DIR, 'build', 'requests.db'))
let db = null
let at = ''
export function buildDb() {
  const dir = path.join(process.env.DATA_DIR ?? DATA_DIR, 'build')
  if (db && at === dir) return db
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'requests.db')
  // created by us with its mode before SQLite opens it, so it is never readable by others, not even for a moment
  fs.closeSync(fs.openSync(file, 'a', 0o600))
  fs.chmodSync(file, 0o600)
  db = new DatabaseSync(file)
  at = dir
  // secure_delete: a deleted request is overwritten in the file, not only unlinked
  db.exec('pragma busy_timeout = 5000; pragma foreign_keys = on; pragma secure_delete = on;')
  db.exec(SCHEMA)
  return db
}
export const closeBuildDb = () => { db?.close(); db = null; at = '' }

export const all = (sql, ...a) => buildDb().prepare(sql).all(...a)
export const one = (sql, ...a) => buildDb().prepare(sql).get(...a)
export const run = (sql, ...a) => buildDb().prepare(sql).run(...a)
/** One write transaction: takes the write lock first, so what it reads is still true when it writes. */
export function tx(fn) {
  const d = buildDb()
  d.exec('begin immediate')
  try {
    const r = fn()
    d.exec('commit')
    return r
  } catch (e) {
    d.exec('rollback')
    throw e
  }
}
export const newId = () => crypto.randomBytes(9).toString('base64url')

export const getSetting = (k) => { const r = one('select v from settings where k = ?', k); return r ? JSON.parse(r.v) : null }
export const putSetting = (k, v) => run('insert into settings (k, v) values (?, ?) on conflict (k) do update set v = excluded.v', k, JSON.stringify(v))
/** The key that signs form tokens and private links. Made once, kept in the same file as the data it opens. */
export function linkKey() {
  const k = getSetting('link_key')
  if (k) return k
  run('insert into settings (k, v) values (?, ?) on conflict (k) do nothing', 'link_key', JSON.stringify(crypto.randomBytes(32).toString('base64url')))
  return getSetting('link_key')
}
