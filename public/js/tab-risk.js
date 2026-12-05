import { probColor, riskColor, toNum } from "./risk-live.js";

const AVAIL_LABELS = {
  tw_close_t: "T日收盤",
  us_prev_close_before_tw_t: "美股前日",
  tw_post_close_t: "T日盤後"
};

const STRAT_LABELS = {
  Buy_and_Hold: "Buy & Hold（大盤買進持有）",
  MA60_Hedge: "MA60 均線避險",
  AI_Risk_Radar: "AI 滯後降倉（Hysteresis ≥75/≤50）",
  AI_MA60_Hybrid: "AI + MA60 混合避險"
};

const DEFAULT_LIMITATIONS = [
  "綜合風險分數與回檔機率皆為歷史統計模型之推估，無法保證未來市場走勢，僅供部位控管與風險研究參考。",
  "籌碼資料於盤後更新。試算以收盤模型為基準，納入較新的加權指數、同日權值股相對強弱及有時間戳記的 VIX。",
  "遇突發地緣政治、系統性流動性事件或制度變革時，歷史相關性可能失效，仍須搭配嚴格停損紀律。"
];

function isFiniteNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let rootEl = null;
let initialized = false;
let historyChartInstance = null;
let lastRenderedDataKey = null;
let activeHorizonThreshold = "dd_5pct";
let activeRiskMode = "smooth5";
let cachedRiskBase = null;
let cachedChartSeries = null;

function buildShellHtml() {
  return `
    <details class="terminal-details" aria-label="如何看懂這張風險雷達">
      <summary>
        <span>如何看懂這張風險雷達？ <span class="summary-hint">（點擊展開白話說明）</span></span>
        <span class="details-chevron">▼</span>
      </summary>
      <div class="details-body">
        <div class="guide-grid">
          <div class="guide-box">
            <h3>綜合風險分數 vs. 回檔機率有什麼差別？</h3>
            <ul>
              <li><strong>綜合風險分數（0–100）</strong>：把目前的市場緊張程度和過去歷史相比。分數越高（例如 75 以上）代表市場風險訊號越密集，類似「氣象警戒燈號」。</li>
              <li><strong>第 5 / 10 / 20 個交易日收盤下跌機率</strong>：各自比較指定日期的收盤與基準日收盤，估計跌幅達 5% 或 10% 的機率。</li>
              <li><strong>怎麼一起看</strong>：先看綜合分數掌握目前警戒水位，再看 5 / 10 / 20 日機率評估短線震盪風險，用來輔助控管持股比例或現金部位。</li>
            </ul>
          </div>
          <div class="guide-box">
            <h3>五個風險維度各自代表什麼？</h3>
            <ul>
              <li><strong>技術面</strong>：大盤相對季線／半年線的乖離、短中期漲跌幅與強弱指標，看市場是否過熱或轉弱。</li>
              <li><strong>外資與籌碼</strong>：三大法人現貨買賣超、整體融資餘額變化與外資台指期未平倉部位，看籌碼是否鬆動。</li>
              <li><strong>全球總經</strong>：美國恐慌指數（VIX）、費城半導體、美元與美債殖利率變化，看外部環境壓力。</li>
              <li><strong>市場波動與流動性</strong>：近 20 日波動放大程度、下跌波動與成交量異常，看盤面是否進入恐慌震盪。</li>
              <li><strong>市場廣度</strong>：權值股（台積電）與整體大盤的強弱背離與量能集中度，看漲勢是否過度集中在少數個股。</li>
            </ul>
          </div>
        </div>
      </div>
    </details>

    <section class="card" aria-label="主動式 ETF 深度戰情室">
      <div class="card-head">
        <div>
          <h2 class="card-title hero-label" style="margin:0;">主動式 ETF 深度戰情室</h2>
          <div class="card-sub" id="rk-etf-asof">精選 11 檔主動式 ETF（台灣共約 47 檔，完整清單可於「市場」搜尋「主動」）｜即時報價、近 20 日績效與相對大盤強弱</div>
        </div>
        <span class="pill" id="rk-etf-badge">即時連線</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
        <div class="seg-toggle" role="group" aria-label="主動式 ETF 分類">
          <button type="button" class="seg-btn" data-rk-page="-1">上一頁</button>
          <span id="rk-etf-page" aria-live="polite"></span>
          <button type="button" class="seg-btn" data-rk-page="1">下一頁</button>
        </div>
        <div class="seg-toggle" role="group" aria-label="主動式 ETF 排序">
          <button type="button" class="seg-btn active" data-rk-sort="pct">今日漲跌</button>
          <button type="button" class="seg-btn" data-rk-sort="ret20">近20日</button>
          <button type="button" class="seg-btn" data-rk-sort="alpha">vs大盤</button>
          <button type="button" class="seg-btn" data-rk-sort="vol">成交量</button>
        </div>
      </div>
      <div id="rk-etf-live-list"></div>
      <div style="margin-top:18px;">
        <div class="card-head" style="margin-bottom:8px;">
          <div>
            <h3 class="card-title" style="font-size:16px;margin:0;">主動式 ETF 成分股與加減碼追蹤</h3>
            <div class="card-sub" id="rk-holdings-meta">點選各家主動式 ETF 查看官方最新前 15 大成分股與日變動（點成分股看 K 線）</div>
          </div>
        </div>
        <div class="sub-tabs" id="rk-holdings-tabs" style="margin-bottom:10px;">
          <button type="button" class="sub-tab-btn active" data-rk-hfund="00981A">00981A 統一</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00980A">00980A 野村優選</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00982A">00982A 群益強棒</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00984A">00984A 安聯高息</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00985A">00985A 野村50</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00991A">00991A 復華50</button>
          <button type="button" class="sub-tab-btn" data-rk-hfund="00992A">00992A 群益科技</button>
        </div>
        <div id="rk-holdings-body">
          <div class="empty-state">載入成分股明細中…</div>
        </div>
      </div>
      <details class="terminal-details" style="margin-top:12px;background:var(--bg-elevated);box-shadow:none;" aria-label="00981A 官方揭露明細">
        <summary style="padding:10px 14px;font-size:14px;">
          <span>00981A 統一台股增長：投信官方揭露與申贖推估明細</span>
          <span class="details-chevron">▼</span>
        </summary>
        <div class="details-body" style="padding:0 14px 14px;">
          <div id="rk-etf-container">
            <div class="empty-state">載入 00981A 快照中…</div>
          </div>
        </div>
      </details>
    </section>

    <section class="card" aria-label="台股法人籌碼焦點">
      <div class="card-head">
        <div>
          <h2 class="card-title">台股法人籌碼焦點（三大法人＋Top 10）</h2>
          <div class="card-sub" id="rk-flows-date">證交所每日官方三大法人買賣超金額與個股排行（點標的看 K 線）</div>
        </div>
      </div>
      <div id="rk-flows-summary" class="kpi-strip" style="margin-bottom:14px;"></div>
      <div class="sub-tabs" id="rk-flow-top-tabs" style="margin-bottom:10px;">
        <button type="button" class="sub-tab-btn active" data-rk-flowtop="foreignBuy">外資買超 Top 10</button>
        <button type="button" class="sub-tab-btn" data-rk-flowtop="foreignSell">外資賣超 Top 10</button>
        <button type="button" class="sub-tab-btn" data-rk-flowtop="trustBuy">投信買超 Top 10</button>
        <button type="button" class="sub-tab-btn" data-rk-flowtop="trustSell">投信賣超 Top 10</button>
      </div>
      <div id="rk-flows-top-table">
        <div class="empty-state">載入法人買賣超排行中…</div>
      </div>
    </section>

    <section class="card" aria-label="台股結構體檢">
      <div class="card-head">
        <div>
          <h2 class="card-title" id="rk-structure-title">台股結構體檢</h2>
          <div class="card-sub">聚焦高點回撤與主要壓力來源（完整 5/10/20 日回檔機率與即時風險儀表請見「總覽」）</div>
        </div>
      </div>
      <div class="kpi-strip" id="rk-structure-grid"></div>
    </section>

    <details class="terminal-details" id="rk-history-details" aria-label="近三年大盤與風險分數走勢">
      <summary>
        <span>近 3 年 TAIEX vs. 歷史綜合風險分數走勢圖 <span class="summary-hint">（展開檢視歷史回檔區間與 5 日平滑）</span></span>
        <span class="details-chevron">▼</span>
      </summary>
      <div class="details-body">
        <div class="card-head" style="margin-bottom:10px;">
          <div class="card-sub">左軸：TAIEX 收盤價｜右軸：0–100 風險分數（虛線為 75 分策略減碼門檻，紅底為歷史回檔 ≥10% 事件）</div>
          <div class="chart-controls">
            <div class="seg-toggle" role="group" aria-label="風險分數顯示模式">
              <button type="button" class="seg-btn active" id="rk-btn-smooth5">5日平滑</button>
              <button type="button" class="seg-btn" id="rk-btn-raw">原始日線</button>
            </div>
            <span class="legend-item"><span class="legend-dot" style="background:#C2A383;"></span>TAIEX</span>
            <span class="legend-item"><span class="legend-dot" style="background:#D4A24F;"></span><span id="rk-legend-risk">風險分數（5日平滑）</span></span>
          </div>
        </div>
        <div class="chart-wrap" id="rk-chart-wrap">
          <canvas id="rk-history-chart"></canvas>
        </div>
        <div class="empty-state" id="rk-chart-empty" style="display:none;"></div>
      </div>
    </details>

    <details class="terminal-details" aria-label="進階模型驗證">
      <summary>
        <span>進階模型驗證與使用限制 <span class="summary-hint">（PR-AUC / Brier、前十大因子貢獻、消融表、T+1 策略回測）</span></span>
        <span class="details-chevron">▼</span>
      </summary>
      <div class="details-body">
        <div style="margin-bottom:14px;">
          <div class="card-title" style="color:var(--gold);margin-bottom:6px;">使用提醒與限制說明</div>
          <ul class="limitations-list" id="rk-limitations-list">
            <li>載入說明中…</li>
          </ul>
        </div>
        <div class="adv-meta-strip">
          <span>模型版本：<strong id="rk-adv-ver">--</strong></span>
          <span>訓練截止：<strong id="rk-adv-train-end">--</strong></span>
          <span>校準方式：<strong id="rk-adv-cal">--</strong></span>
          <span>OOS PR-AUC：<strong id="rk-adv-prauc">--</strong></span>
          <span>Brier Score：<strong id="rk-adv-brier">--</strong></span>
          <span>事件捕獲：<strong id="rk-adv-events">--</strong></span>
        </div>

        <div class="adv-section">
          <div class="card-head">
            <div>
              <h3 class="card-title">最新前十大特徵貢獻（Logit 敏感度）</h3>
              <div class="card-sub">紅字正向推升風險｜綠字負向緩解風險</div>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>特徵代碼</th>
                  <th>可用時點</th>
                  <th class="num">貢獻值</th>
                </tr>
              </thead>
              <tbody id="rk-contrib-tbody">
                <tr><td colspan="3" class="c-muted">載入中…</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="adv-section">
          <div class="card-head">
            <div>
              <h3 class="card-title">2018-09 後期貨完整區間特徵消融對照表</h3>
              <div class="card-sub">檢驗籌碼與期貨因子於零缺值區間的真實樣本外貢獻</div>
            </div>
            <span class="pill" id="rk-ablation-badge">載入中</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>特徵組</th>
                  <th>模型</th>
                  <th class="num">PR-AUC</th>
                  <th class="num">Brier</th>
                  <th class="num">BSS</th>
                  <th class="num">Precision</th>
                  <th class="num">事件捕獲</th>
                  <th class="num">誤報天數</th>
                  <th class="num">亮燈率</th>
                </tr>
              </thead>
              <tbody id="rk-ablation-tbody">
                <tr><td colspan="9" class="c-muted">載入中…</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="adv-section">
          <div class="card-head">
            <div>
              <h3 class="card-title">策略樣本外回測對照（T+1 開盤價換倉｜單邊 20 bps）</h3>
              <div class="card-sub">含 3 日平滑＋雙門檻滯後（Hysteresis ≥75 / ≤50）與 AI+MA60 混合對照</div>
            </div>
            <span class="pill" id="rk-strategy-basis">T+1_open</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>策略名稱</th>
                  <th class="num">年化報酬 (CAGR)</th>
                  <th class="num">最大回撤 (MDD)</th>
                  <th class="num">Sharpe</th>
                  <th class="num">平均曝險</th>
                  <th class="num">總換手率</th>
                </tr>
              </thead>
              <tbody id="rk-strategy-tbody">
                <tr><td colspan="6" class="c-muted">載入中…</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </details>

    <div class="footer-line">
      <span>Taiwan Market Risk Radar｜台股風險模型觀察模組</span>
      <span id="rk-footer-gen">基準資料日期：--</span>
    </div>
  `;
}

function renderHorizonProbs(d) {
  if (!rootEl) return;
  const hp = d?.close_horizon_forecast?.probabilities || {};
  const group = hp[activeHorizonThreshold] || {};
  const isFive = activeHorizonThreshold === "dd_5pct";
  const subLabel = isFive ? "回檔 ≥ 5% 機率" : "回檔 ≥ 10% 機率";

  ["5d", "10d", "20d"].forEach((hKey) => {
    const valEl = rootEl.querySelector(`#rk-prob-${hKey}`);
    const subEl = rootEl.querySelector(`#rk-prob-sub-${hKey}`);
    if (!valEl || !subEl) return;
    const cell = group[hKey];
    const prob = toNum(cell?.prob);
    if (prob === null) {
      valEl.textContent = "N/A";
      valEl.style.color = "#6b7280";
      subEl.textContent = `${subLabel}（樣本不足）`;
    } else {
      valEl.textContent = `${(prob * 100).toFixed(1)}%`;
      valEl.style.color = probColor(prob);
      subEl.textContent = subLabel;
    }
  });

  const btn5 = rootEl.querySelector("#rk-btn-th5");
  const btn10 = rootEl.querySelector("#rk-btn-th10");
  if (btn5) btn5.classList.toggle("active", isFive);
  if (btn10) btn10.classList.toggle("active", !isFive);
}

function renderGenericBlock(data) {
  if (data === null || data === undefined) {
    return '<div class="c-muted" style="font-size:0.78rem;">暫無明細資料</div>';
  }
  if (Array.isArray(data)) {
    if (data.length === 0) return '<div class="c-muted" style="font-size:0.78rem;">當日尚無推估異動項目</div>';
    return `<ul class="etf-list">${data
      .slice(0, 6)
      .map((item) => {
        if (item && typeof item === "object") {
          const name = item.name || item.stock_name || item.code || "";
          const code = item.code || item.symbol || "";
          const lbl = code && name && code !== name ? `${code} ${name}` : name || code || JSON.stringify(item);
          return `<li>${escapeHtml(lbl)}</li>`;
        }
        return `<li>${escapeHtml(String(item))}</li>`;
      })
      .join("")}</ul>`;
  }
  if (typeof data === "object") {
    const entries = Object.entries(data).filter(([, v]) => v !== null && v !== undefined && v !== "");
    if (entries.length === 0) return '<div class="c-muted" style="font-size:0.78rem;">暫無明細資料</div>';
    return `<div class="kv-grid">${entries
      .slice(0, 8)
      .map(
        ([k, v]) => `
        <div class="kv-item">
          <span class="kv-key">${escapeHtml(k)}</span>
          <span class="kv-val">${escapeHtml(
            typeof v === "number" ? v.toLocaleString("zh-TW", { maximumFractionDigits: 2 }) : String(v)
          )}</span>
        </div>
      `
      )
      .join("")}</div>`;
  }
  return `<div style="font-size:0.8rem;">${escapeHtml(String(data))}</div>`;
}

function renderActiveEtf(d) {
  const container = rootEl.querySelector("#rk-etf-container");
  const badge = rootEl.querySelector("#rk-etf-badge");
  const asOfEl = rootEl.querySelector("#rk-etf-asof");
  if (!container || !badge || !asOfEl) return;

  const etf = d?.active_etf_integration;
  if (!etf || etf.available !== true) {
    badge.textContent = "降級／未連線";
    badge.className = "pill pill-warn";
    asOfEl.textContent = "目前僅以公開指數與波動／籌碼指標運行";
    container.innerHTML = `<div class="empty-state">${escapeHtml(
      etf?.note || etf?.error || "尚未連結 00981A 主動式 ETF 資料。"
    )}</div>`;
    return;
  }

  const funds = Array.isArray(etf.funds) ? etf.funds : [];
  const primary = funds.find((f) => f && f.code === "00981A") || funds[0] || null;
  const code = primary?.code || "00981A";
  const name = primary?.name ? ` ${primary.name}` : "";
  const asOf = etf.as_of_date || null;
  const baseDate = d?.latest_data_date || null;
  const isStale = Boolean(asOf && baseDate && asOf < baseDate);
  badge.textContent = isStale ? `舊資料 ${asOf}` : `已連線 ${code}`;
  badge.className = isStale ? "pill pill-warn" : "pill pill-ok";
  asOfEl.textContent = `${code}${name}｜持股快照日：${asOf || "--"}${
    isStale ? `（落後風險基準日 ${baseDate}，揭露尚未更新，請勿當成最新持股異動）` : ""
  }`;

  const official = primary?.official_disclosure || etf.official_disclosure || null;
  const estimated = primary?.estimated_moves || etf.estimated_moves || [];

  container.innerHTML = `
    <div class="etf-box">
      <div class="etf-box-head">
        <span>① 投信官方揭露</span>
        <span class="tag">Official</span>
      </div>
      ${renderGenericBlock(official)}
    </div>
    <div class="etf-box">
      <div class="etf-box-head">
        <span>② 扣除申贖推估異動</span>
        <span class="tag">Estimated</span>
      </div>
      ${renderGenericBlock(estimated)}
    </div>
    ${
      etf.attribution_rule
        ? `<div style="font-size:0.72rem;color:var(--subtle);margin-top:8px;">${escapeHtml(etf.attribution_rule)}</div>`
        : ""
    }
  `;
}

function renderLimitations(d) {
  const listEl = rootEl.querySelector("#rk-limitations-list");
  if (!listEl) return;
  const items = Array.isArray(d?.limitations) && d.limitations.length > 0 ? d.limitations : DEFAULT_LIMITATIONS;
  listEl.innerHTML = items.map((line) => `<li>${escapeHtml(line)}</li>`).join("");
}

function renderAdvancedTables(d) {
  const latest = d?.latest || {};
  const dm = d?.daily_metrics || {};
  const em = d?.event_metrics || {};
  const prAuc = toNum(dm.pr_auc);
  const brier = toNum(dm.brier_score);
  const naiveBrier = toNum(dm.naive_brier_score);

  const setText = (sel, txt) => {
    const el = rootEl.querySelector(sel);
    if (el) el.textContent = txt;
  };

  setText("#rk-adv-ver", d?.model_version || "--");
  setText("#rk-adv-train-end", d?.final_model_train_end_date || "--");
  setText(
    "#rk-adv-cal",
    `${latest.calibration_note || "--"}${latest.percentile_reference_source ? `（${latest.percentile_reference_source}）` : ""}`
  );
  setText("#rk-adv-prauc", prAuc === null ? "--" : prAuc.toFixed(4));
  setText(
    "#rk-adv-brier",
    brier === null ? "--" : `${brier.toFixed(4)}${naiveBrier === null ? "" : `（基準 ${naiveBrier.toFixed(4)}）`}`
  );
  setText(
    "#rk-adv-events",
    em.caught_events !== undefined && em.total_events !== undefined
      ? `${em.caught_events} / ${em.total_events} 次`
      : "--"
  );
  setText(
    "#rk-footer-gen",
    `基準資料日：${d?.latest_data_date || "--"}${d?.generated_at ? `｜產出時間：${d.generated_at}` : ""}`
  );

  // 1. 前十大特徵貢獻
  const contribBody = rootEl.querySelector("#rk-contrib-tbody");
  if (contribBody) {
    const contribs =
      d?.feature_contributions && typeof d.feature_contributions === "object"
        ? Object.entries(d.feature_contributions)
            .map(([k, v]) => [k, toNum(v)])
            .filter(([, v]) => v !== null)
            .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
            .slice(0, 10)
        : [];
    const avail = d?.data_quality?.feature_availability || {};
    if (contribs.length === 0) {
      contribBody.innerHTML = '<tr><td colspan="3" class="c-muted">尚無特徵貢獻資料</td></tr>';
    } else {
      contribBody.innerHTML = contribs
        .map(([k, v]) => {
          const cls = v > 0 ? "c-red" : v < 0 ? "c-green" : "c-muted";
          const sign = v > 0 ? "+" : "";
          const tag = AVAIL_LABELS[avail[k]] || avail[k] || "--";
          return `
            <tr>
              <td><code>${escapeHtml(k)}</code></td>
              <td><span class="tag">${escapeHtml(tag)}</span></td>
              <td class="num num-strong ${cls}">${sign}${v.toFixed(4)}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  // 2. 2018-09 後消融表
  const ablBody = rootEl.querySelector("#rk-ablation-tbody");
  const ablBadge = rootEl.querySelector("#rk-ablation-badge");
  if (ablBody && ablBadge) {
    const clean = d?.clean_futures_subsample_201809;
    const isClean = Array.isArray(clean?.rows) && clean.rows.length > 0;
    const rows = isClean ? clean.rows : Array.isArray(d?.ablation_study?.rows) ? d.ablation_study.rows : [];
    const best = isClean ? clean.best_config : d?.ablation_study?.best_config;

    if (rows.length === 0) {
      ablBody.innerHTML = '<tr><td colspan="9" class="c-muted">尚無特徵消融對照資料</td></tr>';
      ablBadge.textContent = "無資料";
    } else {
      ablBadge.textContent = isClean
        ? `期貨缺值率 ${((toNum(clean.futures_z60_missing_ratio) ?? 0) * 100).toFixed(1)}%`
        : "全區間消融";
      ablBody.innerHTML = rows
        .map((r) => {
          const isBest = best && r.feature_set === best.feature_set && r.model_type === best.model_type;
          const p = toNum(r.pr_auc);
          const b = toNum(r.brier_score);
          const bss = toNum(r.brier_skill_score);
          const prec = toNum(r.precision);
          const cap = toNum(r.event_capture_rate);
          const alertRate = toNum(r.oos_alert_rate);
          return `
            <tr class="${isBest ? "highlight-row" : ""}">
              <td><code>${escapeHtml(r.feature_set)}</code>${
                isBest ? ' <span class="tag" style="color:var(--risk-high);border-color:rgba(249,115,22,0.4);">最佳</span>' : ""
              }</td>
              <td>${escapeHtml(r.model_type)}</td>
              <td class="num num-strong">${p === null ? "--" : p.toFixed(4)}</td>
              <td class="num">${b === null ? "--" : b.toFixed(4)}</td>
              <td class="num ${bss !== null && bss >= 0 ? "c-green" : "c-muted"}">${bss === null ? "--" : bss.toFixed(4)}</td>
              <td class="num">${prec === null ? "--" : `${(prec * 100).toFixed(1)}%`}</td>
              <td class="num">${cap === null ? "--" : `${(cap * 100).toFixed(1)}%`}</td>
              <td class="num">${r.false_alert_days ?? "--"}</td>
              <td class="num">${alertRate === null ? "--" : `${(alertRate * 100).toFixed(1)}%`}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  // 3. T+1 開盤價策略表
  const stratBody = rootEl.querySelector("#rk-strategy-tbody");
  const stratPill = rootEl.querySelector("#rk-strategy-basis");
  if (stratBody) {
    const cmp =
      d?.strategy_comparison && typeof d.strategy_comparison === "object"
        ? Object.entries(d.strategy_comparison)
        : [];
    if (cmp.length === 0) {
      stratBody.innerHTML = '<tr><td colspan="6" class="c-muted">尚無策略回測資料</td></tr>';
    } else {
      const firstBasis = cmp[0][1]?.execution_price_basis;
      if (firstBasis && stratPill) stratPill.textContent = firstBasis;
      stratBody.innerHTML = cmp
        .map(([k, v]) => {
          const cagr = toNum(v?.cagr_pct);
          const mdd = toNum(v?.max_drawdown_pct);
          const sharpe = toNum(v?.sharpe);
          const exp = toNum(v?.avg_exposure_pct);
          const turn = toNum(v?.total_turnover);
          return `
            <tr>
              <td>${escapeHtml(STRAT_LABELS[k] || k)}</td>
              <td class="num num-strong ${cagr !== null && cagr >= 0 ? "c-red" : "c-green"}">${
                cagr === null ? "--" : `${cagr >= 0 ? "+" : ""}${cagr.toFixed(2)}%`
              }</td>
              <td class="num c-green">${mdd === null ? "--" : `${mdd.toFixed(2)}%`}</td>
              <td class="num num-strong">${sharpe === null ? "--" : sharpe.toFixed(2)}</td>
              <td class="num">${exp === null ? "--" : `${exp.toFixed(1)}%`}</td>
              <td class="num">${turn === null ? "--" : turn.toFixed(1)}</td>
            </tr>
          `;
        })
        .join("");
    }
  }
}

function applyChartMode(mode) {
  activeRiskMode = mode === "raw" ? "raw" : "smooth5";
  const isSmooth = activeRiskMode === "smooth5";
  const btnSmooth = rootEl?.querySelector("#rk-btn-smooth5");
  const btnRaw = rootEl?.querySelector("#rk-btn-raw");
  const legendEl = rootEl?.querySelector("#rk-legend-risk");
  if (btnSmooth) btnSmooth.classList.toggle("active", isSmooth);
  if (btnRaw) btnRaw.classList.toggle("active", !isSmooth);
  if (legendEl) legendEl.textContent = isSmooth ? "風險分數（5日平滑）" : "風險分數（原始日線）";

  if (historyChartInstance && cachedChartSeries) {
    const ds = historyChartInstance.data.datasets[1];
    ds.data = isSmooth ? cachedChartSeries.riskSmooth5Data : cachedChartSeries.riskRawData;
    ds.label = isSmooth ? "綜合風險分數（5日平滑）" : "綜合風險分數（原始日線）";
    ds.borderWidth = isSmooth ? 1.9 : 1.4;
    historyChartInstance.update();
  }
}

function renderHistoryChart(d) {
  const wrap = rootEl.querySelector("#rk-chart-wrap");
  const emptyEl = rootEl.querySelector("#rk-chart-empty");
  const canvas = rootEl.querySelector("#rk-history-chart");
  if (!wrap || !emptyEl || !canvas) return;

  const series = Array.isArray(d?.history_series) ? d.history_series : [];
  if (series.length < 2 || typeof window.Chart === "undefined") {
    wrap.style.display = "none";
    emptyEl.style.display = "block";
    emptyEl.textContent =
      series.length < 2
        ? "尚無足夠歷史序列資料，請稍後重試。"
        : "Chart.js 尚未載入完成，無法繪製雙軸歷史圖表。";
    return;
  }

  wrap.style.display = "block";
  emptyEl.style.display = "none";

  const labels = series.map((pt) => pt.date);
  const firstDate = labels[0];
  const endDate = labels[labels.length - 1];
  const taiexData = series.map((pt) => toNum(pt.taiex_close));
  const riskRawData = series.map((pt) => toNum(pt.risk_score));
  const riskSmooth5Data = riskRawData.map((_, idx) => {
    const start = Math.max(0, idx - 4);
    let sum = 0;
    let cnt = 0;
    for (let j = start; j <= idx; j++) {
      if (isFiniteNum(riskRawData[j])) {
        sum += riskRawData[j];
        cnt += 1;
      }
    }
    return cnt > 0 ? Number((sum / cnt).toFixed(1)) : null;
  });
  const probData = series.map((pt) => toNum(pt.event_probability));
  const liveTailFlags = series.map((pt) => Boolean(pt.is_live_tail));
  cachedChartSeries = { riskRawData, riskSmooth5Data };

  const rawRanges = Array.isArray(d?.event_metrics?.event_ranges) ? d.event_metrics.event_ranges : [];
  const visibleRanges = [];
  for (const rng of rawRanges) {
    if (!Array.isArray(rng) || rng.length < 2) continue;
    const [startStr, endStr] = rng;
    if (!startStr || !endStr || endStr < firstDate || startStr > endDate) continue;
    let startIdx = labels.findIndex((dt) => dt >= startStr);
    let endIdx = -1;
    for (let i = labels.length - 1; i >= 0; i--) {
      if (labels[i] <= endStr) {
        endIdx = i;
        break;
      }
    }
    if (startIdx === -1) startIdx = 0;
    if (endIdx === -1) endIdx = labels.length - 1;
    if (startIdx <= endIdx) {
      visibleRanges.push({ startIdx, endIdx, label: startStr.slice(0, 7) });
    }
  }

  const darkOverlayPlugin = {
    id: "rkDarkOverlayPlugin",
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales.x || !scales.yRisk) return;
      const { top, bottom, left, right } = chartArea;

      ctx.save();
      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'Noto Sans TC', sans-serif";
      let lastLabelRight = -Infinity;

      visibleRanges.forEach((zone) => {
        const x1 = scales.x.getPixelForValue(zone.startIdx);
        const x2 = scales.x.getPixelForValue(zone.endIdx);
        const clampedX1 = Math.max(left, Math.min(right, x1));
        const clampedX2 = Math.max(left, Math.min(right, Math.max(x2, x1 + 4)));
        const width = Math.max(clampedX2 - clampedX1, 4);

        ctx.fillStyle = "rgba(224, 97, 90, 0.10)";
        ctx.fillRect(clampedX1, top, width, bottom - top);

        ctx.strokeStyle = "rgba(224, 97, 90, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(clampedX1, top);
        ctx.lineTo(clampedX1, bottom);
        ctx.stroke();

        // 上方獨立防重疊事件年月標籤
        const textW = ctx.measureText(zone.label).width;
        const pillW = textW + 10;
        const pillH = 16;
        let pillX = Math.max(left, Math.min(clampedX1, right - pillW));
        if (pillX < lastLabelRight + 4) pillX = lastLabelRight + 4;
        if (pillX + pillW <= right + 2) {
          const pillY = Math.max(2, top - pillH - 6);
          ctx.fillStyle = "rgba(58, 34, 32, 0.9)";
          ctx.fillRect(pillX, pillY, pillW, pillH);

          ctx.fillStyle = "#E0615A";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(zone.label, pillX + 5, pillY + pillH / 2 + 0.5);
          lastLabelRight = pillX + pillW;
        }
      });

      // 左側 75 分高警戒線（強調金 #D4A24F）
      const y75 = scales.yRisk.getPixelForValue(75);
      if (y75 >= top && y75 <= bottom) {
        ctx.strokeStyle = "rgba(212, 162, 79, 0.45)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(left, y75);
        ctx.lineTo(right, y75);
        ctx.stroke();
        ctx.setLineDash([]);

        const refText = "策略減碼 75";
        const refW = ctx.measureText(refText).width + 10;
        const refH = 16;
        const refX = left + 6;
        const refY = Math.max(top + 2, y75 - refH - 3);
        ctx.fillStyle = "rgba(47, 41, 35, 0.92)";
        ctx.fillRect(refX, refY, refW, refH);
        ctx.fillStyle = "#D4A24F";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(refText, refX + 5, refY + refH / 2 + 0.5);
      }
      ctx.restore();
    }
  };

  if (historyChartInstance) {
    historyChartInstance.destroy();
    historyChartInstance = null;
  }

  const isSmooth = activeRiskMode === "smooth5";
  const ctx = canvas.getContext("2d");
  const riskGrad = ctx.createLinearGradient(0, 28, 0, canvas.clientHeight || 260);
  riskGrad.addColorStop(0, "rgba(212, 162, 79, 0.15)");
  riskGrad.addColorStop(1, "rgba(212, 162, 79, 0)");

  historyChartInstance = new window.Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "TAIEX 收盤價",
          data: taiexData,
          yAxisID: "yPrice",
          borderColor: "#C2A383",
          borderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: "#C2A383",
          tension: 0.15,
          spanGaps: true
        },
        {
          label: isSmooth ? "綜合風險分數（5日平滑）" : "綜合風險分數（原始日線）",
          data: isSmooth ? riskSmooth5Data : riskRawData,
          yAxisID: "yRisk",
          borderColor: "#D4A24F",
          backgroundColor: riskGrad,
          fill: true,
          borderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointHoverBackgroundColor: "#D4A24F",
          tension: 0.2,
          spanGaps: true,
          segment: {
            borderDash: (segCtx) => (liveTailFlags[segCtx.p1DataIndex] ? [4, 3] : undefined)
          }
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 28, right: 4, left: 0, bottom: 0 } },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(47, 41, 35, 0.96)",
          titleColor: "#EDE6DA",
          bodyColor: "#A89E91",
          borderColor: "rgba(194, 163, 131, 0.24)",
          borderWidth: 1,
          cornerRadius: 8,
          padding: 12,
          callbacks: {
            title(items) {
              if (!items || !items.length) return "";
              const idx = items[0].dataIndex;
              return `${labels[idx]}${liveTailFlags[idx] ? "（即時尾部）" : ""}`;
            },
            label(item) {
              const v = item.parsed.y;
              if (!isFiniteNum(v)) return `${item.dataset.label}：--`;
              if (item.dataset.yAxisID === "yPrice") {
                return `TAIEX 收盤：${v.toLocaleString("zh-TW", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
              }
              const tag = activeRiskMode === "smooth5" ? "5日平滑" : "原始日線";
              return `綜合風險分數（${tag}）：${v.toFixed(1)} / 100`;
            },
            afterBody(items) {
              if (!items || !items.length) return [];
              const idx = items[0].dataIndex;
              const lines = [];
              const otherVal = activeRiskMode === "smooth5" ? riskRawData[idx] : riskSmooth5Data[idx];
              const otherLbl = activeRiskMode === "smooth5" ? "當日原始風險分數" : "5日平滑風險分數";
              if (isFiniteNum(otherVal)) lines.push(`${otherLbl}：${otherVal.toFixed(1)} / 100`);
              const prob = probData[idx];
              if (prob !== null) lines.push(`20日回檔 ≥10% 校準機率：${(prob * 100).toFixed(1)}%`);
              return lines;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            maxTicksLimit: 7,
            color: "#A89E91",
            font: { size: 12 },
            callback(value) {
              const lbl = this.getLabelForValue(value);
              return typeof lbl === "string" ? lbl.slice(0, 7) : lbl;
            }
          },
          border: { display: false }
        },
        yPrice: {
          type: "linear",
          position: "left",
          grid: { color: "rgba(111, 98, 79, 0.2)" },
          ticks: {
            color: "#A89E91",
            font: { size: 12 },
            callback(v) {
              return Number(v).toLocaleString("zh-TW");
            }
          },
          border: { display: false }
        },
        yRisk: {
          type: "linear",
          position: "right",
          min: 0,
          max: 100,
          grid: { drawOnChartArea: false },
          ticks: { stepSize: 25, color: "#A89E91", font: { size: 12 } },
          border: { display: false }
        }
      }
    },
    plugins: [darkOverlayPlugin]
  });
}

function ensureShell(targetEl) {
  if (initialized && rootEl === targetEl) return;
  rootEl = targetEl;
  rootEl.innerHTML = buildShellHtml();
  initialized = true;

  const btnSmooth = rootEl.querySelector("#rk-btn-smooth5");
  const btnRaw = rootEl.querySelector("#rk-btn-raw");
  if (btnSmooth) btnSmooth.addEventListener("click", () => applyChartMode("smooth5"));
  if (btnRaw) btnRaw.addEventListener("click", () => applyChartMode("raw"));

  const btnTh5 = rootEl.querySelector("#rk-btn-th5");
  const btnTh10 = rootEl.querySelector("#rk-btn-th10");
  if (btnTh5) {
    btnTh5.addEventListener("click", () => {
      activeHorizonThreshold = "dd_5pct";
      if (cachedRiskBase) renderHorizonProbs(cachedRiskBase);
    });
  }
  if (btnTh10) {
    btnTh10.addEventListener("click", () => {
      activeHorizonThreshold = "dd_10pct";
      if (cachedRiskBase) renderHorizonProbs(cachedRiskBase);
    });
  }
}

const ETF_PAGE_SIZE = 15;
let activeEtfs = [];
let activeEtfPage = 0;
let etfCatalogStatus = "載入主動式 ETF 名錄…";
const pageEtfs = () => activeEtfs.slice(activeEtfPage * ETF_PAGE_SIZE, (activeEtfPage + 1) * ETF_PAGE_SIZE);
let etfCatalogRequest;

async function loadActiveEtfs() {
  const res = await fetch("/api/instruments?type=active_etf&limit=100");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data.results)) throw new Error("ETF 名錄無效");
  activeEtfs = data.results.map(row => ({...row, id: `${row.market}:${row.symbol}`}));
  etfCatalogStatus = "主動式 ETF 名錄目前沒有資料";
  updateEtfPage();
}

function updateEtfPage() {
  if (boundRiskStore?.state?.activeTab === "risk") {
    boundRiskStore.registerQuoteIds("risk-active-etfs", pageEtfs().map(x => x.id));
    prefetchActiveEtfHistory();
  }
  renderActiveEtfLiveList(boundRiskStore?.state);
}

let boundRiskStore = null;
let activeEtfSort = "pct";
let activeFlowTopTab = "foreignBuy";
const etfMetricsCache = new Map(); // id -> { ret5, ret20, dd60 }
const etfHistoryPending = new Set();
const etfHistoryFailed = new Set();
let etfHistoryJobs = 0;

function prefetchActiveEtfHistory(retry = true) {
  if (retry) for (const {id} of pageEtfs()) etfHistoryFailed.delete(id);
  for (const {id} of pageEtfs()) {
    if (etfHistoryJobs >= 3) break;
    if (etfMetricsCache.has(id) || etfHistoryPending.has(id) || etfHistoryFailed.has(id)) continue;
    etfHistoryPending.add(id);
    etfHistoryJobs++;
    fetch(`/api/history?id=${encodeURIComponent(id)}&range=6mo`)
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        if (!Array.isArray(data.rows)) throw new Error("歷史行情格式無效");
        const rows = data.rows.filter(row => toNum(row.close) > 0).sort((a, b) => a.date.localeCompare(b.date));
        const last = Number(rows.at(-1)?.close);
        const start = Number(rows.at(-21)?.close);
        const peak = rows.length >= 60 ? Math.max(...rows.slice(-60).map(row => Number(row.high ?? row.close))) : 0;
        etfMetricsCache.set(id, {
          ret20: start > 0 ? (last / start - 1) * 100 : null,
          dd60: peak > 0 ? (last / peak - 1) * 100 : null
        });
      })
      .catch(() => etfHistoryFailed.add(id))
      .finally(() => {
        etfHistoryPending.delete(id);
        etfHistoryJobs--;
        if (boundRiskStore?.state?.activeTab === "risk") {
          prefetchActiveEtfHistory(false);
          renderActiveEtfLiveList(boundRiskStore.state);
        }
      });
  }
}

function fmtSignedPct(val, withArrow = false) {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  if (val > 0) return withArrow ? `▲ +${val.toFixed(2)}%` : `+${val.toFixed(2)}%`;
  if (val < 0) return withArrow ? `▼ −${Math.abs(val).toFixed(2)}%` : `−${Math.abs(val).toFixed(2)}%`;
  return "0.00%";
}

function renderActiveEtfLiveList(state) {
  const listEl = rootEl?.querySelector("#rk-etf-live-list");
  if (!listEl) return;
  const pageCount = Math.ceil(activeEtfs.length / ETF_PAGE_SIZE);
  rootEl.querySelector("#rk-etf-page").textContent = pageCount ? `${activeEtfPage + 1} / ${pageCount} 頁 · 共 ${activeEtfs.length} 檔` : "";
  rootEl.querySelector('[data-rk-page="-1"]').disabled = activeEtfPage === 0;
  rootEl.querySelector('[data-rk-page="1"]').disabled = activeEtfPage + 1 >= pageCount;
  if (!pageCount) { listEl.textContent = etfCatalogStatus; return; }
  const quotes = state?.twQuotes;
  const taiexPct = toNum(quotes?.get("tse:t00")?.changePct);

  const enriched = pageEtfs()
    .map((item) => {
      const q = quotes?.get(item.id.toLowerCase()) || quotes?.get(item.id) || null;
      const price = toNum(q?.price);
      const pct = toNum(q?.changePct);
      const vol = toNum(q?.volume);
      const alpha = pct !== null && taiexPct !== null ? pct - taiexPct : null;
      const hist = etfMetricsCache.get(item.id) || null;
      return {
        ...item,
        price,
        pct,
        vol,
        alpha,
        quoteReady: q !== null,
        historyStatus: hist ? "交易日不足" : etfHistoryFailed.has(item.id) ? "暫時無法取得" : "載入中",
        ret20: hist?.ret20 ?? null,
        dd60: hist?.dd60 ?? null
      };
    });

  const sortNum = (v) => (v === null || v === undefined ? -Infinity : v);
  enriched.sort((a, b) => {
    if (activeEtfSort === "ret20") return sortNum(b.ret20) - sortNum(a.ret20);
    if (activeEtfSort === "alpha") return sortNum(b.alpha) - sortNum(a.alpha);
    if (activeEtfSort === "vol") return sortNum(b.vol) - sortNum(a.vol);
    return sortNum(b.pct) - sortNum(a.pct);
  });

  const rows = enriched.map((item) => {
    const pctCls = item.pct === null || item.pct === 0 ? "c-muted" : item.pct > 0 ? "c-up" : "c-down";
    const alphaCls = item.alpha === null || item.alpha === 0 ? "c-muted" : item.alpha > 0 ? "c-up" : "c-down";
    const ret20Cls = item.ret20 === null || item.ret20 === 0 ? "c-muted" : item.ret20 > 0 ? "c-up" : "c-down";

    return `
      <tr style="cursor:pointer;" data-rk-etf-id="${escapeHtml(item.id)}" data-rk-etf-symbol="${escapeHtml(item.symbol)}" data-rk-etf-name="${escapeHtml(item.name)}">
        <td>
          <strong>${escapeHtml(item.name)}</strong>
          <div class="c-muted num" style="font-size:12px;">${escapeHtml(item.symbol)} · 距 60 日高點 ${item.dd60 !== null ? `${item.dd60.toFixed(1)}%` : item.historyStatus}</div>
        </td>
        <td class="num" style="text-align:right;font-weight:500;">${item.price === null ? (item.quoteReady ? "暫無報價" : "載入中") : item.price.toFixed(2)}</td>
        <td class="num ${pctCls}" style="text-align:right;">
          <div>${fmtSignedPct(item.pct, true)}</div>
          <div class="${alphaCls}" style="font-size:12px;">vs大盤 ${fmtSignedPct(item.alpha, false)}</div>
        </td>
        <td class="num ${ret20Cls}" style="text-align:right;">${item.ret20 === null ? item.historyStatus : fmtSignedPct(item.ret20, false)}</td>
        <td style="text-align:right;">
          <button type="button" class="btn btn-sm" data-rk-trail-symbol="${escapeHtml(item.symbol)}" data-rk-trail-market="${escapeHtml(item.market)}" data-rk-trail-name="${escapeHtml(item.name)}" data-rk-trail-price="${item.price ?? ""}">停利</button>
        </td>
      </tr>
    `;
  }).join("");

  listEl.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>主動式 ETF</th>
            <th class="num" style="text-align:right;">現價</th>
            <th class="num" style="text-align:right;">今日 / vs大盤</th>
            <th class="num" style="text-align:right;">近20日</th>
            <th style="text-align:right;">操作</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderFlowsPanel(state) {
  const sumEl = rootEl?.querySelector("#rk-flows-summary");
  const tableEl = rootEl?.querySelector("#rk-flows-top-table");
  const dateEl = rootEl?.querySelector("#rk-flows-date");
  if (!sumEl || !tableEl) return;

  const fl = state?.flows;
  if (!fl) {
    sumEl.innerHTML = "";
    tableEl.innerHTML = '<div class="empty-state">載入法人籌碼資料中…</div>';
    return;
  }

  if (dateEl && fl.date) {
    dateEl.textContent = `證交所每日官方三大法人買賣超與個股排行｜資料日：${fl.date}（點標的看 K 線）`;
  }

  const boxes = [
    { label: "外資及陸資", val: toNum(fl.foreign) },
    { label: "投信", val: toNum(fl.trust) },
    { label: "自營商", val: toNum(fl.dealer) },
    { label: "三大法人合計", val: toNum(fl.total ?? fl.totalNet) }
  ];

  sumEl.innerHTML = boxes
    .map((b) => {
      const cls = b.val === null || b.val === 0 ? "c-muted" : b.val > 0 ? "c-up" : "c-down";
      const txt =
        b.val === null ? "--" : `${b.val > 0 ? "+" : "−"}${Math.abs(b.val).toFixed(2)} 億`;
      return `
        <div class="kpi-card">
          <div class="kpi-label">${b.label}</div>
          <div class="kpi-value ${cls}" style="font-size:1.35rem;">${txt}</div>
        </div>
      `;
    })
    .join("");

  const listMap = {
    foreignBuy: fl.foreignTopBuy || [],
    foreignSell: fl.foreignTopSell || [],
    trustBuy: fl.trustTopBuy || [],
    trustSell: fl.trustTopSell || []
  };
  const list = listMap[activeFlowTopTab] || [];

  if (!list.length) {
    tableEl.innerHTML = '<div class="empty-state">暫無個股買賣超排行資料</div>';
    return;
  }

  tableEl.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width:44px;">名次</th>
            <th>標的</th>
            <th class="num" style="text-align:right;">買賣超（張）</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (r, idx) => `
            <tr style="cursor:pointer;" data-rk-etf-id="tse:${escapeHtml(r.symbol)}" data-rk-etf-symbol="${escapeHtml(r.symbol)}" data-rk-etf-name="${escapeHtml(r.name)}">
              <td class="num c-muted">${idx + 1}</td>
              <td><strong>${escapeHtml(r.name)}</strong> <span class="c-muted num" style="font-size:12px;">${escapeHtml(r.symbol)}</span></td>
              <td class="num ${r.netLots > 0 ? "c-up" : "c-down"}" style="text-align:right;font-weight:500;">${r.netLots > 0 ? "+" : "−"}${Math.abs(r.netLots).toLocaleString("zh-TW")} 張</td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderStructureGrid(d) {
  const title = rootEl?.querySelector("#rk-structure-title");
  if (title) title.textContent = `台股結構體檢（基準日 ${d?.latest_data_date || "—"}）`;
  const el = rootEl?.querySelector("#rk-structure-grid");
  if (!el || !d) return;
  const dd60 = toNum(d?.latest?.current_dd_60d_pct);
  const subs = d?.sub_risk_scores || {};
  const sortedSubs = Object.values(subs)
    .filter((s) => s && toNum(s.score) !== null)
    .sort((a, b) => Number(b.score) - Number(a.score));
  const topStress = sortedSubs[0] || null;
  const chipsScore = toNum(subs?.chips?.score);
  const techScore = toNum(subs?.technical?.score);

  const cards = [
    {
      label: "大盤距 60 日高點",
      value: dd60 === null ? "--" : `${dd60.toFixed(2)}%`,
      sub: d?.latest_data_date ? `基準日 ${d.latest_data_date}` : "",
      color: dd60 !== null && dd60 <= -10 ? "var(--gold)" : "var(--text)"
    },
    {
      label: "當前最大壓力來源",
      value: topStress ? `${Math.round(Number(topStress.score))} 分` : "--",
      sub: topStress ? topStress.label : "--",
      color: topStress ? riskColor(topStress.score) : "var(--muted)"
    },
    {
      label: "外資與籌碼壓力",
      value: chipsScore === null ? "--" : `${Math.round(chipsScore)} / 100`,
      sub: chipsScore !== null ? (chipsScore >= 60 ? "籌碼偏緊" : "籌碼平穩") : "",
      color: riskColor(chipsScore)
    },
    {
      label: "技術面乖離壓力",
      value: techScore === null ? "--" : `${Math.round(techScore)} / 100`,
      sub: techScore !== null ? (techScore >= 60 ? "短線偏熱或震盪" : "位階中性") : "",
      color: riskColor(techScore)
    }
  ];

  el.innerHTML = cards
    .map(
      (c) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(c.label)}</div>
        <div class="kpi-value" style="color:${c.color};font-size:1.4rem;">${escapeHtml(c.value)}</div>
        <div class="kpi-sub">${escapeHtml(c.sub)}</div>
      </div>
    `
    )
    .join("");
}

export function render(state, targetEl, storeArg) {
  if (storeArg) boundRiskStore = storeArg;
  if (!targetEl) return;
  ensureShell(targetEl);
  renderActiveEtfLiveList(state);
  renderFlowsPanel(state);

  const d = state?.riskBase;
  if (!d) return;

  const dataKey = `${d.latest_data_date || ""}|${d.generated_at_utc || d.generated_at || ""}|${
    Array.isArray(d.history_series) ? d.history_series.length : 0
  }|${typeof window.Chart}`;

  cachedRiskBase = d;

  if (dataKey !== lastRenderedDataKey) {
    lastRenderedDataKey = dataKey;
    renderStructureGrid(d);
    renderActiveEtf(d);
    renderLimitations(d);
    renderAdvancedTables(d);
    const histDetails = rootEl.querySelector("#rk-history-details");
    if (histDetails?.open) {
      renderHistoryChart(d);
    }
  } else if (historyChartInstance && state.activeTab === "risk") {
    requestAnimationFrame(() => {
      try {
        historyChartInstance?.resize();
      } catch {}
    });
  }
}

export function mount(targetEl, store) {
  boundRiskStore = store;
  store?.subscribe?.((state, reason) => {
    if (state.activeTab === "risk" && ["navigate", "riskHistoryRefresh"].includes(reason)) updateEtfPage();
  });
  ensureShell(targetEl);
  if (!etfCatalogRequest) {
    etfCatalogRequest = loadActiveEtfs().catch(() => {
      etfCatalogStatus = "主動式 ETF 名錄暫時讀取失敗"; updateEtfPage();
      etfCatalogRequest = null;
    });
  }
  updateEtfPage();

  const histDetails = targetEl.querySelector("#rk-history-details");
  if (histDetails) {
    histDetails.addEventListener("toggle", () => {
      if (histDetails.open && cachedRiskBase) {
        if (!historyChartInstance) renderHistoryChart(cachedRiskBase);
        else requestAnimationFrame(() => { try { historyChartInstance?.resize(); } catch {} });
      }
    });
  }

  targetEl.addEventListener("click", (e) => {
    const pageButton = e.target.closest("[data-rk-page]");
    if (pageButton && !pageButton.disabled) {
      activeEtfPage += Number(pageButton.dataset.rkPage);
      updateEtfPage();
      return;
    }

    const sortBtn = e.target.closest("[data-rk-sort]");
    if (sortBtn) {
      activeEtfSort = sortBtn.dataset.rkSort || "pct";
      targetEl.querySelectorAll("[data-rk-sort]").forEach((b) => b.classList.toggle("active", b === sortBtn));
      renderActiveEtfLiveList(boundRiskStore?.state);
      return;
    }

    const hfundBtn = e.target.closest("[data-rk-hfund]");
    if (hfundBtn) {
      activeHoldingsFund = hfundBtn.dataset.rkHfund || "00981A";
      targetEl.querySelectorAll("[data-rk-hfund]").forEach((b) => b.classList.toggle("active", b === hfundBtn));
      loadAndRenderHoldings(activeHoldingsFund);
      return;
    }

    const flowBtn = e.target.closest("[data-rk-flowtop]");
    if (flowBtn) {
      activeFlowTopTab = flowBtn.dataset.rkFlowtop || "foreignBuy";
      targetEl.querySelectorAll("[data-rk-flowtop]").forEach((b) => b.classList.toggle("active", b === flowBtn));
      renderFlowsPanel(boundRiskStore?.state);
      return;
    }

    const trailBtn = e.target.closest("[data-rk-trail-symbol]");
    if (trailBtn && boundRiskStore) {
      e.stopPropagation();
      boundRiskStore.navigateTo("trailing", {
        action: "prefill",
        market: trailBtn.dataset.rkTrailMarket,
        symbol: trailBtn.dataset.rkTrailSymbol,
        name: trailBtn.dataset.rkTrailName,
        price: trailBtn.dataset.rkTrailPrice ? Number(trailBtn.dataset.rkTrailPrice) : null
      });
      return;
    }

    const row = e.target.closest("[data-rk-etf-id]");
    if (!row || !boundRiskStore) return;
    boundRiskStore.navigateTo("market", {
      subTab: "tw",
      id: row.dataset.rkEtfId,
      market: row.dataset.rkEtfId.split(":")[0],
      symbol: row.dataset.rkEtfSymbol,
      name: row.dataset.rkEtfName
    });
  });

  if (store && !store.state.flows) {
    store.fetchFlows?.().catch(() => {});
  }
  render(store.state, targetEl, store);
  loadAndRenderHoldings(activeHoldingsFund);
}

const HOLDINGS_STORE_KEY = "tw-etf-holdings-snapshots:v1";
const holdingsMemCache = new Map();
let activeHoldingsFund = "00981A";

function readHoldingsSnapshots() {
  try {
    return JSON.parse(localStorage.getItem(HOLDINGS_STORE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveHoldingsSnapshot(symbol, asOfDate, holdings) {
  if (!symbol || !asOfDate || !Array.isArray(holdings) || !holdings.length) return null;
  const all = readHoldingsSnapshots();
  const entry = all[symbol] || { prev: null, latest: null };
  if (entry.latest && entry.latest.asOfDate && entry.latest.asOfDate !== asOfDate) {
    entry.prev = entry.latest;
  }
  entry.latest = {
    asOfDate,
    map: Object.fromEntries(holdings.filter((h) => h.code).map((h) => [h.code, h.lots ?? 0]))
  };
  all[symbol] = entry;
  try {
    localStorage.setItem(HOLDINGS_STORE_KEY, JSON.stringify(all));
  } catch {}
  return entry.prev;
}

async function loadAndRenderHoldings(symbol) {
  const bodyEl = rootEl?.querySelector("#rk-holdings-body");
  const metaEl = rootEl?.querySelector("#rk-holdings-meta");
  if (!bodyEl) return;

  if (!holdingsMemCache.has(symbol)) {
    bodyEl.innerHTML = '<div class="empty-state">載入官方持股明細中…</div>';
    try {
      const res = await fetch(`/api/etf-holdings?symbol=${encodeURIComponent(symbol)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      holdingsMemCache.set(symbol, data);
    } catch (err) {
      bodyEl.innerHTML = `<div class="empty-state">無法取得 ${escapeHtml(symbol)} 持股明細（${escapeHtml(err?.message || "連線失敗")}）</div>`;
      return;
    }
  }

  const data = holdingsMemCache.get(symbol);
  if (symbol !== activeHoldingsFund) return;
  const list = Array.isArray(data?.holdings) ? data.holdings.slice(0, 15) : [];
  if (!list.length) {
    bodyEl.innerHTML = `<div class="empty-state">${escapeHtml(symbol)} 目前無公開持股明細。</div>`;
    return;
  }

  const prevSnap = saveHoldingsSnapshot(symbol, data.asOfDate, data.holdings);
  const prevMap = prevSnap?.map || null;

  if (metaEl) {
    metaEl.textContent = prevMap
      ? `${symbol} 官方揭露日：${data.asOfDate || "--"}｜對照前次快照 ${prevSnap.asOfDate} 自動計算加減碼張數（點標的看 K 線）`
      : `${symbol} 官方揭露日：${data.asOfDate || "--"}｜已儲存基準快照，下次交易日更新後將自動計算加減碼張數（點標的看 K 線）`;
  }

  const rows = list
    .map((h) => {
      let diffHtml = '<span class="c-muted">—</span>';
      if (prevMap && h.code && h.lots != null) {
        if (!(h.code in prevMap)) {
          diffHtml = '<span class="c-up" style="font-weight:500;">新進</span>';
        } else {
          const delta = h.lots - prevMap[h.code];
          if (delta > 0) diffHtml = `<span class="c-up" style="font-weight:500;">+${delta.toLocaleString("zh-TW")} 張</span>`;
          else if (delta < 0) diffHtml = `<span class="c-down" style="font-weight:500;">−${Math.abs(delta).toLocaleString("zh-TW")} 張</span>`;
          else diffHtml = '<span class="c-muted">持平</span>';
        }
      }
      const clickAttr = h.code
        ? `style="cursor:pointer;" data-rk-etf-id="tse:${escapeHtml(h.code)}" data-rk-etf-symbol="${escapeHtml(h.code)}" data-rk-etf-name="${escapeHtml(h.name)}"`
        : "";
      return `
        <tr ${clickAttr}>
          <td><strong>${escapeHtml(h.name)}</strong> <span class="c-muted num" style="font-size:12px;">${escapeHtml(h.code || "")}</span></td>
          <td class="num" style="text-align:right;">${h.weightPct != null ? `${h.weightPct.toFixed(2)}%` : "--"}</td>
          <td class="num" style="text-align:right;">${h.lots != null ? `${h.lots.toLocaleString("zh-TW")} 張` : "--"}</td>
          <td class="num" style="text-align:right;">${diffHtml}</td>
        </tr>
      `;
    })
    .join("");

  bodyEl.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>成分股</th>
            <th class="num" style="text-align:right;">權重</th>
            <th class="num" style="text-align:right;">持有張數</th>
            <th class="num" style="text-align:right;">加減碼</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

export default { mount, render };
