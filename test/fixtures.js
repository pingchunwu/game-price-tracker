// Shapes copied from real 露天 / Yahoo 拍賣 responses seen on 2026-12-17 (values trimmed).
export const rutenSearch = {
  TotalRows: 130, LimitedTotalRows: 130,
  Rows: [
    { Id: '22401000000001', StockStatus: 1, FreeShipping: 0, R18: 0 },
    { Id: '22401000000002', StockStatus: 1, FreeShipping: 0, R18: 0 },
    { Id: '22514110452007', StockStatus: 1, FreeShipping: 0, R18: 0 },
    { Id: '22401000000004', StockStatus: 1, FreeShipping: 0, R18: 0 },
    { Id: '22401000000005', StockStatus: 0, FreeShipping: 0, R18: 0 },
  ],
};
export const rutenProds = [
  // order is not kept by the real API
  { ProdId: '22514110452007', ProdName: 'PS5 戰神 諸神黃昏 中文版 二手', PriceRange: [690, 690], StockQty: 2, SoldQty: 3, SaleType: 'buy', ShippingCost: 60, StockStatus: 1, SpecActive: '' },
  { ProdId: '22401000000001', ProdName: 'PS5 諸神黃昏 數位版 下載序號', PriceRange: [350, 350], StockQty: 9, SaleType: 'buy', ShippingCost: 0, StockStatus: 1 },
  { ProdId: '22401000000002', ProdName: 'PS5 刺客教條 諸神黃昏 二手 中文', PriceRange: [400, 400], StockQty: 1, SaleType: 'buy', ShippingCost: 60, StockStatus: 1 },
  { ProdId: '22401000000004', ProdName: 'PS5 戰神 諸神黃昏 中文 二手 多款可選', PriceRange: [500, 1200], StockQty: 5, SaleType: 'buy', ShippingCost: 60, StockStatus: 1, SpecActive: 'R' },
];
export const rutenProdsPricey = [
  { ProdId: '22401000000009', ProdName: 'PS5 戰神 諸神黃昏 中文 二手 盒書完整', PriceRange: [800, 800], StockQty: 1, SaleType: 'buy', ShippingCost: 0, StockStatus: 1 },
];
export const yahooSearchHtml = `<html><body>
<a href="https://tw.bid.yahoo.com/item/101780048032?foo=1">PS5 戰神 諸神黃昏</a>
<a href="/item/101700000002">PS5 戰神 諸神黃昏 中文版</a>
<a href="https://tw.bid.yahoo.com/item/101780048032">dup</a>
</body></html>`;
export const yahooItemMd = {
  '101780048032': `---
title: "【遺珍堂】PS5 戰神 諸神黃昏 中文版 二手"
current_price: 300
stock_status: low_stock
condition: 全新品
seller: 遺珍堂
category: 電玩遊戲與主機
---
# 商品描述
海外版 隨機中文字幕`,
  '101700000002': `---
title: "PS5 戰神 諸神黃昏 中文版 二手 光碟無刮"
current_price: 820
stock_status: out_of_stock
---`,
};

// Modeled on the server-rendered Feebee results page (list items with h2 title, NT$ price, "Shop - seller", /rd/ link).
const fbItem = (title, price, shop, extra = '') => `<li class="pure-g items"><a href="https://feebee.com.tw/rd/tok${price}x" class="campaign_link"><img alt="在飛比找${shop}優惠-${title}">${extra}</a>
<div class="items_container"><a href="https://feebee.com.tw/rd/tok${price}x"><h2 class="large">${title}</h2></a><p></p>
<ul><li><span class="price ellipsis xlarge" aria-label="NT$${price}">$${price.toLocaleString()}</span></li>
<li><span class="shop"><img alt="${shop.split(' - ')[0]}"><span>${shop}</span></span></li>
<li><a href="https://feebee.com.tw/rd/tok${price}x" class="btn">前往購買</a></li></ul></div></li>`;
export const feebeeHtml = `<html><body><h1>「諸神黃昏 PS5 二手」精選商品</h1><ul class="list">
${fbItem('[PS5]戰神 諸神黃昏 二手', 700, 'iOPEN Mall - e04g8')}
${fbItem('二手 PS5/戰神 5 諸神黃昏 繁體中文 狀態良好', 650, '蝦皮購物精選 - flower_0220', '補貨中')}
${fbItem('【PS5 二手遊戲】戰神：諸神黃昏 中英合版', 680, '蝦皮購物精選 - 哈比星球')}
${fbItem('PS5 戰神 諸神黃昏 中文版 二手', 600, '露天拍賣 - someone')}
${fbItem('🌈兄弟來修改🌈 PS4 PS5 戰神5 諸神黃昏 存檔修改', 1, '蝦皮購物 - 兄弟來修改')}
${fbItem('PS5 戰神 諸神黃昏 中文 二手 盒裝完整', 1200, '蝦皮購物 - pricey')}
</ul></body></html>`;
