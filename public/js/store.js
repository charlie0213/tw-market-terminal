import {
  computeLiveRisk,
  isTaipeiTwMarketOpen,
  isTaipeiUsMarketOpen,
  isTaipeiFuturesMarketOpen,
  normalizeDateStr,
  toNum
} from "./risk-live.js";

const WATCHLIST_KEY = "market-watchlist";
const WATCHLIST_NAMES_KEY = "market-watchlist-names";
const DEFAULT_WATCHLIST = ["tse:2330", "tse:0050", "tse:2317", "tse:2454"];
const CORE_QUOTE_IDS = ["tse:t00", "otc:o00", "tse:2330", "tse:0050"];

const OPEN_POLL_MS = 10_000;
const CLOSED_POLL_MS = 300_000;
const VISIBILITY_STALE_MS = 10_000;
const RISK_BASE_REFRESH_MS = 300_000; // 5 分鐘

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function loadWatchlist() {
  if (typeof localStorage === "undefined") return [...DEFAULT_WATCHLIST];
  const parsed = safeJsonParse(localStorage.getItem(WATCHLIST_KEY), null);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return [...new Set(parsed.map((x) => normalizeTwId(x)).filter(Boolean))];
  }
  return [...DEFAULT_WATCHLIST];
}

function loadWatchlistNames() {
  if (typeof localStorage === "undefined") return {};
  const parsed = safeJsonParse(localStorage.getItem(WATCHLIST_NAMES_KEY), {});
  return parsed && typeof parsed === "object" ? parsed : {};
}

export function normalizeTwId(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  if (lower.startsWith("tse:") || lower.startsWith("otc:")) {
    return lower;
  }
  if (/^(t00|o00)$/i.test(lower)) {
    return lower === "o00" ? "otc:o00" : "tse:t00";
  }
  if (/^[0-9]{4,6}[a-z]?$/i.test(lower)) {
    return `tse:${lower}`;
  }
  return lower;
}

function normalizeQuoteItem(raw, fallbackId = "") {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeTwId(raw.id || raw.exCh || raw.key || fallbackId || (raw.market && raw.code ? `${raw.market}:${raw.code}` : raw.code));
  const code = String(raw.code || (id.includes(":") ? id.split(":")[1] : id) || "").toUpperCase();
  const market = raw.market || (id.includes(":") ? id.split(":")[0] : "tse");
  const price = toNum(raw.price ?? raw.last ?? raw.z ?? raw.close);
  const prevClose = toNum(raw.prevClose ?? raw.prev_close ?? raw.y ?? raw.previousClose);
  const open = toNum(raw.open ?? raw.o);
  const high = toNum(raw.high ?? raw.h);
  const low = toNum(raw.low ?? raw.l);
  const volume = toNum(raw.volume ?? raw.v ?? raw.tv);

  let change = toNum(raw.change ?? raw.diff);
  if (change === null && price !== null && prevClose !== null) {
    change = price - prevClose;
  }
  let changePct = toNum(raw.changePct ?? raw.change_pct ?? raw.pct ?? raw.changePercent);
  if (changePct === null && price !== null && prevClose !== null && prevClose > 0) {
    changePct = ((price - prevClose) / prevClose) * 100;
  }

  return {
    ...raw,
    id: id || `${market}:${code.toLowerCase()}`,
    market,
    code,
    name: raw.name || raw.shortName || raw.n || code,
    price,
    prevClose,
    open,
    high,
    low,
    volume,
    change,
    changePct,
    date: normalizeDateStr(raw.date ?? raw.tradeDate ?? raw.d),
    time: raw.time ?? raw.t ?? null
  };
}

function parseQuotesPayload(payload) {
  const results = [];
  if (!payload) return results;

  if (Array.isArray(payload)) {
    for (const item of payload) {
      const norm = normalizeQuoteItem(item);
      if (norm && norm.id) results.push(norm);
    }
    return results;
  }

  const list = payload.quotes || payload.items || payload.data || payload.msgArray;
  if (Array.isArray(list)) {
    for (const item of list) {
      const norm = normalizeQuoteItem(item);
      if (norm && norm.id) results.push(norm);
    }
    return results;
  }

  if (list && typeof list === "object") {
    for (const [k, v] of Object.entries(list)) {
      const norm = normalizeQuoteItem(v, k);
      if (norm && norm.id) results.push(norm);
    }
    return results;
  }

  return results;
}

async function fetchJson(url, timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

class TerminalStore {
  constructor() {
    this.subscribers = new Set();
    this.registeredQuotes = new Map();
    this.watchlistNames = loadWatchlistNames();
    this.pollTimer = null;
    this.lastRiskBaseAt = 0;
    this.resourceCache = new Map();
    this.started = false;

    const initialWatchlist = loadWatchlist();
    this.state = {
      activeTab: "overview",
      tabPayload: null,
      riskBase: null,
      liveRisk: computeLiveRisk(null, new Map(), null),
      twQuotes: new Map(),
      globalData: null,
      flows: null,
      news: null,
      watchlist: initialWatchlist,
      pollMeta: {
        lastUpdatedAt: null,
        mode: "idle",
        pausedReason: null,
        isFetching: false,
        twOpen: isTaipeiTwMarketOpen(),
        usOpen: isTaipeiUsMarketOpen(),
        nextIntervalMs: CLOSED_POLL_MS,
        lastError: null
      },
      positionAlerts: []
    };
  }

  subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  notify(reason = "update") {
    for (const fn of this.subscribers) {
      try {
        fn(this.state, reason);
      } catch (err) {
        console.error("[TerminalStore] subscriber error:", err);
      }
    }
  }

  navigateTo(tab, payload = null) {
    const validTabs = new Set(["overview", "market", "risk", "trailing", "paper"]);
    let resolved = tab;
    if (tab === "trade") {
      resolved = payload?.action === "paper" ? "paper" : "trailing";
    }
    const nextTab = validTabs.has(resolved) ? resolved : "overview";
    this.state.activeTab = nextTab;
    this.state.tabPayload = payload ?? null;
    this.notify("navigate");

    if (nextTab === "market" || nextTab === "risk") {
      if (!this.state.flows) this.fetchFlows().catch(() => {});
      if (nextTab === "market" && !this.state.news) this.fetchNews().catch(() => {});
    }
  }

  registerQuoteIds(sourceKey, idArray) {
    if (!sourceKey) return;
    const cleaned = Array.isArray(idArray)
      ? [...new Set(idArray.map((x) => normalizeTwId(x)).filter(Boolean))]
      : [];
    const prev = this.registeredQuotes.get(sourceKey) || [];
    const changed =
      prev.length !== cleaned.length || prev.some((v, idx) => v !== cleaned[idx]);

    if (cleaned.length === 0) {
      this.registeredQuotes.delete(sourceKey);
    } else {
      this.registeredQuotes.set(sourceKey, cleaned);
    }

    if (changed && this.started && cleaned.some((id) => !this.state.twQuotes.has(id))) {
      this.fetchQuotes(cleaned).catch(() => this.notify("quotes"));
    }
  }

  getAllQuoteIds() {
    const set = new Set([...CORE_QUOTE_IDS, ...this.state.watchlist]);
    for (const ids of this.registeredQuotes.values()) {
      for (const id of ids) set.add(id);
    }
    return [...set];
  }

  getQuote(id) {
    const norm = normalizeTwId(id);
    return this.state.twQuotes.get(norm) || null;
  }

  getWatchlistNames() {
    return { ...this.watchlistNames };
  }

  toggleWatchlist(id, name = "") {
    const norm = normalizeTwId(id);
    if (!norm) return false;
    const list = [...this.state.watchlist];
    const idx = list.indexOf(norm);
    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.push(norm);
      added = true;
      if (name) {
        this.watchlistNames[norm] = name;
        try {
          localStorage.setItem(WATCHLIST_NAMES_KEY, JSON.stringify(this.watchlistNames));
        } catch {}
      }
    }
    this.state.watchlist = list;
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
    } catch {}
    this.notify("watchlist");
    if (added && !this.state.twQuotes.has(norm)) {
      this.fetchQuotes().catch(() => {});
    }
    return added;
  }

  setPositionAlerts(alerts) {
    const normalized = Array.isArray(alerts) ? alerts : [];
    const prevJson = JSON.stringify(this.state.positionAlerts);
    const nextJson = JSON.stringify(normalized);
    if (prevJson === nextJson) return;
    this.state.positionAlerts = normalized;
    this.notify("positionAlerts");
  }

  recomputeLiveRisk(nowDate = new Date()) {
    this.state.liveRisk = computeLiveRisk(
      this.state.riskBase,
      this.state.twQuotes,
      this.state.globalData,
      nowDate
    );
  }

  async fetchRiskBase(force = false) {
    const now = Date.now();
    if (!force && this.state.riskBase && now - this.lastRiskBaseAt < RISK_BASE_REFRESH_MS) {
      return this.state.riskBase;
    }
    try {
      const data = await fetchJson("/api/risk-base", 15_000);
      const date = normalizeDateStr(data?.latest_data_date ?? data?.latest?.date);
      const previous = normalizeDateStr(this.state.riskBase?.latest_data_date ?? this.state.riskBase?.latest?.date);
      if (date && toNum(data?.latest?.risk_score) !== null && (!previous || date >= previous)) {
        this.state.riskBase = data;
        this.lastRiskBaseAt = now;
        this.recomputeLiveRisk();
        this.notify("riskBase");
      }
      return data;
    } catch (err) {
      this.state.pollMeta.lastError = `風險模型讀取失敗：${err.message}`;
      this.notify("error");
      return null;
    }
  }

  async fetchQuotes(ids = this.getAllQuoteIds()) {
    if (ids.length === 0) return;
    const url = `/api/quotes?ids=${encodeURIComponent(ids.join(","))}`;
    const data = await fetchJson(url, 12_000);
    const items = parseQuotesPayload(data);
    for (const item of items) {
      const prev = this.state.twQuotes.get(item.id);
      // 絕不以「較舊交易日」或空報價覆蓋已取得的當日最新報價（避免 MIS 偶發逾時回退昨收造成數字亂跳）
      const isStaleRegression =
        prev &&
        prev.price !== null &&
        prev.date &&
        (!item.price || (item.date && item.date < prev.date));
      if (!isStaleRegression) {
        this.state.twQuotes.set(item.id, item);
      }
      if (item.name && item.name !== item.code) {
        this.watchlistNames[item.id] = item.name;
      }
    }
    this.recomputeLiveRisk();
    this.notify("quotes");
  }

  async fetchGlobal() {
    const data = await fetchJson("/api/global", 12_000);
    if (data && typeof data === "object") {
      this.state.globalData = data;
      this.recomputeLiveRisk();
    }
  }

  async fetchFutures() {
    const data = await fetchJson("/api/futures", 8_000);
    if (data?.quote) {
      this.state.futures = data.quote;
    }
  }

  fetchFlows(force = false) {
    return this.fetchAux("flows", force);
  }

  fetchNews(force = false) {
    return this.fetchAux("news", force);
  }

  fetchAux(key, force) {
    const cached = this.resourceCache.get(key) ?? { attempted: -Infinity, pending: null };
    if (cached.pending) return cached.pending;
    if (!force && Date.now() - cached.attempted < 300_000) return Promise.resolve(this.state[key]);
    cached.attempted = Date.now();
    cached.pending = fetchJson(`/api/${key}`).then(data => {
      if (!data || data.error) return this.state[key] ?? data;
      this.state[key] = data;
      this.notify(key);
      return data;
    }).catch(() => this.state[key]).finally(() => { cached.pending = null; });
    this.resourceCache.set(key, cached);
    return cached.pending;
  }

  async refreshNow({ includeRiskBase = true, includeAux = false } = {}) {
    if (includeRiskBase && this.state.activeTab === "risk") this.notify("riskHistoryRefresh");
    if (this.state.pollMeta.isFetching) return;
    this.state.pollMeta.isFetching = true;
    this.state.pollMeta.lastError = null;
    this.notify("fetching");

    try {
      const tasks = [
        this.fetchQuotes().catch((err) => {
          this.state.pollMeta.lastError = `台股報價更新失敗：${err.message}`;
        }),
        this.fetchGlobal().catch((err) => {
          if (!this.state.pollMeta.lastError) {
            this.state.pollMeta.lastError = `國際行情更新失敗：${err.message}`;
          }
        }),
        this.fetchFutures().catch(() => {})
      ];

      tasks.push(this.fetchRiskBase(includeRiskBase));
      if (includeAux || this.state.activeTab === "market") {
        tasks.push(this.fetchFlows(), this.fetchNews());
      }

      await Promise.allSettled(tasks);

      const now = new Date();
      const twOpen = isTaipeiTwMarketOpen(now);
      const usOpen = isTaipeiUsMarketOpen(now);
      const futuresOpen = isTaipeiFuturesMarketOpen(now);
      const anyOpen = twOpen || usOpen || futuresOpen;
      this.recomputeLiveRisk(now);

      this.state.pollMeta.lastUpdatedAt = now.toISOString();
      this.state.pollMeta.twOpen = twOpen;
      this.state.pollMeta.usOpen = usOpen;
      this.state.pollMeta.futuresOpen = futuresOpen;
      this.state.pollMeta.mode = anyOpen ? "market_open" : "market_closed";
      this.state.pollMeta.nextIntervalMs = anyOpen ? OPEN_POLL_MS : CLOSED_POLL_MS;
    } finally {
      this.state.pollMeta.isFetching = false;
      this.notify("refresh");
      this.scheduleNextPoll();
    }
  }

  clearPollTimer() {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  scheduleNextPoll() {
    this.clearPollTimer();
    if (typeof document !== "undefined" && document.hidden) {
      this.state.pollMeta.pausedReason = "background";
      this.notify("pollMeta");
      return;
    }

    const now = new Date();
    const twOpen = isTaipeiTwMarketOpen(now);
    const usOpen = isTaipeiUsMarketOpen(now);
    const futuresOpen = isTaipeiFuturesMarketOpen(now);
    const anyOpen = twOpen || usOpen || futuresOpen;
    const interval = anyOpen ? OPEN_POLL_MS : CLOSED_POLL_MS;

    this.state.pollMeta.pausedReason = null;
    this.state.pollMeta.twOpen = twOpen;
    this.state.pollMeta.usOpen = usOpen;
    this.state.pollMeta.futuresOpen = futuresOpen;
    this.state.pollMeta.mode = anyOpen ? "market_open" : "market_closed";
    this.state.pollMeta.nextIntervalMs = interval;

    this.pollTimer = setTimeout(() => {
      if (typeof document !== "undefined" && document.hidden) {
        this.state.pollMeta.pausedReason = "background";
        this.notify("pollMeta");
        return;
      }
      this.refreshNow({ includeRiskBase: false, includeAux: false });
    }, interval);
  }

  handleVisibilityChange() {
    if (typeof document === "undefined") return;
    if (document.hidden) {
      this.clearPollTimer();
      this.state.pollMeta.pausedReason = "background";
      this.notify("pollMeta");
      return;
    }

    this.state.pollMeta.pausedReason = null;
    const lastMs = this.state.pollMeta.lastUpdatedAt
      ? new Date(this.state.pollMeta.lastUpdatedAt).getTime()
      : 0;
    const elapsed = Date.now() - lastMs;

    if (!lastMs || elapsed > VISIBILITY_STALE_MS) {
      this.refreshNow({ includeRiskBase: false, includeAux: false });
    } else {
      this.scheduleNextPoll();
      this.notify("pollMeta");
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => this.handleVisibilityChange());
    }
    this.refreshNow({ includeRiskBase: true, includeAux: false });
  }
}

export const store = new TerminalStore();

if (typeof window !== "undefined") {
  window.TerminalStore = store;
}

export default store;
