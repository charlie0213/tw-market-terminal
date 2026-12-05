import { isTaipeiUsMarketOpen } from '../../public/js/market-clock.js';

const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const VALID_RANGES = new Set(['1mo', '3mo', '6mo', '1y', '2y', '5y', 'max']);
const JPY_TWD = 'JPYTWD=X';

export const US_STOCKS = [
  { symbol: 'NVDA', name: '輝達 NVIDIA' },
  { symbol: 'AMD', name: '超微 AMD' },
  { symbol: 'AAPL', name: '蘋果 Apple' },
  { symbol: 'MSFT', name: '微軟 Microsoft' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'AMZN', name: '亞馬遜 Amazon' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'AVGO', name: '博通 Broadcom' },
  { symbol: 'TSLA', name: '特斯拉 Tesla' },
  { symbol: 'TSM', name: '台積電 ADR' },
  { symbol: 'SPY', name: 'S&P 500 ETF' },
  { symbol: 'QQQ', name: 'Nasdaq 100 ETF' },
  { symbol: 'DIA', name: '道瓊 ETF' },
];

export const GLOBAL_INDICES = [
  { symbol: '^GSPC', name: 'S&P 500' },
  { symbol: '^NDX', name: 'Nasdaq 100' },
  { symbol: '^IXIC', name: 'Nasdaq' },
  { symbol: '^DJI', name: '道瓊工業' },
  { symbol: '^SOX', name: '費城半導體' },
  { symbol: '^VIX', name: 'VIX 恐慌指數' },
];

export const FX_PAIRS = [
  { symbol: 'TWD=X', name: '美元/台幣' },
  { symbol: 'JPY=X', name: '美元/日圓' },
  { symbol: 'JPYTWD=X', name: '日圓/台幣' },
];

export function roundNum(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function toYahooSymbol(id) {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  if (!raw.includes(':')) return raw;
  const [marketRaw, symbolRaw] = raw.split(':');
  const market = marketRaw.toLowerCase();
  const symbol = symbolRaw.trim();
  if (market === 'tse' && symbol.toLowerCase() === 't00') return '^TWII';
  if (market === 'otc' && symbol.toLowerCase() === 'o00') return '^TWOII';
  if (market === 'tse') return `${symbol.toUpperCase()}.TW`;
  if (market === 'otc') return `${symbol.toUpperCase()}.TWO`;
  return symbol;
}

export function formatDateInTimeZone(ms, timeZone = 'UTC') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(ms));
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC ISO slice if timezone identifier is unsupported
  }
  return new Date(ms).toISOString().slice(0, 10);
}

export function isUsMarketOpen(now = Date.now()) {
  return isTaipeiUsMarketOpen(now);
}

export async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function fetchYahooChart(
  yfSymbol,
  { range = '1y', interval = '1d', period1, period2, includePrePost = false, fetcher = fetch, timeoutMs = 8000 } = {},
) {
  const params = new URLSearchParams({ interval });
  if (period1 != null && period2 != null) {
    params.set('period1', String(period1));
    params.set('period2', String(period2));
  } else {
    params.set('range', range);
  }
  if (includePrePost) params.set('includePrePost', 'true');

  // 主機輪替重試：query1 失敗（429／5xx／逾時）時改用 query2，降低回測 503
  const hosts = [YAHOO_CHART_BASE, YAHOO_CHART_BASE.replace('query1.', 'query2.')];
  let lastErr = null;
  for (const base of hosts) {
    try {
      const url = new URL(`${base}${encodeURIComponent(yfSymbol)}`);
      url.search = params.toString();
      const response = await fetcher(url.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        lastErr = new Error(`Yahoo Finance HTTP ${response.status}`);
        if (response.status === 404) break;
        continue;
      }
      const payload = await response.json();
      const result = payload?.chart?.result?.[0];
      if (!result) {
        const errMsg = payload?.chart?.error?.description || 'Yahoo Finance returned empty chart';
        lastErr = new Error(errMsg);
        continue;
      }
      return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Yahoo Finance request failed');
}

export async function fetchHistory(id, { range = '1y', fetcher = fetch } = {}) {
  const yfSymbol = toYahooSymbol(id);
  if (!yfSymbol) {
    throw new Error('Invalid instrument id');
  }
  const safeRange = VALID_RANGES.has(range) ? range : '1y';
  if (yfSymbol === JPY_TWD) {
    const [usdTwd, usdJpy] = await Promise.all(['TWD=X', 'JPY=X'].map((leg) =>
      fetchHistory(leg, { range: safeRange, fetcher })));
    const yenByDate = new Map(usdJpy.rows.map((row) => [row.date, row.close]));
    const rows = usdTwd.rows.flatMap(({ date, close }) => {
      const yen = yenByDate.get(date);
      return yen > 0 ? [{ date, close: roundNum(close / yen, 6) }] : [];
    });
    return { id, symbol: yfSymbol, rows, source: 'Yahoo Finance 交叉收盤', official: false };
  }
  const result = await fetchYahooChart(yfSymbol, { range: safeRange, interval: '1d', fetcher });
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const tz = yfSymbol.endsWith('=X') ? 'UTC' : result.meta?.exchangeTimezoneName ||
    (yfSymbol.endsWith('.TW') || yfSymbol.endsWith('.TWO') || yfSymbol === '^TWII' || yfSymbol === '^TWOII' ? 'Asia/Taipei' : 'America/New_York');

  const byDate = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const close = quote.close?.[i];
    if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
    const open = Number.isFinite(quote.open?.[i]) ? quote.open[i] : close;
    const high = Number.isFinite(quote.high?.[i]) ? quote.high[i] : Math.max(open, close);
    const low = Number.isFinite(quote.low?.[i]) ? quote.low[i] : Math.min(open, close);
    const volume = Number.isFinite(quote.volume?.[i]) ? Math.round(quote.volume[i]) : 0;
    const date = formatDateInTimeZone(ts * 1000, tz);
    byDate.set(date, {
      date,
      open: roundNum(open, 4),
      high: roundNum(high, 4),
      low: roundNum(low, 4),
      close: roundNum(close, 4),
      volume,
    });
  }

  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    id,
    symbol: yfSymbol,
    rows,
    source: 'Yahoo Finance',
    official: false,
  };
}

export async function fetchBacktestSeries(symbol, { start, end, fetcher = fetch } = {}) {
  const yfSymbol = toYahooSymbol(symbol);
  if (!yfSymbol) throw new Error('Invalid symbol');

  const nowMs = Date.now();
  const startMs = start && Number.isFinite(Date.parse(start)) ? Date.parse(start) : nowMs - 365 * 24 * 3600 * 1000;
  const endMs = end && Number.isFinite(Date.parse(end)) ? Date.parse(end) : nowMs;
  const period1 = Math.floor(startMs / 1000);
  const period2 = Math.floor(endMs / 1000) + 86400;

  const result = await fetchYahooChart(yfSymbol, { period1, period2, interval: '1d', fetcher });
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const adjclose = result.indicators?.adjclose?.[0]?.adjclose ?? [];
  const tz = result.meta?.exchangeTimezoneName || (yfSymbol.endsWith('.TW') || yfSymbol.endsWith('.TWO') ? 'Asia/Taipei' : 'UTC');

  const startStr = start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null;
  const endStr = end && /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : null;

  const byDate = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const adj = adjclose[i];
    const rawClose = quote.close?.[i];
    const close = Number.isFinite(adj) && adj > 0 ? adj : rawClose;
    if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
    const date = formatDateInTimeZone(ts * 1000, tz);
    if (startStr && date < startStr) continue;
    if (endStr && date > endStr) continue;
    byDate.set(date, { date, close: roundNum(close, 4) });
  }

  return {
    symbol: yfSymbol,
    rows: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function extractYahooQuote(item, result, digits = 2) {
  const meta = result.meta ?? {};
  const timestamps = result.timestamp ?? [];
  const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
  const isFx = item.group === 'fx';
  const tz = isFx ? 'UTC' : (meta.exchangeTimezoneName || 'America/New_York');

  const closes = rawCloses.filter((v) => Number.isFinite(v) && v > 0);
  const lastClose = closes.length ? closes[closes.length - 1] : null;
  const price = Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0
    ? meta.regularMarketPrice
    : lastClose;

  const marketMs = Number.isFinite(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : null;
  const marketDate = marketMs ? formatDateInTimeZone(marketMs, tz) : null;

  // 以交易所日期去重，找出嚴格早於最新交易日的「真正昨收」，避免誤用 range=5d 的 chartPreviousClose（5日前）
  const dailyByDate = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const c = rawCloses[i];
    if (!Number.isFinite(ts) || !Number.isFinite(c) || c <= 0) continue;
    dailyByDate.set(formatDateInTimeZone(ts * 1000, tz), c);
  }
  const dailyEntries = [...dailyByDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let prevFromSeries = null, previousDate = null;
  if (marketDate && dailyEntries.length > 0) {
    for (let i = dailyEntries.length - 1; i >= 0; i--) {
      if (dailyEntries[i][0] < marketDate) {
        [previousDate, prevFromSeries] = dailyEntries[i];
        break;
      }
    }
  }
  if (!isFx && prevFromSeries == null && dailyEntries.length >= 2) {
    prevFromSeries = dailyEntries[dailyEntries.length - 2][1];
  }
  if (!isFx && prevFromSeries == null && closes.length >= 2) {
    prevFromSeries = closes[closes.length - 2];
  }

  const previousClose = isFx ? prevFromSeries : Number.isFinite(meta.previousClose) && meta.previousClose > 0
    ? meta.previousClose
    : prevFromSeries != null
      ? prevFromSeries
      : (Number.isFinite(meta.chartPreviousClose) && meta.chartPreviousClose > 0 ? meta.chartPreviousClose : null);

  const change = Number.isFinite(price) && Number.isFinite(previousClose) ? price - previousClose : null;
  const changePct = Number.isFinite(change) && Number.isFinite(previousClose) && previousClose > 0
    ? (change / previousClose) * 100
    : null;

  const marketTime = marketMs ? new Date(marketMs).toISOString() : null;

  return {
    symbol: item.symbol,
    name: item.name,
    price: roundNum(price, digits),
    previousClose: roundNum(previousClose, digits),
    change: roundNum(change, digits),
    changePct: roundNum(changePct, 2),
    currency: meta.currency ?? null,
    updatedAt: marketTime,
    ...(isFx ? { marketDate, previousDate } : {}),
    status: price != null ? 'ok' : 'unavailable',
  };
}

export function deriveYenTwd(usdTwd, usdJpy) {
  const price = usdTwd?.marketDate && usdTwd.marketDate === usdJpy?.marketDate &&
    usdTwd.price > 0 && usdJpy.price > 0 ? usdTwd.price / usdJpy.price : null;
  const previousClose = usdTwd?.previousDate && usdTwd.previousDate === usdJpy?.previousDate &&
    usdTwd.previousClose > 0 && usdJpy.previousClose > 0 ? usdTwd.previousClose / usdJpy.previousClose : null;
  const change = price != null && previousClose != null ? price - previousClose : null;
  const updatedAt = price != null && usdTwd.updatedAt && usdJpy.updatedAt
    ? [usdTwd.updatedAt, usdJpy.updatedAt].sort()[0] : null;
  return {
    symbol: JPY_TWD, name: '日圓/台幣', price: roundNum(price, 4),
    previousClose: roundNum(previousClose, 4), change: roundNum(change, 4),
    changePct: change == null ? null : roundNum(change / previousClose * 100, 2),
    currency: 'TWD', updatedAt, status: price == null ? 'unavailable' : 'derived',
  };
}

export async function fetchGlobalSnapshot({ fetcher = fetch, now = Date.now() } = {}) {
  const allItems = [
    ...US_STOCKS.map((item) => ({ ...item, group: 'stocks', digits: 2 })),
    ...GLOBAL_INDICES.map((item) => ({ ...item, group: 'indices', digits: 2 })),
    ...FX_PAIRS.filter(({ symbol }) => symbol !== JPY_TWD).map((item) => ({ ...item, group: 'fx', digits: 4 })),
  ];

  const fetched = await runWithConcurrency(allItems, 6, async (item) => {
    try {
      const result = await fetchYahooChart(item.symbol, {
        range: '5d',
        interval: '1d',
        includePrePost: true,
        fetcher,
        timeoutMs: 6500,
      });
      return { group: item.group, data: extractYahooQuote(item, result, item.digits) };
    } catch {
      return {
        group: item.group,
        data: {
          symbol: item.symbol,
          name: item.name,
          price: null,
          previousClose: null,
          change: null,
          changePct: null,
          currency: null,
          updatedAt: null,
          status: 'unavailable',
        },
      };
    }
  });

  const stocks = fetched.filter((x) => x.group === 'stocks').map((x) => x.data);
  const indices = fetched.filter((x) => x.group === 'indices').map((x) => x.data);
  const fx = fetched.filter((x) => x.group === 'fx').map((x) => x.data);

  fx.push(deriveYenTwd(fx.find((q) => q.symbol === 'TWD=X'), fx.find((q) => q.symbol === 'JPY=X')));

  return {
    stocks,
    indices,
    fx,
    checkedAt: new Date(now).toISOString(),
    usMarketOpen: isUsMarketOpen(now),
  };
}
