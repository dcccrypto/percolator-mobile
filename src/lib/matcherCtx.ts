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
 * Add the ctx keypair signature to `tx` and return the serialized bytes (the wallet adds its own
 * signature afterwards). Throws, before anything is sent, when the ctx is not a required signer of
 * `tx`: the server did not build the single-tx create + init (an old server, or a tampered
 * response), and sending it would leave the ctx initialisable by a front-runner.
 */
export function cosignWithMatcherCtx(tx: Transaction, ctx: Keypair): Uint8Array {
  const required = tx.signatures.some((s) => s.publicKey.equals(ctx.publicKey));
  if (!required) {
    throw new Error('The server did not build the matcher ctx as a signer of TX2. Update the app and try again. Nothing was sent.');
  }
  tx.partialSign(ctx);
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false });
}
