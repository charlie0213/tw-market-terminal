import assert from "node:assert/strict";
import test from "node:test";
import * as risk from "../public/js/risk-live.js";
import { store } from "../public/js/store.js";

const base = {
  latest_data_date: "2026-12-01",
  latest: { risk_score: 50, taiex_close: 100 },
};
const quotes = (date, tsmcDate = date) => new Map([
  ["tse:t00", { price: 98, changePct: 2, date }],
  ["tse:2330", { price: 900, changePct: 1, date: tsmcDate }],
]);
const vix = (updatedAt) => ({ items: [{ symbol: "^VIX", price: 28, changePct: 16, updatedAt }] });
const taipeiNow = new Date("2026-12-03T11:00:00+08:00");

test("大盤跨日跌幅與台積電背離使用各自可比較的時間基準", () => {
  const result = risk.computeLiveRisk(base, quotes("2026-12-03"), null, taipeiNow);
  assert.equal(result.components.taiex, 9, "單日漲 2% 仍可能比基準日收盤低 2%");
  assert.equal(result.components.tsmcDivergence, 0, "台積電只落後同日大盤 1 個百分點");
  const staleChip = quotes("2026-12-03", "2026-12-02");
  staleChip.get("tse:2330").changePct = -6;
  assert.equal(risk.computeLiveRisk(base, staleChip, null, taipeiNow).components.tsmcDivergence, 0);
});

test("現貨報價為基準日或缺基準收盤時不以單日漲跌代替", () => {
  const sameDate = risk.computeLiveRisk(base, quotes("2026-12-01"), null, new Date("2026-12-01T11:00:00+08:00"));
  assert.equal(sameDate.mode, "post_close");
  assert.equal(sameDate.delta, 0);
  const noClose = { ...base, latest: { risk_score: 50 } };
  assert.equal(risk.computeLiveRisk(noClose, quotes("2026-12-03"), null, taipeiNow).components.taiex, 0);
});

test("最新 VIX 可獨立作用於同日現貨確認值，早於收盤與過期 VIX 均排除", () => {
  const night = new Date("2026-12-01T23:45:00+08:00");
  const current = risk.computeLiveRisk(base, quotes("2026-12-01"), vix("2026-12-01T23:40:00+08:00"), night);
  assert.equal(current.mode, "live");
  assert.equal(current.components.taiex, 0);
  assert.equal(current.components.vix, 4);
  assert.equal(risk.computeLiveRisk(base, null, vix("2026-12-01T13:29:59+08:00"), night).components.vix, 0);
  assert.equal(risk.computeLiveRisk(base, null, vix("2026-12-01T23:40:00+08:00"), taipeiNow).components.vix, 0);
  assert.equal(risk.computeLiveRisk(base, null, vix("2026-12-02T00:00:00+08:00"), night).components.vix, 0);
});

test("紐約冬夏令、休市與半日市", () => {
  const open = (time) => risk.isTaipeiUsMarketOpen(new Date(time));
  assert.equal(open("2026-12-01T22:29:59+08:00"), false);
  assert.equal(open("2026-12-01T22:30:00+08:00"), true);
  assert.equal(open("2026-07-07T21:30:00+08:00"), true);
  assert.equal(open("2026-12-25T23:30:00+08:00"), false);
  assert.equal(open("2026-11-28T01:59:00+08:00"), true);
  assert.equal(open("2026-11-28T02:00:00+08:00"), false);
});

test("台指期夜盤涵蓋週五跨週六，排除週一凌晨", () => {
  const open = (time) => risk.isTaipeiFuturesMarketOpen(new Date(time));
  assert.equal(open("2026-12-04T14:59:00+08:00"), false);
  assert.equal(open("2026-12-04T15:00:00+08:00"), true);
  assert.equal(open("2026-12-05T04:59:59+08:00"), true);
  assert.equal(open("2026-12-05T05:00:00+08:00"), false);
  assert.equal(open("2026-12-07T02:00:00+08:00"), false);
  assert.equal(open("2026-02-12T04:59:00+08:00"), true, "春節前最後一交易日夜盤跨入休市日凌晨");
  assert.equal(open("2026-02-12T15:00:00+08:00"), false, "春節休市不開新夜盤");
  assert.equal(open("2026-10-23T16:00:00+08:00"), false, "薔琵颱風休市");
});

test("行情輪詢滿五分鐘重抓風險基準，拒絕舊日期回退", async (t) => {
  const terminal = new store.constructor();
  let now = taipeiNow.getTime(), requestCount = 0;
  let responseDate = "2026-12-02";
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "/api/risk-base");
    requestCount++;
    return Response.json({ ...base, latest_data_date: responseDate });
  });
  for (const method of ["fetchQuotes", "fetchGlobal", "fetchFutures", "scheduleNextPoll"]) {
    t.mock.method(terminal, method, async () => {});
  }
  const poll = () => terminal.refreshNow({ includeRiskBase: false });
  await poll();
  assert.equal(terminal.state.riskBase.latest_data_date, "2026-12-02");
  now += 299_999;
  await poll();
  assert.equal(requestCount, 1);
  responseDate = "2026-12-01";
  now++;
  await poll();
  assert.equal(requestCount, 2);
  assert.equal(terminal.state.riskBase.latest_data_date, "2026-12-02");
});

test("重複進入市場與定時刷新共用籌碼新聞請求", async (t) => {
  const terminal = new store.constructor();
  const calls = [];
  const pending = [];
  t.mock.method(globalThis, "fetch", (url) => {
    calls.push(url);
    return new Promise(resolve => pending.push(resolve));
  });
  const flowsA = terminal.fetchFlows(), flowsB = terminal.fetchFlows();
  const newsA = terminal.fetchNews(), newsB = terminal.fetchNews();
  assert.deepEqual(calls, ["/api/flows", "/api/news"]);
  for (const resolve of pending) resolve(Response.json({ ok: true }));
  await Promise.all([flowsA, flowsB, newsA, newsB]);
  await Promise.all([terminal.fetchFlows(), terminal.fetchNews()]);
  assert.deepEqual(calls, ["/api/flows", "/api/news"]);
});
