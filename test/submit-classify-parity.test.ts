// classifySubmit against the submit vectors (test/fixtures/submit-classify-parity.vectors.json): every answer shape
// POST /tx/submit can produce, with this SDK's verdict and the wallet's. This repo pins the file by the sha256 below
// and asserts the sdk column, with the node's code carried where a body has one; a wallet change can take the same
// bytes, pin the same sha256 and assert the wallet column (wallet master does not yet). Every answer goes through
// csd-client's real submit, as Chain.send sends it. Offline.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { CsdClient } from "@inversealtruism/csd-client";
import { classifySubmit } from "../src/index.js";
import type { SubmitVerdict } from "../src/submit.js";

let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"} ${n}`); };

const VECTORS_SHA256 = "f80ea1bba41ad54ce90edb142eedba0855323249a3830f25aa9d623881f9734c";
const EXPECTED_VECTORS = 98;
type Answer = { status: number; body: string } | { network: true };
type Vector = { id: string; label: string; answer: Answer; sdk: string; wallet: string; differs?: string };

const raw = readFileSync(new URL("./fixtures/submit-classify-parity.vectors.json", import.meta.url));
const got = createHash("sha256").update(raw).digest("hex");
ok(`sha256(submit-classify-parity.vectors.json) is the pinned constant (got ${got.slice(0, 16)}...)`, got === VECTORS_SHA256);
const file = JSON.parse(raw.toString("utf8")) as { family: string; revision: number; vectors: Vector[] };
ok("the file is the submit-classifier family at revision 2", file.family === "submit-classifier" && file.revision === 2);

async function verdictOf(a: Answer): Promise<SubmitVerdict> {
  const fetch = (async () => {
    if ("network" in a) throw new TypeError("fetch failed");
    return new Response(a.body, { status: a.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof globalThis.fetch;
  const c = new CsdClient({ baseUrl: "https://rpc.test/api/rpc", fetch });
  try { return classifySubmit({ answer: await c.submit({}) }); } catch (e) { return classifySubmit({ error: e }); }
}

// The node's code, where a body carries one as a string, rides on the verdict as sent.
const codeIn = (a: Answer): string | undefined => {
  if ("network" in a) return undefined;
  try { const c = (JSON.parse(a.body) as { code?: unknown }).code; return typeof c === "string" && c ? c : undefined; } catch { return undefined; }
};
let ran = 0, coded = 0;
for (const v of file.vectors) {
  ran++;
  const got = await verdictOf(v.answer);
  const code = codeIn(v.answer);
  if (code !== undefined) coded++;
  const carried = "code" in got ? got.code : undefined;
  ok(`${v.id} ${v.label}: ${got.verdict}${carried ? ` code ${carried}` : ""}${v.differs ? ` (the wallet reads ${v.wallet})` : ""}`,
    got.verdict === v.sdk && carried === code);
}
ok(`seven vectors carry a code (the node's five, min_fee twice, and one unknown; got ${coded})`, coded === 7);
ok(`ran exactly the pinned number of vectors (${EXPECTED_VECTORS}, got ${ran})`, ran === EXPECTED_VECTORS);
// A refusal tells the sender it may send again from other coins: the node's own texts that can follow admission
// must not be among them.
const notFinished = file.vectors.filter((v) => "status" in v.answer && v.answer.body.includes("submit validation did not finish"));
ok("the node's \"submit validation did not finish\" vector is present and read in flight by both",
  notFinished.length === 1 && notFinished.every((v) => v.sdk === "inflight" && v.wallet === "unclear"));

console.log(`\nsubmit-classify-parity: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
