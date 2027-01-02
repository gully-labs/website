// Built from routerhouse-sdk packages/sdk/src/solana-check.ts (sha256 be431339ee6332a08a1dfbe6ca1799b11ec121a3fb711be7675c87e6bf9e2fc8) by tools/solana-check-file.mjs. Do not edit here.
// packages/sdk/src/solana.ts
var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = carry / 58 | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = carry / 58 | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => B58[d]).join("");
}

// packages/sdk/src/web-crypto.ts
async function subtle() {
  const g = globalThis.crypto?.subtle;
  if (g) return g;
  const spec = ["node", "crypto"].join(":");
  const m = await import(
    /* @vite-ignore */
    /* webpackIgnore: true */
    spec
  );
  return m.webcrypto.subtle;
}

// packages/sdk/src/solana-check.ts
var SYSTEM = "11111111111111111111111111111111";
var BUDGET = "ComputeBudget111111111111111111111111111111";
var TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
var TOKEN22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
var ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
var WSOL = "So11111111111111111111111111111111111111112";
var SOLANA_ROUTER_FEE_WALLETS = ["6hbgMtJxFruCv7nRm14qQeqsLirTs9Tat5QujYVYrc4r"];
var TABLES = {
  Hajb9G3C5FUQZKomuJBH14YQJEpPcjWsXRhkA36wjpbi: { 10: TOKEN, 11: TOKEN22, 12: ATA, 13: SYSTEM, 15: WSOL, 16: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 17: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", 27: "7S9b5c2vEYhiVzqijW2SehGzJ5DAio1X2KdN2fEXgykX", 28: "HDwZVGHq9mSdW4bgJX9MbV2mNMMgiKzoneNpLEcuRET5", 29: "29VfJP7AdLtB7Y61PeGhGQQJN5ua6CSNdhrWvPYK21bn" }
};
var fits = (l, d) => typeof l.data === "number" ? d.length === l.data : l.data(d);
var clmm = (d) => d.length === 41 && d[40] === 1 && d.subarray(24, 40).every((x) => x === 0);
var dlmm = (d) => {
  const n = d.length >= 28 ? Number(num(d, 24, 4)) : 9;
  return n <= 2 && d.length === 28 + 2 * n && Array.from({ length: n }, (_, k) => d[29 + 2 * k]).every((x) => x === 0);
};
var LAYOUTS = {
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { "8fbe5adac41e33de": { venue: "Raydium CPMM", user: 0, in: 4, out: 5, n: 13, data: 24 } },
  HCrCy6bzHhZ1b6bXwQAucEFkKXyzYMh3hgAR8UPrYSEP: { "8fbe5adac41e33de": { venue: "DeepSwap", user: 0, in: 4, out: 5, n: 15, data: 24 } },
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { "2b04ed0b1ac91e62": { venue: "Raydium CLMM", user: 0, in: 3, out: 4, n: 13, data: clmm } },
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { "10": { venue: "Raydium AMM", user: 7, in: 5, out: 6, n: 8, data: 17 } },
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: { "414b3f4ceb5b5b88": { venue: "Meteora DLMM", user: 10, in: 4, out: 5, n: 16, data: dlmm } },
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: { f8c69e91e17587c8: { venue: "Meteora DAMM v2", user: 8, in: 2, out: 3, n: 14, data: 24 } },
  "7czURwVLkQpcF1HVhhZU5GGzvPA8YniogZY1BhZHCDtA": {
    "66063d1201daebea": { venue: "DEEP Curve", user: 0, in: -1, out: 5, n: 11, data: 32 },
    "33e685a4017f83ad": { venue: "DEEP Curve", user: 0, in: 5, out: -1, n: 11, data: 32 },
    b817ee6167c5d33d: { venue: "DEEP Curve", user: 0, in: 8, out: 5, n: 15, data: 32 },
    "5df6823ce7e940b2": { venue: "DEEP Curve", user: 0, in: 5, out: 8, n: 15, data: 32 }
  }
};
var SOLANA_CHECKED_VENUES = /* @__PURE__ */ (() => [...new Set(Object.values(LAYOUTS).flatMap((l) => Object.values(l).map((x) => x.venue)))])();
var DECIMALS = { So11111111111111111111111111111111111111112: 9, EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6, Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 6, DpyVL7crxmDAgKuCZ6heGVkPzGAWyx7fkRDRrASadeep: 6 };
var solanaDecimals = (mint, told) => DECIMALS[mint] ?? told ?? null;
var MAX_PRIORITY_LAMPORTS = 5000000n;
var TEMP_RENT = 2039280n;
function readSolanaTransaction(tx) {
  let i = 0;
  const byte = () => {
    if (i >= tx.length) throw new Error("short");
    return tx[i++];
  };
  const len = () => {
    let v2 = 0;
    for (let s = 0; s <= 14; s += 7) {
      const b = byte();
      v2 |= (b & 127) << s;
      if (!(b & 128)) return v2;
    }
    throw new Error("length");
  };
  const take = (n) => {
    if (i + n > tx.length) throw new Error("short");
    i += n;
    return tx.subarray(i - n, i);
  };
  const sigs = len();
  take(64 * sigs);
  const v = tx[i] & 128 ? byte() & 127 : -1;
  if (v > 0) throw new Error("version");
  const signers = byte();
  byte();
  byte();
  const keys = Array.from({ length: len() }, () => base58(take(32)));
  const own = keys.length;
  take(32);
  const raw = Array.from({ length: len() }, () => ({ p: byte(), at: [...take(len())], data: take(len()) }));
  if (v === 0) {
    const w = [];
    const r = [];
    for (let n = len(); n > 0; n--) {
      const t = TABLES[base58(take(32))];
      for (const into of [w, r]) for (const x of take(len())) into.push(t?.[x] ?? null);
    }
    keys.push(...w, ...r);
  }
  if (i !== tx.length || sigs !== signers || !own) throw new Error("shape");
  const instructions = raw.map((x) => {
    if (x.p >= own || x.at.some((k) => k >= keys.length)) throw new Error("index");
    return { program: keys[x.p], at: x.at.map((k) => keys[k]), data: x.data };
  });
  return { payer: keys[0], signers, instructions };
}
var num = (d, at, n = 8) => {
  if (at + n > d.length) throw new Error("data");
  let v = 0n;
  for (let k = n - 1; k >= 0; k--) v = v << 8n | BigInt(d[at + k]);
  return v;
};
var hex = (d) => Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
async function checkSolanaOrder(tx, w) {
  const problems = [];
  const venues = [];
  const out = { ok: false, problems, venues, spends: 0n, getsAtLeast: 0n, routerFee: null, siteFee: null, networkLamports: 5000n, decimalsProved: { input: false, output: false }, opens: [] };
  const no = (t2) => {
    if (!problems.includes(t2)) problems.push(t2);
  };
  let t;
  try {
    t = readSolanaTransaction(tx);
  } catch {
    no("The transaction could not be read.");
    return out;
  }
  if (t.payer !== w.taker) no("The transaction is paid by another account.");
  if (t.signers !== 1) no("The transaction asks for more than one signature.");
  const inAcc = await Promise.all([TOKEN, TOKEN22].map((p) => tokenAccountOf(w.taker, w.inputMint, p)));
  const own = new Map(inAcc.map((a) => [a, w.inputMint]));
  const bal = /* @__PURE__ */ new Map();
  let sol = 0n;
  let limit = null;
  let price = null;
  const decimals = /* @__PURE__ */ new Map();
  const temp = /* @__PURE__ */ new Map();
  const opened = /* @__PURE__ */ new Map();
  const swapped = /* @__PURE__ */ new Set();
  const made = /* @__PURE__ */ new Map();
  const sold = /* @__PURE__ */ new Set();
  const add = (a, v) => {
    const n = (bal.get(a) ?? 0n) + v;
    bal.set(a, n);
    if (n < 0n && !(own.get(a) === w.inputMint && n >= -BigInt(w.amount))) no("It spends more of a token than you agreed to.");
  };
  const isOwn = (a) => !!a && own.has(a);
  const same = (a, b) => (a ?? b) === b;
  const fee = async (amount, mint, to, program) => {
    const paidTo = async (wallet) => to !== null && (to === wallet || program !== null && to === await tokenAccountOf(wallet, mint, program));
    const s = w.siteFee;
    const r = w.routerFee;
    if (s && !out.siteFee && amount === BigInt(s.amount) && same(s.mint, mint) && await paidTo(s.to)) {
      out.siteFee = { amount, mint, to: s.to };
      return;
    }
    if (r && !out.routerFee && amount === BigInt(r.amount) && same(r.mint, mint)) {
      let known = null;
      for (const f of SOLANA_ROUTER_FEE_WALLETS) if (await paidTo(f)) known = f;
      out.routerFee = { amount, mint, to: known };
      if (!known) no("The router fee goes to an account that is not RouterHouse.");
      return;
    }
    no("It sends money to an account that is not in the review.");
  };
  try {
    for (const { program, at, data } of t.instructions) {
      if (program === BUDGET) {
        if (data[0] === 2 && data.length === 5 && limit === null) limit = num(data, 1, 4);
        else if (data[0] === 3 && data.length === 9 && price === null) price = num(data, 1);
        else no("It has a network setting this check does not know.");
      } else if (program === ATA) {
        if (data.length > 1 || (data[0] ?? 0) > 1 || at[0] !== w.taker || at[2] !== w.taker || !at[1] || !at[3] || at[4] !== SYSTEM || at[5] !== TOKEN && at[5] !== TOKEN22 || at[1] !== await tokenAccountOf(w.taker, at[3], at[5])) no("It opens a token account for somebody else.");
        else {
          own.set(at[1], at[3]);
          opened.set(at[1], at[3]);
        }
      } else if (program === SYSTEM && data.length === 12 && num(data, 0, 4) === 2n) {
        const v = num(data, 4);
        if (at[0] !== w.taker) no("It moves SOL from another account.");
        sol -= v;
        if (isOwn(at[1]) && own.get(at[1]) === WSOL) add(at[1], v);
        else await fee(v, WSOL, at[1], null);
      } else if (program === SYSTEM && num(data, 0, 4) === 3n) {
        const seed = Number(num(data, 36));
        const rent = num(data, 44 + seed);
        const space = num(data, 52 + seed);
        if (at[0] !== w.taker || base58(data.subarray(4, 36)) !== w.taker || !at[1] || data.length !== 92 + seed || rent > TEMP_RENT || space !== 165n || base58(data.subarray(60 + seed, 92 + seed)) !== TOKEN) no("It opens an account this check does not know.");
        else {
          sol -= rent;
          temp.set(at[1], rent);
        }
      } else if (program === TOKEN || program === TOKEN22) {
        const k = data.length === { 9: 1, 12: 10, 17: 1, 18: 33 }[data[0]] ? data[0] : -1;
        if (k === 17 && isOwn(at[0])) continue;
        if (k === 18 && at[0] && temp.has(at[0]) && at[1] === WSOL && base58(data.subarray(1, 33)) === w.taker) own.set(at[0], WSOL);
        else if (k === 12 && isOwn(at[0]) && at[3] === w.taker && at.length === 4 && at[1] === own.get(at[0])) {
          const v = num(data, 1);
          add(at[0], -v);
          decimals.set(at[1], data[9]);
          if (isOwn(at[2]) && own.get(at[2]) === at[1]) add(at[2], v);
          else await fee(v, at[1], at[2], program);
        } else if (k === 9 && isOwn(at[0]) && at[1] === w.taker && at[2] === w.taker) {
          opened.delete(at[0]);
          if (own.get(at[0]) === WSOL) {
            sol += (bal.get(at[0]) ?? 0n) + (temp.get(at[0]) ?? 0n);
            bal.set(at[0], 0n);
            temp.delete(at[0]);
          } else if ((bal.get(at[0]) ?? 0n) > 0n) no("It closes a token account that still holds something.");
        } else no("It has a token step this check does not know.");
      } else {
        const d = LAYOUTS[program];
        const key2 = d && Object.keys(d).find((x) => hex(data.subarray(0, x.length / 2)) === x);
        if (!d || !key2) {
          no("It calls a program this check does not know.");
          continue;
        }
        const l = d[key2];
        if (!fits(l, data) || at.length < l.n) {
          no("It has a swap step in a layout this check does not know.");
          continue;
        }
        const v = num(data, key2.length / 2);
        const min = num(data, key2.length / 2 + 8);
        const src = l.in < 0 ? w.taker : at[l.in];
        const dst = l.out < 0 ? w.taker : at[l.out];
        if (at[l.user] !== w.taker || !(l.in < 0 || isOwn(src)) || !(l.out < 0 || isOwn(dst))) {
          no("A swap step uses an account that is not yours.");
          continue;
        }
        if (!venues.includes(l.venue)) venues.push(l.venue);
        swapped.add(src);
        swapped.add(dst);
        const coin = l.out < 0 ? WSOL : own.get(dst);
        made.set(coin, (made.get(coin) ?? 0n) + min);
        sold.add(l.in < 0 ? WSOL : own.get(src));
        if (sold.has(coin)) no("It swaps back into a coin it already sold.");
        if (l.in < 0) sol -= v;
        else add(src, -v);
        if (l.out < 0) sol += min;
        else add(dst, min);
      }
    }
  } catch {
    no("A step of the transaction could not be read.");
  }
  if (temp.size) no("It leaves an extra account open.");
  out.opens = [...new Set(opened.values())];
  if (out.opens.includes(WSOL) || [...bal].some(([a, v]) => v > 0n && own.get(a) === WSOL)) no("It leaves wrapped SOL in your wallet instead of SOL.");
  if ([...opened.keys()].some((a) => !swapped.has(a))) no("It opens an account for a coin that is not in this swap. Each one holds a deposit of yours.");
  const priority = ((limit ?? 1400000n) * (price ?? 0n) + 999999n) / 1000000n;
  out.networkLamports += priority;
  if (priority > MAX_PRIORITY_LAMPORTS) no("The network fee is far higher than normal.");
  const gained = (mint) => {
    let s = mint === WSOL ? sol : 0n;
    for (const [a, v] of bal) if (own.get(a) === mint) s += v;
    return s;
  };
  out.spends = -gained(w.inputMint);
  out.getsAtLeast = gained(w.outputMint);
  const bps = w.routerFee?.feeBps;
  const paid = out.routerFee;
  if (paid && bps !== void 0) {
    const of = paid.mint === w.inputMint ? BigInt(w.amount) : made.get(paid.mint) ?? 0n;
    if (!Number.isInteger(bps) || bps < 0 || paid.amount * 10000n > BigInt(bps) * of) no("The router fee is higher than the rate you were shown.");
  }
  for (const [side, mint, coin] of [["input", w.inputMint, "sell"], ["output", w.outputMint, "buy"]]) {
    const real = DECIMALS[mint] ?? decimals.get(mint);
    const told = w.decimals?.[side];
    out.decimalsProved[side] = real !== void 0;
    if (real !== void 0 && told !== void 0 && told !== null && told !== real) no(`The amount of the coin you ${coin} is counted with the wrong decimals.`);
  }
  if (w.inputMint !== WSOL && w.outputMint !== WSOL && sol < 0n) no("It spends SOL that is not in the review.");
  if (out.spends > BigInt(w.amount)) no("It spends more than you agreed to.");
  if (BigInt(w.minOutAmount) <= 0n || out.getsAtLeast < BigInt(w.minOutAmount)) no("It does not guarantee the least you were shown.");
  if (w.routerFee && BigInt(w.routerFee.amount) > 0n && !out.routerFee) no("The router fee of the review is not in the transaction.");
  if (w.siteFee && BigInt(w.siteFee.amount) > 0n && !out.siteFee) no("The site's fee of the review is not in the transaction.");
  if (!venues.length) no("It has no swap in it.");
  out.ok = problems.length === 0;
  return out;
}
var B582 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function key(s) {
  let n = 0n;
  for (const c of s) {
    const v = B582.indexOf(c);
    if (v < 0) throw new Error("base58");
    n = n * 58n + BigInt(v);
  }
  if (n >> 256n) throw new Error("base58");
  const o = new Uint8Array(32);
  for (let k = 31; k >= 0; k--) {
    o[k] = Number(n & 255n);
    n >>= 8n;
  }
  return o;
}
var isSolanaAddress = (s) => {
  try {
    return typeof s === "string" && base58(key(s)) === s;
  } catch {
    return false;
  }
};
var P = /* @__PURE__ */ (() => 2n ** 255n - 19n)();
var pow = (b, e) => {
  let r = 1n;
  for (b %= P; e > 0n; e >>= 1n) {
    if (e & 1n) r = r * b % P;
    b = b * b % P;
  }
  return r;
};
var D = /* @__PURE__ */ (() => (P - 121665n) * pow(121666n, P - 2n) % P)();
function onCurve(k) {
  const y = num(k, 0, 32) & (1n << 255n) - 1n;
  if (y >= P) return false;
  const y2 = y * y % P;
  const x2 = (y2 - 1n + P) % P * pow(D * y2 + 1n, P - 2n) % P;
  return x2 === 0n ? !(k[31] & 128) : pow(x2, (P - 1n) / 2n) === 1n;
}
var cache = /* @__PURE__ */ new Map();
async function tokenAccountOf(wallet, mint, program = TOKEN) {
  const id = `${wallet}:${mint}:${program}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const seeds = [wallet, program, mint].flatMap((s) => [...key(s)]);
  const tail = [...key(ATA), ...new TextEncoder().encode("ProgramDerivedAddress")];
  const sc = await subtle();
  for (let bump = 255; bump >= 0; bump--) {
    const h = new Uint8Array(await sc.digest("SHA-256", new Uint8Array([...seeds, bump, ...tail])));
    if (!onCurve(h)) {
      const a = base58(h);
      if (cache.size > 200) cache.clear();
      cache.set(id, a);
      return a;
    }
  }
  throw new Error("no address");
}
export {
  MAX_PRIORITY_LAMPORTS,
  SOLANA_CHECKED_VENUES,
  SOLANA_ROUTER_FEE_WALLETS,
  WSOL,
  checkSolanaOrder,
  isSolanaAddress,
  readSolanaTransaction,
  solanaDecimals,
  tokenAccountOf
};
