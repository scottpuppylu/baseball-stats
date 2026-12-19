# 玻璃、按下回饋與換頁過場（維護說明）

給下一個接手的人或 AI：讀完這份就能維護玻璃折射、按下回饋與換頁過場。都是外觀層，不碰資料、同步或統計。`index.html` 的業務腳本不要改，要改行為就從外部 JS 包起來（`siteHooks.after`）。

## 不能破壞的規則

- **美術優先**：效能不夠時，用快取、延後、分批、只算看得到的部分來解決。不准拿掉或降級折射、背景、玻璃質感、光暈和動畫風格。
- **動畫 1.75×**：全站動畫速度一律照 1.75× 規則，不另外加快或放慢。
- **不用大範圍 `:has()`**：會讓每次重算樣式慢 2～4 倍。需要時由 JS 加標記 class。
- **高對比全實心**：`prefers-contrast: more` 和場記的高對比（`body.v2-hc`）都不加任何折射或透明效果。
- **減少動態**：`prefers-reduced-motion` 下照樣有折射和按下形變（折射是靜態畫面，不算動態），只是不播動畫：按下當格直接是縮小／壓扁的終點值，放開直接回原狀，透鏡直接出現、直接消失。換頁只保留很短的淡入，讓頁面不會憑空跳出來。

## 2026-12-20 起的玻璃（WO-20 G3，先讀這段）

- 折射改由 GPT 交件的核心 `liquid-glass.js`（`window.LiquidGlass.attach(el,{shape,photo,radius})`）畫，原封不改光學數值（PO-298／302）。規格、五種形狀、哪些東西套玻璃，以 `docs/DESIGN.md` §5 為準。
- `ui-theme.js` 的 `applyLens` 在有核心時改呼叫核心：依圓角與尺寸自動選 circle／capsule／card；選中透鏡（GROUPS）一排分頁用 `lens`、側欄清單用長 `capsule`；內容區每個獨立按鈕由「PO-303」段自動套（MutationObserver 接新按鈕）。
- 核心接手的元素有 `data-lg-host`，`ui-glass-po.css` 末段把它們原本的底色與 backdrop 清掉；疊層開啟時只留底欄和選中透鏡在折射。
- 減少透明度只在蘋果系統跟隨（PO-300）；高對比仍全實心。
- 下面「玻璃折射」段是 G3 以前的 SVG 透鏡做法，核心不存在時才會走到，留作退路與歷史。

## 玻璃折射

程式在 `ui-theme.js` 的「Refraction」和「Press lens」兩段，樣式在 `ui-theme.css` 檔尾的「WO-05B9」段。

| 情況 | 做法 |
|---|---|
| Chromium（Android Chrome、桌機 Chrome／Edge） | 真折射。SVG `feDisplacementMap` 透鏡當 `backdrop-filter`，用 `lensFilter(w, h, r, bezel, defocus, split)` 產生。同尺寸只算一次（`lensCache`）。 |
| 玻璃列（下方導覽列、頂列、子導覽、區段列、抽屜） | `window.flRefract(el)` 登記。尺寸變了由 ResizeObserver 重算。移動或動畫中由 `calmGlassWhile()` 暫換霧面（`--fl-glass-moving`），停下那一格換回透鏡。 |
| 按下玻璃按鈕（Chromium） | 一個共用的頂層覆蓋層 `#flPressLens` 移到按鈕上，`backdrop-filter` 換成預先建好的透鏡（彎曲＋分色＋亮邊）。濾鏡在換頁後的閒置時間依按鈕尺寸預先建好（`warmAll()`），按下只改樣式。還沒建好時先用霧面。 |
| WebKit（iPhone、iPad，含 iOS Chrome） | 不支援 SVG backdrop-filter，改用假折射。閒置時把按鈕底下的場景圖（頁面固定背景或首頁主視覺）切一塊，用 canvas 預先算好彎曲與分色，存成圖片；按下時當成按鈕的 `::after` 背景（`--fl-slice`）。切片裡的彎曲集中在邊框，邊框有 3 px 光譜分色，朝左上的邊框有鏡面高光、右下有微弱反光（切片畫在字的下面，分色不會撕裂文字）。按鈕底下是會捲動的內容（卡片、表格）時，沒有固定畫面可以先算：霧面之外再加頂部光澤、左藍右暖的光譜邊、底部反光（`#flPressLens.fl-frost`），不會只剩霧面。注意：`.fl-slice-on:not(#fl-x)::after` 的 `:not(#fl-x)` 不能拿掉，頂列鍵有一條帶 id 的 `#appHeader button::after { content: none !important }`，會把切片整個蓋掉。 |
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

## 常駐動畫不能占主執行緒

首頁一直在動的裝飾，如果每一格都要主執行緒出一張畫面，任何按鍵的 `pointerdown` 都要排隊才輪得到（CPU 6× 下約 30 ms）。規則：

- 星空（`ui-delight.js` 的 `starField`）在 Worker 的 OffscreenCanvas 上畫（`transferControlToOffscreen`）。主執行緒只送尺寸、滑鼠視差、開／停。不支援時才在主執行緒畫。
- 「查看全部賽事」的星環不用動畫自訂屬性（`@property` 不能由合成器執行）。它用一張比按鈕對角線大的正方形 conic 光，以 `transform: rotate` 轉動（`.fl-orbit-ring` / `.fl-orbit-glow`），外框遮罩和光暈模糊不變。
- 新增無限循環的裝飾時，只動 `transform` / `opacity`，或放進 Worker；不要用 rAF 迴圈或動畫自訂屬性。
- Click Spark 在畫完那一格之後才放（`requestAnimationFrame` 再接 `setTimeout`）；導覽列發光條的寫入放進同一格的 rAF。

## 已知問題（PO-66：研究後試 3 輪仍未達標）

- 下方導覽列按下到第一個回饋（CPU 6×、60 Hz）：改前 33–39 ms；三輪後 384 寬 16.5–20.3 ms、390 寬 15.8–21.5 ms（頂列鍵 10–16 ms）。目標 ≤16 ms，還差 0–5 ms。剩下的是導覽列四個 `pointerdown` 處理器（透鏡定位、果凍、膠囊、火花，6× 下合計約 10 ms），加上同一格的樣式重算（約 5 ms）。60 Hz 下輸入最晚要等一格才會被處理，這部分是物理下限。試過的做法：火花延到畫完那一格；星空搬到 Worker；星環改成合成器旋轉；導覽列發光條的寫入延到 rAF。參考來源見下節。
- WebKit（Safari／iPad／Mac）頂列鍵按下的折射切片：第 1 輪發現切片被 `#appHeader button::after { content: none !important }` 蓋掉、從未顯示，加 `:not(#fl-x)` 後才出現；第 2 輪加邊框分色與左上高光，看圖評為「太暗像黑色玻璃珠、高光像白線」；第 3 輪把色調由 ×.86 改為 ×1.25＋34、高光強度 .55→.38。第 3 輪看圖（平板直 820、桌機 1440）：不再過暗、白線消失，但看起來仍像霧面球，中心放大與邊緣分色不明顯，背景沒有被扭曲。剩餘成因：WebKit 不支援把 SVG `feDisplacementMap` 用在 `backdrop-filter`，切片是按下當下用 canvas 對背景取樣的靜態近似，能做的位移與色散有限。可能的下一步（未試）：參考 liquid-glass-js 的「clone mode」，把背景節點複製進裁切層再套 SVG filter。截圖：`D:aseball-analytics-out\WO-05B9\shots-g2r1-webkit`～`shots-g2r3-webkit`。
- 手機（WebKit）下方導覽列的霧面鍵：第 3 輪已達標，按下的鍵不再比旁邊暗，圖示與星空透得出來。這裡只記錄做法：`.fl-frost` 有四層，依序是光澤、底光、光譜邊，最後疊白 .10。

## 參考來源與第三方程式碼

PO-64 研究時讀過的資料（只參考做法，沒有直接複製任何第三方程式碼，所以沒有需要附的授權聲明）：

- web.dev「Optimize Interaction to Next Paint」：把非必要的工作延到畫完那一格之後（rAF＋setTimeout）。https://web.dev/articles/optimize-inp
- web.dev「OffscreenCanvas — speed up your canvas operations with a web worker」。https://web.dev/articles/offscreen-canvas
- MDN `HTMLCanvasElement.transferControlToOffscreen()`。https://developer.mozilla.org/docs/Web/API/HTMLCanvasElement/transferControlToOffscreen
- Chrome for Developers「High-performance CSS animations」、web.dev「Animations and performance」：只動 transform／opacity。https://web.dev/articles/animations-and-performance
- kube.io「Liquid Glass in the browser」：邊框彎曲、鏡面高光的做法（該頁沒有授權，只參考概念）。https://kube.io/blog/liquid-glass-css-svg/
- liquid-glass-js（MIT，Eamon Liu）：WebKit 的折射替代做法（只參考，沒有複製程式碼）。README：https://cdn.jsdelivr.net/npm/liquid-glass-js@0.1.0/README.md ，demo：https://eamonliu.github.io/liquid-glass-js/
- Apple WWDC25「Meet Liquid Glass」：光澤、光譜邊、厚度三層。https://developer.apple.com/videos/play/wwdc2025/219/

日後如果直接採用 MIT／Apache／BSD 程式碼，要保留原授權聲明，並在這節和 `docs/THIRD_PARTY_LICENSES.md` 登記。

## 量測方式

改這幾塊之後，要在 CPU 6× 降速、60 Hz 下用自動腳本量，並附改前、改後的數字：

- 按下到第一個有回饋的畫面 ≤16 ms；
- 抽屜開關、換頁的 p95 frame time 不能比改前差；
- 連按不漏按；
- 換頁 0 個空白格。

截圖要看手機（384、390 寬）、平板直／橫、桌機。

## WO-20 夜場玻璃（`ui-night.css`／`ui-night.js`）

WO-20 改版後，畫面上的玻璃由 `ui-night.*` 決定，上面各段的折射程式（`ui-theme.js` 的透鏡）仍在用，只是樣式被新層蓋過。數值都在 `ui-night.css` 開頭的 `--n-*` token。

| 位置 | 做法 |
|---|---|
| 導覽列、頂列、子導覽、區段列、分段滑塊 | 填色＋暗度 `--n-dim-bar`＋內側 1px 亮邊 `--n-rim-in`＋外陰影 `--n-drop`。Chromium 掛 `ui-theme.js` 透鏡（元素有 `fl-lens-on`，暗度改 `--n-dim-lens`）；其他瀏覽器用霧面 `--n-frost-bar`。側欄的霧面／透鏡只在 1280 以上且是滑鼠時開。 |
| 主卡（S5） | `ui-night.js` 在整頁後方放一張固定的 WebGL 畫布，替每張卡畫邊緣折光帶；卡片加 `g3-gl-card`，本身只留填色＋暗度，偽元素關掉。`window.g3Glass.state()` 回傳 `{on, cards, lost}` 方便檢查。 |
| 主卡退路（S1） | 沒有 WebGL、畫布遺失、或裝置設「減少透明度」時：`::before` 放填色、暗度與霧面，`::after` 用兩道遮罩畫 12px 邊緣帶（數字磚 8px）。 |
| 長列表卡（`.g3-frost`）、球隊數字磚 | 不進畫布，只用厚霧面。卡中卡沒有自己的玻璃層與陰影。 |
| 減少透明度（`g3n-rt`） | 暗度 .72、霧面 18px，仍有亮邊。 |
| 高對比（`prefers-contrast: more`、場記 `v2-hc`） | 暗度 .94，不加霧面與邊緣帶。 |

這台開發機的系統開著「減少透明度」，用 Playwright 截正常模式的圖時要用 CDP `Emulation.setEmulatedMedia` 把 `prefers-reduced-transparency` 設成 `no-preference`。
