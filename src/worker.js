import { prepareHorizonProbabilities } from './probability-consistency.js';
import { fetchActiveEtfHoldings } from './providers/etf.js';
import { fetchBacktestSeries, fetchGlobalSnapshot, fetchHistory, toYahooSymbol } from './providers/global.js';
import { fetchFinanceNews } from './providers/news.js';
import { fetchInstitutionalFlows, fetchTaifexFutures, fetchTwQuotes, searchInstruments } from './providers/twse.js';

const RISK_PRIMARY_URL = 'https://charlie0213.github.io/taiwan-market-risk-radar/data/latest_risk.json';
const RISK_FALLBACK_URL = 'https://raw.githubusercontent.com/charlie0213/taiwan-market-risk-radar/main/web/data/latest_risk.json';

function jsonResponse(data, { status = 200, cacheControl = 'no-store' } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

async function fetchRiskBase(fetcher) {
  const urls = [RISK_PRIMARY_URL, RISK_FALLBACK_URL];
  const errors = [];
  for (const url of urls) {
    try {
      const response = await fetcher(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) {
        errors.push(`${url} -> HTTP ${response.status}`);
        continue;
      }
      const data = await response.json();
      return { ok: true, data };
    } catch (err) {
      errors.push(`${url} -> ${err?.message || 'fetch failed'}`);
    }
  }
  return { ok: false, error: errors.join('; ') };
}

export async function handleRequest(request, env, _ctx) {
  const url = new URL(request.url);
  const { pathname, searchParams } = url;

  if (pathname !== '/healthz' && !pathname.startsWith('/api/')) {
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return jsonResponse({ error: 'Not Found', path: pathname }, { status: 404 });
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }

  const fetcher = globalThis.fetch;

  if (pathname === '/healthz') {
    return jsonResponse(
      { ok: true, service: 'tw-terminal', now: new Date().toISOString() },
      { status: 200, cacheControl: 'no-store' },
    );
  }

  if (pathname === '/api/risk-base') {
    const result = await fetchRiskBase(fetcher);
    if (!result.ok) {
      return jsonResponse(
        { error: '無法取得風險雷達資料', details: result.error },
        { status: 502, cacheControl: 'no-store' },
      );
    }
    return jsonResponse(prepareHorizonProbabilities(result.data), { status: 200, cacheControl: 'public, max-age=300' });
  }

  if (pathname === '/api/futures') {
    const data = await fetchTaifexFutures({ fetcher });
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=10' });
  }

  if (pathname === '/api/etf-holdings') {
    const symbol = (searchParams.get('symbol') ?? '').trim();
    if (!symbol) {
      return jsonResponse({ error: 'Missing required query parameter: symbol (e.g. 00981A)' }, { status: 400, cacheControl: 'no-store' });
    }
    try {
      const data = await fetchActiveEtfHoldings(symbol, { fetcher });
      return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=1800' });
    } catch (err) {
      return jsonResponse({ symbol, holdings: [], error: err?.message || '無法取得 ETF 持股明細' }, { status: 502, cacheControl: 'no-store' });
    }
  }

  if (pathname === '/api/instruments') {
    const q = searchParams.get('q') ?? '';
    const limitParam = searchParams.get('limit');
    const limit = limitParam != null && limitParam !== '' ? Number(limitParam) : 30;
    const data = searchInstruments(q, limit, searchParams.get('type'));
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=3600' });
  }

  if (pathname === '/api/quotes') {
    const idsParam = (searchParams.get('ids') ?? '').trim();
    if (!idsParam) {
      return jsonResponse(
        { error: 'Missing required query parameter: ids (e.g. tse:t00,tse:2330)' },
        { status: 400, cacheControl: 'no-store' },
      );
    }
    const rawIds = idsParam.split(',').map((s) => s.trim()).filter(Boolean);
    const data = await fetchTwQuotes(rawIds, { fetcher });
    if (data.quotes.length === 0) {
      return jsonResponse(
        { error: 'No valid instrument ids provided', quotes: [], checkedAt: data.checkedAt, twMarketOpen: data.twMarketOpen },
        { status: 400, cacheControl: 'no-store' },
      );
    }
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=5' });
  }

  if (pathname === '/api/history') {
    const id = (searchParams.get('id') ?? '').trim();
    if (!id) {
      return jsonResponse(
        { error: 'Missing required query parameter: id (e.g. tse:2330 or NVDA)' },
        { status: 400, cacheControl: 'no-store' },
      );
    }
    const range = (searchParams.get('range') ?? '1y').trim();
    try {
      const data = await fetchHistory(id, { range, fetcher });
      return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=300' });
    } catch (err) {
      return jsonResponse(
        {
          id,
          symbol: toYahooSymbol(id),
          rows: [],
          source: 'Yahoo Finance',
          official: false,
          error: err?.message || '無法取得歷史日線資料',
        },
        { status: 502, cacheControl: 'no-store' },
      );
    }
  }

  if (pathname === '/api/flows') {
    const data = await fetchInstitutionalFlows({ fetcher });
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=300' });
  }

  if (pathname === '/api/global') {
    const data = await fetchGlobalSnapshot({ fetcher });
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=10' });
  }

  if (pathname === '/api/backtest') {
    const symbol = (searchParams.get('symbol') ?? '').trim();
    if (!symbol) {
      return jsonResponse(
        { error: 'Missing required query parameter: symbol (e.g. 0050.TW)' },
        { status: 400, cacheControl: 'no-store' },
      );
    }
    const start = (searchParams.get('start') ?? '').trim() || undefined;
    const end = (searchParams.get('end') ?? '').trim() || undefined;
    try {
      const data = await fetchBacktestSeries(symbol, { start, end, fetcher });
      return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=300' });
    } catch (err) {
      return jsonResponse(
        {
          symbol: toYahooSymbol(symbol),
          rows: [],
          error: err?.message || '無法取得回測價格序列',
        },
        { status: 502, cacheControl: 'no-store' },
      );
    }
  }

  if (pathname === '/api/news') {
    const data = await fetchFinanceNews({ fetcher });
    return jsonResponse(data, { status: 200, cacheControl: 'public, max-age=300' });
  }

  return jsonResponse({ error: 'API endpoint not found', path: pathname }, { status: 404 });
}

export default {
  fetch: handleRequest,
};
