// WO-21a：場記與覆盤共用的輸入模組（scorebook-input.js）。
// 1. 搬家前後一致：從 5e4e6b6（WO-21a 之前）的 scorebook-v2.js 取出原本的函式，和共用模組逐一比對輸出；
//    「改一筆」的欄位規則（editRecord 打席分支）和 applyResult 在每種結果 × 各種原紀錄上逐欄相同（D2 的句子除外，單獨檢查）。
// 2. 覆盤新功能：nextBatter（RG-05）、blockAt（RG-02 插入／取代）、outsProblems 插入後不誤判、recountOuts、跑者出局、RG-01 真實案例。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const BASE = '5e4e6b6';

function loadShared() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'scorebook-input.js'), 'utf8'), {window, DOMPoint: class {}}, {filename: 'scorebook-input.js'});
  assert.ok(window.scoreInput, 'scorebook-input.js sets window.scoreInput');
  return window.scoreInput;
}

// 從舊版原始檔取出頂層（2 格縮排）定義：function 取到下一個「  }」，const 取到以「;」結尾的那一行。
function loadBase() {
  let src;
  try { src = execFileSync('git', ['show', `${BASE}:scorebook-v2.js`], {cwd: root, encoding: 'utf8', maxBuffer: 32 << 20}); } catch { return null; }
  const lines = src.split('\n');
  const grab = name => {
    const start = lines.findIndex(l => new RegExp(`^  (function ${name}\\(|const ${name} =)`).test(l));
    assert.ok(start >= 0, `base has ${name}`);
    let end = start;
    if (lines[start].startsWith('  function')) { while (lines[end] !== '  }') end++; } else { while (!/;\s*(\/\/.*)?$/.test(lines[end])) end++; }
    return lines.slice(start, end + 1).join('\n');
  };
  const names = ['esc', 'RESULT_TONE', 'RESULT_NAME', 'DEF_NAME', 'OFF_PAD', 'QUICK', 'HITS', 'TRAJ_RULES', 'TRAJ_LABEL', 'INFIELD', 'POS_NAME', 'outsFor', 'DEF_OUTS',
    'zoneAt', 'LABELS', 'fieldSvg', 'trajDefault', 'paDesc', 'DEF_DESC', 'HIT_TRAJ_ZONE', 'TWO_OUT_BLOCK', 'twoOutNote', 'blockedAtTwo', 'outsBeforeRecord', 'recBlock'];
  // 舊 editRecord 的打席分支（改結果時一起改的欄位），原樣包成函式。
  const edit = grab('editRecord').split('\n');
  const from = edit.findIndex(l => l.includes("if (kind === 'pa') {"));
  const to = edit.findIndex((l, i) => i > from && l.includes('ref.desc = paDesc(ref);'));
  const body = edit.slice(from + 1, to + 1).join('\n');
  const code = names.map(grab).join('\n') + `\nfunction oldApply(ref, code) {\n${body}\n  return ref;\n}\n`
    + `({${names.filter(n => n !== 'esc').join(', ')}, oldApply})`;
  return vm.runInNewContext(code, {}, {filename: `${BASE}:scorebook-v2.js`});
}

const J = v => JSON.parse(JSON.stringify(v)); // vm 裡建立的物件換成這邊的物件再比（deepStrictEqual 會比原型）
const S = loadShared();
const B = loadBase();
const CODES = S.OFF_PAD.map(p => p[0]).filter(c => c !== 'RO'); // 場記「改一筆」能選的結果（跑者出局不在清單裡）
const VARIANTS = [
  {batterName: '甲', result: '1H', trajectory: 'line', location: 'LF', x: 0.2, y: 0.3, outsAdded: 0, desc: 'x'},
  {batterName: '乙', result: 'GO', trajectory: 'grounder', location: 'SS', x: 0.4, y: 0.55, outsAdded: 1},
  {batterName: '丙', result: 'K', trajectory: 'none', location: 'C', x: 0.5, y: 0.93, outsAdded: 1},
  {batterName: '丁', result: 'BB', trajectory: 'none', location: 'C', x: 0.5, y: 0.94, outsAdded: 0},
  {batterName: '戊', result: 'FO', trajectory: 'fly', location: 'RC', x: 0.62, y: 0.2, outsAdded: 1},
  {batterName: '己', result: 'HR', trajectory: 'fly', location: 'SF', x: 0.45, y: 0.1, outsAdded: 0, runsScored: 2},
  {batterName: '庚', result: 'E', trajectory: 'grounder', location: '3B', x: 0.3, y: 0.7, outsAdded: 0},
  {batterName: '辛', result: '2H', trajectory: 'line', location: null, x: null, y: null, outsAdded: 0}, // 沒有落點（D2）
  {batterName: '壬', result: 'SF', trajectory: 'popup', location: 'RF', x: 0.8, y: 0.3, outsAdded: 1}
];
const copy = v => JSON.parse(JSON.stringify(v));
// D2：舊版沒有落點時寫「null 方向」；新版和比賽中送出（app-scorebook.js）一樣不寫方向。
const d2 = s => String(s).replace(/擊出 null 方向一壘安打/, '擊出一壘安打').replace(/掃出 null 平飛二壘安打/, '掃出平飛二壘安打').replace(/擊出 null 方向 /, '擊出 ');

test('WO-21a: base functions were found (git history available)', {skip: !B && 'git history not available'}, () => {
  assert.equal(typeof B.oldApply, 'function');
});

test('WO-21a: moved constants are identical to the scorer before the move', {skip: !B}, () => {
  for (const name of ['RESULT_TONE', 'RESULT_NAME', 'DEF_NAME', 'OFF_PAD', 'HITS', 'TRAJ_RULES', 'TRAJ_LABEL', 'INFIELD', 'POS_NAME', 'DEF_DESC', 'HIT_TRAJ_ZONE']) {
    const want = JSON.parse(JSON.stringify(B[name]));
    if (name === 'OFF_PAD') want.find(k => k[0] === 'SF').splice(1, 2, '犧牲打', '高飛'); // R72 WO-52: 犧牲打 is the large word (was 高飛); same place, same code
    assert.deepEqual(JSON.parse(JSON.stringify(S[name])), want, name);
  }
  assert.deepEqual(J([...S.QUICK]), J([...B.QUICK]));
});

test('WO-21a: outsFor / DEF_OUTS / zoneAt / trajDefault / twoOutNote / blockedAtTwo / fieldSvg match the scorer before the move', {skip: !B}, () => {
  for (const c of [...CODES, 'RO', 'OUT', 'x']) assert.equal(S.outsFor(c), B.outsFor(c), `outsFor ${c}`);
  for (const t of ['K', 'GO', 'FO', 'DP', '界外K', 'RUNNER_OUT', 'BB', 'HIT', 'E', 'RUN']) assert.equal(S.DEF_OUTS(t), B.DEF_OUTS(t), `DEF_OUTS ${t}`);
  for (let x = 0; x <= 400; x += 8) for (let y = 0; y <= 400; y += 8) assert.equal(S.zoneAt(x, y), B.zoneAt(x, y));
  for (const c of [...CODES, 'RO']) for (const pos of [undefined, null, 'C', 'P', 'SS', 'LF', 'RC', 'RF']) assert.equal(S.trajDefault(c, pos), B.trajDefault(c, pos), `trajDefault ${c} ${pos}`);
  assert.equal(S.twoOutNote(['DP', 'SF']), B.twoOutNote(['DP', 'SF']));
  for (const kind of ['pa', 'def']) for (const c of [...CODES, 'K', 'DP']) for (const outs of [0, 1, 2, 3]) assert.equal(S.blockedAtTwo(kind, c, outs), B.blockedAtTwo(kind, c, outs));
  const dots = [{x: 0.2, y: 0.3, tone: 'hit'}, {x: 0.5, y: 0.6, tone: 'out'}];
  for (const interactive of [false, true]) assert.equal(S.fieldSvg(dots, interactive), B.fieldSvg(dots, interactive), 'fieldSvg without extra attributes is byte-identical');
});

test('WO-21a: paDesc matches the scorer before the move, except D2 (no 「null 方向」)', {skip: !B}, () => {
  let d2Cases = 0;
  for (const v of VARIANTS) for (const c of CODES) for (const loc of [v.location, null]) {
    const p = {...copy(v), result: c, location: loc};
    const before = B.paDesc(p), now = S.paDesc(p);
    if (before !== now) { d2Cases++; assert.equal(now, d2(before), `only D2 may differ: ${before} → ${now}`); assert.match(before, /null/); }
  }
  assert.ok(d2Cases > 0, 'the D2 case is covered');
  assert.equal(S.paDesc({batterName: '甲', result: '1H', location: null}), '甲 擊出一壘安打');
  assert.equal(S.paDesc({batterName: '甲', result: '2H', location: null}), '甲 掃出平飛二壘安打');
  assert.equal(S.paDesc({batterName: '甲', result: 'GO', location: null}), '甲 擊出 GO');
});

test('WO-21a: applyResult equals the old 改一筆 rule field by field (D2 sentence aside)', {skip: !B}, () => {
  for (const v of VARIANTS) for (const c of CODES) {
    if (c === v.result) continue; // 舊版同一個結果直接關掉，不改
    const a = B.oldApply(copy(v), c), b = S.applyResult(copy(v), c);
    assert.deepEqual(J({...b, desc: undefined}), J({...a, desc: undefined}), `${v.result} → ${c}`);
    assert.equal(b.desc, d2(a.desc), `${v.result} → ${c} desc`);
  }
});

test('WO-21a: recBlock / outsBeforeRecord match the scorer before the move', {skip: !B}, () => {
  const half = [{result: 'GO', outsAdded: 1}, {result: '1H', outsAdded: 0}, {result: 'K', outsAdded: 1}, {result: 'BB', outsAdded: 0}, {result: 'FO', outsAdded: 1}];
  const defs = [{type: 'K', outsAdded: 1}, {type: 'HIT', outsAdded: 0}, {type: 'GO', outsAdded: 1}];
  for (const ref of half) { assert.equal(S.outsBeforeRecord(half, ref), B.outsBeforeRecord(half, ref)); for (const c of CODES) assert.equal(S.recBlock('pa', ref, half, c), B.recBlock('pa', ref, half, c), `pa ${ref.result} → ${c}`); }
  for (const ref of defs) for (const c of ['K', 'GO', 'FO', 'DP', '界外K', 'RUNNER_OUT', 'BB', 'HIT', 'E']) assert.equal(S.recBlock('def', ref, defs, c), B.recBlock('def', ref, defs, c), `def ${ref.type} → ${c}`);
});

test('WO-21a: offKeys (scorer call) renders the same keys as the old renderPad', {skip: !B}, () => {
  // 舊 renderPad 的進攻鍵（5e4e6b6 L426 起）是這一段樣板；這裡用舊版的常數照原樣產生來比。
  const blocked = {DP: B.twoOutNote(['DP']), SF: B.twoOutNote(['SF'])};
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const old = B.OFF_PAD.map(k => k[0] === 'SF' ? ['SF', '犧牲打', '高飛'] : k).map(([code, big, small]) => code in blocked
    ? `<button type="button" class="v2l-key v2l-key-off tone-${B.RESULT_TONE[code]}" data-act="off" data-code="${esc(code)}" disabled aria-label="${esc(B.RESULT_NAME[code])}（${esc(blocked[code])}）"><b>${esc(big)}</b><small>不能記</small></button>`
    : `<button type="button" class="v2l-key tone-${B.RESULT_TONE[code]}" data-act="off" data-code="${esc(code)}" data-v2-fb data-v2-hap aria-label="${esc(B.RESULT_NAME[code])}"><b>${esc(big)}</b><small>${esc(small)}</small></button>`).join('');
  const src = execFileSync('git', ['show', `${BASE}:scorebook-v2.js`], {cwd: root, encoding: 'utf8', maxBuffer: 32 << 20});
  assert.ok(src.includes('data-act="off" data-code="${esc(code)}" disabled aria-label="${esc(RESULT_NAME[code])}（${esc(twoOutNote([code]))}）"><b>${esc(big)}</b><small>不能記</small>'), 'the old blocked-key template this test copies is the one in the base');
  assert.ok(src.includes('data-act="off" data-code="${esc(code)}" data-v2-fb data-v2-hap aria-label="${esc(RESULT_NAME[code])}"><b>${esc(big)}</b><small>${esc(small)}</small>'), 'the old key template this test copies is the one in the base');
  assert.equal(S.offKeys({blocked, attr: code => `data-act="off" data-code="${esc(code)}"`}), old);
});

test('WO-21a RG-01: outsFor fixes the four records found in the data scan', () => {
  // RG01_DATA_SCAN：outsAdded 和結果不一致的 4 筆（09-20 三局上第 2、5 筆；12-05 二局下第 3、6 筆）都是出局結果記成 0 出局。
  for (const r of ['GO', 'FO', 'K', 'LO']) assert.equal(S.outsFor(r), 1);
  assert.equal(S.outsFor('DP'), 2);
  for (const r of ['1H', '2H', '3H', 'HR', 'BB', 'E']) assert.equal(S.outsFor(r), 0);
});

test('WO-21a: applyResult for runner outs and back', () => {
  const r = S.applyResult({playId: 'play_1', batterName: '甲', result: '1H', trajectory: 'line', location: 'LF', x: 0.2, y: 0.3, outsAdded: 0}, 'RO');
  assert.deepEqual(J([r.result, r.isRunnerOut, r.location, r.trajectory, r.outsAdded, S.paCode(r)]), ['OUT', true, 'Bases', 'none', 1, 'RO']);
  const back = S.applyResult({playId: 'play_runner_9', batterName: '甲', result: 'OUT', isRunnerOut: true, runnerBase: 'first', trajectory: 'none', location: 'Bases', x: 0.5, y: 0.7, outsAdded: 1}, 'GO');
  assert.equal('isRunnerOut' in back, false);
  assert.equal('runnerBase' in back, false);
  assert.equal(back.playId, 'play_9', 'play_runner_ id is renamed so it is no longer read as a runner out');
  assert.deepEqual(J([back.result, back.location, back.x, back.y, back.trajectory, back.outsAdded]), ['GO', null, null, null, 'grounder', 1]);
  assert.equal(S.paCode({playId: 'play_runner_1', result: 'GO'}), 'RO', 'legacy play_runner_ ids count as runner outs');
});

const ours = (role, half) => (role === '先攻' ? half === 'top' : half === 'bottom');
const P = (slot, name, result = 'GO', extra = {}) => ({batterName: name, slot, result, outsAdded: S.outsFor(result), ...extra});
const L9 = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

test('WO-21a RG-05: nextBatter — next slot after the previous record', () => {
  const g = {ourRole: '先攻', lineup: L9, innings: [
    {inningNum: 1, topBottom: 'top', plateAppearances: [P(1, '一'), P(2, '二', '1H'), P(3, '三')]},
    {inningNum: 1, topBottom: 'bottom', defensiveEvents: [{type: 'K'}]},
    {inningNum: 2, topBottom: 'top', plateAppearances: [P(4, '四'), P(5, '五', 'OUT', {isRunnerOut: true}), P(5, '五', 'K')]},
    {inningNum: 2, topBottom: 'bottom', defensiveEvents: []},
    {inningNum: 3, topBottom: 'top', plateAppearances: []}]};
  assert.deepEqual(J(S.nextBatter(g, 0, 0, ours)), {slot: 1, name: '一'}, 'first record of the game: slot 1');
  assert.deepEqual(J(S.nextBatter(g, 0, 2, ours)), {slot: 3, name: '三'}, 'insert before the 3rd record');
  assert.deepEqual(J(S.nextBatter(g, 0, 3, ours)), {slot: 4, name: '四'}, 'append');
  assert.deepEqual(J(S.nextBatter(g, 2, 0, ours)), {slot: 4, name: '四'}, 'first of a half continues from the last half we batted');
  assert.deepEqual(J(S.nextBatter(g, 2, 2, ours)), {slot: 5, name: '五'}, 'after a runner out the same batter is still up');
  assert.deepEqual(J(S.nextBatter(g, 4, 0, ours)), {slot: 6, name: '六'});
  const wrap = {ourRole: '後攻', lineup: L9, innings: [{inningNum: 1, topBottom: 'bottom', plateAppearances: [P(9, '九')]}]};
  assert.deepEqual(J(S.nextBatter(wrap, 0, 1, ours)), {slot: 1, name: '一'}, 'slot 9 wraps to slot 1');
});

test('WO-21a RG-05 / D5: nextBatter — DH lineup length and mid-game substitutions', () => {
  const dh = [...L9, '十'];
  const g = {ourRole: '先攻', lineup: dh, hasDh: true, innings: [{inningNum: 1, topBottom: 'top', plateAppearances: [P(9, '九'), P(10, '十')]}]};
  assert.deepEqual(J(S.nextBatter(g, 0, 1, ours)), {slot: 10, name: '十'}, 'a 10-man DH order has a 10th slot');
  assert.deepEqual(J(S.nextBatter(g, 0, 2, ours)), {slot: 1, name: '一'}, 'slot 10 wraps to slot 1');
  // 換人：第 2 棒中途換成「代」；插入點之前最近一次第 2 棒是「代」，就預設「代」（D5）。
  const sub = {ourRole: '先攻', lineup: L9, innings: [
    {inningNum: 1, topBottom: 'top', plateAppearances: [P(1, '一'), P(2, '代'), P(3, '三')]},
    {inningNum: 1, topBottom: 'bottom', defensiveEvents: []},
    {inningNum: 2, topBottom: 'top', plateAppearances: [P(1, '一')]}]};
  assert.deepEqual(J(S.nextBatter(sub, 2, 1, ours)), {slot: 2, name: '代'});
  assert.deepEqual(J(S.nextBatter(sub, 0, 1, ours)), {slot: 2, name: '二'}, 'before the sub appeared: the lineup name');
});

test('WO-21a RG-02: blockAt — replace and insert', () => {
  const half = [P(1, '一', 'GO'), P(2, '二', '1H'), P(3, '三', 'K'), P(4, '四', 'FO')]; // 3 出局
  assert.ok(S.blockAt('pa', half, 1, 'GO', 'replace'), '1H → GO makes 4 outs');
  assert.equal(S.blockAt('pa', half, 1, '2H', 'replace'), '');
  assert.equal(S.blockAt('pa', half, 0, 'FO', 'replace'), '', 'out → out keeps 3');
  assert.ok(S.blockAt('pa', half, 2, 'GO', 'insert'), 'inserting an out into a full half');
  assert.equal(S.blockAt('pa', half, 2, '1H', 'insert'), '');
  const two = [P(1, '一', 'GO'), P(2, '二', 'K')];
  assert.match(S.blockAt('pa', two, 2, 'DP', 'insert'), /2 出局/, 'DP after 2 outs');
  assert.match(S.blockAt('pa', two, 2, 'SF', 'insert'), /2 出局/);
  assert.ok(S.blockAt('pa', two, 1, 'DP', 'insert'), 'DP inserted before the strikeout: 1 + 2 + 1 = 4 outs');
  assert.equal(S.blockAt('pa', [P(1, '一', 'GO')], 1, 'DP', 'insert'), '', 'DP after 1 out: 3 outs exactly');
});

test('WO-21a RG-02: outsProblems keys survive an insert (old problems are not reported as new)', () => {
  const g = {ourRole: '先攻', lineup: L9, innings: [
    {inningNum: 1, topBottom: 'top', plateAppearances: [P(1, '一', 'GO'), P(2, '二', 'K'), P(3, '三', 'GO'), P(4, '四', 'FO')].map((p, i) => ({...p, playId: `p${i}`}))}]};
  const before = S.outsProblems(g, ours);
  assert.ok(before.length > 0, 'the half already has 4 outs');
  const after = JSON.parse(JSON.stringify(g));
  after.innings[0].plateAppearances.splice(0, 0, {...P(9, '九', '1H'), playId: 'new'});
  const old = new Set(before.map(p => p.key));
  assert.deepEqual(J(S.outsProblems(after, ours).filter(p => !old.has(p.key))), [], 'an insert that adds no outs adds no problem');
  after.innings[0].plateAppearances.splice(0, 0, {...P(9, '九', 'GO'), playId: 'new2'});
  assert.deepEqual(J(S.outsProblems(after, ours).filter(p => !old.has(p.key))), [], 'still over 3 outs: same half-level problem, not new');
});

test('WO-21a: recountOuts writes the running total, capped at 3', () => {
  const list = [P(1, '一', 'GO'), P(2, '二', '1H'), P(3, '三', 'DP'), P(4, '四', 'K')];
  assert.equal(S.recountOuts(list), 3);
  assert.deepEqual(J(list.map(p => p.outsAtEnd)), [1, 1, 3, 3]);
});
