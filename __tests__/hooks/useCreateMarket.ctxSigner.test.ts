/**
 * The matcher ctx must sign its own init (percolator-match 2b47512): the hook sends a
 * fresh ctx pubkey to the server and co-signs TX2 with that keypair before the wallet.
 */
import { renderHook, act } from '@testing-library/react-native';
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { Alert } from 'react-native';

jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const mockFetch = jest.fn();
global.fetch = mockFetch as any;

jest.mock('../../src/lib/solana', () => ({
  connection: {
    simulateTransaction: () => Promise.resolve({ value: { err: null, logs: [] } }),
    getLatestBlockhash: () => Promise.resolve({ blockhash: 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi', lastValidBlockHeight: 200 }),
  },
}));
jest.mock('../../src/lib/confirmTransaction', () => ({
  confirmTransactionSafe: () => Promise.resolve(),
}));

const mockDeployer = Keypair.generate();
const mockSignAndSend = jest.fn((_p: Uint8Array[]) => Promise.resolve({ signatures: ['sig'] }));
jest.mock('../../src/hooks/useMWA', () => ({
  useMWA: () => ({ connected: true, publicKey: mockDeployer.publicKey, signAndSend: mockSignAndSend }),
}));

import { useCreateMarket } from '../../src/hooks/useCreateMarket';

const WRAPPER = new PublicKey('GM8zjJ8LTBMv9xEsverh6H6wLyevgMHEJXcEzyY3rY24');
const BLOCKHASH = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi';

/** TX2 as the server builds it for a client-supplied ctx: createAccount (ctx signs) + init in one tx. */
function buildTx2(ctx: PublicKey): Transaction {
  const tx = new Transaction({ recentBlockhash: BLOCKHASH, feePayer: mockDeployer.publicKey });
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: mockDeployer.publicKey,
      newAccountPubkey: ctx,
      lamports: 1_000_000,
      space: 320,
      programId: WRAPPER,
    }),
    new TransactionInstruction({
      programId: WRAPPER,
      keys: [{ pubkey: ctx, isSigner: false, isWritable: true }],
      data: Buffer.from([83]),
    }),
  );
  return tx;
}

function plainTx(): Transaction {
  const tx = new Transaction({ recentBlockhash: BLOCKHASH, feePayer: mockDeployer.publicKey });
  tx.add(new TransactionInstruction({ programId: WRAPPER, keys: [], data: Buffer.from([1]) }));
  return tx;
}

const b64 = (tx: Transaction) =>
  tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');

describe('useCreateMarket matcher ctx signer', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockSignAndSend.mockClear();
  });

  it('sends a fresh ctx pubkey and co-signs TX2 with that keypair (ctx is a signer, one tx)', async () => {
    let sentCtx = '';
    mockFetch.mockImplementationOnce(async (_url: string, init: any) => {
      sentCtx = JSON.parse(init.body).matcher_ctx;
      const ctx = new PublicKey(sentCtx);
      return {
        ok: true,
        json: async () => ({
          slab_address: 'slab',
          unsigned_txs: [plainTx(), plainTx(), buildTx2(ctx), plainTx(), plainTx()].map(b64),
        }),
      };
    });
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });

    const { result } = renderHook(() => useCreateMarket());
    await act(async () => {
      await result.current.deploy({
        mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        name: 'Test Market',
      });
    });

    expect(result.current.state.error).toBeNull();
    expect(new PublicKey(sentCtx).toBase58()).toBe(sentCtx);
    expect(sentCtx).not.toBe(mockDeployer.publicKey.toBase58());

    // TX2 handed to the wallet already carries the ctx signature, deployer still unsigned
    const tx2 = Transaction.from(Buffer.from(mockSignAndSend.mock.calls[2][0][0]));
    const ctxSig = tx2.signatures.find((s) => s.publicKey.toBase58() === sentCtx);
    const depSig = tx2.signatures.find((s) => s.publicKey.equals(mockDeployer.publicKey));
    expect(ctxSig?.signature).not.toBeNull();
    expect(depSig?.signature).toBeNull();
    // the wallet's signature completes it
    tx2.partialSign(mockDeployer);
    expect(tx2.verifySignatures()).toBe(true);
    // other txs are not co-signed
    const tx0 = Transaction.from(Buffer.from(mockSignAndSend.mock.calls[0][0][0]));
    expect(tx0.signatures).toHaveLength(1);
  });

  it('refuses before sending anything when TX2 does not require our ctx as a signer', async () => {
    // an old / tampered server: TX2 creates some other account, our ctx is not a signer
    mockFetch.mockImplementationOnce(async () => ({
      ok: true,
      json: async () => ({
        slab_address: 'slab',
        unsigned_txs: [plainTx(), plainTx(), buildTx2(Keypair.generate().publicKey), plainTx(), plainTx()].map(b64),
      }),
    }));
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });

    const { result } = renderHook(() => useCreateMarket());
    await act(async () => {
      await result.current.deploy({ mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', name: 'Test Market' });
    });

    expect(result.current.state.error).toContain('matcher ctx as a signer of TX2');
    expect(mockSignAndSend).not.toHaveBeenCalled();
  });

  it('cosignWithMatcherCtx throws when the ctx is not a required signer', () => {
    const { cosignWithMatcherCtx } = require('../../src/lib/matcherCtx');
    expect(() => cosignWithMatcherCtx(plainTx(), Keypair.generate())).toThrow(/signer of TX2/);
  });
});
