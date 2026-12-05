export const INITIAL_RISK = 0.10;
export const MIN_TRAIL = 5;
export const MAX_TRAIL = 15;
export const MAX_LOTS = 100;

export const instrumentKey = ({ market, symbol }) => `${market}:${symbol}`;
export const validPrice = (n) => Number.isFinite(n) && n > 0 && n <= 1e8;
export const validShares = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e8;
export const clampTrail = (n) => Math.max(MIN_TRAIL, Math.min(MAX_TRAIL, Math.round(n)));
export const taipeiDate = (ms = Date.now()) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

// Keeps the highest observed price and every already-effective stop, across all settings changes.
export function ratchet(lot, observedPeak = lot.peak) {
  const peak = Math.max(lot.peak, observedPeak);
  const stop = Math.max(lot.stop, peak * (100 - lot.trail) / 100);
  return peak === lot.peak && stop === lot.stop ? lot : { ...lot, peak, stop };
}

export function observeQuote(lot, quote) {
  if (!quote || !validPrice(quote.price) || quote.at < lot.openedAt ||
      (lot.observedAt && quote.at < lot.observedAt) || !['trade', 'close'].includes(quote.kind)) return lot;
  const includeHigh = taipeiDate(quote.at) > taipeiDate(lot.openedAt) && validPrice(quote.high);
  const next = ratchet(lot, includeHigh ? Math.max(quote.price, quote.high) : quote.price);
  return lot.observedAt === quote.at ? next : { ...next, observedAt: quote.at };
}

export function recoverDailyPeaks(lot, rows) {
  const opened = taipeiDate(lot.openedAt);
  const peak = rows.reduce((max, row) => row.date > opened ? Math.max(max, row.high) : max, lot.peak);
  return ratchet(lot, peak);
}

export function createLot({ instrument, buy, qty, id, openedAt, lots, defaultTrail = 10 }) {
  const group = lots.filter((lot) => instrumentKey(lot) === instrumentKey(instrument));
  const lot = {
    ...instrument, id, buy, qty, openedAt, trail: clampTrail(defaultTrail), peak: buy,
    stop: Math.max(buy * (1 - INITIAL_RISK), ...group.map((item) => item.stop)),
    baseCapital: group[0]?.baseCapital ?? buy * qty,
  };
  return ratchet(lot);
}

export function portfolioRisk(lots) {
  const bases = new Map();
  let loss = 0;
  for (const lot of lots) {
    bases.set(instrumentKey(lot), lot.baseCapital);
    loss += Math.max(0, lot.buy - lot.stop) * lot.qty;
  }
  const base = [...bases.values()].reduce((total, amount) => total + amount, 0);
  const budget = base * INITIAL_RISK;
  return { base, budget, loss, remaining: Math.max(0, budget - loss) };
}

export function addOnLimit(lots, instrument, price) {
  if (!validPrice(price)) return null;
  const group = lots.filter((lot) => instrumentKey(lot) === instrumentKey(instrument));
  if (!group.length) return null;
  const { budget, loss, remaining } = portfolioRisk(lots);
  const stop = Math.max(price * (1 - INITIAL_RISK), ...group.map((lot) => lot.stop));
  const riskPerShare = price - stop;
  if (riskPerShare <= 0) return { stop, limit: 0, reason: '預計買價已在停損價或以下。' };
  if (loss >= budget - 1e-7) return { stop, limit: 0, reason: '組合的風險預算已用完。' };
  let limit = Math.floor((remaining + 1e-7) / riskPerShare);
  if (!Number.isSafeInteger(limit) || limit < 0) limit = Number.MAX_SAFE_INTEGER;
  return { stop, limit, riskPerShare };
}

export function calcIndicators(rows) {
  if (rows.length < 65) return null;
  const period = 14;
  const ranges = rows.slice(1).map((row, i) => {
    const previous = rows[i];
    const up = row.high - previous.high;
    const down = previous.low - row.low;
    return [
      Math.max(row.high - row.low, Math.abs(row.high - previous.close), Math.abs(row.low - previous.close)),
      up > 0 && up > down ? up : 0,
      down > 0 && down > up ? down : 0,
    ];
  });
  let smoothed = ranges.slice(0, period).reduce((sum, row) => sum.map((x, i) => x + row[i]), [0, 0, 0]);
  let pdi = 0;
  let mdi = 0;
  const dx = [];
  for (let index = period - 1; index < ranges.length; index++) {
    if (index >= period) smoothed = smoothed.map((x, i) => x - x / period + ranges[index][i]);
    const [tr, plus, minus] = smoothed;
    pdi = tr ? 100 * plus / tr : 0;
    mdi = tr ? 100 * minus / tr : 0;
    dx.push(pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0);
  }
  let adx = dx.slice(0, period).reduce((sum, x) => sum + x, 0) / period;
  for (const x of dx.slice(period)) adx = (adx * (period - 1) + x) / period;
  const ma = (n) => rows.slice(-n).reduce((sum, row) => sum + row.close, 0) / n;
  const { close: lastClose, date: lastDate } = rows.at(-1);
  return { atr: smoothed[0] / period, adx, pdi, mdi, ma20: ma(20), ma60: ma(60), lastClose, lastDate };
}

export function recommend(lot, indicators, quote) {
  if (!indicators) return { suggested: null, reasons: ['需要至少 65 根已收盤日線。'] };
  const { adx, pdi, mdi, ma20, ma60, atr, lastClose, lastDate } = indicators;
  const price = quote && validPrice(quote.price) && taipeiDate(quote.at) >= lastDate ? quote.price : lastClose;
  const atrPct = 100 * atr / price;
  const strong = adx >= 25 && pdi > mdi && price > ma20 && ma20 > ma60;
  const weak = price < ma20 || mdi > pdi;
  let score = 10;
  const reasons = [];
  if (strong) {
    score += 2;
    reasons.push('ADX ≥ 25、+DI 領先且均線呈多頭排列，放寬 2 個百分點。');
  } else if (weak) {
    score -= 2;
    reasons.push('價格跌破 20 日均線或 −DI 領先，收緊 2 個百分點。');
  } else reasons.push('趨勢訊號未達調整條件，沿用 10% 基礎值。');
  if (strong && atrPct >= 4) {
    score += 2;
    reasons.push('ATR／價格 ≥ 4% 且多頭強勢，放寬 2 個百分點。');
  } else if (atrPct < 2) {
    score -= 1;
    reasons.push('ATR／價格 < 2%，收緊 1 個百分點。');
  } else if (atrPct >= 4) reasons.push('波動偏大，趨勢條件尚未達到放寬門檻。');
  if (lot.peak / lot.buy >= 1.4) {
    score -= 2;
    reasons.push('持倉最高漲幅達 40%，收緊 2 個百分點。');
  }
  return { suggested: clampTrail(score), reasons, atrPct };
}

export function alertTransition(previous = 'clear', price, stop) {
  if (price <= stop) return { state: 'hit', event: previous === 'hit' ? null : 'hit' };
  if (price > stop * 1.03) return { state: 'clear', event: null };
  if (price <= stop * 1.02 && previous === 'clear') return { state: 'near', event: 'near' };
  return { state: previous, event: null };
}
