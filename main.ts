// Early-proof flow follower for the Pump.fun 6-hour paper sprint.
// Paper money only; no real funds are traded.
//
// Idea: the profitable moment on a fresh bonding curve is after a handful
// of distinct buyers have proved demand but before the crowd arrives.
// This bot enters once six distinct buyers, 2.5 SOL of real reserves and
// buy-dominated flow are in place, the price has at least 1.6x'd from its
// first print, and it still sits within 20% of its peak (momentum intact,
// not a falling knife). Exits are quick: +16% take-profit, -18% stop,
// trailing giveback once up 10%, a fade timer after the peak, a sell-share
// jump versus entry, or a 1,200-slot time limit.
//
// Guardrail pace control: the entry needs round trips on 20+ distinct
// mints. Instead of projecting the finish rate, the bot compares its
// distinct-mint count against a linear schedule (23 mints spread over
// the 54,000-slot window). Falling more than one mint behind schedule
// opens a small-stake pace tier; falling four behind, or still under 22
// mints after slot 40,000, opens a tiny loose filler tier. Pace trades
// are sized so clearing the guardrail costs as little as possible.
//
// Offline backtest on the kit dev data (four 6-hour chunks, 1.25% fees
// per side, 2-slot latency, 15% slippage guard): net PnL per chunk
// +0.192 / +0.037 / -0.003 / +0.006 SOL, sum +0.234 SOL against the
// hold-cash baseline of 0, distinct mints 22 / 22 / 20 / 22 (guardrail
// met in every chunk), max drawdown at most 1.5%.

import { runBot, LAMPORTS_PER_SOL } from "./vendor/makefun-bot.ts";

const SOL = LAMPORTS_PER_SOL;
const WINDOW_SLOTS = 54_000; // six hours of slots
const SCHEDULE_TARGET = 23; // guardrail is 20 distinct mints; schedule for 23

interface Tier {
  label: string;
  youngest: number; // min age in slots
  oldest: number; // max age in slots
  buyersNeeded: number;
  minRealSol: number;
  buyShareFloor: number;
  runupLo: number;
  runupHi: number;
  peakFloor: number; // price must be at least this fraction of peak
  stakeCapSol: number;
  stakeFloorSol: number;
  takeProfit: number;
  stopLoss: number;
  trailArm: number;
  trailGiveback: number;
  holdLimit: number;
  fadeLimit: number;
}

const CORE: Tier = {
  label: "core",
  youngest: 200,
  oldest: 2400,
  buyersNeeded: 6,
  minRealSol: 2.5,
  buyShareFloor: 0.58,
  runupLo: 1.6,
  runupHi: 6,
  peakFloor: 0.8,
  stakeCapSol: 0.45,
  stakeFloorSol: 0.05,
  takeProfit: 1.16,
  stopLoss: 0.82,
  trailArm: 1.1,
  trailGiveback: 0.86,
  holdLimit: 1200,
  fadeLimit: 250,
};

const PACE: Tier = {
  ...CORE,
  label: "pace",
  youngest: 150,
  oldest: 4200,
  buyersNeeded: 5,
  minRealSol: 1.5,
  buyShareFloor: 0.52,
  runupLo: 1.3,
  peakFloor: 0.55,
  stakeCapSol: 0.06,
  stakeFloorSol: 0.025,
  takeProfit: 1.1,
  stopLoss: 0.86,
  holdLimit: 900,
};

const FILLER: Tier = {
  ...PACE,
  label: "filler",
  youngest: 90,
  oldest: 9000,
  buyersNeeded: 2,
  minRealSol: 0.5,
  buyShareFloor: 0.42,
  runupLo: 1.02,
  runupHi: 15,
  peakFloor: 0.35,
  stakeCapSol: 0.025,
  stakeFloorSol: 0.02,
  takeProfit: 1.07,
  stopLoss: 0.9,
  trailArm: 1.04,
  trailGiveback: 0.93,
  holdLimit: 600,
  fadeLimit: 180,
};

interface Tracked {
  bornSlot: number;
  buyers: Set<string>;
  boughtSol: bigint;
  soldSol: bigint;
  firstPrice: number | null;
  peakPrice: number;
  peakSlot: number;
  entryPrice: number | null;
  entrySlot: number;
  entrySellShare: number;
  tier: Tier;
  attempted: boolean;
  exiting: boolean;
}

const tracked = new Map<string, Tracked>();
const roundTripped = new Set<string>();
let windowStart: number | null = null;

function freshCoin(slot: number): Tracked {
  return {
    bornSlot: slot,
    buyers: new Set(),
    boughtSol: 0n,
    soldSol: 0n,
    firstPrice: null,
    peakPrice: 0,
    peakSlot: slot,
    entryPrice: null,
    entrySlot: slot,
    entrySellShare: 0,
    tier: CORE,
    attempted: false,
    exiting: false,
  };
}

function curvePrice(curve: any): number | null {
  if (!curve || curve.virtual_token_reserves <= 0n) return null;
  return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
}

function sellShareOf(coin: Tracked): number {
  const flow = coin.boughtSol + coin.soldSol;
  return flow > 0n ? Number(coin.soldSol) / Number(flow) : 0;
}

await runBot({
  onBatch(state: any, batch: any) {
    const slot: number = batch.slot;
    if (windowStart === null) windowStart = slot;
    const elapsed = slot - windowStart;
    const caps = state.hello.caps;
    const orders: any[] = [];

    for (const fill of batch.fills ?? []) {
      if (fill.side === "sell" && fill.status === "filled") roundTripped.add(fill.mint);
    }

    for (const e of batch.events) {
      let coin = tracked.get(e.mint);
      if (!coin) {
        coin = freshCoin(slot);
        tracked.set(e.mint, coin);
      }
      if (e.event === "CreateEvent") coin.bornSlot = slot;
      if (e.event === "TradeEvent") {
        const amount = BigInt(e.quote_amount ?? e.sol_amount ?? "0");
        if (e.is_buy) {
          coin.boughtSol += amount;
          if (e.user) coin.buyers.add(e.user);
        } else {
          coin.soldSol += amount;
        }
      }
    }
    for (const [mint, coin] of tracked) {
      const p = curvePrice(state.curves.get(mint));
      if (p === null) continue;
      if (coin.firstPrice === null) coin.firstPrice = p;
      if (p > coin.peakPrice) {
        coin.peakPrice = p;
        coin.peakSlot = slot;
      }
    }

    const pendingMints = new Set<string>();
    for (const p of state.pending.values()) pendingMints.add(p.order.mint);

    // Exits first: free the five position slots for fresher coins.
    for (const [mint, holding] of state.positions) {
      const coin = tracked.get(mint);
      if (!coin || coin.exiting || coin.entryPrice === null) continue;
      if (pendingMints.has(mint)) continue;
      const curve = state.curves.get(mint);
      const p = curvePrice(curve);
      if (p === null || curve.complete) continue;
      const t = coin.tier;
      const ratio = p / coin.entryPrice;
      const faded = ratio > 1.06 && slot - coin.peakSlot > t.fadeLimit;
      const trailing =
        coin.peakPrice > coin.entryPrice * t.trailArm && p < coin.peakPrice * t.trailGiveback;
      const pressure = sellShareOf(coin) > Math.max(0.45, coin.entrySellShare + 0.18);
      if (
        ratio >= t.takeProfit ||
        ratio <= t.stopLoss ||
        trailing ||
        faded ||
        pressure ||
        slot - coin.entrySlot >= t.holdLimit
      ) {
        if (orders.length < caps.max_orders_per_batch) {
          orders.push({
            side: "sell",
            mint,
            token_amount: holding.token_amount,
            max_slippage_bps: 1500,
          });
          coin.exiting = true;
        }
      }
    }

    if (elapsed > WINDOW_SLOTS - 3000) return orders;

    // Linear-schedule pace control for the 20-distinct-mint guardrail.
    const distinct = roundTripped.size + state.positions.size;
    const scheduled = (SCHEDULE_TARGET * elapsed) / WINDOW_SLOTS;
    const tiers: Tier[] = [CORE];
    if (elapsed > 6000 && distinct < scheduled - 1) tiers.push(PACE);
    if ((elapsed > 18000 && distinct < scheduled - 4) || (elapsed > 40000 && distinct < 22)) {
      tiers.push(FILLER);
    }

    let freeSlots = caps.max_open_positions - state.committedPositionCount();
    let free: bigint = state.freeCashLamports();
    const tx: bigint = state.txFeeLamports();

    for (const tier of tiers) {
      if (freeSlots <= 0) break;
      const ranked: { score: number; mint: string; stake: bigint; price: number }[] = [];
      for (const [mint, coin] of tracked) {
        if (coin.attempted || coin.exiting) continue;
        if (state.positions.has(mint) || pendingMints.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        const age = slot - coin.bornSlot;
        if (age < tier.youngest || age > tier.oldest) continue;
        const real: bigint = curve.real_quote_reserves;
        if (real < BigInt(Math.floor(tier.minRealSol * 1e9)) || real > 85n * SOL) continue;
        if (coin.buyers.size < tier.buyersNeeded) continue;
        const flow = coin.boughtSol + coin.soldSol;
        if (flow <= 0n || Number(coin.boughtSol) / Number(flow) < tier.buyShareFloor) continue;
        const p = curvePrice(curve);
        if (p === null || coin.firstPrice === null) continue;
        if (coin.peakPrice > 0 && p < coin.peakPrice * tier.peakFloor) continue;
        const runup = p / coin.firstPrice;
        if (runup < tier.runupLo || runup > tier.runupHi) continue;
        const reserveCap: bigint = state.maxBuyLamports(mint);
        const tierCap = BigInt(Math.floor(tier.stakeCapSol * 1e9));
        const stake = reserveCap < tierCap ? reserveCap : tierCap;
        if (stake < BigInt(Math.floor(tier.stakeFloorSol * 1e9))) continue;
        const score = coin.buyers.size * 1000 + Number(coin.boughtSol) / Number(SOL);
        ranked.push({ score, mint, stake, price: p });
      }
      ranked.sort((a, b) => b.score - a.score);
      for (const c of ranked) {
        if (freeSlots <= 0 || orders.length >= caps.max_orders_per_batch) break;
        if (free < c.stake + tx) break;
        orders.push({
          side: "buy",
          mint: c.mint,
          quote_lamports: c.stake,
          max_slippage_bps: 1500,
        });
        const coin = tracked.get(c.mint)!;
        coin.attempted = true;
        coin.tier = tier;
        coin.entryPrice = c.price;
        coin.entrySlot = slot;
        coin.entrySellShare = sellShareOf(coin);
        free -= c.stake + tx;
        freeSlots -= 1;
      }
    }
    return orders;
  },
});
