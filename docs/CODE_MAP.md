# 程式地圖

網站沒有打包步驟：`index.html` 依序載入下面的檔案，全部是一般 `<script>`，共用同一組全域變數。載入順序不能亂換。

## 想改某一頁，先看這裡

| 頁面 | 內容在哪個檔 |
|---|---|
| 主頁 | `ui-app.js`，圖表在 `ui-charts.js` |
| 球員 | `app-stats.js`、能力卡 `ability-card.js`、診斷 `player-diagnostics.js`、紀錄 `team-records.js` |
| 排行榜、雙人比較、球隊總覽、分析 | `app-stats.js`，重點說明在 `team-insights.js` |
| 投手 | `app-pitching.js` |
| 場記 | `scorebook-v2.js`、打席輸入 `scorebook-input.js`、打序輔助 `scorebook-lineup.js`、震動回饋 `scorebook-v2-haptics.js`、樣式 `ui-v2.css` |
| 比賽覆盤 | `review-v2/` 整個資料夾、樣式 `ui-v2.css`、單場分析 `game-analysis.js`、賽後圖 `team-insights.js` |
| 打線 | `app-lineup.js`、算法 `lineup-model.js`、推薦的計算與設定 `lineup-recommender.js`、棒次清單 `ui-lineup.js` 和 `ui-lineup.css` |
| 隊史（生涯紀錄） | `team-records.js` |
| 健康資料 | `player-health.js`、`player-health-store.js`、`player-health-ui.js` |
| 指標說明 | `index.html` 內的說明頁，算法依據 [STATS_FORMULAS.md](STATS_FORMULAS.md) |
| 版本紀錄 | `changelog.js`（內容）、`ui-app.js`（畫面） |
| 開發里程碑（版本紀錄第一頁） | `milestones.js`（每一站的故事、評分檢查、展覽館的文字和每天修改次數）、`assets/milestones/`（當時的畫面，名字都是假的）、`ui-milestones.js`、`ui-milestones.css`（畫面，點開才載入） |

## 主程式

`index.html` 內嵌的腳本負責狀態徽章、資料清理、雲端讀寫與同步、離線待上傳清單。之後依序載入七個檔：

| 順序 | 檔案 | 負責什麼 |
|---|---|---|
| 1 | `app-shell.js` | 通知、對話框、切換球員、切頁（`switchMainTab`、`renderPage`） |
| 2 | `app-lineup.js` | 出席、指定打擊規則、排棒與自訂打序 |
| 3 | `app-media.js` | 頭像、標籤、紀錄的讀寫與頭像裁切 |
| 4 | `app-stats.js` | 打擊統計、排行榜、比較、球員頁、圖表 |
| 5 | `app-pitching.js` | 投手統計與投手頁 |
| 6 | `app-scorebook.js` | 場記資料讀寫 |
| 7 | `app-review.js` | 歷史賽事、覆盤編輯、落點圖；**開機初始化在這個檔最後**，所以一定最後載入 |

- 在檔案頂層（不在函式裡）直接呼叫的東西，必須定義在同一個檔或更早載入的檔。
- 增減這七個檔時，要一起改 `tests/app-source.cjs` 的 `SPLIT` 清單。讀原始碼的測試靠它把程式拼回去檢查。

## 算數字的檔（沒有畫面）

| 檔案 | 負責什麼 |
|---|---|
| `stats-core.js` | 共用公式、比分核對、逐局一致性檢查 |
| `stats-thresholds.js` | 樣本門檻表 |
| `stats-weights.js` | 各種打擊結果的得分權重 |
| `ability-card.js`、`ability-params.js` | 能力卡公式、每季參數（用腳本產生，不要手改） |
| `lineup-model.js` | 打線模擬 |

改統計只改這些檔，不要在頁面裡另外算一次。

## 外觀層（不碰資料和統計）

樣式依序疊加，後面的蓋過前面的：`ui-comfort.css` → `ui-theme.css` → `ui-night.css` → `ui-glass-po.css` → `ui-art.css` → `ui-simple.css` → `ui-charts.css`；背景照片另外由 `ui-scenes.css` 決定。

**現在的外觀由最後三個決定，改外觀先改它們：**

| 檔案 | 負責什麼 |
|---|---|
| `ui-art.css` | 顏色、字級、星空和藍天兩種外觀 |
| `ui-simple.css`、`ui-simple.js` | 版面、選單、哪些內容收進去 |
| `ui-scenes.css` | 三組背景的配頁表（第 0 組是原本的照片）；由 `scripts/build_scenes_css.py` 產生，不要手改 |
| `ui-charts.css`、`ui-charts.js` | 所有「一眼看懂」的圖 |
| `ui-dataviz.js` | 圖表共用顏色與基本畫法 |
| `ui-look.js`、`boot.js` | 每次開啟隨機選外觀、照片與署名 |
| `ui-comfort.js` | 頁內分頁、手機表格、平板抽屜 |
| `ui-night.js` | 把英文縮寫換成中文名稱（檔內的 `WORDS` 表） |
| `ui-delight.js` | 小動畫和小生物；場記頁不出現 |
| `ui-theme.js` | 按下回饋、圖表字體 |

`ui-night.css`、`ui-glass-po.css`、`liquid-glass.js` 是前幾版留下的，畫面仍有一部分靠它們，不能直接刪。

- 所有樣式都包在 `@layer fl` 裡。顏色、字級、間距只用變數，不寫死；`tests/css-literal-ratchet.test.cjs` 會檢查。
- 不要用 `:has()`，手機會變慢。
- 想在原本的功能後面多做一件事，用 `siteHooks.after('函式名', '你的名字', 函式)`，不要改原本的函式。

## 其他

| 檔案 | 負責什麼 |
|---|---|
| `spray3d.js`、`video-stage.js`、`game-video.js` | 立體擊球動畫、賽後影片的球場與鏡頭、賽後和個人影片 |
| `local-cache.js` | 把大的雲端檔案存在手機裡 |
| `app-config.js` | 公開設定（離線功能開關） |
| `pwa.js`、`sw.js` | 安裝、離線、更新提示 |
| `escape-html.js` | 把文字安全地放進畫面 |
| `scripts/` | 產生參數、檢查資料、發布用的腳本 |
| `tests/` | 所有測試；`tests/fixtures/` 是固定的假資料 |

## 資料

正式資料在 `data` 分支的 `data/` 資料夾：`logs.json`（逐打席）、`games.json`（比賽）、`defense.json`（投球守備）、`avatars.json`、`tags.json`、`guests.json`（客座球員）、`health.json`（健康資料）。上傳前會先讀最新版再合併，撞到別人同時上傳會重試；失敗時資料留在手機裡，不會顯示成功。

程式庫 `main` 裡的 `data/` 是 2026/10/11 搬家前的舊資料，只當備援，不要改。
