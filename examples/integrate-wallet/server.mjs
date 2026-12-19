// The relying-party half of the integration sample: serves the page and verifies "Sign in with CSD".
//   node examples/integrate-wallet/server.mjs        (after `pnpm build:example`; PORT, SIWC_DOMAIN and INDEXER_URL optional)
// The nonce is single-use and bound to the browser that asked for it; the signature proves control of the account
// once, and the server then issues its own session cookie. The signature is never a credential. Both sign-in forms
// are checked against the account's key record (../relying-party.mjs), so from H only the key that counts signs in.
// An indexer whose tip lags the chain is taken at its word; the answer carries no time. If the key record cannot be
// read, ask for another try, whichever form came: a server that takes the old form unread takes the old key of an
// upgraded address whenever its read fails, and a caller can make a read fail.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { generateNonce, parseSiwcMessage } from "@inversealtruism/csd-siwc";
import { verifySignInDigest } from "@inversealtruism/csd-slh";
import { verifySignIn } from "../relying-party.mjs";

const HOST = "127.0.0.1"; // the wallet injects on http only for localhost and 127.0.0.1; anything else needs https
const PORT = Number(process.env.PORT ?? 4173);
/** @type {Record<string, { file: string, type: string } | undefined>} */
const FILES = { "/": { file: "index.html", type: "text/html; charset=utf-8" }, "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" } };
const NONCE_TTL_MS = 5 * 60_000;
const SESSION_TTL_MS = 30 * 60_000;
let siwcDomain = process.env.SIWC_DOMAIN ?? ""; // host[:port] the page is served from; set after listen otherwise
// A csd-indexer's API (GET /key/<address>); the default is the hosted one behind cairn-substrate.com.
const INDEXER_URL = process.env.INDEXER_URL ?? "https://cairn-substrate.com/explorer/api";

// Both Maps live in this process and are never swept: a real deployment needs a shared store with expiry (Redis).
/** @type {Map<string, { exp: number, browser: string }>} nonce -> expiry and the pre-login cookie it was issued to */
const nonces = new Map();
/** @type {Map<string, { account: string, exp: number }>} session id -> account */
const sessions = new Map();

/** @param {import("node:http").IncomingMessage} req @param {string} name */
const cookie = (req, name) => (req.headers.cookie ?? "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1] ?? "";
/** @param {import("node:http").ServerResponse} res @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
};
// Add `; Secure` to both cookies when the site is served over https (every deployment but this loopback sample).
const COOKIE_FLAGS = "HttpOnly; SameSite=Strict; Path=/";

/** @param {import("node:http").IncomingMessage} req @returns {Promise<Record<string, unknown>>} */
const readJson = (req) => new Promise((resolve, reject) => {
  /** @type {Buffer[]} */ const chunks = [];
  let size = 0;
  req.on("data", (c) => { size += c.length; if (size > 16_384) { reject(new Error("body too large")); req.destroy(); } else chunks.push(c); });
  req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); } });
  req.on("error", reject);
});

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  try {
    if (req.method === "POST" && path === "/auth/siwc/nonce") {
      const browser = cookie(req, "pre") || randomBytes(16).toString("hex");
      const nonce = generateNonce();
      nonces.set(nonce, { exp: Date.now() + NONCE_TTL_MS, browser });
      return json(res, 200, { nonce }, { "set-cookie": `pre=${browser}; ${COOKIE_FLAGS}` });
    }
    if (req.method === "POST" && path === "/auth/siwc/verify") {
      const { message, sig64, pub33, pub32, sig } = await readJson(req);
      const str = (/** @type {unknown} */ v) => (typeof v === "string" ? v : undefined);
      const oldForm = typeof sig64 === "string" && typeof pub33 === "string", newForm = typeof pub32 === "string" && typeof sig === "string";
      if (typeof message !== "string" || !(oldForm || newForm)) return json(res, 400, { ok: false, error: "missing fields" });
      const parsed = parseSiwcMessage(message);
      if (!parsed) return json(res, 400, { ok: false, error: "malformed message" });
      // Look the nonce up in this server's own store first: the verifier only compares the message with what it is
      // given, so passing it the nonce read from the message alone would accept a replay.
      const issued = nonces.get(parsed.nonce);
      if (!issued) return json(res, 401, { ok: false, error: "unknown or used nonce" });
      nonces.delete(parsed.nonce);
      if (issued.exp < Date.now()) return json(res, 401, { ok: false, error: "nonce expired" });
      if (issued.browser !== cookie(req, "pre")) return json(res, 401, { ok: false, error: "nonce issued to another browser" });
      const v = await verifySignIn({ message, sig64: str(sig64), pub33: str(pub33), pub32: str(pub32), sig: str(sig) },
        { domain: siwcDomain, nonce: parsed.nonce, indexerUrl: INDEXER_URL, verifySlh: verifySignInDigest });
      // A sign-in of either form whose key record did not read: the nonce is spent, so the page asks for a fresh one.
      if (!v.ok) return json(res, v.retry ? 503 : 401, { ok: false, error: v.reason, ...(v.retry ? { retry: true } : {}) });
      const sid = randomBytes(24).toString("hex");
      sessions.set(sid, { account: v.account, exp: Date.now() + SESSION_TTL_MS });
      return json(res, 200, { ok: true, account: v.account }, { "set-cookie": `sid=${sid}; ${COOKIE_FLAGS}; Max-Age=${SESSION_TTL_MS / 1000}` });
    }
    if (req.method === "GET" && path === "/auth/me") {
      const s = sessions.get(cookie(req, "sid"));
      if (!s || s.exp < Date.now()) return json(res, 401, { ok: false });
      return json(res, 200, { ok: true, account: s.account });
    }
    const served = req.method === "GET" ? FILES[path] : undefined;
    if (!served) return json(res, 404, { ok: false, error: "not found" });
    const body = await readFile(fileURLToPath(new URL(served.file, import.meta.url)));
    res.writeHead(200, { "content-type": served.type, "cache-control": "no-store" });
    res.end(body);
  } catch (e) {
    json(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, HOST, () => {
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : PORT;
  if (!siwcDomain) siwcDomain = `${HOST}:${port}`;
  console.log(`listening on http://${HOST}:${port}/ (SIWC domain ${siwcDomain})`);
});
