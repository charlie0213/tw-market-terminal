// ④ 交易分頁（完整保留網站 B 動態停利 strategy.js 核心邏輯 + 網站 A 台美雙市場模擬投資 + 大盤風險連動提醒條）
// 嚴禁 iframe；深炭黑極簡終端風格 (#121212 / #1c1c1c / 1px #2c2c2c / 2px 細條 / 台股紅漲綠跌)；390px 無水平溢出
import { riskLevelLabel } from "./risk-live.js";

import {
  INITIAL_RISK,
  MIN_TRAIL,
  MAX_TRAIL,
  MAX_LOTS,
  instrumentKey,
  validPrice,
  validShares,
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
} from './strategy.js';

const STORAGE_KEY = 'trailing-lab:portfolio:v1';
const LEGACY_KEY = 'trailing-lab-pwa:v1';
const PAPER_KEY = 'market-paper-trades-v1';
const MAX_BACKUP_BYTES = 1024 * 1024; // 1MB

function injectTradeStyles() {
  if (document.getElementById('tw-trade-tab-styles')) return;
  const style = document.createElement('style');
  style.id = 'tw-trade-tab-styles';
  style.textContent = `
    .trd-root {
      color: #e8e8e8;
      font-size: 13px;
      line-height: 1.45;
      box-sizing: border-box;
      width: 100%;
      max-width: 100%;
    }
    .trd-root *, .trd-root *::before, .trd-root *::after {
      box-sizing: border-box;
    }
    .trd-num {
      font-variant-numeric: tabular-nums;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .trd-up { color: #e05252; }
    .trd-down { color: #34a853; }
    .trd-muted { color: #8a8a8a; }
    .trd-warn { color: #f0a030; }
    .trd-risk-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      background: #1a1a1a;
      border: 1px solid #2c2c2c;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 12px;
    }
    .trd-risk-banner.high {
      border-color: #d9532f;
      background: #221714;
    }
    .trd-risk-banner.mid {
      border-color: #b88228;
      background: #201c14;
    }
    .trd-risk-banner.low {
      border-color: #2f5c3d;
      background: #161d18;
    }
    .trd-toast {
      background: #2a1815;
      border: 1px solid #d9532f;
      color: #ffd7cc;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }
    .trd-pill-bar {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 6px;
      margin-bottom: 10px;
      scrollbar-width: none;
      border-bottom: 1px solid #2c2c2c;
    }
    .trd-pill-bar::-webkit-scrollbar { display: none; }
    .trd-pill {
      flex: 0 0 auto;
      background: #1c1c1c;
      color: #b0b0b0;
      border: 1px solid #2c2c2c;
      border-radius: 4px;
      padding: 6px 11px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .trd-pill.active {
      background: #2a2a2a;
      color: #f5f5f5;
      border-color: #666;
      font-weight: 600;
    }
    .trd-card {
      background: #1c1c1c;
      border: 1px solid #2c2c2c;
      border-radius: 6px;
      padding: 12px;
      margin-bottom: 10px;
      min-width: 0;
    }
    .trd-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }
    .trd-kpi-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (min-width: 640px) {
      .trd-kpi-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .trd-kpi-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    .trd-kpi {
      background: #151515;
      border: 1px solid #262626;
      border-radius: 4px;
      padding: 8px 9px;
      min-width: 0;
    }
    .trd-kpi-label { font-size: 11px; color: #888; }
    .trd-kpi-val { font-size: 15px; font-weight: 700; margin-top: 2px; word-break: break-all; }
    .trd-bar-track {
      height: 2px;
      width: 100%;
      background: #2a2a2a;
      margin-top: 6px;
      overflow: hidden;
    }
    .trd-bar-fill { height: 100%; background: #d4a054; }
    .trd-badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 3px;
      font-size: 10px;
      border: 1px solid #333;
      background: #242424;
      color: #ccc;
    }
    .trd-badge.hit { background: #3b1919; border-color: #e05252; color: #ff9c9c; }
    .trd-badge.near { background: #332512; border-color: #f0a030; color: #ffd48a; }
    .trd-badge.safe { background: #172b1d; border-color: #34a853; color: #8fe0a4; }
    .trd-btn {
      background: #242424;
      color: #e8e8e8;
      border: 1px solid #383838;
      border-radius: 4px;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .trd-btn:hover { background: #2f2f2f; }
    .trd-btn.sm { padding: 3px 7px; font-size: 11px; }
    .trd-btn.primary {
      background: #2e2418;
      border-color: #9e7338;
      color: #f3c87a;
    }
    .trd-btn.primary:hover { background: #3b2d1c; }
    .trd-btn.danger {
      background: #2c1717;
      border-color: #7d3232;
      color: #f29b9b;
    }
    .trd-btn.active { background: #333; border-color: #777; color: #fff; }
    .trd-input, .trd-select, .trd-textarea {
      background: #141414;
      color: #e8e8e8;
      border: 1px solid #333;
      border-radius: 4px;
      padding: 7px 9px;
      font-size: 12px;
      width: 100%;
      min-width: 0;
    }
    .trd-input:focus, .trd-textarea:focus { outline: none; border-color: #666; }
    .trd-slider-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0;
    }
    .trd-slider {
      flex: 1;
      accent-color: #d4a054;
      cursor: pointer;
    }
    .trd-ind-box {
      background: #151515;
      border: 1px solid #262626;
      border-radius: 4px;
      padding: 8px 9px;
      margin-top: 8px;
      font-size: 12px;
    }
    .trd-drawer {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid #262626;
    }
    .trd-form-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 8px;
    }
    .trd-field label {
      display: block;
      font-size: 11px;
      color: #888;
      margin-bottom: 3px;
    }
    .trd-search-list {
      border: 1px solid #2c2c2c;
      border-radius: 4px;
      background: #151515;
      margin-top: 4px;
      max-height: 200px;
      overflow-y: auto;
    }
    .trd-search-item {
      padding: 7px 9px;
      border-bottom: 1px solid #232323;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .trd-search-item:hover { background: #222; }
    .trd-table-wrap { width: 100%; overflow-x: auto; }
    .trd-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .trd-table th, .trd-table td {
      padding: 6px 5px;
      border-bottom: 1px solid #252525;
      text-align: right;
      white-space: nowrap;
    }
    .trd-table th:first-child, .trd-table td:first-child { text-align: left; }
    .trd-table th { color: #888; font-weight: 500; font-size: 11px; }
    .trd-svg-wrap {
      width: 100%;
      background: #111;
      border: 1px solid #242424;
      border-radius: 4px;
      padding: 4px;
      margin-top: 6px;
    }
  `;
  document.head.appendChild(style);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n, digits = 2) {
  if (!Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtMoney(n, currency = 'NT$') {
  if (!Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const sign = v < 0 ? '-' : '';
  return `${sign}${currency}${Math.abs(v).toLocaleString('zh-TW', { maximumFractionDigits: currency === 'US$' ? 2 : 0 })}`;
}

function fmtPct(n) {
  if (!Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function pnlClass(n) {
  if (!Number.isFinite(Number(n)) || Number(n) === 0) return 'trd-muted';
  return Number(n) > 0 ? 'trd-up' : 'trd-down';
}

function genId() {
  return `lot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeLot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const symbol = String(raw.symbol || raw.code || '').trim();
  if (!symbol) return null;
  const market = raw.market === 'otc' ? 'otc' : 'tse';
  const buy = Number(raw.buy ?? raw.buyPrice ?? raw.cost);
  const qty = Math.round(Number(raw.qty ?? raw.shares ?? raw.quantity));
  if (!validPrice(buy) || !validShares(qty)) return null;
  const trail = clampTrail(Number(raw.trail ?? raw.trailPct ?? 10));
  const peak = validPrice(Number(raw.peak)) ? Math.max(buy, Number(raw.peak)) : buy;
  const baseStop = buy * (1 - INITIAL_RISK);
  const stop = validPrice(Number(raw.stop)) ? Math.max(baseStop, Number(raw.stop)) : baseStop;
  const baseCapital = validPrice(Number(raw.baseCapital)) ? Number(raw.baseCapital) : buy * qty;
  const openedAt = Number.isFinite(Number(raw.openedAt)) ? Number(raw.openedAt) : Date.now();
  return ratchet({
    id: String(raw.id || genId()),
    market,
    symbol,
    name: String(raw.name || symbol),
    type: raw.type || (symbol.startsWith('00') ? 'etf' : 'stock'),
    buy,
    qty,
    trail,
    peak,
    stop,
    baseCapital,
    openedAt,
    observedAt: Number.isFinite(Number(raw.observedAt)) ? Number(raw.observedAt) : undefined,
  });
}

function loadPortfolio() {
  const fallback = { lots: [], settings: { alertsEnabled: true, defaultTrail: 10 }, alertStates: {} };
  try {
    const rawStr = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!rawStr) return fallback;
    const parsed = JSON.parse(rawStr);
    const arr = Array.isArray(parsed) ? parsed : (parsed.lots || parsed.positions || []);
    const lots = arr.map(normalizeLot).filter(Boolean).slice(0, MAX_LOTS);
    const settings = {
      alertsEnabled: parsed?.settings?.alertsEnabled ?? true,
      defaultTrail: clampTrail(parsed?.settings?.defaultTrail ?? 10),
    };
    const alertStates = parsed?.alertStates && typeof parsed.alertStates === 'object' ? parsed.alertStates : {};
    return { lots, settings, alertStates };
  } catch {
    return fallback;
  }
}

function savePortfolio(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      lots: data.lots,
      settings: data.settings,
      alertStates: data.alertStates,
    }));
  } catch {}
}

function defaultPaperState() {
  return {
    tw: { cash: 1000000, initialCash: 1000000, realizedPnl: 0, holdings: {}, history: [] },
    us: { cash: 100000, initialCash: 100000, realizedPnl: 0, holdings: {}, history: [] },
  };
}

function loadPaperState() {
  try {
    const raw = localStorage.getItem(PAPER_KEY);
    if (!raw) return defaultPaperState();
    const parsed = JSON.parse(raw);
    const def = defaultPaperState();
    return {
      tw: { ...def.tw, ...(parsed.tw || {}) },
      us: { ...def.us, ...(parsed.us || {}) },
    };
  } catch {
    return defaultPaperState();
  }
}

function savePaperState(paper) {
  try {
    localStorage.setItem(PAPER_KEY, JSON.stringify(paper));
  } catch {}
}

function normalizeHistoryRows(payload) {
  const arr = Array.isArray(payload)
    ? payload
    : (payload?.rows || payload?.data || payload?.candles || payload?.history || []);
  return arr
    .map((r) => ({
      date: String(r.date || r.time || r.t || '').slice(0, 10),
      open: Number(r.open ?? r.o ?? r.close ?? r.c),
      high: Number(r.high ?? r.h ?? r.close ?? r.c),
      low: Number(r.low ?? r.l ?? r.close ?? r.c),
      close: Number(r.close ?? r.c),
      volume: Number(r.volume ?? r.v ?? 0),
    }))
    .filter((r) => r.date && Number.isFinite(r.close) && r.close > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function renderMiniSvgChart(rows, stop, peak) {
  const slice = rows.slice(-32);
  if (slice.length < 2) return '<div class="trd-muted" style="font-size:11px;padding:8px;text-align:center;">日線資料不足</div>';
  const w = 320;
  const h = 92;
  const padX = 6;
  const padY = 10;
  const prices = slice.map((r) => r.close);
  let minP = Math.min(...prices, stop);
  let maxP = Math.max(...prices, peak);
  const span = maxP - minP || 1;
  minP -= span * 0.08;
  maxP += span * 0.08;

  const xOf = (i) => padX + (i / (slice.length - 1)) * (w - padX * 2);
  const yOf = (p) => padY + ((maxP - p) / (maxP - minP)) * (h - padY * 2);
  const pts = slice.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.close).toFixed(1)}`).join(' ');
  const yStop = yOf(stop).toFixed(1);
  const yPeak = yOf(peak).toFixed(1);
  const isUp = slice[slice.length - 1].close >= slice[0].close;

  return `
    <div class="trd-svg-wrap">
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="92" preserveAspectRatio="none" style="display:block;">
        <line x1="${padX}" y1="${yPeak}" x2="${w - padX}" y2="${yPeak}" stroke="#d4a054" stroke-width="0.8" stroke-dasharray="2,3" opacity="0.7" />
        <line x1="${padX}" y1="${yStop}" x2="${w - padX}" y2="${yStop}" stroke="#e05252" stroke-width="1" stroke-dasharray="4,3" />
        <polyline fill="none" stroke="${isUp ? '#e05252' : '#34a853'}" stroke-width="1.6" points="${pts}" />
        <text x="${w - padX - 2}" y="${Math.max(10, Number(yStop) - 3)}" fill="#e05252" font-size="9" text-anchor="end">停損 ${fmtNum(stop, 2)}</text>
        <text x="${padX + 2}" y="${Math.min(h - 3, Math.max(10, Number(yPeak) + 9))}" fill="#d4a054" font-size="9">高點 ${fmtNum(peak, 2)}</text>
      </svg>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:#777;margin-top:2px;" class="trd-num">
        <span>${esc(slice[0].date)}</span>
        <span>近 ${slice.length} 根日線</span>
        <span>${esc(slice[slice.length - 1].date)}</span>
      </div>
    </div>
  `;
}

function defenseModeLabel(suggested) {
  if (suggested == null) return '資料不足';
  if (suggested >= 12) return '趨勢放寬';
  if (suggested <= 8) return '緊縮防守';
  return '標準防守';
}

export function mountTrailingTab(container, storeArg) {
  return mountTradeTab(container, storeArg, { mode: 'trailing' });
}

export function mountPaperTab(container, storeArg) {
  return mountTradeTab(container, storeArg, { mode: 'paper' });
}

export function mountTradeTab(container, storeArg, options = {}) {
  const mode = options?.mode === 'paper' ? 'paper' : (options?.mode === 'trailing' ? 'trailing' : 'all');
  injectTradeStyles();
  const store = storeArg || window.TerminalStore || {
    state: { liveRisk: null, twQuotes: new Map(), globalData: null, tabPayload: null },
    registerQuoteIds() {},
    setPositionAlerts() {},
  };

  const portfolio = loadPortfolio();
  const paper = loadPaperState();

  const localState = {
    subTab: mode === 'paper' ? 'paper' : 'positions', // positions | add | paper | settings
    toast: null,
    expandedLots: new Set(),
    historyCache: new Map(), // key -> { rows, indicators }
    localQuotes: new Map(),
    // Add / Add-on form
    addSearch: '',
    addSearchResults: [],
    addTarget: null, // { market, symbol, name, type }
    addPrice: '',
    addQty: '1000',
    // Paper trading form
    paperMarket: 'tw', // tw | us
    paperSide: 'buy', // buy | sell
    paperSymbol: '2330',
    paperName: '台積電',
    paperPrice: '',
    paperQty: '1000',
    paperSearch: '',
    paperSearchResults: [],
    // Settings / Import
    legacyJson: '',
    importMsg: '',
    lastHandledPayloadRef: null,
  };

  let searchTimer = null;
  let paperSearchTimer = null;
  let unsubscribe = null;
  let destroyed = false;

  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function getQuote(key) {
    const map = store.state?.twQuotes;
    let raw = null;
    if (map instanceof Map) raw = map.get(key);
    else if (map && typeof map === 'object') raw = map[key];
    if (!raw && localState.localQuotes.has(key)) raw = localState.localQuotes.get(key);
    if (!raw) return null;
    const price = Number(raw.price ?? raw.close ?? raw.z);
    if (!validPrice(price)) return null;
    return {
      price,
      high: Number(raw.high ?? raw.h),
      at: Number(raw.at || Date.now()),
      kind: raw.kind || 'trade',
    };
  }

  function getUsQuotePrice(symbol) {
    const gd = store.state?.globalData;
    if (!gd) return NaN;
    const pools = [
      ...(Array.isArray(gd.stocks) ? gd.stocks : []),
      ...(Array.isArray(gd.us) ? gd.us : []),
      ...(Array.isArray(gd.items) ? gd.items : []),
    ];
    const f = pools.find((x) => x?.symbol === symbol);
    const p = Number(f?.price ?? f?.close ?? gd[symbol]?.price ?? gd.quotes?.[symbol]?.price);
    return Number.isFinite(p) ? p : NaN;
  }

  function showToast(msg) {
    localState.toast = msg;
    render();
  }

  function processQuotesAndAlerts() {
    let changed = false;
    const activeAlerts = [];

    portfolio.lots = portfolio.lots.map((lot) => {
      const key = instrumentKey(lot);
      const q = getQuote(key);
      let next = lot;
      if (q) {
        const updated = observeQuote(lot, q);
        if (updated !== lot) {
          next = updated;
          changed = true;
        }
        const prevAlert = portfolio.alertStates[lot.id] || 'clear';
        const trans = alertTransition(prevAlert, q.price, next.stop);
        if (trans.state !== prevAlert) {
          portfolio.alertStates[lot.id] = trans.state;
          changed = true;
        }
        if (trans.event && portfolio.settings.alertsEnabled) {
          const label = trans.event === 'hit' ? '已觸及停損價' : '距停損價 2% 內警戒';
          localState.toast = `${next.name} (${next.symbol}) 現價 ${fmtNum(q.price, 2)} ${label}（停損 ${fmtNum(next.stop, 2)}）`;
        }
        if (trans.state === 'hit' || trans.state === 'near') {
          activeAlerts.push({
            id: next.id,
            key,
            symbol: next.symbol,
            name: next.name,
            price: q.price,
            stop: next.stop,
            state: trans.state,
            distancePct: ((q.price - next.stop) / next.stop) * 100,
          });
        }
      }
      return next;
    });

    if (changed) savePortfolio(portfolio);
    try {
      store.setPositionAlerts?.(activeAlerts);
    } catch {}
  }

  async function syncTradeQuotes() {
    const keys = [...new Set(portfolio.lots.map((l) => instrumentKey(l)))];
    if (localState.addTarget) keys.push(instrumentKey(localState.addTarget));
    const unique = [...new Set(keys)];
    try {
      store.registerQuoteIds?.('trade', unique);
    } catch {}

    const missing = unique.filter((k) => !getQuote(k));
    if (missing.length) {
      try {
        const data = await fetchJson(`/api/quotes?ids=${encodeURIComponent(missing.join(','))}`);
        const list = Array.isArray(data) ? data : (data?.quotes || data?.items || Object.values(data || {}));
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && (item.id || item.symbol)) {
              const k = item.id || `${item.market || 'tse'}:${item.symbol}`;
              localState.localQuotes.set(k, item);
            }
          }
        }
      } catch {}
    }
    processQuotesAndAlerts();
    if (!destroyed) render();
  }

  async function ensureLotHistory(key) {
    if (localState.historyCache.has(key)) return;
    localState.historyCache.set(key, { loading: true, rows: [], indicators: null });
    try {
      const data = await fetchJson(`/api/history?id=${encodeURIComponent(key)}`);
      const rows = normalizeHistoryRows(data);
      const indicators = calcIndicators(rows);
      localState.historyCache.set(key, { loading: false, rows, indicators });

      // Recover daily peaks after openedAt for all lots of this instrument
      let changed = false;
      portfolio.lots = portfolio.lots.map((lot) => {
        if (instrumentKey(lot) !== key) return lot;
        const recovered = recoverDailyPeaks(lot, rows);
        if (recovered !== lot) changed = true;
        return recovered;
      });
      if (changed) savePortfolio(portfolio);
    } catch {
      localState.historyCache.set(key, { loading: false, rows: [], indicators: null });
    }
    if (!destroyed) render();
  }

  function consumeTabPayload() {
    const payload = store.state?.tabPayload;
    if (!payload || payload === localState.lastHandledPayloadRef) return;
    localState.lastHandledPayloadRef = payload;

    if (mode !== 'paper' && payload.action === 'prefill' && payload.symbol) {
      localState.subTab = 'add';
      localState.addTarget = {
        market: payload.market === 'otc' ? 'otc' : 'tse',
        symbol: String(payload.symbol),
        name: String(payload.name || payload.symbol),
        type: String(payload.symbol).startsWith('00') ? 'etf' : 'stock',
      };
      if (validPrice(Number(payload.price))) {
        localState.addPrice = String(payload.price);
      } else {
        const q = getQuote(instrumentKey(localState.addTarget));
        localState.addPrice = q ? String(q.price) : '';
      }
      syncTradeQuotes();
    } else if (mode !== 'trailing' && payload.action === 'paper' && payload.symbol) {
      localState.subTab = 'paper';
      localState.paperMarket = payload.market === 'us' ? 'us' : 'tw';
      localState.paperSide = 'buy';
      localState.paperSymbol = String(payload.symbol);
      localState.paperName = String(payload.name || payload.symbol);
      localState.paperPrice = validPrice(Number(payload.price)) ? String(payload.price) : '';
      localState.paperQty = localState.paperMarket === 'us' ? '10' : '1000';
    }
  }

  function renderRiskBanner() {
    const lr = store.state?.liveRisk || store.state?.riskBase || {};
    const score = Number(lr.score ?? lr.totalScore ?? lr.riskScore);
    const hasScore = Number.isFinite(score);
    const level = riskLevelLabel(hasScore ? score : null);
    let cls = '';
    let advice = '即時監控大盤風險指標，維持停損紀律。';
    if (hasScore && score > 60) {
      cls = 'high';
      advice = '大盤處於高度警戒，建議檢視持倉回撤是否收緊或審慎控管加碼。';
    } else if (hasScore && score > 40) {
      cls = 'mid';
      advice = `大盤風險處於「${level}」，建議嚴守停損與 10% 風險預算。`;
    } else if (hasScore) {
      cls = 'low';
      advice = '大盤風險偏低，可依技術指標建議正常運作動態停利。';
    }

    return `
      <div class="trd-risk-banner ${cls}">
        <div>
          <strong>大盤風險連動</strong>
          <span class="trd-num" style="margin-left:6px;font-weight:700;">${hasScore ? `${score.toFixed(1)} 分` : '—'}</span>
          <span class="trd-badge" style="margin-left:4px;">${esc(level)}</span>
        </div>
        <div class="trd-muted" style="font-size:11px;">${esc(advice)}</div>
      </div>
    `;
  }

  function renderPositionsSubTab() {
    const risk = portfolioRisk(portfolio.lots);
    let totalCost = 0;
    let totalUnrealized = 0;

    const cardsHtml = portfolio.lots.map((lot) => {
      const key = instrumentKey(lot);
      const q = getQuote(key);
      const hist = localState.historyCache.get(key);
      if (!hist) ensureLotHistory(key);

      const curPrice = q?.price ?? hist?.rows?.at(-1)?.close ?? lot.buy;
      const cost = lot.buy * lot.qty;
      const unrealized = (curPrice - lot.buy) * lot.qty;
      const retPct = ((curPrice - lot.buy) / lot.buy) * 100;
      const stopPnl = (lot.stop - lot.buy) * lot.qty;
      const distPct = ((curPrice - lot.stop) / lot.stop) * 100;
      totalCost += cost;
      totalUnrealized += unrealized;

      let statusBadge = '<span class="trd-badge safe">安全</span>';
      if (curPrice <= lot.stop) statusBadge = '<span class="trd-badge hit">觸及停損</span>';
      else if (curPrice <= lot.stop * 1.02) statusBadge = '<span class="trd-badge near">警戒 ≤2%</span>';

      const rec = recommend(lot, hist?.indicators || null, q);
      const addInfo = addOnLimit(portfolio.lots, lot, curPrice);
      const expanded = localState.expandedLots.has(lot.id);

      return `
        <div class="trd-card">
          <div class="trd-card-head">
            <div>
              <strong>${esc(lot.name)}</strong>
              <span class="trd-num trd-muted" style="margin-left:4px;">${esc(lot.symbol)}</span>
              <span class="trd-badge" style="margin-left:4px;">${lot.market === 'otc' ? '上櫃' : '上市'}</span>
              <span class="trd-badge">${lot.type === 'etf' ? 'ETF' : '個股'}</span>
              ${statusBadge}
            </div>
            <div style="display:flex;gap:5px;">
              <button class="trd-btn sm primary" data-action="quick-addon" data-id="${esc(lot.id)}" data-price="${curPrice}">＋ 加碼</button>
              <button class="trd-btn sm danger" data-action="delete-lot" data-id="${esc(lot.id)}">刪除</button>
            </div>
          </div>

          <div class="trd-kpi-grid cols-4" style="margin-bottom:8px;">
            <div class="trd-kpi">
              <div class="trd-kpi-label">${q ? '即時價' : '參考價'} / 報酬</div>
              <div class="trd-kpi-val trd-num ${pnlClass(unrealized)}">${fmtNum(curPrice, 2)}</div>
              <div class="trd-num ${pnlClass(unrealized)}" style="font-size:11px;">${fmtPct(retPct)} (${fmtMoney(unrealized)})</div>
            </div>
            <div class="trd-kpi">
              <div class="trd-kpi-label">買價 × 股數</div>
              <div class="trd-kpi-val trd-num">${fmtNum(lot.buy, 2)}</div>
              <div class="trd-num trd-muted" style="font-size:11px;">${lot.qty.toLocaleString('zh-TW')} 股 · ${fmtMoney(cost)}</div>
            </div>
            <div class="trd-kpi">
              <div class="trd-kpi-label">最高追蹤價 Peak</div>
              <div class="trd-kpi-val trd-num" style="color:#d4a054;">${fmtNum(lot.peak, 2)}</div>
              <div class="trd-num trd-muted" style="font-size:11px;">距停損 ${fmtPct(distPct)}</div>
            </div>
            <div class="trd-kpi">
              <div class="trd-kpi-label">生效停損（只升不降）</div>
              <div class="trd-kpi-val trd-num trd-up">${fmtNum(lot.stop, 2)}</div>
              <div class="trd-num ${pnlClass(stopPnl)}" style="font-size:11px;">估計 ${fmtMoney(stopPnl)}</div>
            </div>
          </div>

          <div class="trd-slider-row">
            <span style="font-size:11px;color:#aaa;white-space:nowrap;">回撤幅度</span>
            <input class="trd-slider" type="range" min="${MIN_TRAIL}" max="${MAX_TRAIL}" step="1" value="${lot.trail}" data-action="lot-trail" data-id="${esc(lot.id)}">
            <span class="trd-num" style="font-weight:700;min-width:34px;text-align:right;">${lot.trail}%</span>
          </div>

          <div class="trd-ind-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <div>
                <span class="trd-muted">ATR/ADX 建議：</span>
                <strong class="trd-num" style="color:#f3c87a;">${rec.suggested != null ? `${rec.suggested}%` : '—'}</strong>
                <span class="trd-badge" style="margin-left:4px;">${defenseModeLabel(rec.suggested)}</span>
              </div>
              <div style="display:flex;gap:5px;">
                ${rec.suggested != null && rec.suggested !== lot.trail
                  ? `<button class="trd-btn sm primary" data-action="apply-rec" data-id="${esc(lot.id)}" data-trail="${rec.suggested}">套用建議 (${rec.suggested}%)</button>`
                  : ''}
                <button class="trd-btn sm" data-action="toggle-drawer" data-id="${esc(lot.id)}">${expanded ? '收合指標' : '查看指標＋32日走勢'}</button>
              </div>
            </div>

            <div class="trd-muted" style="font-size:11px;margin-top:5px;">
              目前可加碼上限：${addInfo && addInfo.limit > 0
                ? `<strong class="trd-num" style="color:#e8e8e8;">${addInfo.limit.toLocaleString('zh-TW')} 股</strong>（停損 ${fmtNum(addInfo.stop, 2)}，每股風險 ${fmtNum(addInfo.riskPerShare, 2)}）`
                : `<span>${esc(addInfo?.reason || '0 股')}</span>`}
            </div>

            ${expanded ? `
              <div class="trd-drawer">
                ${hist?.indicators ? `
                  <div class="trd-kpi-grid cols-4" style="margin-bottom:6px;">
                    <div class="trd-kpi"><div class="trd-kpi-label">ATR(14) / %</div><div class="trd-num">${fmtNum(hist.indicators.atr, 2)} (${fmtNum(rec.atrPct, 2)}%)</div></div>
                    <div class="trd-kpi"><div class="trd-kpi-label">ADX(14)</div><div class="trd-num">${fmtNum(hist.indicators.adx, 1)}</div></div>
                    <div class="trd-kpi"><div class="trd-kpi-label">+DI / -DI</div><div class="trd-num">${fmtNum(hist.indicators.pdi, 1)} / ${fmtNum(hist.indicators.mdi, 1)}</div></div>
                    <div class="trd-kpi"><div class="trd-kpi-label">MA20 / MA60</div><div class="trd-num">${fmtNum(hist.indicators.ma20, 1)} / ${fmtNum(hist.indicators.ma60, 1)}</div></div>
                  </div>
                ` : ''}
                <ul style="margin:4px 0 6px 16px;padding:0;font-size:11px;color:#aaa;">
                  ${rec.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}
                </ul>
                ${renderMiniSvgChart(hist?.rows || [], lot.stop, lot.peak)}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    const budgetUsedPct = risk.budget > 0 ? Math.min(100, (risk.loss / risk.budget) * 100) : 0;
    const totalRetPct = totalCost > 0 ? (totalUnrealized / totalCost) * 100 : 0;

    return `
      <div class="trd-card">
        <div class="trd-card-head">
          <strong>動態停利組合總覽</strong>
          <span class="trd-muted trd-num" style="font-size:11px;">${portfolio.lots.length} / ${MAX_LOTS} 筆</span>
        </div>
        <div class="trd-kpi-grid cols-3">
          <div class="trd-kpi">
            <div class="trd-kpi-label">持倉投入成本</div>
            <div class="trd-kpi-val trd-num">${fmtMoney(totalCost)}</div>
          </div>
          <div class="trd-kpi">
            <div class="trd-kpi-label">估計未實現損益</div>
            <div class="trd-kpi-val trd-num ${pnlClass(totalUnrealized)}">${fmtMoney(totalUnrealized)}</div>
            <div class="trd-num ${pnlClass(totalUnrealized)}" style="font-size:11px;">${fmtPct(totalRetPct)}</div>
          </div>
          <div class="trd-kpi">
            <div class="trd-kpi-label">可用加碼風險預算 (10%)</div>
            <div class="trd-kpi-val trd-num" style="color:#f3c87a;">${fmtMoney(risk.remaining)}</div>
            <div class="trd-num trd-muted" style="font-size:11px;">總預算 ${fmtMoney(risk.budget)}</div>
            <div class="trd-bar-track"><div class="trd-bar-fill" style="width:${budgetUsedPct}%;background:${budgetUsedPct >= 95 ? '#e05252' : '#d4a054'};"></div></div>
          </div>
        </div>
      </div>

      ${portfolio.lots.length ? cardsHtml : `
        <div class="trd-card" style="text-align:center;padding:24px 12px;">
          <div class="trd-muted" style="margin-bottom:10px;">目前尚無動態停利持倉紀錄</div>
          <button class="trd-btn primary" data-action="subtab" data-tab="add">＋ 新增第一筆持倉</button>
        </div>
      `}
    `;
  }

  function renderAddPreviewHtml() {
    const t = localState.addTarget;
    const buy = Number(localState.addPrice);
    const qty = Math.round(Number(localState.addQty));
    const existingGroup = t ? portfolio.lots.filter((l) => instrumentKey(l) === instrumentKey(t)) : [];
    const isAddOn = existingGroup.length > 0;
    const risk = portfolioRisk(portfolio.lots);
    const addInfo = isAddOn && validPrice(buy) ? addOnLimit(portfolio.lots, t, buy) : null;
    const totalAmt = validPrice(buy) && validShares(qty) ? buy * qty : NaN;
    const maxExistStop = isAddOn ? Math.max(...existingGroup.map((l) => Number(l.activeStop) || 0)) : 0;
    const previewStop = validPrice(buy)
      ? (isAddOn ? Math.max(buy * (1 - INITIAL_RISK), maxExistStop) : buy * (1 - INITIAL_RISK))
      : NaN;

    return `
      <div class="trd-kpi-grid">
        <div><span class="trd-muted">預估買進總額：</span><strong class="trd-num">${Number.isFinite(totalAmt) ? fmtMoney(totalAmt) : '—'}</strong></div>
        <div><span class="trd-muted">${isAddOn ? '繼承生效停損：' : '初始 10% 停損：'}</span><strong class="trd-num trd-up">${Number.isFinite(previewStop) ? fmtNum(previewStop, 2) : '—'}</strong></div>
      </div>
      ${isAddOn ? `
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid #262626;font-size:11px;">
          <div>初始本金：<span class="trd-num">${fmtMoney(existingGroup[0].baseCapital)}</span> ｜ 組合 10% 預算：<span class="trd-num">${fmtMoney(risk.budget)}</span> ｜ 剩餘預算：<span class="trd-num" style="color:#f3c87a;">${fmtMoney(risk.remaining)}</span></div>
          <div style="margin-top:3px;">建議加碼上限：${addInfo && addInfo.limit > 0
            ? `<strong class="trd-num" style="color:#e8e8e8;">${addInfo.limit.toLocaleString('zh-TW')} 股</strong>`
            : `<span class="trd-warn">${esc(addInfo?.reason || '0 股（預算不足或價格不符）')}</span>`}
          </div>
        </div>
      ` : ''}
    `;
  }

  function updateAddPreview() {
    const box = container.querySelector('#trd-add-preview');
    if (box) box.innerHTML = renderAddPreviewHtml();
  }

  function renderAddSubTab() {
    const t = localState.addTarget;
    const buy = Number(localState.addPrice);
    const qty = Math.round(Number(localState.addQty));
    const existingGroup = t ? portfolio.lots.filter((l) => instrumentKey(l) === instrumentKey(t)) : [];
    const isAddOn = existingGroup.length > 0;
    const risk = portfolioRisk(portfolio.lots);
    const addInfo = isAddOn && validPrice(buy) ? addOnLimit(portfolio.lots, t, buy) : null;
    const previewStop = validPrice(buy)
      ? Math.max(buy * (1 - INITIAL_RISK), ...existingGroup.map((l) => l.stop))
      : NaN;
    const totalAmt = validPrice(buy) && validShares(qty) ? buy * qty : NaN;

    const searchListHtml = localState.addSearchResults.length
      ? `<div class="trd-search-list">${localState.addSearchResults.slice(0, 15).map((it) => {
          const market = it.market === 'otc' ? 'otc' : 'tse';
          const symbol = it.symbol || it.code || '';
          const name = it.name || symbol;
          return `
            <div class="trd-search-item" data-action="pick-add-target" data-market="${esc(market)}" data-symbol="${esc(symbol)}" data-name="${esc(name)}">
              <span><strong class="trd-num">${esc(symbol)}</strong> ${esc(name)}</span>
              <span class="trd-badge">${market === 'otc' ? '上櫃' : '上市'}</span>
            </div>
          `;
        }).join('')}</div>`
      : '';

    return `
      <div class="trd-card">
        <div class="trd-card-head">
          <strong>${isAddOn ? '分批加碼（已有同標的持倉）' : '新增動態停利持倉'}</strong>
          <span class="trd-muted trd-num" style="font-size:11px;">上限 ${MAX_LOTS} 筆</span>
        </div>

        <div class="trd-field" style="margin-bottom:10px;">
          <label>搜尋台股 2,394 檔（代號或中文名）</label>
          <input id="trd-add-search" class="trd-input" type="search" placeholder="輸入代號或名稱，如 2330、台積電、0050…" value="${esc(localState.addSearch)}">
          ${searchListHtml}
        </div>

        ${t ? `
          <div class="trd-ind-box" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <strong>${esc(t.name)}</strong>
              <span class="trd-num trd-muted" style="margin-left:4px;">${esc(t.symbol)}</span>
              <span class="trd-badge" style="margin-left:4px;">${t.market === 'otc' ? '上櫃' : '上市'}</span>
              ${isAddOn ? '<span class="trd-badge near" style="margin-left:4px;">分批加碼模式</span>' : ''}
            </div>
            <button class="trd-btn sm" data-action="fill-live-price">帶入現價</button>
          </div>
        ` : '<div class="trd-muted" style="font-size:12px;margin-bottom:10px;">請先搜尋並選取標的，或從「市場」分頁點選「帶入交易」。</div>'}

        <div class="trd-form-row">
          <div class="trd-field">
            <label>買進價格 (NT$)</label>
            <input id="trd-add-price" class="trd-input trd-num" type="number" inputmode="decimal" step="0.05" min="0" placeholder="例如 1050" value="${esc(localState.addPrice)}">
          </div>
          <div class="trd-field">
            <label>買進股數（整股/零股）</label>
            <input id="trd-add-qty" class="trd-input trd-num" type="number" inputmode="numeric" step="1" min="1" placeholder="1000" value="${esc(localState.addQty)}">
          </div>
        </div>

        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px;">
          ${[100, 500, 1000, 2000].map((q) => `<button class="trd-btn sm" data-action="set-add-qty" data-qty="${q}">${q} 股</button>`).join('')}
        </div>

        <div id="trd-add-preview" class="trd-ind-box" style="margin-bottom:10px;">
          ${renderAddPreviewHtml()}
        </div>

        <button class="trd-btn primary" style="width:100%;padding:9px;" data-action="submit-lot">${isAddOn ? '確認分批加碼' : '確認新增持倉'}</button>
      </div>
    `;
  }

  function renderPaperSubTab() {
    const acct = paper[localState.paperMarket];
    const isUs = localState.paperMarket === 'us';
    const cur = isUs ? 'US$' : 'NT$';

    const holdingsArr = Object.values(acct.holdings || {}).filter((h) => h.qty > 0);
    let marketVal = 0;
    let unrealized = 0;

    const holdingsRows = holdingsArr.map((h) => {
      const liveP = isUs
        ? getUsQuotePrice(h.symbol)
        : (getQuote(`tse:${h.symbol}`)?.price ?? getQuote(`otc:${h.symbol}`)?.price ?? NaN);
      const px = Number.isFinite(liveP) ? liveP : h.avgCost;
      const val = px * h.qty;
      const pnl = (px - h.avgCost) * h.qty;
      const pct = h.avgCost > 0 ? ((px - h.avgCost) / h.avgCost) * 100 : 0;
      marketVal += val;
      unrealized += pnl;
      return `
        <tr>
          <td><strong class="trd-num">${esc(h.symbol)}</strong> <span class="trd-muted">${esc(h.name || '')}</span></td>
          <td class="trd-num">${h.qty.toLocaleString('zh-TW')}</td>
          <td class="trd-num">${fmtNum(h.avgCost, 2)}</td>
          <td class="trd-num">${fmtNum(px, 2)}</td>
          <td class="trd-num ${pnlClass(pnl)}">${fmtMoney(pnl, cur)}<br><span style="font-size:10px;">${fmtPct(pct)}</span></td>
          <td><button class="trd-btn sm danger" data-action="paper-quick-sell" data-symbol="${esc(h.symbol)}" data-name="${esc(h.name || h.symbol)}" data-price="${px}" data-qty="${h.qty}">賣出</button></td>
        </tr>
      `;
    }).join('');

    const totalAssets = acct.cash + marketVal;

    return `
      <div class="trd-card">
        <div class="trd-card-head">
          <div style="display:flex;gap:6px;">
            <button class="trd-btn sm ${!isUs ? 'active' : ''}" data-action="paper-market" data-market="tw">台股模擬（NT$100萬）</button>
            <button class="trd-btn sm ${isUs ? 'active' : ''}" data-action="paper-market" data-market="us">美股模擬（US$10萬）</button>
          </div>
          <button class="trd-btn sm danger" data-action="paper-reset">重置帳戶</button>
        </div>

        <div class="trd-kpi-grid cols-4">
          <div class="trd-kpi"><div class="trd-kpi-label">總資產</div><div class="trd-kpi-val trd-num">${fmtMoney(totalAssets, cur)}</div></div>
          <div class="trd-kpi"><div class="trd-kpi-label">可用現金</div><div class="trd-kpi-val trd-num">${fmtMoney(acct.cash, cur)}</div></div>
          <div class="trd-kpi"><div class="trd-kpi-label">未實現損益</div><div class="trd-kpi-val trd-num ${pnlClass(unrealized)}">${fmtMoney(unrealized, cur)}</div></div>
          <div class="trd-kpi"><div class="trd-kpi-label">已實現損益</div><div class="trd-kpi-val trd-num ${pnlClass(acct.realizedPnl)}">${fmtMoney(acct.realizedPnl, cur)}</div></div>
        </div>
      </div>

      <div class="trd-card">
        <div class="trd-card-head">
          <strong>模擬下單（${isUs ? '美股' : '台股'}）</strong>
          <div style="display:flex;gap:5px;">
            <button class="trd-btn sm ${localState.paperSide === 'buy' ? 'primary' : ''}" data-action="paper-side" data-side="buy">買進</button>
            <button class="trd-btn sm ${localState.paperSide === 'sell' ? 'danger' : ''}" data-action="paper-side" data-side="sell">賣出</button>
          </div>
        </div>

        <div class="trd-form-row">
          <div class="trd-field">
            <label>代號</label>
            <input id="trd-paper-symbol" class="trd-input trd-num" placeholder="${isUs ? 'NVDA / AAPL / SPY' : '2330 / 0050'}" value="${esc(localState.paperSymbol)}">
          </div>
          <div class="trd-field">
            <label>名稱（選填）</label>
            <input id="trd-paper-name" class="trd-input" placeholder="標的名稱" value="${esc(localState.paperName)}">
          </div>
        </div>

        <div class="trd-form-row">
          <div class="trd-field">
            <label>成交價 (${cur})</label>
            <input id="trd-paper-price" class="trd-input trd-num" type="number" step="0.01" min="0" placeholder="價格" value="${esc(localState.paperPrice)}">
          </div>
          <div class="trd-field">
            <label>股數</label>
            <input id="trd-paper-qty" class="trd-input trd-num" type="number" step="1" min="1" value="${esc(localState.paperQty)}">
          </div>
        </div>

        <div style="display:flex;gap:6px;">
          <button class="trd-btn sm" data-action="paper-fill-price">帶入市價</button>
          <button class="trd-btn ${localState.paperSide === 'buy' ? 'primary' : 'danger'}" style="flex:1;" data-action="paper-submit">
            確認模擬${localState.paperSide === 'buy' ? '買進' : '賣出'}
          </button>
        </div>
      </div>

      <div class="trd-card">
        <div class="trd-card-head"><strong>目前模擬持倉</strong></div>
        ${holdingsArr.length ? `
          <div class="trd-table-wrap"><table class="trd-table">
            <thead><tr><th>標的</th><th>股數</th><th>均價</th><th>現價</th><th>損益</th><th>操作</th></tr></thead>
            <tbody>${holdingsRows}</tbody>
          </table></div>
        ` : '<div class="trd-muted" style="text-align:center;padding:12px 0;">尚無模擬持倉</div>'}
      </div>

      <div class="trd-card">
        <div class="trd-card-head"><strong>最近成交紀錄</strong></div>
        ${acct.history?.length ? `
          <div class="trd-table-wrap"><table class="trd-table">
            <thead><tr><th>時間</th><th>買賣</th><th>標的</th><th>價格</th><th>股數</th><th>金額</th></tr></thead>
            <tbody>${acct.history.slice(0, 20).map((h) => `
              <tr>
                <td class="trd-num trd-muted" style="font-size:11px;">${esc(h.time.slice(5, 16))}</td>
                <td class="${h.side === 'buy' ? 'trd-up' : 'trd-down'}">${h.side === 'buy' ? '買進' : '賣出'}</td>
                <td class="trd-num">${esc(h.symbol)}</td>
                <td class="trd-num">${fmtNum(h.price, 2)}</td>
                <td class="trd-num">${h.qty}</td>
                <td class="trd-num">${fmtMoney(h.price * h.qty, cur)}</td>
              </tr>
            `).join('')}</tbody>
          </table></div>
        ` : '<div class="trd-muted" style="text-align:center;padding:12px 0;">尚無成交紀錄</div>'}
      </div>
    `;
  }

  function renderSettingsSubTab() {
    return `
      <div class="trd-card">
        <div class="trd-card-head"><strong>前景停利警戒提醒</strong></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" data-action="toggle-alerts" ${portfolio.settings.alertsEnabled ? 'checked' : ''}>
            <span>開啟前景停損 2% 警戒與觸價提醒（回升 >3% 重置）</span>
          </label>
          <button class="trd-btn sm primary" data-action="test-alert">測試提醒</button>
        </div>
      </div>

      <div class="trd-card">
        <div class="trd-card-head">
          <strong>備份與還原（JSON）</strong>
          <span class="trd-muted" style="font-size:11px;">上限 1MB / 100 筆去重合併</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button class="trd-btn primary" data-action="export-backup">匯出備份（trailing-lab-portfolio.json）</button>
          <label class="trd-btn" style="display:inline-block;">
            匯入備份檔
            <input type="file" accept="application/json,.json" data-action="import-backup" style="display:none;">
          </label>
        </div>
      </div>

      <div class="trd-card">
        <div class="trd-card-head"><strong>舊版網頁持倉 trail_positions JSON 匯入</strong></div>
        <textarea id="trd-legacy-json" class="trd-textarea trd-num" rows="4" placeholder='貼上舊版 localStorage["trail_positions"] 的 JSON 內容…'>${esc(localState.legacyJson)}</textarea>
        <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span class="trd-muted" style="font-size:11px;">${esc(localState.importMsg)}</span>
          <button class="trd-btn primary" data-action="import-legacy">解析並合併匯入</button>
        </div>
      </div>
    `;
  }

  function mergeImportedLots(rawList) {
    const existingIds = new Set(portfolio.lots.map((l) => l.id));
    const existingFp = new Set(portfolio.lots.map((l) => `${instrumentKey(l)}|${l.openedAt}|${l.buy}|${l.qty}`));
    let added = 0;
    for (const raw of rawList) {
      if (portfolio.lots.length >= MAX_LOTS) break;
      const lot = normalizeLot(raw);
      if (!lot) continue;
      const fp = `${instrumentKey(lot)}|${lot.openedAt}|${lot.buy}|${lot.qty}`;
      if (existingIds.has(lot.id) || existingFp.has(fp)) continue;
      portfolio.lots.push(lot);
      existingIds.add(lot.id);
      existingFp.add(fp);
      added++;
    }
    if (added > 0) {
      savePortfolio(portfolio);
      syncTradeQuotes();
    }
    return added;
  }

  function render() {
    if (destroyed || !container) return;
    consumeTabPayload();

    const subTabs = mode === 'trailing'
      ? [
          { key: 'positions', label: `動態停利持倉 (${portfolio.lots.length})` },
          { key: 'add', label: '新增與加碼' },
          { key: 'settings', label: '設定與備份' },
        ]
      : mode === 'paper'
        ? []
        : [
            { key: 'positions', label: `動態停利持倉 (${portfolio.lots.length})` },
            { key: 'add', label: '新增與加碼' },
            { key: 'paper', label: '模擬帳戶' },
            { key: 'settings', label: '設定與備份' },
          ];

    let body = '';
    if (mode === 'paper') body = renderPaperSubTab();
    else if (localState.subTab === 'positions') body = renderPositionsSubTab();
    else if (localState.subTab === 'add') body = renderAddSubTab();
    else if (localState.subTab === 'paper') body = renderPaperSubTab();
    else if (localState.subTab === 'settings') body = renderSettingsSubTab();

    const focusId = document.activeElement?.id;
    const selStart = document.activeElement?.selectionStart;

    container.innerHTML = `
      <div class="trd-root">
        ${renderRiskBanner()}
        ${localState.toast ? `
          <div class="trd-toast">
            <span>${esc(localState.toast)}</span>
            <button class="trd-btn sm" data-action="close-toast">關閉</button>
          </div>
        ` : ''}
        ${subTabs.length ? `
          <div class="trd-pill-bar">
            ${subTabs.map((t) => `<button class="trd-pill ${localState.subTab === t.key ? 'active' : ''}" data-action="subtab" data-tab="${t.key}">${t.label}</button>`).join('')}
          </div>
        ` : ''}
        ${body}
      </div>
    `;

    if (focusId && focusId.startsWith('trd-')) {
      const el = container.querySelector(`#${focusId}`);
      if (el) {
        el.focus();
        if (selStart != null && el.setSelectionRange) {
          try { el.setSelectionRange(selStart, selStart); } catch {}
        }
      }
    }
  }

  function handleClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const act = btn.dataset.action;

    if (act === 'close-toast') {
      localState.toast = null;
      render();
      return;
    }

    if (act === 'subtab') {
      localState.subTab = btn.dataset.tab;
      render();
      return;
    }

    if (act === 'quick-addon') {
      const lot = portfolio.lots.find((l) => l.id === btn.dataset.id);
      if (!lot) return;
      localState.subTab = 'add';
      localState.addTarget = { market: lot.market, symbol: lot.symbol, name: lot.name, type: lot.type };
      localState.addPrice = btn.dataset.price || String(lot.buy);
      localState.addQty = '1000';
      render();
      return;
    }

    if (act === 'delete-lot') {
      const lot = portfolio.lots.find((l) => l.id === btn.dataset.id);
      if (!lot) return;
      if (!window.confirm(`確定刪除 ${lot.name} (${lot.symbol}) ${lot.qty} 股的追蹤紀錄？`)) return;
      portfolio.lots = portfolio.lots.filter((l) => l.id !== lot.id);
      delete portfolio.alertStates[lot.id];
      savePortfolio(portfolio);
      processQuotesAndAlerts();
      render();
      return;
    }

    if (act === 'apply-rec') {
      const id = btn.dataset.id;
      const trail = clampTrail(Number(btn.dataset.trail));
      portfolio.lots = portfolio.lots.map((l) => (l.id === id ? ratchet({ ...l, trail }) : l));
      savePortfolio(portfolio);
      processQuotesAndAlerts();
      render();
      return;
    }

    if (act === 'toggle-drawer') {
      const id = btn.dataset.id;
      if (localState.expandedLots.has(id)) localState.expandedLots.delete(id);
      else localState.expandedLots.add(id);
      render();
      return;
    }

    if (act === 'pick-add-target') {
      localState.addTarget = {
        market: btn.dataset.market || 'tse',
        symbol: btn.dataset.symbol,
        name: btn.dataset.name || btn.dataset.symbol,
        type: String(btn.dataset.symbol).startsWith('00') ? 'etf' : 'stock',
      };
      localState.addSearchResults = [];
      localState.addSearch = `${localState.addTarget.symbol} ${localState.addTarget.name}`;
      syncTradeQuotes();
      const q = getQuote(instrumentKey(localState.addTarget));
      if (q) localState.addPrice = String(q.price);
      render();
      return;
    }

    if (act === 'fill-live-price') {
      if (!localState.addTarget) return;
      const key = instrumentKey(localState.addTarget);
      const q = getQuote(key);
      if (q) {
        localState.addPrice = String(q.price);
        render();
      } else {
        syncTradeQuotes().then(() => {
          const q2 = getQuote(key);
          if (q2) localState.addPrice = String(q2.price);
          render();
        });
      }
      return;
    }

    if (act === 'set-add-qty') {
      localState.addQty = btn.dataset.qty;
      render();
      return;
    }

    if (act === 'submit-lot') {
      if (!localState.addTarget) return showToast('請先搜尋並選擇台股標的。');
      if (portfolio.lots.length >= MAX_LOTS) return showToast(`已達單裝置上限 ${MAX_LOTS} 筆持倉。`);
      const buy = Number(localState.addPrice);
      const qty = Math.round(Number(localState.addQty));
      if (!validPrice(buy)) return showToast('請輸入有效的買進價格。');
      if (!validShares(qty)) return showToast('請輸入有效的正整數股數。');

      const existing = portfolio.lots.filter((l) => instrumentKey(l) === instrumentKey(localState.addTarget));
      if (existing.length > 0) {
        const info = addOnLimit(portfolio.lots, localState.addTarget, buy);
        if (info && qty > info.limit) {
          const ok = window.confirm(
            `本次加碼 ${qty.toLocaleString('zh-TW')} 股超過 10% 風險預算上限（建議上限 ${info.limit.toLocaleString('zh-TW')} 股）。仍要照實補記嗎？`
          );
          if (!ok) return;
        }
      }

      const lot = createLot({
        instrument: localState.addTarget,
        buy,
        qty,
        id: genId(),
        openedAt: Date.now(),
        lots: portfolio.lots,
        defaultTrail: portfolio.settings.defaultTrail,
      });
      portfolio.lots.unshift(lot);
      savePortfolio(portfolio);
      localState.subTab = 'positions';
      syncTradeQuotes();
      ensureLotHistory(instrumentKey(lot));
      showToast(`已新增 ${lot.name} (${lot.symbol}) ${lot.qty} 股，初始停損 ${fmtNum(lot.stop, 2)}`);
      return;
    }

    // Paper trading actions
    if (act === 'paper-market') {
      localState.paperMarket = btn.dataset.market;
      localState.paperSymbol = localState.paperMarket === 'us' ? 'NVDA' : '2330';
      localState.paperName = localState.paperMarket === 'us' ? '輝達' : '台積電';
      localState.paperQty = localState.paperMarket === 'us' ? '10' : '1000';
      localState.paperPrice = '';
      render();
      return;
    }

    if (act === 'paper-side') {
      localState.paperSide = btn.dataset.side;
      render();
      return;
    }

    if (act === 'paper-fill-price') {
      const sym = localState.paperSymbol.trim().toUpperCase();
      if (!sym) return;
      if (localState.paperMarket === 'us') {
        const p = getUsQuotePrice(sym);
        if (Number.isFinite(p)) localState.paperPrice = String(p);
      } else {
        const q = getQuote(`tse:${sym}`) || getQuote(`otc:${sym}`);
        if (q) localState.paperPrice = String(q.price);
      }
      render();
      return;
    }

    if (act === 'paper-quick-sell') {
      localState.paperSide = 'sell';
      localState.paperSymbol = btn.dataset.symbol;
      localState.paperName = btn.dataset.name;
      localState.paperPrice = btn.dataset.price;
      localState.paperQty = btn.dataset.qty;
      render();
      return;
    }

    if (act === 'paper-submit') {
      const acct = paper[localState.paperMarket];
      const sym = localState.paperSymbol.trim().toUpperCase();
      const name = localState.paperName.trim() || sym;
      const price = Number(localState.paperPrice);
      const qty = Math.round(Number(localState.paperQty));
      if (!sym || !validPrice(price) || !validShares(qty)) {
        return showToast('請確認模擬下單代號、價格與股數皆有效。');
      }
      const total = price * qty;
      const hold = acct.holdings[sym] || { symbol: sym, name, qty: 0, avgCost: 0 };

      if (localState.paperSide === 'buy') {
        if (total > acct.cash) return showToast('可用現金不足，無法執行模擬買進。');
        const newQty = hold.qty + qty;
        const newAvg = (hold.qty * hold.avgCost + total) / newQty;
        acct.cash -= total;
        acct.holdings[sym] = { symbol: sym, name, qty: newQty, avgCost: newAvg };
      } else {
        if (qty > hold.qty) return showToast(`持倉不足（目前持有 ${hold.qty} 股）。`);
        acct.cash += total;
        acct.realizedPnl += (price - hold.avgCost) * qty;
        const rem = hold.qty - qty;
        if (rem <= 0) delete acct.holdings[sym];
        else acct.holdings[sym] = { ...hold, qty: rem };
      }

      acct.history.unshift({
        time: new Date().toISOString(),
        side: localState.paperSide,
        symbol: sym,
        name,
        price,
        qty,
      });
      acct.history = acct.history.slice(0, 100);
      savePaperState(paper);
      showToast(`模擬${localState.paperSide === 'buy' ? '買進' : '賣出'} ${sym} ${qty} 股 @ ${fmtNum(price, 2)} 成功`);
      return;
    }

    if (act === 'paper-reset') {
      const label = localState.paperMarket === 'us' ? '美股模擬帳戶 (US$100,000)' : '台股模擬帳戶 (NT$1,000,000)';
      if (!window.confirm(`確定重置 ${label}？所有持倉與成交紀錄將清空。`)) return;
      paper[localState.paperMarket] = defaultPaperState()[localState.paperMarket];
      savePaperState(paper);
      showToast(`已重置 ${label}`);
      return;
    }

    // Settings & Backup
    if (act === 'test-alert') {
      const msg = '測試前景停利提醒：台積電 (2330) 距生效停損價 2% 內警戒（此為測試訊息）';
      showToast(msg);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { new Notification('TW Market Terminal 停利警戒', { body: msg }); } catch {}
      }
      return;
    }

    if (act === 'export-backup') {
      const blob = new Blob([JSON.stringify({
        schema: 'trailing-lab-portfolio-v1',
        exportedAt: new Date().toISOString(),
        lots: portfolio.lots,
        settings: portfolio.settings,
      }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'trailing-lab-portfolio.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('已匯出 trailing-lab-portfolio.json');
      return;
    }

    if (act === 'import-legacy') {
      try {
        const parsed = JSON.parse(localState.legacyJson.trim());
        const arr = Array.isArray(parsed) ? parsed : (parsed.lots || parsed.positions || parsed.trail_positions || []);
        if (!Array.isArray(arr) || !arr.length) throw new Error('未找到有效持倉陣列');
        const added = mergeImportedLots(arr);
        localState.importMsg = `已合併匯入 ${added} 筆持倉（共 ${portfolio.lots.length}/${MAX_LOTS} 筆）`;
        localState.legacyJson = '';
        render();
      } catch (err) {
        localState.importMsg = `匯入失敗：${err.message}`;
        render();
      }
    }
  }

  function handleInput(e) {
    const el = e.target;
    if (el.dataset?.action === 'lot-trail') {
      const id = el.dataset.id;
      const trail = clampTrail(Number(el.value));
      portfolio.lots = portfolio.lots.map((l) => (l.id === id ? ratchet({ ...l, trail }) : l));
      savePortfolio(portfolio);
      processQuotesAndAlerts();
      render();
      return;
    }

    if (el.id === 'trd-add-search') {
      localState.addSearch = el.value;
      clearTimeout(searchTimer);
      const q = el.value.trim();
      if (!q) {
        localState.addSearchResults = [];
        render();
        return;
      }
      searchTimer = setTimeout(async () => {
        try {
          const data = await fetchJson(`/api/instruments?q=${encodeURIComponent(q)}`);
          localState.addSearchResults = Array.isArray(data) ? data : (data?.items || data?.results || data?.instruments || []);
        } catch {
          localState.addSearchResults = [];
        }
        if (!destroyed) render();
      }, 250);
    } else if (el.id === 'trd-add-price') {
      localState.addPrice = el.value;
      updateAddPreview();
    } else if (el.id === 'trd-add-qty') {
      localState.addQty = el.value;
      updateAddPreview();
    } else if (el.id === 'trd-paper-symbol') {
      localState.paperSymbol = el.value;
    } else if (el.id === 'trd-paper-name') {
      localState.paperName = el.value;
    } else if (el.id === 'trd-paper-price') {
      localState.paperPrice = el.value;
    } else if (el.id === 'trd-paper-qty') {
      localState.paperQty = el.value;
    } else if (el.id === 'trd-legacy-json') {
      localState.legacyJson = el.value;
    }
  }

  function handleChange(e) {
    const el = e.target;
    const act = el.dataset?.action;
    if (act === 'toggle-alerts') {
      portfolio.settings.alertsEnabled = el.checked;
      savePortfolio(portfolio);
      return;
    }
    if (act === 'import-backup') {
      const file = el.files?.[0];
      if (!file) return;
      if (file.size > MAX_BACKUP_BYTES) {
        showToast('備份檔超過 1MB 上限，已拒絕匯入。');
        el.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          const arr = Array.isArray(parsed) ? parsed : (parsed.lots || parsed.positions || []);
          const added = mergeImportedLots(arr);
          showToast(`已成功去重合併匯入 ${added} 筆持倉（目前共 ${portfolio.lots.length}/${MAX_LOTS} 筆）`);
        } catch (err) {
          showToast(`備份檔解析失敗：${err.message}`);
        }
      };
      reader.readAsText(file);
      el.value = '';
    }
  }

  container.addEventListener('click', handleClick);
  container.addEventListener('input', handleInput);
  container.addEventListener('change', handleChange);

  if (typeof store.subscribe === 'function') {
    unsubscribe = store.subscribe(() => {
      if (!destroyed) {
        processQuotesAndAlerts();
        // 若使用者正在表單輸入框中打字，暫緩整頁重繪以避免搶走游標焦點
        const active = document.activeElement;
        const isTypingInTrade =
          active &&
          container.contains(active) &&
          ((active.tagName === 'INPUT' && active.type !== 'range' && active.type !== 'checkbox') ||
            active.tagName === 'TEXTAREA');
        if (!isTypingInTrade) {
          render();
        }
      }
    });
  }

  syncTradeQuotes();
  render();

  return {
    render() {
      consumeTabPayload();
      syncTradeQuotes();
      render();
    },
    destroy() {
      destroyed = true;
      clearTimeout(searchTimer);
      clearTimeout(paperSearchTimer);
      container.removeEventListener('click', handleClick);
      container.removeEventListener('input', handleInput);
      container.removeEventListener('change', handleChange);
      if (typeof unsubscribe === 'function') unsubscribe();
    },
  };
}
