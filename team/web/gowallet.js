// The wallet signature of an application (server/apply.mjs, /api/apply/sign/<token>). One free message; nothing is sent
// on any chain and nothing is approved. Works in a wallet app's own browser, or in one with a wallet add-on.
const found = new Map()
addEventListener('eip6963:announceProvider', (e) => e.detail?.info?.uuid && found.set(e.detail.info.uuid, e.detail))
dispatchEvent(new Event('eip6963:requestProvider'))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`

export async function SIGN({ token, draw, button, back, done, api, esc, ic }) {
  const at = `/api/apply/sign/${token}`
  await api(at) // over = the page says so, before a wallet is asked for anything
  await wait(300)
  const list = [...found.values()].map((w) => ({ name: w.info.name, icon: w.info.icon, eth: w.provider }))
  if (!list.length && window.ethereum) list.push({ name: 'Your wallet', eth: window.ethereum })
  if (!list.length) {
    const phone = /Android|iPhone|iPad/i.test(navigator.userAgent)
    const url = `${location.origin}${location.pathname}`
    // docs.metamask.com, "Open a dapp inside the MetaMask in-app browser"
    draw('Open this in your wallet', phone ? 'This browser has no wallet. Open the page in your wallet app.' : 'This browser has no wallet. Open the page where yours is installed.', '', `${phone ? `<a class="btn pri" href="https://link.metamask.io/dapp/${location.host}${location.pathname}">Open in MetaMask${ic('external-link')}</a>` : ''}${button('Copy the link', 'copy', 'copy', phone ? '' : 'pri')}<p class="hint">Another wallet app? Paste the link in its own browser. It works for 15 minutes.</p>`, {
      copy: async (b) => {
        await navigator.clipboard.writeText(url).catch(() => { throw new Error('Copying did not work here. Copy the address of this page.') })
        b.firstChild.textContent = 'Copied'
      },
    })
    return
  }
  const sign = (w) => async () => {
    let from
    try {
      from = (await w.eth.request({ method: 'eth_requestAccounts' }))[0]
    } catch (e) {
      throw new Error(e?.code === 4001 ? 'Your wallet was not connected. Nothing was signed.' : 'The wallet did not answer. Open it and try again.')
    }
    if (!from) throw new Error('The wallet did not share an address.')
    const ch = await api(`${at}/challenge`, { address: from })
    let signature
    try {
      signature = await w.eth.request({ method: 'personal_sign', params: [ch.message, from] })
    } catch {
      throw new Error('Not signed. Nothing changed.')
    }
    const r = await api(`${at}/save`, { nonce: ch.nonce, signature })
    done('Your wallet is in', `${esc(short(r.wallet))}. The bot has your next question.`)
  }
  draw('Sign with your wallet', 'One free message. Nothing is sent and nothing is approved.', '', `${list.map((w, i) => button(`${/^data:image\//.test(w.icon ?? '') ? `<img class="wimg" src="${esc(w.icon)}" alt="">` : ''}${esc(w.name)}`, `w${i}`, 'arrow-right', i ? '' : 'pri')).join('')}<p class="hint">We never ask for a seed phrase or a key.</p>`, Object.fromEntries(list.map((w, i) => [`w${i}`, sign(w)])))
}
