// 盤中即時風險微調引擎 + 共用風險儀表元件（純函式，支援瀏覽器與 Node 單元測試）
import { isLatestUsSessionQuote, isTaipeiTwMarketOpen } from "./market-clock.js";
export { isTaipeiTwMarketOpen, isTaipeiUsMarketOpen, isTaipeiFuturesMarketOpen } from "./market-clock.js";

const riskLevels = [
  [20, "極低風險", "#4FA876"], [40, "低風險", "#9EB068"],
  [60, "中性偏謹慎", "#D4A24F"], [80, "高風險警戒", "#D9854B"],
  [Infinity, "極端風險", "#E0615A"]
];
const riskBand = score => riskLevels.find(([ceiling]) => toNum(score) !== null && Number(score) <= ceiling);

export function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function riskColor(score) {
  return riskBand(score)?.[2] ?? "#A89E91";
}

export function probColor(prob) {
  const p = toNum(prob);
  if (p === null) return "#8C857C";
  const pct = p * 100;
  if (pct < 10) return "#9EB068";
  if (pct < 20) return "#D4A24F";
  if (pct < 40) return "#D9854B";
  return "#E0615A";
}

export function riskLevelLabel(score) {
  return riskBand(score)?.[1] ?? "資料未就緒";
}

export function getTaipeiParts(nowDate = new Date()) {
  const d = nowDate instanceof Date ? nowDate : new Date(nowDate);
  if (Number.isNaN(d.getTime())) {
    return { weekday: 0, hour: 0, minute: 0, second: 0, dateStr: "", timeStr: "--:--:--" };
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(d)) {
    parts[p.type] = p.value;
  }
  const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute) || 0;
  const second = Number(parts.second) || 0;
  return {
    weekday: wdMap[parts.weekday] ?? 0,
    hour,
    minute,
    second,
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`
  };
}

export function formatTaipeiTime(nowDate = new Date()) {
  return getTaipeiParts(nowDate).timeStr;
}

export function normalizeDateStr(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  if (/^\d{4}\/\d{2}\/\d{2}/.test(s)) return s.slice(0, 10).replace(/\//g, "-");
  return null;
}

function getFromMapOrObj(mapLike, key) {
  if (!mapLike) return null;
  if (mapLike instanceof Map) {
    return mapLike.get(key) ?? null;
  }
  if (typeof mapLike === "object") {
    return mapLike[key] ?? null;
  }
  return null;
}

function resolveChangePct(quote) {
  if (!quote || typeof quote !== "object") return null;
  const direct = toNum(quote.changePct ?? quote.change_pct ?? quote.pct ?? quote.changePercent);
  if (direct !== null) return direct;
  const price = toNum(quote.price ?? quote.last ?? quote.close ?? quote.z);
  const prevClose = toNum(quote.prevClose ?? quote.prev_close ?? quote.y ?? quote.previousClose);
  if (price !== null && prevClose !== null && prevClose > 0) {
    return ((price - prevClose) / prevClose) * 100;
  }
  return null;
}

export function extractGlobalQuote(globalData, aliases) {
  if (!globalData || typeof globalData !== "object") return null;
  const aliasSet = new Set(aliases.map((a) => String(a).toUpperCase()));

  const matchItem = (item) => {
    if (!item || typeof item !== "object") return false;
    const candidates = [item.symbol, item.id, item.code, item.ticker, item.key]
      .filter(Boolean)
      .map((x) => String(x).toUpperCase());
    return candidates.some((c) => aliasSet.has(c));
  };

  if (Array.isArray(globalData)) {
    return globalData.find(matchItem) || null;
  }

  const arrays = [
    globalData.items,
    globalData.quotes,
    globalData.indices,
    globalData.us,
    globalData.data,
    globalData.markets
  ];
  for (const arr of arrays) {
    if (Array.isArray(arr)) {
      const found = arr.find(matchItem);
      if (found) return found;
    }
  }

  const objects = [globalData.bySymbol, globalData.quotes, globalData.indices, globalData.data, globalData];
  for (const obj of objects) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    for (const [k, v] of Object.entries(obj)) {
      if (aliasSet.has(String(k).toUpperCase()) && v && typeof v === "object") {
        return v;
      }
    }
  }
  return null;
}

/**
 * 盤中即時風險微調引擎（純函式）
 * @param {object|null} riskBase - 來自 /api/risk-base 的盤後風險模型基準
 * @param {Map|object|null} twQuotesMap - 台股即時報價 Map（含 tse:t00、tse:2330 等）
 * @param {object|null} globalData - 來自 /api/global 的美股與 VIX 資料
 * @param {Date|string|number} [nowDate] - 當前時間（測試可注入）
 */
export function computeLiveRisk(riskBase, twQuotesMap, globalData, nowDate = new Date()) {
  const baseScore = toNum(riskBase?.latest?.risk_score);
  const baseDate = normalizeDateStr(riskBase?.latest_data_date ?? riskBase?.latest?.date);

  if (baseScore === null) {
    return {
      score: null,
      baseScore: null,
      delta: 0,
      mode: "unavailable",
      modeLabel: "資料未就緒",
      level: "資料未就緒",
      color: riskColor(null),
      baseDate,
      quoteDate: null,
      twMarketOpen: isTaipeiTwMarketOpen(nowDate),
      components: {
        taiex: 0,
        highDrop: 0,
        tsmcDivergence: 0,
        vix: 0
      }
    };
  }

  const twMarketOpen = isTaipeiTwMarketOpen(nowDate);
  const taiexQuote = getFromMapOrObj(twQuotesMap, "tse:t00") || getFromMapOrObj(twQuotesMap, "t00");
  const tsmcQuote = getFromMapOrObj(twQuotesMap, "tse:2330") || getFromMapOrObj(twQuotesMap, "2330");
  const vixQuote = extractGlobalQuote(globalData, ["^VIX", "VIX", "CBOE:VIX"]);

  const taiexPrice = toNum(taiexQuote?.price ?? taiexQuote?.last ?? taiexQuote?.close ?? taiexQuote?.z);
  const taiexHigh = toNum(taiexQuote?.high ?? taiexQuote?.h);
  const taiexDailyPct = resolveChangePct(taiexQuote);
  const tsmcChangePct = resolveChangePct(tsmcQuote);
  const vixChangePct = resolveChangePct(vixQuote);
  const quoteDate = normalizeDateStr(taiexQuote?.date ?? taiexQuote?.tradeDate ?? taiexQuote?.d);

  const baseClose = toNum(riskBase?.latest?.taiex_close);
  const today = getTaipeiParts(nowDate).dateStr;
  const basisBehind = Boolean(baseDate && quoteDate && quoteDate > baseDate && quoteDate <= today);
  const useTaiex = basisBehind && taiexPrice > 0 && baseClose > 0;
  const sameQuoteDay = quoteDate === normalizeDateStr(tsmcQuote?.date ?? tsmcQuote?.tradeDate ?? tsmcQuote?.d);
  const nowMs = new Date(nowDate).getTime();
  const vixMs = Date.parse(vixQuote?.updatedAt ?? vixQuote?.marketTime);
  const useVix = Boolean(baseDate && vixMs > Date.parse(`${baseDate}T13:30:00+08:00`) &&
    isLatestUsSessionQuote(vixMs, nowMs) && vixChangePct !== null);

  if (!useTaiex && !useVix) {
    const postScore = clamp(Math.round(baseScore * 10) / 10, 0, 100);
    return {
      score: postScore,
      baseScore,
      delta: 0,
      mode: "post_close",
      modeLabel: "盤後確認",
      level: riskLevelLabel(postScore),
      color: riskColor(postScore),
      baseDate,
      quoteDate,
      basisBehind,
      twMarketOpen,
      components: {
        taiex: 0,
        highDrop: 0,
        tsmcDivergence: 0,
        vix: 0
      }
    };
  }

  // 1. 大盤漲跌幅貢獻：clamp(-taiexChangePct * 4.5, -10, +14)
  const taiexChangePct = useTaiex ? (taiexPrice / baseClose - 1) * 100 : 0;
  const taiexContrib = useTaiex && taiexChangePct !== 0 ? clamp(-taiexChangePct * 4.5, -10, 14) : 0;

  // 2. 盤中自高點回落壓力：highDropPct > 1% 時額外 +min(5, (highDropPct - 1) * 2.5)
  let highDropContrib = 0;
  let highDropPct = 0;
  if (useTaiex && taiexHigh > 0 && taiexPrice < taiexHigh) {
    highDropPct = ((taiexHigh - taiexPrice) / taiexHigh) * 100;
    if (highDropPct > 1) {
      highDropContrib = Math.min(5, (highDropPct - 1) * 2.5);
    }
  }

  // 3. 權值背離（台積電相對大盤弱勢）：tsmcPct - taiexPct < -1.5% 加 +2
  const tsmcDivergence =
    useTaiex && sameQuoteDay && taiexDailyPct !== null && tsmcChangePct !== null &&
    tsmcChangePct - taiexDailyPct < -1.5 ? 2 : 0;

  // 4. VIX 急升：當日漲幅 > 6% 加 +min(4, (vixPct - 6) * 0.4)
  const vixContrib =
    useVix && vixChangePct > 6
      ? Math.min(4, (vixChangePct - 6) * 0.4)
      : 0;

  const rawDelta = taiexContrib + highDropContrib + tsmcDivergence + vixContrib;
  const delta = clamp(Math.round(rawDelta * 10) / 10, -15, 20);
  const score = clamp(Math.round((baseScore + delta) * 10) / 10, 0, 100);

  return {
    score,
    baseScore,
    delta,
    mode: "live",
    modeLabel: twMarketOpen && useTaiex && quoteDate === today ? "盤中試算" :
      useVix ? "盤後試算（含 VIX）" : "盤後試算",
    level: riskLevelLabel(score),
    color: riskColor(score),
    baseDate,
    quoteDate,
    basisBehind,
    twMarketOpen,
    components: {
      taiex: Math.round(taiexContrib * 10) / 10,
      highDrop: Math.round(highDropContrib * 10) / 10,
      highDropPct: Math.round(highDropPct * 100) / 100,
      tsmcDivergence,
      vix: Math.round(vixContrib * 10) / 10
    }
  };
}

// ==================== 純 SVG 半圓五段指針儀表板 ====================
function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad)
  };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(startDeg - endDeg) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const GAUGE_ARCS = [
  { color: "#22c55e", start: 180, end: 144 },
  { color: "#84cc16", start: 144, end: 108 },
  { color: "#eab308", start: 108, end: 72 },
  { color: "#f97316", start: 72, end: 36 },
  { color: "#ef4444", start: 36, end: 0 }
].map((seg) => ({
  color: seg.color,
  d: describeArc(100, 102, 78, seg.start, seg.end)
}));

export function renderGaugeSvg(score) {
  const s = toNum(score);
  const clamped = s === null ? 0 : clamp(s, 0, 100);
  const angle = (-90 + (clamped / 100) * 180).toFixed(1);

  const paths = GAUGE_ARCS.map(
    (seg) => `<path d="${seg.d}" fill="none" stroke="${seg.color}" stroke-width="14" stroke-linecap="butt" />`
  ).join("");

  return `
    <svg class="hero-gauge-svg" viewBox="0 0 200 116" role="img" aria-label="半圓五段風險儀表">
      ${paths}
      <g transform="rotate(${angle} 100 102)" style="transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);">
        <line x1="100" y1="102" x2="100" y2="30" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" />
      </g>
      <circle cx="100" cy="102" r="6" fill="#ffffff" />
    </svg>
  `;
}
