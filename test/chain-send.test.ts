// Chain.send, the SDK's key-backed signer, over a stub node RPC: the input values it signs against are the ones
// the chain commits (a source tx whose txid is the outpoint), the node's verdict reaches `ok`, a submit request that
// fails after signing keeps the signed txid, and a 4xx refusal is final. Offline.
import { CairnError, Chain, SubmitInFlightError } from "../src/index.js";
import { addrFromPriv, txid, rpcTxToTx } from "../src/chain.js";
import { PQ_HEIGHT } from "@inversealtruism/csd-codec";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"} ${n}`); };
const grab = async <T>(fn: () => Promise<T>): Promise<T | unknown> => { try { return await fn(); } catch (e) { return e; } };

const PRIV = "0x" + "44".repeat(32);
const FROM = addrFromPriv(PRIV).toLowerCase();
const TO = "0x" + "ab".repeat(20);
const REAL = 10_000_000_000;   // 100 CSD in the source tx the outpoint commits
const src = { version: 1, locktime: 0, inputs: [{ prev_txid: "0x" + "00".repeat(32), vout: 0xffffffff, script_sig: "0x01020304" }], outputs: [{ value: REAL, script_pubkey: FROM }], app: { type: "None" } };
const SRC_ID = txid(rpcTxToTx(src as unknown as Parameters<typeof rpcTxToTx>[0])).toLowerCase();

const TIP = 100;                // the node's tip: a send is built for block 101
// reported: the value the RPC's /utxos claims; submit: what POST /tx/submit answers.
function rpc(reported: number, submit: () => Response) {
  const seen: string[] = [];
  const posted: string[] = [];   // the bodies of POST /tx/submit
  const j = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seen.push(`${init?.method ?? "GET"} ${url}`);
    if (url.includes(`/utxos/${FROM}`)) return j({ utxos: [{ txid: SRC_ID, vout: 0, value: reported, confirmations: 10 }], confirmed_balance: reported });
    if (url.endsWith(`/tx/${SRC_ID}`)) return j({ ok: true, height: 100, tx: src });
    if (url.endsWith("/tx/submit")) { posted.push(String(init?.body)); return submit(); }
    if (url.endsWith("/tip")) return j({ tip: "0x" + "77".repeat(32), height: TIP, chainwork: "0x1" });
    return new Response("not found", { status: 404 });
  }) as unknown as typeof globalThis.fetch;
  return { chain: new Chain({ rpcUrl: "https://rpc.test/api/rpc", fetch }), seen, posted };
}
const accepted = () => new Response(JSON.stringify({ ok: true, txid: "x" }), { status: 200, headers: { "content-type": "application/json" } });
const send = (chain: Chain) => chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000 });
const submits = (seen: string[]) => seen.filter((s) => s.startsWith("POST") && s.endsWith("/tx/submit")).length;

console.log("Chain.send:");

{
  const { chain, seen } = rpc(REAL, accepted);
  const r = await send(chain);
  ok("honest: signs, submits once, ok true, change is the real input minus amount and fee", r.ok === true && submits(seen) === 1 && r.change === REAL - 100_000_000 - 1_000_000);
}
{
  // An RPC that under-reports the coin: change comes from the value the source tx commits, so nothing is burned.
  const { chain, seen } = rpc(200_000_000, accepted);
  const r = await send(chain);
  ok("an under-reported coin: change is computed from the committed value (no implicit fee)", r.ok === true && submits(seen) === 1 && r.change === REAL - 100_000_000 - 1_000_000 && r.fee === 1_000_000);
}
{
  // An RPC that over-reports the coin: the committed value cannot cover the send, so nothing is signed.
  const { chain, seen } = rpc(REAL * 10, accepted);
  const big = await chain.send({ priv: PRIV, outputs: [{ to: TO, value: REAL * 5 }], fee: 1_000_000 });
  ok("an over-reported coin: refuses to sign and submits nothing", big.ok === false && !big.txid && submits(seen) === 0);
}
{
  // The node refuses at HTTP 200 with a populated txid: the top-level ok follows the node.
  const { chain } = rpc(REAL, () => new Response(JSON.stringify({ ok: false, err: "fee below floor", txid: "x" }), { status: 200, headers: { "content-type": "application/json" } }));
  const r = await send(chain);
  ok("a node {ok:false} reflects in ok (false) with the node's answer kept", r.ok === false && r.submitResult?.ok === false);
}
{
  // The submit request fails after signing (a proxy 502 can follow the node taking the tx): keep the signed txid.
  const { chain, seen } = rpc(REAL, () => new Response("bad gateway", { status: 502 }));
  const signed = await chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false });
  const e = await grab(() => send(chain));
  ok("a submit that throws after signing is SubmitInFlightError carrying the signed txid (maybe sent, not retryable)",
    e instanceof SubmitInFlightError && e.code === "SUBMIT_MAYBE_INFLIGHT" && e.maybeSent === true && e.retryable === false
    && typeof signed.txid === "string" && e.txid === signed.txid && /HTTP 502/.test(e.shortMessage));
  ok("the failed submit was sent once (no retry of a POST)", submits(seen) === 1);
}
{
  // A body cap answered before forwarding (cairn-substrate.com's 400, nginx's or Cloudflare's 413) reaches no node, and
  // every resend of the same transaction meets the same cap: final SUBMIT_REJECTED, not "may be in flight".
  const refusals = await Promise.all([400, 413].map(async (status) => {
    const { chain, seen } = rpc(REAL, () => new Response("request entity too large", { status }));
    return { status, e: await grab(() => send(chain)), sent: submits(seen) };
  }));
  ok("a submit answered HTTP 400 or 413 is a final SUBMIT_REJECTED CairnError naming the status, not SubmitInFlightError",
    refusals.every(({ status, e, sent }) => e instanceof CairnError && !(e instanceof SubmitInFlightError) && e.code === "SUBMIT_REJECTED"
      && e.retryable === false && e.shortMessage.includes(`HTTP ${status}`) && !/may have taken/.test(e.shortMessage) && sent === 1));
}
{
  // The error carries the signed transaction, so a caller can resend the identical one (same coins, same txid)
  // instead of building a new one that may select other coins.
  let n = 0;
  const { chain, posted } = rpc(REAL, () => (++n === 1 ? new Response("bad gateway", { status: 502 }) : accepted()));
  const signed = await chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false });
  const e = await grab(() => send(chain)) as SubmitInFlightError;
  const resent = e instanceof SubmitInFlightError && e.nodeJson !== undefined ? await chain.submit(e.nodeJson) : undefined;
  ok("a submit that throws after signing carries the signed transaction (nodeJson), equal to the broadcast:false build",
    e instanceof SubmitInFlightError && JSON.stringify(e.nodeJson) === JSON.stringify(signed.nodeJson));
  ok("chain.submit(e.nodeJson) resends the byte-identical body the failed submit posted",
    resent?.ok === true && posted.length === 2 && posted[1] === posted[0] && JSON.stringify(JSON.parse(posted[0]!).tx) === JSON.stringify(signed.nodeJson));
}

console.log("Chain.send builds for the next block under H:");
{
  // H at or below the next block (101): the rules from H apply, so an output under MIN_OUTPUT_VALUE is refused.
  const tips = (seen: string[]) => seen.filter((x) => x.endsWith("/tip")).length;
  const atH = rpc(REAL, accepted);
  const dust = await atH.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 5_000 }], fee: 1_000_000, pqHeight: TIP + 1 });
  ok("H at the next block: an output of 5,000 base units is refused under the rules from H, nothing submitted",
    dust.ok === false && /an output of 5000 base units/.test(dust.error ?? "") && submits(atH.seen) === 0 && tips(atH.seen) === 1);
  const honest = await atH.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, pqHeight: TIP + 1 });
  ok("HAPPY PATH: H at the next block, an ordinary send builds and submits", honest.ok === true && submits(atH.seen) === 1);
  // H above the next block: the rules before H, so the same small output builds.
  const before = rpc(REAL, accepted);
  const small = await before.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 5_000 }], fee: 1_000_000, pqHeight: TIP + 2, broadcast: false });
  ok("H after the next block: the rules before H, the same output builds", small.ok === true);
  // H omitted is csd-codec's PQ_HEIGHT: the bytes of passing it, and a /tip read per send only once it is named.
  const dflt = rpc(REAL, accepted);
  const a = await dflt.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false });
  const b = await dflt.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false, pqHeight: PQ_HEIGHT });
  ok(`H omitted is csd-codec's PQ_HEIGHT (${PQ_HEIGHT}): the same signed bytes, ${PQ_HEIGHT === null ? "no" : "one"} /tip read a send`,
    tips(dflt.seen) === (PQ_HEIGHT === null ? 0 : 2) && a.ok === true && JSON.stringify(a.nodeJson) === JSON.stringify(b.nodeJson));
  // H null stated: no tip read; the default builds for block 101, before H, so the bytes match.
  const unnamed = rpc(REAL, accepted);
  const c = await unnamed.chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false, pqHeight: null });
  ok("H null: no /tip read, and the signed bytes of the default below H", tips(unnamed.seen) === 0 && c.ok === true && JSON.stringify(c.nodeJson) === JSON.stringify(a.nodeJson));
}

console.log("Chain.send signs with priv or a signer, and takes the caller's height:");
{
  const { curveSigner } = await import("../src/chain.js");
  const base = { outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false };
  const one = rpc(REAL, accepted);
  const byKey = await one.chain.send({ ...base, priv: PRIV });
  const bySigner = await one.chain.send({ ...base, signer: curveSigner(PRIV) });
  ok("HAPPY PATH: a signer (csd-tx curveSigner of the key) signs the bytes priv signs", byKey.ok === true && bySigner.ok === true && JSON.stringify(bySigner.nodeJson) === JSON.stringify(byKey.nodeJson));
  const none = rpc(REAL, accepted);
  const both = await none.chain.send({ ...base, priv: PRIV, signer: curveSigner(PRIV) } as never);
  const neither = await none.chain.send({ ...base } as never);
  ok("priv and signer together, or neither, sign nothing and read nothing",
    both.ok === false && neither.ok === false && /exactly one/.test(both.error ?? "") && none.seen.length === 0);
  const given = rpc(REAL, accepted);
  const at = await given.chain.send({ ...base, priv: PRIV, outputs: [{ to: TO, value: 5_000 }], pqHeight: 50, height: 49 });
  const from = await given.chain.send({ ...base, priv: PRIV, outputs: [{ to: TO, value: 5_000 }], pqHeight: 50, height: 50 });
  ok("a height the caller gives is used and no tip is read: below H the small output builds, at H it is refused",
    at.ok === true && from.ok === false && /an output of 5000 base units/.test(from.error ?? "") && !given.seen.some((x) => x.endsWith("/tip")));
  const bad = rpc(REAL, accepted);
  const nullSigner = await bad.chain.send({ ...base, signer: null } as never);
  const noAddr = await bad.chain.send({ ...base, signer: { addr: "not-an-addr", signInputs: () => [] } } as never);
  const noSign = await bad.chain.send({ ...base, signer: { addr: FROM } } as never);
  const zeroH = await bad.chain.send({ ...base, priv: PRIV, pqHeight: 0 });
  const nanH = await bad.chain.send({ ...base, priv: PRIV, pqHeight: Number.NaN });
  ok("a null or malformed signer, or a pqHeight that is not a height, signs nothing, throws nothing and asks the node nothing",
    [nullSigner, noAddr, noSign].every((r) => r.ok === false && /signer must be a TxSigner/.test(r.error ?? ""))
    && [zeroH, nanH].every((r) => r.ok === false && /pqHeight must be a height/.test(r.error ?? "")) && bad.seen.length === 0);
}

console.log("Chain.send reads the submit through classifySubmit:");
const j200 = (text: string) => () => new Response(text, { status: 200, headers: { "content-type": "application/json" } });
{
  // A node already holds these bytes (a proxy failed over to a node that has them by gossip): pending, not refused.
  const { chain } = rpc(REAL, j200(JSON.stringify({ ok: false, txid: "x", err: "already present in mempool" })));
  const signed = await chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false });
  const e = await grab(() => send(chain));
  ok("\"already present\" throws SubmitInFlightError SUBMIT_DUPLICATE with the signed txid and nodeJson",
    e instanceof SubmitInFlightError && e.code === "SUBMIT_DUPLICATE" && e.txid === signed.txid && JSON.stringify(e.nodeJson) === JSON.stringify(signed.nodeJson));
}
{
  // A resend of a transaction mined in between is refused "missing utxo": a refusal, never read as a duplicate.
  const { chain } = rpc(REAL, j200(JSON.stringify({ ok: false, txid: "x", err: "missing utxo" })));
  const r = await grab(() => send(chain)) as { ok?: boolean; submitResult?: { err?: string } };
  ok("\"missing utxo\" resolves ok:false with the node's answer, not in flight", !(r instanceof Error) && r.ok === false && r.submitResult?.err === "missing utxo");
}
{
  // The node's check panicked, possibly after admission: the signed bytes come back for a resend, never ok:false.
  const { chain } = rpc(REAL, j200(JSON.stringify({ ok: false, txid: "x", err: "submit validation did not finish: task 12 panicked" })));
  const signed = await chain.send({ priv: PRIV, outputs: [{ to: TO, value: 100_000_000 }], fee: 1_000_000, broadcast: false });
  const e = await grab(() => send(chain));
  ok("\"submit validation did not finish\" throws SubmitInFlightError SUBMIT_MAYBE_INFLIGHT with the signed txid and nodeJson",
    e instanceof SubmitInFlightError && e.code === "SUBMIT_MAYBE_INFLIGHT" && e.maybeSent === true && e.txid === signed.txid
    && JSON.stringify(e.nodeJson) === JSON.stringify(signed.nodeJson));
}
{
  const bodies = ["{}", "[]", "\"ok\"", "null", "{\"ok\":\"true\"}", "{\"ok\":\"maybe\",\"n\":9007199254740993}", "{\"ok\":false}",
    "{\"ok\":false,\"error\":\"node unreachable\"}"];
  const out = await Promise.all(bodies.map(async (b) => ({ b, e: await grab(() => send(rpc(REAL, j200(b)).chain)) })));
  const bad = out.filter(({ e }) => !(e instanceof SubmitInFlightError && e.code === "SUBMIT_MAYBE_INFLIGHT" && /^0x[0-9a-f]{64}$/.test(e.txid ?? "") && e.nodeJson !== undefined));
  ok("a 2xx body without the node's verdict ({}, [], a string, null, a non-boolean ok, a bigint, ok:false without err) throws SUBMIT_MAYBE_INFLIGHT with the txid",
    bad.length === 0 || (console.log(`    ${bad.map(({ b, e }) => `${b}: ${e instanceof Error ? `${e.constructor.name} ${(e as CairnError).code}` : "resolved"}`).join("; ")}`), false));
}
{
  const r429 = await grab(() => send(rpc(REAL, () => new Response("slow down", { status: 429 })).chain));
  ok("a proxy's 429 is a final SUBMIT_REJECTED", r429 instanceof CairnError && !(r429 instanceof SubmitInFlightError) && r429.code === "SUBMIT_REJECTED");
  const out = await Promise.all([408, 404].map(async (status) => ({ status, e: await grab(() => send(rpc(REAL, () => new Response("x", { status })).chain)) })));
  ok("a 408 (a front that gave up waiting, maybe after forwarding) or another 4xx is in flight, not refused",
    out.every(({ status, e }) => e instanceof SubmitInFlightError && e.code === "SUBMIT_MAYBE_INFLIGHT" && e.shortMessage.includes(`HTTP ${status}`)));
}

console.log("the verified propose and attest builders on the /chain subpath:");
{
  const chainSubpath = await import("../src/chain.js") as Record<string, unknown>;
  type Build = (p: Record<string, unknown>) => Promise<{ ok: boolean; change?: number; fee?: number; error?: string }>;
  const propose = chainSubpath.buildProposeVerified as Build | undefined;
  const attest = chainSubpath.buildAttestVerified as Build | undefined;
  ok("/chain exports buildProposeVerified and buildAttestVerified", typeof propose === "function" && typeof attest === "function");
  if (propose && attest) {
    // The RPC under-reports the 100 CSD coin as 2 CSD: change must come from the value the source tx commits.
    const { chain } = rpc(200_000_000, accepted);
    const utxos = [{ txid: SRC_ID, vout: 0, value: 200_000_000, confirmations: 10 }];
    const verify = (inputs: { txid: string; vout: number }[]) => (chainSubpath.verifyInputValues as (c: unknown, i: unknown) => Promise<unknown>)(chain.client, inputs);
    const p = await propose({ domain: "example:v1", payloadHash: "0x" + "11".repeat(32), uri: "{}", expiresEpoch: 5000, fee: 25_000_000, utxos, priv: PRIV, verify, height: TIP + 1 });
    ok("buildProposeVerified over an under-reported coin: change from the committed value, fee as asked", p.ok === true && p.change === REAL - 25_000_000 && p.fee === 25_000_000);
    const a = await attest({ proposalId: "0x" + "22".repeat(32), score: 1, confidence: 1, fee: 5_000_000, utxos, priv: PRIV, verify, height: TIP + 1 });
    ok("buildAttestVerified over an under-reported coin: change from the committed value, fee as asked", a.ok === true && a.change === REAL - 5_000_000 && a.fee === 5_000_000);
  }
}

console.log(`\nchain-send: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
