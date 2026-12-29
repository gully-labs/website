// Two small helpers for the guard of the public chat, the same file in both of its homes (see lib/chat-guard-names.mjs).
/** one thing at a time: a hand-over never starts in the middle of an update */
export function serial() {
  let tail = Promise.resolve();
  return (fn) => { const p = tail.then(fn); tail = p.catch(() => {}); return p; };
}
/** the last minutes of the chat, in memory only (never on disk): what nobody acted on during a hand-over is gone through once more */
export function createRecent({ now = Date.now, keepMs = 10 * 60_000, max = 1000 } = {}) {
  let list = [];
  return {
    note(u) { const t = now(); list = list.filter((x) => t - x.at <= keepMs).slice(-(max - 1)); list.push({ at: t, u }); },
    since: (at) => list.filter((x) => x.at >= at).map((x) => x.u),
  };
}
