# The post-quantum rules: what changes for an app

The node switches to new signing rules at a fork height, block 168,000. This page is for anyone who builds on CSD: a dApp, a
bot, a payment service or an exchange that moves coins with a program of its own. It says what changes, from when,
and what this SDK does about it today.

The node's release v1.3.1 of 15 December 2026 names the heights: key records count from block 165,000, expected on
Thursday 17 December, and the new rules apply from block 168,000, expected on Monday 21 December. Run that release, or a
later one, before block 168,000.

## The two heights

- H, block 168,000, is the fork height. From H the new rules apply.
- K, block 165,000, is the height from which key records count. A key record binds an address to a new key (below).
- Both are constants in `@inversealtruism/csd-codec` (`PQ_HEIGHT` and `KEY_RECORDS_FROM`), from 0.1.24, which this SDK
  pins. Take them from there. Do not decide that a block is under the new rules from its header's version: software
  ready for H writes version 2 before H as well. The height decides.

## What changes from H

- A CairnX or Uplink record must still pay the CairnX minimum, 0.25 CSD for a Propose and 0.05 CSD for an Attest,
  which the node no longer asks for. A fill that pays only the node's price is mined, pays the seller and delivers
  nothing (see "The CairnX minimum, which the node cannot show").
- The new signature is SLH-DSA-SHA2-128s. An address bound to a new key signs with that key only. Its old curve key
  no longer spends from it.
- An address that never binds keeps its curve key, with everything it holds. The fork does not protect it.
- A new kind of address exists: the hash of the byte `1` and the new key. A payer cannot tell it from an old
  address. Coins sent to a new-form address cannot be spent before H, so do not hand out new-form addresses to
  receive before H has passed by some depth.
- Fees change (see "Fees and the smallest output").
- Rewards wait 100 blocks (see "Mining rewards").
- Signatures are larger, so fewer addresses fit in one transaction (see "One signature per address").
- Records keep naming their author by the address that owns the coin input 0 spends. If you read authors yourself,
  take them from that coin (csd-crypto `recordAuthor`), never by hashing a key found in the signature: from H the key
  of a bound address does not hash to its address.

## Key records and the `csd.key` topic

- A key record is an ordinary Propose in the topic `csd.key`, whose text is exactly `slh-dsa-sha2-128s` and whose
  payload hash commits to the new public key. It binds the address of input 0 and no other, and it is a transaction
  of its own: it cannot ride in an offer, a fill or a vote.
- A record made before K binds nothing and only costs its fee. From K until H, the first record of an address counts
  and later ones are ignored. From H a record signed with the address's current key changes the key.
- The topic `csd.key` is reserved for key records. A page must never ask a wallet to sign a record in it. A wallet
  that signs one for a page hands the address, and everything at it, to the page's key. Only the wallet's own
  binding flow makes key records; the Cairn Wallet refuses a page's `propose` or `sealClaim` in `csd.key` since
  0.3.7, with `KEY_RECORD_REFUSED`.

## Fees and the smallest output

- Until H the chain's fees are as today: a Propose pays at least 0.25 CSD and an Attest at least 0.05 CSD.
- From H the rules' floor is 0.0001 CSD for a transaction under 10,000 bytes, and 1 base unit a byte above that. The
  same floor applies to old and new keys.
- The floor is not the price. Each node admits, and each miner mines, what pays its own setting. By default that is
  0.001 CSD and 10 base units a byte. Pay what the node asks, and expect a refusal for price to be a separate answer
  from "invalid".
- From H every payment pays a fee, and no output may be under 10,000 base units. One such output makes the whole
  transaction invalid. Change smaller than that goes to the fee. When the change is the transaction's only output (a
  key record, a cancel, a bid, a vote), it must be at least 10,000 base units: add a coin rather than fold it into the
  fee, since the node refuses a transaction with no outputs.
- The fee depends on the size. A change output added or dropped, or an input from another address, can move the
  per-byte floor, so compute the fee for the final shape of the transaction.

## The CairnX minimum, which the node cannot show

The CairnX convention keeps its own fee minimum, at every height:

- a CairnX or Uplink record whose transaction paid less than 0.25 CSD for a Propose, or less than 0.05 CSD for an
  Attest, is void.

Today the chain refuses anything lower, so this changes nothing before H. From H a default node takes a record that
pays 0.001 CSD, mines it, and CairnX ignores it. The node does not know the convention's rule, so its price tells
you nothing about it.

What it costs to get wrong:

- a fill under the minimum pays the seller and delivers nothing; a name registration or renewal under it pays the
  treasury and registers nothing;
- a cancel under the minimum is mined and counts for nothing, so the offer can still be filled.

So any CairnX or Uplink record you build pays the larger of the node's price and the convention's minimum.

## One signature per address

- A new-key address signs once per transaction. Its first input carries the full signature, 7,889 bytes (a tag
  byte, the 32-byte key and the 7,856-byte signature). Its later inputs in the same transaction carry one byte that
  points back to it.
- A transaction is at most 100,000 bytes. Many coins of one address still fit in one transaction, but only about 12
  new-key addresses do, where up to 512 inputs from old keys fit today. A sweep of deposits from many addresses
  needs several transactions.

## Mining rewards

- From H a mining reward cannot be spent until 100 blocks after its block, judged by the height of the next block.
  A transaction that spends a younger reward is refused.
- From H the node's list of available coins leaves waiting rewards out. A balance summed from that list drops by up
  to 100 blocks of rewards on the day.
- If you pick coins from any other list, leave out a reward with fewer than 100 confirmations. csd-tx `selectInputs`
  (0.1.30) does so from H when given the next block's height and H; before H it takes a reward at one confirmation.

## Keys, backups and deposit addresses

- The new key is not derived from the old curve key. A backup of the curve key alone does not give back the new
  key. Keep both: the curve key signs until H and for any address that is not bound, the new key from H.
- In the Cairn Wallet release that makes bindings, a seed account's new key comes from the seed phrase, so the phrase
  restores both.
- An imported account's curve key is a raw key, not derived from the seed. Its new key is derived from the seed and
  the address, so the seed phrase and the address restore the new key only. Its backup holds the raw curve key as
  well: that key signs until H, and for as long as the account is not bound.
- SLH-DSA has no public derivation. A watch-only service cannot make fresh deposit addresses from a public key, as
  it can from an extended curve key. From H, deposit addresses need a batch of keys derived ahead of time with the
  secret, or reuse of an address, which SLH-DSA tolerates far beyond any wallet's use.

## Sign-in

- A sign-in proved by a curve signature (`verifySiwc` in csd-siwc) stops working for the owner of a bound address at
  H, and keeps working for whoever still holds its old key.
- csd-siwc gains `verifySiwcWithKeyRecord`, which a server gives the address's key record. It takes the new key's
  signature and, from H, refuses the curve key for a bound address. Until a verifier uses it, the old key of a bound
  address still passes there. csd-siwc 0.1.27 (published on 2026-12-12) exports it; this SDK's tests pin 0.1.28.
- A page asks for the new form with `signInWithCsd({ nonce, newKey: true })`; the wallet then answers with `pub32`
  and `sig`. The server pattern is in [`SDK-GUIDE.md`](SDK-GUIDE.md), "Sign-in with the new key".

## What this SDK does today, and next

cairn-sdk 0.10.0:

- The fill check (`preverifyOffer`, `verifyOfferForFill`) names an offer's author with csd-crypto `recordAuthor` and
  H from csd-codec `PQ_HEIGHT` (both take `pqHeight` to name another, such as a test network's). Below H, and while H is unset, the
  author is the owner of the coin input 0 spends when input 0 carries that owner's signature. From H the coin's
  owner is the author without a signature check only when input 0 carries the new form (7,889 bytes, the first byte
  1); an input 0 in the old 99-byte form still needs the owner's curve signature. From H the offer is admitted only on
  its fee, proven from the source transaction of every input (cairnx-core `feeFromSources`, each source bound by its
  recomputed txid) and judged by cairnx-core `provenOfferRefusal`: a fee under the CairnX minimum is refused, and a
  source that does not read answers transiently. Below H, and while H is unset, no source past input 0's is read.
- `chain.send` builds for the `height` you give or, once H is named (`pqHeight`, csd-codec `PQ_HEIGHT` by default),
  the block after the node's tip, under that block's rules (the fee floor, the smallest output and the reward wait
  from H). It signs with a key or with a `signer` such as csd-slh's `slhTxSigner`. While H is unset and no height is
  given it reads no tip and signs the bytes 0.9.3 signed.
- The builders it re-exports (csd-tx 0.1.30) know the floors of H. Each takes `height`, the block it builds for, and
  `pqHeight`; with H named and no height they refuse. They take the caller's fee for a record and do not add the
  CairnX minimum.
- The provider error `KEY_RECORD_REFUSED` (wallet 0.3.7) is named: a page's record in `csd.key`, which the wallet
  does not sign for a page, final.
- Sign-in with the new key is typed: `SiwcParams.newKey`, the new form `pub32` and `sig` of `SiwcResult`,
  `WalletCapabilities.siwcNewKey`, and the wallet codes `SITE_NOT_UPGRADED` and `KEY_NOT_FOUND` (final) and
  `HEIGHT_UNCONFIRMED` (retryable), with the wallet's `reason` kept on the error.

Planned for later releases, each when the part it depends on ships:

- the mark on a waiting reward in the indexer's coin list, documented once the indexer serves it.

Until then, treat this page as the list of what your own code has to handle.
