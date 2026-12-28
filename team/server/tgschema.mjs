// Tables of the bot's own state (2026-12-28). New tables only, so the release before this one runs on the same file.
//   tg_go      links from the chat to a real browser and back (golink.mjs)
//   apply_tg   an application being made in the chat (applybot.mjs)
//   tg_cards   the bot's own short cards in the team group, so each one closes (tgcards.mjs)
export const TG_SCHEMA = `
create table if not exists tg_go (
  token_hash text primary key,
  tg_user_id text not null,
  tg_username text,
  tg_name text,
  step text not null,
  application_id integer,
  created_at integer not null,
  opened_at integer,
  pass_hash text unique,
  code_hash text unique,
  code_at integer,
  subject text,
  done_at integer
);
create index if not exists tg_go_user on tg_go(tg_user_id, created_at);
create table if not exists apply_tg (
  tg_user_id text primary key,
  application_id integer unique,
  at text,
  draft text not null default '{}',
  msg_id integer,
  asked_at integer,
  told text,
  tries integer not null default 0,
  ref text,
  ref_at integer,
  updated_at integer not null
);
create table if not exists tg_cards (
  chat_id text not null,
  message_id integer not null,
  asker text,
  created_at integer not null,
  tries integer not null default 0,
  primary key (chat_id, message_id)
);`
