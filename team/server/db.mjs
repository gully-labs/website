// Team portal database: one SQLite file in DATA_DIR (the gully-team-data volume), opened with Node's built-in
// node:sqlite. No dependencies. Every table is created here; a new column is added by a numbered step in MIGRATIONS.
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { TG_SCHEMA } from './tgschema.mjs'

export const ROLES = ['owner', 'lead', 'staff', 'seo', 'ambassador']
// The last four are on-chain tasks: proof is a transaction hash, read on chain by onchain.mjs (never a screenshot).
export const TEMPLATES = ['submission', 'listing', 'forum_post', 'sign_up', 'data_entry', 'social_share', 'seo_fix', 'core_launch', 'rh_swap', 'core_liquidity', 'kre8_launch', 'team_work']

// Settings the owner can change in the portal. The rate starts at 0: no points turn into money until the owner sets it.
export const DEFAULT_SETTINGS = Object.freeze({
  rate_usd_per_point: 0,
  min_payout_usd: 25,
  hold_days: 14,
  points_signup: 10,
  points_post: 5,
  points_listing: 8,
  points_onchain: 8,
  cap_points_day: 200,
  cap_points_month: 2000,
  cap_payout_month_usd: 0,
  cap_batch_usd: 2000,
  marketing_safe: '',
  // Payout switch (owner 2026-12-20): off until the marketing Safe exists on Base and counsel signs the ambassador terms.
  payouts_open: 0,
  terms_counsel_ok: 0,
  ledger_from_block: 0,
  ledger_cursor: 0,
  payout_chain_id: 8453,
  // Open sign-up (owner 2026-12-21): anyone may apply; these are the minimums and the daily limit on paid X reads.
  apply_open: 1,
  apply_min_x_age_days: 90,
  apply_min_x_followers: 100,
  apply_x_cap_usd_day: 5,
  // Fixed weekly pay from the owner's own wallet (owner 2026-12-28). Both are set only by the owner's signature
  // (payrun.mjs setPayer), never by the settings form.
  payer_eoa: '',
  payer_eoa_at: 0,
  // Referral rewards (owner 2026-12-28, referrals.mjs): every amount starts at 0 and the program is not open until the
  // owner has set them all.
  ref_teammate_usd: 0,
  ref_teammate_tasks: 0,
  ref_teammate_days: 0,
  ref_customer_usd: 0,
  ref_cap_month_usd: 0,
  // Routines (owner 2026-12-22): the 8 AM Pacific list on Telegram is off until the owner switches it on.
  routine_reminders: 0,
})

const SCHEMA = `
create table if not exists members (
  id integer primary key,
  email text not null unique,
  name text not null default '',
  role text not null check (role in ('owner','lead','staff','seo','ambassador')),
  status text not null default 'invited' check (status in ('invited','active','removed')),
  sub text unique,
  wallet text,
  wallet_verified_at integer,
  ref_code text not null unique,
  invited_by integer,
  invited_at integer not null,
  joined_at integer,
  removed_at integer,
  last_ip_hash text,
  last_device_hash text,
  pay_cents_month integer not null default 0,
  payout_wallet text,
  payout_wallet_at integer
);
create table if not exists sessions (
  id text primary key,
  member_id integer not null references members(id),
  csrf text not null,
  created integer not null,
  seen integer not null
);
create index if not exists sessions_member on sessions(member_id);
create table if not exists audit (
  id integer primary key,
  ts integer not null,
  actor_id integer,
  action text not null,
  target text,
  detail text
);
create table if not exists tasks (
  id integer primary key,
  template text not null,
  title text not null,
  product text not null,
  site text,
  details text not null default '',
  assignee_id integer references members(id),
  created_by integer not null,
  created_at integer not null,
  due_at integer,
  status text not null default 'open' check (status in ('open','submitted','approved','rejected')),
  proof_url text,
  proof_file text,
  proof_note text,
  submitted_at integer,
  decided_by integer,
  decided_at integer,
  reject_reason text,
  text_id integer,
  listing_id integer
);
create index if not exists tasks_assignee on tasks(assignee_id, status);
create table if not exists listings (
  id integer primary key,
  product text not null,
  site text not null,
  site_name text not null default '',
  submit_url text,
  kind text not null default 'directory',
  status text not null default 'todo' check (status in ('todo','assigned','submitted','live','rejected')),
  task_id integer,
  live_url text,
  source text,
  created_at integer not null,
  unique (product, site)
);
create table if not exists texts (
  id integer primary key,
  product text not null,
  kind text not null default 'forum',
  title text not null,
  body text not null,
  body_hash text not null,
  source text,
  created_at integer not null,
  unique (product, body_hash)
);
create table if not exists text_uses (
  id integer primary key,
  text_id integer not null references texts(id),
  site text not null,
  url text not null,
  member_id integer not null,
  task_id integer,
  ts integer not null,
  unique (text_id, site)
);
create table if not exists assets (
  id integer primary key,
  product text not null,
  kind text not null check (kind in ('post','banner','video')),
  title text not null,
  body text,
  file text,
  source text,
  created_at integer not null
);
create table if not exists clicks (
  id integer primary key,
  ts integer not null,
  member_id integer not null,
  product text not null,
  ip_hash text,
  device_hash text
);
create index if not exists clicks_member on clicks(member_id, ts);
create table if not exists signups (
  id integer primary key,
  ts integer not null,
  member_id integer not null,
  product text not null,
  account_hash text not null,
  ip_hash text,
  device_hash text,
  email_domain text,
  first_action_at integer,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  reason text,
  unique (product, account_hash)
);
create index if not exists signups_member on signups(member_id, ts);
create table if not exists points (
  id integer primary key,
  ts integer not null,
  member_id integer not null,
  kind text not null check (kind in ('signup','post','listing','onchain','adjust','payout','payout_return')),
  ref text not null,
  points integer not null,
  note text,
  unique (kind, ref)
);
create index if not exists points_member on points(member_id, ts);
create table if not exists batches (
  id integer primary key,
  month text not null,
  created_at integer not null,
  created_by integer not null,
  status text not null default 'ready' check (status in ('ready','partial','paid','cancelled')),
  total_cents integer not null,
  safe text not null,
  file_json text not null,
  safe_tx_hash text
);
create index if not exists batches_month on batches(month, status);
create table if not exists wallet_challenges (
  nonce text primary key,
  member_id integer not null,
  address text not null,
  message text not null,
  created_at integer not null
);
create table if not exists wallet_proofs (
  id integer primary key,
  member_id integer not null references members(id),
  address text not null,
  message text not null,
  signature text not null,
  created_at integer not null,
  replaced text
);
create table if not exists chain_transfers (
  tx_hash text not null,
  log_index integer not null,
  block integer not null,
  ts integer not null,
  from_addr text not null,
  to_addr text not null,
  units text not null,
  payout_id integer,
  primary key (tx_hash, log_index)
);
create table if not exists payouts (
  id integer primary key,
  member_id integer not null references members(id),
  batch_id integer not null references batches(id),
  kind text not null check (kind in ('fixed','points')),
  points integer not null default 0,
  cents integer not null,
  rate real not null default 0,
  wallet text not null,
  status text not null default 'ready' check (status in ('ready','paid','cancelled')),
  created_at integer not null,
  tx_hash text,
  paid_at integer
);
create index if not exists payouts_member on payouts(member_id, status);
create table if not exists seo_keywords (
  id integer primary key,
  product text not null,
  keyword text not null,
  target_url text,
  position integer,
  volume integer,
  note text,
  updated_at integer not null,
  unique (product, keyword)
);
create table if not exists seo_positions (
  keyword_id integer not null,
  day text not null,
  position integer,
  primary key (keyword_id, day)
);
create table if not exists seo_fixes (
  id integer primary key,
  product text not null,
  url text not null,
  item text not null,
  status text not null default 'open' check (status in ('open','done')),
  done_by integer,
  done_at integer,
  created_at integer not null,
  unique (product, url, item)
);
create table if not exists backlinks (
  id integer primary key,
  product text not null,
  source_url text not null,
  target_url text not null,
  anchor text,
  status text not null default 'found' check (status in ('found','live','lost')),
  added_by integer,
  first_seen integer not null,
  last_checked integer,
  unique (product, source_url)
);
create table if not exists briefs (
  id integer primary key,
  product text not null,
  title text not null,
  keyword text,
  outline text not null default '',
  status text not null default 'draft' check (status in ('draft','ready','writing','published')),
  owner_id integer,
  due_at integer,
  url text,
  created_at integer not null
);
create table if not exists settings (key text primary key, value text not null);
create table if not exists event_keys (product text primary key, key_hash text not null, created_at integer not null);
`

// Team communication (chat.mjs, 2026-12-24). New tables only, with no foreign keys into the older ones, so the release
// before this one runs on the same file unchanged (rollback). A member row that is ever deleted takes its words with it.
const CHAT_SCHEMA = `
create table if not exists chat_rooms (
  id integer primary key,
  kind text not null check (kind in ('team','direct','task')),
  ref text not null,
  a_id integer,
  b_id integer,
  task_id integer,
  created_at integer not null,
  unique (kind, ref)
);
create index if not exists chat_rooms_a on chat_rooms(a_id) where a_id is not null;
create index if not exists chat_rooms_b on chat_rooms(b_id) where b_id is not null;
create table if not exists chat_messages (
  id integer primary key autoincrement,
  room_id integer not null,
  author_id integer not null,
  nonce text not null,
  reply_to integer,
  task_id integer,
  body text not null,
  created_at integer not null,
  edited_at integer,
  deleted_at integer,
  unique (author_id, nonce)
);
create index if not exists chat_messages_room on chat_messages(room_id, id);
create index if not exists chat_messages_age on chat_messages(created_at);
create table if not exists chat_mentions (message_id integer not null, member_id integer not null, primary key (message_id, member_id));
create table if not exists chat_reads (member_id integer not null, room_id integer not null, last_read integer not null default 0, muted integer not null default 0, primary key (member_id, room_id));
create table if not exists chat_events (id integer primary key autoincrement, at integer not null, kind text not null, room_id integer, message_id integer);
create table if not exists announcements (id integer primary key autoincrement, author_id integer not null, title text not null, body text not null, created_at integer not null, deleted_at integer);
create table if not exists announcement_reads (announcement_id integer not null, member_id integer not null, read_at integer not null, primary key (announcement_id, member_id));
create table if not exists learn_steps (member_id integer not null, lesson text not null, step integer not null, done_at integer not null, primary key (member_id, lesson, step));
create trigger if not exists members_chat_delete after delete on members begin
  delete from chat_mentions where member_id = old.id or message_id in (select id from chat_messages where author_id = old.id);
  delete from chat_messages where author_id = old.id;
  delete from chat_reads where member_id = old.id;
  delete from announcement_reads where member_id = old.id or announcement_id in (select id from announcements where author_id = old.id);
  delete from announcements where author_id = old.id;
end;
create trigger if not exists members_learn_delete after delete on members begin delete from learn_steps where member_id = old.id; end;
`

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 4000;')
  db.exec(SCHEMA)
  // Columns added after the first release (an existing database gains them in place).
  const COLS = [
    ['listings', 'check_at', 'integer'], ['listings', 'check_state', 'text'], ['listings', 'check_note', 'text'], ['listings', 'dofollow', 'integer'],
    ['listings', 'live_since', 'integer'], ['listings', 'fail_count', 'integer not null default 0'], ['members', 'tour_done_at', 'integer'], ['members', 'started_hidden_at', 'integer'],
    // 2026-12-21 work release: verified tasks (X, Telegram, web pages), the member's X handle, pay plans in payouts.
    ['tasks', 'require_text', 'text'], ['tasks', 'verify_kind', 'text'], ['tasks', 'verify_state', 'text'], ['tasks', 'verify_note', 'text'], ['tasks', 'verify_at', 'integer'], ['tasks', 'recheck_at', 'integer'], ['tasks', 'post_id', 'text'], ['tasks', 'post_at', 'integer'], ['tasks', 'verified_at', 'integer'],
    ['members', 'x_handle', 'text'], ['members', 'x_handle_at', 'integer'],
    ['payouts', 'basis', 'text'], ['payouts', 'currency', "text not null default 'USDC'"], ['listings', 'dead_at', 'integer'], ['listings', 'paid_ok_at', 'integer'], ['listings', 'paid_ok_by', 'integer'],
    // 2026-12-21 on-chain tasks: where the chain check found the transaction and what it said.
    ['tasks', 'chain_id', 'integer'], ['tasks', 'tx_hash', 'text'], ['tasks', 'chain_result', 'text'], ['tasks', 'explorer_url', 'text'], ['tasks', 'token', 'text'],
    // 2026-12-21 pay in USDC, ETH or a listed token: what each line sends, at which on-chain price, read when.
    ['payouts', 'asset', "text not null default 'USDC'"], ['payouts', 'token', 'text'], ['payouts', 'units', 'text'], ['payouts', 'decimals', 'integer'],
    ['payouts', 'price_e8', 'text'], ['payouts', 'price_source', 'text'], ['payouts', 'price_feed', 'text'], ['payouts', 'price_at', 'integer'], ['payouts', 'price_read_at', 'integer'],
    // Telegram (@GullyLabsBot): the member's Telegram user id once the mini app proved it, and their alert switch.
    // 2026-12-22 routines: which routine made the task, for which day and slot (routine_key is unique), who may take it,
    // what proof it needs, and when an unfinished one closes. closed_as: 'missed' | 'off'; a closed task stays on record.
    ['tasks', 'routine_id', 'integer'], ['tasks', 'routine_key', 'text'], ['tasks', 'routine_day', 'text'], ['tasks', 'period', 'text'], ['tasks', 'close_at', 'integer'], ['tasks', 'closed_at', 'integer'], ['tasks', 'closed_as', 'text'],
    ['tasks', 'minutes', 'integer'], ['tasks', 'for_roles', 'text'], ['tasks', 'proof_need', 'text'], ['tasks', 'posts', 'integer not null default 0'], ['tasks', 'connection_at', 'integer'],
    ['members', 'here_at', 'integer'], ['members', 'hide_online', 'integer not null default 0'], ['members', 'chat_alerts_off', 'text'],
    // 2026-12-28 fixed weekly pay, Monday run from the owner's own wallet: which days a line covers, and the wallet
    // change it carries; a run built for an own wallet ('eoa') and the Base block it was built at.
    ['payouts', 'from_day', 'text'], ['payouts', 'to_day', 'text'], ['payouts', 'days', 'integer'], ['payouts', 'wallet_changed_at', 'integer'],
    ['batches', 'payer_kind', "text not null default 'safe'"], ['batches', 'from_block', 'integer'], ['batches', 'cut_day', 'text'], ['batches', 'rolled_json', 'text'],
    ['sessions', 'via', "text not null default 'oriden'"],
    ['members', 'tg_user_id', 'text'], ['members', 'tg_username', 'text'], ['members', 'tg_linked_at', 'integer'], ['members', 'tg_alerts', 'integer not null default 1'],
  ]
  // 2026-12-21: points for on-chain tasks ('onchain'). SQLite cannot change a CHECK in place, so a database made
  // before this release gets its points table rebuilt once, rows and ids kept, in one transaction.
  const pointsSql = db.prepare("select sql from sqlite_master where type = 'table' and name = 'points'").get()?.sql ?? ''
  if (!pointsSql.includes("'onchain'")) {
    db.exec('begin immediate')
    try {
      db.exec(`create table points_next (
  id integer primary key,
  ts integer not null,
  member_id integer not null,
  kind text not null check (kind in ('signup','post','listing','onchain','adjust','payout','payout_return')),
  ref text not null,
  points integer not null,
  note text,
  unique (kind, ref)
);
insert into points_next (id, ts, member_id, kind, ref, points, note) select id, ts, member_id, kind, ref, points, note from points;
drop table points;
alter table points_next rename to points;
create index if not exists points_member on points(member_id, ts);`)
      db.exec('commit')
    } catch (e) {
      db.exec('rollback')
      throw e
    }
  }
  for (const [t, c, def] of COLS) if (!db.prepare(`pragma table_info(${t})`).all().some((r) => r.name === c)) db.exec(`alter table ${t} add column ${c} ${def}`)
  db.exec(`create table if not exists product_copy (product text primary key, at integer not null, ok integer not null, title text, description text, image text, why text);
create table if not exists gate_reads (gate text primary key, read_at integer not null, ok_at integer, chains text not null default '[]', why text);
create table if not exists site_marks (domain text primary key, at integer not null, file text, type text);
create unique index if not exists members_x_handle on members(lower(x_handle)) where x_handle is not null;
create unique index if not exists tasks_post_id on tasks(post_id) where post_id is not null;
create table if not exists payout_tasks (payout_id integer not null references payouts(id), task_id integer not null, primary key (payout_id, task_id));
create index if not exists payout_tasks_task on payout_tasks(task_id);
create table if not exists used_posts (post_id text primary key, member_id integer not null, task_id integer not null, at integer not null, state text not null);
create table if not exists pay_plans (
  member_id integer primary key references members(id),
  schedule text not null check (schedule in ('daily','weekly','monthly','per_task')),
  amount_type text not null check (amount_type in ('salary','per_task','points')),
  amount_cents integer not null default 0,
  usd_per_point real,
  currency text not null default 'USDC' check (currency in ('USDC','native','token')),
  token_symbol text,
  token_address text,
  cap_cents integer not null default 0,
  min_cents integer not null default 0,
  hold_days integer not null default 0,
  updated_at integer not null,
  updated_by integer not null
);
create table if not exists claim_rounds (
  id integer primary key,
  chain_id integer not null,
  contract text not null,
  round_id integer not null,
  token text not null,
  symbol text not null,
  decimals integer not null,
  root text not null,
  total text not null,
  start_at integer not null,
  end_at integer not null,
  label text not null default '',
  lines integer not null,
  tree text not null,
  created_at integer not null,
  created_by integer not null
);
create unique index if not exists claim_rounds_id on claim_rounds(chain_id, lower(contract), round_id);
create table if not exists exec_seen (tx_hash text primary key, at integer not null, block integer, matched integer not null default 0);
create unique index if not exists members_tg_user on members(tg_user_id) where tg_user_id is not null;
-- Telegram start data that signed somebody in, by its hash: each one works once (tgsession.mjs)
create table if not exists tg_used (hash text primary key, at integer not null);
create table if not exists tg_outbox (
  id integer primary key,
  member_id integer not null references members(id),
  kind text not null,
  ref text not null,
  text text not null,
  link text,
  created_at integer not null,
  sent_at integer,
  tries integer not null default 0,
  error text,
  unique (member_id, kind, ref)
);
create index if not exists tg_outbox_unsent on tg_outbox(sent_at, id);
-- the bot's animations: Telegram's file id per file (its sha is in the key), so each is uploaded once (tgbot.mjs)
create table if not exists tg_clips (key text primary key, file_id text not null, unique_id text not null default '');
create table if not exists alert_cursors (key text primary key, value text not null);
-- The team's Telegram group (tggroup.mjs, 2026-12-27). One group; who is in it as far as Telegram has told us; each person's short-lived invite.
create table if not exists tg_group (
  id integer primary key check (id = 1),
  state text not null default 'none' check (state in ('none','pending','on')),
  chat_id text, title text,
  code_hash text, code_expires integer,
  pending_chat_id text, pending_title text, pending_at integer,
  confirmed_at integer,
  rights text, rights_at integer,
  announce integer not null default 0,
  welcome_msg_id integer,
  people_count integer
);
-- What the portal posts in the team group, one row a post, so nothing goes out twice (tggroup.mjs groupPosts)
create table if not exists tg_group_posts (
  key text primary key,
  text text not null,
  button text not null,
  start text not null,
  created_at integer not null,
  sent_at integer,
  tries integer not null default 0,
  error text
);
-- Questions to the team and the owner's answers (questions.mjs). Seen by the person who asked and the owner only.
create table if not exists team_questions (
  id integer primary key autoincrement,
  member_id integer not null,
  text text not null,
  created_at integer not null,
  answer text,
  answered_at integer
);
create index if not exists team_questions_member on team_questions(member_id, created_at);
create table if not exists tg_group_people (
  tg_user_id text primary key,
  member_id integer,
  name text, username text,
  is_bot integer not null default 0,
  tg_status text,
  in_group integer not null default 0,
  seen_at integer not null,
  removed_at integer,
  note text
);
create table if not exists tg_group_invites (
  id integer primary key autoincrement,
  member_id integer not null,
  link text not null,
  created_at integer not null,
  expires_at integer not null,
  revoked_at integer
);
create index if not exists tg_group_invites_member on tg_group_invites(member_id, expires_at);
create table if not exists applications (
  id integer primary key,
  sub text not null unique,
  email text,
  name text not null default '',
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected')),
  created_at integer not null,
  updated_at integer not null,
  ip_hash text,
  device_hash text,
  x_user_id text,
  x_handle text,
  x_shown text,
  x_name text,
  x_created_at integer,
  x_followers integer,
  x_connected_at integer,
  verify_code text,
  x_checks integer not null default 0,
  x_check_at integer,
  x_verified_at integer,
  post_id text,
  post_url text,
  wallet text,
  wallet_msg text,
  wallet_sig text,
  wallet_at integer,
  submitted_at integer,
  decided_at integer,
  decided_by integer,
  reason text,
  member_id integer,
  form text
);
create unique index if not exists applications_x_user on applications(x_user_id) where x_user_id is not null;
create unique index if not exists applications_wallet on applications(lower(wallet)) where wallet is not null;
create unique index if not exists applications_post on applications(post_id) where post_id is not null;
create index if not exists applications_status on applications(status, submitted_at);
create table if not exists apply_sessions (id text primary key, application_id integer not null references applications(id), csrf text not null, created integer not null, seen integer not null);
create table if not exists apply_challenges (nonce text primary key, application_id integer not null, address text not null, message text not null, created_at integer not null);
create table if not exists apply_links (token_hash text primary key, application_id integer not null, created_at integer not null, used_at integer);
create table if not exists routines (
  id integer primary key,
  key text unique,
  title text not null,
  steps text not null default '',
  soon_title text not null default '',
  soon_steps text not null default '',
  template text not null default 'team_work',
  product text not null default '*',
  who text not null,
  days text not null check (days in ('daily','weekdays','weekday','weekly')),
  weekday integer not null default 5,
  due_time text not null default '17:00',
  copies integer not null default 1,
  minutes integer not null default 15,
  proof text not null default 'note' check (proof in ('link','shot','note')),
  posts integer not null default 0,
  strict integer not null default 0,
  active integer not null default 1,
  paused_until text,
  created_at integer not null,
  updated_at integer not null,
  updated_by integer
);
create unique index if not exists tasks_routine_key on tasks(routine_key) where routine_key is not null;
create index if not exists tasks_routine_day on tasks(routine_id, routine_day);
-- Fixed weekly pay (fixedpay.mjs, 2026-12-28). Every save is a new row: the newest row that counts from a day is the
-- plan on that day, and the rows together are the change history. New tables only (the release before runs unchanged).
create table if not exists fixed_plans (
  id integer primary key autoincrement,
  member_id integer not null,
  from_day text not null,
  weekly_cents integer not null,
  start_day text not null,
  end_day text,
  paused integer not null default 0,
  payout text not null default 'weekly' check (payout in ('weekly','monthly','daily')),
  note text not null default '',
  at integer not null,
  actor_id integer not null
);
create index if not exists fixed_plans_member on fixed_plans(member_id, id);
-- One wallet prompt of a Monday run (payrun.mjs): the exact approval, or the one transaction that pays the lines.
-- live = 1 while it waits for the wallet or for Base, so there is never more than one at a time.
create table if not exists pay_rounds (
  id integer primary key autoincrement,
  batch_id integer not null,
  step text not null check (step in ('approve','send')),
  state text not null check (state in ('asked','sent','done','failed','released')),
  live integer unique check (live is null or live = 1),
  token_hash text not null,
  payer text not null,
  total_units text not null,
  line_ids text not null,
  calldata text not null,
  asked_at integer not null,
  ask_block integer not null,
  tx_hash text,
  sent_at integer,
  tx_nonce integer,
  dead_seen_at integer,
  closed_at integer,
  note text
);
create index if not exists pay_rounds_batch on pay_rounds(batch_id, id);
-- Referral rewards (referrals.mjs, 2026-12-28). New tables only, so the release before this one runs on the same file.
create table if not exists referrals (id integer primary key autoincrement, referrer_id integer not null, application_id integer not null unique, at integer not null);
create index if not exists referrals_by on referrals(referrer_id);
create table if not exists ref_rewards (
  id integer primary key autoincrement,
  referrer_id integer not null,
  kind text not null check (kind in ('teammate','customer')),
  key text not null unique,
  cents integer not null,
  base_cents integer not null,
  at integer not null,
  state text not null check (state in ('earned','review','refused')),
  reason text,
  person_hash text unique,
  mail_hash text,
  decided_at integer,
  decided_by integer
);
create index if not exists ref_rewards_by on ref_rewards(referrer_id, at);
create table if not exists ref_reward_lines (reward_id integer not null, payout_id integer not null, primary key (reward_id, payout_id));
create index if not exists ref_reward_lines_p on ref_reward_lines(payout_id);
create table if not exists x_spend (day text primary key, micros integer not null default 0, reads integer not null default 0, alerted integer not null default 0);`)
  db.exec(CHAT_SCHEMA)
  // 2026-12-26 an announcement to some roles only (null = everyone), and the same words in Telegram
  for (const [c, def] of [['roles', 'text'], ['telegram', 'integer not null default 0']]) if (!db.prepare('pragma table_info(announcements)').all().some((r) => r.name === c)) db.exec(`alter table announcements add column ${c} ${def}`)
  // 2026-12-25 the task window: which page each step opens (steplinks.mjs), and the steps a person ticked. New columns
  // and one new table only, so the release before this one runs on the same file unchanged (rollback).
  for (const [t, c] of [['routines', 'links'], ['routines', 'soon_links'], ['tasks', 'step_links']]) if (!db.prepare(`pragma table_info(${t})`).all().some((r) => r.name === c)) db.exec(`alter table ${t} add column ${c} text`)
  db.exec('create table if not exists task_ticks (task_id integer not null, member_id integer not null, step integer not null, at integer not null, primary key (task_id, member_id, step))')
  // 2026-12-30 our articles on other writing sites (articles.mjs): new tables and one new column only (rollback)
  db.exec(`create table if not exists articles (id integer primary key autoincrement, product text not null, url text not null unique, title text not null, summary text not null default '', tags text not null default '[]', published_at integer not null, sha text, first_seen integer not null, read_at integer not null);
create table if not exists article_posts (article_id integer not null references articles(id), site text not null, live_url text not null, url_key text not null unique, state text not null, checks text not null default '{}', note text, checked_at integer not null, by_id integer not null, at integer not null, off integer not null default 0, primary key (article_id, site));
create table if not exists article_ticks (article_id integer not null, site text not null, member_id integer not null, step integer not null, at integer not null, primary key (article_id, site, member_id, step));
create table if not exists article_accounts (product text not null, site text not null, team_ok integer not null default 0, by_id integer not null, at integer not null, primary key (product, site));
create table if not exists article_feeds (product text primary key, home text, read_at integer not null, ok_at integer, why text);`)
  if (!db.prepare('pragma table_info(tasks)').all().some((r) => r.name === 'article_id')) db.exec('alter table tasks add column article_id integer')
  // 2026-12-28 applying and linking from the bot: new tables only (tgschema.mjs)
  db.exec(TG_SCHEMA)
  // a database made before the short form (2026-12-22) has the table without its column
  if (!db.prepare('pragma table_info(applications)').all().some((r) => r.name === 'form')) db.exec('alter table applications add column form text')
  return db
}

const PRODUCT_TABLES = ['tasks', 'listings', 'texts', 'assets', 'clicks', 'signups', 'seo_keywords', 'seo_fixes', 'backlinks', 'briefs', 'event_keys', 'product_copy']
/**
 * Moves stored rows from a retired product slug to the current one (gullypay -> tendra), once. A row that would clash
 * with one already on the new slug stays on the old one (the old slug still resolves to the same product).
 */
export function migrateSlugs(db, renames, now = Date.now()) {
  const moved = {}
  for (const [from, to] of Object.entries(renames)) {
    for (const t of PRODUCT_TABLES) {
      const n = Number(db.prepare(`update or ignore ${t} set product = ? where product = ?`).run(to, from).changes)
      if (n) moved[`${t}:${from}`] = n
    }
  }
  if (Object.keys(moved).length) db.prepare('insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)').run(now, null, 'product.slug_moved', null, JSON.stringify(moved))
  return moved
}

export const one = (db, sql, ...a) => db.prepare(sql).get(...a)
export const all = (db, sql, ...a) => db.prepare(sql).all(...a)
export const run = (db, sql, ...a) => db.prepare(sql).run(...a)

/** Runs fn inside one transaction; any throw rolls every write back. */
export function tx(db, fn) {
  db.exec('begin immediate')
  try {
    const out = fn()
    db.exec('commit')
    return out
  } catch (e) {
    db.exec('rollback')
    throw e
  }
}

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS }
  for (const r of all(db, 'select key, value from settings')) {
    if (!(r.key in DEFAULT_SETTINGS)) continue
    out[r.key] = typeof DEFAULT_SETTINGS[r.key] === 'number' ? Number(r.value) : r.value
  }
  return out
}
