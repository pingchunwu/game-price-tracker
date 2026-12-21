// Scans 露天 (Ruten), Yahoo 拍賣 and the 飛比 Feebee price-comparison site (which lists Shopee and other shops)
// for each game × platform, using only public, no-login pages.
import { matchTitle, norm } from './match.js';
import { KNOWN_GAMES, lookup } from './catalog.js';

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const NEAR = 1.2; // also keep listings up to 20% above the max, shown as "close"
const FLOOR = 0.2; // with no min set, a price under 20% of the max is almost always bait, a bonus item or a variant price

async function get(url, kind = 'json', timeoutMs = 12000) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8', Accept: kind === 'json' ? 'application/json' : 'text/html,text/markdown,*/*' },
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
  const top = (game.max || 0) * NEAR;
  const words = game.condition === 'new' ? ['全新'] : ['']; // used copies are found by the title check, not by adding 二手 to the search
  const seen = new Set();
  const out = [];
  for (const w of words) {
    const q = [game.query || game.name, platform, w].filter(Boolean).join(' ');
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
  const max = Math.round((game.max || 0) * NEAR);
  const min = game.min || 1;
  const q = [game.query || game.name, platform].join(' ');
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
  const pieces = src.includes('前往購買') ? src.split('前往購買') : src.split(/(?=<h2[\s>])/i);
  for (const chunk of pieces) {
    const h2 = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const links = [...chunk.matchAll(/href="((?:https:\/\/feebee\.com\.tw)?\/rd\/[^"]+)"/gi)].map((m) => m[1]);
    if (!h2 || !links.length) continue;
    const after = strip(chunk.slice(h2.index + h2[0].length));
    const price = after.match(/NT\$\s*([\d,]+)/) || after.match(/\$\s*([\d,]+)/);
    if (!price) continue;
    const title = strip(h2[1]).replace(/\s+/g, ' ').trim();
    const lines = after.slice(price.index).split('\n').map((l) => l.trim()).filter(Boolean);
    const shopLine = lines.find((l) => / - /.test(l)) || '';
    const [shop, seller] = shopLine.split(/ - (.*)/s);
    const link = links[links.length - 1];
    out.push({
      title, price: Number(price[1].replace(/,/g, '')), shop: (shop || '').trim() || null, seller: (seller || '').trim() || null,
      restocking: /補貨中|缺貨|售完/.test(strip(chunk)), overseas: /海外商家|比比昂|日本拍賣|代購|樂淘/.test(strip(chunk)), url: link.startsWith('/') ? 'https://feebee.com.tw' + link : link,
    });
  }
  return out;
}

export async function scanFeebee(game, platform, fetcher = get) {
  const max = Math.round((game.max || 0) * NEAR);
  const min = game.min || 1;
  const w = game.condition === 'new' ? '全新' : '';
  const q = [game.query || game.name, platform, w].filter(Boolean).join(' ');
  const html = await fetcher(`${FB_SEARCH}${enc(q)}/?sort=p&pl=${min}&ph=${max}`, 'text');
  const rows = parseFeebee(html);
  if (!rows.length && !/<h1/i.test(html)) throw new Error('Feebee page had no results list (blocked or changed)');
  return rows
    // 露天 and Yahoo are scanned directly, so skip their copies here; skip items marked out of stock.
    // Shops that sell codes, top-ups or digital copies never ship a disc.
    .filter((r) => !r.restocking && !/^(露天|yahoo)/i.test(r.shop || '') && !/數位|序號|點數|mycard|gash|steam|psn|playstation store|儲值/i.test(r.shop || ''))
    .map((r) => ({
      source: 'feebee', id: textId([r.shop, r.seller, r.title, r.price].join('|')), title: r.title, price: r.price, platform, overseas: r.overseas || undefined,
      shipping: null, bid: false, shop: [r.shop, r.seller].filter(Boolean).join(' - ') || null, url: r.url,
    }));
}

// ---------- PlayStation Store 官方 (Taiwan) ----------
const PS_SEARCH = 'https://store.playstation.com/zh-hant-tw/search/';
const PS_PRODUCT = 'https://store.playstation.com/zh-hant-tw/product/';
// Add-ons, items, costumes and the like are not the game itself.
const PS_NOT_GAME = /^(ADD_ON|ADDON|LEVEL|ITEM|CHARACTER|COSTUME|WEAPON|VEHICLE|MAP|AVATAR|THEME|VIRTUAL_CURRENCY|CURRENCY|SEASON_PASS|SUBSCRIPTION|DEMO|VIDEO|APPLICATION|SOUNDTRACK|MUSIC|OTHER)/;
const PS_TYPE_ZH = /追加內容|關卡|物品|角色|服裝|武器|地圖|虛擬貨幣|季票|主題|頭像|試玩|影片|原聲帶|應用程式|音樂/;
const psPrice = (v) => { const m = String(v ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/); return m ? Math.round(Number(m[1])) : null; };

// The store page is rendered on the server with its data in a __NEXT_DATA__ script; the tiles are a fallback.
export function parsePsStore(html) {
  const src = String(html);
  const out = [];
  const nd = src.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (nd) {
    let data = null;
    try { data = JSON.parse(nd[1]); } catch {}
    const refs = {};
    const walkRefs = (o) => { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object' && !Array.isArray(v) && /^(Product|Concept|SkuPrice|Price)/.test(k)) refs[k] = v; walkRefs(v); } };
    walkRefs(data);
    const deref = (v) => (v && v.__ref && refs[v.__ref]) || (v && v.id && typeof v.id === 'string' && v.type === 'id' && refs[v.id]) || v;
    const seen = new Set();
    const visit = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(visit); return; }
      const price = deref(o.price);
      if (typeof o.name === 'string' && price && typeof price === 'object' && ('basePrice' in price || 'discountedPrice' in price)) {
        const id = String(o.id || o.productId || '');
        if (id && !seen.has(id)) {
          seen.add(id);
          const cls = String(o.storeDisplayClassification || o.classification || '');
          out.push({
            id, title: o.name,
            price: price.isFree ? 0 : psPrice(price.discountedPrice ?? price.basePrice),
            base: psPrice(price.basePrice), discount: price.discountText || null,
            platforms: (Array.isArray(o.platforms) ? o.platforms : []).map(String),
            type: cls || String(o.localizedStoreDisplayClassification || ''),
            url: PS_PRODUCT + encodeURIComponent(id),
          });
        }
      }
      for (const v of Object.values(o)) if (v && typeof v === 'object') visit(v);
    };
    visit(data);
  }
  if (!out.length) {
    // Fallback: read the product tiles. Each tile carries data-qa marks like search#productTile3#product-name.
    for (const m of src.matchAll(/data-qa="search#productTile(\d+)#product-name"[^>]*>([\s\S]*?)<\/span>/g)) {
      const n = m[1];
      const tileStart = src.lastIndexOf('<a', m.index);
      const next = src.indexOf(`search#productTile${Number(n) + 1}#`, m.index);
      const tile = src.slice(tileStart < 0 ? m.index : tileStart, next > 0 ? next : m.index + 4000);
      const href = tile.match(/href="(\/zh-hant-tw\/product\/[^"]+)"/);
      const disp = tile.match(new RegExp(`search#productTile${n}#price#display-price"[^>]*>([^<]+)<`));
      const base = tile.match(new RegExp(`search#productTile${n}#price#price-strikethrough"[^>]*>([^<]+)<`));
      const type = tile.match(new RegExp(`search#productTile${n}#product-type"[^>]*>([^<]+)<`));
      const plats = [...tile.matchAll(/>(PS5|PS4)</g)].map((x) => x[1]);
      if (!href || !disp) continue;
      const id = decodeURIComponent(href[1].split('/').pop());
      out.push({ id, title: strip(m[2]).trim(), price: /免費/.test(disp[1]) ? 0 : psPrice(disp[1]), base: base ? psPrice(base[1]) : null, discount: null, platforms: plats, type: type ? type[1].trim() : '', url: PS_PRODUCT + encodeURIComponent(id) });
    }
  }
  return out;
}

// The Taiwan store lists many games by their English names, so try the full Chinese title first, then an English name.
export function psQueries(game) {
  const known = lookup(game.name);
  const words = [known?.label, game.query, game.name];
  const kw = [game.keywords, known?.keywords].flatMap((k) => String(k || '').split(/[,，]/)).map((k) => k.trim()).filter(Boolean);
  const english = kw.filter((k) => /^[\x20-\x7e]+$/.test(k) && k.length > 3).sort((a, b) => b.length - a.length)[0];
  return [...new Set([...words.filter(Boolean).slice(0, 1), english].filter(Boolean))].slice(0, 2);
}

export async function scanPsStore(game, fetcher = get) {
  const want = (game.platforms || []).filter((p) => /^PS[45]$/.test(p));
  const known = lookup(game.name);
  const g = { ...game, condition: 'any', keywords: game.keywords || known?.keywords || '', exclude: game.exclude || known?.exclude || '' };
  let sawPage = false, rawRows = 0, info = '';
  for (const q of psQueries(game)) {
    const html = await fetcher(PS_SEARCH + enc(q), 'text');
    if (/PlayStation/i.test(html)) sawPage = true;
    const parsed = parsePsStore(html);
    rawRows += parsed.length;
    info = `page ${html.length} chars, data script ${/__NEXT_DATA__/.test(html) ? 'yes' : 'no'}, tiles ${(html.match(/productTile\d+#product-name/g) || []).length}, NT$ ${(html.match(/NT\$/g) || []).length}`;
    const found = parsed
      .filter((r) => r.price > 0 && !PS_NOT_GAME.test(r.type) && !PS_TYPE_ZH.test(r.type) && matchTitle(r.title, g, '', '').ok)
      .map((r) => {
        const plat = want.find((p) => !r.platforms.length || r.platforms.includes(p));
        if (!plat) return null;
        const off = r.base && r.base > r.price ? `原價 NT$${r.base.toLocaleString('en-US')}` : '';
        return { source: 'psstore', id: r.id, title: r.title, price: r.price, platform: plat, shipping: 0, bid: false, digital: true, shop: [r.discount, off].filter(Boolean).join(' ') || null, url: r.url };
      })
      .filter(Boolean);
    if (found.length) return found;
  }
  if (!sawPage) throw new Error('PlayStation Store page had no results (blocked or changed)');
  // A page with no readable products at all means the store's layout changed; say what came back so it can be fixed.
  if (!rawRows) throw new Error(`no products read from the store page (${info})`);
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
  for (const g of games) byGame[g.id] = { matches: [], close: [] };
  const dedupe = new Set();
  for (const r of found.flat()) {
    const g = games.find((x) => x.id === r.gameId);
    const key = r.source + r.id;
    if (!g || !r.check.ok || dedupe.has(key)) continue;
    if (!(Number.isFinite(r.price) && r.price > 0)) continue; // a listing with no readable price is never a match
    if (g.min ? r.price < g.min : r.price < g.max * FLOOR) continue;
    dedupe.add(key);
    const { check, gameId, ...row } = r;
    if (r.price <= g.max) byGame[g.id].matches.push(row);
    else if (r.price <= g.max * NEAR) byGame[g.id].close.push(row);
  }
  for (const v of Object.values(byGame)) {
    v.matches.sort((a, b) => a.price - b.price);
    v.close = v.close.sort((a, b) => a.price - b.price).slice(0, 3);
  }
  return { scannedAt: new Date().toISOString(), durationMs: Date.now() - started, status, games: byGame };
}
