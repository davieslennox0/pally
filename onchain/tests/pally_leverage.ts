import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { createAccount, createMint, getAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { expect } from "chai";
import { PallyLeverage } from "../target/types/pally_leverage";

const USD = (v: number) => new BN(Math.round(v * 1_000_000));
const usd = (raw: bigint | number) => Number(raw) / 1_000_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LONG = { long: {} };
const SHORT = { short: {} };
const R = { band: { bandTouched: {} }, resolved: { resolved: {} }, expired: { expired: {} } };

describe("pally_leverage", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.PallyLeverage as Program<PallyLeverage>;
  const conn = provider.connection;
  const admin = (provider.wallet as anchor.Wallet).payer;

  const keeper = Keypair.generate();
  const treasuryOwner = Keypair.generate();
  const maker = Keypair.generate();
  const taker = Keypair.generate();
  const stranger = Keypair.generate();
  const market = Keypair.generate().publicKey;
  const yesMint = Keypair.generate().publicKey;

  let mint: PublicKey;
  let makerToken: PublicKey;
  let takerToken: PublicKey;
  let treasuryToken: PublicKey;
  let nonce = 0;

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const [authority] = PublicKey.findProgramAddressSync([Buffer.from("authority")], program.programId);
  const contractPda = (m: PublicKey, n: number) =>
    PublicKey.findProgramAddressSync([Buffer.from("contract"), m.toBuffer(), new BN(n).toArrayLike(Buffer, "le", 8)], program.programId)[0];
  const vaultPda = (c: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("vault"), c.toBuffer()], program.programId)[0];
  const bal = async (a: PublicKey) => (await getAccount(conn, a)).amount;
  const now = async () => (await conn.getBlockTime(await conn.getSlot()))!;

  async function expectErr(p: Promise<unknown>, code: string) {
    try {
      await p;
    } catch (e: any) {
      const s = String(e?.error?.errorCode?.code ?? e?.message ?? e) + " " + JSON.stringify(e?.logs ?? []);
      expect(s).to.include(code);
      return;
    }
    expect.fail(`expected ${code}`);
  }

  async function create(opts: { side?: object; entry?: number; lev?: number; margin?: BN; offerIn?: number; expiryIn?: number } = {}) {
    const n = ++nonce;
    const t = await now();
    const contract = contractPda(maker.publicKey, n);
    await program.methods
      .createOffer(new BN(n), (opts.side ?? LONG) as any, opts.entry ?? 6000, opts.lev ?? 3, opts.margin ?? USD(10),
        new BN(t + (opts.offerIn ?? 600)), new BN(t + (opts.expiryIn ?? 3600)))
      .accountsPartial({ maker: maker.publicKey, config, authority, contract, vault: vaultPda(contract), makerToken,
        collateralMint: mint, marketLedger: market, yesMint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId })
      .signers([maker])
      .rpc();
    return contract;
  }

  async function accept(contract: PublicKey) {
    await program.methods.acceptOffer()
      .accountsPartial({ taker: taker.publicKey, config, contract, vault: vaultPda(contract), takerToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([taker]).rpc();
  }

  async function settle(contract: PublicKey, price: number, reason: object, signer: Keypair = keeper) {
    await program.methods.settle(price, reason as any)
      .accountsPartial({ keeper: signer.publicKey, config, authority, contract, vault: vaultPda(contract), maker: maker.publicKey,
        makerToken, takerToken, treasuryToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([signer]).rpc();
  }

  /** Runs `fn` and returns how much maker and taker received (in USD). */
  async function delta(fn: () => Promise<unknown>) {
    const [m0, t0] = [await bal(makerToken), await bal(takerToken)];
    await fn();
    const [m1, t1] = [await bal(makerToken), await bal(takerToken)];
    return { maker: usd(m1 - m0), taker: usd(t1 - t0) };
  }

  async function expectClosed(contract: PublicKey) {
    expect(await conn.getAccountInfo(vaultPda(contract)), "vault closed").to.equal(null);
    expect(await conn.getAccountInfo(contract), "contract closed").to.equal(null);
  }

  before(async () => {
    for (const k of [keeper, treasuryOwner, maker, taker, stranger]) {
      const sig = await conn.requestAirdrop(k.publicKey, 5 * LAMPORTS_PER_SOL);
      await conn.confirmTransaction(sig, "confirmed");
    }
    mint = await createMint(conn, admin, admin.publicKey, null, 6);
    makerToken = await createAccount(conn, admin, mint, maker.publicKey);
    takerToken = await createAccount(conn, admin, mint, taker.publicKey);
    treasuryToken = await createAccount(conn, admin, mint, treasuryOwner.publicKey);
    await mintTo(conn, admin, mint, makerToken, admin, 1_000_000_000n);
    await mintTo(conn, admin, mint, takerToken, admin, 1_000_000_000n);
    await program.methods.initialize(keeper.publicKey, treasuryOwner.publicKey)
      .accountsPartial({ admin: admin.publicKey, config, authority, collateralMint: mint, systemProgram: SystemProgram.programId })
      .rpc();
  });

  it("1. Long 3x @6000, $10: band 4000-8000, taker margin $10", async () => {
    const c = await create();
    const k = await program.account.contract.fetch(c);
    expect(k.lowerBps).to.equal(4000);
    expect(k.upperBps).to.equal(8000);
    expect(k.contracts.toNumber()).to.equal(5000);
    expect(usd(k.takerMargin.toNumber())).to.equal(10);
    expect(usd(await bal(vaultPda(c)))).to.equal(10);
    await program.methods.cancelOffer()
      .accountsPartial({ caller: maker.publicKey, config, authority, contract: c, vault: vaultPda(c), maker: maker.publicKey, makerToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([maker]).rpc();
  });

  it("2. Price 4000 -> short gets $20, long $0", async () => {
    const c = await create();
    await accept(c);
    expect(usd(await bal(vaultPda(c)))).to.equal(20);
    const d = await delta(() => settle(c, 4000, R.band));
    expect(d).to.deep.equal({ maker: 0, taker: 20 });
    await expectClosed(c);
  });

  it("3. Price 8000 -> long gets $20", async () => {
    const c = await create();
    await accept(c);
    const d = await delta(() => settle(c, 8000, R.band));
    expect(d).to.deep.equal({ maker: 20, taker: 0 });
    await expectClosed(c);
  });

  it("4. Resolved YES (10000) -> long gets the full vault (capped)", async () => {
    const c = await create();
    await accept(c);
    const d = await delta(() => settle(c, 10000, R.resolved));
    expect(d).to.deep.equal({ maker: 20, taker: 0 });
    await expectClosed(c);
  });

  it("5. Resolved NO (0) -> short gets the full vault", async () => {
    const c = await create();
    await accept(c);
    const d = await delta(() => settle(c, 0, R.resolved));
    expect(d).to.deep.equal({ maker: 0, taker: 20 });
    await expectClosed(c);
  });

  it("6. Mutual close @7000 -> long $15, short $5", async () => {
    const c = await create();
    await accept(c);
    const d = await delta(() =>
      program.methods.settleMutual(7000)
        .accountsPartial({ maker: maker.publicKey, taker: taker.publicKey, config, authority, contract: c, vault: vaultPda(c), makerToken, takerToken, treasuryToken, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([maker, taker]).rpc());
    expect(d).to.deep.equal({ maker: 15, taker: 5 });
    await expectClosed(c);
  });

  it("7. Short maker @9000 3x, and long maker @9000 2x with the upper edge clamped at 10000", async () => {
    const s = await create({ side: SHORT, entry: 9000, lev: 3, margin: USD(10) });
    const ks = await program.account.contract.fetch(s);
    expect(ks.contracts.toNumber()).to.equal(30000);            // 10_000_000 * 3 / 1000
    expect([ks.lowerBps, ks.upperBps]).to.deep.equal([8667, 9333]);
    expect(usd(ks.takerMargin.toNumber())).to.equal(9.99);       // 30000 * (9000 - 8667)
    await accept(s);
    const ds = await delta(() => settle(s, 9333, R.band));       // short maker loses at the upper edge
    expect(ds.maker).to.be.closeTo(0.01, 1e-9);                  // 10 - 30000*333 = 0.01 left to the short
    expect(ds.taker).to.be.closeTo(19.98, 1e-9);
    await expectClosed(s);

    const l = await create({ side: LONG, entry: 9000, lev: 2, margin: USD(10) });
    const kl = await program.account.contract.fetch(l);
    expect(kl.contracts.toNumber()).to.equal(2222);              // floor(20_000_000 / 9000)
    expect([kl.lowerBps, kl.upperBps]).to.deep.equal([4500, 10000]);
    expect(usd(kl.takerMargin.toNumber())).to.equal(2.222);      // 2222 * (10000 - 9000)
    await accept(l);
    const dl = await delta(() => settle(l, 10000, R.resolved));
    expect(dl.maker).to.be.closeTo(12.222, 1e-9);               // the whole vault
    expect(dl.taker).to.equal(0);
    await expectClosed(l);
  });

  it("8. Limits: $21 margin, TVL cap, leverage 1 and 6 rejected", async () => {
    await expectErr(create({ margin: USD(21) }), "MarginTooLarge");
    await expectErr(create({ lev: 1 }), "BadLeverage");
    await expectErr(create({ lev: 6 }), "BadLeverage");
    await program.methods.setCaps(USD(20), USD(30)).accountsPartial({ admin: admin.publicKey, config }).rpc();
    const first = await create();                                 // reserves $20 of $30
    await expectErr(create(), "TvlCap");                          // another $20 would exceed the cap
    await program.methods.cancelOffer()
      .accountsPartial({ caller: maker.publicKey, config, authority, contract: first, vault: vaultPda(first), maker: maker.publicKey, makerToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([maker]).rpc();
    await program.methods.setCaps(USD(20), USD(500)).accountsPartial({ admin: admin.publicKey, config }).rpc();
  });

  it("9. Non-keeper settle rejected; mid-band settle without a reason rejected", async () => {
    const c = await create();
    await accept(c);
    await expectErr(settle(c, 4000, R.band, stranger), "NotKeeper");
    await expectErr(settle(c, 6000, R.band), "SettleNotAllowed");
    await expectErr(settle(c, 5000, R.resolved), "SettleNotAllowed");
    await expectErr(settle(c, 6000, R.expired), "SettleNotAllowed");
    await settle(c, 4000, R.band);
    await expectClosed(c);
  });

  it("10. Paused blocks create_offer; settle and cancel still work", async () => {
    const open = await create();
    const matched = await create();
    await accept(matched);
    await program.methods.setPaused(true).accountsPartial({ admin: admin.publicKey, config }).rpc();
    await expectErr(create(), "Paused");
    await settle(matched, 8000, R.band);
    await expectClosed(matched);
    await program.methods.cancelOffer()
      .accountsPartial({ caller: maker.publicKey, config, authority, contract: open, vault: vaultPda(open), maker: maker.publicKey, makerToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([maker]).rpc();
    await expectClosed(open);
    await program.methods.setPaused(false).accountsPartial({ admin: admin.publicKey, config }).rpc();
  });

  it("11. Cancel: maker refunds; stranger rejected before offer expiry, allowed after", async () => {
    const a = await create();
    const d = await delta(() =>
      program.methods.cancelOffer()
        .accountsPartial({ caller: maker.publicKey, config, authority, contract: a, vault: vaultPda(a), maker: maker.publicKey, makerToken, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([maker]).rpc());
    expect(d.maker).to.equal(10);
    await expectClosed(a);

    const b = await create({ offerIn: 3 });
    const cancelByStranger = () => program.methods.cancelOffer()
      .accountsPartial({ caller: stranger.publicKey, config, authority, contract: b, vault: vaultPda(b), maker: maker.publicKey, makerToken, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([stranger]).rpc();
    await expectErr(cancelByStranger(), "NotAllowed");
    await sleep(5000);
    const d2 = await delta(cancelByStranger);
    expect(d2.maker).to.equal(10);                               // refund still goes to the maker
    await expectClosed(b);
  });

  it("12. After every path: vaults closed and TVL back to zero", async () => {
    const cfg = await program.account.config.fetch(config);
    expect(cfg.tvl.toNumber()).to.equal(0);
    expect(usd(await bal(treasuryToken))).to.equal(0);           // no rounding dust in these cases
  });
});
