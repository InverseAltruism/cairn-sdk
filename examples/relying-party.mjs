// A relying party's check of "Sign in with CSD" in both forms: the old curve key (`pub33`, `sig64`) and the new
// SLH-DSA key (`pub32`, `sig`, sent by a wallet when the page asked with `newKey: true`). The account's key record and
// the chain's tip come from a csd-indexer's GET /key/<address>; H is csd-codec PQ_HEIGHT. Install
// @inversealtruism/csd-siwc, @inversealtruism/csd-slh and @inversealtruism/csd-codec (the version csd-siwc depends on,
// which names H). In the server's sign-in route, take the nonce out of its own store BEFORE the call: the call awaits
// the indexer, and a nonce deleted after it lets two requests with one signed message both pass.
//
//   import { verifySignInDigest } from "@inversealtruism/csd-slh";
//   import { verifySignIn } from "./relying-party.mjs";
//   const r = await verifySignIn(req.body, { domain: "app.example", nonce, indexerUrl: "http://127.0.0.1:8793",
//     verifySlh: verifySignInDigest });
//   if (r.ok) startSession(r.account, r.keyForm); else refuse(r.reason, r.retry);
//
// The public key is checked here and dropped: never store or log it.
import { PQ_HEIGHT } from "@inversealtruism/csd-codec";
import { CSD_CHAIN_MAINNET, parseSiwcMessage, verifySiwc, verifySiwcWithKeyRecord } from "@inversealtruism/csd-siwc";

const ADDR = /^0x[0-9a-f]{40}$/;
const COMMITMENT = /^0x[0-9a-f]{64}$/i;

/**
 * The account's key record that counts and the next block's height, from a csd-indexer; null when the answer does
 * not come or does not read.
 * @param {string} indexerUrl
 * @param {string} account
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [opts]
 * @returns {Promise<{ commitment: string | null, nextHeight: number } | null>}
 */
export async function readKeyState(indexerUrl, account, opts = {}) {
  const get = opts.fetch ?? fetch;
  const address = account.toLowerCase();
  if (!ADDR.test(address)) return null;
  try {
    const res = await get(`${indexerUrl.replace(/\/+$/, "")}/key/${address}`, { signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000) });
    if (!res.ok) return null;
    const body = await res.json();
    if (body?.ok !== true || body.address !== address || !Number.isSafeInteger(body.tip_height) || body.tip_height < 0) return null;
    const commitment = body.key === null ? null : body.key?.commitment;
    if (commitment !== null && !(typeof commitment === "string" && COMMITMENT.test(commitment))) return null;
    return { commitment, nextHeight: body.tip_height + 1 };
  } catch {
    // A network failure, a timeout or a body that is not JSON: the caller decides by the form (verifySignIn).
    return null;
  }
}

/**
 * Verify a sign-in as the wallet sent it. With the key record read: verifySiwcWithKeyRecord, so from H only the key
 * that counts signs in. Without it: a new-form sign-in is refused with `retry: true`, never taken unverified, and an
 * old-form one is checked as before H (verifySiwc). So while the read fails, and while the indexer's tip is behind
 * the chain, the old key of an account with a key record still signs in. A server that would rather refuse answers
 * "try again" for both forms when readKeyState gives null, and locks out accounts that are not upgraded meanwhile.
 * @param {{ message: string, pub33?: string, sig64?: string, pub32?: string, sig?: string }} signed
 * @param {{ domain: string, nonce: string, indexerUrl: string,
 *   verifySlh: (digest32: Uint8Array, sig: Uint8Array, pub32: Uint8Array) => boolean,
 *   chainId?: string, pqHeight?: number | null, now?: number, fetch?: typeof fetch }} opts
 * @returns {Promise<{ ok: true, account: string, keyForm: "old" | "new" } | { ok: false, reason: string, retry?: true }>}
 */
export async function verifySignIn(signed, opts) {
  const fields = typeof signed?.message === "string" ? parseSiwcMessage(signed.message) : null;
  if (!fields) return { ok: false, reason: "malformed-message" };
  const { message, pub33, sig64, pub32, sig } = signed;
  const expected = { domain: opts.domain, nonce: opts.nonce, chainId: opts.chainId ?? CSD_CHAIN_MAINNET, now: opts.now };
  const state = await readKeyState(opts.indexerUrl, fields.account, { fetch: opts.fetch });
  if (!state) {
    if (pub32 !== undefined || sig !== undefined) return { ok: false, reason: "key-state-unavailable", retry: true };
    if (typeof sig64 !== "string" || typeof pub33 !== "string") return { ok: false, reason: "missing-signature" };
    const r = verifySiwc({ message, sig64, pub33 }, expected);
    return r.ok ? { ok: true, account: r.account.toLowerCase(), keyForm: "old" } : r;
  }
  const r = verifySiwcWithKeyRecord({ message, pub33, sig64, pub32, sig }, {
    ...expected,
    key: { address: fields.account, commitment: state.commitment },
    chain: { nextHeight: state.nextHeight, pqHeight: opts.pqHeight === undefined ? PQ_HEIGHT : opts.pqHeight },
    verifySlh: opts.verifySlh,
  });
  return r.ok ? { ok: true, account: r.account, keyForm: r.keyForm } : r;
}
