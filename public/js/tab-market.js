// ② 市場分頁（完整保留網站 A 看盤 / 搜尋 / 互動日 K 線 / 18 大族群 / 熱力圖 / 三大法人 / 美股 / 匯率 / 新聞 / ETF 回測）
// 嚴禁 iframe；深炭黑極簡終端風格 (#121212 / #1c1c1c / 1px #2c2c2c / 2px 細條 / 台股紅漲綠跌)；390px 無水平溢出

const HERO_ITEMS = [
  { id: 'tse:t00', market: 'tse', symbol: 't00', name: '加權指數', isIndex: true },
  { id: 'otc:o00', market: 'otc', symbol: 'o00', name: '櫃買指數', isIndex: true },
  { id: 'tse:2330', market: 'tse', symbol: '2330', name: '台積電' },
  { id: 'tse:0050', market: 'tse', symbol: '0050', name: '元大台灣50' },
];
const ACTIVE_ETF_PAGE_SIZE = 15;
const NEWS_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function formatNewsTime(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '時間未提供';
  const parts = Object.fromEntries(NEWS_TIME.formatToParts(time).map((part) => [part.type, part.value]));
  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute} 台北`;
}

const TW_SECTORS = [
  { key: 'watchlist', label: '★ 我的自選', items: [] },
  {
    key: 'active_etf', label: '主動式 ETF', items: [],
  },
  {
    key: 'semi', label: '半導體',
    items: [
      { id: 'tse:2330', market: 'tse', symbol: '2330', name: '台積電' },
      { id: 'tse:2454', market: 'tse', symbol: '2454', name: '聯發科' },
      { id: 'tse:2303', market: 'tse', symbol: '2303', name: '聯電' },
      { id: 'tse:3711', market: 'tse', symbol: '3711', name: '日月光投控' },
      { id: 'tse:2379', market: 'tse', symbol: '2379', name: '瑞昱' },
      { id: 'tse:3034', market: 'tse', symbol: '3034', name: '聯詠' },
      { id: 'tse:6770', market: 'tse', symbol: '6770', name: '力積電' },
    ],
  },
  {
    key: 'ai', label: 'AI 伺服器',
    items: [
      { id: 'tse:2317', market: 'tse', symbol: '2317', name: '鴻海' },
      { id: 'tse:2382', market: 'tse', symbol: '2382', name: '廣達' },
      { id: 'tse:3231', market: 'tse', symbol: '3231', name: '緯創' },
      { id: 'tse:6669', market: 'tse', symbol: '6669', name: '緯穎' },
      { id: 'tse:2357', market: 'tse', symbol: '2357', name: '華碩' },
      { id: 'tse:2376', market: 'tse', symbol: '2376', name: '技嘉' },
      { id: 'tse:4938', market: 'tse', symbol: '4938', name: '和碩' },
    ],
  },
  {
    key: 'fin', label: '金融保險',
    items: [
      { id: 'tse:2881', market: 'tse', symbol: '2881', name: '富邦金' },
      { id: 'tse:2882', market: 'tse', symbol: '2882', name: '國泰金' },
      { id: 'tse:2891', market: 'tse', symbol: '2891', name: '中信金' },
      { id: 'tse:2886', market: 'tse', symbol: '2886', name: '兆豐金' },
      { id: 'tse:2884', market: 'tse', symbol: '2884', name: '玉山金' },
      { id: 'tse:2885', market: 'tse', symbol: '2885', name: '元大金' },
      { id: 'tse:2892', market: 'tse', symbol: '2892', name: '第一金' },
    ],
  },
  {
    key: 'etf', label: '熱門 ETF',
    items: [
      { id: 'tse:0050', market: 'tse', symbol: '0050', name: '元大台灣50' },
      { id: 'tse:0056', market: 'tse', symbol: '0056', name: '元大高股息' },
      { id: 'tse:00878', market: 'tse', symbol: '00878', name: '國泰永續高股息' },
      { id: 'tse:00919', market: 'tse', symbol: '00919', name: '群益台灣精選高息' },
      { id: 'tse:006208', market: 'tse', symbol: '006208', name: '富邦台50' },
      { id: 'tse:00713', market: 'tse', symbol: '00713', name: '元大台灣高息低波' },
      { id: 'tse:00929', market: 'tse', symbol: '00929', name: '復華台灣科技優息' },
    ],
  },
  {
    key: 'ship', label: '航運',
    items: [
      { id: 'tse:2603', market: 'tse', symbol: '2603', name: '長榮' },
      { id: 'tse:2609', market: 'tse', symbol: '2609', name: '陽明' },
      { id: 'tse:2615', market: 'tse', symbol: '2615', name: '萬海' },
      { id: 'tse:2618', market: 'tse', symbol: '2618', name: '長榮航' },
      { id: 'tse:2610', market: 'tse', symbol: '2610', name: '華航' },
      { id: 'tse:2606', market: 'tse', symbol: '2606', name: '裕民' },
    ],
  },
  {
    key: 'pcb', label: '電子零組件',
    items: [
      { id: 'tse:2308', market: 'tse', symbol: '2308', name: '台達電' },
      { id: 'tse:2327', market: 'tse', symbol: '2327', name: '國巨' },
      { id: 'tse:3037', market: 'tse', symbol: '3037', name: '欣興' },
      { id: 'tse:2383', market: 'tse', symbol: '2383', name: '台光電' },
      { id: 'tse:2368', market: 'tse', symbol: '2368', name: '金像電' },
      { id: 'tse:3017', market: 'tse', symbol: '3017', name: '奇鋐' },
    ],
  },
  {
    key: 'opto', label: '光電面板',
    items: [
      { id: 'tse:3008', market: 'tse', symbol: '3008', name: '大立光' },
      { id: 'tse:2409', market: 'tse', symbol: '2409', name: '友達' },
      { id: 'tse:3481', market: 'tse', symbol: '3481', name: '群創' },
      { id: 'tse:2393', market: 'tse', symbol: '2393', name: '億光' },
      { id: 'tse:3406', market: 'tse', symbol: '3406', name: '玉晶光' },
    ],
  },
  {
    key: 'telecom', label: '通信網路',
    items: [
      { id: 'tse:2412', market: 'tse', symbol: '2412', name: '中華電' },
      { id: 'tse:3045', market: 'tse', symbol: '3045', name: '台灣大' },
      { id: 'tse:4904', market: 'tse', symbol: '4904', name: '遠傳' },
      { id: 'tse:2345', market: 'tse', symbol: '2345', name: '智邦' },
      { id: 'tse:5388', market: 'tse', symbol: '5388', name: '中磊' },
    ],
  },
  {
    key: 'power', label: '重電綠能',
    items: [
      { id: 'tse:1513', market: 'tse', symbol: '1513', name: '中興電' },
      { id: 'tse:1519', market: 'tse', symbol: '1519', name: '華城' },
      { id: 'tse:1503', market: 'tse', symbol: '1503', name: '士電' },
      { id: 'tse:1504', market: 'tse', symbol: '1504', name: '東元' },
      { id: 'tse:1514', market: 'tse', symbol: '1514', name: '亞力' },
      { id: 'tse:6806', market: 'tse', symbol: '6806', name: '森崴能源' },
    ],
  },
  {
    key: 'steel', label: '鋼鐵',
    items: [
      { id: 'tse:2002', market: 'tse', symbol: '2002', name: '中鋼' },
      { id: 'tse:2006', market: 'tse', symbol: '2006', name: '東和鋼鐵' },
      { id: 'tse:2014', market: 'tse', symbol: '2014', name: '中鴻' },
      { id: 'tse:2027', market: 'tse', symbol: '2027', name: '大成鋼' },
      { id: 'tse:2031', market: 'tse', symbol: '2031', name: '新光鋼' },
    ],
  },
  {
    key: 'chem', label: '塑化油電',
    items: [
      { id: 'tse:1301', market: 'tse', symbol: '1301', name: '台塑' },
      { id: 'tse:1303', market: 'tse', symbol: '1303', name: '南亞' },
      { id: 'tse:1326', market: 'tse', symbol: '1326', name: '台化' },
      { id: 'tse:6505', market: 'tse', symbol: '6505', name: '台塑化' },
      { id: 'tse:1312', market: 'tse', symbol: '1312', name: '國喬' },
    ],
  },
  {
    key: 'bio', label: '生技醫療',
    items: [
      { id: 'otc:6446', market: 'otc', symbol: '6446', name: '藥華藥' },
      { id: 'tse:6472', market: 'tse', symbol: '6472', name: '保瑞' },
      { id: 'tse:1795', market: 'tse', symbol: '1795', name: '美時' },
      { id: 'otc:4743', market: 'otc', symbol: '4743', name: '合一' },
      { id: 'otc:4123', market: 'otc', symbol: '4123', name: '晟德' },
    ],
  },
  {
    key: 'food', label: '食品內需',
    items: [
      { id: 'tse:1216', market: 'tse', symbol: '1216', name: '統一' },
      { id: 'tse:1210', market: 'tse', symbol: '1210', name: '大成' },
      { id: 'tse:1227', market: 'tse', symbol: '1227', name: '佳格' },
      { id: 'tse:1229', market: 'tse', symbol: '1229', name: '聯華' },
      { id: 'tse:2912', market: 'tse', symbol: '2912', name: '統一超' },
    ],
  },
  {
    key: 'const', label: '營建建材',
    items: [
      { id: 'tse:2542', market: 'tse', symbol: '2542', name: '興富發' },
      { id: 'tse:2501', market: 'tse', symbol: '2501', name: '國建' },
      { id: 'tse:2520', market: 'tse', symbol: '2520', name: '冠德' },
      { id: 'tse:1101', market: 'tse', symbol: '1101', name: '台泥' },
      { id: 'tse:1102', market: 'tse', symbol: '1102', name: '亞泥' },
    ],
  },
  {
    key: 'tour', label: '觀光餐飲',
    items: [
      { id: 'tse:2727', market: 'tse', symbol: '2727', name: '王品' },
      { id: 'tse:2707', market: 'tse', symbol: '2707', name: '晶華' },
      { id: 'tse:2723', market: 'tse', symbol: '2723', name: '美食-KY' },
      { id: 'tse:2731', market: 'tse', symbol: '2731', name: '雄獅' },
      { id: 'tse:5706', market: 'tse', symbol: '5706', name: '鳳凰' },
    ],
  },
  {
    key: 'auto', label: '汽車電動車',
    items: [
      { id: 'tse:2207', market: 'tse', symbol: '2207', name: '和泰車' },
      { id: 'tse:2201', market: 'tse', symbol: '2201', name: '裕隆' },
      { id: 'tse:2204', market: 'tse', symbol: '2204', name: '中華' },
      { id: 'tse:1319', market: 'tse', symbol: '1319', name: '東陽' },
      { id: 'tse:2227', market: 'tse', symbol: '2227', name: '裕日車' },
    ],
  },
  {
    key: 'textile', label: '紡織製鞋',
    items: [
      { id: 'tse:1476', market: 'tse', symbol: '1476', name: '儒鴻' },
      { id: 'tse:1477', market: 'tse', symbol: '1477', name: '聚陽' },
      { id: 'tse:9910', market: 'tse', symbol: '9910', name: '豐泰' },
      { id: 'tse:9904', market: 'tse', symbol: '9904', name: '寶成' },
      { id: 'tse:1402', market: 'tse', symbol: '1402', name: '遠東新' },
    ],
  },
  {
    key: 'soft', label: '資訊軟體',
    items: [
      { id: 'tse:3029', market: 'tse', symbol: '3029', name: '零壹' },
      { id: 'tse:2453', market: 'tse', symbol: '2453', name: '凌群' },
      { id: 'tse:6214', market: 'tse', symbol: '6214', name: '精誠' },
      { id: 'tse:5203', market: 'tse', symbol: '5203', name: '訊連' },
      { id: 'tse:6112', market: 'tse', symbol: '6112', name: '邁達特' },
    ],
  },
];

const US_INDICES = [
  { symbol: '^GSPC', name: 'S&P 500' },
  { symbol: '^NDX', name: 'Nasdaq 100' },
  { symbol: '^IXIC', name: 'Nasdaq' },
  { symbol: '^DJI', name: '道瓊工業' },
  { symbol: '^SOX', name: '費城半導體' },
  { symbol: '^VIX', name: 'VIX 恐慌' },
];

const US_STOCKS = [
  { symbol: 'NVDA', name: '輝達 NVIDIA' },
  { symbol: 'AMD', name: '超微 AMD' },
  { symbol: 'AAPL', name: '蘋果 Apple' },
  { symbol: 'MSFT', name: '微軟 Microsoft' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'AMZN', name: '亞馬遜 Amazon' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'AVGO', name: '博通 Broadcom' },
  { symbol: 'TSLA', name: '特斯拉 Tesla' },
  { symbol: 'TSM', name: '台積電 ADR' },
  { symbol: 'SPY', name: 'S&P 500 ETF' },
  { symbol: 'QQQ', name: 'Nasdaq 100 ETF' },
  { symbol: 'DIA', name: '道瓊 ETF' },
];

const FX_ITEMS = [
  { symbol: 'TWD=X', name: '美元 / 台幣', unit: 'TWD' },
  { symbol: 'JPY=X', name: '美元 / 日圓', unit: 'JPY' },
  { symbol: 'JPYTWD=X', name: '日圓 / 台幣（交叉）', unit: 'TWD' },
  { symbol: '^VIX', name: 'VIX 恐慌指數', unit: 'pts' },
];

const BACKTEST_ETFS = [
  { symbol: '0050.TW', name: '元大台灣50', group: '台股' },
  { symbol: '0056.TW', name: '元大高股息', group: '台股' },
  { symbol: '00878.TW', name: '國泰永續高股息', group: '台股' },
  { symbol: '006208.TW', name: '富邦台50', group: '台股' },
  { symbol: '00919.TW', name: '群益台灣精選高息', group: '台股' },
  { symbol: '00713.TW', name: '元大台灣高息低波', group: '台股' },
  { symbol: 'SPY', name: 'SPDR S&P 500', group: '美股' },
  { symbol: 'QQQ', name: 'Invesco QQQ', group: '美股' },
  { symbol: 'VOO', name: 'Vanguard S&P 500', group: '美股' },
  { symbol: 'VTI', name: 'Vanguard 全美股', group: '美股' },
  { symbol: 'SOXX', name: 'iShares 半導體', group: '美股' },
  { symbol: 'SMH', name: 'VanEck 半導體', group: '美股' },
];

const SERIES_COLORS = ['#e8b84b', '#58a6ff', '#e05252', '#34a853'];

function injectMarketStyles() {
  if (document.getElementById('tw-market-tab-styles')) return;
  const style = document.createElement('style');
  style.id = 'tw-market-tab-styles';
  style.textContent = `
    .mkt-root {
      color: #e8e8e8;
      font-size: 13px;
      line-height: 1.45;
      box-sizing: border-box;
      width: 100%;
      max-width: 100%;
    }
    .mkt-root *, .mkt-root *::before, .mkt-root *::after {
      box-sizing: border-box;
    }
    .mkt-num {
      font-variant-numeric: tabular-nums;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .mkt-up { color: #e05252; }
    .mkt-down { color: #34a853; }
    .mkt-flat { color: #9a9a9a; }
    .mkt-muted { color: #8a8a8a; }
    .mkt-pill-bar {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 6px;
      margin-bottom: 10px;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
      border-bottom: 1px solid #2c2c2c;
    }
    .mkt-pill-bar::-webkit-scrollbar { display: none; }
    .mkt-pill {
      flex: 0 0 auto;
      background: #1c1c1c;
      color: #b0b0b0;
      border: 1px solid #2c2c2c;
      border-radius: 4px;
      padding: 6px 11px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s, color 0.15s, border-color 0.15s;
    }
    .mkt-pill:hover { background: #252525; color: #e8e8e8; }
    .mkt-pill.active {
      background: #2a2a2a;
      color: #f5f5f5;
      border-color: #666;
      font-weight: 600;
    }
    .mkt-card {
      background: #1c1c1c;
      border: 1px solid #2c2c2c;
      border-radius: 6px;
      padding: 12px;
      margin-bottom: 10px;
      min-width: 0;
    }
    .mkt-card-title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: #e8e8e8;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }
    .mkt-hero-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    @media (min-width: 640px) {
      .mkt-hero-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    .mkt-hero-card {
      background: #1c1c1c;
      border: 1px solid #2c2c2c;
      border-radius: 6px;
      padding: 10px;
      cursor: pointer;
      min-width: 0;
      transition: border-color 0.15s, background 0.15s;
    }
    .mkt-hero-card:hover { background: #222; }
    .mkt-hero-card.selected { border-color: #888; background: #222; }
    .mkt-hero-name { font-size: 12px; color: #b0b0b0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mkt-hero-price { font-size: 17px; font-weight: 700; margin: 3px 0 2px; }
    .mkt-hero-chg { font-size: 11px; }
    .mkt-btn {
      background: #242424;
      color: #e8e8e8;
      border: 1px solid #383838;
      border-radius: 4px;
      padding: 5px 9px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .mkt-btn:hover { background: #2f2f2f; }
    .mkt-btn.primary {
      background: #2e2418;
      border-color: #9e7338;
      color: #f3c87a;
    }
    .mkt-btn.primary:hover { background: #3b2d1c; }
    .mkt-btn.sm { padding: 3px 7px; font-size: 11px; }
    .mkt-btn.active { background: #333; border-color: #777; color: #fff; }
    .mkt-input, .mkt-select {
      background: #141414;
      color: #e8e8e8;
      border: 1px solid #333;
      border-radius: 4px;
      padding: 6px 9px;
      font-size: 12px;
      min-width: 0;
    }
    .mkt-input:focus, .mkt-select:focus { outline: none; border-color: #666; }
    .mkt-chart-wrap {
      position: relative;
      width: 100%;
      height: 240px;
      background: #141414;
      border: 1px solid #262626;
      border-radius: 4px;
      overflow: hidden;
    }
    .mkt-chart-wrap canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    .mkt-chart-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 8px;
    }
    .mkt-btn-group {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      align-items: center;
    }
    .mkt-ohlc-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11px;
      color: #aaa;
      margin-bottom: 6px;
    }
    .mkt-check-label {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 11px;
      color: #bbb;
      cursor: pointer;
    }
    .mkt-search-wrap {
      position: relative;
      margin-bottom: 10px;
    }
    .mkt-search-results {
      margin-top: 6px;
      border: 1px solid #2c2c2c;
      border-radius: 4px;
      background: #161616;
      max-height: 240px;
      overflow-y: auto;
    }
    .mkt-search-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 7px 9px;
      border-bottom: 1px solid #242424;
    }
    .mkt-search-row:last-child { border-bottom: none; }
    .mkt-table-wrap {
      width: 100%;
      overflow-x: auto;
    }
    .mkt-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .mkt-table th, .mkt-table td {
      padding: 7px 5px;
      border-bottom: 1px solid #252525;
      text-align: right;
      white-space: nowrap;
    }
    .mkt-table th:first-child, .mkt-table td:first-child { text-align: left; }
    .mkt-table th { color: #888; font-weight: 500; font-size: 11px; }
    .mkt-table tr:hover td { background: #222; }
    .mkt-heatmap {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(102px, 1fr));
      gap: 6px;
    }
    .mkt-heat-tile {
      border-radius: 4px;
      padding: 8px 6px;
      border: 1px solid rgba(255,255,255,0.08);
      cursor: pointer;
      min-width: 0;
      text-align: center;
    }
    .mkt-flows-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (min-width: 640px) {
      .mkt-flows-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    .mkt-flow-box {
      background: #151515;
      border: 1px solid #262626;
      border-radius: 4px;
      padding: 8px;
    }
    .mkt-bar-track {
      height: 2px;
      width: 100%;
      background: #2a2a2a;
      margin-top: 6px;
      overflow: hidden;
    }
    .mkt-bar-fill { height: 100%; }
    .mkt-news-item {
      padding: 9px 0;
      border-bottom: 1px solid #262626;
    }
    .mkt-news-item:last-child { border-bottom: none; }
    .mkt-news-link {
      color: #e6e6e6;
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
      display: block;
    }
    .mkt-news-link:hover { color: #f3c87a; }
    .mkt-news-meta { font-size: 11px; color: #888; margin-top: 3px; }
    .mkt-chip-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-bottom: 8px;
    }
    .mkt-chip {
      background: #161616;
      border: 1px solid #303030;
      color: #bbb;
      border-radius: 4px;
      padding: 4px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .mkt-chip.selected {
      background: #2b2418;
      border-color: #a67c37;
      color: #f3c87a;
    }
    .mkt-form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 8px;
    }
    @media (min-width: 640px) {
      .mkt-form-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    .mkt-field label {
      display: block;
      font-size: 11px;
      color: #888;
      margin-bottom: 3px;
    }
    .mkt-field input, .mkt-field select { width: 100%; }
    .mkt-star {
      background: none;
      border: none;
      color: #666;
      cursor: pointer;
      padding: 2px 4px;
      font-size: 14px;
      line-height: 1;
    }
    .mkt-star.on { color: #e8b84b; }
    .mkt-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 11px;
      margin-bottom: 6px;
    }
    .mkt-legend-item { display: inline-flex; align-items: center; gap: 4px; }
    .mkt-dot { width: 8px; height: 2px; display: inline-block; }
  `;
  document.head.appendChild(style);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n, digits = 2) {
  if (n == null || n === '' || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(n) {
  if (n == null || n === '' || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  if (v > 0) return `▲ +${v.toFixed(2)}%`;
  if (v < 0) return `▼ −${Math.abs(v).toFixed(2)}%`;
  return '0.00%';
}

function getThemeColors() {
  const isUs = document.documentElement.dataset.colorScheme === 'us';
  return {
    bg: '#231E1A',
    grid: 'rgba(111, 98, 79, 0.22)',
    axis: '#A89E91',
    up: isUs ? '#4FA876' : '#E0615A',
    down: isUs ? '#E0615A' : '#4FA876',
    upRgba: isUs ? 'rgba(79, 168, 118,' : 'rgba(224, 97, 90,',
    downRgba: isUs ? 'rgba(224, 97, 90,' : 'rgba(79, 168, 118,',
    ma5: '#D4A24F',
    ma20: '#C2A383',
  };
}

function volumeLots(v, unit) {
  if (v == null || !Number.isFinite(Number(v)) || Number(v) < 0 || !['lots', 'shares'].includes(unit)) return null;
  return unit === 'shares' ? Number(v) / 1000 : Number(v);
}

function fmtVol(v, unit) {
  const lots = volumeLots(v, unit);
  return lots == null ? '—' : `${lots.toLocaleString('zh-TW', { maximumFractionDigits: 0 })} 張`;
}

function chgClass(n) {
  if (!Number.isFinite(Number(n)) || Number(n) === 0) return 'mkt-flat';
  return Number(n) > 0 ? 'mkt-up' : 'mkt-down';
}

function heatBg(pct) {
  if (!Number.isFinite(Number(pct))) return '#202020';
  const v = Number(pct);
  if (v >= 5) return 'rgba(224, 82, 82, 0.55)';
  if (v >= 2) return 'rgba(224, 82, 82, 0.35)';
  if (v > 0) return 'rgba(224, 82, 82, 0.18)';
  if (v <= -5) return 'rgba(52, 168, 83, 0.55)';
  if (v <= -2) return 'rgba(52, 168, 83, 0.35)';
  if (v < 0) return 'rgba(52, 168, 83, 0.18)';
  return '#222222';
}

function normalizeQuote(raw, fallback = {}) {
  if (!raw) return null;
  const price = Number(raw.price ?? raw.close ?? raw.z ?? raw.regularMarketPrice);
  const prevClose = Number(raw.prevClose ?? raw.y ?? raw.previousClose ?? raw.regularMarketPreviousClose);
  let change = raw.change != null ? Number(raw.change) : (Number.isFinite(price) && Number.isFinite(prevClose) ? price - prevClose : NaN);
  let changePct = raw.changePct ?? raw.changePercent ?? raw.pct;
  changePct = changePct != null ? Number(changePct) : (Number.isFinite(change) && Number.isFinite(prevClose) && prevClose > 0 ? (change / prevClose) * 100 : NaN);
  return {
    id: raw.id || fallback.id || '',
    symbol: raw.symbol || fallback.symbol || '',
    name: raw.name || fallback.name || fallback.symbol || '',
    market: raw.market || fallback.market || 'tse',
    price: Number.isFinite(price) ? price : NaN,
    prevClose: Number.isFinite(prevClose) ? prevClose : NaN,
    change: Number.isFinite(change) ? change : NaN,
    changePct: Number.isFinite(changePct) ? changePct : NaN,
    open: Number(raw.open ?? raw.o),
    high: Number(raw.high ?? raw.h),
    low: Number(raw.low ?? raw.l),
    volume: Number(raw.volume ?? raw.v ?? raw.vol ?? NaN),
    volumeUnit: raw.volumeUnit,
    source: raw.source,
    at: raw.at || Date.now(),
  };
}

function readStoreQuote(store, localQuotes, id) {
  const map = store?.state?.twQuotes;
  const lowerId = String(id || '').toLowerCase();
  let raw = null;
  if (map instanceof Map) raw = map.get(lowerId) || map.get(id);
  else if (map && typeof map === 'object') raw = map[lowerId] || map[id];
  if (!raw && localQuotes.has(id)) raw = localQuotes.get(id);
  if (!raw && localQuotes.has(lowerId)) raw = localQuotes.get(lowerId);
  return raw ? normalizeQuote(raw, { id }) : null;
}

function normalizeHistoryRows(payload) {
  const arr = Array.isArray(payload)
    ? payload
    : (payload?.rows || payload?.data || payload?.candles || payload?.history || []);
  return arr
    .map((r) => ({
      date: String(r.date || r.time || r.t || '').slice(0, 10),
      open: Number(r.open ?? r.o ?? r.close ?? r.c),
      high: Number(r.high ?? r.h ?? r.close ?? r.c),
      low: Number(r.low ?? r.l ?? r.close ?? r.c),
      close: Number(r.close ?? r.c),
      volume: Number(r.volume ?? r.v ?? NaN),
    }))
    .filter((r) => r.date && Number.isFinite(r.close) && r.close > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function extractWatchlistSet(store) {
  const wl = store?.state?.watchlist;
  const set = new Set();
  if (!wl) return set;
  if (wl instanceof Set) {
    for (const item of wl) set.add(typeof item === 'string' ? item : item?.id);
  } else if (Array.isArray(wl)) {
    for (const item of wl) set.add(typeof item === 'string' ? item : item?.id);
  }
  return set;
}

function extractWatchlistItems(store) {
  const wl = store?.state?.watchlist;
  if (!wl) return [];
  const arr = wl instanceof Set ? [...wl] : (Array.isArray(wl) ? wl : []);
  return arr
    .map((item) => {
      if (typeof item === 'string') {
        const [market = 'tse', symbol = item] = item.includes(':') ? item.split(':') : ['tse', item];
        return { id: item.includes(':') ? item : `tse:${item}`, market, symbol, name: symbol };
      }
      const id = item.id || `${item.market || 'tse'}:${item.symbol}`;
      const [market = 'tse', symbol = ''] = id.split(':');
      return { id, market: item.market || market, symbol: item.symbol || symbol, name: item.name || symbol };
    })
    .filter((x) => x.id && x.symbol);
}

function calcMA(rows, period) {
  const out = new Array(rows.length).fill(null);
  let sum = 0;
  for (let i = 0; i < rows.length; i++) {
    sum += rows[i].close;
    if (i >= period) sum -= rows[i - period].close;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, Math.floor(rect.width || canvas.parentElement?.clientWidth || 340));
  const h = Math.max(160, Math.floor(rect.height || 240));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawCandlestickChart(canvas, allRows, opts) {
  const { ctx, w, h } = setupCanvas(canvas);
  const tc = getThemeColors();
  ctx.fillStyle = tc.bg;
  ctx.fillRect(0, 0, w, h);

  if (!allRows.length) {
    ctx.fillStyle = tc.axis;
    ctx.font = '12px Inter, "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('尚無歷史 K 線資料', w / 2, h / 2);
    return [];
  }

  const ma5All = calcMA(allRows, 5);
  const ma20All = calcMA(allRows, 20);
  const sliceCount = opts.range > 0 ? Math.min(opts.range, allRows.length) : allRows.length;
  const startIdx = allRows.length - sliceCount;
  const rows = allRows.slice(startIdx);
  const ma5 = ma5All.slice(startIdx);
  const ma20 = ma20All.slice(startIdx);

  const padL = 8;
  const padR = 54;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const volH = opts.showVol ? Math.floor((h - padT - padB) * 0.22) : 0;
  const priceH = h - padT - padB - (opts.showVol ? volH + 8 : 0);

  let minP = Infinity;
  let maxP = -Infinity;
  let maxV = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.low < minP) minP = r.low;
    if (r.high > maxP) maxP = r.high;
    if (opts.showMA5 && ma5[i] != null) {
      minP = Math.min(minP, ma5[i]);
      maxP = Math.max(maxP, ma5[i]);
    }
    if (opts.showMA20 && ma20[i] != null) {
      minP = Math.min(minP, ma20[i]);
      maxP = Math.max(maxP, ma20[i]);
    }
    if (r.volume > maxV) maxV = r.volume;
  }
  const padP = (maxP - minP) * 0.06 || maxP * 0.02 || 1;
  minP -= padP;
  maxP += padP;

  const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * priceH;
  const stepX = plotW / Math.max(rows.length, 1);
  const xOf = (i) => padL + (i + 0.5) * stepX;

  // Grid & Y labels（僅保留淡淡水平格線，12px 次要文字色）
  ctx.strokeStyle = tc.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = tc.axis;
  ctx.font = '12px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  for (let g = 0; g <= 4; g++) {
    const y = padT + (priceH * g) / 4;
    const val = maxP - ((maxP - minP) * g) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(val.toFixed(opts.digits ?? 2), padL + plotW + 6, y + 4);
  }

  // Candles
  const bodyW = Math.max(1.5, Math.min(10, stepX * 0.65));
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const x = xOf(i);
    const up = r.close >= r.open;
    const color = up ? tc.up : tc.down;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.25;

    ctx.beginPath();
    ctx.moveTo(x, yOf(r.high));
    ctx.lineTo(x, yOf(r.low));
    ctx.stroke();

    const yOpen = yOf(r.open);
    const yClose = yOf(r.close);
    const top = Math.min(yOpen, yClose);
    const bh = Math.max(1.2, Math.abs(yClose - yOpen));
    ctx.fillRect(x - bodyW / 2, top, bodyW, bh);

    if (opts.showVol && maxV > 0) {
      const vh = (r.volume / maxV) * volH;
      const vTop = padT + priceH + 8 + (volH - vh);
      ctx.fillStyle = up ? `${tc.upRgba}0.38)` : `${tc.downRgba}0.38)`;
      ctx.fillRect(x - bodyW / 2, vTop, bodyW, Math.max(1, vh));
    }
  }

  // MA overlays
  const drawLine = (arr, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] == null) continue;
      const x = xOf(i);
      const y = yOf(arr[i]);
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  if (opts.showMA5) drawLine(ma5, tc.ma5);
  if (opts.showMA20) drawLine(ma20, tc.ma20);

  // X date labels
  ctx.fillStyle = tc.axis;
  ctx.font = '12px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  const labelIndices = rows.length > 2
    ? [0, Math.floor(rows.length / 2), rows.length - 1]
    : [0];
  for (const idx of labelIndices) {
    const d = rows[idx]?.date?.slice(5) || '';
    const tx = Math.max(padL + 18, Math.min(padL + plotW - 18, xOf(idx)));
    ctx.fillText(d, tx, h - 6);
  }

  // Crosshair
  if (opts.hoverIdx != null && opts.hoverIdx >= 0 && opts.hoverIdx < rows.length) {
    const hx = xOf(opts.hoverIdx);
    const hy = yOf(rows[opts.hoverIdx].close);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, h - padB);
    ctx.moveTo(padL, hy);
    ctx.lineTo(padL + plotW, hy);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  return rows;
}

function drawLineChart(canvas, allRows, opts = {}) {
  const { ctx, w, h } = setupCanvas(canvas);
  const tc = getThemeColors();
  ctx.fillStyle = tc.bg;
  ctx.fillRect(0, 0, w, h);

  if (!allRows.length) {
    ctx.fillStyle = tc.axis;
    ctx.font = '12px Inter, "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('尚無歷史走勢資料', w / 2, h / 2);
    return [];
  }

  const sliceCount = opts.range > 0 ? Math.min(opts.range, allRows.length) : allRows.length;
  const rows = allRows.slice(allRows.length - sliceCount);
  const padL = 8;
  const padR = 56;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  let minP = Infinity;
  let maxP = -Infinity;
  for (const r of rows) {
    if (r.close < minP) minP = r.close;
    if (r.close > maxP) maxP = r.close;
  }
  const pad = (maxP - minP) * 0.08 || maxP * 0.02 || 1;
  minP -= pad;
  maxP += pad;

  const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * plotH;
  const xOf = (i) => padL + (rows.length > 1 ? (i / (rows.length - 1)) * plotW : plotW / 2);

  ctx.strokeStyle = tc.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = tc.axis;
  ctx.font = '12px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  for (let g = 0; g <= 4; g++) {
    const y = padT + (plotH * g) / 4;
    const val = maxP - ((maxP - minP) * g) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(val >= 1000 ? val.toFixed(0) : val.toFixed(2), padL + plotW + 6, y + 4);
  }

  const isUp = rows[rows.length - 1].close >= rows[0].close;
  const stroke = opts.color || (isUp ? tc.up : tc.down);

  ctx.beginPath();
  rows.forEach((r, i) => {
    const x = xOf(i);
    const y = yOf(r.close);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Area fill: 15% opacity gradient to 0
  ctx.lineTo(xOf(rows.length - 1), padT + plotH);
  ctx.lineTo(xOf(0), padT + plotH);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, isUp ? `${tc.upRgba}0.15)` : `${tc.downRgba}0.15)`);
  grad.addColorStop(1, 'rgba(28, 24, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = tc.axis;
  ctx.textAlign = 'center';
  const idxs = rows.length > 2 ? [0, Math.floor(rows.length / 2), rows.length - 1] : [0];
  for (const idx of idxs) {
    const tx = Math.max(padL + 18, Math.min(padL + plotW - 18, xOf(idx)));
    ctx.fillText(rows[idx].date.slice(5), tx, h - 6);
  }

  return rows;
}

function drawMultiLineChart(canvas, seriesList) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, w, h);

  const validSeries = seriesList.filter((s) => s.points?.length > 1);
  if (!validSeries.length) {
    ctx.fillStyle = '#777';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('請選擇 ETF 並執行回測', w / 2, h / 2);
    return;
  }

  const allDates = [...new Set(validSeries.flatMap((s) => s.points.map((p) => p.date)))].sort();
  let minV = Infinity;
  let maxV = -Infinity;
  for (const s of validSeries) {
    for (const p of s.points) {
      if (p.returnPct < minV) minV = p.returnPct;
      if (p.returnPct > maxV) maxV = p.returnPct;
    }
  }
  const pad = (maxV - minV) * 0.08 || 5;
  minV -= pad;
  maxV += pad;

  const padL = 8;
  const padR = 54;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const dateIdx = new Map(allDates.map((d, i) => [d, i]));
  const xOfDate = (d) => padL + (allDates.length > 1 ? (dateIdx.get(d) / (allDates.length - 1)) * plotW : plotW / 2);
  const yOf = (v) => padT + ((maxV - v) / (maxV - minV)) * plotH;

  // Grid & 0% line
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#777';
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'left';
  for (let g = 0; g <= 4; g++) {
    const y = padT + (plotH * g) / 4;
    const val = maxV - ((maxV - minV) * g) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(`${val >= 0 ? '+' : ''}${val.toFixed(1)}%`, padL + plotW + 4, y + 3);
  }
  if (minV < 0 && maxV > 0) {
    const y0 = yOf(0);
    ctx.strokeStyle = '#444';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y0);
    ctx.lineTo(padL + plotW, y0);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  validSeries.forEach((s, si) => {
    ctx.strokeStyle = SERIES_COLORS[si % SERIES_COLORS.length];
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    s.points.forEach((p, i) => {
      const x = xOfDate(p.date);
      const y = yOf(p.returnPct);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });

  ctx.fillStyle = '#777';
  ctx.textAlign = 'center';
  const idxs = allDates.length > 2 ? [0, Math.floor(allDates.length / 2), allDates.length - 1] : [0];
  for (const idx of idxs) {
    const d = allDates[idx];
    const tx = Math.max(padL + 22, Math.min(padL + plotW - 22, xOfDate(d)));
    ctx.fillText(d.slice(0, 7), tx, h - 6);
  }
}

function computeBacktestFromRows(rows, mode, principal) {
  if (!rows || rows.length < 2) return null;
  let shares = 0;
  let invested = 0;
  let lastMonth = '';
  const points = [];
  let peakVal = 0;
  let maxDD = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const month = r.date.slice(0, 7);
    if (mode === 'lump') {
      if (i === 0) {
        shares = principal / r.close;
        invested = principal;
      }
    } else if (month !== lastMonth) {
      shares += principal / r.close;
      invested += principal;
      lastMonth = month;
    }
    const value = shares * r.close;
    const returnPct = invested > 0 ? ((value - invested) / invested) * 100 : 0;
    if (value > peakVal) peakVal = value;
    const dd = peakVal > 0 ? ((peakVal - value) / peakVal) * 100 : 0;
    if (dd > maxDD) maxDD = dd;
    points.push({ date: r.date, value, invested, returnPct });
  }

  const last = points[points.length - 1];
  const years = Math.max(
    1 / 12,
    (Date.parse(rows[rows.length - 1].date) - Date.parse(rows[0].date)) / (365.25 * 86400000)
  );
  const totalRatio = last.invested > 0 ? last.value / last.invested : 1;
  const cagr = totalRatio > 0 ? (Math.pow(totalRatio, 1 / years) - 1) * 100 : 0;

  return {
    invested: last.invested,
    finalValue: last.value,
    totalReturnPct: last.returnPct,
    cagrPct: cagr,
    maxDrawdownPct: maxDD,
    points,
  };
}

function isoDateOffset(months) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10);
}

export function mountMarketTab(container, storeArg) {
  injectMarketStyles();
  const store = storeArg || window.TerminalStore || {
    state: { twQuotes: new Map(), watchlist: [], globalData: null },
    navigateTo() {},
    registerQuoteIds() {},
    toggleWatchlist() {},
  };

  const localState = {
    subTab: 'tw', // tw | us | fx | news | backtest
    // TW state
    selectedTw: { id: 'tse:2330', market: 'tse', symbol: '2330', name: '台積電' },
    twRange: 60,
    showMA5: true,
    showMA20: true,
    showVol: true,
    twHoverIdx: null,
    twRows: [],
    twLoading: false,
    sectorKey: 'semi',
    sortKey: 'changePct', // changePct | volume | symbol
    sortDir: 'desc',
    viewMode: 'table', // table | heatmap
    searchQuery: '',
    searchResults: [],
    searchLoading: false,
    activeEtfs: null,
    etfPage: 0,
    etfLoading: false,
    etfError: false,
    localQuotes: new Map(),
    historyCache: new Map(),
    // US state
    globalData: null,
    selectedUs: { symbol: '^GSPC', name: 'S&P 500' },
    usRange: 60,
    usRows: [],
    // FX state
    selectedFx: { symbol: 'TWD=X', name: '美元 / 台幣' },
    fxRange: 60,
    fxRows: [],
    // News state
    newsFilter: 'all', // all | tw | global
    newsExpanded: false,
    newsLoading: false,
    // Backtest state
    btSymbols: ['0050.TW', 'SPY'],
    btCustom: '',
    btMode: 'lump', // lump | dca
    btPrincipal: 100000,
    btPeriod: '3y', // 6m | 1y | 3y | 5y | custom
    btStart: isoDateOffset(36),
    btEnd: new Date().toISOString().slice(0, 10),
    btLoading: false,
    btResults: [],
    btError: '',
  };

  let searchTimer = null;
  let unsubscribe = null;
  let destroyed = false;
  const latestHistoryRequest = new Map();

  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function collectMarketQuoteIds() {
    const ids = new Set(HERO_ITEMS.map((x) => x.id));
    ids.add(localState.selectedTw.id);
    for (const item of getSectorItems()) ids.add(item.id);
    return [...ids];
  }

  async function syncMarketQuotes() {
    const ids = collectMarketQuoteIds();
    try {
      store.registerQuoteIds?.('market', ids);
    } catch {}
    // Fallback direct fetch for any missing quotes
    const missing = ids.filter((id) => !readStoreQuote(store, localState.localQuotes, id));
    if (!missing.length) return;
    try {
      const data = await fetchJson(`/api/quotes?ids=${encodeURIComponent(missing.join(','))}`);
      const list = Array.isArray(data) ? data : (data?.quotes || data?.items || Object.values(data || {}));
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && (item.id || item.symbol)) {
            const key = item.id || `${item.market || 'tse'}:${item.symbol}`;
            localState.localQuotes.set(key, item);
          }
        }
      } else if (data && typeof data === 'object') {
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object') localState.localQuotes.set(k, v);
        }
      }
      if (!destroyed) render();
    } catch {}
  }

  async function loadHistory(id, targetKey) {
    const request = Symbol(id);
    latestHistoryRequest.set(targetKey, request);
    if (localState.historyCache.has(id)) {
      const cached = localState.historyCache.get(id);
      localState[targetKey] = cached.rows;
      if (targetKey === 'twRows') localState.twVolumeSource = cached.source;
      if (targetKey === 'twRows') localState.twLoading = false;
      render();
      return;
    }
    if (targetKey === 'twRows') localState.twLoading = true;
    localState[targetKey] = [];
    if (targetKey === 'twRows') localState.twVolumeSource = null;
    render();
    try {
      const data = await fetchJson(`/api/history?id=${encodeURIComponent(id)}`);
      const rows = normalizeHistoryRows(data);
      localState.historyCache.set(id, { rows, source: data.source });
      if (latestHistoryRequest.get(targetKey) === request) {
        localState[targetKey] = rows;
        if (targetKey === 'twRows') localState.twVolumeSource = data.source;
      }
    } catch {
      if (latestHistoryRequest.get(targetKey) === request) localState[targetKey] = [];
    } finally {
      if (latestHistoryRequest.get(targetKey) === request) {
        if (targetKey === 'twRows') localState.twLoading = false;
        if (!destroyed) render();
      }
    }
  }

  async function loadActiveEtfs() {
    if (localState.activeEtfs || localState.etfLoading) return;
    localState.etfLoading = true;
    localState.etfError = false;
    try {
      const data = await fetchJson('/api/instruments?type=active_etf&limit=100');
      localState.activeEtfs = data.results.map((item) => ({
        ...item, id: `${item.market}:${item.symbol}`,
      }));
    } catch {
      localState.etfError = true;
    } finally {
      localState.etfLoading = false;
      if (!destroyed && localState.sectorKey === 'active_etf') {
        syncMarketQuotes();
        render();
      }
    }
  }

  async function loadGlobal() {
    if (store.state?.globalData) {
      localState.globalData = store.state.globalData;
      return;
    }
    if (localState.globalData) return;
    try {
      localState.globalData = await fetchJson('/api/global');
      if (!destroyed) render();
    } catch {}
  }

  async function loadNews(force = false) {
    if (localState.newsLoading) return;
    localState.newsLoading = true;
    render();
    try {
      await store.fetchNews(force);
    } finally {
      localState.newsLoading = false;
      if (!destroyed) render();
    }
  }

  async function runBacktest() {
    if (!localState.btSymbols.length) return;
    localState.btLoading = true;
    localState.btError = '';
    render();

    const end = localState.btPeriod === 'custom' ? localState.btEnd : new Date().toISOString().slice(0, 10);
    const monthsMap = { '6m': 6, '1y': 12, '3y': 36, '5y': 60 };
    const start = localState.btPeriod === 'custom'
      ? localState.btStart
      : isoDateOffset(monthsMap[localState.btPeriod] || 36);

    try {
      const results = await Promise.all(
        localState.btSymbols.map(async (sym) => {
          let rows = [];
          try {
            const res = await fetchJson(
              `/api/backtest?symbol=${encodeURIComponent(sym)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
            );
            rows = normalizeHistoryRows(res);
          } catch {
            const hist = await fetchJson(`/api/history?id=${encodeURIComponent(sym)}`);
            rows = normalizeHistoryRows(hist).filter((r) => r.date >= start && r.date <= end);
          }
          const metrics = computeBacktestFromRows(rows, localState.btMode, Number(localState.btPrincipal) || 100000);
          const preset = BACKTEST_ETFS.find((e) => e.symbol === sym);
          return {
            symbol: sym,
            name: preset?.name || sym,
            metrics,
          };
        })
      );
      localState.btResults = results.filter((r) => r.metrics);
      if (!localState.btResults.length) {
        localState.btError = '查無回測區間資料，請調整標的或日期範圍。';
      }
    } catch (err) {
      localState.btError = `回測執行失敗：${err.message}`;
    } finally {
      localState.btLoading = false;
      if (!destroyed) render();
    }
  }

  function lookupGlobalQuote(symbol) {
    const gd = store.state?.globalData || localState.globalData;
    if (!gd) return null;
    const pools = [
      ...(Array.isArray(gd.indices) ? gd.indices : []),
      ...(Array.isArray(gd.stocks) ? gd.stocks : []),
      ...(Array.isArray(gd.us) ? gd.us : []),
      ...(Array.isArray(gd.fx) ? gd.fx : []),
      ...(Array.isArray(gd.items) ? gd.items : []),
    ];
    const found = pools.find((x) => x?.symbol === symbol || x?.id === symbol);
    if (found) return normalizeQuote(found, { symbol });
    if (gd[symbol] && typeof gd[symbol] === 'object') return normalizeQuote(gd[symbol], { symbol });
    if (gd.quotes && gd.quotes[symbol]) return normalizeQuote(gd.quotes[symbol], { symbol });
    return null;
  }

  function getSectorItems() {
    if (localState.sectorKey === 'watchlist') return extractWatchlistItems(store);
    if (localState.sectorKey === 'active_etf') {
      const start = localState.etfPage * ACTIVE_ETF_PAGE_SIZE;
      return (localState.activeEtfs ?? []).slice(start, start + ACTIVE_ETF_PAGE_SIZE);
    }
    const sec = TW_SECTORS.find((s) => s.key === localState.sectorKey);
    return sec ? sec.items : [];
  }

  function renderEtfPages() {
    if (localState.etfLoading) return '<p class="mkt-muted">載入主動式 ETF 清單…</p>';
    if (localState.etfError) return '<button class="mkt-btn sm" data-action="retry-etfs">清單載入失敗，再試一次</button>';
    const count = localState.activeEtfs?.length ?? 0;
    if (!count) return '<p class="mkt-muted">目前清單沒有主動式 ETF。</p>';
    const pages = Math.ceil(count / ACTIVE_ETF_PAGE_SIZE);
    return `<div class="mkt-btn-group">
      <button class="mkt-btn sm" data-action="etf-page" data-step="-1" ${localState.etfPage === 0 ? 'disabled' : ''}>上一頁</button>
      <span class="mkt-muted">第 ${localState.etfPage + 1} / ${pages} 頁，共 ${count} 檔</span>
      <button class="mkt-btn sm" data-action="etf-page" data-step="1" ${localState.etfPage + 1 === pages ? 'disabled' : ''}>下一頁</button>
    </div>`;
  }

  function renderTwSubTab() {
    const wlSet = extractWatchlistSet(store);
    const sel = localState.selectedTw;
    const selQ = readStoreQuote(store, localState.localQuotes, sel.id);
    const lastRow = localState.twRows[localState.twRows.length - 1];
    const hoverRow = localState.twHoverIdx != null
      ? localState.twRows.slice(-(localState.twRange || localState.twRows.length))[localState.twHoverIdx]
      : lastRow;
    const livePrice = Number.isFinite(selQ?.price) ? selQ.price : lastRow?.close;
    const isFav = wlSet.has(sel.id);

    const fut = store.state?.futures || null;
    const futCls = chgClass(fut?.change);
    const futCardHtml = `
      <div class="mkt-hero-card">
        <div class="mkt-hero-name">台指近月 <span class="mkt-muted mkt-num">${esc(fut ? `${fut.session} ${fut.time || ''}` : 'TXF')}</span></div>
        <div class="mkt-hero-price mkt-num ${futCls}">${fut ? fmtNum(fut.price, 0) : '—'}</div>
        <div class="mkt-hero-chg mkt-num ${futCls}">${fut ? `${fut.change >= 0 ? '+' : '−'}${fmtNum(Math.abs(fut.change), 0)} (${fmtPct(fut.changePct)})` : '載入中…'}</div>
      </div>
    `;

    const heroHtml = HERO_ITEMS.map((item) => {
      const q = readStoreQuote(store, localState.localQuotes, item.id);
      const cls = chgClass(q?.change);
      return `
        <div class="mkt-hero-card ${sel.id === item.id ? 'selected' : ''}" data-action="select-tw" data-id="${esc(item.id)}" data-market="${esc(item.market)}" data-symbol="${esc(item.symbol)}" data-name="${esc(item.name)}">
          <div class="mkt-hero-name">${esc(item.name)} <span class="mkt-muted mkt-num">${esc(item.symbol)}</span></div>
          <div class="mkt-hero-price mkt-num ${cls}">${q ? fmtNum(q.price) : '—'}</div>
          <div class="mkt-hero-chg mkt-num ${cls}">${q ? `${q.change >= 0 ? '+' : ''}${fmtNum(q.change, 2)} (${fmtPct(q.changePct)})` : '載入中…'}</div>
        </div>
      `;
    }).join('') + futCardHtml;

    const sectorPills = TW_SECTORS.map((s) => `
      <button class="mkt-pill ${localState.sectorKey === s.key ? 'active' : ''}" data-action="set-sector" data-sector="${esc(s.key)}">${esc(s.label)}</button>
    `).join('');

    const rawList = getSectorItems().map((item) => {
      const q = readStoreQuote(store, localState.localQuotes, item.id);
      return { ...item, q };
    });

    rawList.sort((a, b) => {
      const dir = localState.sortDir === 'asc' ? 1 : -1;
      if (localState.sortKey === 'symbol') return a.symbol.localeCompare(b.symbol) * dir;
      const va = localState.sortKey === 'volume' ? (volumeLots(a.q?.volume, a.q?.volumeUnit) ?? -1) : (a.q?.changePct ?? -999);
      const vb = localState.sortKey === 'volume' ? (volumeLots(b.q?.volume, b.q?.volumeUnit) ?? -1) : (b.q?.changePct ?? -999);
      return (va - vb) * dir;
    });

    const listHtml = !rawList.length
      ? `<div class="mkt-muted" style="padding:16px 0;text-align:center;">${localState.sectorKey === 'watchlist' ? '尚未加入任何自選股，請點選星號 ★ 加入。' : '無標的資料'}</div>`
      : localState.viewMode === 'heatmap'
        ? `<div class="mkt-heatmap">${rawList.map((item) => {
            const pct = item.q?.changePct;
            return `
              <div class="mkt-heat-tile" style="background:${heatBg(pct)}" data-action="select-tw" data-id="${esc(item.id)}" data-market="${esc(item.market)}" data-symbol="${esc(item.symbol)}" data-name="${esc(item.name)}">
                <div style="font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.name)}</div>
                <div class="mkt-num mkt-muted" style="font-size:10px;">${esc(item.symbol)}</div>
                <div class="mkt-num" style="font-size:13px;font-weight:700;margin-top:2px;">${item.q ? fmtNum(item.q.price, 2) : '—'}</div>
                <div class="mkt-num ${chgClass(pct)}" style="font-size:11px;">${item.q ? fmtPct(pct) : '—'}</div>
              </div>
            `;
          }).join('')}</div>`
        : `<div class="mkt-table-wrap"><table class="mkt-table">
            <thead><tr>
              <th>標的</th><th>現價</th><th>漲跌幅</th><th>即時累計量</th><th>操作</th>
            </tr></thead>
            <tbody>${rawList.map((item) => {
              const q = item.q;
              const fav = wlSet.has(item.id);
              return `
                <tr>
                  <td>
                    <button class="mkt-star ${fav ? 'on' : ''}" data-action="toggle-wl" data-id="${esc(item.id)}" data-name="${esc(item.name)}" title="自選">${fav ? '★' : '☆'}</button>
                    <span style="cursor:pointer;" data-action="select-tw" data-id="${esc(item.id)}" data-market="${esc(item.market)}" data-symbol="${esc(item.symbol)}" data-name="${esc(item.name)}">
                      <strong>${esc(item.name)}</strong> <span class="mkt-muted mkt-num">${esc(item.symbol)}</span>
                    </span>
                  </td>
                  <td class="mkt-num ${chgClass(q?.change)}">${q ? fmtNum(q.price, 2) : '—'}</td>
                  <td class="mkt-num ${chgClass(q?.changePct)}">${q ? fmtPct(q.changePct) : '—'}</td>
                  <td class="mkt-num mkt-muted" title="${esc(q?.source || '行情來源未提供')}">${q ? fmtVol(q.volume, q.volumeUnit) : '—'}</td>
                  <td>
                    <button class="mkt-btn sm primary" data-action="to-trade" data-market="${esc(item.market)}" data-symbol="${esc(item.symbol)}" data-name="${esc(item.name)}" data-price="${q?.price ?? ''}">交易</button>
                  </td>
                </tr>
              `;
            }).join('')}</tbody>
          </table></div>`;

    // Three institutional flows
    const fl = store.state?.flows;
    const sumFlowItems = (pred) => {
      if (!Array.isArray(fl?.items)) return NaN;
      const matched = fl.items.filter((it) => it?.name && !String(it.name).includes('合計') && pred(String(it.name)) && Number.isFinite(Number(it.net)));
      return matched.length ? matched.reduce((acc, it) => acc + Number(it.net), 0) : NaN;
    };
    const foreign = fl?.foreign != null ? Number(fl.foreign) : (fl?.foreignNet != null ? Number(fl.foreignNet) : sumFlowItems((n) => n.includes('外資')));
    const trust = fl?.trust != null ? Number(fl.trust) : (fl?.investTrust != null ? Number(fl.investTrust) : sumFlowItems((n) => n.includes('投信')));
    const dealer = fl?.dealer != null ? Number(fl.dealer) : (fl?.dealers != null ? Number(fl.dealers) : sumFlowItems((n) => n.includes('自營商') && !n.includes('外資')));
    const totalFlow = Number.isFinite(Number(fl?.total ?? fl?.totalNet))
      ? Number(fl?.total ?? fl?.totalNet)
      : (Number.isFinite(foreign) && Number.isFinite(trust) && Number.isFinite(dealer) ? foreign + trust + dealer : NaN);

    const flowBoxes = [
      { label: '外資及陸資', val: foreign },
      { label: '投信', val: trust },
      { label: '自營商', val: dealer },
      { label: '三大法人合計', val: totalFlow },
    ].map((f) => {
      const cls = chgClass(f.val);
      const fillW = Number.isFinite(f.val) ? Math.min(100, Math.abs(f.val) * 2) : 0;
      const barCol = f.val > 0 ? 'var(--up, #d96b6b)' : 'var(--down, #5a9e74)';
      return `
        <div class="mkt-flow-box">
          <div class="mkt-muted" style="font-size:11px;">${f.label}</div>
          <div class="mkt-num ${cls}" style="font-size:15px;font-weight:700;margin-top:2px;">
            ${Number.isFinite(f.val) ? `${f.val > 0 ? '+' : ''}${fmtNum(f.val, 2)} 億` : '—'}
          </div>
          <div class="mkt-bar-track"><div class="mkt-bar-fill" style="width:${fillW}%;background:${barCol};"></div></div>
        </div>
      `;
    }).join('');

    const searchHtml = localState.searchResults.length
      ? `<div class="mkt-search-results">${localState.searchResults.slice(0, 20).map((it) => {
          const market = it.market || 'tse';
          const symbol = it.symbol || it.code || '';
          const id = it.id || `${market}:${symbol}`;
          const name = it.name || symbol;
          const fav = wlSet.has(id);
          return `
            <div class="mkt-search-row">
              <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <strong class="mkt-num">${esc(symbol)}</strong> ${esc(name)}
                <span class="mkt-muted" style="font-size:11px;">${market === 'otc' ? '上櫃' : '上市'}</span>
              </div>
              <div class="mkt-btn-group">
                <button class="mkt-star ${fav ? 'on' : ''}" data-action="toggle-wl" data-id="${esc(id)}" data-name="${esc(name)}">${fav ? '★' : '☆'}</button>
                <button class="mkt-btn sm" data-action="select-tw" data-id="${esc(id)}" data-market="${esc(market)}" data-symbol="${esc(symbol)}" data-name="${esc(name)}">K線</button>
                <button class="mkt-btn sm primary" data-action="to-trade" data-market="${esc(market)}" data-symbol="${esc(symbol)}" data-name="${esc(name)}">交易</button>
              </div>
            </div>
          `;
        }).join('')}</div>`
      : (localState.searchQuery.trim() && !localState.searchLoading
        ? `<div class="mkt-muted" style="font-size:11px;margin-top:4px;">查無符合「${esc(localState.searchQuery)}」的台股標的</div>`
        : '');

    return `
      <div class="mkt-hero-grid">${heroHtml}</div>

      <div class="mkt-card">
        <div class="mkt-card-title">
          <div>
            <span>${esc(sel.name)}</span>
            <span class="mkt-muted mkt-num" style="margin-left:4px;">${esc(sel.symbol)}</span>
            <span class="mkt-num ${chgClass(selQ?.change)}" style="margin-left:8px;font-size:15px;">
              ${Number.isFinite(livePrice) ? fmtNum(livePrice, 2) : '—'}
            </span>
            <span class="mkt-num ${chgClass(selQ?.changePct)}" style="font-size:11px;margin-left:4px;">
              ${selQ ? fmtPct(selQ.changePct) : ''}
            </span>
          </div>
          <div class="mkt-btn-group">
            <button class="mkt-btn sm" data-action="toggle-wl" data-id="${esc(sel.id)}" data-name="${esc(sel.name)}">${isFav ? '★ 已自選' : '☆ 加自選'}</button>
            <button class="mkt-btn sm primary" data-action="to-trade" data-market="${esc(sel.market)}" data-symbol="${esc(sel.symbol)}" data-name="${esc(sel.name)}" data-price="${Number.isFinite(livePrice) ? livePrice : ''}">帶入交易設停損 / 模擬買進</button>
          </div>
        </div>

        <div class="mkt-ohlc-bar mkt-num" id="mkt-tw-ohlc">
          ${hoverRow ? `
            <span>日期 ${esc(hoverRow.date)}</span>
            <span>開 ${fmtNum(hoverRow.open, 2)}</span>
            <span>高 ${fmtNum(hoverRow.high, 2)}</span>
            <span>低 ${fmtNum(hoverRow.low, 2)}</span>
            <span>收 ${fmtNum(hoverRow.close, 2)}</span>
            <span>日線成交量 ${fmtVol(hoverRow.volume, 'shares')}${localState.twVolumeSource ? ` · ${esc(localState.twVolumeSource)}` : ''}</span>
          ` : `<span>${localState.twLoading ? '載入日 K 線中…' : '—'}</span>`}
        </div>

        <div class="mkt-chart-toolbar">
          <div class="mkt-btn-group">
            ${[20, 60, 120, 0].map((r) => `
              <button class="mkt-btn sm ${localState.twRange === r ? 'active' : ''}" data-action="tw-range" data-range="${r}">${r === 0 ? '全部' : `${r}日`}</button>
            `).join('')}
          </div>
          <div class="mkt-btn-group">
            <label class="mkt-check-label"><input type="checkbox" data-action="toggle-ind" data-ind="showMA5" ${localState.showMA5 ? 'checked' : ''}> <span style="color:#e8b84b;">MA5</span></label>
            <label class="mkt-check-label"><input type="checkbox" data-action="toggle-ind" data-ind="showMA20" ${localState.showMA20 ? 'checked' : ''}> <span style="color:#58a6ff;">MA20</span></label>
            <label class="mkt-check-label"><input type="checkbox" data-action="toggle-ind" data-ind="showVol" ${localState.showVol ? 'checked' : ''}> 成交量</label>
          </div>
        </div>

        <div class="mkt-chart-wrap"><canvas id="mkt-tw-canvas"></canvas></div>
      </div>

      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>台股 2,394 檔搜尋</span>
          <span class="mkt-muted" style="font-size:11px;">輸入代號或中文名稱</span>
        </div>
        <div class="mkt-search-wrap">
          <input id="mkt-tw-search" class="mkt-input" style="width:100%;" type="search" placeholder="例：2330、台積電、0050、鴻海…" value="${esc(localState.searchQuery)}">
          ${searchHtml}
        </div>
      </div>

      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>台股族群、主動式 ETF 與自選行情</span>
          <div class="mkt-btn-group">
            <select class="mkt-select" data-action="set-sort" style="padding:3px 6px;font-size:11px;">
              <option value="changePct" ${localState.sortKey === 'changePct' ? 'selected' : ''}>依漲跌幅</option>
              <option value="volume" ${localState.sortKey === 'volume' ? 'selected' : ''}>依成交量</option>
              <option value="symbol" ${localState.sortKey === 'symbol' ? 'selected' : ''}>依代號</option>
            </select>
            <button class="mkt-btn sm" data-action="toggle-sort-dir">${localState.sortDir === 'desc' ? '↓ 降冪' : '↑ 升冪'}</button>
            <button class="mkt-btn sm ${localState.viewMode === 'table' ? 'active' : ''}" data-action="set-view" data-view="table">列表</button>
            <button class="mkt-btn sm ${localState.viewMode === 'heatmap' ? 'active' : ''}" data-action="set-view" data-view="heatmap">熱力圖</button>
          </div>
        </div>
        <div class="mkt-pill-bar" style="border-bottom:none;margin-bottom:6px;">${sectorPills}</div>
        ${localState.sectorKey === 'active_etf' ? renderEtfPages() : ''}
        ${listHtml}
      </div>

      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>三大法人買賣超（億元）</span>
          <span class="mkt-muted mkt-num" style="font-size:13px;">${esc(fl?.date || '')}</span>
        </div>
        <div class="mkt-flows-grid">${flowBoxes}</div>
        ${(() => {
          const topTab = localState.flowTopTab || 'foreignBuy';
          const tabs = [
            { key: 'foreignBuy', label: '外資買超 Top 10', list: fl?.foreignTopBuy || [] },
            { key: 'foreignSell', label: '外資賣超 Top 10', list: fl?.foreignTopSell || [] },
            { key: 'trustBuy', label: '投信買超 Top 10', list: fl?.trustTopBuy || [] },
            { key: 'trustSell', label: '投信賣超 Top 10', list: fl?.trustTopSell || [] },
          ];
          const cur = tabs.find((t) => t.key === topTab) || tabs[0];
          const rowsHtml = cur.list.length
            ? `<div class="mkt-table-wrap"><table class="mkt-table">
                <thead><tr><th style="width:42px;">名次</th><th>標的</th><th style="text-align:right;">買賣超（張）</th></tr></thead>
                <tbody>${cur.list.map((r, i) => `
                  <tr style="cursor:pointer;" data-action="select-tw" data-id="tse:${esc(r.symbol)}" data-market="tse" data-symbol="${esc(r.symbol)}" data-name="${esc(r.name)}">
                    <td class="mkt-num mkt-muted">${i + 1}</td>
                    <td><strong>${esc(r.name)}</strong> <span class="mkt-muted mkt-num">${esc(r.symbol)}</span></td>
                    <td class="mkt-num ${r.netLots > 0 ? 'mkt-up' : 'mkt-down'}" style="text-align:right;font-weight:500;">${r.netLots > 0 ? '+' : '−'}${Math.abs(r.netLots).toLocaleString('zh-TW')} 張</td>
                  </tr>
                `).join('')}</tbody>
              </table></div>`
            : `<div class="mkt-muted" style="padding:12px 0;font-size:14px;">尚無外資／投信個股買賣超排行資料（點選上方「更新」可重新抓取）。</div>`;
          return `
            <div style="margin-top:20px;">
              <div class="mkt-pill-bar" style="margin-bottom:10px;">
                ${tabs.map((t) => `<button class="mkt-pill ${cur.key === t.key ? 'active' : ''}" data-action="set-flow-top" data-top="${t.key}">${t.label}</button>`).join('')}
              </div>
              ${rowsHtml}
            </div>
          `;
        })()}
      </div>
    `;
  }

  function renderUsSubTab() {
    const sel = localState.selectedUs;
    const selQ = lookupGlobalQuote(sel.symbol);
    const lastClose = localState.usRows[localState.usRows.length - 1]?.close;
    const price = Number.isFinite(selQ?.price) ? selQ.price : lastClose;

    const renderGrid = (items, allowTrade) => `
      <div class="mkt-table-wrap"><table class="mkt-table">
        <thead><tr><th>標的</th><th>現價</th><th>漲跌幅</th>${allowTrade ? '<th>模擬</th>' : ''}</tr></thead>
        <tbody>${items.map((it) => {
          const q = lookupGlobalQuote(it.symbol);
          return `
            <tr style="${sel.symbol === it.symbol ? 'background:#242424;' : ''}">
              <td style="cursor:pointer;" data-action="select-us" data-symbol="${esc(it.symbol)}" data-name="${esc(it.name)}">
                <strong class="mkt-num">${esc(it.symbol)}</strong>
                <span class="mkt-muted" style="font-size:11px;margin-left:4px;">${esc(it.name)}</span>
              </td>
              <td class="mkt-num ${chgClass(q?.change)}">${q ? fmtNum(q.price, 2) : '—'}</td>
              <td class="mkt-num ${chgClass(q?.changePct)}">${q ? fmtPct(q.changePct) : '—'}</td>
              ${allowTrade ? `<td><button class="mkt-btn sm primary" data-action="to-us-paper" data-symbol="${esc(it.symbol)}" data-name="${esc(it.name)}" data-price="${q?.price ?? ''}">模擬買</button></td>` : ''}
            </tr>
          `;
        }).join('')}</tbody>
      </table></div>
    `;

    return `
      <div class="mkt-card">
        <div class="mkt-card-title">
          <div>
            <span>${esc(sel.name)}</span>
            <span class="mkt-muted mkt-num" style="margin-left:4px;">${esc(sel.symbol)}</span>
            <span class="mkt-num ${chgClass(selQ?.change)}" style="margin-left:8px;font-size:15px;">${Number.isFinite(price) ? fmtNum(price, 2) : '—'}</span>
          </div>
          <div class="mkt-btn-group">
            ${[20, 60, 120, 0].map((r) => `
              <button class="mkt-btn sm ${localState.usRange === r ? 'active' : ''}" data-action="us-range" data-range="${r}">${r === 0 ? '全部' : `${r}日`}</button>
            `).join('')}
            ${!sel.symbol.startsWith('^') ? `<button class="mkt-btn sm primary" data-action="to-us-paper" data-symbol="${esc(sel.symbol)}" data-name="${esc(sel.name)}" data-price="${Number.isFinite(price) ? price : ''}">帶入美股模擬</button>` : ''}
          </div>
        </div>
        <div class="mkt-chart-wrap"><canvas id="mkt-us-canvas"></canvas></div>
      </div>

      <div class="mkt-card">
        <div class="mkt-card-title"><span>美股 6 大主要指數</span></div>
        ${renderGrid(US_INDICES, false)}
      </div>

      <div class="mkt-card">
        <div class="mkt-card-title"><span>美股 13 檔焦點個股與 ETF</span></div>
        ${renderGrid(US_STOCKS, true)}
      </div>
    `;
  }

  function renderFxSubTab() {
    const sel = localState.selectedFx;

    const cards = FX_ITEMS.map((item) => {
      const q = lookupGlobalQuote(item.symbol);
      const digits = item.symbol === 'JPYTWD=X' ? 4 : 2;
      const detail = item.symbol === 'JPYTWD=X' && !Number.isFinite(q?.price)
        ? '兩腿同日報價暫缺' : '漲跌幅暫缺';
      return `
        <div class="mkt-hero-card ${sel.symbol === item.symbol ? 'selected' : ''}" data-action="select-fx" data-symbol="${esc(item.symbol)}" data-name="${esc(item.name)}">
          <div class="mkt-hero-name">${esc(item.name)}</div>
          <div class="mkt-hero-price mkt-num ${chgClass(q?.change)}">${q && Number.isFinite(q.price) ? fmtNum(q.price, digits) : '—'}</div>
          <div class="mkt-hero-chg mkt-num ${chgClass(q?.changePct)}">${q && Number.isFinite(q.changePct) ? fmtPct(q.changePct) : detail}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="mkt-hero-grid">${cards}</div>
      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>${esc(sel.name)} <span class="mkt-muted mkt-num">${esc(sel.symbol)}</span></span>
          <div class="mkt-btn-group">
            ${[20, 60, 120, 0].map((r) => `
              <button class="mkt-btn sm ${localState.fxRange === r ? 'active' : ''}" data-action="fx-range" data-range="${r}">${r === 0 ? '全部' : `${r}日`}</button>
            `).join('')}
          </div>
        </div>
        <div class="mkt-chart-wrap"><canvas id="mkt-fx-canvas"></canvas></div>
      </div>
    `;
  }

  function renderNewsSubTab() {
    const twKw = /台股|台積|加權|櫃買|外資|投信|央行|台幣|鴻海|聯發科|上市|上櫃|台灣|ETF/i;
    const glKw = /美股|聯準會|Fed|輝達|NVIDIA|蘋果|Apple|道瓊|那斯達克|標普|日本|歐股|通膨|美元|川普|關稅|費半/i;

    const payload = store.state?.news;
    const news = Array.isArray(payload) ? payload : (payload?.items ?? []);
    const filtered = news.filter((n) => {
      const txt = `${n.title || ''} ${n.summary || n.description || ''}`;
      if (localState.newsFilter === 'tw') return twKw.test(txt);
      if (localState.newsFilter === 'global') return glKw.test(txt);
      return true;
    });

    const visible = localState.newsExpanded ? filtered.slice(0, 25) : filtered.slice(0, 12);

    return `
      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>中央社財經新聞</span>
          <div class="mkt-btn-group">
            <button class="mkt-btn sm ${localState.newsFilter === 'all' ? 'active' : ''}" data-action="news-filter" data-filter="all">全部</button>
            <button class="mkt-btn sm ${localState.newsFilter === 'tw' ? 'active' : ''}" data-action="news-filter" data-filter="tw">台股</button>
            <button class="mkt-btn sm ${localState.newsFilter === 'global' ? 'active' : ''}" data-action="news-filter" data-filter="global">美股與國際</button>
            <button class="mkt-btn sm" data-action="refresh-news">${localState.newsLoading ? '更新中…' : '↻ 更新'}</button>
          </div>
        </div>
        ${!visible.length
          ? `<div class="mkt-muted" style="padding:16px 0;text-align:center;">${localState.newsLoading ? '載入新聞中…' : '目前無符合條件的新聞'}</div>`
          : visible.map((n) => `
            <div class="mkt-news-item">
              <a class="mkt-news-link" href="${esc(n.link || n.url || '#')}" target="_blank" rel="noopener noreferrer">${esc(n.title || '無標題')}</a>
              <div class="mkt-news-meta">${esc(n.source || '中央社')} · ${esc(formatNewsTime(n.pubDate || n.publishedAt || n.time))}</div>
            </div>
          `).join('')}
        ${filtered.length > 12 ? `
          <div style="margin-top:10px;text-align:center;">
            <button class="mkt-btn sm" data-action="toggle-news-more">${localState.newsExpanded ? '收合至 12 則' : `展開全部（共 ${Math.min(filtered.length, 25)} 則）`}</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderBacktestSubTab() {
    const chipsHtml = BACKTEST_ETFS.map((e) => {
      const on = localState.btSymbols.includes(e.symbol);
      return `<button class="mkt-chip ${on ? 'selected' : ''}" data-action="toggle-bt-sym" data-symbol="${esc(e.symbol)}">${esc(e.symbol)} ${esc(e.name)}</button>`;
    }).join('');

    const legendHtml = localState.btResults.map((r, i) => `
      <span class="mkt-legend-item">
        <span class="mkt-dot" style="background:${SERIES_COLORS[i % SERIES_COLORS.length]};"></span>
        <span class="mkt-num">${esc(r.symbol)}</span>
      </span>
    `).join('');

    const tableHtml = localState.btResults.length
      ? `<div class="mkt-table-wrap" style="margin-top:10px;"><table class="mkt-table">
          <thead><tr><th>標的</th><th>累積報酬</th><th>年化報酬</th><th>最大回撤</th><th>期末資產</th></tr></thead>
          <tbody>${localState.btResults.map((r, i) => `
            <tr>
              <td><span class="mkt-dot" style="background:${SERIES_COLORS[i % SERIES_COLORS.length]};margin-right:4px;"></span><strong class="mkt-num">${esc(r.symbol)}</strong></td>
              <td class="mkt-num ${chgClass(r.metrics.totalReturnPct)}">${fmtPct(r.metrics.totalReturnPct)}</td>
              <td class="mkt-num ${chgClass(r.metrics.cagrPct)}">${fmtPct(r.metrics.cagrPct)}</td>
              <td class="mkt-num mkt-down">-${fmtNum(r.metrics.maxDrawdownPct, 2)}%</td>
              <td class="mkt-num">${fmtNum(r.metrics.finalValue, 0)}</td>
            </tr>
          `).join('')}</tbody>
        </table></div>`
      : '';

    return `
      <div class="mkt-card">
        <div class="mkt-card-title">
          <span>ETF 歷史回測比較（最多 4 檔）</span>
          <span class="mkt-muted mkt-num" style="font-size:11px;">已選 ${localState.btSymbols.length}/4</span>
        </div>
        <div class="mkt-chip-grid">${chipsHtml}</div>
        <div style="display:flex;gap:6px;margin-bottom:10px;">
          <input id="mkt-bt-custom" class="mkt-input" style="flex:1;" placeholder="自訂代號（如 00929.TW 或 NVDA）" value="${esc(localState.btCustom)}">
          <button class="mkt-btn sm" data-action="add-bt-custom">加入</button>
        </div>

        <div class="mkt-form-grid">
          <div class="mkt-field">
            <label>投入方式</label>
            <select class="mkt-select" data-action="bt-mode">
              <option value="lump" ${localState.btMode === 'lump' ? 'selected' : ''}>單筆投入</option>
              <option value="dca" ${localState.btMode === 'dca' ? 'selected' : ''}>每月定期定額</option>
            </select>
          </div>
          <div class="mkt-field">
            <label>${localState.btMode === 'lump' ? '單筆本金' : '每月投入金額'}</label>
            <input class="mkt-input mkt-num" type="number" min="1000" step="1000" data-action="bt-principal" value="${localState.btPrincipal}">
          </div>
          <div class="mkt-field">
            <label>回測期間</label>
            <select class="mkt-select" data-action="bt-period">
              <option value="6m" ${localState.btPeriod === '6m' ? 'selected' : ''}>近 6 個月</option>
              <option value="1y" ${localState.btPeriod === '1y' ? 'selected' : ''}>近 1 年</option>
              <option value="3y" ${localState.btPeriod === '3y' ? 'selected' : ''}>近 3 年</option>
              <option value="5y" ${localState.btPeriod === '5y' ? 'selected' : ''}>近 5 年</option>
              <option value="custom" ${localState.btPeriod === 'custom' ? 'selected' : ''}>自訂區間</option>
            </select>
          </div>
          <div class="mkt-field" style="display:flex;align-items:flex-end;">
            <button class="mkt-btn primary" style="width:100%;" data-action="run-backtest" ${localState.btLoading ? 'disabled' : ''}>${localState.btLoading ? '計算中…' : '執行回測'}</button>
          </div>
        </div>

        ${localState.btPeriod === 'custom' ? `
          <div class="mkt-form-grid" style="margin-top:4px;">
            <div class="mkt-field"><label>起始日</label><input class="mkt-input mkt-num" type="date" data-action="bt-start" value="${esc(localState.btStart)}"></div>
            <div class="mkt-field"><label>結束日</label><input class="mkt-input mkt-num" type="date" data-action="bt-end" value="${esc(localState.btEnd)}"></div>
          </div>
        ` : ''}

        ${localState.btError ? `<div class="mkt-up" style="font-size:12px;margin-bottom:6px;">${esc(localState.btError)}</div>` : ''}
        ${legendHtml ? `<div class="mkt-legend">${legendHtml}</div>` : ''}
        <div class="mkt-chart-wrap"><canvas id="mkt-bt-canvas"></canvas></div>
        ${tableHtml}
      </div>
    `;
  }

  function drawActiveCanvas() {
    if (localState.subTab === 'tw') {
      const canvas = container.querySelector('#mkt-tw-canvas');
      if (canvas) {
        const visibleRows = drawCandlestickChart(canvas, localState.twRows, {
          range: localState.twRange,
          showMA5: localState.showMA5,
          showMA20: localState.showMA20,
          showVol: localState.showVol,
          hoverIdx: localState.twHoverIdx,
        });
        canvas.onmousemove = (e) => {
          if (!visibleRows.length) return;
          const rect = canvas.getBoundingClientRect();
          const x = e.clientX - rect.left - 8;
          const plotW = Math.max(1, rect.width - 62);
          const idx = Math.max(0, Math.min(visibleRows.length - 1, Math.floor((x / plotW) * visibleRows.length)));
          if (idx !== localState.twHoverIdx) {
            localState.twHoverIdx = idx;
            drawCandlestickChart(canvas, localState.twRows, {
              range: localState.twRange,
              showMA5: localState.showMA5,
              showMA20: localState.showMA20,
              showVol: localState.showVol,
              hoverIdx: idx,
            });
            const r = visibleRows[idx];
            const bar = container.querySelector('#mkt-tw-ohlc');
            if (bar && r) {
              bar.innerHTML = `<span>日期 ${esc(r.date)}</span><span>開 ${fmtNum(r.open, 2)}</span><span>高 ${fmtNum(r.high, 2)}</span><span>低 ${fmtNum(r.low, 2)}</span><span>收 ${fmtNum(r.close, 2)}</span><span>日線成交量 ${fmtVol(r.volume, 'shares')}${localState.twVolumeSource ? ` · ${esc(localState.twVolumeSource)}` : ''}</span>`;
            }
          }
        };
        canvas.onmouseleave = () => {
          if (localState.twHoverIdx !== null) {
            localState.twHoverIdx = null;
            drawActiveCanvas();
          }
        };
      }
    } else if (localState.subTab === 'us') {
      const canvas = container.querySelector('#mkt-us-canvas');
      if (canvas) drawLineChart(canvas, localState.usRows, { range: localState.usRange });
    } else if (localState.subTab === 'fx') {
      const canvas = container.querySelector('#mkt-fx-canvas');
      if (canvas) drawLineChart(canvas, localState.fxRows, {
        range: localState.fxRange, digits: localState.selectedFx.symbol === 'JPYTWD=X' ? 4 : 2,
      });
    } else if (localState.subTab === 'backtest') {
      const canvas = container.querySelector('#mkt-bt-canvas');
      if (canvas) {
        drawMultiLineChart(
          canvas,
          localState.btResults.map((r) => ({ symbol: r.symbol, points: r.metrics.points }))
        );
      }
    }
  }

  function render() {
    if (destroyed || !container) return;
    const subTabs = [
      { key: 'tw', label: '台股' },
      { key: 'us', label: '美股與夜盤' },
      { key: 'fx', label: '匯率與波動' },
      { key: 'news', label: '財經新聞' },
      { key: 'backtest', label: 'ETF 回測' },
    ];

    let body = '';
    if (localState.subTab === 'tw') body = renderTwSubTab();
    else if (localState.subTab === 'us') body = renderUsSubTab();
    else if (localState.subTab === 'fx') body = renderFxSubTab();
    else if (localState.subTab === 'news') body = renderNewsSubTab();
    else if (localState.subTab === 'backtest') body = renderBacktestSubTab();

    const activeFocusId = document.activeElement?.id;
    const selStart = document.activeElement?.selectionStart;

    container.innerHTML = `
      <div class="mkt-root">
        <div class="mkt-pill-bar">
          ${subTabs.map((t) => `<button class="mkt-pill ${localState.subTab === t.key ? 'active' : ''}" data-action="subtab" data-tab="${t.key}">${t.label}</button>`).join('')}
        </div>
        ${body}
      </div>
    `;

    if (activeFocusId === 'mkt-tw-search' || activeFocusId === 'mkt-bt-custom') {
      const el = container.querySelector(`#${activeFocusId}`);
      if (el) {
        el.focus();
        if (selStart != null && el.setSelectionRange) {
          try { el.setSelectionRange(selStart, selStart); } catch {}
        }
      }
    }

    requestAnimationFrame(drawActiveCanvas);
  }

  function handleClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const act = btn.dataset.action;

    if (act === 'set-flow-top') {
      localState.flowTopTab = btn.dataset.top || 'foreignBuy';
      render();
      return;
    }

    if (act === 'subtab') {
      localState.subTab = btn.dataset.tab;
      if (localState.subTab === 'tw') {
        syncMarketQuotes();
      } else if (localState.subTab === 'us') {
        loadGlobal();
        loadHistory(localState.selectedUs.symbol, 'usRows');
      } else if (localState.subTab === 'fx') {
        loadGlobal();
        loadHistory(localState.selectedFx.symbol, 'fxRows');
      } else if (localState.subTab === 'news') {
        loadNews();
      } else if (localState.subTab === 'backtest' && !localState.btResults.length) {
        runBacktest();
      }
      render();
      return;
    }

    if (act === 'select-tw') {
      localState.selectedTw = {
        id: btn.dataset.id,
        market: btn.dataset.market || 'tse',
        symbol: btn.dataset.symbol,
        name: btn.dataset.name || btn.dataset.symbol,
      };
      localState.twHoverIdx = null;
      syncMarketQuotes();
      loadHistory(localState.selectedTw.id, 'twRows');
      render();
      return;
    }

    if (act === 'tw-range') {
      localState.twRange = Number(btn.dataset.range);
      localState.twHoverIdx = null;
      render();
      return;
    }

    if (act === 'set-sector') {
      localState.sectorKey = btn.dataset.sector;
      if (localState.sectorKey === 'active_etf' && !localState.activeEtfs) loadActiveEtfs();
      else syncMarketQuotes();
      render();
      return;
    }

    if (act === 'retry-etfs') {
      loadActiveEtfs();
      render();
      return;
    }

    if (act === 'etf-page') {
      const pages = Math.ceil(localState.activeEtfs.length / ACTIVE_ETF_PAGE_SIZE);
      localState.etfPage = Math.max(0, Math.min(pages - 1, localState.etfPage + Number(btn.dataset.step)));
      syncMarketQuotes();
      render();
      return;
    }

    if (act === 'toggle-sort-dir') {
      localState.sortDir = localState.sortDir === 'desc' ? 'asc' : 'desc';
      render();
      return;
    }

    if (act === 'set-view') {
      localState.viewMode = btn.dataset.view;
      render();
      return;
    }

    if (act === 'toggle-wl') {
      e.stopPropagation();
      store.toggleWatchlist?.(btn.dataset.id, btn.dataset.name);
      render();
      return;
    }

    if (act === 'to-trade') {
      e.stopPropagation();
      const price = Number(btn.dataset.price);
      store.navigateTo?.('trade', {
        action: 'prefill',
        market: btn.dataset.market || 'tse',
        symbol: btn.dataset.symbol,
        name: btn.dataset.name || btn.dataset.symbol,
        price: Number.isFinite(price) && price > 0 ? price : undefined,
      });
      return;
    }

    if (act === 'select-us') {
      localState.selectedUs = { symbol: btn.dataset.symbol, name: btn.dataset.name };
      loadHistory(btn.dataset.symbol, 'usRows');
      render();
      return;
    }

    if (act === 'us-range') {
      localState.usRange = Number(btn.dataset.range);
      render();
      return;
    }

    if (act === 'to-us-paper') {
      e.stopPropagation();
      const price = Number(btn.dataset.price);
      store.navigateTo?.('trade', {
        action: 'paper',
        market: 'us',
        symbol: btn.dataset.symbol,
        name: btn.dataset.name || btn.dataset.symbol,
        price: Number.isFinite(price) && price > 0 ? price : undefined,
      });
      return;
    }

    if (act === 'select-fx') {
      localState.selectedFx = { symbol: btn.dataset.symbol, name: btn.dataset.name };
      loadHistory(btn.dataset.symbol, 'fxRows');
      render();
      return;
    }

    if (act === 'fx-range') {
      localState.fxRange = Number(btn.dataset.range);
      render();
      return;
    }

    if (act === 'news-filter') {
      localState.newsFilter = btn.dataset.filter;
      render();
      return;
    }

    if (act === 'refresh-news') {
      loadNews(true);
      return;
    }

    if (act === 'toggle-news-more') {
      localState.newsExpanded = !localState.newsExpanded;
      render();
      return;
    }

    if (act === 'toggle-bt-sym') {
      const sym = btn.dataset.symbol;
      if (localState.btSymbols.includes(sym)) {
        localState.btSymbols = localState.btSymbols.filter((s) => s !== sym);
      } else if (localState.btSymbols.length < 4) {
        localState.btSymbols = [...localState.btSymbols, sym];
      }
      render();
      return;
    }

    if (act === 'add-bt-custom') {
      const sym = localState.btCustom.trim().toUpperCase();
      if (sym && !localState.btSymbols.includes(sym) && localState.btSymbols.length < 4) {
        localState.btSymbols = [...localState.btSymbols, sym];
        localState.btCustom = '';
        render();
      }
      return;
    }

    if (act === 'run-backtest') {
      runBacktest();
    }
  }

  function handleChange(e) {
    const el = e.target;
    const act = el.dataset?.action;
    if (act === 'toggle-ind') {
      localState[el.dataset.ind] = el.checked;
      render();
    } else if (act === 'set-sort') {
      localState.sortKey = el.value;
      render();
    } else if (act === 'bt-mode') {
      localState.btMode = el.value;
      render();
    } else if (act === 'bt-principal') {
      localState.btPrincipal = Math.max(1000, Number(el.value) || 100000);
    } else if (act === 'bt-period') {
      localState.btPeriod = el.value;
      render();
    } else if (act === 'bt-start') {
      localState.btStart = el.value;
    } else if (act === 'bt-end') {
      localState.btEnd = el.value;
    }
  }

  function handleInput(e) {
    const el = e.target;
    if (el.id === 'mkt-tw-search') {
      localState.searchQuery = el.value;
      clearTimeout(searchTimer);
      const q = el.value.trim();
      if (!q) {
        localState.searchResults = [];
        render();
        return;
      }
      searchTimer = setTimeout(async () => {
        localState.searchLoading = true;
        try {
          const data = await fetchJson(`/api/instruments?q=${encodeURIComponent(q)}`);
          const items = Array.isArray(data) ? data : (data?.items || data?.results || data?.instruments || []);
          localState.searchResults = items;
        } catch {
          localState.searchResults = [];
        } finally {
          localState.searchLoading = false;
          if (!destroyed) render();
        }
      }, 250);
    } else if (el.id === 'mkt-bt-custom') {
      localState.btCustom = el.value;
    }
  }

  container.addEventListener('click', handleClick);
  container.addEventListener('change', handleChange);
  container.addEventListener('input', handleInput);
  window.addEventListener('resize', drawActiveCanvas);

  if (typeof store.subscribe === 'function') {
    unsubscribe = store.subscribe((_state, reason) => {
      if (!destroyed && (localState.subTab === 'tw' ||
        (localState.subTab === 'news' && reason === 'news') ||
        (['us', 'fx'].includes(localState.subTab) && reason === 'refresh'))) render();
    });
  }

  // Initial load
  syncMarketQuotes();
  loadHistory(localState.selectedTw.id, 'twRows');
  render();

  return {
    render() {
      syncMarketQuotes();
      render();
    },
    destroy() {
      destroyed = true;
      clearTimeout(searchTimer);
      container.removeEventListener('click', handleClick);
      container.removeEventListener('change', handleChange);
      container.removeEventListener('input', handleInput);
      window.removeEventListener('resize', drawActiveCanvas);
      if (typeof unsubscribe === 'function') unsubscribe();
    },
  };
}
