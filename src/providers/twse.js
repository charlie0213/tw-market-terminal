import catalogData from '../catalog.json' with { type: 'json' };
import { isTaipeiTwMarketOpen, isTaipeiFuturesMarketOpen } from '../../public/js/market-clock.js';
import { fetchYahooChart, formatDateInTimeZone, roundNum, runWithConcurrency, toYahooSymbol } from './global.js';

const MIS_URL = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp';
const MIS_REFERER = 'https://mis.twse.com.tw/stock/index.jsp';
const TWSE_FLOWS_URL = 'https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json';
const TWSE_T86_URL = 'https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999';
const TPEX_INDEX_URL = 'https://www.tpex.org.tw/openapi/v1/tpex_index';
const FINMIND_URL = 'https://api.finmindtrade.com/api/v4/data';
const CNYES_OTC_URL = 'https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWS:OTC01:INDEX';
const MAX_QUOTES = 50;
const MIS_BATCH_SIZE = 35;

// Worker 記憶體熱快取：保留最近一次成功抓到的盤中即時報價，避免單次 MIS 逾時就倒退回前一日收盤價
const LAST_LIVE_QUOTES = new Map();

const FEATURED_SYMBOLS = [
  'tse:2330', 'tse:2317', 'tse:2454', 'tse:2308', 'tse:2382',
  'tse:2881', 'tse:2882', 'tse:2891', 'tse:2303', 'tse:2412',
  'tse:3711', 'tse:2603', 'tse:3231', 'tse:3017', 'tse:2345',
  'tse:0050', 'tse:0056', 'tse:00878', 'tse:00919', 'tse:00929',
  'tse:006208', 'tse:00713', 'tse:00679B', 'tse:00940', 'tse:00757',
  'otc:6488', 'otc:8069', 'otc:8299', 'otc:3293', 'otc:5274',
];

const INDEX_META = {
  'tse:t00': { market: 'tse', symbol: 't00', name: '加權指數', type: '指數' },
  'otc:o00': { market: 'otc', symbol: 'o00', name: '櫃買指數', type: '指數' },
};

const ALL_INSTRUMENTS = [
  ...(catalogData?.tse?.rows ?? []),
  ...(catalogData?.otc?.rows ?? []),
];

const INSTRUMENT_MAP = new Map([
  ...Object.entries(INDEX_META),
  ...ALL_INSTRUMENTS.map((row) => [`${row.market}:${row.symbol}`, row]),
]);

function parsePositiveNum(value) {
  if (value == null) return null;
  const cleaned = String(value).trim().replaceAll(',', '');
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseAnyNum(value) {
  if (value == null) return null;
  const cleaned = String(value).trim().replaceAll(',', '');
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseMisDate(value) {
  const str = String(value ?? '').trim();
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(str);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseTaipeiTimeMs(date, time) {
  if (!date || !/^\d{2}:\d{2}:\d{2}$/.test(String(time ?? ''))) return NaN;
  return Date.parse(`${date}T${time}+08:00`);
}

export function isTwMarketOpen(now = Date.now()) {
  return isTaipeiTwMarketOpen(now);
}

export function normalizeInstrumentId(rawId) {
  const raw = String(rawId ?? '').trim();
  if (!raw.includes(':')) return null;
  const [marketRaw, symbolRaw, ...rest] = raw.split(':');
  if (rest.length > 0) return null;
  const market = marketRaw.trim().toLowerCase();
  if (market !== 'tse' && market !== 'otc') return null;
  const symClean = symbolRaw.trim();
  if (!symClean) return null;
  const lowerSym = symClean.toLowerCase();
  if ((market === 'tse' && lowerSym === 't00') || (market === 'otc' && lowerSym === 'o00')) {
    return { id: `${market}:${lowerSym}`, market, symbol: lowerSym };
  }
  const upperSym = symClean.toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(upperSym)) return null;
  return { id: `${market}:${upperSym}`, market, symbol: upperSym };
}

const itemIsEquity = (symbol) => /^\d/.test(symbol);

export function searchInstruments(query = '', limit = 30, type = null) {
  const safeLimit = Math.max(1, Math.min(100, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 30));
  const term = String(query ?? '').normalize('NFKC').trim().toUpperCase();

  if (type === 'active_etf') {
    const matches = ALL_INSTRUMENTS.filter((row) =>
      row.type === 'ETF' && (row.name.startsWith('主動') || /^00\d+A$/.test(row.symbol)) &&
      (!term || row.symbol.includes(term) || row.name.toUpperCase().includes(term)));
    return { results: matches.slice(0, safeLimit), total: matches.length };
  }

  if (!term) {
    const featured = [];
    const seen = new Set();
    for (const key of FEATURED_SYMBOLS) {
      const item = INSTRUMENT_MAP.get(key);
      if (item && !seen.has(key)) {
        seen.add(key);
        featured.push({ market: item.market, symbol: item.symbol, name: item.name, type: item.type });
      }
    }
    if (featured.length < safeLimit) {
      for (const row of ALL_INSTRUMENTS) {
        const key = `${row.market}:${row.symbol}`;
        if (!seen.has(key)) {
          seen.add(key);
          featured.push({ market: row.market, symbol: row.symbol, name: row.name, type: row.type });
          if (featured.length >= safeLimit) break;
        }
      }
    }
    return {
      results: featured.slice(0, safeLimit),
      total: ALL_INSTRUMENTS.length,
    };
  }

  const rank = (row) => {
    const sym = row.symbol.toUpperCase();
    const name = row.name.normalize('NFKC').toUpperCase();
    if (sym === term) return 0;
    if (sym.startsWith(term)) return 1;
    if (name.startsWith(term)) return 2;
    return 3;
  };

  const matches = ALL_INSTRUMENTS.filter((row) => {
    const sym = row.symbol.toUpperCase();
    const name = row.name.normalize('NFKC').toUpperCase();
    return sym.includes(term) || name.includes(term);
  });

  matches.sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
  return {
    results: matches.slice(0, safeLimit).map(({ market, symbol, name, type }) => ({ market, symbol, name, type })),
    total: matches.length,
  };
}

function parseMisRow(row, now) {
  const market = String(row?.ex ?? '').toLowerCase();
  const rawSymbol = String(row?.c ?? '').trim();
  if ((market !== 'tse' && market !== 'otc') || !rawSymbol) return null;
  const symbol = (rawSymbol.toLowerCase() === 't00' || rawSymbol.toLowerCase() === 'o00')
    ? rawSymbol.toLowerCase()
    : rawSymbol.toUpperCase();
  const id = `${market}:${symbol}`;
  const meta = INSTRUMENT_MAP.get(id);
  const name = (row.n && String(row.n).trim()) || meta?.name || symbol;

  const isTrial = row.ip != null && row.ip !== '' && row.ip !== '0' && row.ip !== 0;
  const price = isTrial ? null : parsePositiveNum(row.z);
  const previousClose = parsePositiveNum(row.y);
  const open = parsePositiveNum(row.o);
  const high = parsePositiveNum(row.h);
  const low = parsePositiveNum(row.l);
  const volume = parseAnyNum(row.v);
  const date = parseMisDate(row.d);
  const time = /^\d{2}:\d{2}:\d{2}$/.test(String(row.t ?? '')) ? String(row.t) : null;

  // 台股週末絕對休市；證交所 MIS 在週六／週日常回傳系統測試假資料（例如 17:00:00 漲跌 0.31），必須直接忽略
  if (date) {
    const dt = new Date(`${date}T12:00:00+08:00`);
    const wd = dt.getUTCDay();
    if (wd === 0 || wd === 6) return null;
  }

  if (price == null) {
    return { id, market, symbol, name, hasTrade: false, previousClose, open, high, low, volume, date, time };
  }

  const change = previousClose != null ? roundNum(price - previousClose, 2) : null;
  const changePct = change != null && previousClose > 0 ? roundNum((change / previousClose) * 100, 2) : null;

  const at = parseTaipeiTimeMs(date, time);
  const todayTw = formatDateInTimeZone(now, 'Asia/Taipei');
  const startMs = parseTaipeiTimeMs(date, '09:00:00');
  const endMs = parseTaipeiTimeMs(date, '13:30:00');
  const sameDay = date === todayTw;
  const canAlert = Number.isFinite(at) && sameDay && at >= startMs && at <= endMs && now >= at && (now - at) <= 180000;
  const status = canAlert && time !== '13:30:00'
    ? '盤中成交'
    : time === '13:30:00'
      ? '最近收盤成交'
      : '最近成交，可能延遲';

  return {
    id,
    market,
    symbol,
    name,
    hasTrade: true,
    quote: {
      id,
      market,
      symbol,
      name,
      price: roundNum(price, 2),
      previousClose: roundNum(previousClose, 2),
      change,
      changePct,
      open: roundNum(open, 2),
      high: roundNum(high, 2),
      low: roundNum(low, 2),
      volume: volume != null ? Math.round(volume) : null,
      volumeUnit: itemIsEquity(symbol) ? 'lots' : null,
      date,
      time,
      kind: 'trade',
      source: '證交所 MIS',
      status,
      canAlert,
    },
  };
}

async function fetchTpexIndexFallback(item, misHint, fetcher, now = Date.now()) {
  const metaCatalog = INSTRUMENT_MAP.get(item.id);
  const name = misHint?.name || metaCatalog?.name || '櫃買指數';

  // 1. Primary live intraday fallback: 鉅亨網即時櫃買指數 (TWS:OTC01:INDEX)
  try {
    const res = await fetcher(CNYES_OTC_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const payload = await res.json();
      const row = Array.isArray(payload?.data) ? payload.data[0] : null;
      const price = parsePositiveNum(row?.['6']);
      if (price != null) {
        const previousClose = parsePositiveNum(row?.['21']) ?? (misHint?.previousClose ?? null);
        const rawChg = parseAnyNum(row?.['11']);
        const change = rawChg != null
          ? roundNum(rawChg, 2)
          : (previousClose != null ? roundNum(price - previousClose, 2) : null);
        const rawPct = parseAnyNum(row?.['56']);
        const changePct = rawPct != null
          ? roundNum(rawPct, 2)
          : (change != null && previousClose > 0 ? roundNum((change / previousClose) * 100, 2) : null);
        const tsSec = parsePositiveNum(row?.['200007']);
        const date = tsSec ? formatDateInTimeZone(tsSec * 1000, 'Asia/Taipei') : formatDateInTimeZone(now, 'Asia/Taipei');
        const time = tsSec
          ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(tsSec * 1000))
          : null;

        return {
          id: item.id,
          market: item.market,
          symbol: item.symbol,
          name,
          price: roundNum(price, 2),
          previousClose: previousClose != null ? roundNum(previousClose, 2) : null,
          change,
          changePct,
          open: parsePositiveNum(row?.['19']) != null ? roundNum(parsePositiveNum(row['19']), 2) : null,
          high: parsePositiveNum(row?.['12']) != null ? roundNum(parsePositiveNum(row['12']), 2) : null,
          low: parsePositiveNum(row?.['13']) != null ? roundNum(parsePositiveNum(row['13']), 2) : null,
          volume: null,
          date,
          time,
          kind: 'trade',
          source: '鉅亨即時指數',
          status: isTwMarketOpen(now) ? '盤中即時' : '最近收盤',
          canAlert: false,
        };
      }
    }
  } catch {
    // Fall through to FinMind / TPEx OpenAPI
  }

  // 2. Secondary fallback: FinMind TaiwanStockPrice (data_id=TPEx) - official daily close
  try {
    const startDate = formatDateInTimeZone(now - 21 * 86400000, 'Asia/Taipei');
    const url = `${FINMIND_URL}?dataset=TaiwanStockPrice&data_id=TPEx&start_date=${encodeURIComponent(startDate)}`;
    const res = await fetcher(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const payload = await res.json();
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      let lastIdx = -1;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (parsePositiveNum(rows[i]?.close) != null) {
          lastIdx = i;
          break;
        }
      }
      if (lastIdx >= 0) {
        const latest = rows[lastIdx];
        const prev = lastIdx > 0 ? rows[lastIdx - 1] : null;
        const price = parsePositiveNum(latest.close);
        const rawSpread = parseAnyNum(latest.spread);
        const prevCloseFromRow = prev ? parsePositiveNum(prev.close) : null;
        const change = rawSpread != null
          ? roundNum(rawSpread, 2)
          : (prevCloseFromRow != null ? roundNum(price - prevCloseFromRow, 2) : null);
        const previousClose = change != null
          ? roundNum(price - change, 2)
          : (prevCloseFromRow ?? (misHint?.previousClose != null ? roundNum(misHint.previousClose, 2) : null));
        const changePct = change != null && previousClose > 0
          ? roundNum((change / previousClose) * 100, 2)
          : null;
        const vol = parseAnyNum(latest.Trading_Volume);

        return {
          id: item.id,
          market: item.market,
          symbol: item.symbol,
          name,
          price: roundNum(price, 2),
          previousClose,
          change,
          changePct,
          open: parsePositiveNum(latest.open) != null ? roundNum(parsePositiveNum(latest.open), 2) : null,
          high: parsePositiveNum(latest.max) != null ? roundNum(parsePositiveNum(latest.max), 2) : null,
          low: parsePositiveNum(latest.min) != null ? roundNum(parsePositiveNum(latest.min), 2) : null,
          volume: vol != null ? Math.round(vol) : null,
          volumeUnit: 'shares',
          date: latest.date ? String(latest.date) : (misHint?.date ?? null),
          time: '13:30:00',
          kind: 'fallback',
          source: 'FinMind / 櫃買中心',
          status: '官方最近收盤',
          canAlert: false,
        };
      }
    }
  } catch {
    // Fall through to TPEx OpenAPI
  }

  // 2. Secondary fallback: TPEx OpenAPI
  try {
    const res = await fetcher(TPEX_INDEX_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;

    let latest = null;
    for (let i = rows.length - 1; i >= 0; i--) {
      const close = parsePositiveNum(rows[i]?.Close);
      if (close != null) {
        latest = rows[i];
        break;
      }
    }
    if (!latest) return null;

    const price = parsePositiveNum(latest.Close);
    const change = parseAnyNum(latest.Change);
    const previousClose = change != null
      ? roundNum(price - change, 2)
      : (misHint?.previousClose != null ? roundNum(misHint.previousClose, 2) : null);
    const changePct = change != null && previousClose > 0
      ? roundNum((change / previousClose) * 100, 2)
      : null;

    return {
      id: item.id,
      market: item.market,
      symbol: item.symbol,
      name,
      price: roundNum(price, 2),
      previousClose,
      change: change != null ? roundNum(change, 2) : null,
      changePct,
      open: parsePositiveNum(latest.Open) != null ? roundNum(parsePositiveNum(latest.Open), 2) : null,
      high: parsePositiveNum(latest.High) != null ? roundNum(parsePositiveNum(latest.High), 2) : null,
      low: parsePositiveNum(latest.Low) != null ? roundNum(parsePositiveNum(latest.Low), 2) : null,
      volume: null,
      date: parseMisDate(latest.Date) ?? misHint?.date ?? null,
      time: '13:30:00',
      kind: 'fallback',
      source: '櫃買中心 OpenAPI',
      status: '官方最近收盤',
      canAlert: false,
    };
  } catch {
    return null;
  }
}

// 鉅亨網批次即時報價（個股／ETF）：含官方昨收、成交時間，優先於 Yahoo（Yahoo 日線常缺前一日 bar，會導致昨收誤用更早一天）
async function fetchCnyesStockBatch(items, fetcher, now = Date.now()) {
  const result = new Map();
  const targets = items.filter((it) => it.symbol && !INDEX_META[it.id]);
  if (!targets.length) return result;
  try {
    const syms = targets.map((it) => `TWS:${it.symbol.toUpperCase()}:STOCK`).join(',');
    const res = await fetcher(`https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${syms}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return result;
    const payload = await res.json();
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const byKey = new Map(targets.map((it) => [`TWS:${it.symbol.toUpperCase()}:STOCK`, it]));
    for (const row of rows) {
      const item = byKey.get(row?.['0']) || byKey.get(row?.['800013']);
      if (!item) continue;
      const price = parsePositiveNum(row['6']);
      const previousClose = parsePositiveNum(row['21']);
      if (price == null || previousClose == null) continue;
      const change = roundNum(price - previousClose, 2);
      const changePct = roundNum((change / previousClose) * 100, 2);
      const tsSec = parsePositiveNum(row['200007']);
      const tsMs = tsSec ? tsSec * 1000 : null;
      const date = tsMs ? formatDateInTimeZone(tsMs, 'Asia/Taipei') : formatDateInTimeZone(now, 'Asia/Taipei');
      const time = tsMs
        ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(tsMs))
        : null;
      const lots = parseAnyNum(row['800001']);
      const live = isTwMarketOpen(now) && date === formatDateInTimeZone(now, 'Asia/Taipei');
      result.set(item.id, {
        id: item.id,
        market: item.market,
        symbol: item.symbol,
        name: INSTRUMENT_MAP.get(item.id)?.name || String(row['200009'] || item.symbol),
        price: roundNum(price, 2),
        previousClose: roundNum(previousClose, 2),
        change,
        changePct,
        open: parsePositiveNum(row['19']) != null ? roundNum(parsePositiveNum(row['19']), 2) : null,
        high: parsePositiveNum(row['12']) != null ? roundNum(parsePositiveNum(row['12']), 2) : null,
        low: parsePositiveNum(row['13']) != null ? roundNum(parsePositiveNum(row['13']), 2) : null,
        volume: lots != null ? Math.round(lots * 1000) : null,
        volumeUnit: 'shares',
        date,
        time,
        kind: 'trade',
        source: '鉅亨即時行情',
        status: live ? '盤中即時' : '最近收盤',
        canAlert: false,
      });
    }
  } catch {
    // fall through to Yahoo
  }
  return result;
}

const CNYES_INDEX_MAP = {
  'tse:t00': 'TWS:TSE01:INDEX',
  'otc:o00': 'TWS:OTC01:INDEX',
};

async function fetchCnyesIndexQuote(item, misHint, fetcher, now = Date.now()) {
  const cnyesSym = CNYES_INDEX_MAP[item.id];
  if (!cnyesSym) return null;
  const metaCatalog = INSTRUMENT_MAP.get(item.id);
  const name = misHint?.name || metaCatalog?.name || item.symbol;
  try {
    const res = await fetcher(`https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${cnyesSym}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const payload = await res.json();
    const row = Array.isArray(payload?.data) ? payload.data[0] : null;
    const price = parsePositiveNum(row?.['6']);
    if (price == null) return null;
    const previousClose = parsePositiveNum(row?.['21']) ?? (misHint?.previousClose ?? null);
    const rawChg = parseAnyNum(row?.['11']);
    const change = rawChg != null
      ? roundNum(rawChg, 2)
      : (previousClose != null ? roundNum(price - previousClose, 2) : null);
    const rawPct = parseAnyNum(row?.['56']);
    const changePct = rawPct != null
      ? roundNum(rawPct, 2)
      : (change != null && previousClose > 0 ? roundNum((change / previousClose) * 100, 2) : null);
    const tsSec = parsePositiveNum(row?.['200007']);
    const date = tsSec ? formatDateInTimeZone(tsSec * 1000, 'Asia/Taipei') : formatDateInTimeZone(now, 'Asia/Taipei');
    const time = tsSec
      ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(tsSec * 1000))
      : null;

    return {
      id: item.id,
      market: item.market,
      symbol: item.symbol,
      name,
      price: roundNum(price, 2),
      previousClose: previousClose != null ? roundNum(previousClose, 2) : null,
      change,
      changePct,
      open: parsePositiveNum(row?.['19']) != null ? roundNum(parsePositiveNum(row['19']), 2) : null,
      high: parsePositiveNum(row?.['12']) != null ? roundNum(parsePositiveNum(row['12']), 2) : null,
      low: parsePositiveNum(row?.['13']) != null ? roundNum(parsePositiveNum(row['13']), 2) : null,
      volume: null,
      date,
      time,
      kind: 'trade',
      source: '鉅亨即時指數',
      status: isTwMarketOpen(now) ? '盤中即時' : '最近收盤',
      canAlert: false,
    };
  } catch {
    return null;
  }
}

async function fetchYahooFallbackQuote(item, misHint, fetcher, now = Date.now()) {
  if (item.id === 'tse:t00') {
    const idxQuote = await fetchCnyesIndexQuote(item, misHint, fetcher, now);
    if (idxQuote) return idxQuote;
  }
  if (item.id === 'otc:o00') {
    const tpexQuote = await fetchTpexIndexFallback(item, misHint, fetcher, now);
    if (tpexQuote) return tpexQuote;
  }

  const yfSymbol = toYahooSymbol(item.id);
  const metaCatalog = INSTRUMENT_MAP.get(item.id);
  const name = misHint?.name || metaCatalog?.name || item.symbol;

  try {
    const result = await fetchYahooChart(yfSymbol, { range: '5d', interval: '1d', fetcher, timeoutMs: 6500 });
    const meta = result.meta ?? {};
    const q = result.indicators?.quote?.[0] ?? {};
    const timestamps = result.timestamp ?? [];

    let lastIdx = -1;
    for (let i = timestamps.length - 1; i >= 0; i--) {
      if (Number.isFinite(q.close?.[i]) && q.close[i] > 0) {
        lastIdx = i;
        break;
      }
    }

    const price = Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0
      ? meta.regularMarketPrice
      : (lastIdx >= 0 ? q.close[lastIdx] : null);

    if (price != null) {
      const marketTs = Number.isFinite(meta.regularMarketTime)
        ? meta.regularMarketTime * 1000
        : (lastIdx >= 0 ? timestamps[lastIdx] * 1000 : null);
      const date = marketTs ? formatDateInTimeZone(marketTs, 'Asia/Taipei') : (misHint?.date ?? null);

      // 以台北交易日去重，找出「嚴格早於當日」的最近一日收盤價（真正的昨收），避免誤用 range=5d 的 chartPreviousClose（5日前）
      const dailyByDate = new Map();
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const c = q.close?.[i];
        if (!Number.isFinite(ts) || !Number.isFinite(c) || c <= 0) continue;
        dailyByDate.set(formatDateInTimeZone(ts * 1000, 'Asia/Taipei'), c);
      }
      const dailyEntries = [...dailyByDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      let prevDayClose = null;
      if (date) {
        for (let i = dailyEntries.length - 1; i >= 0; i--) {
          if (dailyEntries[i][0] < date) {
            prevDayClose = dailyEntries[i][1];
            break;
          }
        }
      }
      if (prevDayClose == null && dailyEntries.length >= 2) {
        prevDayClose = dailyEntries[dailyEntries.length - 2][1];
      }

      const previousClose = misHint?.previousClose
        ?? (Number.isFinite(meta.previousClose) && meta.previousClose > 0 ? meta.previousClose : null)
        ?? prevDayClose
        ?? (Number.isFinite(meta.chartPreviousClose) && meta.chartPreviousClose > 0 ? meta.chartPreviousClose : null);

      const change = previousClose != null ? roundNum(price - previousClose, 2) : null;
      const changePct = change != null && previousClose > 0 ? roundNum((change / previousClose) * 100, 2) : null;
      const open = lastIdx >= 0 && Number.isFinite(q.open?.[lastIdx]) ? roundNum(q.open[lastIdx], 2) : null;
      const high = lastIdx >= 0 && Number.isFinite(q.high?.[lastIdx]) ? roundNum(q.high[lastIdx], 2) : null;
      const low = lastIdx >= 0 && Number.isFinite(q.low?.[lastIdx]) ? roundNum(q.low[lastIdx], 2) : null;
      const volume = lastIdx >= 0 && Number.isFinite(q.volume?.[lastIdx]) ? Math.round(q.volume[lastIdx]) : null;

      return {
        id: item.id,
        market: item.market,
        symbol: item.symbol,
        name,
        price: roundNum(price, 2),
        previousClose: roundNum(previousClose, 2),
        change,
        changePct,
        open,
        high,
        low,
        volume,
        volumeUnit: itemIsEquity(item.symbol) ? 'shares' : null,
        date,
        time: '13:30:00',
        kind: 'fallback',
        source: 'Yahoo Finance',
        status: '休市／備援報價',
        canAlert: false,
      };
    }
  } catch {
    // Fall through to MIS previousClose or unavailable
  }

  if (misHint?.previousClose != null) {
    return {
      id: item.id,
      market: item.market,
      symbol: item.symbol,
      name,
      price: roundNum(misHint.previousClose, 2),
      previousClose: roundNum(misHint.previousClose, 2),
      change: 0,
      changePct: 0,
      open: misHint.open != null ? roundNum(misHint.open, 2) : null,
      high: misHint.high != null ? roundNum(misHint.high, 2) : null,
      low: misHint.low != null ? roundNum(misHint.low, 2) : null,
      volume: misHint.volume != null ? Math.round(misHint.volume) : null,
      volumeUnit: itemIsEquity(item.symbol) ? 'lots' : null,
      date: misHint.date ?? null,
      time: misHint.time ?? null,
      kind: 'prev_close',
      source: '證交所 MIS（昨收參考）',
      status: '盤前／休市（昨收參考）',
      canAlert: false,
    };
  }

  return {
    id: item.id,
    market: item.market,
    symbol: item.symbol,
    name,
    price: null,
    previousClose: null,
    change: null,
    changePct: null,
    open: null,
    high: null,
    low: null,
    volume: null,
    date: null,
    time: null,
    kind: 'unavailable',
    source: '無可用來源',
    status: '暫無確認成交價',
    canAlert: false,
  };
}

export async function fetchTwQuotes(rawIds, { fetcher = fetch, now = Date.now() } = {}) {
  const uniqueMap = new Map();
  for (const raw of rawIds) {
    const parsed = normalizeInstrumentId(raw);
    if (parsed && !uniqueMap.has(parsed.id)) {
      uniqueMap.set(parsed.id, parsed);
      if (uniqueMap.size >= MAX_QUOTES) break;
    }
  }
  const items = [...uniqueMap.values()];
  if (!items.length) {
    return {
      quotes: [],
      checkedAt: new Date(now).toISOString(),
      twMarketOpen: isTwMarketOpen(now),
    };
  }

  const misTrades = new Map();
  const misHints = new Map();

  for (let i = 0; i < items.length; i += MIS_BATCH_SIZE) {
    const batch = items.slice(i, i + MIS_BATCH_SIZE);
    const exCh = batch.map((x) => `${x.market}_${x.symbol}.tw`).join('|');
    const url = new URL(MIS_URL);
    url.search = new URLSearchParams({
      ex_ch: exCh,
      json: '1',
      delay: '0',
      _: String(now),
    }).toString();

    try {
      const response = await fetcher(url.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: MIS_REFERER,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4000),
      });
      if (response.ok) {
        const payload = await response.json();
        if (Array.isArray(payload?.msgArray)) {
          for (const row of payload.msgArray) {
            const parsed = parseMisRow(row, now);
            if (!parsed) continue;
            if (parsed.hasTrade) {
              misTrades.set(parsed.id, parsed.quote);
              LAST_LIVE_QUOTES.set(parsed.id, { quote: parsed.quote, at: now });
            } else {
              misHints.set(parsed.id, parsed);
            }
          }
        }
      }
    } catch {
      // MIS failure is gracefully handled via Yahoo Finance / FinMind fallback below
    }
  }

  const missing = items.filter((item) => !misTrades.has(item.id));
  const fallbacks = new Map();
  if (missing.length) {
    const cnyesMap = await fetchCnyesStockBatch(missing, fetcher, now);
    const resolved = await runWithConcurrency(missing, 6, async (item) => {
      const quote = cnyesMap.get(item.id)
        ?? await fetchYahooFallbackQuote(item, misHints.get(item.id), fetcher, now);
      const cached = LAST_LIVE_QUOTES.get(item.id);
      if (
        cached?.quote?.price != null
        && cached.quote.date
        && (now - cached.at) <= 600_000
        && (!quote?.date || quote.date < cached.quote.date || quote.price == null)
      ) {
        return [item.id, cached.quote];
      }
      return [item.id, quote];
    });
    for (const [id, quote] of resolved) {
      fallbacks.set(id, quote);
    }
  }

  const quotes = items.map((item) => misTrades.get(item.id) ?? fallbacks.get(item.id));

  return {
    quotes,
    checkedAt: new Date(now).toISOString(),
    twMarketOpen: isTwMarketOpen(now),
  };
}

// 台指期近月（日盤＋夜盤連續行情，鉅亨網）：附合約、成交時間與盤別
export async function fetchTaifexFutures({ fetcher = fetch, now = Date.now() } = {}) {
  try {
    const res = await fetcher('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWF:TXF:FUTURES', {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return { quote: null, error: `HTTP ${res.status}` };
    const payload = await res.json();
    const row = Array.isArray(payload?.data) ? payload.data[0] : null;
    const price = parsePositiveNum(row?.['6']);
    const previousClose = parsePositiveNum(row?.['21']);
    if (price == null || previousClose == null) return { quote: null, error: '期貨報價暫不可用' };
    const tsSec = parsePositiveNum(row['200007']);
    const tsMs = tsSec ? tsSec * 1000 : null;
    const fmt = (opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour12: false, ...opts }).format(new Date(tsMs));
    const time = tsMs === null ? null : fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const [hh, mm] = time ? time.split(':').map(Number) : [];
    const mins = hh * 60 + mm;
    const session = tsMs === null ? '時間未提供' :
      (mins >= 525 && mins <= 825) ? '日盤' :
      (isTaipeiFuturesMarketOpen(tsMs) || mins === 300) ? '夜盤' : '盤別未確認';
    const change = roundNum(price - previousClose, 0);
    return {
      quote: {
        symbol: 'TXF',
        name: '台指期（近月）',
        price: roundNum(price, 0),
        previousClose: roundNum(previousClose, 0),
        change,
        changePct: roundNum((change / previousClose) * 100, 2),
        high: parsePositiveNum(row['12']),
        low: parsePositiveNum(row['13']),
        date: tsMs === null ? null : formatDateInTimeZone(tsMs, 'Asia/Taipei'),
        time,
        session,
        source: '鉅亨網期貨行情',
      },
      checkedAt: new Date(now).toISOString(),
    };
  } catch (err) {
    return { quote: null, error: err?.message || '無法取得台指期' };
  }
}

async function fetchInstitutionalTopStocks(fetcher) {
  try {
    const res = await fetcher(TWSE_T86_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const payload = await res.json();
    if (payload?.stat !== 'OK' || !Array.isArray(payload?.data) || payload.data.length === 0) {
      return null;
    }

    const parsed = [];
    for (const row of payload.data) {
      if (!Array.isArray(row) || row.length < 11) continue;
      const symbol = String(row[0] ?? '').trim();
      const name = String(row[1] ?? '').trim();
      if (!symbol || !name) continue;
      const foreignEx = parseAnyNum(row[4]) ?? 0;
      const foreignDealer = parseAnyNum(row[7]) ?? 0;
      const trustShares = parseAnyNum(row[10]) ?? 0;
      parsed.push({
        symbol,
        name,
        foreignLots: Math.round((foreignEx + foreignDealer) / 1000),
        trustLots: Math.round(trustShares / 1000),
      });
    }

    const pickTop = (field, dir) =>
      parsed
        .filter((x) => (dir > 0 ? x[field] > 0 : x[field] < 0))
        .sort((a, b) => (dir > 0 ? b[field] - a[field] : a[field] - b[field]))
        .slice(0, 10)
        .map((x) => ({ symbol: x.symbol, name: x.name, netLots: x[field] }));

    return {
      topDate: parseMisDate(payload.date) ?? null,
      foreignTopBuy: pickTop('foreignLots', 1),
      foreignTopSell: pickTop('foreignLots', -1),
      trustTopBuy: pickTop('trustLots', 1),
      trustTopSell: pickTop('trustLots', -1),
    };
  } catch {
    return null;
  }
}

export async function fetchInstitutionalFlows({ fetcher = fetch } = {}) {
  try {
    const [bfiRes, topData] = await Promise.all([
      fetcher(TWSE_FLOWS_URL, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      }),
      fetchInstitutionalTopStocks(fetcher),
    ]);
    const response = bfiRes;
    if (!response.ok) {
      return { date: null, items: [], totalNet: null, error: `證交所 BFI82U HTTP ${response.status}` };
    }
    const payload = await response.json();
    if (payload?.stat !== 'OK' || !Array.isArray(payload?.data) || payload.data.length === 0) {
      return {
        date: null,
        items: [],
        totalNet: null,
        error: payload?.stat || '證交所三大法人資料尚未公布或休市',
      };
    }

    const date = parseMisDate(payload.date) ?? null;
    const toBillion = (raw) => {
      const n = parseAnyNum(raw);
      return n != null ? roundNum(n / 1e8, 2) : null;
    };

    const items = [];
    let totalNet = null;

    for (const row of payload.data) {
      if (!Array.isArray(row) || row.length < 4) continue;
      const name = String(row[0] ?? '').trim();
      const buy = toBillion(row[1]);
      const sell = toBillion(row[2]);
      const net = toBillion(row[3]);
      if (!name) continue;
      if (name.includes('合計')) {
        totalNet = net;
      }
      items.push({ name, buy, sell, net });
    }

    if (totalNet == null && items.length > 0) {
      const sum = items.reduce((acc, item) => acc + (item.net ?? 0), 0);
      totalNet = roundNum(sum, 2);
    }

    const sumMatching = (pred) => {
      const matched = items.filter((item) => !item.name.includes('合計') && pred(item.name) && item.net != null);
      if (matched.length === 0) return null;
      return roundNum(matched.reduce((acc, item) => acc + item.net, 0), 2);
    };

    const foreign = sumMatching((n) => n.includes('外資'));
    const trust = sumMatching((n) => n.includes('投信'));
    const dealer = sumMatching((n) => n.includes('自營商') && !n.includes('外資'));

    return {
      date,
      items,
      foreign,
      trust,
      dealer,
      total: totalNet,
      totalNet,
      topDate: topData?.topDate ?? date,
      foreignTopBuy: topData?.foreignTopBuy ?? [],
      foreignTopSell: topData?.foreignTopSell ?? [],
      trustTopBuy: topData?.trustTopBuy ?? [],
      trustTopSell: topData?.trustTopSell ?? [],
      unit: '億元',
      source: '證交所 BFI82U / T86',
    };
  } catch (err) {
    return {
      date: null,
      items: [],
      totalNet: null,
      error: err?.message || '無法取得證交所三大法人資料',
    };
  }
}
