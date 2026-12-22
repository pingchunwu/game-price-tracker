import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeebee, iopenProduct, parseIopen, checkIopen } from '../lib/scan.js';
import { matchTitle } from '../lib/match.js';

const b64 = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const img = (path) => `https://img.feebee.tw/i/abc/200/${b64('https://mall.iopenmall.tw/website/uploads_product/' + path)}.webp`;

// First result has no 前往購買 button (it carries a price-drop note instead); its link must stay its own.
const html = `<h1>x</h1><ul>
<li class="pure-g items"><a href="https://feebee.com.tw/rd/AAA"><img src="${img('website_32787/P3278717777562_1_1.jpeg?hash=1')}"></a>
<div><span>商品價格在3小時前進行調整，由$1,150元降至$800元</span><a href="https://feebee.com.tw/rd/AAA"><h2>PS5 赤血沙漠</h2></a>
<ul><li><span>$800</span></li><li><span>iOPEN Mall - 悲傷的星期一</span></li></ul></div></li>
<li class="pure-g items"><a href="https://feebee.com.tw/rd/BBB"><img src="${img('website_48726/P4872615199934_1_1.jpeg')}"></a>
<div><a href="https://feebee.com.tw/rd/BBB"><h2>PS5 赤血沙漠 無特典</h2></a>
<ul><li><span>$1,400</span></li><li><span>iOPEN Mall - GBman的大雜燴</span></li><li><a href="https://feebee.com.tw/rd/BBB">前往購買</a></li></ul></div></li></ul>`;

test('each Feebee result keeps its own link, and both results are read', () => {
  const rows = parseFeebee(html);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.title, r.price, r.url.slice(-3)]), [['PS5 赤血沙漠', 800, 'AAA'], ['PS5 赤血沙漠 無特典', 1400, 'BBB']]);
  assert.equal(rows[0].iopen.url, 'https://mall.iopenmall.tw/032787/index.php?action=product_detail&prod_no=P3278717777562');
  assert.equal(rows[1].iopen.url, 'https://mall.iopenmall.tw/048726/index.php?action=product_detail&prod_no=P4872615199934');
});

test('iOPEN product from the item id when there is no picture', () => {
  assert.equal(iopenProduct('id=iopenmall:p3278717777562&x').url, 'https://mall.iopenmall.tw/032787/index.php?action=product_detail&prod_no=P3278717777562');
  assert.equal(iopenProduct('<a href="/rd/x">'), null);
});

const page = (price, desc, extra = '') => `<h1>PS5 赤血沙漠</h1><div>商品編號：P1 原始貨號：P1</div><p>${desc}</p>
<div><span>$</span>${price}</div>${extra}<div>數量</div><a>加入購物車</a><h3>商品特色</h3><p>保存良好</p>`;

test('iOPEN page gives the live price, stock and the seller note', () => {
  assert.deepEqual(parseIopen(page('800', '日版，無中文')), { price: 800, out: false, note: '日版，無中文 保存良好' });
  assert.equal(parseIopen(page('1,400', '', '<div>補貨中，可訂購時通知我</div>')).out, true);
  assert.equal(parseIopen('<html>nothing</html>'), null);
});

test('checkIopen updates the price, drops sold-out items and keeps rows it cannot read', async () => {
  const rows = [
    { title: 'a', price: 800, url: 'rd1', iopen: { url: 'https://mall.iopenmall.tw/1' } },
    { title: 'b', price: 900, url: 'rd2', iopen: { url: 'https://mall.iopenmall.tw/2' } },
    { title: 'c', price: 700, url: 'rd3', iopen: { url: 'https://mall.iopenmall.tw/3' } },
    { title: 'd', price: 600, url: 'rd4' },
  ];
  const pages = { 1: page('1,150', ''), 2: page('900', '', '<div>補貨中</div>') };
  const out = await checkIopen(rows, async (u) => { const p = pages[u.slice(-1)]; if (!p) throw new Error('down'); return p; });
  assert.deepEqual(out.map((r) => [r.title, r.price, r.url]), [['a', 1150, 'https://mall.iopenmall.tw/1'], ['c', 700, 'rd3'], ['d', 600, 'rd4']]);
  assert.ok(out.every((r) => !('iopen' in r)));
});

test('a seller note of 無中文 fails a Chinese-only game', () => {
  const g = { name: '赤血沙漠', chinese: true, keywords: ['赤血沙漠'] };
  assert.equal(matchTitle('PS5 赤血沙漠', g, 'PS5', '日版，無中文 保存良好').ok, false);
});

test('without list items, each title still gets the link around it', () => {
  const flat = html.replace(/<li class="pure-g items">/g, '<div>');
  const rows = parseFeebee(flat);
  assert.deepEqual(rows.map((r) => [r.price, r.url.slice(-3)]), [[800, 'AAA'], [1400, 'BBB']]);
});

test('a numbered title only matches that number', () => {
  const g = { name: 'CoD4', keywords: '現代戰爭4, 現代戰爭 4, modern warfare 4, mw4' };
  for (const t of ['PS4 決勝時刻 現代戰爭 2 中文版 Call of Duty', '摩力科 二手 現貨 PS4 決勝時刻 現代戰爭 2275751708118', '全新ps4遊戲片 決勝時刻系列中文版 現代戰爭2019 冷戰', 'PS5 現代戰爭 40 測試'])
    assert.equal(matchTitle(t, g, '', '').ok, false, t);
  for (const t of ['PS5 決勝時刻：現代戰爭4 中文版 二手', 'PS5 決勝時刻 現代戰爭 4 中文', 'PS5 Call of Duty Modern Warfare 4 中文版'])
    assert.equal(matchTitle(t, g, '', '').ok, true, t);
});

test('CoD4 means this year\'s 現代戰爭4, never the 2007 Call of Duty 4', async () => {
  const { lookup } = await import('../lib/catalog.js');
  const k = lookup('CoD4');
  const g = { name: 'CoD4', keywords: k.keywords, exclude: '', never: k.never };
  for (const t of ['PS4 決勝時刻4：現代戰爭 重製版 Modern Warfare 4', 'PS3 Call of Duty 4 Modern Warfare 4 中文', 'PS4 決勝時刻 現代戰爭4 Remastered'])
    assert.equal(matchTitle(t, g, '', '').ok, false, t);
  assert.equal(matchTitle('【東京電玩】PS5 決勝時刻 現代戰爭4 COD MW4 中文版 中古遊戲 二手', g, '', '').ok, true);
});

test('a game named only as the studio\'s other work does not count', () => {
  const g = { name: '雙影奇境', keywords: '雙影奇境, split fiction' };
  assert.equal(matchTitle('【二手遊戲】PS4 雙人成行 冒險遊戲 雙人協力遊玩 雙影奇境團隊開發 IT TAKES TWO 中文版【台中恐龍電玩】', g, 'PS4', '').ok, false);
  assert.equal(matchTitle('PS5 雙影奇境 Split Fiction 中文版 二手', g, 'PS5', '').ok, true);
});

test('a Shopee price far under the cap is dropped, since its page cannot be checked', async () => {
  const { feebeeSuspect } = await import('../lib/scan.js');
  const g = { name: '破曉傳奇', max: 500 };
  assert.equal(feebeeSuspect({ source: 'feebee', price: 162, shop: null }, g), true);
  assert.equal(feebeeSuspect({ source: 'feebee', price: 162, shop: '蝦皮購物 - 鼎豐' }, g), true);
  assert.equal(feebeeSuspect({ source: 'feebee', price: 320, shop: '蝦皮購物 - x' }, g), false);
  assert.equal(feebeeSuspect({ source: 'feebee', price: 162, shop: 'iOPEN Mall - x' }, g), false);
  assert.equal(feebeeSuspect({ source: 'feebee', price: 162, shop: '蝦皮購物 - x' }, { ...g, min: 100 }), false);
});

test('the Edit page can set a min and a max for a sheet game', async () => {
  const { gamesFromRows } = await import('../lib/sheet.js');
  const { cleanTweaks } = await import('../lib/games.js');
  const rows = [{ title: '赤血沙漠', price: 1100, consoles: [] }];
  const plain = gamesFromRows(rows, {})[0];
  assert.deepEqual([plain.min, plain.max, plain.maxOverride], [null, 1200, null]);
  const t = cleanTweaks([{ ...plain, min: 500, maxOverride: 1500 }]);
  const g = gamesFromRows(rows, t)[0];
  assert.deepEqual([g.min, g.max, g.maxOverride], [500, 1500, 1500]);
});
