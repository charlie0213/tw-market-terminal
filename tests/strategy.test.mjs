import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_RISK,
  MIN_TRAIL,
  MAX_TRAIL,
  MAX_LOTS,
  instrumentKey,
  clampTrail,
  ratchet,
  observeQuote,
  recoverDailyPeaks,
  createLot,
  portfolioRisk,
  addOnLimit,
  calcIndicators,
  recommend,
  alertTransition,
} from '../public/js/strategy.js';

const TSMC = { market: 'tse', symbol: '2330', name: '台積電', type: 'stock' };
const ETF50 = { market: 'tse', symbol: '0050', name: '元大台灣50', type: 'etf' };

function makeCandles(count, { start = 100, step = 1, spread = 2, startDate = '2026-01-01' } = {}) {
  const rows = [];
  const baseMs = Date.parse(`${startDate}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const close = start + i * step;
    const high = close + spread;
    const low = Math.max(1, close - spread);
    const open = close - step * 0.5;
    const date = new Date(baseMs + i * 86400000).toISOString().slice(0, 10);
    rows.push({ date, open, high, low, close, volume: 10000 });
  }
  return rows;
}

test('constants & clampTrail boundaries', () => {
  assert.equal(INITIAL_RISK, 0.10);
  assert.equal(MIN_TRAIL, 5);
  assert.equal(MAX_TRAIL, 15);
  assert.equal(MAX_LOTS, 100);
  assert.equal(instrumentKey(TSMC), 'tse:2330');
  assert.equal(clampTrail(2), 5);
  assert.equal(clampTrail(10.4), 10);
  assert.equal(clampTrail(22), 15);
});

test('ratchet invariant: stop only moves up and never drops when loosening trail', () => {
  let lot = createLot({
    instrument: TSMC,
    buy: 100,
    qty: 1000,
    id: 'lot-1',
    openedAt: Date.parse('2026-06-01T01:30:00Z'),
    lots: [],
    defaultTrail: 10,
  });
  assert.equal(lot.peak, 100);
  assert.equal(lot.stop, 90);

  // Tighten trail to 5% -> stop rises to 95
  lot = ratchet({ ...lot, trail: 5 });
  assert.equal(lot.stop, 95);

  // Loosen trail back to 15% -> stop MUST remain 95
  lot = ratchet({ ...lot, trail: 15 });
  assert.equal(lot.stop, 95);

  // New peak at 120 with 15% trail -> 120 * 0.85 = 102 > 95 -> stop rises to 102
  lot = ratchet(lot, 120);
  assert.equal(lot.peak, 120);
  assert.equal(lot.stop, 102);

  // Lower price observed -> peak and stop unchanged
  const unchanged = ratchet(lot, 108);
  assert.equal(unchanged, lot);
  assert.equal(unchanged.peak, 120);
  assert.equal(unchanged.stop, 102);
});

test('observeQuote & recoverDailyPeaks respect openedAt and Taipei date', () => {
  const openedAt = Date.parse('2026-06-01T02:00:00Z'); // 2026-06-01 10:00 Taipei
  let lot = createLot({ instrument: TSMC, buy: 100, qty: 1000, id: 'lot-q', openedAt, lots: [] });

  // Stale quote before openedAt is ignored
  const before = observeQuote(lot, { price: 130, high: 140, at: openedAt - 1000, kind: 'trade' });
  assert.equal(before.peak, 100);

  // Same Taipei date: ignores intraday high, uses trade price
  const sameDay = observeQuote(lot, { price: 105, high: 120, at: openedAt + 3600000, kind: 'trade' });
  assert.equal(sameDay.peak, 105);
  assert.equal(sameDay.stop, 94.5);

  // Next Taipei date: includes intraday high
  const nextDay = observeQuote(sameDay, {
    price: 106,
    high: 115,
    at: Date.parse('2026-06-02T03:00:00Z'),
    kind: 'trade',
  });
  assert.equal(nextDay.peak, 115);
  assert.equal(nextDay.stop, 103.5);

  // recoverDailyPeaks only considers rows strictly after opened Taipei date
  const recovered = recoverDailyPeaks(lot, [
    { date: '2026-06-01', high: 200, low: 95, close: 100 },
    { date: '2026-06-02', high: 125, low: 100, close: 120 },
  ]);
  assert.equal(recovered.peak, 125);
  assert.equal(recovered.stop, 112.5);
});

test('addOnLimit enforces 10% initial baseCapital risk budget', () => {
  // Lot 1: buy 100, qty 1000 -> baseCapital 100,000, budget = 10,000
  let lot1 = createLot({
    instrument: TSMC,
    buy: 100,
    qty: 1000,
    id: 'lot-1',
    openedAt: Date.parse('2026-06-01T01:30:00Z'),
    lots: [],
    defaultTrail: 10,
  });

  // Initially stop = 90 -> existing loss = (100 - 90) * 1000 = 10,000 -> budget exhausted
  const exhausted = addOnLimit([lot1], TSMC, 105);
  assert.equal(exhausted.limit, 0);

  // Tighten stop to 95 -> existing loss = 5,000 -> remaining budget = 5,000
  // Add-on at price 105 -> stop = max(94.5, 95) = 95 -> riskPerShare = 10 -> limit = 500 shares
  lot1 = ratchet({ ...lot1, trail: 5 });
  assert.equal(lot1.stop, 95);

  const res = addOnLimit([lot1], TSMC, 105);
  assert.equal(res.stop, 95);
  assert.equal(res.riskPerShare, 10);
  assert.equal(res.limit, 500);

  // Price at or below stop -> limit = 0
  const below = addOnLimit([lot1], TSMC, 95);
  assert.equal(below.limit, 0);

  // Second lot of same instrument inherits baseCapital and does not double-count in portfolioRisk
  const lot2 = createLot({
    instrument: TSMC,
    buy: 105,
    qty: 500,
    id: 'lot-2',
    openedAt: Date.parse('2026-06-03T01:30:00Z'),
    lots: [lot1],
  });
  assert.equal(lot2.baseCapital, 100000);
  assert.equal(lot2.stop, 95);

  const risk = portfolioRisk([lot1, lot2]);
  assert.equal(risk.base, 100000);
  assert.equal(risk.budget, 10000);
  assert.equal(risk.loss, 10000);
  assert.equal(risk.remaining, 0);

  // Adding a second distinct instrument expands portfolio baseCapital
  const lot3 = createLot({
    instrument: ETF50,
    buy: 200,
    qty: 500,
    id: 'lot-3',
    openedAt: Date.parse('2026-06-04T01:30:00Z'),
    lots: [lot1, lot2],
  });
  const risk2 = portfolioRisk([lot1, lot2, lot3]);
  assert.equal(risk2.base, 200000);
  assert.equal(risk2.budget, 20000);
});

test('calcIndicators & recommend: ATR/ADX defense modes and 40% gain tightening', () => {
  // Insufficient rows
  assert.equal(calcIndicators(makeCandles(40)), null);
  const noInd = recommend({ buy: 100, peak: 100 }, null, null);
  assert.equal(noInd.suggested, null);

  // Strong uptrend with high volatility (ATR/price >= 4%)
  const strongHighVol = makeCandles(80, { start: 50, step: 1.2, spread: 4.5 });
  const indStrong = calcIndicators(strongHighVol);
  assert.ok(indStrong.adx >= 25);
  assert.ok(indStrong.pdi > indStrong.mdi);
  assert.ok(indStrong.lastClose > indStrong.ma20 && indStrong.ma20 > indStrong.ma60);

  const recStrong = recommend({ buy: 130, peak: 145 }, indStrong, null);
  // Base 10 + 2 (strong) + 2 (strong & atrPct >= 4) = 14
  assert.equal(recStrong.suggested, 14);

  // Same strong trend, but lot already up >= 40% -> tightens by 2% (14 - 2 = 12)
  const recProfit = recommend({ buy: 100, peak: 145 }, indStrong, null);
  assert.equal(recProfit.suggested, 12);

  // Weak downtrend with low volatility (ATR/price < 2%)
  const weakLowVol = makeCandles(80, { start: 300, step: -0.6, spread: 0.8 });
  const indWeak = calcIndicators(weakLowVol);
  assert.ok(indWeak.lastClose < indWeak.ma20 || indWeak.mdi > indWeak.pdi);
  const recWeak = recommend({ buy: 260, peak: 260 }, indWeak, null);
  // Base 10 - 2 (weak) - 1 (atrPct < 2) = 7
  assert.equal(recWeak.suggested, 7);
});

test('alertTransition: 2% near warning, hit event, and >3% reset hysteresis', () => {
  const stop = 100;
  // Above 1.02 -> stays clear
  assert.deepEqual(alertTransition('clear', 102.5, stop), { state: 'clear', event: null });
  // Within 2% -> fires near
  assert.deepEqual(alertTransition('clear', 102.0, stop), { state: 'near', event: 'near' });
  // Still between 1.00 and 1.03 -> stays near without refiring
  assert.deepEqual(alertTransition('near', 102.8, stop), { state: 'near', event: null });
  // Rebounds above 3% -> resets to clear
  assert.deepEqual(alertTransition('near', 103.1, stop), { state: 'clear', event: null });
  // Drops to stop -> fires hit
  assert.deepEqual(alertTransition('near', 100.0, stop), { state: 'hit', event: 'hit' });
  // Stays below stop -> no duplicate hit
  assert.deepEqual(alertTransition('hit', 99.0, stop), { state: 'hit', event: null });
});
