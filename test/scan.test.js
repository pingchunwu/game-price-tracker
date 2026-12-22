import test from 'node:test';
import assert from 'node:assert/strict';
import { runScan, parseYahooItemMd, yahooIds, parseFeebee } from '../lib/scan.js';
import { DEFAULT_GAMES } from '../lib/defaults.js';
import * as F from './fixtures.js';

const gow = DEFAULT_GAMES.find((g) => g.id === 'g1');

function fakeFetcher(log = []) {
  return async (url) => {
    log.push(url);
    const u = new URL(url);
    if (u.pathname.endsWith('/core/prod')) return u.searchParams.get('q').includes('中古') ? { Rows: [{ Id: '22401000000009', StockStatus: 1 }] } : F.rutenSearch;
    if (u.pathname.endsWith('/prod/v2/index.php/prod')) return u.searchParams.get('id') === '22401000000009' ? F.rutenProdsPricey : F.rutenProds;
    if (u.pathname === '/search/auction/product') return F.yahooSearchHtml;
    const m = u.pathname.match(/^\/item\/(\d+)\/index\.md$/);
    if (m) return F.yahooItemMd[m[1]];
    if (u.host === 'feebee.com.tw') return F.feebeeHtml;
    throw new Error('unexpected ' + url);
  };
}

test('yahoo helpers', () => {
  assert.deepEqual(yahooIds(F.yahooSearchHtml), ['101780048032', '101700000002']);
  const it = parseYahooItemMd(F.yahooItemMd['101780048032']);
  assert.equal(it.title, '【遺珍堂】PS5 戰神 諸神黃昏 中文版 二手');
  assert.equal(it.price, 300);
  assert.equal(it.stock, 'low_stock');
});

test('runScan finds in-range and close listings, filters junk, sorts by price', async () => {
  const log = [];
  const game = { ...gow, platforms: ['PS5'] };
  const r = await runScan([game], { fetcher: fakeFetcher(log), sources: ['ruten', 'yahoo'] });
  const g = r.games.g1;
  assert.deepEqual(g.matches.map((m) => [m.source, m.price]), [['yahoo', 300], ['ruten', 690]]);
  assert.deepEqual(g.close.map((m) => m.price), []);
  assert.equal(g.matches[1].url, 'https://www.ruten.com.tw/item/22514110452007/');
  assert.equal(g.matches[1].shipping, 60);
  assert.deepEqual(r.status, { ruten: { ok: 1, failed: 0, errors: [] }, yahoo: { ok: 1, failed: 0, errors: [] } });
  // the Yahoo search carries the price limits so the site filters for us
  const y = new URL(log.find((u) => u.includes('/search/auction/')));
  assert.equal(y.searchParams.get('maxp'), '1400'); // up to twice the max, for reference prices
  assert.equal(y.searchParams.get('p'), '諸神黃昏 PS5');
  // one plain Ruten search; used copies are picked by the title check, so listings that never write 二手 still show
  const rq = log.filter((u) => u.includes('/core/prod')).map((u) => new URL(u).searchParams.get('q'));
  assert.deepEqual(rq, ['諸神黃昏 PS5']);
});

test('a failing source is reported, the other still works', async () => {
  const base = fakeFetcher();
  const fetcher = async (url, kind) => { if (url.includes('yahoo')) throw new Error('HTTP 403 tw.bid.yahoo.com'); return base(url, kind); };
  const r = await runScan([{ ...gow, platforms: ['PS5'] }], { fetcher, sources: ['ruten', 'yahoo'] });
  assert.equal(r.status.yahoo.failed, 1);
  assert.match(r.status.yahoo.errors[0], /403/);
  assert.deepEqual(r.games.g1.matches.map((m) => m.price), [690]);
});

test('paused games and min price are respected', async () => {
  const games = [{ ...gow, platforms: ['PS5'], min: 500 }, { ...gow, id: 'g2', enabled: false }];
  const r = await runScan(games, { fetcher: fakeFetcher(), sources: ['ruten', 'yahoo'] });
  assert.deepEqual(r.games.g1.matches.map((m) => m.price), [690]);
  assert.deepEqual(r.games.g2.matches, []);
});

test('feebee parser reads titles, prices, shops and links', () => {
  const rows = parseFeebee(F.feebeeHtml);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], { title: '[PS5]戰神 諸神黃昏 二手', price: 700, shop: 'iOPEN Mall', seller: 'e04g8', restocking: false, overseas: false, url: 'https://feebee.com.tw/rd/tok700x', iopen: null });
  assert.equal(rows[1].restocking, true);
  assert.equal(rows[5].price, 1200);
});

test('feebee adds Shopee listings, skips out of stock, 露天 copies and junk', async () => {
  const log = [];
  const r = await runScan([{ ...gow, platforms: ['PS5'] }], { fetcher: fakeFetcher(log) });
  const fb = r.games.g1.matches.filter((m) => m.source === 'feebee');
  // the iOPEN copy says neither 中文 nor another language, so it counts (like the user's 赤血沙漠 find on iOPEN Mall)
  assert.deepEqual(fb.map((m) => [m.price, m.shop]), [[680, '蝦皮購物精選 - 哈比星球'], [700, 'iOPEN Mall - e04g8']]);
  assert.deepEqual(r.status.feebee, { ok: 1, failed: 0, errors: [] });
  const u = log.find((x) => x.includes('feebee.com.tw'));
  assert.equal(u, 'https://feebee.com.tw/s/' + encodeURIComponent('諸神黃昏 PS5') + '/?sort=p&pl=1&ph=1400');
});

test('a blocked feebee page is reported as failed', async () => {
  const base = fakeFetcher();
  const fetcher = async (url, kind) => (url.includes('feebee') ? '{"message":"Rate limit exceeded"}' : base(url, kind));
  const r = await runScan([{ ...gow, platforms: ['PS5'] }], { fetcher });
  assert.equal(r.status.feebee.failed, 1);
  assert.match(r.status.feebee.errors[0], /blocked or changed/);
});

test('polite fetcher retries 露天 429s', async () => {
  const { politeFetcher } = await import('../lib/scan.js');
  let n = 0;
  const f = politeFetcher(async () => { if (++n < 3) throw new Error('HTTP 429 rtapi.ruten.com.tw'); return 'ok'; }, { gapMs: 1, backoffMs: 1 });
  assert.equal(await f('https://rtapi.ruten.com.tw/x'), 'ok');
  assert.equal(n, 3);
});

test('polite fetcher stops asking 露天 after it keeps refusing', async () => {
  const { politeFetcher } = await import('../lib/scan.js');
  let n = 0;
  const f = politeFetcher(async () => { n++; throw new Error('HTTP 429 rtapi.ruten.com.tw'); }, { gapMs: 1, backoffMs: 1, retries: 1 });
  for (let i = 0; i < 5; i++) await f('https://rtapi.ruten.com.tw/x').catch(() => {});
  assert.equal(n, 6); // 3 refused calls x 2 tries, then no more calls
});

test('with no min set, prices under 20% of the max are skipped', async () => {
  const game = { ...gow, platforms: ['PS5'], max: 1600, min: null };
  const r = await runScan([game], { fetcher: fakeFetcher(), sources: ['ruten', 'yahoo'] });
  assert.deepEqual(r.games.g1.matches.map((m) => m.price), [690]); // the $300 listing is under $320
  const r2 = await runScan([{ ...game, min: 100 }], { fetcher: fakeFetcher(), sources: ['ruten', 'yahoo'] });
  assert.deepEqual(r2.games.g1.matches.map((m) => m.price), [300, 690]); // a min you set wins
});

test('rutenGone finds 露天 listings that ended, are out of stock or no longer come back', async () => {
  const { rutenGone } = await import('../lib/scan.js');
  const fetcher = async (url) => {
    assert.match(url, /prod\?id=/);
    return [
      { ProdId: '22512996306375', StockQty: 1, StockStatus: 1 },
      { ProdId: '22619637619484', StockQty: 3, StockStatus: 0 },
      { ProdId: '22600000000001', StockQty: 0, StockStatus: 1 },
      { ProdId: '22637586220621', StockQty: 1, StockStatus: 1, CloseTime: '2026/12/20 13:08:15' },
      { ProdId: '22600000000003', StockQty: 1, StockStatus: 1, CloseTime: '2099/01/01 00:00:00' },
    ];
  };
  const gone = await rutenGone(['22512996306375', '22619637619484', '22600000000001', '22600000000002', '22637586220621', '22600000000003'], fetcher);
  assert.deepEqual(gone.sort(), ['22600000000001', '22600000000002', '22619637619484', '22637586220621']);
  // An unclear answer keeps everything rather than hiding good listings.
  assert.deepEqual(await rutenGone(['22512996306375'], async () => ({ error: 'busy' })), []);
});

const psAnswer = (items) => ({ data: { universalSearch: { results: items } } });
const psItem = (id, name, cls, price, base, platforms = ['PS4', 'PS5'], extra = {}) => ({ __typename: 'Product', id, name, storeDisplayClassification: cls, platforms, price: { basePrice: base, discountedPrice: price, discountText: null, isFree: price === '免費' }, ...extra });

test('PlayStation Store: keeps only the game itself, from the store search answer', async () => {
  const { parsePsSearch, scanPsStore, psSearchUrl } = await import('../lib/scan.js');
  const answer = psAnswer([
    { __typename: 'Concept', id: '10018798', name: '《巫師 4》', price: null },
    psItem('EP4497-PPSA03977_00-00000000000GOTY8', '巫師3：狂獵 — 重製版 (簡體中文, 韓文, 英文, 繁體中文)', 'PREMIUM_EDITION', 'NT$745', 'NT$1,490', ['PS4', 'PS5'], { price: { basePrice: 'NT$1,490', discountedPrice: 'NT$745', discountText: '-50%', isFree: false } }),
    psItem('HP4497-CUSA01490_00-ASIAPLACEHOLDER0', '巫師3：狂獵 - 血與酒 (中日英韓文版)', 'OTHER', '免費', '免費', ['PS4']),
    psItem('HP4497-CUSA01490_00-STONE', '巫師3：狂獵 石之心 (中英韓文版)', 'ADD_ON_PACK', 'NT$300', 'NT$300', ['PS4']),
    psItem('HP4497-CUSA01490_00-EXP', '巫師3：狂獵 擴充內容 (中英韓文版)', 'FULL_GAME', 'NT$200', 'NT$200', ['PS4']),
  ]);
  assert.equal(parsePsSearch(answer).length, 4);
  assert.equal(parsePsSearch({ errors: [{}] }), null);
  const game = { id: 'g5', name: '巫師三', query: '巫師3', keywords: '巫師3, 巫師三, witcher 3', exclude: '', platforms: ['PS5', 'PS4'], max: 450 };
  const calls = [];
  const rows = await scanPsStore(game, async (url, kind, t, headers) => { calls.push([url, headers]); return answer; });
  assert.match(calls[0][0], /^https:\/\/web\.np\.playstation\.com\/api\/graphql\/v1\/op\?operationName=getSearchResults/);
  assert.equal(calls[0][1]['x-psn-store-locale-override'], 'zh-Hant-TW');
  assert.match(decodeURIComponent(psSearchUrl('巫師3')), /"countryCode":"TW","languageCode":"ch"/);
  assert.deepEqual(rows.map((r) => [r.price, r.platform, r.shop, r.digital]), [[745, 'PS5', '-50% 原價 NT$1,490', true]]);
  assert.match(rows[0].url, /^https:\/\/store\.playstation\.com\/zh-hant-tw\/product\//);
});

test('PlayStation Store: tries the English name when the Chinese title finds nothing', async () => {
  const { scanPsStore, psQueries } = await import('../lib/scan.js');
  const game = { id: 'g9', name: '諸神黃昏', query: '諸神黃昏', keywords: '', exclude: '', platforms: ['PS5'], max: 1100 };
  assert.deepEqual(psQueries(game), ['戰神 諸神黃昏', 'ragnarok']);
  const asked = [];
  const rows = await scanPsStore(game, async (url) => {
    asked.push(JSON.parse(new URL(url).searchParams.get('variables')).searchTerm);
    return asked.length === 1
      ? psAnswer([psItem('x1', '神獄塔 斷罪瑪麗 Finale (韓文, 繁體中文)', 'FULL_GAME', 'NT$1,590', 'NT$1,590', ['PS4'])])
      : psAnswer([psItem('EP9000-PPSA08338_00-GOWR', '《God of War Ragnarök》 (簡體中文, 韓文, 英文, 繁體中文)', 'FULL_GAME', 'NT$835', 'NT$1,990', ['PS4', 'PS5'])]);
  });
  assert.deepEqual(asked, ['戰神 諸神黃昏', 'ragnarok']);
  assert.deepEqual(rows.map((r) => [r.price, r.platform, r.shop]), [[835, 'PS5', '原價 NT$1,990']]);
});

test('PlayStation Store: an answer that is not a search result is reported as a failure', async () => {
  const { scanPsStore } = await import('../lib/scan.js');
  const game = { id: 'g9', name: '赤血沙漠', query: '赤血沙漠', keywords: '赤血沙漠, crimson desert', exclude: '', platforms: ['PS5'], max: 1200 };
  await assert.rejects(scanPsStore(game, async () => ({ errors: [{ message: 'PersistedQueryNotFound' }] })), /no usable answer/);
});
