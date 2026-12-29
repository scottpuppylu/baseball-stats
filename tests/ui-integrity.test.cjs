const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const {appHtml} = require('./app-source.cjs'); // index.html + app-*.js (WO-07 split)
const html = appHtml().replace(/\r\n/g, '\n');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');

// v9.1 (2026/10/20): user-requested removal of the redundant photo button and its one upload handler.
// Avatar markup, sizing, cropper and direct photo upload remain unchanged; ui-avatar verifies the retained path.
// v9 (2026/10/20): authorized health profiles and batting-side direction correction; three additive DOM IDs.
// Original handlers stay identical; pure rules, isolated profile writes, retroactive rebuild, and left/right/switch UI have behavioral tests.
// v8.1 (2026/10/19): collapsible lineup and a read-only defense field. One additive DOM ID;
// business-script and action-handler hashes remain byte-identical to v8.
// Baseline v8 (2026/10/18): authorized vertical setup, live lineup card, position snapshots,
// per-slot substitution and shared pitcher/position changes. Existing handlers remain in order;
// five new DOM IDs are additive. Behavioral coverage: ui-scorebook-lineup and scorebook-lineup.test.
// Baseline v7 (2026/10/16): restore original direct GitHub sync under explicit RISK_ACCEPTED;
// add offline/read-only-shell guards and prevent game-id collisions with random 128-bit IDs. Formulas, data formats, handlers and DOM IDs remain unchanged.
// Historical baseline v6 (2026/10/13, mobile-app branch): security fix only. The exposed GitHub credential is removed; reads try the
// secure API first (same content and sha), uploads go through cloud-sync.js → cloud-api/ (signed per-person session,
// server-held credential), and the main→data legacy merge (which needed a credential and is complete) is disabled.
// v6.1: an offline read says so (err.offline) instead of falling through to a raw network error.
// Merge, conflict retry, statistics and every renderer are unchanged. Diff and reasons: docs/archive/MOBILE_QA.md.
// Baseline v5 (2026/10/11): authorized data-safety fixes: uploads merge with other devices' changes instead of
// overwriting them, no preset batting result and no recording after three outs, no invented pitching numbers or
// hard-coded pitcher, and the review editor resets outs when an event type changes (one new onchange handler).
// The v1-v4 baselines and authorized-diff chain remain in git history; see docs/archive/UI_QA.md.
// 2026/11/01 (requested): the scorebook drops the 內野飛球 type and the located 界外K result buttons (two handlers, two ids).
// 2026/11/01 (requested): changing the pitcher mid-half-inning asks first (on 10/31 the pitcher menu had been switched to
// the fielder for single outs, which rewrote the pitcher and the field positions); the review editor offers to put a wrong
// one-off pitcher name back. Defense records only the pitcher (no fielder: defense has no landing points). Undo recounts every remaining record's outs;
// entering a defensive half with a different pitcher than the last one warns.
// 2026/11/04 (WO-02 V-03, authorized): deleting a game and saving a review edit send logs.json only after games.json
// reached the cloud; otherwise the logs stay a local draft and the message says so. Covered by games-logs-order.test.
// 2026/11/08 (WO-02 V-03b, authorized): 重新同步 likewise sends logs.json only after games.json reached the cloud.
// Covered by retry-sync-order.test.
// 2026/11/08 (WO-02 V-02, authorized): an upload serializes once and records exactly what it sent as the cloud base.
// Covered by sync-feedback.test (V-02).
// 2026/11/08 (WO-02 V-04, authorized): after showing a backup copy, the page reads the cloud once more in the background
// with a 15 s limit. Covered by backup-reread.test.
// 2026/11/08 (WO-02 V-08, authorized): after a merged guest roster upload, edits made on the page during the upload go
// back on top of the merged copy. Covered by guest-merge.test.
// 2026/11/08 (WO-02 V-09, authorized): tags, the 簡承均 switch, game start and pitching change save locally through
// storeLocal, which never throws and shows 「本機暫存失敗」. Covered by local-save-safe.test.
// 2026/11/08 (WO-02 V-17, authorized): the inning upload button's 3 s reset keeps its timer id, is cleared by the next
// upload and never unlocks the button while an upload runs. Covered by inning-sync-timer.test.
// 2026/11/08 (WO-02 V-41, authorized): jerseys must be whole numbers 0–999 (empty is not #0) and a new player needs a
// date. Covered by jersey-input.test.
// 2026/11/08 (WO-02 V-42, authorized): a pitcher's runs from defensive events are added as numbers. Covered by
// defense-runs-number.test.
// 2026/11/08 (WO-02 V-56, authorized): avatar src/alt and the initial are escaped, and unsent drafts are cleaned like the
// cloud copy before they are shown. Covered by escape-output.test.
// 2026/11/08 (WO-02 V-58, authorized): a player photo is kept and shown only when it is an image data URL. Covered by
// avatar-image-only.test.
// 2026/11/08 (WO-02 V-59, authorized): a CSV name starting with = + - @ gets a leading ' so it stays text. Covered by
// csv-formula.test.
// 2026/11/11 (WO-03 B1, authorized by 總監 DD-17): the player profile gets an identity head (name picker with the
// select overlaid, ‹ › beside it, photo, filled-in basics, tags, batting basics). One handler changes: the inline
// 清除頭像 onclick="clearAvatar(...)" becomes the camera button's onclick="event.stopPropagation(); openAvatarMenu(this, ...)";
// clearAvatar is unchanged and runs from that menu (換照片／清除頭像) with its own confirm. Four additive ids:
// profileIdentity, playerPick, playerPickName, playerPickJersey (playerSelectAvatarBadge stays, now after them; no id
// removed). Covered by ui-avatar, ui-player-health and ui-avatar-menu.
// 2026/11/28 (WO-05 B8-3, PO-51, authorized by 總監): the old scorebook screens are removed; v2 (scorebook-v2.js) is the only
// scorebook. Deletions only: the old setup form (setup_game_* fields stay), the old live scorer inside #activeGameContainer
// (the container stays) and the business-script functions that drew them. The business script and the handler list are
// the previous ones with lines removed and none added or changed (checked as a subsequence of b4b66d2); 62 ids removed,
// none added (list: out/WO-05B8/b83-removed-ids.txt). setupLineupGrid, interactiveFieldSvg, trajectoryButtonGroup and
// runsScoredButtonGroup move from must-exist to must-not-exist below. v2 behavior: ui-v2-* and the rewritten scorebook tests.
// 2026/12/06 (WO-22 G2, R63/G49, authorized by 總監 G2 ruling 6): one business-script function changes. isGameScoreRecorded
// now returns StatsCore.scoreCheck(game, ourBat).tracked (final score, half-inning runs and play-by-play runs must agree;
// 0:0 only with scoreTracked:true) instead of "either side > 0"; its comment is rewritten. Nothing else in the script,
// no handler and no id changes. stats-core.js and stats-thresholds.js are added as external scripts. Covered by
// stats-core / score-check unit tests and ui-round3.
// R72 (WO-22 G112/G113): re-hashed after the RC/3 help text (combined outs, 樣本少 under 6) and the pitcher-table K
// header (三振（合計・界外／揮空）); text only, no handler and no id changes.
// R72 (WO-22 G113/G114): re-hashed again after the box-score K split in app-review.js (合計／界外／揮空, G113) and the
// app-stats.js K aggregation (a missing k_swing goes to k_unc 未分類K instead of being imputed as swinging, G114 A10;
// SDI weights 未分類K like 揮空K, so its numbers are unchanged). Logic named above only; no handler and no id changes.
// R72 (WO-22 G2, PO-103 b): re-hashed after app-review.js adds one small line under the legacy line score,
// 「逐局得分可能不準，終場為準。」, shown only when the score is recorded. Text only; no handler and no id changes.
// R72 (WO-22 G2 supplement, rulings 1/2/4): re-hashed after (1) index.html's isGameScoreRecorded comment and app-review.js's
// missing-score hint (PO-103: a filled-in final score counts, mismatches are only reported), (2) K-04: the legacy line
// score adds half-inning runs with Number(). Comment, text and number coercion only; no handler and no id changes.
// R72 (WO-23 G2): re-hashed. The business script is index.html's inline script plus the app-*.js files (app-source.cjs), so
// it carries every WO-23 page-code change listed in docs/STATS_FORMULAS.md: item 11 (isRunnerOutPlay also reads a playId
// starting play_runner_ as a runner out, read side only), wRC+ off the pages (hidden woba_idx for the legacy lineup),
// 控球 naming, FKR description only, at-least-one-out share, ability cards, single 40 PA / 40 BF threshold. Item 12 was
// withdrawn (PO-106): the exclusion toggle is byte-identical to 13315bd. Handlers unchanged (same hash as 13315bd). Two ids added, none removed or reordered (old list is a prefix-subsequence): playerAbilityCard and
// pitcherAbilityCard, the ability-card containers (app-stats.js / app-pitching.js render into them).
// WO-23 G3: the batter ability card opens collapsed (director G3); one more id, playerAbilityDetails (the folded details,
// target of the toggle's aria-controls). Without it the id list hashes to the G2 value 925abd0e... exactly. The toggle is
// bound with addEventListener, so the handlers hash is still the 13315bd value.
// The details are drawn on first open (G3 perf), so the script hash moved again; ids and handlers did not.
// Director G3 ruling: the WO-24 slots (綜合打擊 cell, placeholder chips) are no longer drawn; script hash only.
// R72 (WO-24 G2): re-hashed. The business script carries the WO-24 G2 page-code changes listed in docs/STATS_FORMULAS.md
// (weights version file, 14 removed metric options, xBA/xSLG/xwOBA, luck chart and SDI display removed, sFIP -> 被上壘率,
// 投手可控表現 card, MVP award name / co-MVP / team-average label, 觀察 diagnosis wording). Handlers unchanged (same hash).
// Three ids removed, none added or reordered (the new list is a subsequence of the 8eac6d1 list): profileExpectedChart,
// luckSampleBadge, luckRegressionChart (the expected-stats chart and the luck-regression chart, WO-24 item 7).
// R72 (WO-24 G3): re-hashed. The only business-script change is the leaderboard BB/K tip text in app-shell.js
// ("K=0 則計為 BB 數" -> "K = 0 時寫「無資料」", matching StatsCore.rate since WO-22). Handlers and ids unchanged.
// R72 (WO-25 G2a): re-hashed. Business-script changes: app-stats.js (B31 known-type wOBA/SLG denominators, B32 rate/type
// eligibility flags, B05 dedupeLogs, A04 paShare), app-pitching.js (ourErrors null when 0, PO-120 E counted as a batter
// faced, PO-122 error-run bounds, B30 excluded/simulated games, B15 full halves, 未知投手 row, A30 unused goAo/sWhip
// removed), app-scorebook.js (E key event), app-review.js (PK20 out check on a copy before saving).
// Handlers and ids unchanged (same hashes). Details: out/WO-25 R72_TEST_CHANGES.md.
// R72 (WO-25 G2a, item 31 A28): re-hashed once more after app-pitching.js counts walk-free complete halves (p.walkFree).
// R72 (WO-25 G2a, item 28 PO-114): re-hashed after app-pitching.js keeps per-game pitcher lines and attaches p.fixedScale.
// R72 (WO-25 G3): re-hashed. Only change: app-pitching.js pitcher-studio note 我方失誤 reason text (E key exists since PO-120).
// R72 (WO-25 G3, director ruling radar = bars): re-hashed after app-stats.js profile and compare radars take their PR from
// PlayerDiagnostics.radarPrs (shrunk values, same as the diagnosis bars). Handlers and ids unchanged.
// R72 (WO-28 G1, B42): re-hashed after app-stats.js radarSampleNote keeps the radar note inside its card (the card grows),
// hides a radar with no PR on any axis behind one plain line, and lists the four values in a tap-open <details>
// (radarRawText, radarEmptyText added). No number changes. Handlers and ids unchanged.
// R72 (WO-28 G2, director G2 order items 1-16, PO-125/129/130/131/132, B39/B44/B45): re-hashed. The business script carries
// the WO-28 G2 display changes (PR bars + team-average line, radar PR labels, wOBA+, plain names, 無資料 / 資料累積中,
// recent-form card, MVP line, pitcher bar card, lineup relative runs and fixed 60 minutes, glossary rewrite); no calculation
// function changes except PO-131 timeLimit (AC-2: out/WO-28/calc_diff.json). Two handlers added, none removed or reordered:
// onclick="openGlossaryCard('${info.card}')" (ⓘ link to the glossary card) and onclick="openPitcherDetail(this)" (pitcher
// detail layer). 45 ids added, none removed or reordered: the glossary card anchors gloss-* (41 live + 4 retired), so 227 -> 272.
// (#lineupSimTime -> #lineupSimMinutes lives in lineup-recommender.js, outside this hash.) List: out/WO-28/integrity_calc.txt.
// R72 (WO-28 G3: code / code2 D items, fix1 LAYMAN_R1, fix2 OD-33 21 要 + 11 可選 with the PO-133/137 不用 reverts and
// PO-138 lineup scope): re-hashed. Display strings only (labels, tap-detail lines, plain notes, A-25 戰績 lines), plus the
// PO-134 entry in StatsCore.SCORE_UNTRACKED_OVERRIDES (a ruling table, not a formula). Handlers and ids unchanged (same hashes).
// List: out/WO-28/g3/fix2/CHANGE_ROWS.md.
// R72 (WO-28 G3 fix2 B-06): re-hashed again after the pitcher-table rank note was split into two nowrap spans
// (wording unchanged) so the 14 columns fit at 1280. Handlers and ids unchanged.
const BASELINE = {
  // R72 (WO-28 G3 fix2 §4-2): re-hashed after the comparison explanation line moved out of the table body and its 資料累積中 cells took the two-line A-49 form (display only).
  // R72 (WO-28 G3 director audit of 569ab01): re-hashed after B1 (ISO leaderboard no longer waits on 50 batted balls), B2
  // (本期 label says 逐場合計, 不含年度彙總) and the PO-137 reverts. Display only; handlers and ids unchanged. List: out/WO-28/g3/final/AUDIT_FIX.md.
  // R72 (WO-28 G3 director rulings on 59522fe): re-hashed after the glossary text edits (ISO gate note, 越高／越低越好 on standard stats,
    // pitcher table sub-header). Display text only; handlers and ids unchanged.
    // R72 (WO-31 G1): re-hashed. Business-script changes: rc_3 / glossary wording (R-M19, R-M20, no number change), the
    // 得點圈 and 換算 1.2 notes, R-S03 null for a zero denominator (woba, babip, bb_pct, k_pct; rc and seca kept per G112 A1a),
    // R-S04 compareRanges reads getFilteredLogs. Handlers and ids unchanged. List: out/WO-31/G1_TASK_REPORT.md.
    // R72 (WO-31 G2, PO-161): re-hashed. Business-script changes: R-M02 paper rows fixed in the OBP bootstrap, R-M03 pitcher
    // Bonferroni ranks, R-M04 pitcher main number = BB rate (保送換算值 moved to the detail layer), R-M08 type shares skip
    // default-LD games, R-M09 form baseline = games before the last 5, R-M13 RC/3 index (100＝隊平均), R-M14 team average
    // minus self, PO-153 compare baseline line, glossary before/after blocks, nowrap on the new RC/3 index and 之前的比賽上壘率
    // lines (phone/tablet line breaks). Handlers and ids unchanged. List: out/WO-31/G2_TASK_REPORT.md.
    // R72 (WO-19 G2 batch 1, PO-102): re-hashed. Display markup only: the leaderboard metric card shows the 打席 rule and
    // folds the formula and explanation into a <details> 「公式與說明」. Handlers and ids unchanged.
    // R72 (WO-19 G2 batch 2, PO-102/124): re-hashed. Display markup only: index.html drops four English eyebrows on 打線
    // (N14) and the 能力卡 RC/3 tile drops its explanation line (it is in the tap layer). Handlers and ids unchanged.
    // R72 (WO-19 G2 batch 4, D-02/D-10): re-hashed. Display text only: wording unified with the leaderboard names
    // (ISO, 攻擊指數, 高飛犧牲打, n 安打, SF note), user-facing 「GitHub」 → 「雲端」, the empty spray-chart note moved above
    // the field at 12px, 場數不足 nowrap. Handlers and ids unchanged.
    // R72 (WO-19 G3, 總監核准僅文字): re-hashed. app-scorebook.js user-facing 「GitHub」 → 「雲端」 in four UI strings (sync button,
    // failure toast, progress toast, success toast). Function names, commit messages, handlers and ids unchanged.
    // R72 (WO-20 G3 圖表段, PO-270/271/274, DVZ_ISSUES): re-hashed. Display only: chart configs (pies and polar become bars,
    // bar-end values, team-average ticks and lines, neutral colours), the attack-index tile shows the index with a bar from
    // 100 instead of the 「成」 sentence (DVZ-66), no English abbreviations in labels. No calculation function changes;
    // handlers unchanged. One id added: #profileHitTypeTitle (the hit-type title now says what the bars show), 272 -> 273.
    // R72 (WO-20 G3 批 2/5b/7a, R1 corrected 12/19, PO-255/273/274): re-hashed. Radars draw actual values on a
    // team-average scale (no PR): batterRadarModel / pitcherRadarModel / radarScaleHtml, a 3-axis pitcher radar, the pitcher
    // card shows 局數/失分/保送/三振 (PO-273), getAggregatedPitcherStats takes an optional {range, noBaseline} (default
    // unchanged), compare dumbbells and range bars, tile sub lines, scale ends below 0 read as text, ability-card rows are
    // actual-value meters on the radar scale (no PR). No change to any stat
    // formula; handlers and ids unchanged.
    // WO-20 pitcher stability (12/19): a 4-axis pitcher radar (連續保送 drawn at 5+ counted walks, else empty), the
    // 逐場保送 card and the 換投時間軸 on the game page. Two additive ids: pitcherWalkGamesCard and the glossary card
    // gloss-pitch-walk-run. No stat formula changed; handlers unchanged.
    // WO-20 批 7 (12/19): neutral spray tiles, 樣本少 badge with the threshold under it, 「落點 n 球（有記方向的）」. Text only.
    // WO-20 批 7 (12/19, later): compare titles 「（藍方）／（金方）」 with full-width brackets (no Latin letters on screen). Text only.
    // R72 WO-20 G3 (總監 12/19, PO-255/264): the PR glossary card gloss-pr is deleted (no screen shows PR); one id fewer.
    // WO-20 G3 (12/19 evening, D-DATAVIZ DVZ-70/71): the pitcher card keeps one line under each bar (range, rank and note open
    // in the tap layer) and no longer repeats 保送率 (its rank moved to the overview tile's detail). Display only; handlers and ids unchanged.
    // WO-20 G3 (12/19 night, AUDIT_1215 75): the analysis bubble chart x title is the bare metric name (no 「橫軸：」) in a brighter grey. Text only.
    // WO-20 G3 round 2 (總監 on PO-292, 12/19 night): the radar axis names and the quadrant chart titles pass through the
    // code layer (ISO, BABIP, OPS+ on the canvas), and so do the custom chart axis titles. Label text only; handlers and ids unchanged.
    // G3 round 2 (G3_VERIFY 3, 11): radar axis labels carry the numbers under the name (drawn inside the label boxes, off the
    // web), and the hit-type title names the biggest bar. Chart drawing only.
    // G3 round 2 (G3_VERIFY 4, 9): the quadrant 「隊平均」 labels move off the dots; the custom chart sizes dots by the third
    // item and titles its y axis (flat, above the axis); the profile card is titled 能力長條; the 綜合打擊指數, 保送率 and
    // 每 3 出局 cards say their name once (G3_VERIFY 2). Chart drawing and text only; handlers and ids unchanged.
    // G3 round 2 (G3_VERIFY 7, 2): 滿 N 打席才列入 kept on one line; the unscored line score drops its repeated 安打 column
    // G3 round 2 戊 (總監 round-2 order 三): glossary keeps only our own metrics; ids gloss-r, gloss-fielding, gloss-dh, gloss-runner-out removed
    // G3 round 2 (G3_VERIFY 7, 10; AUDIT_1215 14, 56): the leader tiles move 「滿 N 打席才列入」 into their tap layer, the radar
    // source note stays on one line, the custom chart keeps its y-axis name in the config, the leaderboard threshold line
    // no longer repeats the number. Text only; handlers and ids unchanged.
    // G3 round 2 (AUDIT_1215 10, 11, 74): compare folds rows and fields no one has data for, shorter notes, the correlation
    // line names its threshold. Text and empty states only; handlers and ids unchanged.
    // G3 self-check (12/20, R8 and compare cards): the lineup attendance status becomes one capsule line
    // (已出席 N 人・陣容充足) and the compare cards wrap each figure whole. Text and classes only; handlers and ids unchanged.
    // R72 WO-17a leftovers (WO-20, PO-153): the ops_plus glossary example sentence and the ability tap-layer woba note
    // line are gone (the ITEM_NOTE table goes with it). Text only; handlers and ids unchanged.
    // WO-20 fixes (12/24, PO-313~315, PO-317, PO-318): radar and spray wording and colours, 逐場保送 bars, bare tag ×.
    // Display only; handlers and ids unchanged.
    // WO-20 FIX2 (12/24, design review): titles say 落點圖, 兩人比較, 全隊; the cross chart opens on 保送率 × 長打率; the base-order card says when its number appears. Text and defaults only.
    // WO-20 FIX3 (12/24, PO-324~327): the DH switch is one row on the lineup page (dhStatusExplanation gone, lineupRules added);
    // player-against-team charts are one bar from the team average, the compare chart is two bars back to back. Display only.
    // WO-20 FIX4 (12/24, PO-328~333): 左右並排 is the default cross chart (customPairs), plus 安打組成 and 最近誰在打 (teamHitMixCard,
    // teamFormGridCard); the quadrant chart names its players. Three additive ids; display only.
    // R72 (WO-47, PO-383, 12/29): everyone has a place in the rankings (few plate appearances are counted on from the others),
    // the leader tiles fall back to the best of everyone, and the whole-team values are read once per call (same numbers).
    // R72 (WO-37, PO-272/324/334~343, 12/24): re-hashed. The team page's three tabs became two levels (one additive id:
    // overviewLogs), rank badges are plain numbers, the compare cards drop the second attack index, the team page lists every
    // batter's average, the batting order shows each part beside the team average. No stat formula changed.
    // R72 (WO-38, PO-365, 12/25): re-hashed. The ability details compare this span with the career in three columns
    // (selfCompareHtml); the words 拉過／拉回 are gone from the screens. Display only: the numbers, ranges and the 變好／變差 test are unchanged.
    // R72 (WO-38, PO-366~373, 12/25): re-hashed. The radar comes first (one additive id: uaCore, 274 -> 275); the compare cards
    // drop their photo (it moved above the radar); repeated numbers sit in one 「看全部數字」 fold on 個人 and 比較 (none removed);
    // small samples show their numbers with the count beside them; the two team charts say the answer in the title and use white
    // and grey. Display only: no stat formula or threshold changed.
    // WO-21 (2026-12-25): recordChecks (stats-core.js, read only) marks records that contradict each other; the lineup page and the
    // loading lines use plain words; #recLockNote is new. No stat formula, threshold or lineup model value changed.
    // WO-21b (2026-12-25): fetchGitHubHistory (read only) lists the uploads of one data file for 覆盤 修改紀錄／找回比賽; no formula changed.
    // R72 (WO-39, PO-374, 12/25): re-hashed. The three radars draw a clear white outer ring, lighter inner rings and a thicker player
    // line, and the phone compare radar is larger. Looks only: axes, scales, values and every stat formula are unchanged.
    // WO-26 (KI-FIRST-PARTIAL): loadLogsFromGitHub only uncovers the pages (html.fl-first-data) after the first draw; no number changed.
    // R72 (WO-29, PO-381~383, 12/25): re-hashed. The lineup page shows the order as soon as it opens (new ids #luRec, #luBoard,
    // role switch), today's attendance and own order survive a reload, and every comparison names who is ahead and by how much.
    // Words and layout only: no stat formula and no lineup model weight changed (BACKTEST.md: the search stays as it was).
    // WO-48 (R61, 12/29): renderPage draws inside statsOnce, so one page reads the whole-team values once. No formula changed; every
    // total, player game, record and team game was compared with the version before (41 sets, 0 different).
    // R72 (WO-52, PO-434, 12/29): re-hashed. The radar calls its walk axis 保送率 and shows one decimal like the bars beside it, the
    // pitcher comparison names each row's direction and dims the side behind, the custom order marks absent players, the CSV
    // export says 已下載. Display only: no stat formula changed; handlers and ids unchanged.
    // R72 (WO-53, PO-438, 12/29): re-hashed. The player page lists its numbers in one table (profileNumbersHtml: the same values as before,
    // each row opens how it is counted) and the hit-type ring chart is gone (the four hit counts stay in 累積), so two ids left:
    // donutChart and profileHitTypeTitle. One fix: the radar's team 長打力 is weighted by at-bats, as its comment always said (.253 -> .255).
    // R72 (WO-55, WO-56, 12/29): re-hashed. sprayTypeText names the direction that is really the highest (a tie names both); innings never
    // played show - in the line scores. Words only: the pull/oppo cut-offs and every stat formula are unchanged.
    "script": "b51994d55813e9f771b2c5a91bd75e8681af2d124858b2e19fa555e087c194ee",
  "handlers": "781dfc1b40b883315f531609db1a6db456a3b52a9a3490e5e910cf4930f08dfe",
  "idCount": 281,
  "ids": "a730341d7c76257639d1c69b1578fbf3d8fbf7555fcfa78852d5ddff00d1a317"
};
test('business script is byte-identical to the approved baseline', () => {
  const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  assert.equal(hash(script), BASELINE.script);
});
test('all inline action handlers remain identical and in order', () => {
  const handlers = [...html.matchAll(/\bon(?:click|change|submit|input|mouseover|mouseout|mouseenter|mouseleave)\s*=\s*"([^"]*)"/g)].map(x => x[0]).join('\n');
  assert.equal(hash(handlers), BASELINE.handlers);
});
test('all nine page panels and their original controls remain present', () => {
  for (const name of ['Overview','Profile','Leaderboard','Analytics','Compare','Lineup','Scorebook','Pitching','Glossary']) {
    assert.ok(html.includes(`id="panel${name}"`));
    assert.ok(html.includes(`id="btnTab${name}"`));
  }
  // rbiButtonGroup was removed on request (2026/10/10): the team does not record RBI.
  for (const id of ['filterStartDate','filterEndDate','addLogForm','defenseModal','guestModal','substituteModal','pitcherChangeModal','cropModal','gameReviewDetailContainer']) assert.ok(html.includes(`id="${id}"`), id);
  // B8-3 (PO-51): the old setup grid and old live scorer are gone; the setup fields and both containers v2 uses stay.
  for (const id of ['setupLineupGrid','interactiveFieldSvg','trajectoryButtonGroup','runsScoredButtonGroup']) assert.ok(!html.includes(`id="${id}"`), `${id} removed`);
  for (const id of ['setup_game_date','setup_game_opponent','setup_game_tag','setup_game_role','newGameSetupCard','activeGameContainer','scoreSubPanelReview']) assert.ok(html.includes(`id="${id}"`), id);
});
test('all static and template DOM identifiers remain intact', () => {
  const added = new Set(['appHeader','mainNavigation','appWorkspace']);
  const ids = [...html.matchAll(/\bid="([^"]*)"/g)].map(match=>match[1]).filter(id=>!added.has(id));
  assert.equal(ids.length, BASELINE.idCount);
  assert.equal(hash(ids.join('\n')), BASELINE.ids);
});
test('insight script parses, only reads data, and never writes or calls the network', () => {
  const script = fs.readFileSync(path.join(root, 'team-insights.js'), 'utf8');
  new vm.Script(script);
  assert.doesNotMatch(script, /\b(?:fetch|localStorage|XMLHttpRequest|GITHUB_TOKEN|commit\w*ToGitHub)\b/);
  assert.doesNotMatch(script, /\b(?:allLogs|allGames|activeGame)\s*=(?!=)/);
});
test('lineup model is pure and the recommender never writes game data or calls the network', () => {
  const model = fs.readFileSync(path.join(root, 'lineup-model.js'), 'utf8');
  new vm.Script(model);
  assert.doesNotMatch(model, /\b(?:document|window\.(?!LineupModel)|fetch|localStorage|XMLHttpRequest|allLogs|allGames)\b/);
  const recommender = fs.readFileSync(path.join(root, 'lineup-recommender.js'), 'utf8');
  new vm.Script(recommender);
  assert.doesNotMatch(recommender, /\b(?:fetch|XMLHttpRequest|GITHUB_TOKEN|commit\w*ToGitHub)\b/);
  assert.doesNotMatch(recommender, /\b(?:allLogs|allGames|activeGame|customLineup|presentPlayersSet)\s*=(?!=)/);
  // Its only storage is its own preferences: simulation settings and slot locks.
  assert.deepEqual([...recommender.matchAll(/localStorage\.(\w+)\(([^,)]+)/g)].map(m => m[2]).filter(k => !['SETTINGS_KEY', 'LOCKS_KEY'].includes(k)), []);
  // WO-29: the order list only draws; it stores nothing and never writes game data.
  const list = fs.readFileSync(path.join(root, 'ui-lineup.js'), 'utf8');
  new vm.Script(list);
  assert.doesNotMatch(list, /\b(?:fetch|localStorage|XMLHttpRequest|GITHUB_TOKEN|commit\w*ToGitHub)\b/);
  assert.doesNotMatch(list, /\b(?:allLogs|allGames|activeGame|customLineup|presentPlayersSet)\s*=(?!=)/);
});
test('player diagnostics only read data and never write, store or call the network', () => {
  const script = fs.readFileSync(path.join(root, 'player-diagnostics.js'), 'utf8');
  new vm.Script(script);
  assert.doesNotMatch(script, /\b(?:fetch|localStorage|XMLHttpRequest|GITHUB_TOKEN|commit\w*ToGitHub)\b/);
  assert.doesNotMatch(script, /\b(?:allLogs|allGames|activeGame|playerAvatars)\s*=(?!=)/);
  assert.ok(html.includes('<script src="player-diagnostics.js?v='), 'loaded by the page');
});
test('career records only read data and never write, store or call the network', () => {
  const script = fs.readFileSync(path.join(root, 'team-records.js'), 'utf8');
  new vm.Script(script);
  assert.doesNotMatch(script, /\b(?:fetch|localStorage|XMLHttpRequest|GITHUB_TOKEN|commit\w*ToGitHub)\b/);
  assert.doesNotMatch(script, /\b(?:allLogs|allGames|activeGame|playerAvatars)\s*=(?!=)/);
  assert.ok(html.includes('<script src="team-records.js?v='), 'loaded by the page');
});
test('presentation script parses and does not directly access persistent data or network', () => {
  const script = fs.readFileSync(path.join(root, 'ui-comfort.js'), 'utf8');
  new vm.Script(script);
  assert.doesNotMatch(script, /\b(?:fetch|localStorage|allLogs|allGames|activeGame|GITHUB_TOKEN)\b/);
});
test('stylesheets use holder classes instead of :has() (a :has() rule slows every style recalculation on phones)', () => {
  const styles = ['ui-theme.css', 'ui-comfort.css'].map(f => fs.readFileSync(path.join(root, f), 'utf8'))
    .concat([...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]));
  for (const css of styles) assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /:has\(/);
});
