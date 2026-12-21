# 二手遊戲價格追蹤 Used game price tracker

一個放在你自己 Vercel 帳號上的小網站：每天早上 8 點自動到 **露天**、**Yahoo 拍賣** 和比價網站 **飛比 Feebee**（含蝦皮、iOPEN Mall、樂天等商店）搜尋你清單上的遊戲，PS 遊戲也會查 **PlayStation Store 台灣官方** 的數位版價格，列出在你價格範圍內的二手片。用手機打開就能看結果、改清單、按「掃描」選要更新哪幾款（或在單款遊戲上按更新）。打開網站時會順便確認露天商品還在不在，已下架的會移除。不需要 Claude。

A small web app on your own Vercel account. Every day at 08:00 (Taipei) it searches **Ruten**, **Yahoo Auctions Taiwan** and the **Feebee** price-comparison site (which lists Shopee, iOPEN Mall, Rakuten and others) for the games on your list and shows the listings inside your price range. Open it on your phone to see results, edit the list, or tap Scan now. No Claude involved.

## 你可以設定 What you can set
- 遊戲名稱、搜尋文字、標題必須含的字、排除字詞 (game, search text, required words, excluded words)
- 平台：PS5 / PS4 / Switch 2 / Switch / Xbox（可多選）
- 最低價、最高價（新台幣）；高出上限 20% 內的列在「差一點」
- 二手 / 全新 / 不限，以及標題是否要寫中文
- 暫停追蹤某款遊戲

### 用 Google 試算表管理清單 Use a Google Sheet (optional)
設定 `SHEET_URL` 後，每次掃描都會讀你的試算表，價格上限是表格數字 +100。試算表要設成「知道連結的任何人：檢視者」。
欄位用標題辨認：遊戲名稱欄（Title / 遊戲 / 名稱）、價格欄（Lowest / 最低 / 價格），可選的主機欄（Console / 主機，例如 PS5、PS4）。

With `SHEET_URL` set, every scan reads the sheet and matches listings up to each price + 100. Share the sheet as "Anyone with the link: Viewer". Columns are found by header: a title column, a price column, and an optional console column.

沒設 `SHEET_URL` 時，清單存在網站裡，可以在「編輯清單」新增、刪除，一開始放了 3 款範例遊戲。 Without it, the list lives in the app and starts with 3 example games.

### 價格歷史 Price history in your sheet (optional)
每次掃描會在試算表的「價格歷史」分頁加一列一款遊戲：時間、遊戲、最低價、中位數、筆數、最低價商品、連結。網站會讀回來，在每款遊戲旁顯示「比上次低／高」和最近幾次的走勢小圖。不需要另外的資料庫。

Every scan adds one row per game to a 價格歷史 tab of your sheet (time, game, lowest, median, count, cheapest listing, link). The page reads it back and shows the change since last time and a small trend line.

1. 打開你的試算表 → **擴充功能 → Apps Script**，把 [`apps-script/price-history.gs`](apps-script/price-history.gs) 的內容整個貼上，取代原本的程式碼。
2. 把 `SECRET` 那行換成你自己想的一串字（例如 20 個英數字），按儲存。
3. 按 **部署 → 新增部署作業**，類型選 **網頁應用程式**：「執行身分」選你自己，「誰可以存取」選 **所有人**，按部署，依畫面授權。複製「網頁應用程式網址」（結尾是 `/exec`）。
4. 在 Vercel 加兩個環境變數：`HISTORY_URL` = 那個網址，`HISTORY_SECRET` = 你在第 2 步想的那串字，然後重新部署。

The script only appends rows to that one tab, and only when the request carries your secret. Anyone with your sheet link can read the history tab, like the game list.

- 如果「來源狀態」顯示「wrong secret」：Apps Script 的 `SECRET` 和 Vercel 的 `HISTORY_SECRET` 要完全一樣；改完程式要到「部署 → 管理部署作業」部署**新版本**，改了 Vercel 設定要重新部署 Vercel。
- 還是不行的話，最簡單是「部署 → 新增部署作業」開一個全新的網頁應用程式，把新的 /exec 網址貼到 Vercel 的 `HISTORY_URL`。

## 部署 Deploy (about 10 minutes)

1. **上傳程式碼 Get the code into Vercel** — pick one:
   - GitHub：fork 或建立一個 repo，把這個資料夾的檔案放進去，然後在 Vercel 按 **Add New → Project → Import**。
   - 或用 Vercel CLI：在這個資料夾執行 `npx vercel deploy --prod`。
   - Framework Preset 選 **Other**，不需要 Build Command。
2. **連接儲存空間 Add storage**：Vercel 專案 → **Storage** → **Create** → **Upstash for Redis**（免費方案）→ Connect 到這個專案。它會自動加上 `KV_REST_API_URL` 和 `KV_REST_API_TOKEN`。
3. **設定環境變數 Environment variables**（Settings → Environment Variables）：
   | 名稱 Name | 用途 Purpose |
   |---|---|
   | `APP_PASSWORD` | 網站密碼，必填。沒設的話網站會拒絕所有人。 Required site password. |
| `CRON_SECRET` | 選填。設了的話，每天的自動掃描要帶這串字才會跑；沒設的話，不帶密碼的自動掃描每 20 小時最多跑一次，也看不到結果。 Optional. Without it, a passwordless daily scan can run at most once per 20 hours and returns no results. |
   | `SHEET_URL` | 選填：Google 試算表連結，例如 `https://docs.google.com/spreadsheets/d/<id>/edit?gid=0`。 Optional Google Sheet link for the game list. |
   | `HISTORY_URL`, `HISTORY_SECRET` | 選填：價格歷史，見上方。 Optional price history, see above. |
   | `NTFY_TOPIC` | 選填：手機通知。裝 ntfy App，訂閱一個難猜的名稱，填同一個名稱。 Optional phone alerts via the free ntfy app. |
4. **重新部署 Redeploy**（Deployments → ⋯ → Redeploy），讓新變數生效。
5. 用手機打開網址，輸入密碼，按 **掃描**。可以在 Chrome 選單「加到主畫面」，會用網站自己的圖示。

## 限制 Limits
- Vercel 免費方案的排程每天只能跑一次，時間可能前後差一小時內。要更常檢查就按「立即掃描」。
- 掃描是從 Vercel 東京機房發出的；如果露天、Yahoo 或飛比擋這些 IP，「來源狀態」會顯示失敗。
- 判斷靠商品標題：標題寫「全新」，或寫了日文、英文等其他語言版本卻沒寫中文的會被略過；保護盒、單鐵盒、序號等不是遊戲本體的也略過；有多種價格選項的露天商品也略過。Yahoo 只看每次搜尋的前 12 筆。
- PS 官方商店的價格是數位版，標示「數位版」；只算遊戲本體，追加內容、服裝等會略過。官方搜尋是模糊比對，名稱太短可能找到別款，可在編輯頁改「搜尋文字」或「標題必須含」。
- 打開網站時只會重新確認露天的商品是否已下架；Yahoo 和飛比的商品要等下次掃描才會更新。
- 蝦皮本身要登入才能搜尋，所以改從飛比讀蝦皮的商品；飛比只收錄一部分蝦皮賣場，標示「補貨中」的會略過，飛比上的露天和 Yahoo 商品也略過（已直接掃描）。飛比每次只看第一頁（約 20 筆，價格低到高）。
  Shopee itself needs a login, so Shopee listings come via Feebee, which carries only part of Shopee; items marked out of stock, and Feebee's copies of Ruten and Yahoo items, are skipped. Only Feebee's first page (about 20, cheapest first) is read.
- 旋轉拍賣不允許程式搜尋，BigGo 會限制機房的連線次數，所以都不掃描。每款遊戲下面有「在蝦皮搜尋」「在旋轉拍賣搜尋」按鈕。PTT、Facebook 社團也不在範圍內。
  Carousell disallows automated search and BigGo rate-limits server traffic, so neither is scanned; one-tap Shopee and Carousell search buttons are on each game.
- 只會查看公開頁面，不會登入、下標或聯絡賣家。

## 本機測試 Local
```
npm test                          # offline checks, no network needed
node scripts/scan-local.mjs 諸神   # one live scan from your own computer
```

## 檔案 Files
- `public/index.html` — the page (scans run a few games per request, so results show as they arrive)
- `apps-script/price-history.gs` — paste into your sheet to keep price history; `lib/history.js` writes and reads it
- `api/state.js`, `api/games.js`, `api/scan.js` — the server routes (scan runs daily via `vercel.json`)
- `lib/scan.js` — Ruten JSON API + Yahoo search and item pages; `lib/match.js` — title checks; `lib/sheet.js` — Google Sheet list; `lib/defaults.js` — example list when no sheet is set; `api/health.js` — counts-only status check (no password)
