# OpenRide

**[繁體中文](README.md) | [English](README.en.md)**

每段旅程，始於計劃。

線上：https://openride.dawnstudio.app/

狀態：規劃器 v1 2026-12-06 公開上線 · 可安裝 app（PWA） — 公開主頁現為獨立的 OpenRide app；Phase 2（GTFS 公共交通、即時 rideshare 價格、分享行程）尚未開始。

來源：Dawn 紀錄中的 OpenRide brief（2026-11-19）。v1 範圍：旅程規劃層，不涉派車；
只用免費開放資料；以 Calgary 為先，結構上全球通用；一個 mobile-first PWA，一個 repo。

## 功能
- 地點搜尋（OpenStreetMap Nominatim）— 只在按 Enter／Plan 時觸發，每秒最多 1 個請求，偏向 Calgary。
- 駕車／步行／單車路線並列，附時間及距離（FOSSGIS 伺服器上的 OSRM，`routing.openstreetmap.de`）。
- Rideshare 車費估算 — 以公式計算（`planner.js` 內的 `FARE`），以 CAD 範圍顯示並標明為估算，
  按一下即可轉到 Uber / Lyft。絕不以報價形式顯示。
- 住家／公司／已儲存地點及最近行程 — 只存於裝置（`localStorage`），按一下即可重新規劃。
- URL = 狀態：`?from=lat,lon&fn=label&to=lat,lon&tn=label&mode=walk&lang=zh` — 分享連結即分享計劃。
- 可安裝（manifest + service worker）；app shell 可離線開啟，即時資料絕不取自 cache。
- Dawn Analytics（fleet 共用的 PostHog module，匿名，可在頁尾 opt out）。事件不含地點名稱或座標。

不需 API key，沒有逐次呼叫的費用，不需帳戶。

## 檔案
- `index.html` — app 頁面 + 創立紀錄（END GOAL / ROADMAP / STATUS），EN / 繁中。
- `planner.js` — planner 核心，純邏輯（車費、URL 狀態、Nominatim/OSRM 的 URL + parser、最近行程）。在頁面及 Node 均可執行。
- `app.js` — DOM 層：欄位、搜尋、路線、地圖（Leaflet 1.9.4，取自 unpkg，以 SRI 固定）、已儲存地點、語言。
- `sw.js`、`manifest.webmanifest`、`icons/` — 可安裝的 app。
- `test.js` — seam test。

## 測試
- `node test.js` — CI 於每次 push 執行；任何 deploy 之前必須通過。涵蓋 planner 核心（車費下限及範圍、
  URL 狀態來回轉換及拒絕錯誤值、Nominatim/OSRM 的 URL 及 parser、throttle、deep link、最近行程）、
  PWA（manifest、圖示真實尺寸、service worker 的每個 shell 檔案均存在、沒有快取即時資料）、頁面接線
  （`app.js` 觸及的每個元素均存在、script 次序、SRI）、analytics（fleet module、不傳送地點）、
  media card、EN + 繁中的 END GOAL / ROADMAP / STATUS，以及狀態絕不漂移：頁面的 status pill、
  其 STATUS 段落與兩份 README 的狀態行（README.md 對中文 pill，README.en.md 對英文 pill）必須一致。
- `node test.js --live` — deploy 之後執行：https://openride.dawnstudio.app/ 所提供的正是本 repo 的檔案
  （已 deploy == 在 GitHub），且 Nominatim + OSRM（駕車／步行／單車）均有回應並開放 CORS。

工作完成時，須在同一個 commit 內更新 status pill、STATUS 段落及兩份 README 的狀態行。

## Deploy
https://openride.dawnstudio.app/ 由 Cloudflare Pages 提供（沒有 build 步驟；repo root 原樣提供）。
Push 即 deploy 由 `.github/workflows/deploy.yml` 負責：每次 push 執行 `node test.js`（gate）→
`wrangler pages deploy . --branch <branch>` → 在 `main` 上再執行 `node test.js --live`（重試 10 × 30 秒）。`main` = production；
其他 branch = Pages preview，絕非 production。每日一次的執行不會 deploy，只檢查 production 是否仍在
提供 `main`，因此一有漂移該次執行即轉紅。`node test.js` 會斷言此 gate 次序，以及沒有任何步驟可以靜默失敗。

本 repo 須先具備來自 Hector 的 Cloudflare 帳戶的 secret `CLOUDFLARE_API_TOKEN`（Cloudflare Pages: Edit）及
`CLOUDFLARE_ACCOUNT_ID`，workflow 才會 deploy（可選的 repo variable `PAGES_PROJECT`，預設 `openride`）。
在此之前不會 deploy 任何內容，`--live` 步驟維持紅色，線上網站停留在 `0a9a2ac`（2026-12-10 發現：
線上 index.html 的 MD5 `525159c53fecab39d4c6cf694e37ab1c` = 創立頁面）。在 Pages dashboard 連接本 repo
（production branch `main`，沒有 build command，output dir `/`）同樣可行；屆時由 `--live` 步驟檢查該次 deploy。
若 `--live` 失敗，deploy 即未完成。
Service worker 的 shell 檔案有改動時，須遞增 `sw.js` 內的 `VERSION`。
