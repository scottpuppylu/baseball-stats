# 定期維護

## 每學期結束做一次：重新檢查算法

上次檢查：2026-12-07（六輪檢查，結論寫進 [統計公式](STATS_FORMULAS.md)）

程式沒出錯不代表算法合理，所以要固定請人重看。距離上次檢查超過 180 天，單元測試的輸出會出現提醒（`tests/changelog.test.cjs`），不會擋發版。

1. 找一個沒參與開發的人，或一個全新的 AI，只給 [統計公式](STATS_FORMULAS.md) 和程式，請他逐項說「這個算法合不合理、少了什麼」。
2. 每個意見都用本隊資料驗證。找不到真正的錯誤原因，就維持原本的算法。
3. 改了算法，同一次要改：公式文件、畫面上的指標說明、鎖值（`tests/ui-integrity.test.cjs`）。
4. 做完把上面的日期改成當天。

## 比賽變多時：看哪些分析可以開始做

```bash
node scripts/data-gate.cjs
```

它會列出每一項需要多少資料、現在有多少。標 `READY` 的，用 `node scripts/research-rerun.cjs` 重跑檢查，再決定要不要放上網站；不會自動上架。

## 每季開始前：更新能力卡參數

```bash
node scripts/make-ability-params.cjs --write
```

會更新 `ability-params.js`。更新後跑完整測試，並看幾位球員的分數有沒有不合理的跳動。

## 檢查場記有沒有對不上

```bash
node scripts/check-half-innings.cjs
```

只讀不改。要改正式資料先問負責人。

## 如果有另一個公開版本共用這套算法

目前公開版暫停同步。要移植算法時，兩邊必須算出一樣的數字才算完成：用 `tests/fixtures/stats-snapshot/` 的固定資料各算一次，再和 `scripts/stats_oracle.py`（另外獨立寫的一份計算）比對，差異要是 0。

## 測試說「characters missing from vendor/fonts」：網站字型少了字

新加的中文字不在網站自己的字型裡，會用手機內建的字補，看起來粗細不一樣。

1. 準備 Noto Sans TC 和 Noto Serif TC 的可變字型（Windows 內建在 `C:/Windows/Fonts`）。
2. 執行 `python -X utf8 scripts/build-fonts.py <NotoSansTC-VF.ttf> <NotoSerifTC-VF.ttf>`（需要 fonttools 和 brotli），約一分鐘。
3. 跑 `npm run build:release` 和 `npm test`，再把 `vendor/fonts` 一起提交。
