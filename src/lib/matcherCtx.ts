/**
 * Matcher context keypair for market creation.
 *
 * The matcher ctx must sign its own init (upstream percolator-match 2b47512, the
 * init front-run fix), so the app generates a fresh keypair, sends only the public
 * key to the server, and co-signs TX2 with it. The secret key never leaves memory
 * and is dropped after the deploy; the server stays keyless.
 */
import { Keypair, Transaction } from '@solana/web3.js';

/** Index of the transaction that creates and initialises the matcher ctx. */
export const MATCHER_CTX_TX_INDEX = 2;

export function newMatcherCtxKeypair(): Keypair {
  return Keypair.generate();
}

/**
 * Add the ctx keypair signature to `tx` and return the serialized bytes (the
 * wallet adds its own signature afterwards). Returns null when the ctx is not a
 * required signer (a server that predates `matcher_ctx` builds a seeded ctx the
 * deployer alone authorises), so the caller keeps the original bytes.
 */
export function cosignWithMatcherCtx(tx: Transaction, ctx: Keypair): Uint8Array | null {
  const required = tx.signatures.some((s) => s.publicKey.equals(ctx.publicKey));
  if (!required) return null;
  tx.partialSign(ctx);
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false });
}
