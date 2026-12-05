const CNA_FINANCE_RSS = 'https://feeds.feedburner.com/rsscna/finance';
const GOOGLE_NEWS_FINANCE_RSS =
  'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=zh-TW&gl=TW&ceid=TW:zh-Hant';
const MAX_ITEMS = 25;
const LOTTERY_HEADLINE = /威力彩|今彩\s*539|大樂透|雙贏彩|賓果賓果|(?:台|臺)彩(?:開獎|獎號)|彩券開獎/;

function decodeXmlEntities(text) {
  if (!text) return '';
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = re.exec(block);
  return match ? decodeXmlEntities(match[1]) : '';
}

export function parseRssItems(xml, defaultSource) {
  if (!xml || typeof xml !== 'string') return [];
  const items = [];
  const seen = new Set();
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const publication = Date.parse(extractTag(block, 'pubDate'));
    const pubDate = Number.isFinite(publication) ? new Date(publication).toISOString() : null;
    const category = extractTag(block, 'category') || '財經';
    const source = extractTag(block, 'source') || defaultSource;
    if (!title || !/^https?:\/\//i.test(link) || LOTTERY_HEADLINE.test(title) || seen.has(link)) continue;
    seen.add(link);
    items.push({ title, link, pubDate, category, source });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

async function fetchRss(url, defaultSource, fetcher) {
  const response = await fetcher(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) {
    throw new Error(`RSS HTTP ${response.status}`);
  }
  const xml = await response.text();
  const items = parseRssItems(xml, defaultSource);
  if (items.length === 0) {
    throw new Error('RSS feed returned 0 items');
  }
  return items;
}

export async function fetchFinanceNews({ fetcher = fetch, now = Date.now() } = {}) {
  const checkedAt = new Date(now).toISOString();
  const errors = [];

  try {
    const items = await fetchRss(CNA_FINANCE_RSS, '中央社', fetcher);
    return { items, checkedAt };
  } catch (err) {
    errors.push(`CNA: ${err?.message || 'failed'}`);
  }

  try {
    const items = await fetchRss(GOOGLE_NEWS_FINANCE_RSS, 'Google News 財經', fetcher);
    return { items, checkedAt };
  } catch (err) {
    errors.push(`GoogleNews: ${err?.message || 'failed'}`);
  }

  return {
    items: [],
    checkedAt,
    error: errors.join('; '),
  };
}
