# Changelog

## 0.10.0

Sign-in with the new key, typed. No runtime dependency moves; every call without `newKey` sends and returns what 0.9.7
did. A minor, not a patch, because a TypeScript caller can stop compiling (below).

### Breaking for TypeScript callers

- `SiwcResult` is a union of two forms, so `pub33` and `sig64` read as `string | undefined`. Code that passes them on
  as `string`, such as `verifySiwc({ message: s.message, sig64: s.sig64, pub33: s.pub33 }, ...)` as 0.9.7's comment
  showed, no longer compiles. Narrow on the form: `if (s.pub32 !== undefined)` gives `s.pub32` and `s.sig` as
  `string`, and the other branch `s.pub33` and `s.sig64`; or pass all four to csd-siwc `verifySiwcWithKeyRecord`,
  which takes either form.
- `SiwcResult` is a type alias now, not an interface: `interface X extends SiwcResult` no longer compiles; use
  `type X = SiwcResult & { ... }`.

### Changed

- `SiwcParams.newKey` (boolean): the page asks the wallet for the new form. `SiwcResult` is one of two forms: the old
  `pub33` + `sig64`, or the new `pub32` + `sig` (SLH-DSA over the same message). A TypeScript caller that read
  `pub33` or `sig64` as `string` now reads `string | undefined`. `WalletCapabilities.siwcNewKey` says the wallet can
  answer in the new form. The guide's sign-in section gives the server pattern over csd-siwc
  `verifySiwcWithKeyRecord`.
- Wallet codes `SITE_NOT_UPGRADED` and `KEY_NOT_FOUND` are named, final; `HEIGHT_UNCONFIRMED` is named and retryable
  (before, it passed through as final). A `reason` the wallet sends beside its code (`NO_PHRASE`, `KEY_STATE`) is kept
  on `CairnError.reason`, for an outer refusal and for a nested one.
- The sign-in examples take both forms: `examples/integrate-wallet/server.mjs` and `examples/siwc-login.mjs` verify
  through `examples/relying-party.mjs` (csd-siwc's example, copied byte for byte from csd-sdk), which reads the
  account's key record from an indexer (`INDEXER_URL`, by default the hosted one) and calls
  `verifySiwcWithKeyRecord` with csd-slh `verifySignInDigest`; the pages ask with `newKey: true`. When the key
  record cannot be read, the examples refuse both forms with a retry (503): a caller can make a read fail, and a
  server that took the old form unread would then take the old key of an upgraded address. Before, they took
  the old key of an upgraded account from H, which the chain refuses. `@inversealtruism/csd-slh` 0.1.3 is a new
  devDependency, for the examples and their test.
- The legacy `signIn()` stays exported and deprecated: the wallet still exposes it to its own site, and this SDK's
  provider type mirrors the wallet.

Wallet contract: as in 0.9.7, plus `newKey`, `siwcNewKey` and `SITE_NOT_UPGRADED` as agreed with the wallet for its
sign-in with the new key, and `KEY_NOT_FOUND` and `HEIGHT_UNCONFIRMED` from its master's code table.

## 0.9.7

Pins `@inversealtruism/csd-codec` 0.1.24, which names H 168,000 and K 165,000, with cairnx-core 0.2.20,
cairnx-api 1.0.10, cairnx-replica 0.2.12 (dev and peer), csd-client 0.1.28, csd-crypto
0.1.27, csd-light 0.1.35, csd-siwc 0.1.28 and csd-tx 0.1.32. No code change. Where a caller
names no H, H is 168,000: `Chain.send` given no height reads the tip to know which side of H it signs for, and the
fill check proves fees from H. The new versions also carry what cairnx-core and cairnx-replica changed since the
versions pinned before (each package's CHANGELOG).

Docs: the README, the guide and `docs/POST-QUANTUM.md` name the heights and the versions this release pins, and a test keeps
those versions equal to `package.json`.

## 0.9.6

No dependency moves; every signed byte and every fill-check answer without the new option is 0.9.5's. The tests state
the fork height H they mean, so the release whose csd-codec names H and K changes only the number and the pins.

### Changed

- `verifyOfferForFill` takes `opts.pqHeight` and passes it to `preverifyOffer`, so a caller (a test network) can name
  an H that csd-codec `PQ_HEIGHT` does not; omitted, it is `PQ_HEIGHT` as before.
- `pnpm test:named` (`scripts/named-run.mjs`) runs the unit suites with csd-codec's `PQ_HEIGHT` and `KEY_RECORDS_FROM`
  set to 176,000 and 175,000 in every process, `node_modules` left as installed; a skipped suite fails it. It is not
  part of CI. Under it the fill check is tested with a caller's H above `PQ_HEIGHT` and a record between the two (the
  offer passes on the rules before H, with one read), and `verifyOfferForFill` at a height from `PQ_HEIGHT` without a
  `pqHeight` (an under-minimum offer is refused) and with `pqHeight: null` (it passes).

## 0.9.5

Dependencies move to the csd-sdk packages published on 2026-12-12. From the fork height H the fill check proves the
offer's fee and judges it by the CairnX minimum. H comes from csd-codec `PQ_HEIGHT`, which is null in this release, so
every answer of the fill check and every signed byte is 0.9.4's while H is unset, except that a Propose in `csd.key`
through the re-exported builders is no longer signed (below). The default SPV checkpoint does not move (csd-anchors
stays at 0.1.2).

### Changed

- `preverifyOffer` and `verifyOfferForFill`, from H: the offer's fee is cairnx-core `feeFromSources` over the source
  transaction of every input, each bound to its outpoint by its recomputed txid, and goes with H (`{ pqHeight }`) to
  cairnx-core `provenOfferRefusal`. An offer whose fee is under `CONVENTION_MIN_FEE_PROPOSE` (0.25 CSD) is refused,
  final; an offer whose fee does not prove (a source that does not read or does not bind) answers `ok: false`,
  `trust: "verified"`, `transient: true`, "couldn't prove the offer's fee". A call reads each distinct source once,
  input 0's shared with the author. Below H, and while H is null, no source past input 0's is read and no fee is
  passed: over the 68 records of `test/fixtures/proven-terms-corpus.json`, each as a signed Propose with four funding
  shapes, with and without the served offer, with H null and with H omitted (1,088 calls), every answer equals the
  published 0.9.4's.
- `@inversealtruism/cairnx-api` 1.0.8, `cairnx-core` 0.2.18, `csd-client` 0.1.27, `csd-codec` 0.1.23, `csd-crypto`
  0.1.26, `csd-light` 0.1.34, `csd-tx` 0.1.30, exact; dev `csd-siwc` 0.1.27. The optional peer
  `@inversealtruism/cairnx-replica` 0.2.10 (and the dev dependency), exact; an app that imports `/replica` installs it
  with cairnx-core 0.2.18. What moves for a caller of this package's re-exports:
  - `buildPropose` and `buildProposeVerified` (csd-tx 0.1.30) refuse a Propose in the key topic `csd.key` at every
    height, H unset included, and sign nothing, where 0.9.4 signed it; every other topic signs the same bytes. A key
    record is built with `buildKeyRecordVerified` of `@inversealtruism/csd-tx` 0.1.30, imported from csd-tx directly:
    this package does not re-export it. Each `build*` reads its options once.
  - `/replica` (cairnx-replica 0.2.10): `dryRun(tx, author, { fee })` takes the fee the tried transaction pays, and
    from H a try without one is `INPUT_INVALID`; `pinned` resolves a log whose events from H carry their fees.
    Without a fee, below H and while H is null, each answers as before.
  - `/replica`, additive (cairnx-replica 0.2.7): from H the block reads (`nodeBlocks`, `hostedBlocks`, `readBlocks`)
    bind each event's fee from the source transaction of every input, and `BoundBlock` gains `fees`.
  - cairnx-replica's own `./server` entry, which this package does not re-export: the Scanner fails a scan of a
    record from H whose indexer row and `/tx` answer give two heights.
  - `RpcSubmit.code` (csd-client 0.1.27) documents the node code `old_key`; `classifySubmit` passes it on as it does
    every code.

## 0.9.4

Wallet contract: as in 0.9.3, plus the code `KEY_RECORD_REFUSED` of wallet 0.3.7 (`test/types/wallet-codes.ts` names it).
Dependencies move to the csd-sdk packages published on 2026-12-08. The fill check and `chain.send` take the fork
height H from csd-codec `PQ_HEIGHT`, which is null in this release, so every answer and every signed byte is 0.9.3's
while H is unset. The default SPV checkpoint does not move (csd-anchors stays at 0.1.2).

### Changed

- From H a CairnX or Uplink record must still pay the CairnX minimum, 0.25 CSD for a Propose and 0.05 CSD for an
  Attest (cairnx-core 0.2.14, convention section 42), which the node no longer asks for: a fill that pays only the
  node's price is mined, pays the seller and delivers nothing. The record builders this package re-exports take the
  caller's fee and do not add it. `docs/POST-QUANTUM.md` names it first among the changes at H.
- `preverifyOffer` and `verifyOfferForFill` take the offer's author (its seller, and its payee when the record names
  none) from csd-crypto `recordAuthor(propose, sourceTx, { height, pqHeight })`, where `height` is the offer's
  merkle-proven inclusion height and H is csd-codec `PQ_HEIGHT`, or `preverifyOffer`'s new option `pqHeight`. Below
  H, and while H is null, the rule is 0.9.3's: the owner of the coin input 0 spends, only when input 0 carries that
  owner's signature; the source tx's txid check is `recordAuthor`'s own. From H the coin's owner is the author
  without a signature only when input 0 has the new form's shape. Through `verifyOfferForFill` every verdict is
  0.9.3's while H is null. A `preverifyOffer` caller with its own light client gets a transient "couldn't prove the
  offer's on-chain author" where 0.9.3 answered otherwise for bodies and heights no node serves: an input 0 prevTxid
  not in 0x lowercase hex or a later input whose scriptSig is not hex (0.9.3: ok), and an inclusion height that is
  not a non-negative safe integer (0.9.3: `ok` without the served offer, a refusal with it).
- `chain.send` builds for the block after the node's tip once H is named, under that block's rules (csd-tx 0.1.28:
  the fee floor, the smallest output and the reward wait from H), and takes `pqHeight` to name H itself. While H is
  null it reads no tip and signs the same bytes as 0.9.3 (5,000 random sends compared, all identical).
- `chain.send` takes `signer` (csd-tx's `TxSigner`, whose `addr` pays) in place of `priv`, exactly one of the two,
  and `height`, the block it builds for; the `/chain` entry exports csd-tx's `curveSigner` and the `SignWith` and
  `TxSigner` types. With both or neither of `priv` and `signer` it signs nothing and reads nothing. `fee` stays
  required. `examples/node-signer.mjs` builds for the next block once H is named and defaults a record's fee to
  cairnx-core's `CONVENTION_MIN_FEE_PROPOSE` and `CONVENTION_MIN_FEE_ATTEST` (the same values as before).
- `@inversealtruism/cairnx-api` 1.0.4, `cairnx-core` 0.2.14, `csd-client` 0.1.24, `csd-codec` 0.1.22, `csd-crypto`
  0.1.25, `csd-light` 0.1.31, `csd-tx` 0.1.28, exact; dev `csd-siwc` 0.1.26. The builders this package re-exports keep
  at least one base unit of change when no output is asked for and refuse a transaction with no outputs, which the
  node refuses at every height; from csd-tx 0.1.28 each takes `height` and `pqHeight` and, with H named and no height,
  refuses.
- The optional peer `@inversealtruism/cairnx-replica` 0.2.3 to 0.2.6 (and the dev dependency), exact. The browser
  entry `/replica` re-exports has type declarations byte-identical to 0.2.4's, and those to 0.2.3's. An app that imports `/replica`
  installs cairnx-replica 0.2.6 with cairnx-core 0.2.14.
- `classifySubmit` carries the node's `code` (its name for a refusal: `node_price`, `min_fee`, `min_output`,
  `duplicate`, `conflict`, or one a later node adds) as `code` on a `rejected` or `duplicate` verdict, as sent. The
  code `duplicate` reads as `duplicate` whatever the node's words, except "submit validation did not finish", which
  stays in flight; every other code leaves the verdict as the text gives it. An answer without a code, or with a
  code that is not a non-empty string, reads as in 0.9.3.
  `test/fixtures/submit-classify-parity.vectors.json` moves to revision 2 with seven coded answers (98 in all).
- The wallet code `KEY_RECORD_REFUSED` (wallet 0.3.7: a page's `propose` or `sealClaim` in the domain `csd.key`,
  refused before it is queued) is named in the SDK's code list; a provider error with it keeps the code, final
  (`retryable: false`), as every code the SDK does not mark retryable.
- `revealClaim` with an empty or non-string txid rejects with a `CairnError` coded `BAD_REQUEST` (final), as the wallet
  refuses a malformed parameter, where it rejected with `UnsupportedMethodError`; the wallet is not asked.
- `chain.send` answers `ok: false` before any request for a `signer` that is not a TxSigner (no 20-byte `addr` or no
  `signInputs`) and for a `pqHeight` that is not a height or null; `preverifyOffer` answers such a `pqHeight` as a
  final `unverified` refusal before any chain read, where it read the chain and answered a retryable miss.

### Docs and internal

- `test/e2e/e2e-siwc.mjs` is removed: it drove the real wallet through the cairn console's sign-in code, which the
  site no longer has, so it could not run. The SDK side of `signInWithCsd` stays in `test/connect.test.ts` (the
  nonce shapes refused before the wallet is asked, the reply passed through) and the verifier's domain, nonce and
  replay checks in csd-siwc's own suites.
- The README and the guide name cairnx-replica 0.2.6 and cairnx-core 0.2.14; the guide's pin example names 0.9.4;
  `docs/architecture.md` describes the author rule of the fill-verify surface and when `chain.send` reads the tip.
- `docs/POST-QUANTUM.md` names the CairnX minimum first among the changes at H, says what 0.9.4 does from H, and
  that csd-codec 0.1.22 carries `PQ_HEIGHT` and `KEY_RECORDS_FROM`; the guide's error contract names
  `KEY_RECORD_REFUSED` and classifies the codes of wallet 0.3.7, `SEAL_UNPROVEN` among those a page never sees;
  the wallet-code snapshot names it as reported otherwise.

## 0.9.3

Wallet contract: as in 0.9.2 (the snapshot files are unchanged). The optional peer cairnx-replica moves to 0.2.3, so
this package installs beside the replica's latest again; the default SPV checkpoint moves from 147,455 to 151,551.

### Changed

- `@inversealtruism/cairnx-replica` 0.2.2 to 0.2.3 (the optional peer and the dev dependency, exact). With 0.9.2, installing
  the replica's latest beside the SDK (`npm i @inversealtruism/cairn-sdk @inversealtruism/cairnx-replica@latest`, or
  `@0.2.3`, or 0.2.3 already installed) ends in `ERESOLVE`; an unversioned install still resolves 0.2.2. 0.2.3 adds the open server (`./server`, `cairnx-replica serve`); the browser entry `/replica` re-exports
  has the same exports and type declarations as 0.2.2, and its dependencies and cairnx-core 0.2.11 peer are this
  package's pins. An app that imports `/replica` installs cairnx-replica 0.2.3 with cairnx-core 0.2.11.
- **The default SPV checkpoint moves from height 147,455 to 151,551**
  (`0x000000000000191f297a249d532f46413a849105441f16bb2abcbd1962eecb94`), the newest entry of
  `@inversealtruism/csd-anchors` 0.1.2 (dev, exact, inlined by the build as before). The header the site serves at
  151,551 has that hash. A cold checkpoint-to-tip seed is 4,096 headers shorter. What a caller sees differently:
  - `index.verifyInclusion(txid)` for **heights 147,455 to 151,550** returns `trustLevel: "proof-consistent"`,
    `included: false`, where 0.9.2 returned `"verified-inclusion"`, `included: true`. The `reason` reads `indexer
    proof only, header at <h> not verified (height <h> is below the SPV checkpoint 151551 (cannot PoW-verify
    backward))`.
  - `verifyOfferForFill` for an offer mined at **147,410 to 151,505** returns `ok: false, trust: "unverified"` (not
    transient) with a reason naming the checkpoint window base 151,506 and `config.spvCheckpoint`. Offers mined at
    151,506 to 151,550 sit inside the 46-header seed window and still verify on this path.
  - Pass `config.spvCheckpoint: { height: 147455, hash: "0x00000000000054b5f8b49ddafb3fdde4054e61eb4505a7ddef509038e467a0fc" }`
    to keep the old anchor.

### Docs and internal

- `scripts/release-gate.mjs` refuses a peer dependency pinned behind the registry's `latest`, so a release does not
  ship already refusing to install beside the replica's latest.
- The header capture the SPV suites drive is re-taken at the new anchor (`test/fixtures/spv-headers-151506-80.json`).
- The README and the guide name cairnx-replica 0.2.3; the guide's pin example names 0.9.3.

## 0.9.2

Wallet contract: as in 0.9.1 (the snapshot files are unchanged). Dependencies move to the csd-sdk packages published
on 2026-11-28; the default SPV checkpoint moves from 145,564 to 147,455 and now comes from
`@inversealtruism/csd-anchors`.

### Changed

- **The default SPV checkpoint moves from height 145,564 to 147,455**
  (`0x00000000000054b5f8b49ddafb3fdde4054e61eb4505a7ddef509038e467a0fc`), the newest entry of
  `@inversealtruism/csd-anchors` 0.1.1, where it was this package's own copy of the site's anchor. A later default
  comes with a release that pins a newer csd-anchors. csd-anchors is a devDependency pinned exactly: the build inlines
  its table into both entries (about 3.5 KB), so an install adds no package and `require()` of the main entry works on
  every Node 22 (csd-anchors itself is an ES module only). The header the site serves at 147,455 has that hash. A cold
  checkpoint-to-tip seed is 1,891 headers shorter. What a caller sees differently:
  - `index.verifyInclusion(txid)` for **heights 145,564 to 147,454** returns `trustLevel: "proof-consistent"`,
    `included: false`, where 0.9.1 returned `"verified-inclusion"`, `included: true`. The `reason` reads `indexer
    proof only, header at <h> not verified (height <h> is below the SPV checkpoint 147455 (cannot PoW-verify
    backward))`.
  - `verifyOfferForFill` for an offer mined at **145,519 to 147,409** returns `ok: false, trust: "unverified"` (not
    transient) with a reason naming the checkpoint window base 147,410 and `config.spvCheckpoint`. Offers mined at
    147,410 to 147,454 sit inside the 46-header seed window and still verify on this path.
  - Pass `config.spvCheckpoint: { height: 145564, hash: "0x00000000000038e17eda58d8bf92a5a908f14af63ea84515a7844bfe0c55f9b4" }`
    to keep the old anchor.
- `DEFAULT_SPV_CHECKPOINT` is deprecated. It keeps its name and type (`{ height: number; hash: string }`) and holds
  the default above; read `ANCHORS` from `@inversealtruism/csd-anchors`, or pass your own `config.spvCheckpoint`.
- Exact pins: cairnx-api 1.0.0 to 1.0.1, cairnx-core 0.2.10 to 0.2.11, csd-client 0.1.20 to 0.1.21, csd-codec 0.1.18
  to 0.1.19, csd-crypto 0.1.21 to 0.1.22, csd-light 0.1.27 to 0.1.28, csd-tx 0.1.24 to 0.1.25; the optional peer and
  dev dependency cairnx-replica 0.2.1 to 0.2.2; dev csd-siwc 0.1.22 to 0.1.23. An app that imports `/replica`
  installs cairnx-replica 0.2.2 with cairnx-core 0.2.11.
- `preverifyOffer` and `cairn.verifyOfferForFill`, with `me` and `tip` at or above `LEGACY_HOLD_SUNSET_HEIGHT`
  (60,044), still refuse a fill of an open CSD offer whose target is the offer id (`ok: false`, no `outputPlan`), now
  through cairnx-core 0.2.11's `fillEndorsement`, which refuses it itself: `endorsement` is `refused` where 0.9.1 kept
  the core's `endorsed`, and the `reason` is `CairnX would refuse this fill (from block 60044 an open CSD offer is
  filled only through a reservation: an attest on the offer id is chain-rejected after the payment moved (reserve the
  offer and attest the fclaim txid)) - do not sign it`. The SDK's own copy of that rule is removed. A reservation's
  fclaim target, taker-bound and token offers, and tips below that height answer as before.
- `IndexerClient.verifyInclusion` answers `not-found` ("merkle branch does not fold to the claimed root") for a
  transaction's branch read at a position it does not hold through an odd level's padding copy (transaction 4 of a
  6-transaction block as position 6), which 0.9.1 returned as `verified-inclusion`: csd-codec 0.1.19's
  `verifyMerkleProof` proves the position. Every honest proof verifies as before.
- Passed through from the pins: csd-client's error for a non-2xx answer also carries `status` and, when it arrives
  within 1 second, `body` (this SDK does not read them; its messages and verdicts are unchanged); `txToNodeJson` from
  `/chain` throws on a field that is not hex, where csd-tx 0.1.24 encoded other bytes (every builder signs first,
  and signing already threw).

### Docs and internal

- The header capture the SPV suites drive is re-taken at the new anchor (`test/fixtures/spv-headers-147410-80.json`),
  and `test/spv-checkpoint.test.ts` checks that the default is csd-anchors' newest entry. `scripts/verify-tarball.mjs`
  checks that both packed entries carry that entry inline and do not import csd-anchors.
- `test/hardening.test.ts` reads every other position below 2 to the power of the branch length, in blocks of 1 to 9
  transactions, as `not-found`.
- AGENTS.md, the guide, the architecture and release notes and the README say where the default checkpoint comes
  from; the guide no longer says a padding position folds.

## 0.9.1

Wallet contract: as in 0.9.0 (the snapshot files are unchanged). Dependencies are unchanged; the optional peer
`@inversealtruism/cairnx-replica` moves from 0.2.0 to 0.2.1. The SPV checkpoint does not move.

### Changed

- `@inversealtruism/cairnx-replica` 0.2.0 to 0.2.1 (the optional peer and the dev dependency, exact): its
  `nameHistory` with `check` no longer serves an address or profile record that a later one supersedes. Its
  dependencies, its cairnx-core 0.2.10 peer and its type declarations are as in 0.2.0, so `/replica` exports the same
  names; an app that installs the replica beside this SDK installs 0.2.1.

- `classifySubmit` reads the node's HTTP 200 `{ ok: false, err: "submit validation did not finish: ..." }` as
  `inflight`, as the wallet does: the node answers it when its check of a submit panicked, which can follow
  admission. `cairn.chain.send` now throws `SubmitInFlightError` `SUBMIT_MAYBE_INFLIGHT` with the signed `nodeJson`
  for it, where 0.9.0 resolved `ok: false`, and `examples/node-signer.mjs` keeps the bytes for `settle`. A caller
  that sent again on that `ok: false` could pay twice.
- `preverifyOffer` and `cairn.verifyOfferForFill`, with `me` and `tip` at or above cairnx-core's
  `LEGACY_HOLD_SUNSET_HEIGHT` (60,044), refuse a fill of an open CSD offer whose target is the offer id (`ok: false`,
  no `outputPlan`), whatever claim the resolver serves: CairnX rejects that fill after the payment moved. 0.9.0
  endorsed it when the served offer had no `claimTxid`, a `claimTxid` equal to the offer id (in either case), or an
  unbounded `claimUntilHeight`. The reason tells the dApp to reserve the offer and pass the reservation's fclaim
  txid as `fillTargetId`. Such a result keeps `endorsement` as cairnx-core returned it (`endorsed`: the core's
  opinion of the served hold alone); `ok` and `reason` are the SDK's verdict, so branch on `ok`. A reservation's
  fclaim target, taker-bound and token offers, and tips below that height answer as before.
- `IndexerClient.verifyInclusion` answers `not-found` ("malformed merkle proof") for a proof whose `pos` is not
  below 2 to the power of its branch length, whose branch is longer than 31 levels, or whose `pos` or `block_height`
  is not a safe integer. 0.9.0 returned a forged `pos` (2, 2^32, 2^53 for position 0 of a two-transaction block) as
  `verified-inclusion`. The bound limits `pos` to the proof's depth; it is not an order proof: where a level pads an
  odd count, a position in the padding still folds (transaction 4 of a 6-transaction block as position 6).
- `content.get` and `content.getBytes` resolve `null` only on a 404. A 429, a 5xx or another status throws
  `HttpError` (code `HTTP_ERROR`) and an unreachable origin rejects with the fetch error, as the guide said; 0.9.0
  returned `null` for all of them, so a feed past the origin's rate limit showed content as missing. A caller that
  read `null` as "try later" now gets the error.
- The facade's light client reseeds from the checkpoint only when the chain moved (csd-light's broken prev link past
  the cached tip, or the near-tip re-check's mismatch). A refused tx or block read and a device clock more than 2
  hours behind keep the cache and surface as themselves; 0.9.0 re-synced from the checkpoint on every such call.
- `IndexerClient.addressUtxo` throws `HttpError` when the first page is not an array (a 200 `{ ok: false }`), as a
  later page already did; 0.9.0 returned that body as the rows.
- `NamesClient.allNames` throws `INVALID_QUERY` before any request for a `maxPages`, `maxRows` or `restarts` that is
  not a whole number of 0 or more: `NaN` or `Infinity` left 0.9.0's walk without a bound, and a negative or
  fractional value is refused with them. A string of digits (`"5"`, from a JavaScript caller) is read as that
  number, as 0.9.0 took it; any other string (`"05"`, `"1e3"`) is refused.

### Docs and internal

- `test/fixtures/submit-classify-parity.vectors.json`: 91 submit answer shapes with this SDK's verdict and the
  wallet's, pinned in `test/submit-classify-parity.test.ts` by sha256
  `003f8fb28cc5dfece3f540c55789409153a203ec3b216351fc0f981cc76f93fc`; a wallet change can pin the same bytes (wallet
  master does not yet). The 12
  shapes where the two differ are non-2xx answers whose body csd-client does not hand the SDK, and an `err` that is
  not a string; each carries a note.
- A test pins `preverifyOffer`'s trust-level condition (an inclusion answered as included but not PoW-verified).
- Three maintainer harnesses (`names-buy-e2e`, `ux-live-readonly`, `ux-openlane-buy`) no longer fall back to a
  committed `GATE_PW`; they stop when it is unset.
- The guide and the README: what a cold sync from the checkpoint costs as it ages, the replica peer's exact
  version, the codes list, and the sentences the code contradicted.

## 0.9.0

Wallet contract: as in 0.8.7 (`test/types/wallet-codes.ts` and `wallet-params.ts` are unchanged since it). Its 44
error codes equal the table in `WALLET-ERROR-CODES.md` at Cairn Wallet `v0.3.5` (compared 2026-11-23, after the
release). Whether the sample ran against a wallet for this release is not recorded.

### Added

- `@inversealtruism/cairn-sdk/replica`: `@inversealtruism/cairnx-replica` 0.2.0's browser entry, re-exported whole
  (`export *`), so an app reads one vocabulary: `open`, `hosted`, `hostedBlocks`, `idbStore`, the witnesses, the
  verdict codes `NOT_VERIFIED_CODES` and `NOTE_CODES`, `levelOf`, `proofOf` and the answer types, the replica's own
  objects. cairnx-replica is an optional peer dependency (exact, `peerDependenciesMeta.optional`): an app that does
  not import `./replica` installs and loads nothing of it, and no other entry imports it. ES module only, as the
  replica is: TypeScript refuses it from a CommonJS file under `module: "node16"` (TS1479), and `require()` loads it
  on Node 22.12 and later only. The guide has an example ("A replica"); the install line names cairnx-core 0.2.10
  with the replica. From cairnx-replica 0.2.0 note codes are an open set (a minor version may add one); 0.2.0's
  `NOTE_CODES` holds 14, `SOURCE_FAILING` among them, and the entry has `FAILING_MS`, `READ_ADVANCE_MS`,
  `STALE_MAX_MS` and `heldReplay`, which 0.1.0's browser entry lacked.
- `cairn.names.allNames(opts)`: every row of the names list from one state, `{ source, rows, at }`, with the read
  API's rules inside it. It sends page 1's `at` with every later page; a 409 starts again from page 1 under the newest
  state, at most `restarts` times (default `WALK_RESTARTS_MAX`, 3), then throws `CairnError` `WALK_RESTARTS`; a page
  that makes no progress (an empty page with a `next`, a `next` equal to the cursor just sent or to an earlier one of
  the walk, a later page naming another `at`) throws an `HttpError` for a malformed answer; more than `maxPages`
  (default `WALK_MAX_PAGES`, 1,000) pages or `maxRows` (default `WALK_MAX_ROWS`, 100,000) rows throws `WALK_LIMIT`;
  a page 1 whose `at` cannot be sent back throws `SNAPSHOT_UNPINNED`. On a front door without the read API it is one
  read of the legacy list. Types `NamesWalk`, `NamesWalkOptions`; new codes `WALK_LIMIT`, `WALK_RESTARTS`,
  `SNAPSHOT_UNPINNED`.
- A page carries `source`, `"v1"` or `"legacy"` (type `PageSource`), so `at: null` on a v1 page whose snapshot cannot
  be pinned is told apart from a legacy page.
- The root entry re-exports cairnx-api's `NameRow` as a type, now that cairnx-api 1.0 is the read API's contract.
  Not its `At`: `./replica` exports the replica's own `At`, another type.

### Changed

- `@inversealtruism/cairnx-api` 0.1.2 to 1.0.0 and `@inversealtruism/cairnx-core` 0.2.9 to 0.2.10 (cairnx-api 1.0.0
  and cairnx-replica 0.2.0 peer on 0.2.10 exactly). For a 0.8.8 user cairnx-core moves from 0.2.8 to 0.2.10; an app
  that pins its own cairnx-core moves with it or installs a second copy. No export of this SDK was removed or
  renamed, and the minimum Node stays 22.
- `namesPage` takes `order: "length"` (shortest first, then bytewise), the order cairnx-api 1.0.0 adds; the legacy
  fallback pages it with the same codec.
- A page's `at` keeps any `rev` in cairnx-api 1.0.0's token grammar (1 to 64 ASCII letters, digits, `.`, `_` and
  `-`) and sends it back unchanged on the next read. Under 0.1.2's parser only 16 lowercase hex digits were kept, so a
  server that emits another token would have given every page `at: null` and no pinned walk.

### Docs and internal

- `scripts/check-consumer-types.mjs` runs a fourth consumer, node20 CommonJS, over every subpath; node16 CommonJS
  leaves out `./replica`, which TypeScript refuses there (TS1479) because the replica is ESM only.
  `test/packed-replica.test.mjs` installs the packed package with and without the peer. `test/doc-snippets.test.mjs`
  type-checks the guide's `allNames` and replica blocks under strict settings against the built package.

### Added in 0.9.0 from the unreleased work after 0.8.8

- `cairn.names.namesPage(opts)`: a typed page of the names list from the CairnX read API, version 1
  (`/api/cairnx/v1/names`), with `keys`, `after`, `limit`, `at`, `owner`, `status` and `order`; it returns
  `{ rows, next, at, total? }` with rows of `NameRow` from `@inversealtruism/cairnx-api`. Options are checked with
  cairnx-api's `parseQuery` before a request; a refused one throws a `CairnError` with the new code `INVALID_QUERY`.
- `cairn.names.lookup(name)`: one name over `names?keys=<name>`, `{ name, row, resolved, at }`, where `resolved` is
  cairnx-core's `resolveNameIn` over the row.
- Fallback for both: on a front door without the read API, a 404 for `/api/cairnx/v1/names` (the answer of a host
  older than the read API, and of cairn's proxy for a resolver without the v1 mount), the read is answered from the
  legacy list `/trade/api/cairnx/names`, sorted and paged with cairnx-api's cursor codec, `source: "legacy"` and
  `at: null`. Every other answer that is not a page (a 400, 409, 429, a 5xx, a body that is not a page, a timeout, a
  network error) is thrown. A read with `at`, `owner` or `status` has no legacy answer and throws the read API's
  error. The guide states the rule ("Names: pages and lookups").
- Validation at the door: a v1 `next` that is not a cursor of the order asked, and a legacy row without what the
  order sorts on (a name; a height for `newest`), make the answer malformed (`HttpError`), never the caller's
  `INVALID_QUERY`.
- A page's `at` is kept only when cairnx-api's parser takes it back as the next read's `at`; any other `at` gives the
  page `at: null`. `allNames` is the walk; the guide uses it.
- Types: `NamesPage`, `NamesPageOptions`, `NameLookup` from the root entry.
- New dependency `@inversealtruism/cairnx-api` (exact). Every 0.8.8 call is unchanged: `names()`, `resolve()`,
  `name()` and the rest read the legacy routes as before.

### Docs and internal, from the unreleased work after 0.8.8

- `test/names-v1.test.ts` runs both calls on answers of the live front door recorded on 2026-11-22
  (`test/fixtures/apiv1-names-2026-11-22.json`), each fallback cause, the reads without fallback, and every page of
  walks in all three orders against cairnx-api's own handler over the same rows.
- `test/packed-testing.test.mjs` packs this package with `pnpm pack`, installs the tarball into a throwaway project
  and imports `@inversealtruism/cairn-sdk/testing` there as an ES module and with `require()`: connect, the address,
  sign-in, a send with its txid, a rejection and a locked wallet, through `WalletConnection` from the packed root
  entry. `scripts/check-consumer-types.mjs` exports the install step it shares with that test (`installPackage`).

## 0.8.8

Wallet contract: as in 0.8.7 (the snapshot files are unchanged since it; this line was added after the release).
Whether the sample ran against a wallet for this release is not recorded.

### Added

- `web+csd:` links: `parseCsdLink(input)`, `formatCsdLink({ name, path? })` and `csdLinkToHttps(link, origin)` from the
  root entry, with the types `CsdLink`, `CsdLinkParse` and `CsdLinkCode` (`src/csdlink.ts`). Grammar
  `web+csd:<name>[/<path>]`: the scheme and the name read ASCII case-insensitively, the name returned lowercase and
  checked with cairnx-core's `isName` (non-ASCII refused, never folded onto an ASCII name), the path RFC 3986
  unreserved characters in non-empty segments that are not only dots, at most 256 characters, no percent-encoding,
  no `//` form, no query or fragment, the input at most 297 characters. A link opens a name page and authorizes
  nothing. `parseCsdLink` returns `{ ok: false, code, reason }` and does not throw; `formatCsdLink` and
  `csdLinkToHttps` throw a `CairnError`. New codes `LINK_SCHEME`, `LINK_AUTHORITY`, `LINK_QUERY`, `LINK_NAME`,
  `LINK_PATH`, `LINK_TOO_LONG`, `LINK_ORIGIN`. `csdLinkToHttps` gives `<origin>/names#/name/<name>[/<path>]` for an
  https origin the caller passes. The ABNF and the codes are in the guide ("Links"); `test/vectors/csd-link.json`
  and `test/csd-link.test.ts` (the vectors and a seeded property loop) pin them.
  An https link with a path opens the right page only once the site splits that route at the first `/`; the site
  reads everything after `#/name/` as the name today, so this release follows that site change.

### Changed

- **`DEFAULT_SPV_CHECKPOINT` moves from height 131,996 to 145,564**
  (`0x00000000000038e17eda58d8bf92a5a908f14af63ea84515a7844bfe0c55f9b4`), copied from cairn's
  `public/trade/swapguard.js` (cairn `cdb79bbc`, release 0.5.50, where the site's anchor is this one). The header the site
  serves at 145,564 has that hash. A cold checkpoint-to-tip seed is 13,568 headers shorter. What a caller sees
  differently for **heights 131,996 to 145,563**:
  - `index.verifyInclusion(txid)` returns `trustLevel: "proof-consistent"`, `included: false`, where 0.8.7
    returned `"verified-inclusion"`, `included: true`. The `reason` reads `indexer proof only, header at <h>
    not verified (height <h> is below the SPV checkpoint 145564 (cannot PoW-verify backward))`.
  - `verifyOfferForFill` for an offer mined at 131,996 to 145,518 returns `ok: false, trust: "unverified"`
    (not transient) with a reason naming the checkpoint window base 145,519 and `config.spvCheckpoint`. Offers
    mined at 145,519 to 145,563 sit inside the 46-header seed window and still verify on this path.
  - Pass `config.spvCheckpoint: { height: 131996, hash: "0x00000000000004a739bc4251993bc0a3b425d8cb1bee686f6d70bbd500a9fcc3" }`
    to keep the old anchor.
- `@inversealtruism/cairnx-core` 0.2.4 to 0.2.8. Its root exports only grow (event, hash, reason-code, gate and
  forward-resolution exports); `isName`, `NAME_RE`, the fill predicates and the types this SDK re-exports keep their
  declarations. It now declares `@noble/hashes` 1.8.0, which csd-codec already pins, so no package enters an install.
  Alone, this re-pin leaves the built `dist/` byte-identical to the 0.2.4 build (cairnx-core stays external).

## 0.8.7

Wallet contract: Cairn Wallet 0.3.3 (params and the provider method list); error codes as listed in the wallet's
`WALLET-ERROR-CODES.md` at master `f695b6f`, plus `FILL_ALREADY_SENT` from its next release.

### Added

- `classifySubmit(outcome)`, exported from the root and `/chain` entries with the types `SubmitOutcome` and
  `SubmitVerdict`: the one reading of what a submit attempt produced (`{ answer }` for a 2xx body, `{ error }` for
  what it threw; a parsed body, not a fetch `Response`). `accepted` is the body's own `ok: true`; `duplicate` is
  `ok: false` whose `err` contains "already present" (a node holds these bytes; matched as the wallet's
  `isSubmitDuplicateErr`); `rejected` is `ok: false` with the node's `err` text otherwise ("missing utxo",
  "mempool conflict: ..."), or HTTP 400, 413 or 429 from any sender (cairn-substrate.com answers 400 and 429
  before it forwards a submit, nginx or Cloudflare a body cap with 413; behind a front of your own that can answer
  them after forwarding, treat a `rejected` verdict with a `status` as in flight); `inflight` is everything else:
  no answer, a timeout, a 5xx, any other status (3xx and 408 included), a 2xx body without its own boolean `ok`
  (`{}`, `[]`, a string, a number, `true`, `null`, a `Response`), and `ok: false` without the node's `err` text
  (the hosted proxy's own `{ ok: false, error }` bodies, handed on at 200 by a relay). A refused answer to a resend
  of stored bytes decides nothing ("missing utxo" when the first copy was mined meanwhile); look the txid up. It
  does not throw, whatever the body, the thrown value or the argument.
- Two wallet codes in `CairnErrorCode`, both final (`retryable: false`, kept as sent, as 0.8.6 already kept them):
  `SEAL_UNKNOWN` (sent from the wallet release after 0.3.3: `revealClaim` for a txid this account holds no sealed
  claim for; 0.3.3 sends that refusal without a code, which reads `UNKNOWN`) and `FILL_ALREADY_SENT` (the wallet's
  next release: this account's earlier fill of the same target was sent less than 30 minutes ago and is not seen
  applied; nothing was signed; do not ask again on a timer, look the earlier fill up). Wallets 0.3.2 and 0.3.3
  refuse only the partial offer-id case of a repeated fill, as `VERIFY_UNAVAILABLE`, which this SDK marks
  retryable; they sign a repeated whole-offer or reservation fill, and the wider refusal comes with the next
  wallet release. Compared with the wallet's whole `WALLET-ERROR-CODES.md` (master `f695b6f`): no other code is
  missing; `UNKNOWN_KIND` is reported as `UNSUPPORTED_METHOD` and `RESERVATION_UNCONFIRMED` never reaches a page.
  `test/types/wallet-codes.ts` snapshots the table, and `pnpm typecheck` fails on a code `src/errors.ts` does not
  name.

### Changed

What a `Chain.send` caller sees after signing, against 0.8.6. The rule: every answer `classifySubmit` reads as
`inflight` or `duplicate` now throws `SubmitInFlightError` with the txid and `nodeJson`, whatever 0.8.6 did with
it; the cases that changed are these:

- The node's "already present" answer throws `SubmitInFlightError` with code `SUBMIT_DUPLICATE`, the signed
  `txid` and `nodeJson`; it resolved `ok: false`, which a caller could read as a failure and send again from
  other coins.
- A 2xx body without the node's verdict (`{}`, `[]`, a string, a number, `true`, `false`, `ok` not a boolean)
  throws `SubmitInFlightError` with code `SUBMIT_MAYBE_INFLIGHT`; it resolved `ok: true`. A body of `null` throws
  the same; it threw a plain `TypeError` (code `UNKNOWN`).
- `ok: false` without the node's `err` text (`{ ok: false }`, `{ ok: false, error: "node unreachable" }`, an `err`
  that is `null`, empty or not a string) throws `SUBMIT_MAYBE_INFLIGHT`; it resolved `ok: false`.
- HTTP 300, 304, 408 and every 4xx other than 400, 413 and 429 throw `SubmitInFlightError`
  (`SUBMIT_MAYBE_INFLIGHT`); they threw a final `CairnError` `SUBMIT_REJECTED`. csd-client marks every status
  below 500 `terminal`, and a front that answers 408 may have forwarded the transaction. (fetch follows 301, 302,
  303, 307 and 308 itself.)
- Unchanged: the node's `ok: true` resolves `ok: true` with the locally signed `txid`; the node's refusal resolves
  `ok: false` with `submitResult`; a 400, 413 or 429 throws `SUBMIT_REJECTED`; no answer, a timeout or a 5xx
  throws `SUBMIT_MAYBE_INFLIGHT`. The result type is the same.
- What a caller edits: handle `SubmitInFlightError` with either code by looking `e.txid` up (and resending
  `e.nodeJson` only once the chain shows it did not land); the `ok: false` branch no longer sees "already present"
  or a body without the node's `err`.

Dependencies: csd-light 0.1.26 to 0.1.27 (registry shasum `f7940f4bb8fcfbf1c40ad1a6d3abe0a23de84453`); nothing
else moves, since 0.1.27 depends on csd-codec 0.1.18 and csd-client 0.1.20, this package's pins, and the tree keeps
one csd-codec and one csd-crypto. csd-light 0.1.27's change, as its CHANGELOG states it: `verifyTxInclusion`
(which `verifyOfferForFill` and `preverifyOffer` run) refuses as a body mismatch a served transaction whose fields
are not in the node's text form; bodies a node serves are unaffected.

### Docs and internal

- `docs/SDK-GUIDE.md`: under CommonJS an error thrown by a `Chain` from `/chain` is not `instanceof` the root entry's
  classes (each CommonJS entry carries its own copy; 0.8.6 is the same): branch on `e.code` and `e.maybeSent`.
  `test/cjs-chain-errors.test.mjs` pins it on `dist/`.
- `docs/SDK-GUIDE.md`: `outputPlan` values are `bigint`; the guide says how to pass them to `fillOffer`'s
  safe-integer `number` values (`Number(value)` after a `Number.MAX_SAFE_INTEGER` check), where a decimal string is
  taken (`value.toString()`), and not to `JSON.stringify` the plan. `docs/architecture.md` counts 8 entry points.
- `scripts/release-gate.mjs` (repo-only, not in the tarball) ties a release to a commit; `verify-tarball.mjs` ties
  a tarball to the tree on disk and calls git 0 times. Before the publish it refuses a tree with any local change
  (untracked files counted whatever `status.showUntrackedFiles` says, and no file marked assume-unchanged or
  skip-worktree), a HEAD off the first-parent line of `refs/remotes/origin/master` and a version already on the
  registry, runs the repo's whole check, packs, runs `verify-tarball.mjs` on that tarball, requires the tree clean
  and HEAD unchanged after it, and writes `<dir>/release-gate.json` with the commit and the digests;
  `--compare <dir>` after the publish requires the registry's `dist.shasum` and `dist.integrity` to equal the
  recorded digests. It runs when started through a symlinked path, and refuses an `--out` inside the checkout.
  `docs/release.md` and the release steps of `AGENTS.md` describe that path, including where the package-age
  exemption goes (the re-pin, not the gate's frozen install). `test/release-gate.test.mjs` runs each guard in
  scratch git repositories with the registry stood in, and starts the script as a command by its real path and
  through symlinks.
- `examples/node-signer.mjs` answers a submit in the wallet's nested shape with the wallet's codes, so
  `WalletConnection` turns them into the same errors as the wallet's, and decides with `classifySubmit`; it no
  longer repeats the rule. An in-flight or duplicate verdict throws `SubmitInFlightError` (`SUBMIT_MAYBE_INFLIGHT`,
  `SUBMIT_DUPLICATE`) with the txid, a rejected one a final `CairnError` `SUBMIT_REJECTED`. The 0.8.6 example threw
  a plain `Error` (code `UNKNOWN`), and a bot that sent again after it built a second transaction from other coins.
  Its message for a body without a verdict is no longer built with `JSON.stringify`, which threw on a body holding
  an integer above 2^53 before the signed bytes were kept. A new `provider.settle(txid)` is what a caller does
  instead of sending again: it waits for the txid to be mined, resends the same signed bytes once if it is not,
  and resolves `false` when the outcome is still unknown. The signed bytes live only in that provider's memory;
  the header says what a caller records. An accepted submit resolves with the locally signed txid, not the one
  the proxy echoes. `test/examples.test.mjs` requires the example to agree with `Chain.send` on every answer in
  its table and to hold no copy of the rule.
- `examples/hello-csd/app.ts` builds the proposals list from text nodes; the tip height and each proposal's height,
  as served, went into `innerHTML` unescaped.
- `examples/integrate-wallet/app.ts`: after `WALLET_TIMEOUT` the message tells the user to reject the request still
  open in the wallet before checking the history, as the guide says. Guide step 8 says the same, and the "Typed
  errors" snippet handles `SubmitInFlightError` before its `switch`.
- `test/examples.test.mjs` runs the node-signer against a stub node, and bundles both browser samples and runs them
  in Node against a stub DOM and fetch.

## 0.8.6

Wallet contract: Cairn Wallet 0.3.3 (error codes, params and the provider method list), as in 0.8.5.

### Added

- `@inversealtruism/cairn-sdk/testing`, a new subpath: `mockCairnProvider(options)`, a mock of the wallet's
  provider for an integrator's tests (no key, signs nothing), and `installMockCairn(target, provider)`, which sets
  `target.cairn` with the wallet's discovery handshake and returns an uninstall function. Types: `MockCairnProvider`,
  `MockCairnOptions`, `MockAnswer`, `MockMethod`, `MockCall`, `MockCapabilities`, `MockCairnTarget`,
  `DisconnectReason`. README and the guide have a "Testing your integration" section. No dependency added; the
  main entry's bundle is unchanged apart from the version string.

### Docs and internal

- `test/connect.test.ts` drives the exported mock instead of its own copy; its 95 assertions are unchanged.
  `test/types/wallet-params.ts` adds the wallet's `getCapabilities().methods` (v0.3.3), which
  `test/testing.test.ts` requires the mock to advertise.

## 0.8.5

Wallet contract: Cairn Wallet 0.3.3 (error codes and params). The param snapshot was compared by hand with the
wallet's v0.3.3 readers (`src/core/signfields.ts`, `src/core/siwcparams.ts`); the sample was not run against the
wallet for this patch.

### Changed

- **`DEFAULT_SPV_CHECKPOINT` moves from height 115,403 to 131,996**
  (`0x00000000000004a739bc4251993bc0a3b425d8cb1bee686f6d70bbd500a9fcc3`), copied from cairn's
  `public/trade/swapguard.js` (cairn `2387a2b4`, where the site's anchor moved on 2026-11-14; 0.8.3 and 0.8.4
  shipped after that move without the copy). The hash was checked against three local nodes, and each serves it at
  that height. A cold checkpoint-to-tip seed is 16,593 headers shorter. What a caller sees differently for
  **heights 115,403 to 131,995**:
  - `index.verifyInclusion(txid)` returns `trustLevel: "proof-consistent"`, `included: false`, where 0.8.4
    returned `"verified-inclusion"`, `included: true`. The `reason` reads `indexer proof only, header at <h>
    not verified (height <h> is below the SPV checkpoint 131996 (cannot PoW-verify backward))`.
  - `verifyOfferForFill` for an offer mined at 115,358 to 131,950 returns `ok: false, trust: "unverified"`
    (not transient) with a reason naming the checkpoint window base 131,951 and `config.spvCheckpoint`. Offers
    mined at 131,951 to 131,995 sit inside the 46-header seed window and still verify on this path.
  - Pass `config.spvCheckpoint: { height: 115403, hash: "0x00000000000052e29166597d598827b137af1dea7542123b848637fee0b67347" }`
    to keep the old anchor.

### Docs and internal

- The header capture the SPV suites drive is re-taken at the new anchor
  (`test/fixtures/spv-headers-131951-80.json`, one read-only `GET /api/headers/131951/80`, stored verbatim), and
  the four suites that use it name the new heights. No assertion changed.
- `test/types/wallet-params.ts` names the wallet version it was compared with, 0.3.3. The params a page may send
  are the ones 0.3.2 accepted; the wallet now defaults a missing `fillOffer` `outputs` to an empty list, and the
  SDK type keeps `outputs` required. The wallet's two new codes, `BAD_REQUEST` and `WALLET_RELOADED` (now sent as a
  code as well as the message prefix), were already in `CairnErrorCode`.
- `AGENTS.md` keeps the rules and commands; module, SPV and release detail moved to `docs/architecture.md` and
  `docs/release.md`.

## 0.8.4

Wallet contract: Cairn Wallet 0.3.2 (error codes and params), as in 0.8.3. The sample was not run against the
wallet for this patch.

### Changed

- `signInWithCsd` refuses a missing or malformed nonce with code `BAD_REQUEST` (a final `CairnError`) instead of
  `UNSUPPORTED_METHOD` (`UnsupportedMethodError`), the code that elsewhere means the wallet is too old for a
  method. A site that issued UUID nonces and branched on `UNSUPPORTED_METHOD` told its users to update their
  wallet when its own server was at fault. Code that branched on `UNSUPPORTED_METHOD` or `UnsupportedMethodError`
  for this case must branch on `BAD_REQUEST`; nothing else about the refusal changed (the wallet is still not
  asked).

### Docs and internal

- `src/errors.ts` drops two code tables (`NESTED_TERMINAL`, 23 codes, and `NATIVE_CODES`, 6) whose branches
  returned what the pass-through added in 0.8.3 returns for the same code: a final `CairnError` with the code kept.
  No behaviour change; the existing tests are unchanged and pass. A new final wallet code needs only its
  `CairnErrorCode` entry.
- The SDK's own code tables and `SubmitInFlightError`'s code parameter are typed with an unexported closed union
  of the listed codes, so a misspelt code there fails typecheck again (the open `string` member on
  `CairnErrorCode` had switched that off in 0.8.3). `CairnErrorCode` itself is unchanged.
- `test/types/wallet-params-0.3.2.ts` is now `test/types/wallet-params.ts`, and it and AGENTS.md say what it
  checks: SDK param types against a hand-written snapshot of the wallet's params, not against the wallet. Its six
  checks that each provider method takes the matching param type, which the interface states literally, are gone.
- Guide step 8 says which code a failed read carries: `HTTP_ERROR` for an HTTP status from the indexer, content
  or names routes, `UNKNOWN` for a failed chain read or no answer (it said `UNKNOWN` for every failed read). The
  integration sample prints an `HTTP_ERROR` as a failed read, not as a wallet error.
- README and the guide no longer state which wallet version a release was tested with; the release steps did not
  keep that current. Each CHANGELOG entry carries it.

## 0.8.3

Tested with Cairn Wallet 0.3.2.

### Added

- `docs/SDK-GUIDE.md` has an "Integrate the wallet" section, and `examples/integrate-wallet/` is its runnable
  sample: a page and a sign-in server covering detect, connect, balances (CSD and tokens), sign-in verified on
  the server, a CSD send, a token send (cairnx-core `transfer()` plus `wallet.propose`), and the no-wallet, locked,
  rejected and account-changed cases. Every example now imports the package by its published name (`hello-csd`
  imported `../../src`, `read-only.mjs` and `node-signer.mjs` imported `../dist`); `test/examples.test.mjs`
  typechecks them, loads the module examples, bundles the browser sample and runs the sample server's sign-in.
- README: all six examples are listed; the claim that the wallet injects on every site is replaced by where it
  injects (the top frame of https pages and of http pages on localhost and 127.0.0.1); it says there is no
  `signMessage`, and which wallet version this release was tested with.

### Fixed

- A CommonJS TypeScript project (`--module node16`, a `.cts` file or `"type": "commonjs"`) can import the package:
  each subpath of the `exports` map now gives `import` and `require` their own types (`dist/*.d.ts` and
  `dist/*.d.cts`). In 0.8.2 `require` got the ESM `.d.ts`, so tsc failed with TS1479 on every subpath, although the
  `.d.cts` files shipped. Runtime `require()` and `import` are unchanged. `scripts/verify-tarball.mjs` now also
  typechecks a consumer of the tarball under node16 CommonJS, node16 ESM and bundler resolution.
- A wallet error code this SDK release does not list stays on the error: `errorCode(e)` and `e.code` return the
  code the wallet sent, with `retryable: false`, where 0.8.2 flattened it to `UNKNOWN`. `CairnErrorCode` gains a
  `string` member for that, so a `switch` over it can no longer be exhaustive (one with a `never` default stops
  compiling), a comparison with a misspelt code (`errorCode(e) === "USER_REJECTD"`) compiles where 0.8.2 reported
  TS2367, and a `Record<CairnErrorCode, T>` no longer requires every key; branching on the listed codes is
  unchanged. A reply naming a code only the SDK assigns
  (`WALLET_TIMEOUT`, `NOT_INSTALLED`, `HTTP_ERROR`, `CONTENT_VERIFICATION`, `CONTENT_NOT_JSON`, `UNKNOWN`) still
  reads `UNKNOWN`.
- `SUBMIT_MAYBE_INFLIGHT` and `SUBMIT_DUPLICATE` throw a `SubmitInFlightError` (`maybeSent: true`) wherever the
  reply carries them, on the outer envelope as well as nested. Wallet 0.3.2 sends them nested only; an outer one
  read `UNKNOWN` in 0.8.2 and would have been a plain `CairnError` with the new code pass-through.
- `FILL_IN_PROGRESS` (wallet 0.3.2: another fill request for the same target is open in the wallet; nothing was
  signed for this one) is listed and final (`retryable: false`). It read `UNKNOWN` in 0.8.2.
- `signInWithCsd` refuses a nonce that is not at least 8 ASCII letters and digits (a `crypto.randomUUID()` with
  its hyphens, for one) with `UnsupportedMethodError` before the wallet is asked. The wallet applies that rule
  (csd-siwc's) only after the user approved, and then answered `INTERNAL`; 0.8.2 checked only that the nonce was
  not empty. A `generateNonce()` value from csd-siwc passes as before.
- `isInstalled()` stays synchronous; its documentation now says what it reads. The wallet injects after the
  page's startup (absent at DOMContentLoaded, present at `load`), so a startup `isInstalled()` reads `false` for
  a user who has the wallet. Use `detectProvider()` or `getWallet()` (they wait up to 3 s for the wallet's
  announcement) to decide that the wallet is missing; the guide's "Integrate the wallet" section does.
- Five error messages and the node-signer example's status line no longer contain an em dash (a colon or a
  semicolon instead): `NotInstalledError` outside a browser, the three "this wallet predates ..." refusals and
  `ContentVerificationError`. The codes are unchanged; branch on them, not on the text.
- `ProposeParams` matches what the wallet's `propose` accepts: `fee` is optional (omitted, the wallet signs its
  Propose fee floor, the fee its approval window shows) and `outputs?: { to, value }[]` pays CSD in the same
  transaction (the approval window lists those outputs). `wallet.propose` passes both through unchanged; in 0.8.2
  the type required `fee` and had no `outputs`, so either call needed a cast.
- `AttestParams.fee` is optional too: omitted, the wallet signs its Attest fee floor. Every dApp param type
  (propose, attest, fillOffer, sealClaim, send, revealClaim, signInWithCsd) now matches what wallet 0.3.2 accepts,
  pinned by `test/types/wallet-params-0.3.2.ts` in `pnpm typecheck`; the other five already did. The
  `examples/node-signer.mjs` provider signs the node's Propose or Attest floor when `fee` is omitted, as the
  wallet does, instead of failing its build with "fee out of range". Type break for a custom provider, test
  stand-in or wrapper: code that reads `ProposeParams.fee` or `AttestParams.fee` as a `number` now fails with
  TS2345 or TS2322; default it as the wallet does.
- The wallet's code-less `WALLET_RELOADED: ...` reply (the extension was updated or reloaded under the page; the
  request never reached the wallet) throws code `WALLET_RELOADED`, final. It read `UNKNOWN` in 0.8.2. A wallet that
  sends the same reply with the code `WALLET_RELOADED` (the next wallet release) maps to the same code.

## 0.8.2

### Changed

- `cairn.verifyOfferForFill` no longer answers `transient` on every call for an offer mined more than 256 blocks
  above the SDK's cached header tip (an instance alive for about 8.5 hours or more, or one whose header pre-warm
  failed). csd-light syncs on demand only within 256 blocks; past that the fill check now reads the node tip once,
  syncs the header cache to it through `/api/headers` (512 headers a request), and asks again. That is the only
  added cost, paid once per such gap; a check on a fresh cache adds no request. A tip read that fails (a 403 or
  any other error) answers `transient` and keeps the header cache instead of reseeding it.
- Concurrent `cairn.index.verifyInclusion` and `cairn.verifyOfferForFill` calls on one `Cairn` instance share the
  header sync: the facade's light client runs one `sync` at a time, and a call that finds one in flight waits for
  it and then syncs only what is still missing. Before, csd-light refused the second of two overlapping syncs
  (`out-of-order ingest`), which read as a reorg and reseeded the header cache from the checkpoint (one
  `/api/headers` request per 512 headers up to the tip), once per extra concurrent call, for example a page that
  checks several offers with `Promise.all` after an idle spell. Concurrent calls that meet one structural fault
  (a reorg or a bad header in the shared sync) also share one reseed instead of reseeding once each.
- The near-tip reorg re-check of `cairn.verifyOfferForFill` also runs when the node serves the containing height as
  a JSON string, and a containing height that is not an integer answers `trust: "unverified"`.
- `preverifyOffer` and `cairn.verifyOfferForFill` take optional `me` (the address that signs the fill), `tip` (the
  chain tip height) and `fillTargetId` (the proposal id the attest targets). With `me`, `tip` and `pay` they run
  cairnx-core's `fillEndorsement` over the served state after the binds: an offer bound to another taker, an open
  CSD offer the caller holds no live claim or reservation on, or an attest target the offer's routing rejects
  answers `ok: false` with `CairnX would refuse this fill (<reason>) - do not sign it` and no `outputPlan`
  (`sized: false`), as a served status other than `open` does. The result then carries `endorsement` (`{ verdict,
  reason }`) and `fillTarget`. A token-priced want is `not-endorsable`, never refused. The claim fields the
  endorsement reads (`claimedBy`, `claimUntilHeight`, `claimTxid`) are resolver-served, like `paid`: a resolver
  that serves `claimedBy` as the caller turns `refused` into `endorsed`.
  `me` without `tip` or `pay` answers `ok: false` ("invalid fill inputs: ..."), as does the endorsement without a
  served offer. Without these inputs nothing new is refused by them, and `ok` still says only that the record
  is proven.
- With `me` and `tip`, a fill too close to the offer's expiry is refused: cairnx-core 0.2.4's
  `offerFillTooLate(expiresAt, tip)` is true once the offer's last live block (`expiresAt - 1`) is fewer than
  `FILL_TIP_MARGIN` (4) blocks above `tip`, and the result answers `ok: false` with no `outputPlan` (`sized: false`)
  and `the offer's last live block <h> leaves less than the 4-block cushion above tip <tip>, so the fill is too close
  to the offer's expiry - do not sign it`. `fillEndorsement` does not check expiry. A fill not mined by that block is
  refused by the node; for an offer anchored before V22 whose expiry the v2.1 cap shortened, the resolver expires the
  offer while the node still mines its attests, so a late fill there pays and delivers nothing. Without `me` and
  `tip` nothing new is refused; compare `expiresAt` with your tip.
- With `pay`, the result carries `sized` (`true` when `outputPlan` holds the proven outputs for that pay).
  A partially fillable offer stays unsized, but with a served offer carrying its `paid` and `delivered` a pay
  that cairnx-core's `previewFill` says delivers nothing (below the minimum, or zero tokens) is refused: `this pay
  would not deliver against the offer's served progress (<reason>) - refusing (the CSD would be lost)`. Before,
  such a pay answered `ok: true, trust: "verified"`, and CairnX keeps the CSD of that fill.
- A served offer status other than `open` is refused whether or not `pay` is given: `the resolver serves this offer
  as <status>, not open - refusing (CairnX does not apply a fill of it)`. Before, without `pay` it answered
  `ok: true`, and with `pay` the reason was `this pay would not deliver against the proven offer (not-open) - ...`.
- On a token-priced offer, `plannedOutputs` with a positive CSD leg is refused (`the offer is token-priced, so a
  fill moves no CSD: ...`); before, it answered `ok: true, planBound: false`.
- Every result that carries the proven `terms` also carries the proven expiry: `expiresEpoch` and `expiresAt`
  (cairnx-core `offerExpiryHeightOf`, the first height at which CairnX treats the offer as expired). A refusal
  under the creation rules (`CairnX rejects this offer (...)`) carries neither: CairnX does not admit the record as
  an offer, and the expiry can be the rule it broke.
- `WALLET_UNAVAILABLE` on a write method (`send`, `fillOffer`, `propose`, `attest`, `sealClaim`, `revealClaim`)
  now throws a `SubmitInFlightError` (`maybeSent: true`, `retryable: false`, the txid when the wallet gave one)
  instead of a retryable `CairnError`: the wallet's content script sends that code when the page lost its reply,
  which can happen after the wallet submitted the approved transaction, so retrying could ask the user to pay
  twice. On `connect` and `getAddress` it stays retryable.
- A write method that outlasts the connection timeout now rejects with a `SubmitInFlightError` of the new code
  `WALLET_TIMEOUT` (no txid; message `the wallet did not respond to <method> within <ms>ms; the request may still
  be open in the wallet and be sent if approved, so reject it in the wallet and check the chain before sending it
  again`: while the old request is open, a resend opens a second one, and approving both sends twice) instead of a
  `CairnError` with code `UNKNOWN`. Read calls keep the old timeout error.
- Three wallet codes keep their code instead of reading `UNKNOWN`: `SEAL_NOT_MINED` (wallet 0.2.74+, `revealClaim`
  before the sealed commit is mined) is now retryable, as the wallet's contract says; `RESERVATION_DENIED` and
  `RPC_BLOCK_MISMATCH` (wallet 0.2.99+, the V28 reservation lane) are final. Every code in the wallet 0.3.1
  contract is now classified, except `RESERVATION_UNCONFIRMED`, which never reaches a page; two keep the SDK's
  code rather than the wallet's, as before: `UNKNOWN_KIND` throws `UnsupportedMethodError` (`UNSUPPORTED_METHOD`)
  and `APPROVAL_CLOSED` throws `UserRejectedError` (`USER_REJECTED`), both final.
- `cairn.chain.send` (the key-backed signer) throws a `SubmitInFlightError` (code `SUBMIT_MAYBE_INFLIGHT`, the
  signed `txid`, the signed transaction as `nodeJson`, the transport error as `cause`) when the submit request
  fails after signing, for example a proxy 502 that can follow the node taking the transaction. Before, the raw
  transport error escaped without the txid, so a caller could not check whether the transaction landed before
  sending again. `cairn.chain.submit(e.nodeJson)` resends the identical transaction (the same coins under the same
  txid, so it cannot pay twice), where a new send may select other coins. `SubmitInFlightError` gains the
  optional `nodeJson` field for this; the wallet's in-flight errors do not carry it. A 4xx answer is not in
  flight: a proxy's 400 or 413 request body cap (a send with many inputs), a 429 rate limit or the node refusing
  the request broadcast nothing, so it throws a final `CairnError` with code `SUBMIT_REJECTED` (`retryable: false`,
  the message names the status), as the wallet's contract classifies the same answer.
- The `/chain` subpath also re-exports csd-tx's `buildProposeVerified` and `buildAttestVerified`, and
  `examples/node-signer.mjs` builds proposes and attests with them. With the bare `buildPropose`/`buildAttest` the
  example computed change from the RPC's reported coin values, so an RPC that under-reports a coin made the
  surplus burn as fee (a 100 CSD coin reported as 0.30 CSD burned 99.70 CSD on a propose).
- Docs: `cairn.chain.light()` is described as what it is, a light client with no checkpoint and no batch header
  source that proves nothing until seeded (a sync from it reads one block per height through the RPC), and the
  README points at the facade's seeded path instead of calling it a verifying light client.
- Docs: `verifyInclusion(txid)` proves that `txid` is a node of a PoW-verified block's merkle tree. An inner node
  or a block's merkle root folds as well (the tree has no leaf and node separation), so the guide and the README
  now say to hash a transaction body you hold instead of calling the check trust-minimized for any id.
- Docs: the type declarations no longer say that `/api/headers` serves no CORS header and is out of reach of a
  cross-origin dApp; the cairn server mounts its public CORS on that route. The 0.8.1 entry no longer says the two
  activation gates are unchecked: cairnx-core 0.2.3, which 0.8.1 pins, refuses both.
- `cairn.index.addressUtxo(addr)` follows the indexer's pages: csd-indexer's `/address/:a/utxo` now answers at most
  1,000 rows in (height, txid, vout) order with `?after=<height>:<txid>:<vout>` for the next page, and the method
  reads pages until a short one, so it returns every unspent output (one request per 1,000 rows) up to 100 pages,
  the 100,000 rows the indexer served before it paged. When the 100th page is full (an address with 100,000 or
  more unspent outputs, or an indexer whose pages never shorten) it throws `HttpError` (`too many unspent outputs:
  addressUtxo reads at most 100 pages of 1000 rows, and page 100 is full`) instead of reading on. An indexer that
  predates paging answers the whole set in one request, as before. Pages that do not advance throw `HttpError`
  (`malformed response: the utxo pages do not advance`) instead of looping. Against an indexer that pages, 0.8.1
  and earlier return the first 1,000 rows only.
- `package.json` declares `engines.node` `>=22`; the source comments said Node 18+. csd-client reads a u64
  exactly only where JSON.parse hands a reviver the source text, which Node 22 does. On a runtime without it, one
  integer at or above 2^53 in a block makes every transaction in that block unverifiable through the SDK, so
  `cairn.verifyOfferForFill` answers `transient` on every retry for an honest offer in that block. An install on
  Node 18 or 20 warns under npm (`EBADENGINE`), installs silently under pnpm, and fails under `engine-strict` or
  yarn classic.
- Repository only (not in the package): the secret scan's `.gitleaks.toml` is csd-sdk's, which adds a rule for 64
  hex digits assigned to a name containing priv, secret or seed and anchors the `user:pass` allowlist row at both
  ends. The default rules missed `PRIV = "0x.."`, `{ priv: "0x.." }` and `Environment=MM_PRIV=..`. CI runs on
  `ubuntu-24.04` instead of `ubuntu-latest`.
- Tests: the whole-fill `outputPlan`'s amounts are pinned leg by leg, a payto-less offer served with another
  `want.payto` is refused, `verifyInclusion`'s fold refusal is pinned with a header source, a malformed `me` is
  refused before any chain read, `test/dep-pins.test.mjs` fails once the pinned cairnx-core exports
  `offerFillTooLate` while `judgeFill` does not call it, and `test/runtime-floor.test.mjs` pins the `engines` floor.

### Dependencies

- Re-pinned to the csd-sdk window of 2026-11-06: cairnx-core 0.2.3 to 0.2.4, csd-crypto 0.1.20 to 0.1.21, csd-tx
  0.1.23 to 0.1.24, and the dev dependency csd-siwc 0.1.21 to 0.1.22. csd-client 0.1.20, csd-codec 0.1.18 and
  csd-light 0.1.26 stay. No dependency added; the tree keeps one csd-codec and one csd-crypto.
- csd-crypto 0.1.21's `verifyDigest`, re-exported from `/chain`, reads the 64 signature bytes as compact r || s only,
  the node's rule: a node-valid compact signature whose bytes are also DER-shaped now verifies, and a 64-byte DER
  signature, which the node refuses, no longer does. `preverifyOffer`'s author bind (`authorOf`) follows, so an offer
  whose signature has such bytes is proven instead of answering that its author couldn't be proven yet. Signatures
  from `signDigest` verify as before.
- cairnx-core 0.2.4 adds `offerFillTooLate` (above); its `resolve()`, canonical state and `verifyFillSpv` verdicts
  are byte-identical to 0.2.3. csd-tx 0.1.24 changes no source; it pins csd-crypto 0.1.21.

## 0.8.1

### Changed

- Re-pinned to npm window 5: cairnx-core 0.2.3, csd-client 0.1.20, csd-light 0.1.26. cairnx-core 0.2.3's
  `provenOfferRefusal` adds the two record-only activation gates noted below (an offer anchored before CairnX
  activation at 29,860, a name-give offer before v1.1 at 29,960), so `preverifyOffer` now refuses both too.
- `preverifyOffer` and `cairn.verifyOfferForFill` refuse an offer under each creation rule cairnx-core 0.2.2's
  `provenOfferRefusal` covers, over the merkle-proven Propose: the settlement domain, the v1.2 shape gate, the
  v1.3 ban on open CSD-priced offers, a treasury payee, an expiry outside the safe range or past at the anchor,
  and the v2.1 duration cap (the give's backing is chain state and stays resolver-trusted). Before, they checked
  only the domain, a treasury payee and the expiry, and reported `ok: true, trust: "verified"` for an offer the resolver
  rejects under the v1.2 shape gate, the v1.3 ban on open CSD-priced offers (anchored from 31,100 to below
  34,000) or the v2.1 duration cap (40,100 to below 41,300), so a fill would have paid for nothing. Every such
  refusal now reads `CairnX rejects this offer (<the resolver's note>) - a fill would move CSD for nothing`, with
  `trust: "verified"` and `blockHeight`. A Propose outside `cairnx:v1` used to return `trust: "unverified"`; it
  is now refused after the author bind with `trust: "verified"`, and while the author cannot be proven yet it
  returns the transient author answer first.
- The offer author in `preverifyOffer` is csd-crypto's `authorOf` over the merkle-proven Propose and the funding
  output's scriptPubkey (read from the source tx once its recomputed txid equals the outpoint). Before, it was the
  scriptPubkey owner alone. The two agree on every tx the chain admits (the node requires a 99-byte scriptSig that
  verifies against the spent output's owner); they differ only on a served body whose scriptSig is missing,
  malformed or another key's, which the merkle root does not commit. Such a body now returns the existing transient
  "couldn't prove the offer's on-chain author yet" answer instead of the owner. A source scriptPubkey written
  without `0x` now resolves to its address.
- A token-priced offer served with another `want.ticker` or `want.amount` is refused by `bindOfferTerms`' want
  leg (cairnx-core 0.2.2) with the served-terms reason, which now names the want's type or token price; the
  SDK's own copy of that check is gone.

## 0.8.0 (2026-10-23): open-only market lists, token records checked

A minor bump on 0.x: `offers()` and `bids()` return fewer rows by default, so a `^0.7.x` range does not pick this up.

### Changed

- `cairn.names.offers()` and `cairn.names.bids()` return open rows only, as their docs said. They ask the
  resolver for `?status=open` and drop any row of another status the server returns. Before this release they
  returned every row the resolver holds (on 2026-10-23: 237 offers of which 2 open, 206 bids of which 1 open).
  `offers({ status })` and `bids({ status })` select another status (`OfferStatus` or `BidStatus` from
  cairnx-core); `{ status: "all" }` returns the full list as 0.7.0 did.
- `cairn.names.token(ticker)` and `tokens()` throw `HttpError` ("malformed response: ...", naming the field) for a
  record with decimals outside 0 to cairnx-core's `MAX_TOKEN_DECIMALS` (8), with `supply`, `minted` or
  `mintLimit` above cairnx-core's `MAX_AMOUNT`, or, for `token(ticker)`, with a ticker other than the one asked
  for. Before, decimals had only a lower bound, amounts no upper bound, and `token("AAA")` returned a record
  for `BBB`. Records the live resolver serves pass unchanged (pinned on a capture of its 20 tokens).

### Dependencies

- Re-pinned to the csd-sdk window of 2026-10-23: cairnx-core 0.2.0 to 0.2.2, csd-client 0.1.18 to 0.1.19,
  csd-crypto 0.1.18 to 0.1.20, csd-light 0.1.23 to 0.1.25, csd-tx 0.1.21 to 0.1.23, and the dev dependency
  csd-siwc 0.1.19 to 0.1.21. csd-codec stays 0.1.18. No dependency added.
- cairnx-core 0.2.2's `bindOfferTerms` also binds a token-priced offer's served `want.ticker` and `want.amount`.
  `preverifyOffer` runs its own token-price check first, so a mismatch keeps the reason "the served want
  ticker/amount don't match the offer's on-chain record" instead of the generic served-terms reason.
- `SDK_VERSION` is 0.8.0.

## 0.7.0 (2026-10-19): registry API removed, content from the cairn origin only

A minor bump on 0.x: a call that compiled under 0.6.0 no longer does, so a `^0.6.x` range does not pick this up.

### Removed (breaking for importers of the registry API)

Decision P-5 (2026-10-13): one naming system. The registry served the swarm's peer and gateway lists, and the
swarm is dead; the indexer's `/registry/peers` and `/registry/gateways` answer `[]` today and
return 404 once the indexer release of this wave is deployed. The `@inversealtruism/csd-registry` package is
removed from the csd-sdk monorepo and deprecated on npm after this release, so nothing here depends on it.
Replacement: none for peers, gateways, identity reads and the record builders; for .csd names use `cairn.names`
(server-trusted display reads; the wallet verifies a payment target on-device).

- `RegistryClient` (export) and its option type `RegistryClientOptions`, the `cairn.registry` namespace, and the
  `@inversealtruism/cairn-sdk/registry` subpath export. That removes `registry.gateways()`, `peers()`,
  `resolveName(handle)`, `reverseName(addr)` and `.fromRecords`.
- The csd-registry re-exports that subpath carried: `fromRecords`, `verifyPeer`, `verifyGateway`,
  `verifyIdentitySig`, `DOMAINS`, `buildPeerRecord`, `buildGatewayRecord`, `buildIdentityCommit`,
  `buildIdentityReveal`, `epochOf`, and the types `RankedPeer`, `RankedGateway`, `ResolvedIdentity`,
  `ChainRecord`, `ResolveOpts`, `BuiltRecord`.
- `IndexerClient.registryPeers()`, `registryGateways()`, `identity(handle)` and `reverseIdentity(addr)`
  (`cairn.index.*`). The last two read the indexer's `/identity/:handle` and `/address/:a/identity`, the
  registry's identity layer, which the indexer removes in the same wave (they answer 404 when no binding exists).
- The dependency `@inversealtruism/csd-registry` (0.1.20). The lockfile diff only removes it and its entry.
- `examples/register-swarm-peer.mjs`, which built and proposed swarm peer and gateway records, and the registry
  lines of `examples/read-only.mjs` and `test/e2e/e2e-read.mjs`.

### What a 0.6.0 user sees after the indexer deploy

`cairn.registry.peers()` and `cairn.registry.gateways()` (and `cairn.index.registryPeers()` and
`registryGateways()`) reject with `HttpError` status 404 instead of resolving `[]`. `cairn.index.identity()` and
`reverseIdentity()` reject with `HttpError` 404 once the route is gone. `registry.resolveName()` and
`reverseName()` turned a 404 into `null`, so they resolve `null` after the deploy. Code that guarded these calls with a `.catch(() => [])` keeps working; code that did not now throws.
On 0.7.0, `cairn.registry` is undefined and the names above are not exported or not methods. A TypeScript build
fails at the import or the property access. In plain JavaScript, an ESM `import { RegistryClient }` fails when the
module loads (`SyntaxError`), `import("@inversealtruism/cairn-sdk/registry")` fails with
`ERR_PACKAGE_PATH_NOT_EXPORTED`, under CommonJS `RegistryClient` is `undefined`, and calling `cairn.registry.*` or
`cairn.index.identity()` throws a `TypeError`.

### Content reads from the cairn origin only

The swarm is dead and the indexer removes its `/content` route in the same wave (it fetched from the swarm and
answers 502 today), so `cairn.content` now reads only the cairn origin's `/content/<hash>`, which holds the bytes.
Verification is unchanged: bytes that do not hash to the requested hash throw `ContentVerificationError`; a 404 or
an unreachable origin resolves `null`, as 0.6.0 did when every source failed.

- `baseUrls.swarm` is removed from `CairnBaseUrls`.
- `ContentClientOptions` is `{ cairn: Http }` (`cairn` required); its `swarm` and `indexer` options are removed,
  and with them the multi-source order (a mismatching source no longer falls through to the next one, since there
  is one source).

What a 0.6.0 user sees: content reads through the facade keep working after the indexer deploy, with one extra 404
round trip to the indexer before the origin answers; on 0.7.0 that round trip is gone. In plain JavaScript a
`baseUrls.swarm` value is ignored, and `new ContentClient({ swarm })` or `({ indexer })` without `cairn` throws a
`TypeError` at construction (a TypeScript build fails at the option).

### Surface

The public export list (values and types, every entry) is otherwise unchanged: 208 names at 0.6.0, 189 after
removing the 18 names of the registry entry and `RegistryClient` from the root entry. The four removed
`IndexerClient` methods and `Cairn.registry` are members, not export names, so they do not change that count.
`test/no-registry-surface.test.mjs` builds the package and pins the export list and the `IndexerClient` method
list against `test/fixtures/public-surface-0.6.0.json`.

### Dependencies

- Removed `@inversealtruism/csd-registry` 0.1.20. No dependency added or bumped.
- `SDK_VERSION` is 0.7.0.

## 0.6.0 (2026-10-18) - cairnx-core 0.2.0 and csd-codec 0.1.18 (csd-sdk publish window 2)

A minor bump: the re-exported `bindOfferTerms` changes its default and a call that compiled under 0.5.0 no
longer does, so a `^0.5.x` range does not pick this up.

### Behaviour changes

- **`bindOfferTerms`** (re-exported from cairnx-core) checks the give and want-type legs by default. A
  two-argument call over minted terms (from `provenOfferTerms`, or an `OfferFillCheck`'s `terms`) now also
  reports a mismatch when the served offer's `give` (ticker, amount or name) or want type differs from the
  proven offer. Hand-built terms (a plain `ProvenOfferTerms`) compile only with `{ give: false, wantType: false }`,
  which returns the 0.5.0 two-argument verdict on every input; a JavaScript caller that passes them without
  it gets a mismatch for every offer, honest ones included. A call that already passes
  `{ give: true, wantType: true }` gets the same verdicts as before.
- **`OfferFillCheck.terms`** is typed `MintedProvenOfferTerms` (it was `ProvenOfferTerms`), so it can be passed
  back to the default `bindOfferTerms` call. The value is unchanged, and code that reads it as
  `ProvenOfferTerms` still compiles. `MintedProvenOfferTerms` is exported as a type.
- `preverifyOffer` and `verifyOfferForFill` return the same verdicts: they already passed both legs.
- csd-codec 0.1.18, csd-tx 0.1.21 and csd-client 0.1.18 refuse more input (csd-sdk `CONSENSUS_CHANGES.md`, the
  window 2 entry). Through this SDK:
  `content.prepare()`, `content.put()` and `content.hash()` throw on a Map, Set, Date, typed array, class
  instance, function, symbol or array hole, where they used to hash a rewritten value (plain and
  null-prototype objects hash as before); the re-exported `serialize`, `txid` and `sighash` throw on a Propose
  domain or uri with an unpaired surrogate, and `buildPropose` returns `ok: false` for one; the re-exported
  `verifyMerkleProof` requires a 32-byte txid, siblings and root; `selectInputs` no longer selects one outpoint
  twice when it is served with and without `0x`; `CsdClient` falls back to the default for a non-finite
  `maxResponseBytes` or `retries`. The re-exported `verifyContentBytes` now accepts an expected hash written
  without `0x` (the `content` methods already normalized it). csd-sdk records no honest byte, txid or sighash
  change (its golden vectors are unchanged).

### Dependencies

- `@inversealtruism/cairnx-core` 0.1.42 to 0.2.0, `csd-codec` 0.1.16 to 0.1.18, `csd-crypto` 0.1.16 to 0.1.18,
  `csd-client` 0.1.16 to 0.1.18, `csd-tx` 0.1.19 to 0.1.21, `csd-light` 0.1.21 to 0.1.23, `csd-registry`
  0.1.18 to 0.1.20, and the dev dependency `csd-siwc` 0.1.17 to 0.1.19. The lockfile resolves one csd-codec
  (0.1.18) and one csd-crypto (0.1.18).
- `SDK_VERSION` is 0.6.0.

## 0.5.0 (2026-10-13) - SPV trust honesty, dApp API guards, board client removed

### Removed (breaking for importers of the board client)

The Wall is gone from cairn-substrate.com and the board page redirects to `/uplink`; the remaining board API
routes are being retired with the server's legacy surfaces, so the client for them goes now.
Replacement: none; the board is retired.

- `BoardClient` (export), its types `BoardWindow`, `RankedItem`, `BoardItemContent`, `ProposeInput`,
  `ProposeResult` and `SupportInput`, the `cairn.board` namespace, and the
  `@inversealtruism/cairn-sdk/board` subpath export. That removes `board.top()/board()`, `item()`,
  `domains()`, `quests()/quest()`, `profile()`, `leaderboard()`, `network()/networkSeries()/networkBlocks()`,
  `miner()`, `activity()`, `wall()`, `health()`, and the writes `propose()`, `registerContent()` and
  `support()`. Where a read has an indexer equivalent, use it: `cairn.index.domains()`,
  `cairn.index.domainProposals(domain)`, `cairn.index.proposal(id)`, `cairn.index.attestations(id)`,
  `cairn.index.reputation(addr)`, `cairn.index.health()`. The low-level wallet calls `wallet.propose()` and
  `wallet.attest()` stay; they never registered content with the board server.
- The live write e2e (`pnpm test:e2e:write`, `test/e2e/e2e-write.mjs`, `test/e2e/verify-pending-write.mjs`):
  its pipeline was board propose, content registration and board support. `examples/hello-csd` no longer
  publishes; it reads recent proposals from the indexer. `examples/read-only.mjs` reads proposals from the
  indexer. The error codes and their `/docs/sdk/*` paths are unchanged (the board client set none).

### Behaviour changes (read these if you gate on inclusion)

- **`index.verifyInclusion()`: `included` is `true` only with `trustLevel: "verified-inclusion"`.** Through
  0.4.6 a proof that folded but had no PoW-verified header behind it (below the SPV checkpoint, header
  source unreachable, or no `headerMerkleAt` configured) returned `included: true, trustLevel:
  "proof-consistent"`. It now returns `included: false` with the same `trustLevel` and a `reason` naming
  why the header was not verified. An empty merkle branch whose root equals the txid folds for any txid, so
  without a verified header it never reads as included. If you read `included` alone, proof-consistent
  results now read as not included; if you need the old reading, test `trustLevel !== "not-found"`.
- **Reorgs near the tip:** the SPV light client cached its verified header chain and answered heights at or
  below its cached tip from that cache, so a tx in a block orphaned by a reorg kept reading
  `verified-inclusion` until some read went past the cached tip. A cached header within 12 blocks of the
  cached tip is now compared with the header the base serves at that height (one single-header
  `/api/headers` request per such read); a mismatch reseeds from the checkpoint and the read runs again on
  the live branch, so the orphaned tx no longer reads as verified. Deeper heights still answer from the cache
  with no request. `verifyOfferForFill` gets the same re-check. What it detects depends on the base: the
  hosted cairn-substrate.com serves `/api/headers` rows at or below its tip minus 6 as immutable from the
  edge cache, so there it catches reorgs of up to 6 blocks; a self-hosted base without that cache gets the
  full 12.
- **`DEFAULT_SPV_CHECKPOINT` moves from height 101,998 to 115,403**
  (`0x00000000000052e29166597d598827b137af1dea7542123b848637fee0b67347`), copied from cairn's
  `public/trade/swapguard.js` (cairn `d5c00a9`). The hash was checked against two local nodes, and both
  re-derive it from the header they serve. A cold checkpoint-to-tip seed is about 13,400 headers shorter.
  What a caller sees differently for **heights 101,998 to 115,402**:
  - `index.verifyInclusion(txid)` returns `trustLevel: "proof-consistent"`, `included: false`, where 0.4.6
    returned `"verified-inclusion"`, `included: true`. The `reason` reads `indexer proof only, header at <h>
    not verified (height <h> is below the SPV checkpoint 115403 (cannot PoW-verify backward))`.
  - `verifyOfferForFill` for an offer mined at 101,998 to 115,357 returns `ok: false, trust: "unverified"`
    (not transient) with a reason naming the checkpoint window base 115,358 and `config.spvCheckpoint`
    (csd-light's base is the start of the 46-header seed window). Offers mined at 115,358 to 115,402 sit inside that seed window and still
    verify on this path, as the 45 heights below the old anchor did before.
  - Pass `config.spvCheckpoint: { height: 101998, hash: "0x0000000000085295c9e13bbf276a11affb5470059235d1ea85d6334c8b43c49c" }`
    to keep the old anchor.
- **Retry-After, inside a per-call wait budget:** the SPV header batch and `Http.getJson`'s opt-in GET
  retries now wait as long as the server's `Retry-After` says, as long as it fits a per-call budget for the
  total time spent sleeping between retries. A hint larger than what is left fails the call at once
  (transient for the SPV read, which degrades to `proof-consistent`; the server's `HttpError` for `Http`)
  instead of sleeping. The SPV batch used to cut every wait at 4 s and spend its retries inside the window;
  `Http` ignored the header. Per-call worst cases:
  - one `/api/headers` request: at most 16 s of retry sleep, the same as 0.4.6 (four retries at its 4 s
    cap), so with five attempts at the 15 s per-attempt timeout the worst case stays 91 s. A near-tip
    `verifyInclusion` without a reorg is the proof GET (15 s) plus one re-check (91 s): 106 s at worst. After
    a reorg it makes about 10 such requests, each bounded at 91 s: the re-check, the reseed's seed batch, a
    forward sync from the checkpoint to the tip in 512-header batches (7 at tip 118,652; the count grows as
    the tip moves away from the checkpoint), and the re-check again.
  - `Http.getJson`: at most 30 s of retry sleep (the jitter ladder at the 10-retry cap sums to about 27.75 s,
    so no hint-free schedule changes), plus one `timeoutMs` per attempt. With the default `retries: 0` it
    makes one attempt and never sleeps.
- **`verifyOfferForFill` / `preverifyOffer`: an offer mined below the SPV checkpoint window is not
  `transient`.** csd-light answers "tx below the synced base" for it, which holds for as long as the
  checkpoint does, but it was reported as `transient: true` (retryable), so a dApp would retry forever. It now
  returns `ok: false, trust: "unverified"` without `transient`, and the reason says the offer is below the
  SDK's SPV checkpoint window and names `config.spvCheckpoint`. Other unverified answers (mempool, unreachable
  chain) stay transient.
- **`preverifyOffer` / `verifyOfferForFill`: no `outputPlan` without a served status.** The sizer used to
  assume an offer was open when the caller passed `pay` without the resolver's offer object (or one without
  `status`). It now sizes only for the status the resolver served; otherwise `outputPlan` is absent and
  `planReason` says why. Pass the resolver's offer object to get a plan.
- **`plannedOutputs` that were not bound say so.** With a token-priced or partially fillable offer, without
  `pay`, or without a served status, `plannedOutputs` used to be ignored silently under `ok: true`. The result
  now carries `planBound: false` and `planReason`; `planBound: true` when they were bound to `outputPlan`.
- **`CairnController`:** the wallet's `disconnect` event and an empty `accountsChanged` (lock, account switch,
  revoke) now cancel a `connect()` in flight, the same way `disconnect()` does, so a lock during a repeat
  connect no longer ends in "connected". That `connect()` rejects; a fresh `connect()` works as before.
- **`createCairnHooks(React, controller)`** recognises a controller by its methods instead of `instanceof`,
  so a controller created by the other build of this dual CJS/ESM package is bound instead of silently
  replaced by a new, never-connected one.
- **`names` reads are shape-checked:** `tokens()` and `token()` throw a typed `HttpError` ("malformed
  response") when a row's ticker, `decimals` (non-negative integer), `supply`, `minted` or `mintLimit`
  (base-unit integer strings) is malformed; `names()`, `tokens()`, `offers()` and `bids()` throw the same
  error when the body is not an array (an error object served with status 200 used to be returned as the
  list). `token()` validates the ticker with cairnx-core's `TICKER_RE` instead of a local copy.
- **`names.nameHistory(name)`** is typed as what cairnx serves, `NameHistory` (`{ ok, name, tipHeight, resolve,
  record, events, scopedReplaySufficient, caveat? }`, exported with `NameHistoryEntry`), instead of
  `unknown[]`; the body was always this object, never an array. It throws a typed `HttpError` ("malformed
  response") when the body is not that object, names another name, or carries a malformed `events` entry,
  `resolve` or `scopedReplaySufficient`. Code that treated the result as an array was already wrong at runtime.
- **`content.getBytes()`** skips a source whose bytes do not match the hash and tries the next one; it throws
  `ContentVerificationError` only when no source served verified bytes and at least one served mismatching
  bytes. **`content.get()`** throws a `CairnError` with the new code `CONTENT_NOT_JSON` (cause: the parse
  error) instead of a raw `SyntaxError` when verified bytes are not JSON.
- **`Http`:** `retries: NaN` (or a non-number) now means 0; it used to make a failing GET retry forever.
  `maxBytes` that is NaN, infinite, zero or negative now falls back to the 16 MiB default; NaN used to turn
  the cap off.
- `SDK_VERSION` is 0.5.0. Dependencies are unchanged.

## 0.4.6 (2026-10-11) - wallet 0.2.73 error codes

- Errors: six wallet codes keep their code and the wallet's retry semantics instead of surfacing as `UNKNOWN`:
  `WALLET_UNAVAILABLE` and `REVIEW_REQUIRED` are retryable (nothing was signed); `OFFER_SOURCE_CONFLICT`,
  `FILL_LEGACY_SUNSET`, `VERIFY_HORIZON` and `VERIFY_UNREPRESENTABLE` are final. Before, every one of them was
  final with code `UNKNOWN`. Every path threw before and still throws.
- Tests: the offer-expiry boundary in `preverifyOffer` is pinned (an offer mined in its own expiry epoch is accepted,
  one epoch later it is refused).
- Docs: SDK-GUIDE no longer says the nested wallet codes are unmapped.

## 0.4.5 (2026-10-10) - single csd-codec / csd-crypto graph

- Dependencies: `@inversealtruism/csd-crypto` 0.1.15 to 0.1.16, `@inversealtruism/csd-tx` 0.1.18 to 0.1.19,
  `@inversealtruism/csd-registry` 0.1.17 to 0.1.18, and the dev dependency `@inversealtruism/csd-siwc`
  0.1.16 to 0.1.17. All of them resolve `@inversealtruism/csd-codec` 0.1.16, so the lockfile now contains one
  codec and one crypto copy. At 0.4.4 csd-crypto 0.1.15 pulled in csd-codec 0.1.15 beside the direct 0.1.16,
  which the CI dep-pin hygiene step (single codec/crypto copy) rejected.
- `cairnx-core` 0.1.42 and `csd-light` 0.1.21 are unchanged. No source behaviour change.
- `SDK_VERSION` is 0.4.5.

## 0.4.4 (2026-09-25) - CairnX public launch (Plans 80 and 81)

- Dependencies: `@inversealtruism/cairnx-core` 0.1.42 (the expiry index: `resolve()` sweeps only open offers,
  bids and pending names; canonical replay byte-identical to 0.1.41, proven on the real chain) and
  `@inversealtruism/csd-light` 0.1.21 (hash-once header verify, light-local PoW/work memos, chunked async
  snapshot restore from 0.1.20). The lockfile is regenerated: at 0.4.3 it still resolved csd-client 0.1.15
  and csd-tx 0.1.17 while package.json pinned 0.1.16 and 0.1.18, so a frozen install (CI) refused.
- `DEFAULT_SPV_CHECKPOINT` moves from height 66,589 to **101,998**
  (`0x0000000000085295c9e13bbf276a11affb5470059235d1ea85d6334c8b43c49c`), following cairn's
  `public/trade/swapguard.js` (Plan 80 D9, live since 25 Sep; hash checked against the local node). A cold
  checkpoint-to-tip seed drops from about 39,000 headers to about 4,000.
- **Read this if you gate on `trustLevel === "verified-inclusion"`:** the light client verifies headers
  forward from the anchor only, so a transaction confirmed below height 101,998 no longer reaches
  `verified-inclusion` through the default anchor. Pass your own older checkpoint if you need to prove
  inclusion that deep.
- `SDK_VERSION` is 0.4.4.

## 0.4.2 (2026-08-02) - Plan 75-B C3

- ASDK-1: the SPV transient-vs-structural classifier now recognises the Node/undici transport wording
  `fetch failed` alongside the browser's `failed to fetch`. This package runs in Node, so an ordinary
  transport blip was classified STRUCTURAL and drove `withSpvReseed` into a full checkpoint-to-tip cold
  reseed instead of a retry: the DOS-HDR-3 storm the split exists to prevent, re-authored through a
  different message class. The fix landed on master right after 0.4.1 was published, so every 0.4.1
  install carries the defect.
- `DEFAULT_SPV_CHECKPOINT` moves from height 38,142 to **66,589**
  (`0x00000000000027088f7a801555e1863d96a11fd4c258f86ca2c2506bd59ea698`). A moved trust anchor is never a
  silent change. The anchor is cairn's `public/trade/swapguard.js` CP, picked by that repo's
  `bump-swapguard-cp.mjs` (finalized, at least 1,000 deep, hash cross-checked against two independent
  local RPCs) and pinned to this literal by `test/spv-checkpoint.test.ts`. Effect for consumers: the cold
  checkpoint-to-tip header seed drops from about 29,400 headers to about 1,000, one or two batched
  `/api/headers` requests instead of about 58.
- **Read this if you gate on `trustLevel === "verified-inclusion"`.** No signature, export or option
  changed, but one behavior did, and it is a consequence of the anchor move above. The light client
  verifies headers FORWARD from the anchor only, so `index.verifyInclusion(txid)` for a tx confirmed in
  blocks **38,142 through 66,588** now returns `trustLevel: "proof-consistent"` where 0.4.1 returned
  `"verified-inclusion"` (internally: `height <N> is below the SPV checkpoint 66589 (cannot PoW-verify
  backward)`). That is roughly six weeks of chain history. The proof is still fetched, shape-checked and
  root-matched, it is just indexer-trusted instead of PoW-verified, so the move is fail-CLOSED and never
  an over-claim. It still matters for a consumer that REFUSES anything below `verified-inclusion`: those
  reads start being refused on a routine `^0.4.1` update, because this is a patch release. If you need
  backward verification over that band, keep the old anchor explicitly:
  `new Cairn({ spvCheckpoint: { height: 38142, hash: "0x00000000000140f023cc0ee1457a40833f2fcb4de44291b9d373e50f17b97232" } })`.
  A pinned anchor is your own trust decision and is never checked against swapguard.
- Release integrity: `prepack` now runs `pnpm build`. `dist/` is gitignored and untracked and `pnpm pack`
  does not fire `prepublishOnly`, so the sanctioned pack-then-publish path could ship a dist older than
  the source it claims to be. Measured at 0.4.1: `grep -c "fetch failed" dist/index.js` was 0 while the
  suite reported 16/16 green, because the parity test reads `src` by design.
  `test/spv-transient-parity.test.mjs` gains a dist arm that replays the whole vector corpus against the
  BUILT bytes and hard-fails on a missing dist. No hook fires when a pre-made tarball is published, so
  the authoritative gate stays the extracted-tarball assertion, now `node scripts/verify-tarball.mjs`
  (repo-only, not shipped): it checks the packed `dist/index.js` for the ASDK-1 arm AND cross-checks the
  packed `DEFAULT_SPV_CHECKPOINT` against cairn's `public/trade/swapguard.js` CP. Publishing a pre-made
  tarball also skips `prepublishOnly`, so `test/spv-checkpoint.test.ts` is not in that path; the
  cross-check is in the gate that is. An absent sibling cairn checkout FAILS the gate, never skips it.

## 0.4.1 (2026-07-31) - Plan 75, P75-5 fill + SPV surface

BREAKING REFUSAL (MF-09): `preverifyOffer` / `verifyOfferForFill` now REFUSE a `servedOffer` whose
`want.payto` or `seller` is absent or null (the reason names the missing field), where they previously
skipped that bind and returned ok:true trust:"verified". Pass the resolver's full offer object, or omit
`servedOffer`. Resolver-served objects always carry both fields, so only hand-built partial objects see
the new refusal.

Fill surface:

- MF-06: a token-priced offer's served `want.ticker`/`want.amount` are bound verbatim to the
  merkle-bound record (bait-and-switch price refused).
- MF-07: a Propose outside the `cairnx:v1` settlement domain is refused; the fill sizer judges the
  served `status` when one is supplied instead of asserting liveness past cairnx-core's status gate.
- MF-08: a fill-sizer throw is now a refusal carried in the result (it previously escaped and rejected
  the whole call); the derived payto flows into the sizer, so a payto-less offer plus `pay` sizes
  instead of throwing.
- MF-11: `verifyOfferForFill(offerId, servedOffer?, { pay, plannedOutputs }?)` reaches the proven
  `outputPlan` seam through the facade.
- MF-10: `fillOffer` emits a once-per-connection console advisory when the wallet self-reports a
  version below 0.2.60 (predates on-device fill-SPV). WARN only, never a block; unparseable versions
  never warn.

SPV / transport / controller surface:

- MF-12: registry reads (peers / gateways / identity / reverse-identity) run over the SDK's hardened
  Http; failures now throw the typed `HttpError`/`CairnError` (`.status`, 15s timeout, 16 MiB streamed
  cap) instead of csd-registry's bare `Error("/registry/peers -> 500")`, and `reverseName` URL-encodes
  the address segment. The 404-to-null contract of both name resolvers is unchanged. Callers
  string-matching the old bare message must switch to `instanceof HttpError` / `errorCode()`.
- MF-13: the SPV header-batch read (`/api/headers`) is now bounded on BOTH headers and body: one
  AbortController spans the whole attempt (the timer stays armed through the body read) and the body
  streams through a 2 MiB capped reader, so an oversize or never-ending 200 fails bounded instead of
  OOMing or hanging. Semantic note: a malformed 200 body (e.g. a Cloudflare interstitial) that was
  thrown immediately is now RETRIED within the same finite `SPV_HTTP_MAX_RETRIES` budget, then thrown.
- MF-14: the checkpoint seed is committed to the shared light-client field ONLY on a fully successful
  seed. A failed seed leaves no cached state (the next call retries on a fresh client instead of
  wedging forever on "seedTrusted must be called on a fresh client"), and concurrent first callers
  share ONE in-flight seed.
- MF-03: SPV sync failures are classified transient-vs-structural (ported from the wallet's widened
  form: the 50[0-9] arm plus a JSON-parse arm, so a CF 200-HTML interstitial is transport, never
  chain). A STRUCTURAL break (a reorg orphaned the cached tip) reseeds ONCE from the checkpoint into a
  fresh client and commits it only on success; a transient failure keeps the cache and rethrows (no
  reseed storm). RESIDUAL: heights at or below the cached tip still answer from the cached branch with
  no network touch, so a tx in a reorg-orphaned block can still read as verified-inclusion until a
  past-tip read trips the reseed; this release closes the permanent post-reorg brick, not
  reorg-blindness itself.
- MF-15: `CairnController` connect/disconnect carry a generation token, so a connect() whose approval
  await straddled a disconnect() refuses to commit "connected" over the torn-down session; disconnect()
  tears down local state immediately and revokes after (a hung provider can no longer hold a torn-down
  session "connected"); `signInWithCsd` gates on connection STATUS, not just a non-null handle; and
  `WalletConnection.call()` rejects a synchronously-throwing provider instead of escaping the promise
  contract.

## 0.3.2 (2026-07-20) - REBIND B3 release unblock

Fixes the v0.3.1 release blocker (F13): SDK_VERSION in src/errors.ts stayed at "0.3.0" while
package.json moved to 0.3.1, so the drift assertion in test/errors.test.ts went red. Because the
`test` script was a nine-deep shell `&&` chain with errors third, the six suites behind it (69
assertions, including the spv-checkpoint cross-repo anchor parity gate) never executed, and
`prepublishOnly` could never pass. The v0.3.1 tag exists with that broken content and was never
published to npm; 0.3.2 supersedes it (tags are never moved). No runtime behavior changed.

- SDK_VERSION and package.json both 0.3.2 (the equality test enforces the lockstep).
- `pnpm test` is now `node test/run.mjs`, a glob-driven runner mirroring cairn/test/run.mjs: it
  discovers every test/*.test.ts and test/*.test.mjs, runs ALL of them even after a failure,
  prints a per-file verdict, classifies exit-0-with-SKIP as SKIPPED (not a pass), applies a
  per-file wall-clock cap (CAIRN_TEST_TIMEOUT_MS, default 180s; a hang is a failure), and exits
  non-zero if any suite failed. A new suite can no longer be forgotten out of a hand-maintained
  chain, and one red suite can no longer hide the suites behind it.

## 0.3.0 (2026-07-17) - Plan 70 R2

BREAKING (F14): the WalletConnection write wrappers (send/fillOffer/propose/attest/sealClaim/revealClaim)
now THROW a typed `CairnError` when the wallet returns a nested fund-safety refusal ({ok:false, code}),
instead of resolving with {ok:false, txid:undefined}. A dApp that did `const {txid} = await fillOffer();
markPaid(txid)` previously marked a REFUSED fill as paid; it must now use try/catch. New exports
`SubmitInFlightError` (carries the locally-computed `txid` + `maybeSent` for SUBMIT_MAYBE_INFLIGHT /
SUBMIT_DUPLICATE - reconcile, never blind-retry) and `mapSubmitResultError`. `err.retryable === true`
marks a safe auto-retry (nothing signed); a terminal CairnError is definitively not sent.

Added: `preverifyOffer` / `Cairn.verifyOfferForFill` (F13-helper) - a diligent dApp can merkle-prove an
offer + bind the payment recipient to its on-chain author before fillOffer.
Hardening: the spv-checkpoint parity guard fails-not-silent-skips (I2); the stray npm lockfile removed (W-K1).

## Notes moved from AGENTS.md (2026-10-22)

History that used to sit in the maintainer briefing. The rules it led to stay in `AGENTS.md`.

- Stray npm lockfile (W-K1): a second lockfile, `package-lock.json`, had drifted to 0.2.3 while the package
  was 0.2.4, a supply-chain ambiguity. It was removed on 2026-07-17 (commit 09b25ff, released in 0.3.0).
- CI dep-pin gate (fixed in 0.2.2, 2026-07-10): the old ci.yml gate demanded that every
  `@inversealtruism/csd-*` pin be one uniform version, which cannot hold under independent per-package
  versioning, so it could never pass. It was reworked to per-package exact-semver hygiene over every
  `@inversealtruism/*` pin, now including cairnx-core, which the old name filter excluded.
- Pin drift (fixed in 0.2.2): `package.json` pins had drifted; 0.2.2 re-pinned to the published versions.
- The SDK originally shipped with no CI at all, and pin drift went unnoticed until a review caught it.
- Stale lockfile (found at 0.4.2): the lockfile had been stale since the 0.4.0 release, so `package.json`
  pinned newer cairnx-core, csd-codec, csd-light and csd-registry versions than `node_modules` carried.
  Every green result that certified 0.4.1 and 0.4.2, including the ASDK-1 parity corpus, had run against the
  wrong dependency graph, and `tsc` could not catch it because those `.d.ts` files are identical.
- `scripts/live-wallet-ui.mjs` was added in commit 76a0a10 (2026-07-08).
- Audit-ID markers in `src/` comments, all remediated; each marks why a guard exists:
  - M3: no over-claimed `verified-inclusion`.
  - H2 / UTXO-VALUE-1: `Chain.send` spends only verified inputs.
  - CAIRNSDK-DESER-1/3/4: buffer caps and merkle-proof pre-validation.
  - CAIRNSDK-VP-4: a submit rejection is folded into `ok`.
  - CONNECT-1 / CTRL-ADOPT-1: no adoption of a forged account.
  - F11: ghost reconnect.
