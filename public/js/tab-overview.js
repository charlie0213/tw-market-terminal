import {
  extractGlobalQuote,
  probColor,
  renderGaugeSvg,
  riskColor,
  riskLevelLabel,
  toNum
} from "./risk-live.js";

const DIM_ORDER = [
  { key: "technical", fallbackLabel: "技術面" },
  { key: "chips", fallbackLabel: "外資與籌碼" },
  { key: "macro", fallbackLabel: "全球總經" },
  { key: "volatility", fallbackLabel: "市場波動與流動性" },
  { key: "breadth", fallbackLabel: "市場廣度" }
];

const PULSE_SPECS = [
  { key: "tse:t00", label: "加權指數", code: "TAIEX", market: "tw", tradable: false },
  { key: "otc:o00", label: "櫃買指數", code: "OTC", market: "tw", tradable: false },
  { key: "tse:2330", label: "台積電", code: "2330", market: "tw", tradable: true },
  { key: "tse:0050", label: "元大台灣50", code: "0050", market: "tw", tradable: true },
  { key: "TXF", label: "台指近月", code: "期貨", market: "fut", tradable: false },
  { key: "^GSPC", aliases: ["^GSPC", "GSPC", "SPX", "SP500"], label: "S&P 500", code: "SPX", market: "us", tradable: false },
  { key: "^IXIC", aliases: ["^IXIC", "IXIC", "NDX", "NASDAQ"], label: "Nasdaq", code: "IXIC", market: "us", tradable: false },
  { key: "^SOX", aliases: ["^SOX", "SOX", "PHLX"], label: "費城半導體", code: "SOX", market: "us", tradable: false },
  { key: "^VIX", aliases: ["^VIX", "VIX"], label: "恐慌指數 VIX", code: "VIX", market: "us", tradable: false, invertColor: true }
];

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtPrice(val, digits = 2) {
  const n = toNum(val);
  if (n === null) return "--";
  return n.toLocaleString("zh-TW", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function fmtPct(val) {
  const n = toNum(val);
  if (n === null) return "--";
  if (n > 0) return `▲ +${n.toFixed(2)}%`;
  if (n < 0) return `▼ −${Math.abs(n).toFixed(2)}%`;
  return `0.00%`;
}

function formatDeltaComponents(liveRisk) {
  if (!liveRisk || liveRisk.mode !== "live") return "";
  const c = liveRisk.components || {};
  const parts = [];
  if (c.taiex) parts.push(`大盤 ${c.taiex > 0 ? "+" : ""}${c.taiex.toFixed(1)}`);
  if (c.highDrop) parts.push(`高點回落 +${c.highDrop.toFixed(1)}`);
  if (c.tsmcDivergence) parts.push(`權值背離 +${c.tsmcDivergence}`);
  if (c.vix) parts.push(`VIX +${c.vix.toFixed(1)}`);
  return parts.length > 0 ? parts.join(" · ") : "盤中波動平穩（Δ 0.0）";
}

let activeThreshold = "dd_5pct";
let boundStore = null;
let containerEl = null;

function renderHorizonCols(riskBase) {
  const hp = riskBase?.close_horizon_forecast?.probabilities || {};
  const group = hp[activeThreshold] || {};
  const isFive = activeThreshold === "dd_5pct";
  const subLabel = isFive ? "回檔 ≥ 5%" : "回檔 ≥ 10%";

  return ["5d", "10d", "20d"]
    .map((hKey) => {
      const title = `第 ${parseInt(hKey, 10)} 個交易日收盤`;
      const cell = group[hKey];
      const prob = toNum(cell?.prob);
      const candidate = toNum(cell?.candidate_prob);
      if (prob === null) {
        return `
          <div class="horizon-col">
            <div class="horizon-title">${title}</div>
            <div class="horizon-val" style="color:#6b7280;">N/A</div>
            <div class="horizon-sub">${subLabel}（${cell ? "樣本不足" : "等候模型資料"}）</div>
          </div>
        `;
      }
      return `
        <div class="horizon-col">
          <div class="horizon-title">${title}</div>
          <div class="horizon-val" style="color:${probColor(prob)};">${(prob * 100).toFixed(1)}%</div>
          <div class="horizon-sub">${subLabel}（相對基準日收盤）${candidate === null ? "" : ` · 特徵模型 ${(candidate * 100).toFixed(1)}%`}</div>
        </div>
      `;
    })
    .join("");
}

function riskTransition(state) {
  const t = state.riskBase?.latest_alert_transition;
  const previous = toNum(t?.prev_risk_score);
  const current = toNum(t?.current_risk_score);
  if (previous === null || current === null || riskLevelLabel(previous) === riskLevelLabel(current)) return null;
  return { previous: riskLevelLabel(previous), current: riskLevelLabel(current) };
}

function renderAlertsSection(state) {
  const items = [];
  const trans = riskTransition(state);
  if (trans) {
    items.push({
      severity: "is-danger",
      text: `基準風險等級：${trans.previous} → ${trans.current}`,
      cta: "檢視風險 →",
      action: "risk",
      payload: null
    });
  }

  const posAlerts = Array.isArray(state.positionAlerts) ? state.positionAlerts : [];
  for (const alert of posAlerts) {
    const label =
      alert.message ||
      `持倉 ${alert.code || alert.symbol || "--"}${alert.name ? ` ${alert.name}` : ""} 距離停損僅剩 ${
        toNum(alert.distancePct) !== null ? `${toNum(alert.distancePct).toFixed(2)}%` : "< 2%"
      }`;
    items.push({
      severity: alert.severity === "danger" ? "is-danger" : "is-warn",
      text: label,
      cta: "前往交易 →",
      action: "trade",
      payload: { focusCode: alert.code || alert.symbol || alert.id || "" }
    });
  }

  if (items.length === 0) {
    return `
      <div class="alert-item is-ok">
        <span class="alert-text">目前無風險跨階變動或持倉接近停損（2% 內）警戒</span>
      </div>
    `;
  }

  return items
    .map(
      (item, idx) => `
      <button type="button" class="alert-item ${item.severity}" data-alert-idx="${idx}">
        <span class="alert-text">${escapeHtml(item.text)}</span>
        <span class="alert-arrow">${escapeHtml(item.cta)}</span>
      </button>
    `
    )
    .join("");
}

function resolvePulseItem(spec, state) {
  if (spec.market === "fut") {
    const f = state.futures || null;
    return {
      price: toNum(f?.price),
      changePct: toNum(f?.changePct),
      name: spec.label,
      date: f?.date || null,
      status: f ? `${f.session}｜${f.time}` : null
    };
  }
  if (spec.market === "tw") {
    const q = state.twQuotes?.get(spec.key) || null;
    return {
      price: toNum(q?.price),
      changePct: toNum(q?.changePct),
      name: q?.name || spec.label,
      date: q?.date || null,
      status: q?.status || null
    };
  }
  const g = extractGlobalQuote(state.globalData, spec.aliases || [spec.key]);
  const price = toNum(g?.price ?? g?.last ?? g?.close);
  let changePct = toNum(g?.changePct ?? g?.change_pct ?? g?.pct ?? g?.changePercent);
  const prev = toNum(g?.prevClose ?? g?.prev_close ?? g?.previousClose);
  if (changePct === null && price !== null && prev !== null && prev > 0) {
    changePct = ((price - prev) / prev) * 100;
  }
  return {
    price,
    changePct,
    name: spec.label,
    date: null,
    status: null
  };
}

const prevPulsePrices = new Map();

function renderPulseGrid(state) {
  return PULSE_SPECS.map((spec) => {
    const { price, changePct, name, date, status } = resolvePulseItem(spec, state);
    const digits = 2;
    const codeLabel = spec.market === "fut" && status
      ? status
      : spec.key === "otc:o00" && date && status && status.includes("官方最近收盤")
      ? `${date.slice(5).replace("-", "/")} 收盤`
      : spec.code;
    let colorClass = "c-muted";
    if (changePct !== null && changePct !== 0) {
      if (spec.invertColor) {
        colorClass = changePct > 0 ? "c-amber" : "c-down";
      } else {
        colorClass = changePct > 0 ? "c-up" : "c-down";
      }
    }

    let tickClass = "";
    const prevP = prevPulsePrices.get(spec.key);
    if (price !== null && prevP !== undefined && price !== prevP) {
      tickClass = price > prevP ? " tick-up num-roll" : " tick-down num-roll";
    }
    if (price !== null) prevPulsePrices.set(spec.key, price);

    return `
      <div class="pulse-card" role="button" tabindex="0"
        data-pulse-key="${escapeHtml(spec.key)}"
        data-pulse-market="${spec.market}"
        data-pulse-code="${escapeHtml(spec.code)}"
        data-pulse-name="${escapeHtml(name)}">
        <div class="pulse-top">
          <span class="pulse-name">${escapeHtml(name)}</span>
          <span class="pulse-code">${escapeHtml(codeLabel)}</span>
        </div>
        <div class="pulse-price${tickClass}">${fmtPrice(price, digits)}</div>
        <div class="pulse-bottom">
          <span class="pulse-chg ${colorClass}">${fmtPct(changePct)}</span>
          ${
            spec.tradable
              ? `<button type="button" class="pulse-trade-btn"
                  data-trade-symbol="${escapeHtml(spec.key)}"
                  data-trade-code="${escapeHtml(spec.code)}"
                  data-trade-name="${escapeHtml(name)}"
                  data-trade-price="${price ?? ""}">交易</button>`
              : ""
          }
        </div>
      </div>
    `;
  }).join("");
}

const DIM_ADVICE = {
  volatility: "盤面震盪放大，留意單日急殺與洗盤掃損",
  technical: "短中期乖離或動能偏緊，慎防追高拉回",
  chips: "法人籌碼或融資水位偏緊，留意權值股賣壓",
  macro: "美股波動（VIX／費半）與匯率壓力偏高，留意隔夜跳空",
  breadth: "漲跌過度集中在少數權值股，留意結構背離與補跌"
};

function renderRiskFocusBox(score, subRisks) {
  if (score === null) {
    return "";
  }
  let stance = "";
  let badge = "";
  if (score <= 20) {
    badge = "偏多正常操作";
    stance = "整體風險處於歷史低檔，盤面相對平穩，可依既有策略正常布局與持有。";
  } else if (score <= 40) {
    badge = "結構健康";
    stance = "風險水位偏低，維持紀律抱股與正常停損設定即可，無須過度防守。";
  } else if (score <= 60) {
    badge = "中性偏謹慎";
    stance = "局部開始出現震盪或過熱訊號，建議避免追高與過度開槓桿，分批操作較穩妥。";
  } else if (score < 75) {
    badge = "建議偏防守";
    stance = "已進入高風險警戒區，建議控管持股部位、收緊移動停損並審慎加碼；若突破 75 分可考慮適度降曝險。";
  } else if (score <= 80) {
    badge = "減碼警戒線";
    stance = "已觸及 75 分高警戒門檻，建議主動降低總曝險、嚴守停損紀律，暫緩重壓新倉。";
  } else {
    badge = "高度防禦";
    stance = "市場處於極端風險區，優先守住本金與下檔控制，等待波動收斂再評估重新進場。";
  }

  const ranked = DIM_ORDER
    .map(({ key, fallbackLabel }) => {
      const entry = subRisks[key];
      const val = toNum(entry && typeof entry === "object" ? entry.score : entry);
      return { key, label: (entry && entry.label) || fallbackLabel, val };
    })
    .filter((x) => x.val !== null && x.val >= 60)
    .sort((a, b) => b.val - a.val)
    .slice(0, 2);

  const driverLine = ranked.length
    ? `主要壓力來源：${ranked.map((x) => `${x.label}（${Math.round(x.val)} 分，${DIM_ADVICE[x.key] || "留意風險升溫"}）`).join("；")}。`
    : "五大風險維度目前皆在 60 分以下，暫無單一突出壓力源。";

  return `
    <div class="risk-focus-box" aria-label="目前該注意的方向">
      <div class="risk-focus-head">
        <span class="risk-focus-title">目前該注意的方向</span>
        <span class="risk-focus-badge">${escapeHtml(badge)}</span>
      </div>
      <div class="risk-focus-text">${escapeHtml(stance)}</div>
      <div class="risk-focus-drivers">${escapeHtml(driverLine)}</div>
    </div>
  `;
}

export function render(state, rootEl) {
  if (!rootEl) return;
  containerEl = rootEl;

  const riskBase = state.riskBase;
  const liveRisk = state.liveRisk || {};
  const score = toNum(liveRisk.score);
  const baseScore = toNum(liveRisk.baseScore);
  const delta = toNum(liveRisk.delta) ?? 0;
  const color = riskColor(score);

  const isLive = liveRisk.mode === "live";
  const modePillClass = isLive ? "pill pill-live" : liveRisk.mode === "post_close" ? "pill pill-ok" : "pill";
  const modePillText = isLive
    ? `${liveRisk.modeLabel}（基準 ${baseScore !== null ? baseScore.toFixed(1) : "--"} ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}）`
    : liveRisk.mode === "post_close"
      ? "盤後確認"
      : "資料載入中…";

  const subRaw = riskBase?.sub_risk_scores || {};
  const dimHtml = DIM_ORDER.map(({ key, fallbackLabel }) => {
    const entry = subRaw[key];
    const val = entry && typeof entry === "object" ? toNum(entry.score) : toNum(entry);
    const lbl = (entry && entry.label) || fallbackLabel;
    const clamped = val === null ? 0 : Math.max(0, Math.min(100, val));
    return `
      <div class="dim-item">
        <div class="dim-row">
          <span class="dim-name">${escapeHtml(lbl)}</span>
          <span class="dim-score">${val === null ? "N/A" : Math.round(val)}</span>
        </div>
        <div class="thin-track">
          <div class="thin-fill" style="width:${clamped.toFixed(1)}%;background:${riskColor(val)};"></div>
        </div>
      </div>
    `;
  }).join("");

  const alertPayloadList = [];
  if (riskTransition(state)) {
    alertPayloadList.push({ action: "risk", payload: null });
  }
  const posAlerts = Array.isArray(state.positionAlerts) ? state.positionAlerts : [];
  for (const a of posAlerts) {
    alertPayloadList.push({
      action: "trade",
      payload: { focusCode: a.code || a.symbol || a.id || "" }
    });
  }

  rootEl.innerHTML = `
    <section class="card hero-card" aria-label="動態風險總覽主卡">
      <div class="hero-top">
        <div class="hero-left">
          <div class="hero-label-row">
            <span class="hero-label">台股綜合風險指數</span>
            <span class="${modePillClass}">${escapeHtml(modePillText)}</span>
          </div>
          <div class="hero-score-row">
            <span class="hero-score" style="color:${color};">${score === null ? "--" : score.toFixed(1)}</span>
            <span class="hero-score-denom" style="color:${color};">/ 100</span>
          </div>
          <div class="hero-level-row">
            <span class="hero-level" style="color:${color};">${escapeHtml(liveRisk.level || "載入中…")}</span>
          </div>
          ${
            isLive
              ? `<div class="hero-delta-note">試算拆解：${escapeHtml(formatDeltaComponents(liveRisk))}</div>`
              : ""
          }
          <div class="hero-delta-note">模型基準日 ${escapeHtml(liveRisk.baseDate || "—")}${liveRisk.basisBehind ? " · 基準早於現貨行情" : ""}</div>
        </div>
        <div class="hero-gauge-wrap" aria-label="風險指針儀表">
          ${renderGaugeSvg(score)}
        </div>
      </div>

      ${renderRiskFocusBox(score, subRisks)}

      <div class="divider"></div>

      <div class="dim-list">
        ${dimHtml}
      </div>

      <div class="divider"></div>

      <div class="horizon-header">
        <span style="font-size:0.8rem;color:var(--muted);">指定交易日收盤下跌機率</span>
        <div class="seg-toggle" role="group" aria-label="回檔門檻切換">
          <button type="button" class="seg-btn ${activeThreshold === "dd_5pct" ? "active" : ""}" data-ov-th="dd_5pct">回檔 ≥ 5%</button>
          <button type="button" class="seg-btn ${activeThreshold === "dd_10pct" ? "active" : ""}" data-ov-th="dd_10pct">回檔 ≥ 10%</button>
        </div>
      </div>
      <div class="horizon-grid">
        ${renderHorizonCols(riskBase)}
      </div>

      <div class="hero-footnote">
        <span>機率基準日 ${escapeHtml(riskBase?.close_horizon_forecast?.as_of || "--")}｜歷史發生率估計</span>
        <span>僅供風險研究參考，非投資建議</span>
      </div>
    </section>

    <section class="card" aria-label="重點警示區">
      <div class="card-head">
        <div>
          <h2 class="card-title">重點警示</h2>
          <div class="card-sub">跨階風險變動與持倉停損警戒（點擊直接跳轉）</div>
        </div>
      </div>
      <div class="alert-list">
        ${renderAlertsSection(state)}
      </div>
    </section>

    <section class="card" aria-label="台美關鍵 8 大行情速覽">
      <div class="card-head">
        <div>
          <h2 class="card-title">台美關鍵行情速覽</h2>
          <div class="card-sub">點擊卡片檢視市場詳情，或點「交易」直接帶入模擬下單</div>
        </div>
        <button type="button" class="btn btn-sm" id="ov-go-market">完整市場 →</button>
      </div>
      <div class="market-pulse-grid">
        ${renderPulseGrid(state)}
      </div>
    </section>
  `;

  // 綁定互動事件
  rootEl.querySelectorAll("[data-ov-th]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeThreshold = btn.dataset.ovTh === "dd_10pct" ? "dd_10pct" : "dd_5pct";
      if (boundStore) render(boundStore.state, containerEl);
    });
  });

  rootEl.querySelectorAll("[data-alert-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.alertIdx);
      const target = alertPayloadList[idx];
      if (target && boundStore) {
        boundStore.navigateTo(target.action, target.payload);
      }
    });
  });

  rootEl.querySelectorAll(".pulse-trade-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!boundStore) return;
      boundStore.navigateTo("trade", {
        symbol: btn.dataset.tradeSymbol,
        code: btn.dataset.tradeCode,
        name: btn.dataset.tradeName,
        price: toNum(btn.dataset.tradePrice)
      });
    });
  });

  rootEl.querySelectorAll(".pulse-card").forEach((card) => {
    const go = () => {
      if (!boundStore) return;
      boundStore.navigateTo("market", {
        symbol: card.dataset.pulseKey,
        code: card.dataset.pulseCode,
        name: card.dataset.pulseName,
        market: card.dataset.pulseMarket
      });
    };
    card.addEventListener("click", go);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        go();
      }
    });
  });

  const goMarketBtn = rootEl.querySelector("#ov-go-market");
  if (goMarketBtn) {
    goMarketBtn.addEventListener("click", () => boundStore?.navigateTo("market"));
  }
}

export function mount(rootEl, store) {
  boundStore = store;
  containerEl = rootEl;
  render(store.state, rootEl);
}

export default { mount, render };
