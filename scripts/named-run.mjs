#!/usr/bin/env node
// The suite with H and K named: `pnpm test` with the installed csd-codec's PQ_HEIGHT and KEY_RECORDS_FROM set to test
// heights in every process the run starts, node_modules left as installed. This file is also the hook each of those
// processes loads (NODE_OPTIONS --import): csd-codec's ESM build is read through a load hook, its CJS build compiled
// into the require cache, since tsx's require path does not pass through load hooks. Build first (pnpm build).
// Run: node scripts/named-run.mjs [--h <H>] [--k <K>]   (pnpm test:named)
// The same tool as csd-indexer's scripts/named-run.mjs and scripts/named-codec.mjs (eba663e), kept as a copy because no
// published package holds dev tooling; it goes when a csd-codec release names H and K (the named run is then the
// normal run). Browser bundles that a test builds with esbuild read csd-codec from disk and are not named here.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import Module, { createRequire, registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The test heights, K below H, far above every height a fixture of this suite uses. */
export const TEST_H = 176_000;
export const TEST_K = 175_000;
/** The environment variable that carries "H,K" to each process of the run. */
export const NAMED_ENV = "NAMED_RUN_HEIGHTS";

/** csd-codec's built source with both declarations set; throws unless each occurs exactly once. */
export function nameHeights(src, h, k) {
  let out = src;
  for (const [name, v] of [["PQ_HEIGHT", h], ["KEY_RECORDS_FROM", k]]) {
    const re = new RegExp(`^var ${name} = [^;\\n]+;$`, "gm");
    const n = out.match(re)?.length ?? 0;
    if (n !== 1) throw new Error(`named-run: csd-codec declares "var ${name} = ...;" ${n} times, not once`);
    out = out.replace(re, `var ${name} = ${v};`);
  }
  return out;
}

/** "H,K" as two heights with 1 <= K <= H < 2^32; throws otherwise. */
export function heightsOf(raw) {
  const parts = String(raw ?? "").split(",");
  const [h, k] = parts.map(Number);
  if (parts.length !== 2 || !Number.isSafeInteger(h) || !Number.isSafeInteger(k) || k < 1 || k > h || h > 0xffff_ffff)
    throw new Error(`named-run: ${NAMED_ENV}=${JSON.stringify(raw)} is not "H,K" with 1 <= K <= H < 2^32`);
  return { h, k };
}

function hook() {
  const { h, k } = heightsOf(process.env[NAMED_ENV]);
  const req = createRequire(import.meta.url);
  const esm = fileURLToPath(import.meta.resolve("@inversealtruism/csd-codec"));
  const cjs = req.resolve("@inversealtruism/csd-codec");
  registerHooks({
    load(url, context, next) {
      const r = next(url, context);
      return url.startsWith("file:") && fileURLToPath(url) === esm ? { ...r, source: nameHeights(String(r.source), h, k) } : r;
    },
  });
  const m = new Module(cjs);
  m.filename = cjs;
  m.paths = Module._nodeModulePaths(dirname(cjs));
  m._compile(nameHeights(readFileSync(cjs, "utf8"), h, k), cjs);
  m.loaded = true;
  Module._cache[cjs] = m;
}

function main() {
  const a = { h: TEST_H, k: TEST_K };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--h") a.h = Number(argv[i + 1]);
    else if (argv[i] === "--k") a.k = Number(argv[i + 1]);
    else throw new Error(`named-run: unknown argument ${argv[i]}`);
  }
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const heights = `${a.h},${a.k}`;
  heightsOf(heights);
  const env = { ...process.env, CAIRN_E2E_REQUIRED: "1", [NAMED_ENV]: heights, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${import.meta.url}`.trim() };
  const check = spawnSync(process.execPath, ["--input-type=module", "-e", `import { PQ_HEIGHT as h, KEY_RECORDS_FROM as k } from "@inversealtruism/csd-codec";
    import { createRequire } from "node:module";
    const c = createRequire(process.cwd() + "/")("@inversealtruism/csd-codec");
    console.log(JSON.stringify([h, k, c.PQ_HEIGHT, c.KEY_RECORDS_FROM]));`], { cwd: root, env, encoding: "utf8" });
  if (check.stdout.trim() !== JSON.stringify([a.h, a.k, a.h, a.k])) {
    console.error(`named-run: the codec is not named in a run's process: ${check.stdout}${check.stderr}`);
    process.exit(1);
  }
  // test/run.mjs runs every file and exits 1 if any failed, a timeout or a kill included, and with
  // CAIRN_E2E_REQUIRED=1 if any skipped.
  const run = spawnSync(process.execPath, [join(root, "test/run.mjs")], { cwd: root, env, stdio: "inherit" });
  console.log(`named run (H ${a.h}, K ${a.k}): suite exit ${run.status}${run.signal ? ` (${run.signal})` : ""}${run.error ? ` (${run.error.message})` : ""}`);
  process.exit(!run.error && run.signal === null && run.status === 0 ? 0 : 1);
}

// Real paths on both sides: started through a symlinked checkout, argv[1] is the link and import.meta.url the target.
const invoked = (() => { try { return process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : ""; } catch { return ""; } })();
if (invoked && import.meta.url === invoked) main();
else if (process.env[NAMED_ENV] !== undefined) hook();
