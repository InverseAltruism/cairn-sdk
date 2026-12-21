// "Sign in with CSD" (SIWC): end-to-end reference for third-party sites.
//
// SIWC is audience-bound, replay-resistant wallet auth (CAIP-122 / EIP-4361 style). The wallet binds
// the REAL requesting origin + your single-use server nonce into the signed message and returns ONLY
// the signed artifact. You verify it SERVER-SIDE and then issue your OWN session; the signature is
// proof-of-control, NEVER a bearer token. A signature made for another site (or reused) is rejected.
//
// Two halves below: CLIENT (browser, Cairn Wallet installed) and SERVER (your Node backend).
// Install: client → @inversealtruism/cairn-sdk ; server → @inversealtruism/csd-siwc, @inversealtruism/csd-slh and
// @inversealtruism/csd-codec (the version csd-siwc depends on), with ./relying-party.mjs (the copy of csd-siwc's
// example) beside this file.

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT (browser)
// ─────────────────────────────────────────────────────────────────────────────
import { getWallet, errorCode } from "@inversealtruism/cairn-sdk";

export async function signIn() {
  // 1) Ask YOUR server for a fresh single-use nonce (bound to the browser session).
  const { nonce } = await fetch("/auth/siwc/nonce", { method: "POST" }).then((r) => r.json());

  // 2) Have the wallet sign an audience-bound message. `domain` is taken from the REAL page origin by
  //    the wallet (you cannot spoof it); you only supply the server nonce + an optional statement.
  const wallet = await getWallet();
  let signed;
  try {
    // newKey: your server takes both forms (below), so an upgraded account signs in with its new key.
    signed = await wallet.signInWithCsd({ nonce, statement: "Sign in to Acme", newKey: true });
  } catch (e) {
    if (errorCode(e) === "USER_REJECTED") return null;       // user closed the prompt
    if (errorCode(e) === "UNSUPPORTED_METHOD") throw new Error("Please update the Cairn Wallet.");
    if (errorCode(e) === "BAD_REQUEST") throw new Error("The sign-in nonce from the server is malformed (see generateNonce()).");
    throw e;
  }

  // 3) POST the artifact to YOUR server, which verifies it and starts a session cookie.
  const res = await fetch("/auth/siwc/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // One of the two forms: pub33 + sig64 (the old key) or pub32 + sig (the new key).
    body: JSON.stringify({ message: signed.message, sig64: signed.sig64, pub33: signed.pub33, pub32: signed.pub32, sig: signed.sig }),
  });
  return res.json(); // { ok, account }; your server set the session cookie
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER (your Node backend, e.g. Express): verify + own-session pattern
// ─────────────────────────────────────────────────────────────────────────────
import { parseSiwcMessage, generateNonce } from "@inversealtruism/csd-siwc";
import { verifySignInDigest } from "@inversealtruism/csd-slh";
import { verifySignIn } from "./relying-party.mjs";

const MY_DOMAIN = "acme.example";          // YOUR site's origin authority (host[:port]).
const INDEXER_URL = "https://cairn-substrate.com/explorer/api"; // a csd-indexer API: GET /key/<address>
const nonces = new Map();                  // nonce -> expiry (use Redis in production).

export function mountSiwc(app, indexerUrl = INDEXER_URL) {
  app.post("/auth/siwc/nonce", (_req, res) => {
    const nonce = generateNonce();         // 128-bit, single-use
    nonces.set(nonce, Date.now() + 5 * 60_000);
    res.json({ nonce });                   // bind to the browser session (cookie) in production
  });

  app.post("/auth/siwc/verify", async (req, res) => {
    const { message, sig64, pub33, pub32, sig } = req.body ?? {};
    if (!message || !((sig64 && pub33) || (pub32 && sig))) return res.status(400).json({ ok: false, error: "missing fields" });

    // Recover the nonce from the signed message, then check it's one WE issued and not yet used.
    const parsed = parseSiwcMessage(String(message));
    if (!parsed) return res.status(400).json({ ok: false, error: "malformed message" });
    const exp = nonces.get(parsed.nonce);
    if (!exp) return res.status(401).json({ ok: false, error: "unknown nonce" });
    nonces.delete(parsed.nonce);           // single-use: consumed before the await below, so a second request with it finds none
    if (exp < Date.now()) return res.status(401).json({ ok: false, error: "nonce expired" });

    // Full verification: domain==OUR origin, chain, nonce, time window, signature, and the key against the account's
    // key record: from H only the key that counts signs in. An indexer whose tip lags the chain is taken at its word;
    // the answer carries no time. If the key record cannot be read, ask for another try, whichever form came: a server
    // that takes the old form unread takes the old key of an upgraded address whenever its read fails, and a caller
    // can make a read fail.
    const v = await verifySignIn({ message, sig64, pub33, pub32, sig },
      { domain: MY_DOMAIN, nonce: parsed.nonce, indexerUrl, verifySlh: verifySignInDigest });
    if (!v.ok) return res.status(v.retry ? 503 : 401).json({ ok: false, error: v.reason });

    // Issue YOUR OWN session here (rotate id; HttpOnly+Secure+SameSite cookie; idle+absolute timeout).
    // The SIWC signature is the proof-of-control EVENT; do not store/reuse it as a credential.
    res.json({ ok: true, account: v.account });  // v.keyForm: "old" or "new"; old-key sessions end at H
  });
}
// cairn's own /auth/v2 (cairn/src/lib/auth.ts verifySiwcLogin) is the canonical reference implementation.
