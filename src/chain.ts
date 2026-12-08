// Chain layer: re-exports the published csd-* primitives and provides a `Chain`
// helper wired to a Compute Substrate node RPC (defaults to the public Cairn proxy
// at /api/rpc, so a dApp needs no local node).
//
// Everything here is browser-safe (the csd-* packages have zero node: imports).

export {
  CsdClient,
  rpcTxToTx,
  rpcHeaderToHeader,
  verifyInputValues,
} from "@inversealtruism/csd-client";
export type {
  ClientOptions,
  RpcTip,
  RpcBlock,
  RpcTxJson,
  RpcHeaderJson,
  RpcUtxo,
  RpcUtxos,
  RpcSubmit,
} from "@inversealtruism/csd-client";

// Transaction builders (build + sign send/propose/attest entirely client-side).
export {
  selectInputs,
  txSize,
  txToNodeJson,
  signTx,
  buildSend,
  buildSendVerified,
  buildPropose,
  buildAttest,
  buildProposeVerified,
  buildAttestVerified,
  curveSigner,
} from "@inversealtruism/csd-tx";
export type { Utxo, Selection, Signed, BuildResult, InputVerifier, SignWith, TxSigner } from "@inversealtruism/csd-tx";

// Codec: canonical content hashing, tx/header serialization, merkle proof verification.
export {
  payloadHash,
  canonicalJson,
  verifyContentBytes,
  txid,
  sighash,
  serialize,
  deserialize,
  strippedTx,
  merkleRoot,
  merkleBranch,
  verifyMerkleProof,
  headerHash,
  hb,
  hx,
  strip0x,
  sha256d,
} from "@inversealtruism/csd-codec";
export type { Tx, TxInput, TxOutput, App, BlockHeader } from "@inversealtruism/csd-codec";

// Crypto: keygen, address derivation, low-S signing/verification.
export {
  keygen,
  pubFromPriv,
  addrFromPriv,
  addrFromPub,
  hash160,
  isValidAddr,
  isValidPriv,
  signDigest,
  verifyDigest,
  randomNonce,
  ADDR_RE,
} from "@inversealtruism/csd-crypto";

// Light client: headers-first PoW/LWMA/chainwork verification + merkle inclusion.
export { LightClient, expectedBits, expectedBitsFromWindow } from "@inversealtruism/csd-light";
export type { VerifiedHeader, InclusionResult, ReorgResult, TrustLevel } from "@inversealtruism/csd-light";

import { CsdClient, verifyInputValues } from "@inversealtruism/csd-client";
import { LightClient } from "@inversealtruism/csd-light";
import { buildSendVerified, type Utxo, type BuildResult, type SignWith } from "@inversealtruism/csd-tx";
import { addrFromPriv, isValidAddr } from "@inversealtruism/csd-crypto";
import { PQ_HEIGHT, isPqHeight } from "@inversealtruism/csd-codec";
import type { RpcSubmit } from "@inversealtruism/csd-client";
import { CairnError, SubmitInFlightError } from "./errors.js";
import type { FetchLike } from "./http.js";
import { classifySubmit, type SubmitVerdict } from "./submit.js";

/** A caller's signer checked before any request: an object with a 20-byte `addr` and a `signInputs` function. */
function isTxSigner(s: unknown): boolean {
  if (typeof s !== "object" || s === null) return false;
  const { addr, signInputs } = s as { addr?: unknown; signInputs?: unknown };
  return typeof addr === "string" && isValidAddr(addr) && typeof signInputs === "function";
}

export { classifySubmit } from "./submit.js";
export type { SubmitOutcome, SubmitVerdict } from "./submit.js";

export interface ChainOptions {
  /** Node RPC base URL; defaults to the public Cairn proxy (no local node needed). */
  rpcUrl: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/**
 * Convenience handle over a CSD node RPC. `client` is the full typed RPC client;
 * `light()` lazily builds an unseeded light client over the same endpoint.
 */
export class Chain {
  readonly client: CsdClient;
  private readonly opts: ChainOptions;
  private _light: LightClient | null = null;

  constructor(opts: ChainOptions) {
    this.opts = opts;
    this.client = new CsdClient({ baseUrl: opts.rpcUrl, fetch: opts.fetch, timeoutMs: opts.timeoutMs });
  }

  /** Current chain tip ({ tip, height, chainwork }). */
  tip() {
    return this.client.tip();
  }

  /** Spendable UTXOs + confirmed balance for an address. */
  utxos(addr: string) {
    return this.client.utxos(addr);
  }

  /** Submit a signed transaction (node-shaped JSON from `signTx().nodeJson`). */
  submit(nodeJsonTx: unknown) {
    return this.client.submit(nodeJsonTx);
  }

  /**
   * Build + sign (+ optionally broadcast) a transfer with INPUT-VALUE VERIFICATION (the H2-safe send).
   * Fetches the signer's UTXOs, selects, then re-verifies each selected input's REAL value against the
   * chain (`verifyInputValues` recomputes each source tx's txid, so a lying RPC can't under-report) and
   * computes change from the VERIFIED total, closing the UTXO-VALUE-1 implicit-fee-burn. Fail-closed:
   * if any source can't be verified it signs nothing. Prefer this over the pure `buildSend`. Pass
   * `broadcast:false` to get the signed tx back without submitting. The submit's outcome is read by
   * `classifySubmit`: the node's `ok: true` resolves `ok: true`; the node's refusal resolves `ok: false` with
   * `submitResult`; HTTP 400, 413 or 429 throws a final `CairnError` with code `SUBMIT_REJECTED` (cairn-substrate.com
   * answers 400 and 429 before it forwards; behind a front that can answer them after forwarding, use
   * `broadcast: false`, `submit` and `classifySubmit` to keep the signed bytes). Every other outcome throws a `SubmitInFlightError` carrying the signed `txid` and
   * `nodeJson`: code `SUBMIT_DUPLICATE` when a node already holds these bytes, `SUBMIT_MAYBE_INFLIGHT` when no
   * verdict came (no answer, a timeout, a 5xx, another status, a 2xx body without the node's `ok`, the node's
   * "submit validation did not finish", whose check may have admitted the transaction). Check the
   * txid before resending, and resend that `nodeJson` with `submit` rather than a new send.
   *
   * Signs with `priv` or with `signer` (csd-tx's TxSigner, whose `addr` pays and takes the change), exactly one.
   * `height` is the block the transaction is built for and `pqHeight` H, the fork height (csd-codec `PQ_HEIGHT` when
   * omitted, null while unnamed). While H is null the send is as before and no tip is read; once H is named and no
   * `height` is given, the block after the node's tip, read beside the coins, under that block's rules (csd-tx).
   */
  async send(p: SignWith & { outputs: { to: string; value: number }[]; fee: number; maxFee?: number; broadcast?: boolean; height?: number; pqHeight?: number | null }): Promise<BuildResult & { submitResult?: RpcSubmit }> {
    const by: SignWith | null = p.priv !== undefined && p.signer === undefined ? { priv: p.priv }
      : p.signer !== undefined && p.priv === undefined ? { signer: p.signer } : null;
    if (!by) return { ok: false, error: "give priv or signer, exactly one of the two; nothing was signed" };
    if (by.priv === undefined && !isTxSigner(by.signer))
      return { ok: false, error: "signer must be a TxSigner with a 20-byte addr and signInputs; nothing was signed" };
    const h = p.pqHeight === undefined ? PQ_HEIGHT : p.pqHeight;
    if (!isPqHeight(h)) return { ok: false, error: "pqHeight must be a height above 0, or null while H is unnamed; nothing was signed" };
    const from = by.signer ? by.signer.addr : addrFromPriv(by.priv);
    const [u, height] = await Promise.all([
      this.client.utxos(from),
      p.height !== undefined || h === null ? p.height : this.client.tip().then((t) => t.height + 1),
    ]);
    const built = await buildSendVerified({
      outputs: p.outputs, fee: p.fee, utxos: u.utxos as Utxo[], ...by, maxFee: p.maxFee,
      verify: (inputs) => verifyInputValues(this.client, inputs),
      height, pqHeight: h,
    });
    if (!built.ok || p.broadcast === false) return built;
    let submitResult: RpcSubmit | undefined;
    let thrown: unknown;
    let v: SubmitVerdict;
    try {
      submitResult = await this.client.submit(built.nodeJson);
      v = classifySubmit({ answer: submitResult });
    } catch (e) {
      thrown = e;
      v = classifySubmit({ error: e });
    }
    switch (v.verdict) {
      case "accepted":
        return { ...built, ok: true, submitResult };
      case "rejected":
        // The node's {ok:false} comes at HTTP 200 with its txid populated: `ok` follows the node, not the build.
        if (submitResult) return { ...built, ok: false, submitResult };
        throw new CairnError(`the submit request was refused (${v.detail}), so nothing was broadcast; a 400 or 413 from a proxy is usually its request body cap (a transaction with many inputs), a 429 its rate limit`, { code: "SUBMIT_REJECTED", cause: thrown });
      case "duplicate":
        throw new SubmitInFlightError(`a node already holds ${built.txid} (${v.detail}); it is pending, so check it before sending again`, "SUBMIT_DUPLICATE", built.txid, thrown, built.nodeJson);
      case "inflight":
        throw new SubmitInFlightError(`the submit request failed after signing (${v.detail}); the node may have taken the transaction, so check ${built.txid} before sending again`, "SUBMIT_MAYBE_INFLIGHT", built.txid, thrown, built.nodeJson);
    }
  }

  /** A light client over the same RPC (built once, reused), with no checkpoint and no batch header provider: it proves
   *  nothing until seeded. The facade's seeded client backs `cairn.index.verifyInclusion` and `verifyOfferForFill`. */
  light(): LightClient {
    if (!this._light) {
      this._light = new LightClient({ client: this.client });
    }
    return this._light;
  }
}
