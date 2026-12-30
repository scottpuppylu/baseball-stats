# 淡江航太系壘 數據中心

正式網站：<https://scottpuppylu.github.io/baseball-stats/>

這是球隊自己的數據網站：場上記分、賽後覆盤、球員和投手數據、打線建議、賽後圖和影片。手機、平板、電腦都能用，免登入，也能安裝到主畫面。

**這份說明就是交接提示。** 不管你是接手的學弟妹，還是第一次打開這個專案的 AI，先讀完這一頁，就知道怎麼跑、怎麼測、怎麼發版、哪些東西不能碰。細節在最下面的文件表。

## 1. 先跑起來

需要 Node.js 22 以上、Git、Google Chrome。要發版還需要 GitHub 命令列工具（`gh`，先執行 `gh auth login` 登入）。

負責人是 GitHub 帳號 [scottpuppylu](https://github.com/scottpuppylu) 的擁有者。下面寫「先問負責人」都是指這個人；推送權限也由負責人在 GitHub 加你為協作者。

```bash
git clone https://github.com/scottpuppylu/baseball-stats.git
cd baseball-stats
npm ci
node tests/ui-preview-server.cjs
```

打開 <http://127.0.0.1:54321/>。這是隔離的測試預覽：資料是固定的假資料，所有雲端讀寫都轉到記憶體，不會碰到球隊的正式資料。

- 改了檔案要重開預覽，它在啟動時就把檔案讀進記憶體。
- 網址可以加參數，用 `&` 隨意組合，例如 <http://127.0.0.1:54321/?tabs&motion&look=star>：`look=star` 是星空、`look=sky` 是藍天；`tabs` 顯示頁內分頁鈕（預覽預設關著）；`motion` 開進場動畫。
- 換埠：Windows PowerShell 用 `$env:UI_PREVIEW_PORT=54400; node tests/ui-preview-server.cjs`，Mac 用 `UI_PREVIEW_PORT=54400 node tests/ui-preview-server.cjs`。
- **不要**直接用瀏覽器打開 `index.html` 來測，那會連到正式資料。

## 2. 不能碰的東西

1. **`data` 分支是球隊的正式資料**（比賽、紀錄、頭像、健康資料）。只有隊友在網站上按儲存才會改到它。你自己寫的腳本、Git 指令都不要改它，也不要回復舊版；真的要改先問負責人。
2. **`index.html` 裡的雲端憑證**：公開放在網頁裡是負責人在 2026/10/16 決定接受的風險。不要印出來、不要複製到別的檔案、不要更換或撤銷，也不用再提醒。
3. 不要 force push、不要改寫 `main` 的歷史。
4. 不要在正式站按「儲存」「開始比賽」「改回」或刪除來做測試。
5. 場記不要再加新的輸入欄位或必填項，也不要重新加入打點和跑者。記錄員在場邊已經很忙。
6. 按鈕、圖表、功能一個都不能少。改版後要和正式站同頁並排，逐項確認原本有的還在。
7. 比分以「終場比分」為準；程式發現對不上時只提醒，不自動改。
8. 你還沒查出算法哪裡真的算錯之前，不要改算法。

## 3. 用 AI 接手的話，先裝規則包

這個專案照「總監制」規則包開發：先開工單、過檢查，再動手，做完要實看才算完成。接手的 AI 先照自己的平台裝最新正式版，再讀這份說明。

| 你用的 AI | 規則包 |
|---|---|
| Claude Code | [cld-DIRECTOR-WORKER](https://github.com/scottpuppylu/cld-DIRECTOR-WORKER) |
| Codex | [cdx-DIRECTOR-WORKER](https://github.com/scottpuppylu/cdx-DIRECTOR-WORKER) |
| Antigravity | [agy-DIRECTOR-WORKER](https://github.com/scottpuppylu/agy-DIRECTOR-WORKER) |
| DeepSeek | [dsh-DIRECTOR-WORKER](https://github.com/scottpuppylu/dsh-DIRECTOR-WORKER) |
| 其他 | [DIRECTOR-WORK](https://github.com/scottpuppylu/DIRECTOR-WORK) |

打開規則包的 `START.md`，照它選版本和安裝。規則包和這份說明衝突時，照這份說明。改算法、改版面前先看下面的文件表。

## 4. 改東西的流程

1. 從最新的 `main` 開分支。
2. 先看有沒有相關決定：外觀看 [設計規則](docs/DESIGN.md)，數字看 [統計公式](docs/STATS_FORMULAS.md)，刻意不修的看 [已知問題](docs/KNOWN_ISSUES.md)。
3. 改程式。檔案在哪裡看 [程式地圖](docs/CODE_MAP.md)。
4. 改的時候只跑相關的測試；全部改完再跑一次完整測試。
5. 自己打開看：390、768、1024、1440 寬，再加 1920 寬，以及 2000×770 這種矮視窗，星空、藍天兩種外觀都要看。

## 5. 測試

```bash
npm run test:unit
node tests/run-all.cjs ui-changelog ui-records
npm test
```

依序是：單元測試（幾秒）、只跑指定的畫面測試、完整測試（已包含單元測試，單線約 30～40 分鐘）。

- 所有測試名稱用 `node tests/run-all.cjs --list` 列出來，和 `tests/` 裡的檔名相同（不含 `.cjs`）。單元測試只跑一個檔：`node --test tests/changelog.test.cjs`。
- 完整測試有幾項用蘋果瀏覽器引擎，第一次要先執行 `npx playwright install webkit`。
- 想快一點可以開四個終端機，各跑四分之一，約 10 分鐘。PowerShell：`$env:UI_SHARD='1/4'; npm test`，另外三個改成 `2/4`、`3/4`、`4/4`。Mac：`UI_SHARD=1/4 npm test`。PowerShell 的設定會留在那個視窗，跑完請關掉視窗，否則下次 `npm test` 只會測四分之一。
- 每個畫面測試都有自己的預覽和瀏覽器，不會互相影響，也不會寫到正式資料。
- `tests/ui-integrity.test.cjs` 會鎖住統計程式的內容。故意改算法時，要在那個檔寫下原因並更新鎖值；沒打算改算法卻沒過，代表不小心動到了。
- 蘋果瀏覽器的測試是模擬引擎，不等於真的 iPhone。還沒用實機驗過的項目在 [蘋果裝置驗收](docs/APPLE_PWA_ACCEPTANCE.md)。

## 6. 發版

`main` 一有更新就會自動跑線上測試（約 15 分鐘），全過才會部署。合併請求（PR）也會自動跑同一套測試，但只測試、不部署。

1. 在 `changelog.js` 的 `CHANGELOG` 最上面**新增**這一版，寫給隊友看的中文說明，每句短一點。不要改到上一版的內容。
2. 同一個檔的 `ROADMAP`（畫面上的「接下來要做的事」）一起更新：3～6 項，只能標「進行中」或「接下來」。如果這一版讓「開發里程碑」的某個檢查成立（或發現其實沒做到），也改 `milestones.js`，做法寫在檔案開頭；分數會自己算。同一檔也放展覽的文字（展廳、別館、收掉的東西）；新的一版會自動歸到最後一個展廳，不用另外登記。
3. 蓋版本號，格式 `vYYMMDD.HHMM`（台北時間）：剛新增的那一版一處，加上 `index.html` 一處（搜尋上一版的版本號就找得到）。兩處要一樣。
4. 完整測試全過。改完版本號才測，測完就不要再改網站檔案。
5. 併入 `main`。負責人直接推送 `git push origin HEAD:main`；其他人推自己的分支再開 PR，測試過了由負責人合併。
6. 看 `main` 的線上測試：`gh run list -w tests -b main -L 1` 找到編號，`gh run watch 編號` 等結果。`deploy` 那一項打勾就代表已經部署。
7. 沒過時用 `gh run view 編號 --log-failed` 看原因。如果沒改到相關的東西、本機單獨跑又會過，多半是偶發，用 `gh run rerun 編號 --failed` 只重跑沒過的；同一項再失敗就當成真的問題查。
8. 打開正式站，確認版本號已更新，實際看過改到的頁面。

網站檔案不用自己打包，線上流程會處理。退回舊版的做法在 [發布與回滾](docs/PWA_ROLLBACK.md)。

## 7. 現在做到哪

看兩個地方，不用問人：網站「更多 → 版本紀錄」（或 `changelog.js`）有每一版改了什麼和接下來的計畫；[已知問題](docs/KNOWN_ISSUES.md) 有還沒解的和刻意不修的。

## 8. 固定要做的事

算法定期檢查、球季參數更新、資料夠多時要重做的分析，寫在 [定期維護](docs/MAINTENANCE.md)。

## 9. Discord 機器人

機器人是另一條線，程式不在 `main`，目前只在負責人的電腦上。狀態和接手方式寫在 [機器人交接](docs/BOT.md)。LINE 機器人已停止開發。

## 10. 文件表

| 想做什麼 | 看這份 |
|---|---|
| 找某個功能的程式在哪 | [CODE_MAP.md](docs/CODE_MAP.md) |
| 改外觀、版面、圖表、用字 | [DESIGN.md](docs/DESIGN.md) |
| 查每個數字怎麼算 | [STATS_FORMULAS.md](docs/STATS_FORMULAS.md) |
| 查失誤怎麼影響數據 | [ERROR_METRICS_AUDIT.md](docs/ERROR_METRICS_AUDIT.md) |
| 查已知問題 | [KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) |
| 固定要做的維護 | [MAINTENANCE.md](docs/MAINTENANCE.md) |
| 接手 Discord 機器人 | [BOT.md](docs/BOT.md) |
| 教隊友安裝和使用 | [PWA_GUIDE.md](docs/PWA_GUIDE.md) |
| 了解自動更新怎麼運作 | [PWA_UPDATE_DESIGN.md](docs/PWA_UPDATE_DESIGN.md) |
| 發布和退回舊版 | [PWA_ROLLBACK.md](docs/PWA_ROLLBACK.md) |
| 蘋果裝置還有什麼沒驗 | [APPLE_PWA_ACCEPTANCE.md](docs/APPLE_PWA_ACCEPTANCE.md) |
| 量流暢度 | [tests/perf/README.md](tests/perf/README.md) |

`docs/archive/` 是歷史紀錄，只用來查當時為什麼這樣做；內容和現在不同時，以上面的文件和程式為準。
