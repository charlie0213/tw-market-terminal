import test from "node:test";
import assert from "node:assert/strict";
import { computeLiveRisk, isTaipeiTwMarketOpen, renderGaugeSvg } from "../public/js/risk-live.js";

const SAMPLE_RISK_BASE = {
  latest_data_date: "2026-04-10",
  latest: {
    risk_score: 62,
    risk_level: "高風險警戒",
    taiex_close: 21500
  }
};

test("盤後確認模式：休市且報價日期 <= 基準日時 delta 為 0 且為 post_close", () => {
  // 2026-04-10 週五 15:00 台北時間（已休市）
  const afterCloseTaipei = new Date("2026-04-10T15:00:00+08:00");
  assert.equal(isTaipeiTwMarketOpen(afterCloseTaipei), false);

  const quotes = new Map([
    ["tse:t00", { id: "tse:t00", price: 21000, prevClose: 21500, high: 21600, changePct: -2.33, date: "2026-04-10" }],
    ["tse:2330", { id: "tse:2330", price: 950, prevClose: 1000, changePct: -5.0, date: "2026-04-10" }]
  ]);
  const globalData = { items: [{ symbol: "^VIX", price: 26, changePct: 12 }] };

  const res = computeLiveRisk(SAMPLE_RISK_BASE, quotes, globalData, afterCloseTaipei);
  assert.equal(res.mode, "post_close");
  assert.equal(res.delta, 0);
  assert.equal(res.score, 62);
  assert.equal(res.modeLabel, "盤後確認");
});

test("盤中急殺模式：delta > 0 且嚴格受限於上限 +20，總分不超過 100", () => {
  const openTaipei = new Date("2026-04-14T10:30:00+08:00");
  const base = { ...SAMPLE_RISK_BASE, latest_data_date: "2026-04-13" };
  assert.equal(isTaipeiTwMarketOpen(openTaipei), true);

  const quotes = new Map([
    ["tse:t00", { id: "tse:t00", price: 20400, prevClose: 21500, high: 21450, changePct: -5.12, date: "2026-04-14" }],
    ["tse:2330", { id: "tse:2330", price: 910, prevClose: 1000, changePct: -9.0, date: "2026-04-14" }]
  ]);
  const globalData = { items: [{ symbol: "^VIX", price: 32, changePct: 22, updatedAt: "2026-04-14T04:15:00+08:00" }] };

  const res = computeLiveRisk(base, quotes, globalData, openTaipei);
  assert.equal(res.mode, "live");
  assert.equal(res.modeLabel, "盤中試算");
  assert.ok(res.delta > 0, `預期 delta > 0，實際為 ${res.delta}`);
  assert.equal(res.delta, 20, "極端急殺時 delta 應封頂於 +20");
  assert.equal(res.score, 82);
  assert.ok(res.components.taiex === 14);
  assert.ok(res.components.highDrop === 5);
  assert.equal(res.components.tsmcDivergence, 2);
  assert.equal(res.components.vix, 4);

  // 驗證總分封頂 100
  const highBase = {
    latest_data_date: "2026-04-13",
    latest: { risk_score: 92, risk_level: "極端風險", taiex_close: 21500 }
  };
  const capped = computeLiveRisk(highBase, quotes, globalData, openTaipei);
  assert.equal(capped.score, 100);
});

test("盤中強漲模式：delta < 0 且不低於下限 -15，總分不低於 0", () => {
  const openTaipei = new Date("2026-04-13T11:15:00+08:00");
  const quotes = new Map([
    ["tse:t00", { id: "tse:t00", price: 22575, prevClose: 21500, high: 22600, changePct: 5.0, date: "2026-04-13" }],
    ["tse:2330", { id: "tse:2330", price: 1060, prevClose: 1000, changePct: 6.0, date: "2026-04-13" }]
  ]);
  const globalData = { items: [{ symbol: "^VIX", price: 14, changePct: -8 }] };

  const res = computeLiveRisk(SAMPLE_RISK_BASE, quotes, globalData, openTaipei);
  assert.equal(res.mode, "live");
  assert.ok(res.delta < 0, `預期 delta < 0，實際為 ${res.delta}`);
  assert.ok(res.delta >= -15, `預期 delta >= -15，實際為 ${res.delta}`);
  assert.equal(res.delta, -10);
  assert.equal(res.score, 52);

  // 驗證極低基準分不低於 0
  const lowBase = {
    latest_data_date: "2026-04-10",
    latest: { risk_score: 5, risk_level: "極低風險", taiex_close: 21500 }
  };
  const floored = computeLiveRisk(lowBase, quotes, globalData, openTaipei);
  assert.equal(floored.score, 0);
});

test("休市但報價日期 > 基準日時仍啟用即時試算", () => {
  const afterCloseNextDay = new Date("2026-04-13T14:30:00+08:00");
  assert.equal(isTaipeiTwMarketOpen(afterCloseNextDay), false);

  const quotes = new Map([
    ["tse:t00", { id: "tse:t00", price: 21070, prevClose: 21500, high: 21500, changePct: -2.0, date: "2026-04-13" }]
  ]);

  const res = computeLiveRisk(SAMPLE_RISK_BASE, quotes, null, afterCloseNextDay);
  assert.equal(res.mode, "live");
  assert.ok(res.delta > 0);
});

test("缺值降級：無 riskBase 或無即時報價時優雅降級不拋錯", () => {
  const openTaipei = new Date("2026-04-13T10:00:00+08:00");

  const noBase = computeLiveRisk(null, new Map(), null, openTaipei);
  assert.equal(noBase.score, null);
  assert.equal(noBase.delta, 0);
  assert.equal(noBase.mode, "unavailable");

  const noQuotes = computeLiveRisk(SAMPLE_RISK_BASE, new Map(), null, openTaipei);
  assert.equal(noQuotes.mode, "post_close");
  assert.equal(noQuotes.score, 62);
  assert.equal(noQuotes.delta, 0);

  const svg = renderGaugeSvg(null);
  assert.ok(svg.includes("<svg") && svg.includes("rotate(-90.0 100 102)"));
});
