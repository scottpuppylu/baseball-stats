// WO-24 G3 (PO-108): the glossary (#panelGlossary) must say what the code does. Each test reads the constant from the
// program and checks the card text against it, so changing a number in code without the card (or the reverse) fails here.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../stats-core.js');
const W = require('../stats-weights.js');
const T = require('../stats-thresholds.js');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const gloss = html.slice(html.indexOf('id="panelGlossary"'), html.indexOf('id="panelHealth"'));
const text = s => s.replace(/<[^>]+>/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// One entry per card: {title, html, text, retired}
const cards = gloss.split(/(?=<div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-1\.5 shadow-sm)/).slice(1).map(chunk => {
  const title = (chunk.match(/<span class="font-bold text-(?:white|slate-300) text-sm">([^<]+)<\/span>/) || [])[1];
  return {title, html: chunk, text: text(chunk), retired: /^<div[^>]*data-retired/.test(chunk)};
});
const card = title => {
  const found = cards.filter(c => c.title === title);
  assert.equal(found.length, 1, `exactly one glossary card titled ${title}`);
  return found[0];
};
const live = cards.filter(c => !c.retired);
const retired = cards.filter(c => c.retired);
const pct = x => `${Math.round(x * 100)}%`;

test('header count matches the cards actually drawn', () => {
  // G3 round 2 (AUDIT_1215 85, 總監 order 三 乙): the header no longer advertises the retired count (readers don't need the
  // internal retirement record up front); the retired shelf stays below, folded at every width.
  const m = gloss.match(/(\d+) 大分類・共 (\d+) 項說明/);
  assert.ok(m, 'header states category and live counts');
  assert.ok(!/項已下架/.test(gloss.slice(0, gloss.indexOf('data-retired-section'))), 'no retired count above the shelf');
  assert.equal(Number(m[2]), live.length);
  assert.ok(retired.length >= 1, 'the retired shelf still lists its cards');
  const sections = gloss.match(/<h3[^>]*>[一二三四五六七八九十]、/g) || [];
  assert.equal(Number(m[1]), sections.length);
  assert.equal(new Set(cards.map(c => c.title)).size, cards.length, 'no duplicate card titles');
});

test('wOBA and the weights card quote the current weights version', () => {
  const v = W.CURRENT.values;
  const woba = card('加權上壘率 (wOBA)').text;
  for (const k of ['bb', 'h1', 'h2', 'h3', 'hr']) assert.ok(woba.includes(v[k].toFixed(2)), `wOBA card carries ${k} = ${v[k]}`);
  const w = card('得分權重（wOBA、單場最佳打者）').text;
  // plain names, no abbreviation pile (PO-111c)
  assert.ok(w.includes(`保送 ${v.bb.toFixed(2)}`) && w.includes(`一安 ${v.h1.toFixed(2)}`) && w.includes(`二安 ${v.h2.toFixed(2)}`)
    && w.includes(`三安 ${v.h3.toFixed(2)}`) && w.includes(`全壘打 ${v.hr.toFixed(2)}`), 'weights card lists the five event weights');
  assert.ok(w.includes(`高飛犧牲打 +${v.sf}`) && w.includes(`雙殺打 −${Math.abs(v.dp)}`), 'weights card lists SF and DP');
  assert.ok(w.includes(`換算 ${W.CURRENT.scale}`), 'weights card lists the scale');
});

test('SF / DP card and the MVP card give the MVP values used by the code', () => {
  const v = W.CURRENT.values;
  const sfdp = card('高飛犧牲打 (SF) 與 雙殺打 (DP)').text;
  assert.ok(sfdp.includes(`SF 加 ${v.sf} 分`) && sfdp.includes(`DP 扣 ${Math.abs(v.dp)} 分`));
  const mvp = card('單場最佳打者 (MVP)').text;
  assert.ok(mvp.includes(`÷ ${W.CURRENT.scale} + ${v.sf} × SF − ${Math.abs(v.dp)} × DP`), 'MVP formula = code');
  assert.ok(mvp.includes('比平均多貢獻幾分') && mvp.includes('以隊平均為基準') && mvp.includes('同分並列') && mvp.includes('0 打席不評'));
  // the code side: team-insights.js reads sf / dp from the weights version. R72 (WO-28 G2 item 9, PO-118): the page no
  // longer shows 「比平均多貢獻 x 分」 (no decimal score); it shows 「本場打擊貢獻全隊第 n」. The glossary card keeps the formula.
  const ti = read('team-insights.js');
  assert.match(ti, /本場打擊貢獻全隊/);
});

test('RC/3 card: double play = 2 outs, error = no out, 6-out small sample, 0 outs = no data', () => {
  const rc = card('每 3 出局估計得分 (RC/3)') /* R72 (WO-28 G2 item 15/B29): RC/3 name unified */.text;
  assert.ok(rc.includes('雙殺算 2 個出局') && rc.includes('失誤上壘不算出局'));
  assert.ok(rc.includes(`不到 ${S.MIN_RATE_OUTS} 個出局照算並標「樣本少」`) && rc.includes('0 個出局寫「無資料」'));
  // and the code agrees
  assert.equal(S.batterOuts({result: 'DP'}), 2);
  assert.equal(S.batterOuts({result: 'E'}), 0);
  assert.equal(S.rcPer3(3, 0), null);
  assert.equal(S.smallSample(S.MIN_RATE_OUTS - 1), true);
  assert.equal(S.smallSample(S.MIN_RATE_OUTS), false);
});

test('BB/3 and R/3 card states the same 6-out rule', () => {
  const t = card('每局保送與登板期間每三出局失分') /* R72 (WO-28 G2 A05) */.text;
  assert.equal(T.pitcher.rateOuts, S.MIN_RATE_OUTS);
  assert.ok(t.includes(`不到 ${T.pitcher.rateOuts} 個出局照算並標「樣本少」`) && t.includes('0 個出局寫「無資料」'));
});

test('GO% card formula and thresholds = code', () => {
  const t = card('投手滾地出局比例 (GO%)').text;
  assert.ok(t.includes('GO% = GO ÷ (GO + FO)') && t.includes('雙殺不另外併入滾地'));
  assert.doesNotMatch(t, /\(GO \+ DP\)/, 'old (GO + DP) formula is gone');
  assert.equal(S.goShare(3, 1), 0.75);
  assert.equal(S.goShare(0, 0), null);
  const ap = read('app-pitching.js');
  // R72 (WO-28 item 8): the style labels only describe the outs now; the 0.44 advice note is gone (observation lines).
  const hi = Number(ap.match(/goPct >= (0\.\d+) \? '本期滾地出局較多'/)[1]);
  const mid = Number(ap.match(/goPct > (0\.\d+) \? '滾地飛球差不多'/)[1]);
  // R72 (WO-28 G2 round 2 item 3): the card uses the page labels instead of 滾地球型／均衡型／飛球型
  assert.ok(t.includes(`${pct(hi)} 以上標「本期滾地出局較多」`), `high threshold ${hi}`);
  assert.ok(t.includes(`${pct(mid)}～${pct(hi)} 標「滾地飛球差不多」`) && t.includes(`${pct(mid)} 以下標「本期飛球出局較多」`), `mid threshold ${mid}`);
});

test('ability bars card: 20 PA, pool of 6 (pitchers 5), not ranked below', () => {
  // R72 (WO-20 G3, 總監 12/19, PO-255/264): no screen shows PR any more, so the PR card is gone; its still-true rules (who is
  // ranked, pool size, the four radar items) moved into the ability bars card, written without PR.
  assert.ok(!cards.some(c => /PR|贏過隊上幾成/.test(c.title)), 'no PR card');
  const t = card('能力長條（範圍帶與隊平均線）').text;
  // R72 WO-28 G3: B02 wording 「n/20 打席」 → 「還沒排（n／20 打席）」, the same text as StatsCore.unrankedText and the ability card.
  assert.ok(t.includes(`滿 ${T.batter.rankPa} 打席`) && t.includes(`還沒排（n／${T.batter.rankPa} 打席）`));
  assert.equal(T.pool.minRanked, S.MIN_POOL);
  assert.ok(t.includes(`不到 ${T.pool.minRanked} 人`) && t.includes(`滿 ${T.pitcher.rankTbf} 位打者的不到 ${T.pitcher.minPool} 人`) && t.includes('不排名，只列數值'));
  // radar axes as drawn
  const ab = read('ability-card.js') + read('app-stats.js') + read('app-shell.js') + html;
  assert.match(ab, /選球 \(BB%\)/);
  // R72 (WO-25 G2a item 26): the card lists the RADAR_AXES axes (wOBA left the radar; BABIP joined).
  // R72 WO-28 G3 (D 名稱): Contact% has one name everywhere, 「沒被三振的打數比例」 (PANEL_SPEC); was 「擊球掌握 (1 − K%)」. WO-31 R-M19: the card writes the real formula (AB − K) ÷ AB, not 1 − K%.
  for (const a of S.RADAR_AXES) assert.ok(t.includes(a.hint === 'K% 越低越好' ? '沒被三振的打數比例＝(打數 − 三振) ÷ 打數' : a.label.replace('長打破壞', '長打')), a.label);
});

test('diagnosis card: 20 PA / 25 balls in play, wording 觀察', () => {
  const ctx = {window: {}, console};
  vm.createContext(ctx);
  vm.runInContext(read('player-diagnostics.js'), ctx);
  const D = ctx.window.PlayerDiagnostics;
  const t = card('個人診斷（觀察）').text;
  assert.ok(t.includes(`滿 ${D.TRIGGER.pa} 打席`) && t.includes(`滿 ${D.TRIGGER.bip} 個場內球`) && t.includes('95% 範圍'));
  assert.match(read('player-diagnostics.js'), /觀察：/);
});

test('pitcher card: walk runs = BB rate × bb weight ÷ scale', () => {
  const t = card('投手可控表現與被上壘率').text;
  // WO-31 R-M04: the conversion is 保送換算值（借用、相對出局）, never 失分 (it is not runs allowed).
  assert.ok(t.includes(`保送換算值 = 保送率 × ${W.CURRENT.values.bb} ÷ ${W.CURRENT.scale}`));
  assert.match(read('app-pitching.js'), /W\.values\.bb \/ W\.scale/);
});

test('leaderboard ⓘ BB/K tip says no data when K = 0 (StatsCore.rate)', () => {
  assert.equal(S.rate(3, 0), null);
  const tip = read('app-shell.js').match(/bb_k_ratio: \{[^}]*\}/)[0];
  // R72 WO-28 G3 (D-02, PANEL_SPEC 19): K = 0 has no ratio and is listed, not ranked, as 「沒被三振（保送 n 次）」 (was 「無資料」).
  assert.match(tip, /沒被三振時寫「沒被三振（保送 n 次）」/);
  assert.ok(card('保送三振比 (BB/K)').text.includes('K = 0 時沒有比值：寫「沒被三振（保送 n 次）」'));
});

test('cards of metrics changed by WO-22/23/24 carry a closed 算法改前／改後 block', () => {
  const changed = ['打席 (PA) 與 打數 (AB)', '保送 (BB) 與 三振 (K)', // R72 WO-28 G3 (D-14): 四壞 → 保送 (display words)
    '高飛犧牲打 (SF) 與 雙殺打 (DP)', '長打率 (SLG)',
    '加權上壘率 (wOBA)', '攻擊指數 (OPS+)', /* R72 (WO-28 G3 fix1, LAYMAN_R1 §2-4): 隊內 OPS 比 → 攻擊指數 (old name kept in the card text) */ '每 3 出局估計得分 (RC/3)', '保送三振比 (BB/K)', '沒被三振的打數比例', // R72 (WO-28 G2 item 15): plain titles
    '擊球型態（平飛、滾地、高飛、內野高飛）', '擊球方向（拉打、中間、推打）', '得分權重（wOBA、單場最佳打者）', '界外三振 (界外K)',
    /* R72 (WO-20 G3, 總監 12/19): PR card removed; its block moved to 能力長條 */ '單場最佳打者 (MVP)', // R72 (WO-25 G2a item 26): title 五維 → 四維
    '個人診斷（觀察）', '投手可控表現與被上壘率', '控球（不保送比例，ZCR）',
    '界外K占比 (FKR，只描述)', '場內出局數比 (Outs/BIP)＋至少一出局比例', '每局保送與登板期間每三出局失分', '投手滾地出局比例 (GO%)',
    '綜合打擊指數 (wOBA+)', '能力長條（範圍帶與隊平均線）']; // R72 (WO-28 G2): PO-130 wOBA+ card and ability bars card add blocks
    // R72 (WO-28 G3 fix2, OD-33 A-08 / PO-136): card title 綜合打擊 (wOBA+) → 綜合打擊指數 (wOBA+), same as every label on the page
  for (const title of changed) {
    const c = card(title);
    const blocks = c.html.match(/<details[^>]*data-algo-change[^>]*>/g) || [];
    // R72 (WO-31 G2, PO-108): a card whose number changes again gets one more block (history kept): at least one, all closed.
    assert.ok(blocks.length >= 1, `${title}: before/after block`);
    for (const b of blocks) assert.doesNotMatch(b,/\bopen\b/, `${title}: closed by default`);
    for (const k of ['版本：', '改了什麼：', '為什麼：', '數字怎麼變：']) assert.ok(c.text.includes(k), `${title}: ${k}`);
    assert.match(c.text, /版本： v\d{6}\.\d{4}/, `${title}: version is a release badge`);
    assert.doesNotMatch(c.html, /__BADGE__/, `${title}: badge placeholder replaced`);
  }
  // no <p> inside a block (the phone fold shows every <p> after a tap)
  for (const m of gloss.matchAll(/<details class="fl-algo"[^]*?<\/details>/g)) assert.doesNotMatch(m[0], /<p[\s>]/);
});

test('retired metrics keep a 已下架 card that names the replacement', () => {
  // Names in Chinese only: the locked WO-23/WO-24 grep tests keep the retired abbreviations out of the page code.
  const want = {'加權得分創造指數': '隊內 OPS 比', '好球帶紀律指數': '保送率 (BB%)', // R72 WO-28 G3 (D-14): was 四壞率 (BB%)
   
    '預期打擊率、預期長打率與運氣指標': '場內安打率 (BABIP)', '慢壘獨立防禦率與投手壓制稱號': '投手可控表現與被上壘率'};
  assert.equal(retired.length, Object.keys(want).length);
  for (const [name, instead] of Object.entries(want)) {
    const c = card(`${name}（已下架）`);
    assert.ok(c.retired);
    assert.ok(c.text.includes('改看：') && c.text.includes(instead), `${name} points to ${instead}`);
    assert.match(c.text, /下架： v\d{6}\.\d{4}/);
  }
  assert.match(gloss, /<h3[^>]*>已下架的指標<\/h3>/);
});

test('G3 補修 (PO-111): the weights line on the page is plain Chinese; the version code lives only in data attributes', () => {
  const pageText = text(html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<!--[\s\S]*?-->/g, ' '));
  assert.ok(!pageText.includes(W.CURRENT.version), `no visible ${W.CURRENT.version}`);
  assert.ok(!/權重 [a-z]/.test(pageText), 'no 「權重 <code>」 line left on the page');
  assert.equal(W.versionText(), `得分權重：${W.CURRENT.plain}`);
  // R72 (WO-28 G3 fix2, LAYMAN_R2 盤點表以外): the footer no longer shows the year; the glossary card keeps it.
  assert.match(W.CURRENT.plain, /^參考公開棒球研究的比例（細節見名詞解釋）$/);
  assert.ok(html.includes('借用大聯盟 2013 年比例'), 'the glossary card still names the source year');
  assert.ok(html.includes(`data-weights-version-footer="${W.CURRENT.version}">${W.versionText()}</p>`), 'footer: code in the attribute, plain text on screen');
  // R72 (WO-28 G3 fix2): the glossary 現行 row is the detail the footer points to, so it keeps the source year; the code stays in the attribute.
  assert.ok(html.includes(`data-weights-version="${W.CURRENT.version}">借用大聯盟 2013 年比例`), 'glossary 現行 row: code in the attribute, source year on screen');
  // the scorebook v2 shell is appended to <main> after the footer; ui-comfort.js keeps the footer the last child (D7)
  assert.match(read('ui-comfort.js'), /footerHost\.append\(weightsFooter\)/);
});
