// Text from the records reached the page as markup at the listed output points (V-56): a name, a jersey slot, an
// inning number or a score holding "<img src=x onerror=…>" became a real element. Each point now escapes it, and
// unsent drafts from this device are cleaned like the cloud copy before they are shown.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const root = join(__dirname, '..');
const read = file => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
const {appHtml} = require('./app-source.cjs'); // index.html + app-*.js (WO-07 split)
const html = appHtml().replace(/\r\n/g, '\n');
const fn = (text, marker) => {
  const start = text.indexOf(marker);
  assert.notEqual(start, -1, marker);
  return text.slice(start, text.indexOf('\n    }\n', start) + 7);
};
const BAD = '<img src=x onerror=alert(1)>';
const noMarkup = (out, where) => assert.ok(!out.includes('<img src=x'), `${where}: ${out.slice(0, 300)}`);

// Loads an IIFE file and hands back the inner functions named in `names` (the file itself is unchanged).
function loadInner(file, names, extra = {}) {
  const source = read(file).replace(/\n\}\)\(\);\s*$/, `\nwindow.__inner = {${names.join(', ')}};\n})();\n`);
  const el = () => ({style: {}, classList: {toggle() {}, add() {}, remove() {}, contains: () => true}, addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [], remove() {}, appendChild() {}, insertAdjacentHTML() {}, setAttribute() {}});
  const window = {siteHooks: {after() {}, before() {}}, addEventListener() {}, matchMedia: () => ({matches: false, addEventListener() {}})};
  const document = {getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => el(), body: {appendChild() {}}, readyState: 'complete', fonts: {ready: Promise.resolve()}};
  const ctx = vm.createContext({window, document, console, navigator: {}, AbortController, TextEncoder, setTimeout, clearTimeout, ...extra});
  vm.runInContext(source, ctx);
  return window.__inner;
}

test('V-56: a photo-less avatar and a photo avatar escape the name and the photo value', () => {
  const ctx = vm.createContext({playerAvatars: {'A"B': 'data:image/png;base64,x" onerror="alert(1)'}, avatarSrc: data => data});
  // V-58 later added isImageAvatar, which renderAvatarElement calls.
  const guard = html.includes('    function isImageAvatar(') ? fn(html, '    function isImageAvatar(') : '';
  vm.runInContext(guard + fn(html, '    function escHtml(') + fn(html, '    function renderAvatarElement('), ctx);
  const photo = ctx.renderAvatarElement('A"B');
  assert.ok(!photo.includes('" onerror="'), photo);
  assert.ok(!photo.includes('alt="A"B"'), photo);
  noMarkup(ctx.renderAvatarElement('<img src=x>'), 'initial');
});

test('V-56: unsent drafts are cleaned before they are shown, like the cloud copy', async () => {
  let shown = null;
  const ctx = vm.createContext({
    localCache: {ready: Promise.resolve(), set() {}}, writeEpoch: {}, cloudReadTimeoutMs: 1,
    fetchGitHubContent: async () => ({content: [{name: 'A'}], sha: 's1'}),
    applyPendingChanges: (_path, content) => content.concat([{name: BAD}]),
    rememberCloudBase() {}, readStoredJson: () => null, fetchLocalContent: async () => []
  });
  vm.runInContext(fn(html, '    function sanitizeLoadedData(') + fn(html, '    async function loadDatabaseSource('), ctx);
  await ctx.loadDatabaseSource('players.json', 'k', value => { shown = value; }, () => {});
  assert.equal(shown.length, 2);
  assert.ok(!JSON.stringify(shown).includes('<'), JSON.stringify(shown));
});

function analysisCase() {
  const ga = loadInner('game-analysis.js', ['hero', 'scoreChart', 'timeline', 'batters']);
  const half = {num: BAD, half: 'top', ours: true, runs: 0, hits: BAD, after: {us: 0, opp: 0}, pas: [{slot: 3, batterName: 'A', result: '1H', runsScored: BAD}], defs: [], subs: [{slot: BAD, outPlayer: 'A', inPlayer: 'B'}]};
  const a = {game: {date: '2026-10-04', opponent: 'X'}, scored: true, score: {us: 1, opp: 0}, halves: [half], batting: [], plays: [], hits: 0, ab: 0,
    rows: [{name: 'A', pa: 1, ab: 1, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, k: 0, slot: BAD, isSub: false}]};
  return {ga, a};
}
test('V-56: the game analysis hero escapes the score (:177)', () => {
  const {ga, a} = analysisCase();
  noMarkup(ga.hero({...a, score: {us: BAD, opp: 0}}), 'hero score');
});
test('V-56: the score charts escape inning numbers and hit counts (:199, :208)', () => {
  const {ga, a} = analysisCase();
  noMarkup(ga.scoreChart(a), 'score chart');
  noMarkup(ga.scoreChart({...a, scored: false}), 'hits chart');
});
test('V-56: the half-inning timeline escapes substitution slots and runs scored (:243, :250)', () => {
  const {ga, a} = analysisCase();
  // The head line (:240/:242) is not one of the listed points; it gets plain numbers here.
  noMarkup(ga.timeline({...a, halves: [{...a.halves[0], num: 1, hits: 0}]}), 'timeline');
});
test('V-56: the batter cards escape the batting slot (:278)', () => {
  const {ga, a} = analysisCase();
  noMarkup(ga.batters(a), 'batters');
});

test('V-56: the 3D replay top bar escapes the inning and the game date', () => {
  const s3 = loadInner('spray3d.js', ['hudText', 'situation']);
  const pa = {result: '1H', inningNum: BAD, gameDate: `2026-${BAD}`, opponent: 'X', batterName: 'A', outsAtEnd: 0};
  const out = s3.hudText({plays: [{pa}], mode: 'one', single: false}, {play: {pa, decided: 0}, t: 1, index: 0});
  noMarkup(out, 'hud');
});

test('V-56: the video progress sheet escapes its label (it carries a player name)', async () => {
  let markup = '';
  const sheet = {style: {}, set innerHTML(v) { markup = v; }, get innerHTML() { return markup; }, querySelector: () => ({style: {}, addEventListener() {}}), remove() {}};
  const document = {getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => sheet, body: {appendChild() {}}, readyState: 'complete'};
  const gv = loadInner('game-video.js', ['withProgress'], {document});
  await gv.withProgress(`正在製作 ${BAD} 的擊球回顧影片…`, async () => 1);
  noMarkup(markup, 'progress');
});

// WO-17 G2 (K05): the half-inning head, the line-score header and cells, and the replay half names also escape.
test('K05: the timeline head and the line score escape a bad inning number and totals', () => {
  const ga = loadInner('game-analysis.js', ['timeline', 'lineScore']);
  const {a} = analysisCase();
  noMarkup(ga.timeline({...a, halves: [{...a.halves[0], hits: 0}]}), 'timeline head');
  noMarkup(ga.lineScore(a), 'line score header');
  noMarkup(ga.lineScore({...a, score: {us: BAD, opp: 0}}), 'line score total');
  // Normal data renders exactly as before (numbers unchanged by escaping).
  const plain = ga.lineScore({...a, halves: [{...a.halves[0], num: 1, hits: 2, runs: 1}]});
  assert.ok(plain.includes('<th>1</th>') && plain.includes('<td class="ga-total">1</td><td>2</td>'), plain);
});
test('WO-38: the inning-by-inning pitching chart names the worst inning, counts each one, and escapes the pitcher', () => {
  const StatsCore = require('../stats-core.js');
  const ga = loadInner('game-analysis.js', ['pitchingTimeline'], {StatsCore, isInningOurBat: (role, half) => (role === 'away') === (half === 'top')});
  const inn = (inningNum, list) => ({inningNum, topBottom: 'bottom', defensiveEvents: list.map(([type, pitcher]) => ({type, pitcher}))});
  const game = {ourRole: 'away', innings: [inn(1, [['HIT', 'P1'], ['BB', 'P1'], ['K', 'P1']]), inn(2, [['HIT', 'P1'], ['HIT', BAD], ['K', BAD]])]};
  const a = {scored: true, halves: [{num: 1, ours: false, runs: 1}, {num: 2, ours: false, runs: 3}, {num: 2, ours: true, runs: 9}]};
  const out = ga.pitchingTimeline(game, a);
  assert.match(out, /第 2 局丟 3 分，全場最多/);
  assert.match(out, /丟 1 分[\s\S]*被 1 安・保送 1[\s\S]*丟 3 分[\s\S]*被 2 安・保送 0/);
  assert.equal((out.match(/class="is-(bb|on|out)"/g) || []).length, 6, 'one cell per batter');
  noMarkup(out, 'pitching chart');
  assert.match(ga.pitchingTimeline(game, {...a, scored: false}), /被打 3 支安打，保送 1 個/);
  assert.match(ga.pitchingTimeline(game, {scored: true, halves: []}), /整場沒有丟分/);
  assert.equal(ga.pitchingTimeline({ourRole: 'away', innings: []}, a), '');
});
test('K05: the replay half names (review-v2) escape the inning number', () => {
  const src = read('review-v2/review-core.js');
  const lines = ['  const esc = value =>', '  const halfName = (num, half) =>'].map(m => src.split('\n').find(l => l.startsWith(m)));
  const label = src.match(/halfLabel = h => `[^`]*`/)[0];
  const ctx = vm.createContext({});
  vm.runInContext(lines.join('\n') + `\nthis.halfName = halfName; this.halfLabel = ${label.replace('halfLabel = ', '')};`, ctx);
  noMarkup(ctx.halfName(BAD, 'top'), 'halfName');
  noMarkup(ctx.halfLabel({num: BAD, half: 'top'}), 'halfLabel');
  assert.equal(ctx.halfName(3, 'bottom'), '3 局下');
  assert.equal(ctx.halfLabel({num: 4, half: 'top'}), '4上');
});
