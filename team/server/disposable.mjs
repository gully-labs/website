// Throw-away email services. A sign-up from one of these never earns points (fraud check, core.mjs reportSignup).
// The list is the well-known services; a product may also send disposable: true with its event. Extra domains, one per
// line, can be added on the box in DATA_DIR/disposable-extra.txt without a release.
import fs from 'node:fs'
import path from 'node:path'

const LIST = `0-mail.com 10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonaddy.com anonbox.net burnermail.io
byom.de cock.li discard.email discardmail.com dispostable.com dropmail.me emailondeck.com emailfake.com email-fake.com
fakeinbox.com fakemail.net fakemailgenerator.com getairmail.com getnada.com guerrillamail.biz guerrillamail.com
guerrillamail.de guerrillamail.info guerrillamail.net guerrillamail.org guerrillamailblock.com grr.la harakirimail.com
inboxbear.com inboxkitten.com incognitomail.org jetable.org kurzepost.de luxusmail.org mail-temp.com mail.tm mail7.io
mailcatch.com maildrop.cc mailinator.com mailinator.net mailinator.org mailnesia.com mailnull.com mailpoof.com
mailsac.com mailtemp.net mailto.plus meltmail.com minuteinbox.com mintemail.com moakt.com mohmal.com mt2015.com
mvrht.net mytemp.email mytrashmail.com nada.email nowmymail.com one-time.email pokemail.net rcpt.at sharklasers.com
smailpro.com spam4.me spambog.com spambox.us spamex.com spamgourmet.com spamherelots.com tempail.com tempinbox.com
temp-mail.io temp-mail.org tempmail.com tempmail.dev tempmail.net tempmail.plus tempmailaddress.com tempmailo.com
tempr.email throwawaymail.com tmail.ws tmpmail.net tmpmail.org trash-mail.com trashmail.com trashmail.de trashmail.net
trbvm.com wegwerfmail.de wegwerfmail.net yopmail.com yopmail.fr yopmail.net zetmail.com 1secmail.com 1secmail.net
1secmail.org emltmp.com tmpbox.net tmpeml.com`
const set = new Set(LIST.split(/\s+/).filter(Boolean))
try {
  const extra = fs.readFileSync(path.join(process.env.DATA_DIR || '.data', 'disposable-extra.txt'), 'utf8')
  for (const d of extra.split(/\s+/)) if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) set.add(d)
} catch {
  /* no extra list */
}

/** True for a throw-away domain, or a sub-domain of one. */
export function isDisposable(domain) {
  let d = String(domain ?? '').trim().toLowerCase().replace(/^.*@/, '')
  while (d.includes('.')) {
    if (set.has(d)) return true
    d = d.slice(d.indexOf('.') + 1)
  }
  return false
}
