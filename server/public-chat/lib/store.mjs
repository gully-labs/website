/** the short log of what was done and by whom; ids and reason words only */
export function audit(state, actor, action, detail = {}, now = Date.now()) {
  state.audit.push({ at: new Date(now).toISOString(), actor: String(actor).slice(0, 80), action, ...detail });
  if (state.audit.length > 500) state.audit.splice(0, state.audit.length - 500);
}
