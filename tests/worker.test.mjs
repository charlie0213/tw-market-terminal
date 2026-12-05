import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const ORIGINAL_FETCH = globalThis.fetch;

function makeJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeTextResponse(body, status = 200, contentType = 'application/xml') {
  return new Response(body, {
    status,
    headers: { 'Content-Type': contentType },
  });
}

function req(path, method = 'GET') {
  return new Request(`https://tw-terminal.example${path}`, { method });
}

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

describe('tw-market-terminal Worker API', () => {
  it('GET /healthz returns service status', async () => {
    const res = await worker.fetch(req('/healthz'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, 'tw-terminal');
    assert.ok(Number.isFinite(Date.parse(data.now)));
  });

  it('GET /api/risk-base proxies primary and falls back to GitHub raw on failure', async () => {
    const payload = { score: 42, level: 'moderate', asOf: '2026-12-03' };

    // Primary succeeds
    globalThis.fetch = async (url) => {
      assert.match(String(url), /charlie0213\.github\.io/);
      return makeJsonResponse(payload);
    };
    let res = await worker.fetch(req('/api/risk-base'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    assert.deepEqual(await res.json(), payload);

    // Primary fails -> fallback succeeds
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes('github.io')) return makeTextResponse('error', 503);
      return makeJsonResponse({ ...payload, via: 'raw' });
    };
    res = await worker.fetch(req('/api/risk-base'), {});
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
    assert.match(calls[1], /raw\.githubusercontent\.com/);
    assert.equal((await res.json()).via, 'raw');

    // Both fail -> 502
    globalThis.fetch = async () => makeTextResponse('down', 500);
    res = await worker.fetch(req('/api/risk-base'), {});
    assert.equal(res.status, 502);
  });

  it('GET /api/instruments searches catalog and returns featured list when q is empty', async () => {
    let res = await worker.fetch(req('/api/instruments?limit=10'), {});
    assert.equal(res.status, 200);
    let data = await res.json();
    assert.equal(data.results.length, 10);
    assert.ok(data.total > 500);
    assert.equal(data.results[0].symbol, '2330');

    res = await worker.fetch(req('/api/instruments?q=2330&limit=5'), {});
    data = await res.json();
    assert.equal(data.results[0].symbol, '2330');
    assert.equal(data.results[0].name, '台積電');

    res = await worker.fetch(req('/api/instruments?q=台積電&limit=5'), {});
    data = await res.json();
    assert.ok(data.results.some((r) => r.symbol === '2330'));
  });

  it('GET /api/quotes parses MIS trades and falls back gracefully when z is missing', async () => {
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('mis.twse.com.tw')) {
        return makeJsonResponse({
          rtcode: '0000',
          msgArray: [
            {
              ex: 'tse', c: 't00', n: '發行量加權股價指數',
              z: '23100.50', y: '23000.00', o: '23050.00', h: '23150.00', l: '22980.00',
              v: '3500', d: '20261203', t: '13:30:00', ip: '0',
            },
            {
              ex: 'tse', c: '2330', n: '台積電',
              z: '-', y: '1050.00', o: '-', h: '-', l: '-', v: '0',
              d: '20261203', t: '08:45:00', ip: '0',
            },
            {
              ex: 'otc', c: '6488', n: '環球晶',
              z: '-', y: '410.00', o: '-', h: '-', l: '-', v: '0',
              d: '20261203', t: '08:45:00', ip: '0',
            },
          ],
        });
      }
      if (s.includes('2330.TW')) {
        return makeJsonResponse({
          chart: {
            result: [{
              meta: { regularMarketPrice: 1060, chartPreviousClose: 1050, regularMarketTime: 1796275800 },
              timestamp: [1796189400, 1796275800],
              indicators: { quote: [{ open: [1045, 1055], high: [1055, 1065], low: [1040, 1050], close: [1050, 1060], volume: [25000, 30000] }] },
            }],
          },
        });
      }
      // 6488.TWO Yahoo fails -> should fall back to MIS previousClose (410)
      return makeTextResponse('error', 503);
    };

    const res = await worker.fetch(req('/api/quotes?ids=tse:t00,tse:2330,otc:6488'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=5');
    const data = await res.json();
    assert.equal(typeof data.twMarketOpen, 'boolean');
    assert.equal(data.quotes.length, 3);

    const [t00, tsmc, gw] = data.quotes;
    assert.equal(t00.id, 'tse:t00');
    assert.equal(t00.price, 23100.5);
    assert.equal(t00.change, 100.5);
    assert.equal(t00.source, '證交所 MIS');
    assert.equal(t00.kind, 'trade');

    assert.equal(tsmc.id, 'tse:2330');
    assert.equal(tsmc.price, 1060);
    assert.equal(tsmc.source, 'Yahoo Finance');
    assert.equal(tsmc.kind, 'fallback');
    assert.equal(tsmc.canAlert, false);

    assert.equal(gw.id, 'otc:6488');
    assert.equal(gw.price, 410);
    assert.equal(gw.kind, 'prev_close');
    assert.equal(gw.canAlert, false);

    // Missing ids -> 400
    const bad = await worker.fetch(req('/api/quotes'), {});
    assert.equal(bad.status, 400);
  });

  it('GET /api/quotes uses yesterday close from 5d series rather than 5-day-old chartPreviousClose', async () => {
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('mis.twse.com.tw')) return makeTextResponse('blocked', 503);
      if (s.includes('%5ETWII')) {
        return makeJsonResponse({
          chart: {
            result: [{
              meta: {
                regularMarketPrice: 41899.09,
                chartPreviousClose: 39308.08, // 5 days ago (MUST NOT BE USED)
                regularMarketTime: Math.floor(Date.parse('2026-12-03T03:50:00Z') / 1000),
              },
              timestamp: [
                Math.floor(Date.parse('2026-11-27T01:00:00Z') / 1000),
                Math.floor(Date.parse('2026-12-01T01:00:00Z') / 1000),
                Math.floor(Date.parse('2026-12-02T01:00:00Z') / 1000),
                Math.floor(Date.parse('2026-12-03T01:00:00Z') / 1000),
              ],
              indicators: {
                quote: [{
                  open: [39000, 41200, 41500, 41400],
                  high: [39400, 41600, 41550, 41928],
                  low: [38900, 41100, 41200, 41350],
                  close: [39308.08, 41540.04, 41252.01, 41899.09],
                  volume: [100, 200, 300, 400],
                }],
              },
            }],
          },
        });
      }
      return makeTextResponse('not found', 404);
    };

    const res = await worker.fetch(req('/api/quotes?ids=tse:t00'), {});
    assert.equal(res.status, 200);
    const data = await res.json();
    const t00 = data.quotes[0];
    assert.equal(t00.previousClose, 41252.01);
    assert.equal(t00.change, 647.08);
    assert.equal(t00.changePct, 1.57);
  });

  it('GET /api/quotes uses cnyes official prev close when MIS is down (Yahoo may miss yesterday bar)', async () => {
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('mis.twse.com.tw')) return makeTextResponse('blocked', 503);
      if (s.includes('ws.api.cnyes.com') && s.includes('TWS:0050:STOCK')) {
        return makeJsonResponse({
          data: [{
            '0': 'TWS:0050:STOCK', '200009': '元大台灣50', '6': 99.1, '21': 97.3,
            '19': 97.1, '12': 99.3, '13': 97, '800001': '69263', '200007': Math.floor(Date.now() / 1000),
          }],
        });
      }
      return makeTextResponse('not found', 404);
    };
    const res = await worker.fetch(req('/api/quotes?ids=tse:0050'), {});
    const data = await res.json();
    const q = data.quotes[0];
    assert.equal(q.previousClose, 97.3);
    assert.equal(q.change, 1.8);
    assert.equal(q.changePct, 1.85);
    assert.equal(q.volume, 69263000);
    assert.equal(q.source, '鉅亨即時行情');
  });

  it('GET /api/risk-base retains calibrated values and reports conflicting estimates', async () => {
    const mk = (prob) => ({ prob });
    globalThis.fetch = async () => makeJsonResponse({
      horizon_probabilities: {
        dd_5pct: { '5d': mk(0.1486), '10d': mk(0.1829), '20d': mk(0.194) },
        dd_10pct: { '5d': mk(0.0732), '10d': mk(0.2231), '20d': mk(0.047) },
      },
    });
    const res = await worker.fetch(req('/api/risk-base'), {});
    const d = await res.json();
    const h5 = d.horizon_probabilities.dd_5pct;
    const h10 = d.horizon_probabilities.dd_10pct;
    assert.equal(h5['10d'].prob, 0.1829);
    assert.equal(h10['10d'].prob, 0.2231);
    assert.equal(h10['20d'].prob, 0.047);
    assert.equal(h10['5d'].consistency_status, 'conflict');
    assert.equal(h10['20d'].consistency_status, 'conflict');
    assert.equal(d.probability_consistency.has_conflicts, true);
  });

  it('GET /api/quotes falls back to FinMind TPEx (and TPEx OpenAPI) for otc:o00 when MIS is unavailable', async () => {
    // 1. Primary FinMind TPEx fallback
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('mis.twse.com.tw')) return makeTextResponse('blocked', 503);
      if (s.includes('api.finmindtrade.com')) {
        return makeJsonResponse({
          msg: 'success',
          status: 200,
          data: [
            { date: '2026-12-01', stock_id: 'TPEx', Trading_Volume: 700000000, open: 305.59, max: 321.41, min: 305.59, close: 317.46, spread: 14.37 },
            { date: '2026-12-02', stock_id: 'TPEx', Trading_Volume: 820000000, open: 320.28, max: 329.05, min: 307.84, close: 310.92, spread: -6.54 },
          ],
        });
      }
      return makeTextResponse('not found', 404);
    };

    let res = await worker.fetch(req('/api/quotes?ids=otc:o00'), {});
    assert.equal(res.status, 200);
    let data = await res.json();
    assert.equal(data.quotes.length, 1);
    let otc = data.quotes[0];
    assert.equal(otc.id, 'otc:o00');
    assert.equal(otc.price, 310.92);
    assert.equal(otc.change, -6.54);
    assert.equal(otc.previousClose, 317.46);
    assert.equal(otc.changePct, -2.06);
    assert.equal(otc.date, '2026-12-02');
    assert.equal(otc.source, 'FinMind / 櫃買中心');

    // 2. Secondary TPEx OpenAPI fallback when FinMind fails
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes('mis.twse.com.tw') || s.includes('api.finmindtrade.com')) {
        return makeTextResponse('blocked', 503);
      }
      if (s.includes('tpex.org.tw/openapi/v1/tpex_index')) {
        return makeJsonResponse([
          { Date: '20261201', Open: '305.59', High: '321.41', Low: '305.59', Close: '317.46', Change: '14.37' },
          { Date: '20261202', Open: '320.28', High: '329.05', Low: '307.84', Close: '310.92', Change: '-6.54' },
        ]);
      }
      return makeTextResponse('not found', 404);
    };

    res = await worker.fetch(req('/api/quotes?ids=otc:o00'), {});
    assert.equal(res.status, 200);
    data = await res.json();
    otc = data.quotes[0];
    assert.equal(otc.price, 310.92);
    assert.equal(otc.source, '櫃買中心 OpenAPI');
  });

  it('GET /api/history maps symbols to Yahoo OHLCV and handles upstream failure', async () => {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /2330\.TW/);
      return makeJsonResponse({
        chart: {
          result: [{
            meta: { exchangeTimezoneName: 'Asia/Taipei' },
            timestamp: [1796000000, 1796086400, 1796172800],
            indicators: {
              quote: [{
                open: [1000, null, 1020],
                high: [1015, null, 1035],
                low: [995, null, 1010],
                close: [1010, null, 1030],
                volume: [20000, null, 25000],
              }],
            },
          }],
        },
      });
    };

    const res = await worker.fetch(req('/api/history?id=tse:2330&range=1y'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    const data = await res.json();
    assert.equal(data.symbol, '2330.TW');
    assert.equal(data.source, 'Yahoo Finance');
    assert.equal(data.official, false);
    assert.equal(data.rows.length, 2);
    assert.equal(data.rows[1].close, 1030);

    // Upstream failure -> 502 with empty rows
    globalThis.fetch = async () => makeTextResponse('fail', 500);
    const errRes = await worker.fetch(req('/api/history?id=NVDA'), {});
    assert.equal(errRes.status, 502);
    const errData = await errRes.json();
    assert.deepEqual(errData.rows, []);
  });

  it('GET /api/flows parses TWSE BFI82U + T86 Top 10 and degrades gracefully on error', async () => {
    globalThis.fetch = async (url) => {
      if (String(url).includes('T86')) {
        return makeJsonResponse({
          stat: 'OK',
          date: '20261202',
          data: [
            ['2330', '台積電', '0', '0', '25,000,000', '0', '0', '0', '0', '0', '3,000,000'],
            ['2317', '鴻海', '0', '0', '-12,000,000', '0', '0', '0', '0', '0', '-2,000,000'],
          ],
        });
      }
      return makeJsonResponse({
        stat: 'OK',
        date: '20261202',
        data: [
          ['自營商(自行買賣)', '5,000,000,000', '4,000,000,000', '1,000,000,000'],
          ['投信', '8,500,000,000', '6,000,000,000', '2,500,000,000'],
          ['外資及陸資(不含外資自營商)', '120,000,000,000', '110,000,000,000', '10,000,000,000'],
          ['合計', '133,500,000,000', '120,000,000,000', '13,500,000,000'],
        ],
      });
    };

    let res = await worker.fetch(req('/api/flows'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    let data = await res.json();
    assert.equal(data.date, '2026-12-02');
    assert.equal(data.items.length, 4);
    assert.equal(data.totalNet, 135);
    assert.equal(data.total, 135);
    assert.equal(data.foreign, 100);
    assert.equal(data.trust, 25);
    assert.equal(data.dealer, 10);
    assert.equal(data.items[2].net, 100);
    assert.equal(data.foreignTopBuy[0].symbol, '2330');
    assert.equal(data.foreignTopBuy[0].netLots, 25000);
    assert.equal(data.foreignTopSell[0].symbol, '2317');
    assert.equal(data.foreignTopSell[0].netLots, -12000);
    assert.equal(data.trustTopBuy[0].symbol, '2330');
    assert.equal(data.trustTopSell[0].symbol, '2317');

    // Failure degrades cleanly with 200 and error field
    globalThis.fetch = async () => makeTextResponse('err', 503);
    res = await worker.fetch(req('/api/flows'), {});
    assert.equal(res.status, 200);
    data = await res.json();
    assert.equal(data.date, null);
    assert.deepEqual(data.items, []);
    assert.equal(data.totalNet, null);
    assert.ok(data.error);
  });

  it('GET /api/global returns 13 stocks, 6 indices, 3 fx and derives JPYTWD=X if missing', async () => {
    globalThis.fetch = async (url) => {
      const s = decodeURIComponent(String(url));
      if (s.includes('JPYTWD=X')) {
        return makeTextResponse('not found', 404);
      }
      if (s.includes('TWD=X')) {
        return makeJsonResponse({
          chart: {
            result: [{
              meta: { regularMarketPrice: 32.5, chartPreviousClose: 32.4, currency: 'TWD', regularMarketTime: 1796275800 },
              indicators: { quote: [{ close: [32.4, 32.5] }] },
            }],
          },
        });
      }
      if (s.includes('JPY=X')) {
        return makeJsonResponse({
          chart: {
            result: [{
              meta: { regularMarketPrice: 150.0, chartPreviousClose: 149.0, currency: 'JPY', regularMarketTime: 1796275800 },
              indicators: { quote: [{ close: [149.0, 150.0] }] },
            }],
          },
        });
      }
      return makeJsonResponse({
        chart: {
          result: [{
            meta: { regularMarketPrice: 120.5, chartPreviousClose: 118.0, currency: 'USD', regularMarketTime: 1796275800 },
            indicators: { quote: [{ close: [118.0, 120.5] }] },
          }],
        },
      });
    };

    const res = await worker.fetch(req('/api/global'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=10');
    const data = await res.json();
    assert.equal(data.stocks.length, 13);
    assert.equal(data.indices.length, 6);
    assert.equal(data.fx.length, 3);
    assert.equal(typeof data.usMarketOpen, 'boolean');

    const jpyTwd = data.fx.find((x) => x.symbol === 'JPYTWD=X');
    assert.equal(jpyTwd.status, 'derived');
    assert.equal(jpyTwd.price, Number((32.5 / 150.0).toFixed(4)));
  });

  it('GET /api/backtest prefers adjclose and filters by date range', async () => {
    globalThis.fetch = async () => makeJsonResponse({
      chart: {
        result: [{
          meta: { exchangeTimezoneName: 'Asia/Taipei' },
          timestamp: [
            Date.parse('2023-01-03T05:30:00Z') / 1000,
            Date.parse('2023-01-04T05:30:00Z') / 1000,
            Date.parse('2023-01-05T05:30:00Z') / 1000,
          ],
          indicators: {
            quote: [{ close: [110, 112, 115] }],
            adjclose: [{ adjclose: [105.5, null, 110.2] }],
          },
        }],
      },
    });

    const res = await worker.fetch(req('/api/backtest?symbol=0050.TW&start=2023-01-03&end=2023-01-04'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    const data = await res.json();
    assert.equal(data.symbol, '0050.TW');
    assert.deepEqual(data.rows, [
      { date: '2023-01-03', close: 105.5 },
      { date: '2023-01-04', close: 112 },
    ]);
  });

  it('GET /api/news parses CNA RSS and falls back to Google News RSS', async () => {
    const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title><![CDATA[台積電營收創高 &amp; 法說展望樂觀]]></title>
          <link>https://www.cna.com.tw/news/afe/12345.aspx</link>
          <pubDate>Thu, 03 Dec 2026 01:00:00 +0800</pubDate>
          <category>財經</category>
        </item>
      </channel></rss>`;

    // CNA fails -> Google News succeeds
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes('feedburner')) return makeTextResponse('down', 503);
      return makeTextResponse(sampleRss, 200);
    };

    let res = await worker.fetch(req('/api/news'), {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    let data = await res.json();
    assert.equal(calls.length, 2);
    assert.equal(data.items.length, 1);
    assert.equal(data.items[0].title, '台積電營收創高 & 法說展望樂觀');
    assert.equal(data.items[0].source, 'Google News 財經');

    // Both fail -> empty items with error
    globalThis.fetch = async () => makeTextResponse('down', 503);
    res = await worker.fetch(req('/api/news'), {});
    assert.equal(res.status, 200);
    data = await res.json();
    assert.deepEqual(data.items, []);
    assert.ok(data.error);
  });

  it('delegates non-API routes to env.ASSETS or returns 404 JSON', async () => {
    const mockAssets = {
      fetch: async () => new Response('<html>ok</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    };
    let res = await worker.fetch(req('/'), { ASSETS: mockAssets });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<html>ok</html>');

    res = await worker.fetch(req('/'), {});
    assert.equal(res.status, 404);
    const notFound = await res.json();
    assert.equal(notFound.error, 'Not Found');

    const methodNotAllowed = await worker.fetch(req('/api/flows', 'POST'), {});
    assert.equal(methodNotAllowed.status, 405);
  });
});
