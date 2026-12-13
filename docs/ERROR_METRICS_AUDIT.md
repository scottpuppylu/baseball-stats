# 敵方守備失誤 E：進階數據使用方式

核對日期：2026-10-19。此文件核對目前程式，不變更公式。

> **WO-17 G2（2026-12-13）更新**：程式位置改成現行檔案與行號（R59）；ROE 計數、RC/3 出局分母、預期數據下架三處改成現行行為。其餘說明仍是 2026-10-19 的核對結果；現行公式以 `tests/error-metrics.test.cjs` 為準。對象是**我方打者因敵方失誤上壘**的打席結果 `E`，不是我方投手被安打或我方失誤。

## 核心結論

1. 場記完整保存 `result: 'E'`、擊球型態、落點及當次記錄的得分；即時記分的 `outsAdded` 為 0，安打不增加。
2. `buildGameLogs()` 把 E 算作 1 PA、1 AB、0 H、0 TB、0 BB、0 K。若有擊球型態／座標，也計入 BIP、型態及方向。~~彙總日誌沒有 E／ROE 獨立計數。~~（已過時：WO-23 起彙總列另有 `roe` 計數，E 計 1，不進 OBP、不算安打；見 app-review.js:52、tests/error-metrics.test.cjs 第一個測試。）
3. 因此相同擊球型態、相同方向下，E 與普通滾地出局 GO 會產生完全相同的彙總打擊資料，以及相同的各項進階打擊數據。（現行：除了確認出局數 `outs`、RC/3 相關欄位 `rc_outs`／`rc_3`／`teamRcPer3`／`rc3_idx`／`teamRc3` 與 `roe` 以外完全相同，見 tests/error-metrics.test.cjs 的 `OUT_KEYS`。）這符合傳統 AVG／OBP 不把失誤算安打或有效上壘的口徑，但不代表已衡量失誤帶來的實際跑壘效益。
4. ~~RC 的出局分母與排棒模擬沒有保留「E 實際未出局」的效果。~~（已過時：RC/3 的出局分母現在用場記確認出局，E 計 0 個出局（R02）；排棒模擬仍沒有 E 上壘事件。）xStats 也不是完全獨立於守備結果：全隊型態校準將 E 算為零安打樣本，xwOBA 另沿用實際長打數。（xStats 已下架，見 KNOWN_ISSUES K-20；只剩舊排棒讀的隱藏欄 `lineup_xwoba` 與型態安打率 `legacyLineupHitRates`，口徑相同。）
5. 每打席只有一個 `result`：目前無獨立欄位同時表達「安打＋失誤多進壘」。將該打席整筆改為 E，就會失去原本安打的統計，不能把它視為附加失誤註記。

## 逐項口徑

下表的「新增 E」指在原有資料後增加一筆 E，並固定其他事件；實際比率是否變動仍取決於原本分子與分母。

| 指標／使用處 | E 如何進入計算 | 解讀 |
| --- | --- | --- |
| PA、AB、H、TB、BB、K | PA、AB 各 +1；其他不增加 | 原始場記可辨識 E，彙總後失去這個區分。 |
| AVG = H/AB | 只增加 AB | 有安打時會降低 AVG；不是安打。 |
| OBP = (H+BB)/(AB+BB+SF) | 只增加分母 | 不把失誤上壘視為有效上壘；不能以此等同「完全避免出局的實際機率」。 |
| SLG = TB/AB | 只增加 AB | 失誤多推進的壘包不算 TB。 |
| OPS = OBP+SLG | 沿用上述兩項 | 不另外給 E 進攻分數。 |
| ISO = (TB-H)/AB | 分子不變，AB +1 | 不給失誤多進壘的長打分數。 |
| SecA = (TB-H+BB)/AB | 分子不變，AB +1 | 沒有失誤上壘或失誤進壘的額外值。 |
| wOBA | 權重只有 BB、1H、2H、3H、HR；E 只增加 PA | E 的分子權重為 0，不等於「程式忘記把 E 加成安打」。 |
| wRC+、OPS+ | 個人值與當前檢視的全隊值比較 | E 影響個人與全隊基準，排名變化不一定單向。沒有 E 專屬校正。 |
| RC = (H+BB)×TB/(AB+BB) | 只增加分母 | 不反映 E 讓人上壘或讓跑者推進的效益。 |
| RC/3、隊均 RC/3 | 現行：出局分母 `rc_outs` ＝ 場記確認出局 `outs` ＋ 紙本補登列的 `AB-H+SF`（app-stats.js:333；紙本列 :228–234） | **RC/3 不把 E 算出局（R02）**：E 計 0 個出局，GO 計 1 個（tests/error-metrics.test.cjs「RC/3 does not count it as an out」）。只有沒有逐打席明細的紙本補登列仍用 `AB-H+SF` 估出局。（舊口徑 `max(1, AB-H+SF)` 會把 E 算 1 個出局，已改。） |
| BABIP = (H-HR)/(AB-K-HR+SF) | 有效場內球分母增加，安打分子不增 | E 是未成安打的場內擊球，會拉低 BABIP；不是把 E 排除。 |
| BB%、K% | PA +1，BB／K 不變 | 兩者分母增加；K% 可能看起來更好。 |
| BB/K | BB、K 不變 | 無直接影響。 |
| SDI 2.0 = (BB-界外K-2×揮空K)/PA | 分子不變，PA +1 | 沒有額外失誤扣分；非零值會往 0 靠近，不能一概說變差。 |
| Contact% = (AB-K)/AB | AB 與 AB-K 都 +1 | E 算作確實碰到球，不是三振。 |
| LD%、GB%、FB%、PU% | 依 E 的 trajectory 計 1 BIP 及該型態 | 失誤結果不改變擊球型態分類。 |
| Pull%、Center%、Oppo% | 依 E 的 x 計方向與 1 BIP | x<.40 拉打、.40–.60 中間、>.60 反方向；不因 E 排除。 |
| xBA、xSLG（已下架，K-20） | E 有型態時按該型態給預期安打／壘打，同時增加場記 AB | 不是逐筆把 E 刪除，也不是逐筆改成出局後再算純實力。相同型態的 E 與 GO 得到相同預期貢獻。 |
| 全隊型態校準（現為 `legacyLineupHitRates`，只給舊排棒用） | E 使該型態 n +1，hits、tb 不增；混入 10 球預設權重 | E 會影響該型態的校準率，也會間接影響其他打者的 xStats。校準使用 allGames，未套用頁首日期、正式／支援打者、完賽狀態或 excludedFromLogs 篩選。 |
| xwOBA（已下架；隱藏欄 `lineup_xwoba` 同公式） | xHits 來自型態，但實際 2H／3H／HR、BB 仍在公式中 | **不是完全排除守備結果的純擊球品質模型**；E 沒有長打項目，記成長打會改變結果。 |
| 運氣因子 | 同場記樣本 `t_avg - xba` | 沒有獨立 E 次數，不能把差值直接解讀為敵方失誤造成的得利量。 |
| PR 百分位、雷達圖、診斷、排行榜／CSV | 消費上述彙總值 | 沒有額外 E 加減分；診斷會繼承型態、運氣、wRC+ 等口徑。PA 增加也可能使球員跨過最低樣本門檻。 |
| 排棒模擬、最佳打線／自訂打線得分預估 | 模型事件只有 bb、k、s1、s2、s3、hr、go、fo、po | 沒有 E 上壘事件。E 留在 PA 分母，其機率落入剩餘場內出局機率，再依型態分配 GO／FO／PO；**無法模擬 E 的實際上壘與推進**。 |
| 單場 MVP | E 事件產值為 0，仍計 PA；沒有 K 額外扣分 | 和普通非三振出局同樣處理；全隊 wOBA 基準也受彙總 PA 影響。 |
| 生涯／近期 OPS、連續安打／上壘 | 安打看 H，上壘看 H+BB | E 不延續以 H+BB 定義的上壘紀錄，也不延續安打紀錄。 |
| 實際比分、勝負、逐局得分 | 使用當次記錄的 runsScored | E 伴隨的得分仍會保存、累加；不是所有比賽層面的效果都被丟棄。 |
| 我方投手 ZCR、sFIP、FKR、BIP Out%、BB/3、R/3、GO/AO、sWHIP、K% | 只讀我方守備半局 defensiveEvents | 我方打者的 E 不會流入這組投手指標。它們也沒有敵方失誤專屬項目；sFIP 是 BB／K／投球局數模型，不是偵測 E 後逐筆剔除失誤。 |

## 隔離實證

測試直接擷取 `buildGameLogs()`（app-review.js）、`legacyLineupHitRates()`（app-stats.js；原 `getBattedBallRates()` 已不存在）、`getAggregatedStats()`（app-stats.js）執行（tests/app-source.cjs 把 index.html 與 app-*.js 合在一起讀），並呼叫原本的 `LineupModel`。使用兩名虛擬球員 A、B；A 的四打席為「待測結果、1H、BB、K」，其他打席及擊球型態固定。

> **注意**：下表數字為 2026-10-19 當時計算（RC/3 用舊的出局代理量；xBA、xwOBA 當時還在頁面上），沒有重算。現行公式見 `tests/error-metrics.test.cjs`：E 案 RC/3 的出局數已從 2 改為 1，所以 E 與 GO 的 RC/3 現在不同。

| A 的待測結果 | OBP | wOBA | RC/3 | Contact% | xBA | xwOBA |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| E | .500 | .3950 | .750 | 66.7% | .229 | .3251 |
| GO | .500 | .3950 | .750 | 66.7% | .229 | .3251 |
| 1H | .750 | .6175 | 4.500 | 66.7% | .276 | .3569 |

E／GO 兩案的**完整彙總結果及排棒機率完全相同**。E 案的 RC 出局代理量為 2，但其中一個是實際未出局的 E。（已過時：現行 E 案出局數為 1，見 tests/error-metrics.test.cjs。）此例不是隊伍正式數據，也不是對打者的實力評價。

驗證程式：`tests/error-metrics.test.cjs`，涵蓋六項斷言。機器可讀結果可由測試的 `sample()` 產生；本次保存在忽略的 `outputs/pwa-release/scorebook-20261019/error-metrics-audit.json`。

## 程式定位與本次邊界

- （WO-17 G2 更新，行號為 79d7f24 當時）
- `app-scorebook.js:1044`：`window.submitBattedBallPlay()`（實況出局；scorebook-v2.js:735 呼叫）。
- `app-review.js:6`：`buildGameLogs()`（彙總；`roe` 計數 :52）。
- `app-stats.js:138`：`legacyLineupHitRates()`（型態安打率，只給舊排棒；原 `getBattedBallRates()` 已不存在）。
- `app-stats.js:179`：`getAggregatedStats()`（所有打擊公式；RC/3 出局分母 :333）。
- `app-pitching.js:283`：`getAggregatedPitcherStats()`（投手公式；window 綁定 :14）。
- `lineup-model.js`：`EVENTS`（:16）、`teamRates()`（:50）、`batterModel()`（:87）（排棒事件與機率）。
- `team-insights.js`：`mvpScore()`（:892）、`gameRecords()`（:837）及 streaks（MVP、紀錄與近況）。
- `player-diagnostics.js`：`teamContext()`（:31）、`analyze()`（:278）（隊內診斷）；`team-records.js` 使用同一來源的生涯統計。

本次只新增可收合歐打單、守備唯讀守位圖與上述查核。公式保持原樣。若要讓排棒預測、RC/3 或進攻產值反映 E 的上壘效益，需要另行決定 ROE 計數、事件權重與跑者推進規則；那是統計模型變更，不能以畫面調整代替。
