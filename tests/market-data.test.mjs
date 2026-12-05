import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveYenTwd, fetchHistory } from '../src/providers/global.js';
import { parseRssItems } from '../src/providers/news.js';
import { searchInstruments } from '../src/providers/twse.js';

test('cross rate compares one aligned close against another', () => {
  const twd = { price: 32, previousClose: 30, marketDate: '2026-12-03',
    previousDate: '2026-12-02', updatedAt: '2026-12-03T08:45:00.000Z' };
  const jpy = { price: 160, previousClose: 150, marketDate: twd.marketDate,
    previousDate: twd.previousDate, updatedAt: '2026-12-03T08:50:00.000Z' };
  const quote = deriveYenTwd(twd, jpy);
  assert.equal(quote.price, 0.2);
  assert.equal(quote.changePct, 0);
  assert.equal(quote.updatedAt, twd.updatedAt);
  assert.equal(deriveYenTwd(twd, { ...jpy, previousDate: '2026-12-01' }).changePct, null);
  assert.equal(deriveYenTwd(twd, { ...jpy, marketDate: '2026-12-02' }).price, null);
  assert.equal(deriveYenTwd(twd, { ...jpy, price: 0 }).price, null);
});

test('cross history joins on common dates and makes no single-leg points', async () => {
  const start = Date.UTC(2026, 11, 1) / 1000;
  const fetcher = async (url) => {
    const twd = decodeURIComponent(url).includes('/TWD=X');
    const timestamp = twd ? [start, start + 86400] : [start + 86400, start + 172800];
    const close = twd ? [30, 32] : [160, 159];
    return Response.json({ chart: { result: [{ timestamp, indicators: { quote: [{ close }] } }] } });
  };
  const result = await fetchHistory('JPYTWD=X', { fetcher });
  assert.deepEqual(result.rows, [{ date: '2026-12-02', close: 0.2 }]);
});

test('active ETFs use the catalog, including foreign-flow leaders', () => {
  const { results, total } = searchInstruments('', 100, 'active_etf');
  assert.equal(results.length, total);
  assert.ok(total > 15);
  assert.ok(results.some((item) => item.symbol === '00403A'));
  assert.ok(results.some((item) => item.symbol === '00406A'));
  assert.ok(results.every((item) => item.type === 'ETF'));
});

test('news excludes lottery and duplicate stories, with unambiguous dates', () => {
  const item = (title, link, time) => `<item><title>${title}</title><link>${link}</link><pubDate>${time}</pubDate></item>`;
  const time = 'Thu, 03 Dec 2026 13:47:00 GMT';
  const xml = item('今彩 539 開獎', 'https://example.com/1', time) +
    item('台股收盤', 'https://example.com/2', time) +
    item('台股收盤重複', 'https://example.com/2', time);
  const stories = parseRssItems(xml, '測試');
  assert.equal(stories.length, 1);
  assert.equal(stories[0].pubDate, '2026-12-03T13:47:00.000Z');
});
