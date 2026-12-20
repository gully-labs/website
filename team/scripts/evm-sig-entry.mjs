// Source of team/server/vendor/evm-sig.mjs (bundled once with esbuild from @noble/curves 1.9.1 + @noble/hashes 1.8.0,
// both MIT, Paul Miller). Rebuild: see team/scripts/build-evm-sig.md. Recovers the signer of an EIP-191 personal_sign.
import { secp256k1 } from '@noble/curves/secp256k1'
import { keccak_256 } from '@noble/hashes/sha3'

const enc = new TextEncoder()
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
export function toChecksum(addr) {
  const a = addr.toLowerCase().replace(/^0x/, '')
  const h = hex(keccak_256(enc.encode(a)))
  return '0x' + [...a].map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join('')
}
/** -> checksummed address of the key that signed `message` with personal_sign, or null. */
export function recoverPersonalSign(message, signature) {
  try {
    const s = String(signature).replace(/^0x/, '')
    if (!/^[0-9a-fA-F]{130}$/.test(s)) return null
    const msg = enc.encode(String(message))
    const digest = keccak_256(new Uint8Array([...enc.encode(`\x19Ethereum Signed Message:\n${msg.length}`), ...msg]))
    let v = parseInt(s.slice(128), 16)
    if (v >= 27) v -= 27
    if (v !== 0 && v !== 1) return null
    const sig = secp256k1.Signature.fromCompact(s.slice(0, 128)).addRecoveryBit(v)
    if (sig.hasHighS()) return null
    const pub = sig.recoverPublicKey(digest).toRawBytes(false).slice(1)
    return toChecksum('0x' + hex(keccak_256(pub)).slice(-40))
  } catch {
    return null
  }
}
export const keccak256Hex = (bytes) => '0x' + hex(keccak_256(bytes))
/** Tests only: sign like a wallet's personal_sign with a throwaway key. The server never holds a key. */
export function signPersonalForTest(message, privHex) {
  const msg = enc.encode(String(message))
  const digest = keccak_256(new Uint8Array([...enc.encode(`\x19Ethereum Signed Message:\n${msg.length}`), ...msg]))
  const s = secp256k1.sign(digest, privHex.replace(/^0x/, ''))
  return '0x' + s.toCompactHex() + (27 + s.recovery).toString(16)
}
export function addressOfKeyForTest(privHex) {
  return toChecksum('0x' + hex(keccak_256(secp256k1.getPublicKey(privHex.replace(/^0x/, ''), false).slice(1))).slice(-40))
}
