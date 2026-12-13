# tests/perf — DD-32 量測（WO-17 G2 起放進 repo）

不在 `npm test` 裡（一次要 30～60 分鐘），需要比效能時手動跑。

## 一行重跑

```
node tests/perf/run.cjs --base 161907e --cur HEAD --tabs Profile,Records --reps 20 --rounds 3 --out D:\baseball-analytics-out\perf\<名稱> --limit 10
```

- `--base`／`--cur`：要比的兩個 commit（`--cur WORKTREE` 量工作中的檔案）。兩版各自匯出、各開一個隔離預覽（`tests/ui-preview-server.cjs`，凍結 fixture，不連 GitHub）。
- 條件（DD-32）：Google Chrome、rAF 60 Hz（開跑前實測並寫進 summary，不在 55～65 Hz 會警告）、CPU 6×（只在量測那一下節流）、390×844 DPR 2 觸控、`/?tabs&motion`。
- 每一輪：每頁每版各 `--reps` 次，兩版交錯（奇數輪反過來先跑），每次都是新頁面。
- `--out` 必須在 repo 外。輸出：`raw-round<N>.json`、`summary.md`。

## 指標（tabload.cjs）

| 指標 | 意思 |
|---|---|
| clickMs | 點分頁鈕後同步程式（切頁＋畫面）的時間 |
| visMs | 第一個看得到內容的畫格 |
| readyMs | 內容看得到而且穩定：畫面內全部不透明、沒有待進場、面板 DOM 500 ms 沒變 |
| ltN／ltSum／ltMax | 長任務數、總長、最長 |
| loafSumB 等 | long-animation-frame 的阻塞時間 |

## 判定規則（K-36 類，WO-17 G1 §6）

單輪 20 次的雜訊約 ±4 %，所以結案要：**交錯 3 輪 × 20 次，三輪的中位差都 ≤ 門檻**，並附 bootstrap 95 % 區間（`analyze.cjs` 會印）。`--limit 10` 時由 `analyze.cjs` 判定，未達標結束碼為 2。

只重算摘要：`node tests/perf/analyze.cjs --limit 10 --tab Profile --metric readyMs raw-round1.json raw-round2.json raw-round3.json`
