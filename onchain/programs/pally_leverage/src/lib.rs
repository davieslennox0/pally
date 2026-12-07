//! Pally Leverage: peer-to-peer, fully collateralised leveraged contracts on a World market's YES price.
//!
//! Two users take opposite sides (LONG / SHORT the YES price, in bps 0..=10000). Both lock margin in a vault.
//! Each side's margin is exactly its maximum loss inside a price band, so payouts always fit in the vault:
//! no house counterparty, no pooled liquidity, no bad debt.
//!
//! Band math (all on-chain; nothing from the client is trusted):
//!   maker LONG : n = m*L/e          h = e/L          lower = e-h  upper = min(e+h, 10000)  taker = n*(upper-e)
//!   maker SHORT: n = m*L/(10000-e)  h = (10000-e)/L  upper = e+h  lower = max(e-h, 0)      taker = n*(e-lower)
//! Payout at price p clamped to [lower, upper]: long_pnl = n*(p-e); long gets long_margin + long_pnl,
//! short gets short_margin - long_pnl. Integer division floors n and h, so n*h <= margin and every payout is
//! >= 0; long + short == vault. Any dust (none by construction) goes to the treasury.
use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

declare_id!("3RMPVuCPgJ1jDGGmZvujmKPBS66H83n23dAFdVwC4TXV");

pub const BPS: u64 = 10_000;
pub const MIN_ENTRY: u16 = 100;
pub const MAX_ENTRY: u16 = 9_900;
pub const MIN_LEVERAGE: u8 = 2;
pub const MAX_LEVERAGE: u8 = 5;

#[program]
pub mod pally_leverage {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, keeper: Pubkey, treasury: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.keeper = keeper;
        c.treasury = treasury;
        c.collateral_mint = ctx.accounts.collateral_mint.key();
        c.paused = false;
        c.max_margin = 20 * 10u64.pow(ctx.accounts.collateral_mint.decimals as u32); // 20 USDC
        c.tvl_cap = 500 * 10u64.pow(ctx.accounts.collateral_mint.decimals as u32); // 500 USDC
        c.tvl = 0;
        c.fee_bps = 0;
        c.bump = ctx.bumps.config;
        c.authority_bump = ctx.bumps.authority;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_offer(
        ctx: Context<CreateOffer>,
        nonce: u64,
        maker_side: Side,
        entry_bps: u16,
        leverage: u8,
        maker_margin: u64,
        offer_expiry_ts: i64,
        expiry_ts: i64,
    ) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        require!(!cfg.paused, LevError::Paused);
        require!((MIN_LEVERAGE..=MAX_LEVERAGE).contains(&leverage), LevError::BadLeverage);
        require!((MIN_ENTRY..=MAX_ENTRY).contains(&entry_bps), LevError::BadEntry);
        require!(maker_margin > 0 && maker_margin <= cfg.max_margin, LevError::MarginTooLarge);
        let now = Clock::get()?.unix_timestamp;
        require!(expiry_ts > now, LevError::BadExpiry);
        require!(offer_expiry_ts > now && offer_expiry_ts <= expiry_ts, LevError::BadExpiry);

        let band = compute_band(maker_side, entry_bps, leverage, maker_margin)?;
        require!(band.contracts > 0 && band.taker_margin > 0, LevError::MarginTooSmall);
        let new_tvl = cfg
            .tvl
            .checked_add(maker_margin)
            .and_then(|v| v.checked_add(band.taker_margin))
            .ok_or(LevError::MathOverflow)?;
        require!(new_tvl <= cfg.tvl_cap, LevError::TvlCap);
        cfg.tvl = new_tvl;

        let k = &mut ctx.accounts.contract;
        k.maker = ctx.accounts.maker.key();
        k.taker = None;
        k.nonce = nonce;
        k.maker_side = maker_side;
        k.market_ledger = ctx.accounts.market_ledger.key();
        k.yes_mint = ctx.accounts.yes_mint.key();
        k.entry_bps = entry_bps;
        k.leverage = leverage;
        k.contracts = band.contracts;
        k.maker_margin = maker_margin;
        k.taker_margin = band.taker_margin;
        k.lower_bps = band.lower;
        k.upper_bps = band.upper;
        k.offer_expiry_ts = offer_expiry_ts;
        k.expiry_ts = expiry_ts;
        k.state = State::Open;
        k.bump = ctx.bumps.contract;
        k.vault_bump = ctx.bumps.vault;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.maker_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.maker.to_account_info(),
                },
            ),
            maker_margin,
        )?;
        emit!(OfferCreated {
            contract: k.key(),
            maker: k.maker,
            maker_side,
            market_ledger: k.market_ledger,
            entry_bps,
            leverage,
            contracts: band.contracts,
            maker_margin,
            taker_margin: band.taker_margin,
            lower_bps: band.lower,
            upper_bps: band.upper,
            offer_expiry_ts,
            expiry_ts,
        });
        Ok(())
    }

    pub fn accept_offer(ctx: Context<AcceptOffer>) -> Result<()> {
        let k = &mut ctx.accounts.contract;
        require!(k.state == State::Open, LevError::NotOpen);
        require!(ctx.accounts.taker.key() != k.maker, LevError::SelfMatch);
        require!(Clock::get()?.unix_timestamp < k.offer_expiry_ts, LevError::OfferExpired);
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.taker_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.taker.to_account_info(),
                },
            ),
            k.taker_margin,
        )?;
        k.taker = Some(ctx.accounts.taker.key());
        k.state = State::Matched;
        emit!(OfferAccepted { contract: k.key(), taker: ctx.accounts.taker.key() });
        Ok(())
    }

    pub fn cancel_offer(ctx: Context<CancelOffer>) -> Result<()> {
        let k = &ctx.accounts.contract;
        require!(k.state == State::Open, LevError::NotOpen);
        let caller = ctx.accounts.caller.key();
        let now = Clock::get()?.unix_timestamp;
        require!(caller == k.maker || now >= k.offer_expiry_ts, LevError::NotAllowed);

        let cfg = &mut ctx.accounts.config;
        cfg.tvl = cfg
            .tvl
            .checked_sub(k.maker_margin.checked_add(k.taker_margin).ok_or(LevError::MathOverflow)?)
            .ok_or(LevError::MathOverflow)?;
        let amount = ctx.accounts.vault.amount;
        let seeds: &[&[u8]] = &[b"authority", &[cfg.authority_bump]];
        pay(&ctx.accounts.token_program, &ctx.accounts.vault, &ctx.accounts.maker_token, &ctx.accounts.authority, seeds, amount)?;
        close_vault(&ctx.accounts.token_program, &ctx.accounts.vault, &ctx.accounts.maker.to_account_info(), &ctx.accounts.authority, seeds)?;
        emit!(OfferCancelled { contract: k.key(), by: caller, refunded: amount });
        Ok(())
    }

    pub fn settle(ctx: Context<Settle>, price_bps: u16, reason: SettleReason) -> Result<()> {
        require!(ctx.accounts.keeper.key() == ctx.accounts.config.keeper, LevError::NotKeeper);
        let k = &ctx.accounts.contract;
        require!(k.state == State::Matched, LevError::NotMatched);
        require!(price_bps as u64 <= BPS, LevError::BadPrice);
        let now = Clock::get()?.unix_timestamp;
        let ok = match reason {
            SettleReason::BandTouched => price_bps <= k.lower_bps || price_bps >= k.upper_bps,
            SettleReason::Resolved => price_bps == 0 || price_bps as u64 == BPS,
            SettleReason::Expired => now >= k.expiry_ts,
            SettleReason::Mutual => false, // only settle_mutual (both signatures) closes by agreement
        };
        require!(ok, LevError::SettleNotAllowed);
        do_settle(
            &ctx.accounts.contract,
            &mut ctx.accounts.config,
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.maker_token,
            &ctx.accounts.taker_token,
            &ctx.accounts.treasury_token,
            &ctx.accounts.authority,
            ctx.accounts.maker.to_account_info(),
            price_bps,
            reason,
        )
    }

    pub fn settle_mutual(ctx: Context<SettleMutual>, price_bps: u16) -> Result<()> {
        let k = &ctx.accounts.contract;
        require!(k.state == State::Matched, LevError::NotMatched);
        require!(Some(ctx.accounts.taker.key()) == k.taker, LevError::NotAllowed);
        require!(price_bps >= k.lower_bps && price_bps <= k.upper_bps, LevError::BadPrice);
        do_settle(
            &ctx.accounts.contract,
            &mut ctx.accounts.config,
            &ctx.accounts.token_program,
            &ctx.accounts.vault,
            &ctx.accounts.maker_token,
            &ctx.accounts.taker_token,
            &ctx.accounts.treasury_token,
            &ctx.accounts.authority,
            ctx.accounts.maker.to_account_info(),
            price_bps,
            SettleReason::Mutual,
        )
    }

    // ---------------------------------------------------------------- admin (never moves user funds)
    pub fn set_paused(ctx: Context<Admin>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        Ok(())
    }

    pub fn set_caps(ctx: Context<Admin>, max_margin: u64, tvl_cap: u64) -> Result<()> {
        ctx.accounts.config.max_margin = max_margin;
        ctx.accounts.config.tvl_cap = tvl_cap;
        Ok(())
    }

    pub fn set_keeper(ctx: Context<Admin>, keeper: Pubkey) -> Result<()> {
        ctx.accounts.config.keeper = keeper;
        Ok(())
    }

    pub fn set_treasury(ctx: Context<Admin>, treasury: Pubkey) -> Result<()> {
        ctx.accounts.config.treasury = treasury;
        Ok(())
    }
}

// -------------------------------------------------------------------- math
pub struct Band {
    pub contracts: u64,
    pub lower: u16,
    pub upper: u16,
    pub taker_margin: u64,
}

pub fn compute_band(maker_side: Side, entry_bps: u16, leverage: u8, maker_margin: u64) -> Result<Band> {
    let e = entry_bps as u128;
    let l = leverage as u128;
    let m = maker_margin as u128;
    let bps = BPS as u128;
    let (n, lower, upper, taker) = match maker_side {
        Side::Long => {
            let n = m.checked_mul(l).ok_or(LevError::MathOverflow)? / e;
            let h = e / l;
            let lower = e - h;
            let upper = (e + h).min(bps);
            (n, lower, upper, n.checked_mul(upper - e).ok_or(LevError::MathOverflow)?)
        }
        Side::Short => {
            let room = bps - e;
            let n = m.checked_mul(l).ok_or(LevError::MathOverflow)? / room;
            let h = room / l;
            let upper = e + h;
            let lower = e.saturating_sub(h);
            (n, lower, upper, n.checked_mul(e - lower).ok_or(LevError::MathOverflow)?)
        }
    };
    Ok(Band {
        contracts: u64::try_from(n).map_err(|_| LevError::MathOverflow)?,
        lower: lower as u16,
        upper: upper as u16,
        taker_margin: u64::try_from(taker).map_err(|_| LevError::MathOverflow)?,
    })
}

/// (long_payout, short_payout, dust). Never pays out more than long_margin + short_margin.
pub fn payouts(k: &Contract, price_bps: u16) -> Result<(u64, u64, u64)> {
    let (long_margin, short_margin) = match k.maker_side {
        Side::Long => (k.maker_margin, k.taker_margin),
        Side::Short => (k.taker_margin, k.maker_margin),
    };
    let total = (long_margin as i128).checked_add(short_margin as i128).ok_or(LevError::MathOverflow)?;
    let p = (price_bps.clamp(k.lower_bps, k.upper_bps)) as i128;
    let pnl = (k.contracts as i128).checked_mul(p - k.entry_bps as i128).ok_or(LevError::MathOverflow)?;
    let long_pay = (long_margin as i128 + pnl).clamp(0, total);
    let short_pay = (short_margin as i128 - pnl).clamp(0, total - long_pay);
    let dust = total - long_pay - short_pay;
    Ok((long_pay as u64, short_pay as u64, dust as u64))
}

#[allow(clippy::too_many_arguments)]
fn do_settle<'info>(
    contract: &Account<'info, Contract>,
    config: &mut Account<'info, Config>,
    token_program: &Program<'info, Token>,
    vault: &Account<'info, TokenAccount>,
    maker_token: &Account<'info, TokenAccount>,
    taker_token: &Account<'info, TokenAccount>,
    treasury_token: &Account<'info, TokenAccount>,
    authority: &UncheckedAccount<'info>,
    maker: AccountInfo<'info>,
    price_bps: u16,
    reason: SettleReason,
) -> Result<()> {
    let (long_pay, short_pay, rounding) = payouts(contract, price_bps)?;
    // The vault holds at least both margins. Anything above them (a stray transfer into the vault) cannot block
    // settlement: it goes to the treasury with the rounding dust.
    let owed = long_pay.checked_add(short_pay).and_then(|v| v.checked_add(rounding)).ok_or(LevError::MathOverflow)?;
    require!(vault.amount >= owed, LevError::VaultMismatch);
    let dust = vault.amount - long_pay - short_pay;
    let (maker_pay, taker_pay) = match contract.maker_side {
        Side::Long => (long_pay, short_pay),
        Side::Short => (short_pay, long_pay),
    };
    let seeds: &[&[u8]] = &[b"authority", &[config.authority_bump]];
    pay(token_program, vault, maker_token, authority, seeds, maker_pay)?;
    pay(token_program, vault, taker_token, authority, seeds, taker_pay)?;
    pay(token_program, vault, treasury_token, authority, seeds, dust)?;
    close_vault(token_program, vault, &maker, authority, seeds)?;
    config.tvl = config
        .tvl
        .checked_sub(contract.maker_margin.checked_add(contract.taker_margin).ok_or(LevError::MathOverflow)?)
        .ok_or(LevError::MathOverflow)?;
    emit!(ContractSettled { contract: contract.key(), price_bps, reason, long_payout: long_pay, short_payout: short_pay, dust });
    Ok(())
}

fn pay<'info>(
    token_program: &Program<'info, Token>,
    from: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    authority: &UncheckedAccount<'info>,
    seeds: &[&[u8]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            Transfer { from: from.to_account_info(), to: to.to_account_info(), authority: authority.to_account_info() },
            &[seeds],
        ),
        amount,
    )
}

fn close_vault<'info>(
    token_program: &Program<'info, Token>,
    vault: &Account<'info, TokenAccount>,
    rent_to: &AccountInfo<'info>,
    authority: &UncheckedAccount<'info>,
    seeds: &[&[u8]],
) -> Result<()> {
    token::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        CloseAccount { account: vault.to_account_info(), destination: rent_to.clone(), authority: authority.to_account_info() },
        &[seeds],
    ))
}

// -------------------------------------------------------------------- state
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub treasury: Pubkey,
    pub collateral_mint: Pubkey,
    pub paused: bool,
    pub max_margin: u64,
    pub tvl_cap: u64,
    pub tvl: u64,
    pub fee_bps: u16,
    pub bump: u8,
    pub authority_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Contract {
    pub maker: Pubkey,
    pub taker: Option<Pubkey>,
    pub nonce: u64,
    pub maker_side: Side,
    pub market_ledger: Pubkey,
    pub yes_mint: Pubkey,
    pub entry_bps: u16,
    pub leverage: u8,
    pub contracts: u64,
    pub maker_margin: u64,
    pub taker_margin: u64,
    pub lower_bps: u16,
    pub upper_bps: u16,
    pub offer_expiry_ts: i64,
    pub expiry_ts: i64,
    pub state: State,
    pub bump: u8,
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Side {
    Long,
    Short,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum State {
    Open,
    Matched,
    Settled,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum SettleReason {
    BandTouched,
    Resolved,
    Expired,
    Mutual,
}

// -------------------------------------------------------------------- accounts
#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: PDA that owns every vault; signs payouts only through the program's formula.
    #[account(seeds = [b"authority"], bump)]
    pub authority: UncheckedAccount<'info>,
    pub collateral_mint: Account<'info, Mint>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateOffer<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = collateral_mint)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: PDA vault authority.
    #[account(seeds = [b"authority"], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(init, payer = maker, space = 8 + Contract::INIT_SPACE, seeds = [b"contract", maker.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub contract: Box<Account<'info, Contract>>,
    #[account(init, payer = maker, seeds = [b"vault", contract.key().as_ref()], bump, token::mint = collateral_mint, token::authority = authority)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = collateral_mint, token::authority = maker)]
    pub maker_token: Box<Account<'info, TokenAccount>>,
    pub collateral_mint: Box<Account<'info, Mint>>,
    /// CHECK: the World market this contract tracks (recorded for the keeper and indexer; not read on-chain).
    pub market_ledger: UncheckedAccount<'info>,
    /// CHECK: the market's YES outcome mint (recorded only).
    pub yes_mint: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AcceptOffer<'info> {
    #[account(mut)]
    pub taker: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [b"contract", contract.maker.as_ref(), &contract.nonce.to_le_bytes()], bump = contract.bump)]
    pub contract: Box<Account<'info, Contract>>,
    #[account(mut, seeds = [b"vault", contract.key().as_ref()], bump = contract.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = taker)]
    pub taker_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelOffer<'info> {
    pub caller: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: PDA vault authority.
    #[account(seeds = [b"authority"], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut, close = maker, has_one = maker, seeds = [b"contract", contract.maker.as_ref(), &contract.nonce.to_le_bytes()], bump = contract.bump)]
    pub contract: Box<Account<'info, Contract>>,
    #[account(mut, seeds = [b"vault", contract.key().as_ref()], bump = contract.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: receives the contract and vault rent; must be the maker (has_one).
    #[account(mut)]
    pub maker: UncheckedAccount<'info>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = contract.maker)]
    pub maker_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: PDA vault authority.
    #[account(seeds = [b"authority"], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut, close = maker, has_one = maker, seeds = [b"contract", contract.maker.as_ref(), &contract.nonce.to_le_bytes()], bump = contract.bump)]
    pub contract: Box<Account<'info, Contract>>,
    #[account(mut, seeds = [b"vault", contract.key().as_ref()], bump = contract.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    /// CHECK: receives the contract and vault rent; must be the maker (has_one).
    #[account(mut)]
    pub maker: UncheckedAccount<'info>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = contract.maker)]
    pub maker_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, constraint = Some(taker_token.owner) == contract.taker @ LevError::NotAllowed)]
    pub taker_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = config.treasury)]
    pub treasury_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettleMutual<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,
    pub taker: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: PDA vault authority.
    #[account(seeds = [b"authority"], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut, close = maker, has_one = maker, seeds = [b"contract", contract.maker.as_ref(), &contract.nonce.to_le_bytes()], bump = contract.bump)]
    pub contract: Box<Account<'info, Contract>>,
    #[account(mut, seeds = [b"vault", contract.key().as_ref()], bump = contract.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = maker)]
    pub maker_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = taker)]
    pub taker_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = config.treasury)]
    pub treasury_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Admin<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
}

// -------------------------------------------------------------------- events + errors
#[event]
pub struct OfferCreated {
    pub contract: Pubkey,
    pub maker: Pubkey,
    pub maker_side: Side,
    pub market_ledger: Pubkey,
    pub entry_bps: u16,
    pub leverage: u8,
    pub contracts: u64,
    pub maker_margin: u64,
    pub taker_margin: u64,
    pub lower_bps: u16,
    pub upper_bps: u16,
    pub offer_expiry_ts: i64,
    pub expiry_ts: i64,
}

#[event]
pub struct OfferAccepted {
    pub contract: Pubkey,
    pub taker: Pubkey,
}

#[event]
pub struct OfferCancelled {
    pub contract: Pubkey,
    pub by: Pubkey,
    pub refunded: u64,
}

#[event]
pub struct ContractSettled {
    pub contract: Pubkey,
    pub price_bps: u16,
    pub reason: SettleReason,
    pub long_payout: u64,
    pub short_payout: u64,
    pub dust: u64,
}

#[error_code]
pub enum LevError {
    #[msg("Program is paused")]
    Paused,
    #[msg("Leverage must be 2 to 5")]
    BadLeverage,
    #[msg("Entry must be 100 to 9900 bps")]
    BadEntry,
    #[msg("Margin is above the per-contract maximum")]
    MarginTooLarge,
    #[msg("Margin is too small for this entry and leverage")]
    MarginTooSmall,
    #[msg("Expiry must be in the future, and the offer must expire no later than the contract")]
    BadExpiry,
    #[msg("Total value locked cap reached")]
    TvlCap,
    #[msg("Offer is not open")]
    NotOpen,
    #[msg("Contract is not matched")]
    NotMatched,
    #[msg("Maker cannot take their own offer")]
    SelfMatch,
    #[msg("Offer has expired")]
    OfferExpired,
    #[msg("Not allowed")]
    NotAllowed,
    #[msg("Only the keeper can settle")]
    NotKeeper,
    #[msg("Price must be within 0..=10000 bps (and inside the band for a mutual close)")]
    BadPrice,
    #[msg("Settlement conditions not met")]
    SettleNotAllowed,
    #[msg("Vault holds less than the payouts")]
    VaultMismatch,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
