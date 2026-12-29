// The portal inside Telegram: the few words it says to the app around it (no third-party script), and the start data
// Telegram hands over. Kept for this tab only; the server checks it (server/tgsession.mjs), the page never trusts it.
const read = (k) => { try { return sessionStorage.getItem(k) || '' } catch { return '' } }
export const keep = (k, v) => { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k) } catch { /* private window */ } }
export const kept = read
/** Telegram's own bridge is here. Start data in an address opened anywhere else is somebody else's or a copy. */
export const bridged = () => !!(window.TelegramWebviewProxy?.postEvent || window.external?.notify)
export const inTelegram = () => !!read('tg-init')
export function tgPost(type, data = {}) {
  try {
    if (window.TelegramWebviewProxy?.postEvent) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(data))
    else if (window.external?.notify) window.external.notify(JSON.stringify({ eventType: type, eventData: data }))
    else return false
    return true
  } catch {
    return false
  }
}
/** A page in the phone's own browser. Outside Telegram: a new tab. */
export function openOut(path) {
  const url = new URL(path, location.origin).href
  if (!inTelegram() || !tgPost('web_app_open_link', { url })) window.open(url, '_blank', 'noopener')
}
