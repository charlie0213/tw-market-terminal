// 主動式 ETF 官方持股明細解析（MoneyDJ 公開揭露頁）
const MONEYDJ_HOLDINGS_BASE = 'https://www.moneydj.com/ETF/X/Basic/Basic0007.xdjhtm?etfid=';

function parseNum(raw) {
  if (raw == null) return null;
  const cleaned = String(raw).replaceAll(',', '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export async function fetchActiveEtfHoldings(symbol, { fetcher = fetch } = {}) {
  const cleanSym = String(symbol || '').trim().toUpperCase().replace(/\.TW$/i, '');
  if (!/^[0-9]{4,6}[A-Z]?$/.test(cleanSym)) {
    throw new Error('Invalid ETF symbol');
  }

  const url = `${MONEYDJ_HOLDINGS_BASE}${encodeURIComponent(`${cleanSym}.TW`)}`;
  const res = await fetcher(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`MoneyDJ HTTP ${res.status}`);
  }
  const html = await res.text();

  // 擷取持股明細資料日期（取頁面上最新的 YYYY/MM/DD）
  const dates = (html.match(/20\d{2}\/\d{2}\/\d{2}/g) || [])
    .map((d) => d.replaceAll('/', '-'))
    .sort();
  const asOfDate = dates.length ? dates[dates.length - 1] : null;

  // 解析 class 包含 datalist 的表格，尋找包含「個股名稱」「投資比例」「持有股數」的表格
  const tables = html.match(/<table[^>]*datalist[^>]*>[\s\S]*?<\/table>/gi) || [];
  const holdings = [];

  for (const tbl of tables) {
    if (!tbl.includes('個股名稱') && !tbl.includes('持有股數')) continue;
    const rows = [...tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    for (const r of rows) {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
      );
      if (cells.length < 3) continue;
      const rawName = cells[0];
      const weightPct = parseNum(cells[1]);
      const shares = parseNum(cells[2]);
      if (!rawName || weightPct == null) continue;

      const m = rawName.match(/^(.+?)\(([0-9A-Za-z.\-]+)\)$/);
      const name = m ? m[1].trim() : rawName;
      const code = m ? m[2].replace(/\.TWO?$/i, '').trim() : '';
      holdings.push({
        code,
        name,
        weightPct,
        shares: shares != null ? Math.round(shares) : null,
        lots: shares != null ? Math.round(shares / 1000) : null,
      });
    }
    if (holdings.length > 0) break;
  }

  return {
    symbol: cleanSym,
    asOfDate,
    count: holdings.length,
    holdings: holdings.slice(0, 25),
    source: 'MoneyDJ（投信每日揭露）',
  };
}
