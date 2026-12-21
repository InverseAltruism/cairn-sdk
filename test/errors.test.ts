// Typed-error tests (Phase 3 DX): stable codes, viem-style fields, walk(), and provider mapping.
import {
  CairnError, NotInstalledError, UserRejectedError, WalletLockedError, UnsupportedMethodError,
  HttpError, ContentVerificationError, SubmitInFlightError, mapProviderError, mapSubmitResultError,
  errorCode, SDK_VERSION,
} from "../src/index.js";
import { readFileSync } from "node:fs";

declare const process: { exit(code: number): void };
const pkgVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string;
let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { c ? (pass++, console.log("  ✅ " + n)) : (fail++, console.log("  ❌ " + n)); };

console.log("=== CairnError fields ===");
const e = new CairnError("something went wrong", { code: "HTTP_ERROR", docsPath: "/x" });
ok("has the stable code", e.code === "HTTP_ERROR");
ok("shortMessage is the bare message (no footer)", e.shortMessage === "something went wrong");
ok("version is the SDK version", e.version === SDK_VERSION);
// SDK-VERSION-DRIFT: SDK_VERSION MUST equal package.json (was a tautology comparing the constant to itself).
ok("SDK_VERSION === package.json version (no drift)", SDK_VERSION === pkgVersion);
ok("full message appends docs + version footer", e.message.includes("something went wrong") && e.message.includes("Docs:") && e.message.includes(`cairn-sdk@${SDK_VERSION}`));
ok("is an Error + a CairnError", e instanceof Error && e instanceof CairnError);

console.log("=== subclasses ===");
ok("NotInstalledError code+name", new NotInstalledError().code === "NOT_INSTALLED" && new NotInstalledError().name === "NotInstalledError");
ok("UserRejectedError code", new UserRejectedError().code === "USER_REJECTED");
ok("WalletLockedError code", new WalletLockedError().code === "WALLET_LOCKED");
ok("UnsupportedMethodError code", new UnsupportedMethodError().code === "UNSUPPORTED_METHOD");
const he = new HttpError(503, "https://x/y", "down");
ok("HttpError keeps status/url + code", he.code === "HTTP_ERROR" && he.status === 503 && he.url === "https://x/y");
ok("ContentVerificationError keeps expected + code", new ContentVerificationError("0xhash").code === "CONTENT_VERIFICATION" && new ContentVerificationError("0xhash").expected === "0xhash");

console.log("=== walk() the cause chain ===");
const root = new HttpError(500, "https://api/x");
const wrapped = new CairnError("connect failed", { cause: root });
ok("walk(predicate) finds the matching cause", wrapped.walk((x) => x instanceof HttpError) === root);
ok("walk(predicate) returns null when no match", wrapped.walk((x) => x instanceof WalletLockedError) === null);
ok("walk() (no predicate) returns the deepest cause", wrapped.walk() === root);
ok("walk() on a leaf returns itself", root.walk() === root);

console.log("=== mapProviderError + errorCode ===");
ok("'rejected by user' → USER_REJECTED", mapProviderError("rejected by user").code === "USER_REJECTED");
ok("'wallet locked' → WALLET_LOCKED", mapProviderError("wallet locked").code === "WALLET_LOCKED");
ok("'unsupported dApp method: x' → UNSUPPORTED_METHOD", mapProviderError("unsupported dApp method: x").code === "UNSUPPORTED_METHOD");
ok("'…predates Sign-in-with-CSD' → UNSUPPORTED_METHOD", mapProviderError("this wallet predates Sign-in-with-CSD").code === "UNSUPPORTED_METHOD");
ok("unknown string → UNKNOWN", mapProviderError("weird backend error").code === "UNKNOWN");
ok("a code this release does not list is kept, final", mapProviderError("x", "SOME_LATER_CODE").code === "SOME_LATER_CODE" && mapProviderError("x", "SOME_LATER_CODE").retryable === false);
ok("mapProviderError: SUBMIT_MAYBE_INFLIGHT and SUBMIT_DUPLICATE are maybe-sent wherever they appear",
  ["SUBMIT_MAYBE_INFLIGHT", "SUBMIT_DUPLICATE"].every((c) => mapProviderError("x", c) instanceof SubmitInFlightError && (mapProviderError("x", c) as SubmitInFlightError).maybeSent === true));
ok("a non-string code is ignored (the string fallback runs)", mapProviderError("rejected by user", 7 as unknown as string).code === "USER_REJECTED");
ok("FILL_IN_PROGRESS keeps its code, final", mapProviderError("held", "FILL_IN_PROGRESS").code === "FILL_IN_PROGRESS" && mapProviderError("held", "FILL_IN_PROGRESS").retryable === false);
ok("the code-less 'WALLET_RELOADED:' prefix -> WALLET_RELOADED, final", mapProviderError("WALLET_RELOADED: refresh this page").code === "WALLET_RELOADED" && mapProviderError("WALLET_RELOADED: refresh this page").retryable === false);
ok("the coded WALLET_RELOADED reply (wallet 0.3.3) -> WALLET_RELOADED, final", mapProviderError("WALLET_RELOADED: refresh this page", "WALLET_RELOADED").code === "WALLET_RELOADED" && mapProviderError("x", "WALLET_RELOADED").retryable === false);
ok("'WALLET_RELOADED' elsewhere in a message is not the prefix", mapProviderError("not WALLET_RELOADED: x").code === "UNKNOWN");
ok("errorCode(CairnError) returns its code", errorCode(new WalletLockedError()) === "WALLET_LOCKED");
ok("errorCode(plain Error) → UNKNOWN", errorCode(new Error("x")) === "UNKNOWN");

console.log("=== F14: nested SubmitResult code buckets ===");
// DEFINITIVE fund-safety refusals -> code preserved, retryable === false.
for (const code of ["FILL_UNSAFE", "FILL_WRONG_TARGET", "SOURCE_DIVERGENCE", "VERIFY_TAMPER", "SUBMIT_REJECTED",
  "BAD_REQUEST", "BAD_FEE", "BAD_OUTPUTS", "NO_OUTPUTS", "ZERO_ADDR_REFUSED", "TOO_MANY_INPUTS", "INSUFFICIENT",
  "FEE_CAP", "FEE_TOO_LOW", "ACCOUNT_CHANGED", "GHOST_INPUTS_SKIPPED", "NOTHING_TO_CONSOLIDATE",
  "OFFER_SOURCE_CONFLICT", "FILL_LEGACY_SUNSET", "VERIFY_HORIZON", "VERIFY_UNREPRESENTABLE"]) {
  const e = mapSubmitResultError({ ok: false, code, error: `${code} refusal` });
  ok(`${code} -> terminal (code preserved, retryable=false)`, e.code === code && e.retryable === false && !(e instanceof SubmitInFlightError));
}
// TRANSIENT -> retryable === true.
for (const code of ["VERIFY_UNAVAILABLE", "OFFER_UNKNOWN", "REVIEW_REQUIRED"]) {
  const e = mapSubmitResultError({ ok: false, code, error: `${code} transient` });
  ok(`${code} -> transient (retryable=true)`, e.code === code && e.retryable === true);
}
// Codes the wallet added after 0.2.73 keep their code; SEAL_NOT_MINED is retryable (reveal once the commit mines).
{
  const seal = mapSubmitResultError({ ok: false, code: "SEAL_NOT_MINED", error: "the sealed claim's commit is not mined yet" });
  ok("SEAL_NOT_MINED -> retryable, code kept (was UNKNOWN, final)", seal.code === "SEAL_NOT_MINED" && seal.retryable === true);
  for (const code of ["RESERVATION_DENIED", "RPC_BLOCK_MISMATCH"]) {
    const e = mapSubmitResultError({ ok: false, code, error: `${code} refusal` });
    ok(`${code} -> final, code kept (was UNKNOWN)`, e.code === code && e.retryable === false && !(e instanceof SubmitInFlightError));
  }
}
// SEAL_UNKNOWN (the wallet after 0.3.3) and FILL_ALREADY_SENT (its next release): nothing was signed, final. A wallet
// before that release sends the repeated-fill refusal as VERIFY_UNAVAILABLE, which stays retryable.
for (const [code, error] of [["SEAL_UNKNOWN", "no sealed claim for this txid in this account"],
  ["FILL_ALREADY_SENT", "an earlier fill of this offer was sent and is not applied yet"]] as const) {
  for (const e of [mapSubmitResultError({ ok: false, code, error }), mapProviderError(error, code)]) {
    ok(`${code} -> final, code and message kept, not maybe-sent`, e.code === code && e.retryable === false && e.shortMessage === error && !(e instanceof SubmitInFlightError));
  }
}
// KEY_RECORD_REFUSED (wallet 0.3.7): a page's record in csd.key, refused before it is queued; final, code kept.
{
  const msg = "the wallet signs no record in the domain csd.key for a page";
  const e = mapProviderError(msg, "KEY_RECORD_REFUSED");
  ok("KEY_RECORD_REFUSED -> final, code and message kept, not maybe-sent", e.code === "KEY_RECORD_REFUSED" && e.retryable === false && e.shortMessage === msg && !(e instanceof SubmitInFlightError));
  // The wallet's reason rides a nested refusal too (KEY_NOT_FOUND on a send from an account without a phrase).
  const nested = mapSubmitResultError({ ok: false, code: "KEY_NOT_FOUND", error: "no matching key", reason: "NO_PHRASE" });
  ok("KEY_NOT_FOUND nested: final, reason NO_PHRASE kept", nested.code === "KEY_NOT_FOUND" && nested.retryable === false && nested.reason === "NO_PHRASE");
  const u = mapProviderError("a code a later wallet adds", "SOME_LATER_CODE");
  ok("HAPPY PATH: a code this release does not list still passes through as sent, final", u.code === "SOME_LATER_CODE" && u.retryable === false);
}
ok("wallet 0.3.3's codeless reveal refusal reads UNKNOWN, final (the guide says so)",
  mapSubmitResultError({ ok: false, error: "no sealed claim with that txid in this account" }).code === "UNKNOWN"
  && mapSubmitResultError({ ok: false, error: "no sealed claim with that txid in this account" }).retryable === false);
ok("the repeated-fill refusal from an older wallet (VERIFY_UNAVAILABLE) stays retryable",
  mapSubmitResultError({ ok: false, code: "VERIFY_UNAVAILABLE", error: "an earlier fill of this offer was sent" }).retryable === true);
// WALLET_UNAVAILABLE is transient for a call that sends nothing and in flight on a write.
ok("mapProviderError: WALLET_UNAVAILABLE (connect, getAddress) -> retryable, not maybe-sent",
  mapProviderError("x", "WALLET_UNAVAILABLE").retryable === true && !(mapProviderError("x", "WALLET_UNAVAILABLE") instanceof SubmitInFlightError));
// AMBIGUOUS-INFLIGHT -> SubmitInFlightError that carries the txid; NOT retryable; maybeSent.
for (const code of ["SUBMIT_MAYBE_INFLIGHT", "SUBMIT_DUPLICATE", "WALLET_UNAVAILABLE"]) {
  const e = mapSubmitResultError({ ok: false, code, txid: "0xabc", error: `${code} ambiguous` });
  ok(`${code} -> SubmitInFlightError carrying the txid, not retryable`,
    e instanceof SubmitInFlightError && e.code === code && e.txid === "0xabc" && (e as SubmitInFlightError).maybeSent === true && e.retryable === false);
}
// A missing txid does not fabricate one (undefined, still reconcilable-by-explicit-absence).
ok("SUBMIT_MAYBE_INFLIGHT without a txid -> txid undefined", (mapSubmitResultError({ ok: false, code: "SUBMIT_MAYBE_INFLIGHT" }) as SubmitInFlightError).txid === undefined);
// Fail-closed: an explicit ok:false with NO code still throws a non-retryable refusal (never resolves).
ok("codeless nested refusal -> non-retryable CairnError (fail closed)", mapSubmitResultError({ ok: false, error: "no code here" }).retryable === false);
// mapProviderError itself classifies the nested codes (the finding's 'extend mapProviderError' requirement).
ok("mapProviderError classifies FILL_UNSAFE terminal", mapProviderError("x", "FILL_UNSAFE").retryable === false && mapProviderError("x", "FILL_UNSAFE").code === "FILL_UNSAFE");
ok("mapProviderError classifies VERIFY_UNAVAILABLE transient", mapProviderError("x", "VERIFY_UNAVAILABLE").retryable === true);

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
