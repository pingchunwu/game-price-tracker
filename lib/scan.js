// Scans 露天 (Ruten), Yahoo 拍賣 and the 飛比 Feebee price-comparison site (which lists Shopee and other shops)
// for each game × platform, using only public, no-login pages.
import { matchTitle, norm, isAddon, searchText, dropDlc } from './match.js';
import { KNOWN_GAMES, lookup } from './catalog.js';

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const NEAR = 1.2; // also keep listings up to 20% above the max, shown as "close"
const REF = 2; // and a few up to twice the max, shown for reference when nothing is in range
const FLOOR = 0.2; // with no min set, a price under 20% of the max is almost always bait, a bonus item or a variant price
// Compared with the usual price of the same game (needs a few listings): under 25% is left out, under 40% is marked.
const MIN_FOR_TYPICAL = 4, MERCH_SHARE = 0.25, LOW_SHARE = 0.4;

async function get(url, kind = 'json', timeoutMs = 12000, extra = {}) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8', Accept: kind === 'json' ? 'application/json' : 'text/html,text/markdown,*/*', ...extra },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}`);
  return kind === 'json' ? r.json() : r.text();
}

const enc = encodeURIComponent;

// ---------- 露天 Ruten ----------
const RT_SEARCH = 'https://rtapi.ruten.com.tw/api/search/v3/index.php/core/prod';
const RT_PROD = 'https://rtapi.ruten.com.tw/api/prod/v2/index.php/prod';

// 露天 keeps returning a listing after the seller ends it, but then fills in CloseTime (Taipei time).
// A live listing has an empty CloseTime, or one still in the future.
export function rutenEnded(p, now = Date.now()) {
  if (!p || p.StockStatus === 0 || !(p.StockQty > 0)) return true;
  const m = String(p.CloseTime || '').match(/^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)$/);
  if (!m) return false;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`) <= now;
}

export async function scanRuten(game, platform, fetcher = get) {
  const top = (game.max || 0) * REF;
  const words = game.condition === 'new' ? ['全新'] : ['']; // used copies are found by the title check, not by adding 二手 to the search
  const seen = new Set();
  const out = [];
  for (const w of words) {
    const q = [searchText(game), platform, w].filter(Boolean).join(' ');
    // Ask 露天 for only the price band we care about, so one search and one detail call usually cover it.
    const s = await fetcher(`${RT_SEARCH}?q=${enc(q)}&type=direct&sort=prc%2Fac&offset=1&limit=40${top > 0 ? `&prc.now=1-${Math.ceil(top)}` : ''}`);
    const ids = (s.Rows || []).filter((r) => r.StockStatus !== 0).map((r) => String(r.Id)).filter((id) => !seen.has(id));
    ids.forEach((id) => seen.add(id));
    // Results come cheapest first; read details 20 at a time and stop once past the price we care about.
    for (let i = 0; i < ids.length && i < 40; i += 20) {
      const batch = await fetcher(`${RT_PROD}?id=${ids.slice(i, i + 20).join(',')}`);
      let lowest = Infinity;
      for (const p of Array.isArray(batch) ? batch : []) {
        const [lo, hi] = p.PriceRange || [];
        lowest = Math.min(lowest, lo ?? Infinity);
        if (lo == null || lo !== hi) continue; // a price range means variants; skip, the real price is unclear
        if (rutenEnded(p)) continue;
        out.push({
          source: 'ruten', id: String(p.ProdId), title: p.ProdName, price: lo, platform,
          shipping: typeof p.ShippingCost === 'number' ? p.ShippingCost : null,
          bid: p.SaleType === 'bid', url: `https://www.ruten.com.tw/item/${p.ProdId}/`,
        });
      }
      if (lowest > top) break;
    }
  }
  return out;
}

// Which 露天 listings have ended since the last scan: missing from the detail answer, out of stock, or closed.
export async function rutenGone(ids, fetcher = get) {
  const uniq = [...new Set(ids.map(String).filter((id) => /^\d{6,}$/.test(id)))].slice(0, 400);
  const gone = [];
  for (let i = 0; i < uniq.length; i += 20) {
    const part = uniq.slice(i, i + 20);
    const batch = await fetcher(`${RT_PROD}?id=${part.join(',')}`);
    if (!Array.isArray(batch)) continue; // unclear answer: keep the listings rather than hide good ones
    const live = new Map(batch.map((p) => [String(p.ProdId), p]));
    for (const id of part) {
      const p = live.get(id);
      if (rutenEnded(p)) gone.push(id);
    }
  }
  return gone;
}

// ---------- Yahoo 拍賣 ----------
const YH_SEARCH = 'https://tw.bid.yahoo.com/search/auction/product';
const YH_GAMES_CAT = '2092107360'; // 電玩遊戲與主機

export function yahooIds(html) {
  const ids = [];
  for (const m of String(html).matchAll(/tw\.bid\.yahoo\.com\/item\/(\d{6,})|["'(]\/item\/(\d{6,})/g)) {
    const id = m[1] || m[2];
    if (!ids.includes(id)) ids.push(id);
  }
  // Fallback in case the page carries the list as JSON instead of links.
  if (!ids.length) for (const m of String(html).matchAll(/"(?:itemId|ec_productid|productId)"\s*:\s*"?(\d{9,})/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}

export function parseYahooItemMd(md) {
  const head = String(md).split(/\n---\s*\n/)[0] || '';
  const field = (k) => {
    const m = head.match(new RegExp('^' + k + ':\\s*(.*)$', 'm'));
    if (!m) return null;
    const v = m[1].trim();
    if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    return v;
  };
  const price = Number(field('current_price'));
  return { title: field('title'), price: Number.isFinite(price) ? price : null, stock: field('stock_status'), condition: field('condition') };
}

export async function scanYahoo(game, platform, fetcher = get, cache = new Map()) {
  const max = Math.round((game.max || 0) * REF);
  const min = game.min || 1;
  const q = [searchText(game), platform].join(' ');
  const html = await fetcher(`${YH_SEARCH}?p=${enc(q)}&sort=curp&minp=${min}&maxp=${max}&cid=${YH_GAMES_CAT}&clv=1`, 'text');
  const ids = yahooIds(html).slice(0, 12);
  const out = [];
  for (const id of ids) {
    if (!cache.has(id)) cache.set(id, fetcher(`https://tw.bid.yahoo.com/item/${id}/index.md`, 'text').then(parseYahooItemMd).catch(() => null));
    const it = await cache.get(id);
    if (!it || it.price == null || /out_of_stock|sold_out/.test(it.stock || '')) continue;
    out.push({ source: 'yahoo', id, title: it.title, price: it.price, platform, shipping: null, bid: false, cond: it.condition || null, url: `https://tw.bid.yahoo.com/item/${id}` });
  }
  return out;
}

// ---------- 飛比 Feebee (price comparison; brings in Shopee, iOPEN Mall, Rakuten and others) ----------
const FB_SEARCH = 'https://feebee.com.tw/s/';
const strip = (h) => String(h).replace(/<[^>]*>/g, '\n').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

// Small stable id from the listing's text, since Feebee's links change on every visit.
function textId(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// Reads the server-rendered result list. Each result has a heading (title), a price, "Shop - seller" and ends with a
// "前往購買" link to feebee.com.tw/rd/. Ads sit in an iframe and are not in this HTML.
export function parseFeebee(html) {
  const out = [];
  const src = String(html);
  // One chunk per result. Each result's own link is the first /rd/ link in its chunk (the one around its picture and title).
  const itemRe = /(?=<li[^>]*class="[^"]*\bitems\b)/i;
  // Without list items, start each chunk at the link that wraps the title.
  const pieces = itemRe.test(src) ? src.split(itemRe) : src.split(/(?=<a\s[^>]*href="[^"]*\/rd\/[^"]*"[^>]*>\s*<h2[\s>])/i);
  for (const chunk of pieces) {
    const h2 = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const links = [...chunk.matchAll(/href="((?:https:\/\/feebee\.com\.tw)?\/rd\/[^"]+)"/gi)].map((m) => m[1]);
    if (!h2 || !links.length) continue;
    const after = strip(chunk.slice(h2.index + h2[0].length));
    const price = after.match(/NT\$\s*([\d,]+)/) || after.match(/\$\s*([\d,]+)/);
    if (!price) continue;
    const title = strip(h2[1]).replace(/\s+/g, ' ').trim();
    const lines = after.slice(price.index).split('\n').map((l) => l.trim()).filter(Boolean);
    // "Shop - seller"; some results show only the shop's name.
    const shopLine = lines.find((l) => / - /.test(l)) || lines.find((l) => /蝦皮|iopen|momo|pchome|yahoo|露天|樂天|旋轉|生活市集|friday|coupang|酷澎/i.test(l)) || '';
    const [shop, seller] = shopLine.split(/ - (.*)/s);
    const link = links[0];
    out.push({
      title, price: Number(price[1].replace(/,/g, '')), shop: (shop || '').trim() || null, seller: (seller || '').trim() || null,
      restocking: /補貨中|缺貨|售完/.test(strip(chunk)), overseas: /海外商家|比比昂|日本拍賣|代購|樂淘/.test(strip(chunk)), url: link.startsWith('/') ? 'https://feebee.com.tw' + link : link,
      iopen: iopenProduct(chunk),
    });
  }
  return out;
}

// iOPEN Mall product behind a Feebee result, from the picture address or the item id, so the scan can read the shop's own page.
export function iopenProduct(chunk) {
  const s = String(chunk);
  let shop = null; let prod = null;
  for (const m of s.matchAll(/img\.feebee\.tw\/i\/[^/"\s]+\/\d+\/([A-Za-z0-9_-]{20,})/g)) {
    let dec = '';
    try { dec = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch { continue; }
    const w = dec.match(/iopenmall\.tw\/website\/uploads_product\/website_(\d+)\/(P\d+)/i);
    if (w) { shop = w[1]; prod = w[2]; break; }
  }
  if (!prod) { const m = s.match(/iopenmall:p(\d{8,})/i); if (m) prod = 'P' + m[1]; }
  if (!prod) return null;
  if (!shop) shop = prod.slice(1, 6);
  return { url: `https://mall.iopenmall.tw/${shop.padStart(6, '0')}/index.php?action=product_detail&prod_no=${prod}` };
}

// Read an iOPEN product page: live price, stock, and the seller's own short note (often says the version, e.g. 日版，無中文).
export function parseIopen(html) {
  const lines = strip(html).split('\n').map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => /原始貨號/.test(l));
  if (i < 0) return null;
  let price = null; let j = i + 1; const note = [];
  for (; j < Math.min(lines.length, i + 12); j++) {
    const m = lines[j].match(/^\$\s*([\d,]+)$/) || (lines[j] === '$' && (lines[j + 1] || '').match(/^([\d,]+)$/));
    if (m) { price = Number(m[1].replace(/,/g, '')); break; }
    if (!/^P\d+$/.test(lines[j])) note.push(lines[j]);
  }
  if (!price) return null;
  const near = lines.slice(j, j + 12).join(' ');
  const k = lines.lastIndexOf('商品特色');
  const feat = k >= 0 ? lines.slice(k + 1, k + 4).join(' ') : '';
  return { price, out: /補貨中|已售完|售完|缺貨/.test(near), note: [...note, feat].join(' ').slice(0, 300) };
}

// Shops whose own pages can't be read (Shopee needs a sign-in) only give Feebee's short title,
// which can leave out words like 數位版. A price far under your cap there is marked, since it is often a digital copy.
export const UNCHECKED_FLOOR = 0.4;
export function feebeeSuspect(m, game) {
  if (m.source !== 'feebee' || game.min || !game.max) return false;
  const unchecked = !m.shop || /蝦皮/.test(m.shop);
  return unchecked && m.price < game.max * UNCHECKED_FLOOR;
}

export async function scanFeebee(game, platform, fetcher = get) {
  const max = Math.round((game.max || 0) * REF);
  const min = game.min || 1;
  const w = game.condition === 'new' ? '全新' : '';
  const q = [searchText(game), platform, w].filter(Boolean).join(' ');
  const html = await fetcher(`${FB_SEARCH}${enc(q)}/?sort=p&pl=${min}&ph=${max}`, 'text');
  const rows = parseFeebee(html);
  if (!rows.length && !/<h1/i.test(html)) throw new Error('Feebee page had no results list (blocked or changed)');
  return checkIopen(rows
    // 露天 and Yahoo are scanned directly, so skip their copies here; skip items marked out of stock.
    // Shops that sell codes, top-ups or digital copies never ship a disc.
    .filter((r) => !r.restocking && !/^(露天|yahoo)/i.test(r.shop || '') && !/數位|序號|點數|mycard|gash|steam|psn|playstation store|儲值/i.test(r.shop || ''))
    .map((r) => ({
      source: 'feebee', id: textId([r.shop, r.seller, r.title, r.price].join('|')), title: r.title, price: r.price, platform, overseas: r.overseas || undefined,
      shipping: null, bid: false, shop: [r.shop, r.seller].filter(Boolean).join(' - ') || null, url: r.url, iopen: r.iopen,
    })).map((m) => (feebeeSuspect(m, game) ? { ...m, suspect: true } : m)), fetcher);
}

// Feebee's copy of an iOPEN price can be hours old, so read the shop's own page for the few that matter.
// A page that can't be read keeps Feebee's figures.
export async function checkIopen(rows, fetcher = get, limit = 6) {
  const out = [];
  let n = 0;
  for (const r of rows) {
    const { iopen, ...row } = r;
    if (!iopen || n >= limit) { out.push(row); continue; }
    n++;
    let page = null;
    try { page = parseIopen(await fetcher(iopen.url, 'text', 8000)); } catch { page = null; }
    if (!page) { out.push(row); continue; }
    if (page.out) continue;
    out.push({ ...row, price: page.price, url: iopen.url, cond: page.note || undefined });
  }
  return out;
}

// ---------- PlayStation Store 官方 (Taiwan) ----------
// The store page loads its search results in the browser, so ask the same search service the page uses.
const PS_API = 'https://web.np.playstation.com/api/graphql/v1/op';
const PS_SEARCH_HASH = '4df6284f982e57bec70f23c77e2c219dc792eb19af7fb3d3a81767aa3f1958aa'; // the store's saved "getSearchResults" query
const PS_HEADERS = { 'content-type': 'application/json', 'x-psn-store-locale-override': 'zh-Hant-TW' };
const PS_PRODUCT = 'https://store.playstation.com/zh-hant-tw/product/';
// Add-ons, items, costumes and the like are not the game itself.
const PS_NOT_GAME = /(^|\s)(EXPANSION|STORY|DLC|ADD_ON|ADDON|LEVEL|ITEM|CHARACTER|COSTUME|WEAPON|VEHICLE|MAP|AVATAR|THEME|VIRTUAL_CURRENCY|CURRENCY|SEASON_PASS|SUBSCRIPTION|DEMO|VIDEO|APPLICATION|SOUNDTRACK|MUSIC|OTHER|UPGRADE)/;
// Story expansions sold on their own (夢幻四英傑 for 真・三國無雙 起源, for example) are not the base game either.
const PS_DLC_NAME = /夢幻四英傑|擴充|追加劇本|季票|升級|upgrade|expansion|season pass|dlc/i;
// What an add-on entry still never wants: themes, avatars, demos, videos, music, apps and currency.
const PS_NEVER = /(^|\s)(AVATAR|THEME|VIRTUAL_CURRENCY|CURRENCY|DEMO|VIDEO|APPLICATION|SOUNDTRACK|MUSIC)|主題|頭像|試玩|影片|原聲帶|應用程式|音樂|虛擬貨幣/;
// A crossover add-on for another game (《劍星》x《NieR:Automata》) names this game but is not it.
const PS_COLLAB = /[》」』]\s*[x×]\s*[《「『]/i;
const PS_TYPE_ZH = /追加內容|關卡|物品|角色|服裝|武器|地圖|虛擬貨幣|季票|主題|頭像|試玩|影片|原聲帶|應用程式|音樂|升級/;
const psPrice = (v) => { const m = String(v ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/); return m ? Math.round(Number(m[1])) : null; };

export const psSearchUrl = (term) => PS_API + '?operationName=getSearchResults'
  + '&variables=' + enc(JSON.stringify({ countryCode: 'TW', languageCode: 'ch', nextCursor: '', pageOffset: 0, pageSize: 24, searchTerm: term }))
  + '&extensions=' + enc(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: PS_SEARCH_HASH } }));

export function parsePsSearch(json) {
  const results = json?.data?.universalSearch?.results;
  if (!Array.isArray(results)) return null; // not the answer we expect (blocked, or the store changed its query)
  return results
    .filter((x) => x && x.__typename === 'Product' && x.price && typeof x.name === 'string')
    .map((x) => ({
      id: String(x.id), title: x.name,
      price: x.price.isFree ? 0 : psPrice(x.price.discountedPrice ?? x.price.basePrice),
      base: psPrice(x.price.basePrice), discount: x.price.discountText || null,
      platforms: (x.platforms || []).map(String),
      type: [x.storeDisplayClassification, x.localizedStoreDisplayClassification].filter(Boolean).join(' '),
      url: PS_PRODUCT + encodeURIComponent(String(x.id)),
    }));
}

// The Taiwan store lists many games by their English names, so try the full Chinese title first, then an English name.
export function psQueries(game) {
  const known = lookup(game.name);
  const words = isAddon(game) ? [searchText(game), dropDlc(game.name)] : [known?.label, game.query, game.name];
  const kw = [game.keywords, known?.keywords].flatMap((k) => String(k || '').split(/[,，]/)).map((k) => k.trim()).filter(Boolean);
  const english = kw.filter((k) => /^[\x20-\x7e]+$/.test(k) && k.length > 3).sort((a, b) => b.length - a.length)[0];
  return [...new Set([...words.filter(Boolean).slice(0, 1), english].filter(Boolean))].slice(0, 2);
}

export async function scanPsStore(game, fetcher = get) {
  const want = (game.platforms || []).filter((p) => /^PS[45]$/.test(p));
  const known = lookup(game.name);
  const g = { ...game, condition: 'any', keywords: game.keywords || known?.keywords || '', exclude: game.exclude || known?.exclude || '', never: game.never || known?.never || '' };
  let answered = false;
  const addon = isAddon(game); // an add-on entry looks for the add-on itself, so add-on types are let through
  for (const q of psQueries(game)) {
    const parsed = parsePsSearch(await fetcher(psSearchUrl(q), 'json', 12000, PS_HEADERS));
    if (!parsed) continue;
    answered = true;
    const found = parsed
      .filter((r) => r.price > 0 && (addon ? !PS_NEVER.test(r.type) : !PS_NOT_GAME.test(r.type) && !PS_TYPE_ZH.test(r.type) && !PS_DLC_NAME.test(r.title) && !PS_COLLAB.test(r.title)) && matchTitle(r.title, g, '', '').ok)
      .map((r) => {
        const plat = want.find((p) => !r.platforms.length || r.platforms.includes(p));
        if (!plat) return null;
        const off = r.base && r.base > r.price ? `原價 NT$${r.base.toLocaleString('en-US')}` : '';
        return { source: 'psstore', id: r.id, title: r.title, price: r.price, platform: plat, shipping: 0, bid: false, digital: true, shop: [r.discount, off].filter(Boolean).join(' ') || null, url: r.url };
      })
      .filter(Boolean);
    if (found.length) return found;
  }
  if (!answered) throw new Error('PlayStation Store search gave no usable answer (blocked, or the store changed its search)');
  return [];
}

// ---------- run everything ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 露天 answers HTTP 429 when asked too fast, so its calls go one at a time with a short gap, and a 429 is retried.
export function politeFetcher(fetcher, { gapMs = 300, retries = 2, backoffMs = 3000 } = {}) {
  let chain = Promise.resolve();
  let refused = 0; // after 露天 refuses three times in a row, stop asking it for the rest of this scan
  const slow = (fn) => { const run = chain.then(fn); chain = run.then(() => sleep(gapMs), () => sleep(gapMs)); return run; };
  return async (url, ...rest) => {
    const ruten = /(^|\.)ruten\.com\.tw$/.test(new URL(url).host);
    if (ruten && refused >= 3) throw new Error('HTTP 429 露天 is refusing for now, skipped');
    for (let i = 0; ; i++) {
      try {
        const out = ruten ? await slow(() => fetcher(url, ...rest)) : await fetcher(url, ...rest);
        if (ruten) refused = 0;
        return out;
      } catch (e) {
        if (!/HTTP 429/.test(e.message)) throw e;
        if (i >= retries) { if (ruten) refused++; throw e; }
        await sleep(backoffMs * 2 ** i);
      }
    }
  };
}
async function pool(items, n, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i]); }
  }));
  return results;
}

// A listing that names two or more other games ("空之軌跡1st 戰國basara4 尼爾 人工生命 自動人形…") is a shop selling
// many games; its price is not for the one you want. Games that share words with this one (羊蹄山 / 羊蹄山 完全版) don't count.
export function otherGames(title, game) {
  const t = norm(title);
  const own = [game.keywords, game.query, game.name, game.label].filter(Boolean).join(',').split(/[,，]/).map((w) => norm(w)).filter(Boolean);
  const related = (w) => own.some((o) => o.includes(w) || w.includes(o));
  return KNOWN_GAMES.filter((words) => !words.some(related) && words.some((w) => t.includes(w))).length;
}
const withOthers = (check, title, game) => (check.ok && otherGames(title, game) >= 2 ? { ok: false, why: 'several games in one listing' } : check);

export async function runScan(games, { fetcher = get, deadlineMs = 230000, sources = ['ruten', 'yahoo', 'feebee', 'psstore'] } = {}) {
  const started = Date.now();
  const cache = new Map();
  fetcher = politeFetcher(fetcher);
  const jobs = [];
  for (const g of games.filter((g) => g.enabled !== false && g.max > 0)) {
    for (const p of g.platforms || []) for (const s of sources) if (s !== 'psstore') jobs.push({ g, p, s });
    // The PlayStation Store is searched once per game (its results list every platform), and only for PlayStation games.
    if (sources.includes('psstore') && (g.platforms || []).some((p) => /^PS[45]$/.test(p))) jobs.push({ g, p: 'PS', s: 'psstore' });
  }
  const status = Object.fromEntries(sources.map((s) => [s, { ok: 0, failed: 0, errors: [] }]));
  const one = async ({ g, p, s }) => {
    if (Date.now() - started > deadlineMs) { status[s].failed++; if (status[s].errors.length < 8) status[s].errors.push(`${g.name} ${p}: skipped (time limit)`); return []; }
    try {
      const rows = s === 'ruten' ? await scanRuten(g, p, fetcher) : s === 'yahoo' ? await scanYahoo(g, p, fetcher, cache) : s === 'psstore' ? await scanPsStore(g, fetcher) : await scanFeebee(g, p, fetcher);
      status[s].ok++;
      // The store's rows were already checked for the game name, language and add-ons in scanPsStore.
      return rows.map((r) => ({ ...r, gameId: g.id, check: r.overseas ? { ok: false, why: 'overseas proxy shop' } : r.source === 'psstore' ? { ok: true } : withOthers(matchTitle(r.title, g, p, r.cond), r.title, g) }));
    } catch (e) {
      status[s].failed++;
      if (status[s].errors.length < 8) status[s].errors.push(`${g.name} ${p}: ${e.message}`);
      return [];
    }
  };
  // 露天 runs one job at a time in its own lane, so its slow pace never holds up Yahoo and 飛比.
  const [rt, rest] = await Promise.all([
    pool(jobs.filter((j) => j.s === 'ruten'), 1, one),
    pool(jobs.filter((j) => j.s !== 'ruten'), 6, one),
  ]);
  const found = [...rt, ...rest];

  const byGame = {};
  for (const g of games) byGame[g.id] = { matches: [], close: [], ref: [] };
  // What the game usually sells for here: the middle price of every listing that passed for it, at any price.
  const typical = {};
  for (const g of games) {
    const ps = found.flat().filter((r) => r.gameId === g.id && r.check.ok && r.source !== 'psstore' && r.price > 0).map((r) => r.price).sort((a, b) => a - b);
    if (ps.length >= MIN_FOR_TYPICAL) typical[g.id] = ps[ps.length >> 1];
  }
  const dedupe = new Set();
  for (const r of found.flat()) {
    const g = games.find((x) => x.id === r.gameId);
    const key = r.source + r.id;
    if (!g || !r.check.ok || dedupe.has(key)) continue;
    if (!(Number.isFinite(r.price) && r.price > 0)) continue; // a listing with no readable price is never a match
    if (g.min ? r.price < g.min : r.price < g.max * FLOOR) continue;
    // Far under what everyone else asks: a cup sleeve, a sticker or a case, not the game. Somewhat under: marked.
    const t = typical[g.id], second = r.source !== 'psstore' && !g.min && t;
    if (second && r.price < t * MERCH_SHARE) continue;
    dedupe.add(key);
    const { check, gameId, ...row } = r;
    if (second && r.price < t * LOW_SHARE) { row.suspect = true; row.lowVsOthers = t; }
    if (r.price <= g.max) byGame[g.id].matches.push(row);
    else if (r.price <= g.max * NEAR) byGame[g.id].close.push(row);
    else if (r.price <= g.max * REF) byGame[g.id].ref.push(row);
  }
  for (const v of Object.values(byGame)) {
    v.matches.sort((a, b) => a.price - b.price);
    v.close = v.close.sort((a, b) => a.price - b.price).slice(0, 3);
    v.ref = v.ref.sort((a, b) => a.price - b.price).slice(0, 5);
  }
  return { scannedAt: new Date().toISOString(), durationMs: Date.now() - started, status, games: byGame };
}
