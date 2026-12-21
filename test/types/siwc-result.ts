// pnpm typecheck compiles this file: SiwcResult holds one of the two sign-in forms, and either form is what
// csd-siwc's verifySiwcWithKeyRecord takes, so a server can pass the page's answer through as it came.
import type { verifySiwcWithKeyRecord } from "@inversealtruism/csd-siwc";
import type { SiwcParams, SiwcResult, WalletCapabilities } from "../../src/connect.js";

type KeyedInput = Parameters<typeof verifySiwcWithKeyRecord>[0];
const base = { account: `0x${"ab".repeat(20)}`, message: "m", chainId: "csd:x" };

const oldForm: SiwcResult = { ...base, pub33: "0x02", sig64: "0x00" };
const newForm: SiwcResult = { ...base, pub32: "0x03", sig: "0x01" };
// @ts-expect-error a result carries one form, not both
export const both: SiwcResult = { ...base, pub33: "0x02", sig64: "0x00", pub32: "0x03", sig: "0x01" };
// @ts-expect-error a result carries a form
export const neither: SiwcResult = { ...base };
// @ts-expect-error a form is a key and its signature
export const half: SiwcResult = { ...base, pub32: "0x03" };

const toVerifier = (r: SiwcResult): KeyedInput => ({ message: r.message, pub33: r.pub33, sig64: r.sig64, pub32: r.pub32, sig: r.sig });
export const inputs: KeyedInput[] = [toVerifier(oldForm), toVerifier(newForm)];

export const params: SiwcParams = { nonce: "abc123def456", newKey: true };
export const caps: WalletCapabilities = { version: "0.4.1", siwc: "1", siwcNewKey: true };
// Typed, not only admitted by the index signature: a page branches on it as a boolean.
export const canNewKey: boolean | undefined = caps.siwcNewKey;
