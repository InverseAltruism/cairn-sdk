// What one submit of a signed transaction tells its sender. Chain.send and examples/node-signer.mjs both decide
// with classifySubmit; a signer that keeps the signed bytes reads the verdict the same way.

/** What a submit attempt produced, exactly one of: the parsed 2xx body (not a fetch `Response`), or what it threw
 *  (csd-client's error, an `HttpError`, a fetch `TypeError`, a timeout). */
export type SubmitOutcome = { answer: unknown } | { error: unknown };

/**
 * - `accepted`: the node answered `ok: true`.
 * - `duplicate`: the node answered that it already holds these bytes ("already present", or the code `duplicate`
 *   with any other text but "submit validation did not finish"): pending, not a failure.
 * - `rejected`: an explicit refusal: the node's `ok: false` with its `err` text (any text but "already present" and
 *   "submit validation did not finish", and without the code `duplicate`), or HTTP 400, 413 or 429, read as refused from any sender. cairn-substrate.com answers 400 (its body cap) and 429
 *   (its rate limit) before it forwards a submit, and nginx or Cloudflare answer a body cap with 413. Behind a front
 *   of your own that can answer one of them after forwarding, treat a `rejected` verdict that carries `status` as
 *   `inflight`.
 * - `inflight`: no verdict; the node may hold the transaction (no answer, a timeout, a 5xx, any other status, a
 *   2xx body without the node's own boolean `ok`, an `ok: false` without the node's `err` text, the node's "submit
 *   validation did not finish").
 *
 * `code` on `duplicate` and `rejected` is the node's own name for its refusal, the `code` string of its answer, as
 * sent: `duplicate` (it holds these bytes), `conflict` (another pending transaction spends these coins), `node_price`
 * (the fee is under this node's own price; it checked nothing else, so another node, or a fee of the `node_min_fee`
 * its `/rules` gives, may be taken), `min_fee` (the fee is under a floor of the rules), `min_output` (an output is
 * under the rules' smallest), or a name a later node adds. Absent when the answer has none. Only `duplicate` changes
 * the verdict, and not on "submit validation did not finish", which stays `inflight`; every other code leaves it to
 * the node's text, as without a code.
 */
export type SubmitVerdict =
  | { verdict: "accepted" }
  | { verdict: "duplicate"; detail: string; code?: string }
  | { verdict: "rejected"; detail: string; status?: number; code?: string }
  | { verdict: "inflight"; detail: string; status?: number };

// Answered before forwarding: cairn-substrate.com's body cap (400) and rate limit (429), a body cap at nginx or
// Cloudflare (413). Any other front is assumed to do the same; SubmitVerdict's doc says what to do when it does not.
const REFUSED_BEFORE_FORWARD = new Set([400, 413, 429]);

// The node's text when the task that checks and admits a submit panicked or was cancelled: admission may have run.
// The wallet's NOT_FINISHED (cairn-wallet src/core/submitverdict.ts) is the same rule.
const NOT_FINISHED = /^submit validation did not finish/i;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// A parsed body's own `ok`. A fetch Response, or any object that inherits `ok`, is not the node's answer. Object.hasOwn,
// not a prototype check: a body parsed in another realm has another Object.prototype.
const ownOk = (v: Record<string, unknown>): unknown => (Object.hasOwn(v, "ok") ? v.ok : undefined);

// String() that cannot throw: a thrown value can be a null-prototype object or carry a throwing getter.
function text(v: unknown): string {
  try { return String(v); } catch { return "an unprintable value"; }
}

// A description of a body without a verdict. Not JSON.stringify: a body parsed with exact integers can hold a bigint,
// on which it throws.
function describeBody(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return `an array of ${v.length}`;
  if (isRecord(v)) {
    const keys = Object.keys(v).slice(0, 8);
    if (!Object.hasOwn(v, "ok")) return `an object without its own ok (keys: ${keys.join(", ") || "none"})`;
    return v.ok === false ? "ok:false without the node's err text" : `an object whose ok is a ${typeof v.ok}`;
  }
  if (typeof v === "string") return `the text "${v.slice(0, 80)}"`;
  return `a ${typeof v}`;
}

// csd-client's error for a non-2xx answer carries the status as `status` and in its message,
// "POST /tx/submit \u2192 HTTP 413" (an older release in the message alone). Its `terminal` flag covers every
// status below 500, 408 included, so the flag is not read as a refusal.
const CLIENT_STATUS = /^[A-Z]+ \/\S* \u2192 HTTP (\d{3})$/;

// The HTTP status of a thrown submit error: an integer `status` field (HttpError), else csd-client's message.
function statusOf(e: unknown): number | undefined {
  if (typeof e !== "object" || e === null) return undefined;
  try {
    const r = e as { status?: unknown; message?: unknown };
    if (Number.isInteger(r.status) && (r.status as number) >= 100 && (r.status as number) <= 599) return r.status as number;
    const m = typeof r.message === "string" ? CLIENT_STATUS.exec(r.message) : null;
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;   // a throwing getter: no status read, so no refusal
  }
}

// The `code` of the node's answer: a non-empty string, else none. A getter that throws gives none.
function codeOf(v: Record<string, unknown>): string | undefined {
  try {
    const c = Object.hasOwn(v, "code") ? v.code : undefined;
    return typeof c === "string" && c ? c : undefined;
  } catch {
    return undefined;
  }
}

function messageOf(e: unknown): string {
  try {
    const m = (e as { message?: unknown } | null | undefined)?.message;
    return text(m ?? e);
  } catch {
    return text(e);
  }
}

/**
 * Classify what one submit attempt produced (see `SubmitVerdict`). Total: it does not throw, whatever the body, the
 * thrown value or the argument (`test/submit-classify.test.ts`); anything it cannot read is `inflight`.
 *
 * A refused answer to a resend of stored bytes decides nothing: the transaction may have been mined in between, and
 * the node then refuses it ("missing utxo"); look the txid up. "missing utxo" is `rejected`, never `duplicate`.
 */
export function classifySubmit(outcome: SubmitOutcome): SubmitVerdict {
  if (typeof outcome !== "object" || outcome === null) return { verdict: "inflight", detail: `no submit outcome given (${text(outcome)})` };
  if ("error" in outcome) {
    const e = outcome.error;
    const detail = messageOf(e);
    const status = statusOf(e);
    if (status !== undefined && REFUSED_BEFORE_FORWARD.has(status)) return { verdict: "rejected", detail, status };
    return { verdict: "inflight", detail, status };
  }
  const a = outcome.answer;
  if (isRecord(a)) {
    const ok = ownOk(a);
    if (ok === true) return { verdict: "accepted" };
    const err = ok === false && Object.hasOwn(a, "err") ? a.err : undefined;
    const code = ok === false ? codeOf(a) : undefined;
    const coded = code === undefined ? {} : { code };
    // "did not finish" says nothing was decided, whatever the code beside it.
    if (code === "duplicate" && typeof err === "string" && err && !NOT_FINISHED.test(err)) return { verdict: "duplicate", detail: err, code };
    // The wallet's isSubmitDuplicateErr (cairn-wallet src/core/submitverdict.ts) is the rule's home; this matches it.
    if (ok === false && /already present/i.test(text(err ?? ""))) return { verdict: "duplicate", detail: text(err), ...coded };
    if (ok === false && typeof err === "string" && NOT_FINISHED.test(err)) return { verdict: "inflight", detail: err };
    // The node writes its reason in `err` on every refusal; an ok:false without it is not the node's answer.
    if (ok === false && typeof err === "string" && err) return { verdict: "rejected", detail: err, ...coded };
  }
  return { verdict: "inflight", detail: `a 2xx answer without the node's verdict: ${describeBody(a)}` };
}
