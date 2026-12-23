# 淡江航太系壘 數據中心

正式網站：<https://scottpuppylu.github.io/baseball-stats/>

同一套 HTML/CSS/JavaScript 支援 Windows 瀏覽器、Android PWA 與 iPhone PWA。免登入、免註冊、免輸入 Token，直接操作原有十頁、場記、打線與資料同步；使用者電腦不需常開。網站由 GitHub Pages 託管，資料仍存在 GitHub `data` 分支，沒有額外後端、OAuth 或帳號名單。

[PWA 安裝與使用](docs/PWA_GUIDE.md) · [發布驗收](docs/PWA_RELEASE_REPORT.md) · [部署與回滾](docs/PWA_ROLLBACK.md) · [玻璃與按下回饋維護說明](docs/UI_GLASS.md)

## 功能與資料

全隊總覽、球員檔案、排行榜、雙人比較、生涯紀錄、戰力分析、投手分析、智慧排棒、比賽場記與指標說明。保留 10/11 棒、DH、計時賽、JSON/CSV 匯出、頭像裁切及所有原統計公式與資料格式。

`data/logs.json`、`games.json`、`avatars.json`、`tags.json`、`defense.json`、`guests.json` 的 GitHub 分支與 Schema 不變。讀寫使用既有 GitHub Contents API；上傳先讀最新 SHA，再做三方合併，409 重新讀取與重試。失敗不會回報同步成功，應保留本機資料及備份後重試。正式站的「完整備份」可下載 JSON。新建賽事改用 128 位隨機識別碼，避免原本時間末四位 ID 碰撞；既有 ID、JSON 欄位及舊資料不轉換。

PWA 只快取必要靜態檔與移除憑證的離線 HTML，不快取 GitHub/API/資料回應。離線資料可能過期，雲端寫入暫停；連線恢復後按提示重新整理數據。新版本由使用者同意後啟用，進行中的場記仍由本機儲存恢復。

## 檔案地圖（主程式）

主程式原本整段寫在 `index.html` 的內嵌腳本裡，WO-07（PO-54）把它原樣搬成 7 個檔案，程式內容一行都沒改。`index.html` 依下列順序用一般 `<script>` 載入（不加 defer、async 或 module），所以執行順序和全域變數都跟拆分前一樣。

| 順序 | 檔案 | 負責什麼 |
|---|---|---|
| 0 | `index.html` 內嵌腳本 | 狀態徽章、資料清理、雲端讀寫與同步、離線待同步佇列、客座球員 |
| 1 | `app-shell.js` | 通知 toast、對話框、換人、切頁（`switchMainTab`／`renderPage`）、守備排名 modal |
| 2 | `app-lineup.js` | 出席、DH 規則、排棒模型與自訂打序 |
| 3 | `app-media.js` | base64 轉換、頭像／標籤／紀錄的讀寫、頭像裁切 |
| 4 | `app-stats.js` | 打擊統計彙總、排行榜、球員比較、球員頁、診斷、圖表與表格 |
| 5 | `app-pitching.js` | 投手統計與投手工作室 |
| 6 | `app-scorebook.js` | 場記庫讀寫、記分簿、即時場記 |
| 7 | `app-review.js` | 歷史賽事同步、比賽覆盤與編輯、落點工作室；**開機初始化在這個檔最後**（`renderAll`、`loadLogsFromGitHub`），所以一定最後載入 |

改程式之前要知道的事：
- 函式宣告的「提升」只在各自的檔案裡有效。在某個檔的頂層（不在函式內）直接呼叫的東西，必須定義在同一個檔或更早載入的檔。放在函式內或事件回呼裡則不受限制。
- 每個檔第一行是一行用途註解。新增檔案時要同步更新 `tests/app-source.cjs` 的 `SPLIT` 清單和這張表。
- 會讀原始碼的 unit 測試一律用 `tests/app-source.cjs` 的 `appHtml()`：它會把 7 個檔依載入順序放回內嵌腳本，得到和拆分前逐位元相同的 `index.html`。
- `scripts/build-pwa.cjs` 會自動掃描所有 `<script src>`，新檔會自動加上 `?v=雜湊` 並列入預先快取，不必手動列。
- 拆分紀錄與驗證方法：[APP_SPLIT.md](docs/APP_SPLIT.md)。

統計共用層（WO-22）：`stats-core.js`（`StatsCore`：分母為 0、PR、出局、RC/3、比分核對、三振分項、逐局一致性檢查等純函式）與 `stats-thresholds.js`（樣本門檻表）在主程式之前用外部 `<script>` 載入，不在 `SPLIT` 清單；能力卡（WO-23）：`ability-card.js`（`AbilityCard` 純函式）與 `ability-params.js`（季參數，由 `node scripts/make-ability-params.cjs --write` 產生，每季重擬一次）同樣用外部 `<script>` 載入；改統計口徑只改這兩個檔。口徑：[STATS_FORMULAS.md](docs/STATS_FORMULAS.md)；刻意未改的問題：[KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)。固定資料快照與對照：`tests/fixtures/stats-snapshot/`（`scripts/make-stats-snapshot.py` 重建）、`scripts/stats_oracle.py`（Python 獨立實作）、`tests/helpers/stats-harness.cjs`；逐半局一致性檢查（只讀）：`node scripts/check-half-innings.cjs`。

WO-23：wRC+ 已下架，同一數字留在隱藏欄 `woba_idx` 只給舊排棒讀；`tests/helpers/lineup-harness.cjs`＋`tests/fixtures/wo23-lineup-before.json` 驗證排棒輸出與 13315bd 逐位相同（WO-25 重做排棒時再換）。

WO-28（白話數字）：畫面只顯示白話數字（名次範圍「第 a～b 名」、PR、100＝隊平均的指數），專業算法留在底層與名詞卡；排棒每場固定 60 分鐘。測試：`tests/wo28-spec.test.cjs`（工單驗收規格）、`tests/wo28-g2-batter.test.cjs`、`tests/wo28-g2-pitcher.test.cjs`、`tests/wo28-g2-insights.test.cjs`、`tests/wo28-g2-lineup.test.cjs`、`tests/wo28-g2-glossary.test.cjs`（G2 各區）、`tests/wo28-g3-code.test.cjs`（G3 修正、改名禁字、PO-137 不解釋基本名詞）、`tests/ui-wo28-fixes.cjs`（瀏覽器回歸：雷達樣本註、資料重繪不留白）。

WO-17（外觀地基，畫面零變化）：外觀規則只有一份，[DESIGN.md](docs/DESIGN.md)（舊的 [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) 降為歷史紀錄，兩份衝突時以 DESIGN.md 為準）。顏色、字級、字重、圓角、陰影、間距、時長都是 `ui-theme.css` 開頭 `:root` 的 `--fl-*` 變數，新寫的樣式只用變數，寫死的值由 `tests/css-literal-ratchet.test.cjs` 鎖上限、只能變少。全部站內 CSS（`ui-theme.css`、`ui-v2.css`、`ui-comfort.css`、`vendor/tailwind-site.css`、`index.html` 內嵌樣式）都包在同一個 `@layer fl` 裡；Tailwind 檔由 `scripts/build-tailwind.cjs` 產生後交給 `scripts/tailwind-post.cjs` 包層與換時長變數。介面時長乘上 `--fl-motion-scale`（目前 1）；1.75× 只用在 3D 動畫（spray3d `PACE`）與影片（game-video `PLAY_SPEED`）（PO-10、PO-246）；JS 動畫用 `window.flMotion.dur()`／`scaled()`，斷點用 `window.flBreakpoints`。共用的 HTML 跳脫：`escape-html.js`（`window.flEscapeHtml`），各單改到哪就把舊的複本換過去。測試：`tests/ui-wo17-g2.cjs`（4 版型＋`?motion`＋減少動態＋WebKit 的計算值快照，基準 `tests/fixtures/wo17-g2-computed.json`）、`tests/wo17-g2-guards.test.cjs`（層、括號平衡、倍率、不加漸層字等守衛）、`tests/wo17-g2-tools.test.cjs`。效能量測（DD-32，不在 `npm test`）：[tests/perf/README.md](tests/perf/README.md)。`npm test` 會在輸出資料夾寫 `timings.json`（每支測試耗時）。

WO-19（全站外觀，2026-12-14 G3）：[DESIGN.md](docs/DESIGN.md) 的全站外觀規範已套用到全站，畫面有改（WO-17 是零變化，WO-19 不是）：字重只用 400／600／900（`--fl-w-regular`／`--fl-w-semi`／`--fl-w-heavy`）；字級全部對到字級階、改用 rem、最小 12px（200% 文字放大時字會跟著放大）；圓角 7 階；外陰影只剩 `--fl-shadow-float`；大數字一律 `--fl-ink-max`；焦點框 `--fl-focus`；斷點收成 767.98／1279.98，例外 1024、1439、359、480、640 都在程式旁註解原因。每一項的現況與轉出單號看 DESIGN.md §13 和 [KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)。使用者看得到的字不寫「GitHub」，一律寫「雲端」（函式名、commit 訊息字串不改）；場記顯示「高飛犧牲打」，鍵值仍是 `SF`。WO-19 新增或角色改變的檔：
- `tests/demo/wo19-demo.js`（新）：關起來的設計 demo，網址加 `?demo=h700`（h3 字重 700 對照）、`?demo=scene`（場景淡入候選、曲線、按下縮放）、`?demo=components`（P3 共用元件）。**只由測試伺服器 `tests/ui-preview-server.cjs` 注入，正式站開不到**；PO 定案前主線不改值。
- `ui-comfort.js`：頂部定義 `window.flBreakpoints`（`phone`／`compact`／`tablet`），JS 判斷版型一律讀它，不寫死寬度。
- `ui-delight.js`：Clawd 停點用整個框避開文字、h1、分段控制、區段列，停留中持續重查；場記頁不出現。
- `ui-theme.css`：開頭 `:root` 的字級、字重、圓角、陰影 token 已改值；後段有 P3 共用元件 `.fl-small-sample`／`.fl-pr`／`.fl-range`／`.fl-legend`（用法寫在旁邊註解，WO-20 逐頁套用）和 `forced-colors` 區塊。
- `scripts/build-backgrounds.py`：重產場景背景（排行榜背景拿掉地球）；`assets/bg-leaderboard*.webp` 由它產生。
- `ui-app.js`：頂列雲端同步燈只在同步異常時顯示，並有 aria-label。

WO-20（全站改版「夜場星軌」，2026-12-19 G3，分支 `g3-direction-a`）：新外觀全部疊在最後載入的 `ui-night.css`（`@layer fl`，規則寫法 `html.ui-flight.g3n … :not(#g3x)` 加 `!important`，蓋過舊層；不用 `:has()`）與 `ui-night.js`（加 `g3n` class、卡片 WebGL 邊緣折光、裝置「減少透明度」時加 `g3n-rt`）。舊的 `ui-theme.*`、`ui-comfort.*` 沒有拆掉，要改外觀先改 `ui-night.*`。玻璃的分層、數值與退路寫在 [UI_GLASS.md](docs/UI_GLASS.md) 末段「WO-20 夜場玻璃」。主頁版面以 a8291ad 為準（PO-283/284）；按鈕一律膠囊形、卡片大圓角（PO-285）。測試門檻有調整的地方，測試檔內都有 `R72 (WO-20 …)` 註解說明原因。各頁分段：`ui-comfort.js` 的 `tabsWanted()` 決定哪些頁把區段變成分頁鈕（場記除外，各寬度都分段；本機預覽伺服器要網址加 `?tabs` 才開）。畫面上的數據名稱一律中文，由 `ui-night.js` 的 WORDS 表統一轉換；要讓某個縮寫改回原文，刪 WORDS 表那一行即可（已退役的預期打擊類名稱另受 `tests/wo24-spec.test.cjs` 第 7 項限制，不能出現）。版本紀錄只列最近 5 版、較早的依月份收合（`changelog.js` 的 `render()`）。 球員頁桌機（≥1280）左邊身分卡用 sticky 黏住；覆盤頁「未記比分」只在成績卡內文說一次（切換列與卡角的同字標籤由 `ui-night.css` 隱藏）。 第二輪（2026-12-20）：進階數據保留八個縮寫（OPS、OPS+、wRC+、wOBA+、ISO、BABIP、WHIP、FIP），由 `ui-night.js` 的 CODE_RE 包成可點的 `abbr.g3-code`，詳情第一行是中文名稱，`tests/ui-responsive.cjs` 檢查每個縮寫都有詳情；其餘名稱仍走 WORDS 表。同一段字不可斷開的詞組放在 `ui-night.js` 的 KEEP_RE。手機總覽表是選手＋三率＋OPS+（PO-273），平板以上維持 10 欄。名詞頁只解釋本隊自己的指標（PO-108，標準術語不解釋）。場記頁照規則凍結不改。只有真 iPhone 能確認的項目列在工單輸出的 IPHONE_CHECKLIST.md。

## 既有風險接受

**RISK_ACCEPTED，並非 SECURITY_PASS。** Product Owner 於 2026/10/16 明確選擇保留正式站現有 Token 直接讀寫模式，接受公開憑證可還原及濫用的風險。Token 值與權限不變，未輪替或撤銷；沒有把它增加到其他程式、文件、APK 或 PWA 快取。原本的字元陣列不是安全保護。GitHub 安全保護若拒絕推送／發布，必須停止，不能略過或關閉。

## 開發與驗證

網站直接由根目錄發布，不需 build。開發測試需要 Node.js 22+ 與 Google Chrome：

```bash
npm ci
npm test
npm run test:pwa
node scripts/pwa-release-audit.cjs
node scripts/rollback-pwa.cjs --check
```

測試預覽將原憑證先移除並代換為無效測試值，所有 GitHub 請求轉到 fixtures 的記憶體模型；不會對正式 data 測試寫入。CI 只有 `.github/workflows/test.yml`，使用同一套測試，不需要 repository secret。

原生 Android、Capacitor、APK/Gradle、Android CI、Release 簽章、Google OAuth、Cloud API 已取消。舊建置產物即使仍在本機，也只屬被忽略的歷史測試檔，不會進入正式程式或建置。接手成果保留於 checkpoint `8ec27b6`（tag `codex/checkpoint-phase6-before-pwa-only-20261016`）及歷史驗收文件。

Apple 支援目標、實機待驗收清單：[APPLE_PWA_ACCEPTANCE.md](docs/APPLE_PWA_ACCEPTANCE.md)。自動版本、更新與遷移原理：[PWA_UPDATE_DESIGN.md](docs/PWA_UPDATE_DESIGN.md)。每次 main 程式發布由 CI 自動 build 與部署；但每次發版仍要手動重蓋 `index.html` 標題列的版本徽章（格式 vYYMMDD.HHMM，台北時間），並在 `changelog.js` 最上方加一條同版號的中文更新說明，兩者一致才發版；請勿直接發布未 build 的來源檔。

## 研發計畫（版本紀錄頁「接下來要做的事」）

版本紀錄頁最上方的「接下來要做的事」來自 `changelog.js` 的 `ROADMAP`。**每次發版都要一起更新 `ROADMAP`**：拿掉已上線的項目，補上新的計畫。規則：3～6 項，每項一句白話，`status` 只能是「進行中」或「接下來」；寫給隊員看，不放內部編號、流程名稱、個資或連結。格式由 `tests/changelog.test.cjs` 檢查，畫面（在 `ui-app.js` 的版本紀錄區）由 `tests/ui-changelog.cjs` 檢查。
