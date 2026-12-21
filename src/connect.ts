// Wallet connector: a thin, typed, documented wrapper over the Cairn Wallet's
// injected `window.cairn` provider. The contract is the wallet's docs/PROVIDER.md (error codes:
// WALLET-ERROR-CODES.md) in the cairn-wallet repo; this file is the SDK's typed mirror of it.
//
// SECURITY MODEL (mirrors how MetaMask actually works; see the wallet's boundary):
//   • connect()/getAddress() grant ADDRESS VISIBILITY. After the user approves an
//     origin once, the wallet may answer these silently (per-origin "connected sites").
//   • Every signing / fund-moving call (signIn, signInWithCsd, send, fillOffer, propose,
//     attest, sealClaim, revealClaim) ALWAYS opens the wallet's clear-signing approval
//     window, every time, regardless of connection state. Connection NEVER auto-approves
//     a signature.
// This module cannot weaken that: it only relays calls to the extension, which owns
// the keys and the approval flow. The private key is never exposed to the page.

import {
  CairnError,
  NotInstalledError,
  SubmitInFlightError,
  UnsupportedMethodError,
  mapProviderError,
  mapSubmitResultError,
  mapWriteProviderError,
} from "./errors.js";

// B7c (REBIND, cairn-sdk LOW): the default per-call provider timeout. GENEROUS (10 minutes) on purpose -
// write methods legitimately block on the user's clear-sign approval, so a short default would reject an
// in-flight approval the user is still reading, which is worse than the hung-provider bug it guards. 0
// disables it. Override per connection via `new WalletConnection(provider, { timeoutMs })`.
const DEFAULT_PROVIDER_TIMEOUT_MS = 10 * 60_000;

// The SIWC nonce rule of csd-siwc's buildSiwcMessage and of the wallet, which refuses a bad nonce with BAD_REQUEST
// before any window opens (wallet 0.3.3; older wallets check it only after approval). csd-siwc does not export it;
// test/connect.test.ts pins this copy against buildSiwcMessage.
const SIWC_NONCE_RE = /^[A-Za-z0-9]{8,}$/;

/** Result of `connect()` / `getAddress()`. */
export interface ConnectResult {
  addr: string;
}

/** Generic on-chain submit result returned by signing methods (shape from the node/proxy). */
export interface TxResult {
  ok?: boolean;
  txid?: string;
  [k: string]: unknown;
}

/** Sign-in (passwordless auth) result: a signature over a login nonce, never a tx sighash. */
export interface SignInResult {
  addr?: string;
  pub33?: string;
  sig64?: string;
  nonce?: string;
  [k: string]: unknown;
}

/** Low-level Propose params (matches the wallet exactly). `payloadHash` is csd-codec `payloadHash` of your content. */
export interface ProposeParams {
  domain: string;
  payloadHash: string;
  uri: string;
  expiresEpoch: number;
  /** Base units. Omitted: the wallet signs its Propose fee floor, the fee its approval window shows. */
  fee?: number;
  /** CSD outputs paid in the same transaction (base units); the approval window lists them. */
  outputs?: { to: string; value: number }[];
}

/** Attest (support) params. */
export interface AttestParams {
  proposalId: string;
  score: number;
  confidence: number;
  /** Base units. Omitted: the wallet signs its Attest fee floor, the fee its approval window shows. */
  fee?: number;
}

/** Plain CSD transfer. The wallet always selects its own inputs and returns change to itself. */
export type SendParams =
  | { to: string; amount: number; fee?: number }
  | { outputs: { to: string; value: number }[]; fee?: number };

/** Commit-reveal sealed claim. The salt is generated inside the wallet and never leaves it. */
export interface SealClaimParams {
  domain?: string;
  claim: string;
  fee?: number;
}

/**
 * CairnX fill: an Attest plus the caller-supplied payment `outputs` in ONE tx, so the payment and the fill record
 * land together. CairnX then decides delivery; if it refuses the fill, the payment is not returned. This SDK does
 * NOT verify that `outputs` pay the offer's true on-chain recipient: the payment legs are RESOLVER-TRUSTED unless
 * the caller independently SPV-corroborates the offer. A lying/MITM'd resolver can return a wrong payment target,
 * so a dApp settling real value MUST merkle-prove the offer and derive the recipient from its on-chain author
 * before building `outputs`. Payment-grade offer verification is the wallet's on-device fill-SPV path (F13;
 * added in cairn-wallet 0.2.60, which binds the fill payment/rebate/fee legs to the merkle-proven offer; see
 * docs/SDK-GUIDE.md verifies-vs-trusts). The SDK's SPV pre-verify SHIPPED: call `preverifyOffer` or
 * `cairn.verifyOfferForFill(offerId, servedOffer, { pay })` before building `outputs`.
 */
export interface FillParams {
  proposalId: string;
  outputs: { to: string; value: number }[];
  score?: number;
  confidence?: number;
  fee?: number;
}

/**
 * Audience-bound "Sign in with CSD" (SIWC) params: the secure third-party login. The wallet binds
 * the REAL requesting origin as the message `domain` (from the unforgeable sender.origin, NEVER this
 * field) plus your server `nonce`, chain id, and a validity window, and returns only the signed
 * artifact. The relying party MUST verify it server-side (see below).
 */
export interface SiwcParams {
  /** Server-issued, single-use, at least 8 ASCII letters and digits and nothing else (use `generateNonce()` from
   *  @inversealtruism/csd-siwc). Another shape is refused before the wallet is asked. */
  nonce: string;
  /** Optional one-line human statement shown in the wallet (no newline). */
  statement?: string;
  /** Subject URI; defaults to the origin root. If given, MUST be on the requesting site. */
  uri?: string;
  /** Validity window in seconds (wallet clamps 60..3600, default 600). */
  expirationSecs?: number;
  notBeforeSecs?: number;
  requestId?: string;
  resources?: string[];
  /** Optional cross-check only: if set it MUST equal the requesting origin's host, else refused. */
  domain?: string;
  /** Set when your server verifies with `verifySiwcWithKeyRecord`: the wallet may then answer in the new form
   *  (`pub32`, `sig`). Without it the wallet answers in the old form, and refuses an account that holds only its new
   *  key with `SITE_NOT_UPGRADED`. A wallet that predates it ignores it and answers in the old form. */
  newKey?: boolean;
}

/**
 * SIWC result: the signed artifact, in one of the two forms. The old form is `pub33` + `sig64` (the account's curve
 * key); the new form, which a wallet sends only to a page that asked with `newKey: true`, is `pub32` + `sig` (the
 * account's SLH-DSA key over the same message). VERIFY SERVER-SIDE with `verifySiwcWithKeyRecord` from
 * `@inversealtruism/csd-siwc`, which takes either form, then issue your OWN session; the signature is
 * proof-of-control, NEVER a bearer token. The server pattern:
 *   1. read the account's key record that counts from your indexer (`commitment`, null when it has none), the next
 *      block's height and H, the fork height;
 *   2. `verifySiwcWithKeyRecord({ message, pub33, sig64, pub32, sig }, { domain, nonce, chainId, key: { address:
 *      account, commitment }, chain: { nextHeight, pqHeight }, verifySlh })`, with csd-slh `verifySignInDigest` as
 *      `verifySlh`. From H only the key that counts signs in (reason `old-key-after-fork`);
 *   3. if the key record cannot be read, ask for another try, whichever form came: a server that takes the old form
 *      unread takes the old key of an upgraded address whenever its read fails, and a caller can make a read fail.
 * Never store or log the public key.
 */
export type SiwcResult = {
  account: string;
  /** The exact canonical SIWC message that was signed (verify the signature over this). */
  message: string;
  /** CAIP-2 chain id the sign-in is bound to. */
  chainId: string;
} & (
  | { pub33: string; sig64: string; pub32?: never; sig?: never }
  | { pub32: string; sig: string; pub33?: never; sig64?: never }
);

/** Wallet feature/capability descriptor (feature-detection; older wallets may not expose it). */
export interface WalletCapabilities {
  version: string;
  /** SIWC byte-contract version, e.g. "1", when audience-bound sign-in is supported. */
  siwc?: string;
  /** True when the wallet answers `signInWithCsd({ newKey: true })` in the new form; absent on older wallets. */
  siwcNewKey?: boolean;
  methods?: string[];
  [k: string]: unknown;
}

/** An EIP-2255-style per-origin permission grant. */
export interface WalletPermission {
  invoker: string;     // the origin the grant belongs to
  accounts: string[];  // accounts this origin is permitted to see
  grantedAt: number;   // ms epoch
}

/** The raw provider object the extension injects at `window.cairn`. */
export interface CairnProvider {
  isCairn: true;
  version: string;
  connect(): Promise<ProviderReply<ConnectResult>>;
  getAddress(): Promise<ProviderReply<ConnectResult>>;
  /** @deprecated First-party-only legacy login. Third parties MUST use `signInWithCsd`. */
  signIn(): Promise<ProviderReply<SignInResult>>;
  /** Audience-bound "Sign in with CSD": the secure third-party login. */
  signInWithCsd(p: SiwcParams): Promise<ProviderReply<SiwcResult>>;
  propose(p: ProposeParams): Promise<ProviderReply<TxResult>>;
  attest(p: AttestParams): Promise<ProviderReply<TxResult>>;
  send(p: SendParams): Promise<ProviderReply<TxResult>>;
  fillOffer(p: FillParams): Promise<ProviderReply<TxResult>>;
  sealClaim(p: SealClaimParams): Promise<ProviderReply<TxResult>>;
  revealClaim(txid: string): Promise<ProviderReply<TxResult>>;
  /** Feature/capability detection (optional; absent on older wallets). */
  getCapabilities?(): Promise<WalletCapabilities>;
  /** EIP-2255-style per-origin permissions (optional; absent on older wallets). */
  getPermissions?(): Promise<ProviderReply<WalletPermission[]>>;
  requestPermissions?(): Promise<ProviderReply<WalletPermission[]>>;
  revokePermissions?(): Promise<ProviderReply<{ revoked: boolean }>>;
  /** Event subscription (accountsChanged / disconnect) (optional; absent on older wallets). */
  on?(event: string, handler: (data: unknown) => void): void;
  removeListener?(event: string, handler: (data: unknown) => void): void;
}

/** Every provider call resolves to this discriminated reply (never rejects). */
export type ProviderReply<T> = { ok: true; result: T } | { ok: false; error: string; code?: string; reason?: string };

declare global {
  interface Window {
    cairn?: CairnProvider;
  }
}

export interface DetectOptions {
  /** How long to wait for the provider to announce itself (ms, default 3000). */
  timeoutMs?: number;
}

/**
 * Resolve `window.cairn`, waiting for the wallet's `cairn#initialized` event if the
 * content script hasn't injected yet. Throws `NotInstalledError` on timeout or
 * outside a browser.
 */
/** EIP-6963-style announced wallet info (Cairn's own `csd:` discovery namespace). */
export interface ProviderInfo {
  uuid: string;
  name: string;
  icon: string; // data: URI
  rdns: string; // reverse-DNS id, e.g. "com.cairn-substrate.wallet"
}
/** A discovered provider + its display info. */
export interface ProviderDetail {
  info: ProviderInfo;
  provider: CairnProvider;
}

/**
 * Enumerate all wallets that announce via the `csd:` discovery handshake (EIP-6963 analog), for a
 * multi-wallet picker. Resolves with everything announced within `timeoutMs` (default 1000ms).
 */
export function discoverProviders(opts: DetectOptions = {}): Promise<ProviderDetail[]> {
  const timeoutMs = opts.timeoutMs ?? 1000;
  return new Promise((resolve) => {
    if (typeof window === "undefined") { resolve([]); return; }
    const found = new Map<string, ProviderDetail>();
    const onAnnounce = (ev: any) => {
      const d = ev?.detail;
      if (d?.info?.uuid && d?.provider?.isCairn) found.set(d.info.uuid, d as ProviderDetail);
    };
    window.addEventListener("csd:announceProvider", onAnnounce as EventListener);
    window.dispatchEvent(new CustomEvent("csd:requestProvider"));
    setTimeout(() => { window.removeEventListener("csd:announceProvider", onAnnounce as EventListener); resolve([...found.values()]); }, timeoutMs);
  });
}

/**
 * Resolve `window.cairn`, via three paths that race: an immediate global, the legacy
 * `cairn#initialized` event, or the `csd:announceProvider` discovery handshake (we dispatch
 * `csd:requestProvider`). Throws `NotInstalledError` on timeout or outside a browser.
 */
export function detectProvider(opts: DetectOptions = {}): Promise<CairnProvider> {
  const timeoutMs = opts.timeoutMs ?? 3000;
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new NotInstalledError("Not running in a browser: `window.cairn` is unavailable."));
      return;
    }
    let done = false;
    const finish = (p: CairnProvider) => { if (done) return; done = true; cleanup(); resolve(p); };
    const onInit = () => { if (!done && window.cairn?.isCairn) finish(window.cairn); };
    const onAnnounce = (ev: any) => { const p = ev?.detail?.provider; if (p?.isCairn) finish(p); };
    const timer = setTimeout(() => { if (done) return; done = true; cleanup(); reject(new NotInstalledError()); }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("cairn#initialized", onInit);
      window.removeEventListener("csd:announceProvider", onAnnounce as EventListener);
    };
    window.addEventListener("cairn#initialized", onInit);
    window.addEventListener("csd:announceProvider", onAnnounce as EventListener);
    if (window.cairn?.isCairn) { finish(window.cairn); return; }
    window.dispatchEvent(new CustomEvent("csd:requestProvider")); // ask any installed wallet to announce
    onInit(); // race: the global/event may already be present
  });
}

/**
 * True if the Cairn Wallet's provider is on the page right now; it never waits. The wallet injects after the
 * page's startup (it was absent at DOMContentLoaded and present at `load` in Chromium), so a startup call reads
 * false for a user who has the wallet. Decide "not installed" with `detectProvider()` or `getWallet()`, which
 * wait for the wallet's announcement (3 s by default).
 */
export function isInstalled(): boolean {
  return typeof window !== "undefined" && !!window.cairn?.isCairn;
}

/** Unwrap a provider reply, throwing a typed error on `{ ok:false }`. */
function unwrap<T>(reply: ProviderReply<T>): T {
  if (reply && reply.ok) return reply.result;
  throw mapProviderError(reply?.error ?? "Unknown wallet error", reply?.code, reply?.reason);
}

/**
 * Unwrap a WRITE (tx) reply. Two layers refuse here (F14):
 *   1. the OUTER envelope (`{ ok:false }`: user rejection, wallet locked, unsupported) via mapWriteProviderError,
 *      which classifies as `unwrap` does except that `WALLET_UNAVAILABLE` is maybe-sent, and
 *   2. the NESTED `SubmitResult` (`result.ok === false`): a fund-safety / validation refusal the wallet
 *      returns INSIDE an outer-ok reply. Left un-inspected this RESOLVES with `{ ok:false, txid:undefined }`,
 *      so a dApp doing `const { txid } = await fillOffer(...); markPaid(txid)` would mark a REFUSED fill paid.
 * We THROW a typed `CairnError` (matching the outer-ok unwrap, which also throws) built from the nested `code`
 * so the refusal cannot masquerade as success. Only an EXPLICIT `ok === false` throws; an honest
 * `{ ok:true, txid }` (or a legacy result with no `ok` field) resolves normally.
 */
function unwrapWrite(reply: ProviderReply<TxResult>): TxResult {
  if (!reply || !reply.ok) throw mapWriteProviderError(reply?.error ?? "Unknown wallet error", reply?.code);
  const result = reply.result;
  if (result && typeof result === "object" && (result as TxResult).ok === false) {
    throw mapSubmitResultError(result as TxResult);
  }
  return result;
}

/**
 * High-level, typed wallet handle. Construct via `connect()` or `new WalletConnection(provider)`.
 * Methods throw `UserRejectedError` / `WalletLockedError` / `UnsupportedMethodError` on failure.
 *
 * Note (typed-error contract): the genuine Cairn Wallet always RESOLVES a `{ok,result|error}` reply, so a
 * failure is mapped to a typed `CairnError` via `unwrap`. A non-conformant or SPOOFED provider that instead
 * REJECTS its promise will surface that raw rejection un-mapped (it bypasses `unwrap`), so a dApp's
 * `catch (e) { errorCode(e) }` may see `UNKNOWN` from such a provider. The real auth boundary is server-side
 * SIWC verification, never a client-side error code.
 */
export class WalletConnection {
  readonly provider: CairnProvider;
  private _addr: string | null = null;
  /** B7c: per-call provider timeout (ms). GENEROUS by default so it never rejects an in-flight human
   *  approval; 0 disables it. Every provider call (writes especially) races against it. */
  private readonly _timeoutMs: number;

  constructor(provider: CairnProvider, opts: { timeoutMs?: number } = {}) {
    this.provider = provider;
    this._timeoutMs = opts.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  }

  // B7c: race a provider call against the per-call timeout. On timeout, throw a fail-closed error
  // (retryable:false). A write's request stays open in the wallet and may still be approved and sent, so its
  // timeout is a maybe-sent SubmitInFlightError (WALLET_TIMEOUT, no txid); while that request stays open, a resend
  // opens a second one, and approving both sends twice. The genuine wallet resolves quickly
  // once the user acts; this only fires on a truly hung/absent response.
  private call<T>(op: () => Promise<T> | T, label: string, write = false): Promise<T> {
    const ms = this._timeoutMs;
    // MF-15: a synchronously-throwing (non-conformant/spoofed) provider must REJECT, never escape the
    // documented promise contract as a sync throw.
    const invoke = () => new Promise<T>((resolve) => { resolve(op()); });
    if (!Number.isFinite(ms) || ms <= 0) return invoke();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(write
        ? new SubmitInFlightError(`the wallet did not respond to ${label} within ${ms}ms; the request may still be open in the wallet and be sent if approved, so reject it in the wallet and check the chain before sending it again`, "WALLET_TIMEOUT")
        : new CairnError(`the wallet did not respond to ${label} within ${ms}ms`, { retryable: false })), ms);
    });
    return Promise.race([invoke(), timeout]).finally(() => clearTimeout(timer)) as Promise<T>;
  }

  /** The wallet's version string (e.g. "0.2.x"). */
  get version(): string {
    return this.provider.version;
  }

  /** The connected address, if `connect()`/`getAddress()` has resolved. */
  get address(): string | null {
    return this._addr;
  }

  /** Request connection. First time per origin prompts the user; afterwards may be silent. */
  async connect(): Promise<string> {
    const { addr } = unwrap(await this.call(() => this.provider.connect(), "connect"));
    this._addr = addr;
    return addr;
  }

  /** Get the connected address (does not force a new connection prompt if already consented). */
  async getAddress(): Promise<string> {
    const { addr } = unwrap(await this.call(() => this.provider.getAddress(), "getAddress"));
    this._addr = addr;
    return addr;
  }

  /**
   * @deprecated First-party-only legacy login (it authenticates against the wallet's own configured
   * server and is rejected from third-party origins). Use {@link signInWithCsd} for any site.
   * Passwordless sign-in: a signature over a login nonce (always prompts; structurally cannot sign a tx).
   */
  signIn(): Promise<SignInResult> {
    if (typeof this.provider.signIn !== "function") {
      return Promise.reject(new UnsupportedMethodError("this wallet does not expose signIn()"));
    }
    return this.call(() => this.provider.signIn!(), "signIn").then(unwrap);
  }

  /**
   * Audience-bound "Sign in with CSD" (SIWC): the secure, replay-resistant third-party login.
   * The wallet binds the REAL requesting origin + your single-use server `nonce` into the signed
   * message and returns the artifact; it never mints a session. VERIFY the result SERVER-SIDE with
   * `verifySiwcWithKeyRecord` from `@inversealtruism/csd-siwc` (see {@link SiwcResult}), then issue your OWN
   * session. The signature is proof-of-control, NOT a bearer token. Always prompts. Pass `newKey: true` once your
   * server takes the new form; `getCapabilities().siwcNewKey` says whether the wallet can send it.
   */
  signInWithCsd(params: SiwcParams): Promise<SiwcResult> {
    if (!params || typeof params.nonce !== "string" || !SIWC_NONCE_RE.test(params.nonce)) {
      return Promise.reject(new CairnError("signInWithCsd requires a server-issued { nonce } of at least 8 ASCII letters and digits, nothing else (a UUID's hyphens are refused); generateNonce() from @inversealtruism/csd-siwc makes one", { code: "BAD_REQUEST" }));
    }
    if (typeof this.provider.signInWithCsd !== "function") {
      return Promise.reject(new UnsupportedMethodError("this wallet predates Sign-in-with-CSD; ask the user to update the Cairn Wallet"));
    }
    return this.call(() => this.provider.signInWithCsd!(params), "signInWithCsd").then(unwrap);
  }

  /** True if this wallet supports audience-bound SIWC (safe to call `signInWithCsd`). */
  get supportsSiwc(): boolean {
    return typeof this.provider.signInWithCsd === "function";
  }

  /** Feature/capability detection. Returns null if the wallet predates `getCapabilities`. */
  async getCapabilities(): Promise<WalletCapabilities | null> {
    if (typeof this.provider.getCapabilities !== "function") return null;
    try { return await this.call(() => this.provider.getCapabilities!(), "getCapabilities"); } catch { return null; }
  }

  /**
   * CairnX fill: pay + attest in ONE tx; if CairnX refuses the fill, the payment is not returned. Always prompts
   * with clear-signing. The payment recipient in `params.outputs` is RESOLVER-TRUSTED here: this SDK does NOT
   * SPV-verify it, so a lying resolver can redirect the payment. A dApp settling real value MUST corroborate
   * the offer on-chain before building `outputs` (F13). The wallet's own fill-SPV boundary (cairn-wallet
   * 0.2.60+, which binds payment/rebate/fee to the merkle-proven offer) is the payment-grade check; see FillParams.
   */
  fillOffer(params: FillParams): Promise<TxResult> {
    if (typeof this.provider.fillOffer !== "function") {
      return Promise.reject(new UnsupportedMethodError("this wallet predates fillOffer(); ask the user to update the Cairn Wallet"));
    }
    this.adviseFillSpvCapability();
    return this.call(() => this.provider.fillOffer!(params), "fillOffer", true).then(unwrapWrite);
  }

  // P75-5 MF-10: ONE capability advisory per connection. The wallet's on-device fill-SPV (0.2.60+) is the
  // payment-grade fill boundary; when the provider SELF-REPORTS an older version, warn the integrator once
  // and STILL RELAY. WARN, NEVER BLOCK: a hard version gate would decline honest fills (version strings are
  // spoofable and unparseable forks exist), and the wallet itself is the enforcement point. Reads only the
  // sync `provider.version`; never an awaited getCapabilities() round-trip on the fill hot path. An
  // unparseable version never warns (no false alarms).
  private _fillSpvAdvised = false;
  private adviseFillSpvCapability(): void {
    if (this._fillSpvAdvised) return;
    this._fillSpvAdvised = true;
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(this.provider?.version ?? ""));
    if (!m) return;
    const below = Number(m[1]) === 0 && (Number(m[2]) < 2 || (Number(m[2]) === 2 && Number(m[3]) < 60));
    if (below) console.warn(`[cairn-sdk] this Cairn Wallet (v${m[0]}) predates the on-device fill-SPV boundary (cairn-wallet 0.2.60+). The fill proceeds; suggest a wallet update for payment-grade offer verification.`);
  }

  /** This origin's current permission grant (EIP-2255-style). Silent; [] if none / unsupported. */
  async getPermissions(): Promise<WalletPermission[]> {
    if (typeof this.provider.getPermissions !== "function") return [];
    return unwrap(await this.call(() => this.provider.getPermissions!(), "getPermissions"));
  }

  /** Explicitly request permission to see the address (prompts, like connect). */
  requestPermissions(): Promise<WalletPermission[]> {
    if (typeof this.provider.requestPermissions !== "function") {
      return Promise.reject(new UnsupportedMethodError("this wallet predates requestPermissions; use connect()"));
    }
    return this.call(() => this.provider.requestPermissions!(), "requestPermissions").then(unwrap);
  }

  /** Revoke THIS origin's own access (silent). Returns { revoked }. Safe no-op on older wallets. */
  async revokePermissions(): Promise<{ revoked: boolean }> {
    if (typeof this.provider.revokePermissions !== "function") return { revoked: false };
    return unwrap(await this.call(() => this.provider.revokePermissions!(), "revokePermissions"));
  }

  /**
   * Subscribe to provider events. `accountsChanged` fires with `[]` when this site loses access
   * (wallet lock / account switch / revoke); re-call connect() to (re)share; `disconnect` likewise.
   * No-op if the wallet predates events. Use the SAME handler reference with off() to unsubscribe.
   */
  on(event: "accountsChanged" | "disconnect" | (string & {}), handler: (data: any) => void): void {
    this.provider.on?.(event, handler);
  }

  /** Remove a previously-added event handler (must be the same reference passed to on()). */
  off(event: string, handler: (data: any) => void): void {
    this.provider.removeListener?.(event, handler);
  }

  /** Send CSD (always prompts with clear-signing; wallet picks inputs + returns change to itself). */
  send(params: SendParams): Promise<TxResult> {
    return this.call(() => this.provider.send(params), "send", true).then(unwrapWrite);
  }

  /** Low-level Propose (always prompts). The caller computes the payload hash, uri and expiry epoch. */
  propose(params: ProposeParams): Promise<TxResult> {
    return this.call(() => this.provider.propose(params), "propose", true).then(unwrapWrite);
  }

  /** Attest/support a proposal (always prompts). */
  attest(params: AttestParams): Promise<TxResult> {
    return this.call(() => this.provider.attest(params), "attest", true).then(unwrapWrite);
  }

  /** Seal a commit-reveal claim (always prompts; salt stays inside the wallet). */
  sealClaim(params: SealClaimParams): Promise<TxResult> {
    return this.call(() => this.provider.sealClaim(params), "sealClaim", true).then(unwrapWrite);
  }

  /** Reveal a previously sealed claim by its sealing txid (always prompts). */
  revealClaim(txid: string): Promise<TxResult> {
    if (typeof txid !== "string" || !txid) {
      return Promise.reject(new CairnError("revealClaim requires the sealing txid, a non-empty string", { code: "BAD_REQUEST" }));
    }
    return this.call(() => this.provider.revealClaim(txid), "revealClaim", true).then(unwrapWrite);
  }
}

/** Detect the wallet and return a ready `WalletConnection` (does not auto-call connect()). */
export async function getWallet(opts: DetectOptions = {}): Promise<WalletConnection> {
  return new WalletConnection(await detectProvider(opts));
}

/** Detect + connect in one step; resolves to the connected address. */
export async function connect(opts: DetectOptions = {}): Promise<{ wallet: WalletConnection; address: string }> {
  const wallet = await getWallet(opts);
  const address = await wallet.connect();
  return { wallet, address };
}
