# 玻璃、按下回饋與換頁過場（維護說明）

給下一個接手的人或 AI：讀完這份就能維護玻璃折射、按下回饋與換頁過場。都是外觀層，不碰資料、同步或統計。`index.html` 的業務腳本不要改，要改行為就從外部 JS 包起來（`siteHooks.after`）。

## 不能破壞的規則

- **美術優先**：效能不夠時，用快取、延後、分批、只算看得到的部分來解決。不准拿掉或降級折射、背景、玻璃質感、光暈和動畫風格。
- **動畫 1.75×**：全站動畫速度一律照 1.75× 規則，不另外加快或放慢。
- **不用大範圍 `:has()`**：會讓每次重算樣式慢 2～4 倍。需要時由 JS 加標記 class。
- **高對比全實心**：`prefers-contrast: more` 和場記的高對比（`body.v2-hc`）都不加任何折射或透明效果。
- **減少動態**：`prefers-reduced-motion` 下照樣有折射和按下形變（折射是靜態畫面，不算動態），只是不播動畫：按下當格直接是縮小／壓扁的終點值，放開直接回原狀，透鏡直接出現、直接消失。換頁只保留很短的淡入，讓頁面不會憑空跳出來。

## 玻璃折射

程式在 `ui-theme.js` 的「Refraction」和「Press lens」兩段，樣式在 `ui-theme.css` 檔尾的「WO-05B9」段。

| 情況 | 做法 |
|---|---|
| Chromium（Android Chrome、桌機 Chrome／Edge） | 真折射。SVG `feDisplacementMap` 透鏡當 `backdrop-filter`，用 `lensFilter(w, h, r, bezel, defocus, split)` 產生。同尺寸只算一次（`lensCache`）。 |
| 玻璃列（下方導覽列、頂列、子導覽、區段列、抽屜） | `window.flRefract(el)` 登記。尺寸變了由 ResizeObserver 重算。移動或動畫中由 `calmGlassWhile()` 暫換霧面（`--fl-glass-moving`），停下那一格換回透鏡。 |
| 按下玻璃按鈕（Chromium） | 一個共用的頂層覆蓋層 `#flPressLens` 移到按鈕上，`backdrop-filter` 換成預先建好的透鏡（彎曲＋分色＋亮邊）。濾鏡在換頁後的閒置時間依按鈕尺寸預先建好（`warmAll()`），按下只改樣式。還沒建好時先用霧面。 |
| WebKit（iPhone、iPad，含 iOS Chrome） | 不支援 SVG backdrop-filter，改用假折射。閒置時把按鈕底下的場景圖（頁面固定背景或首頁主視覺）切一塊，用 canvas 預先算好彎曲與分色，存成圖片；按下時當成按鈕的 `::after` 背景（`--fl-slice`），再加亮邊高光。按鈕底下是會捲動的內容（卡片、表格）時，沒有固定畫面可以先算，就退回霧面。 |
| 高對比 | 全實心，不建、不顯示任何折射（`lensEnabled()`、`pressOn()` 為 false；CSS 也把 `#flPressLens` 設成 `display: none`）。 |
| 減少動態 | 折射照開（`lensEnabled()`、`pressOn()` 不看減少動態），移動中照樣換霧面；只拿掉過渡和淡出（`ui-theme.css` 的 `prefers-reduced-motion` 段）。 |

玻璃按鈕清單是 `ui-theme.js` 的 `GLASS_BTN` 選擇器：下方導覽列、子導覽、區段列、頂列按鈕、抽屜頁籤、工具面板按鈕、`.fl-lens`、`.fl-chip`、版本徽章、日期切換、抽屜開關，以及場記的子頁籤。新增玻璃按鈕時加進這個選擇器。

注意：在有 `backdrop-filter` 的列裡面，子元素的 `backdrop-filter` 看不到頁面（backdrop root 的限制），所以按下的透鏡必須是頂層覆蓋層，不能放在按鈕裡。

## 按下回饋

程式在 `ui-theme.js` 開頭的 press layer。

- `pointerdown` 當下加 `.ui-pressed`；放開改成 `.ui-release`（80 ms 收回，160 ms 後移除）。
- 按下的那一格就要看得到回饋：玻璃按鈕顯示透鏡，其他按鈕顯示 `#flRipple` 光暈。
- 量位置（`getBoundingClientRect`）要在改 class 之前做，不然會強迫多一次樣式重算。
- 下方導覽列的果凍：`.ui-pressed` 用 keyframe `fl-jelly-in`，從部分形變開始，所以按下那一格就有形變。CSS transition 的第一格會停在起始值，所以這裡不用 transition。手指左右移動時，用 `--fl-jx` 跟著偏移。只動 transform。放開用 `--fl-ease` 收回，不回彈過頭。
- 下方導覽列的選取膠囊（`ui-comfort.js` 的 `moveThumb`）：手指按下的那一格就開始滑向目標。沒有變成點擊時（滑走、取消），會滑回目前頁。

## 換頁過場

- 換頁本身是 `index.html` 的 `switchMainTab`，同步完成。外觀層在 `siteHooks.after('switchMainTab', …)` 接手。
- 觸控點導覽列時，先畫出新的選取狀態，下一格才換頁（`ui-comfort.js` 的 `soon()` / `afterPaint()`），所以按下立刻有反應。
- 新頁進場（`ui-theme.js` 的 `revealPage`）：面板只做位移，不從透明開始；各區塊從 45% 亮度依序變亮。任何一格都不能是空白頁（只剩星空和標題列）。
- 捲動到畫面外的區塊，進入畫面時才淡入（`ui-delight.js` 的 `revealSections`）。
- 換頁捲回頂端一律寫 `window.scrollTo({top: 0, left: 0, behavior: 'instant'})`。少了 `left`，瀏覽器要先把新頁整頁排版，才知道目前的水平位置（CPU 6× 約 400 ms）。
- `pointerdown` 裡不要在別人寫過樣式之後讀版面；要量位置就放到同一格的 `requestAnimationFrame` 裡，按下那一格的回饋才不會被拖慢。

## 量測方式

改這幾塊之後，要在 CPU 6× 降速、60 Hz 下用自動腳本量，並附改前、改後的數字：

- 按下到第一個有回饋的畫面 ≤16 ms；
- 抽屜開關、換頁的 p95 frame time 不能比改前差；
- 連按不漏按；
- 換頁 0 個空白格。

截圖要看手機（384、390 寬）、平板直／橫、桌機。
