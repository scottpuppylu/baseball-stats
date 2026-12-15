// WO-20 G2 motion: static guards for docs/DESIGN.md §6.1 / §6.4–§6.7 (interface durations follow industry ranges,
// PO-246; 1.75× stays only on the 3D hit and the videos, PO-10).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const noComments = text => text.replace(/\/\*[\s\S]*?\*\//g, ' ');
const motionCss = () => {
  const css = read('ui-comfort.css');
  const at = css.indexOf('WO-20 G2 motion (docs/DESIGN.md');
  assert.ok(at > 0, 'the WO-20 G2 motion section exists in ui-comfort.css');
  return css.slice(at);
};
const ms = value => { const m = /(\d*\.?\d+)\s*(ms|s)\b/.exec(value); return m ? parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) : NaN; };
const objectLiteral = (src, name) => {
  const m = new RegExp(`const ${name} = (\\{[^\\n]*\\});`).exec(src);
  assert.ok(m, `${name} table found`);
  return Function(`return (${m[1]});`)();
};

test('one duration scale: the ui-theme.js TIERS table equals the CSS --fl-dur-* tokens', () => {
  const css = motionCss();
  const tiers = objectLiteral(read('ui-theme.js'), 'TIERS');
  for (const [name, value] of Object.entries(tiers)) {
    const m = new RegExp(`--fl-dur-${name}:\\s*([^;]+);`).exec(css);
    assert.ok(m, `--fl-dur-${name} defined`);
    assert.ok(/var\(--fl-motion-scale\)/.test(m[1]), `--fl-dur-${name} follows the motion scale`);
    assert.equal(ms(m[1]), value, `--fl-dur-${name}`);
  }
});

test('the tiers stay inside the industry ranges (NN/g 100–400, M3, HIG) and every exit is shorter than its enter', () => {
  const t = objectLiteral(read('ui-theme.js'), 'TIERS');
  assert.ok(t.press <= 100 && t.small <= 200 && t.medium <= 300 && t.large <= 400, JSON.stringify(t));
  for (const name of ['press', 'small', 'medium', 'large']) assert.ok(t[`${name}-exit`] < t[name], `${name} exit < enter`);
  assert.ok(t.stagger <= 50, 'stagger about 40 ms');
});

test('one curve set: ui-theme.js CURVES equals the CSS tokens, and the spring overshoots about 2 % (not 5–10 %)', () => {
  const css = motionCss();
  const curves = objectLiteral(read('ui-theme.js'), 'CURVES');
  const norm = s => s.replace(/\s+/g, '');
  for (const name of ['ease-exit', 'ease-move']) {
    const m = new RegExp(`--fl-${name}:\\s*([^;]+);`).exec(css);
    assert.ok(m && norm(m[1]) === norm(curves[name]), `--fl-${name}`);
  }
  const spring = /html\.ui-flight:root\s*\{\s*--fl-spring:\s*([^;]+);/.exec(css);
  assert.ok(spring && norm(spring[1]) === norm(curves.spring), '--fl-spring override equals CURVES.spring');
  const y2 = parseFloat(/cubic-bezier\([^,]+,\s*([\d.]+)/.exec(curves.spring)[1]);
  assert.ok(y2 <= 1.3, `spring y1 ${y2}`);
});

test('ui-delight.js fallbacks match the shared tiers (used only before ui-theme.js runs)', () => {
  const tiers = objectLiteral(read('ui-theme.js'), 'TIERS');
  const m = /window\.flMotion\.tier\(name\) : \((\{[^}]*\})\[name\]/.exec(read('ui-delight.js'));
  assert.ok(m, 'ui-delight.js tier fallback found');
  for (const [name, value] of Object.entries(Function(`return (${m[1]});`)())) assert.equal(value, tiers[name], name);
});

test('the page header never transitions its margin (it moved the page 56 px on every switch to or from 首頁: CLS)', () => {
  const m = /#appHeader\s*\{\s*transition-property:\s*([^;]+);/.exec(motionCss());
  assert.ok(m, '#appHeader transition-property set');
  assert.ok(!/margin|all|height|padding/.test(m[1]), m[1]);
});

test('toast: transform + opacity only, 200 in / 150 out, weight 600 (app-shell.js is hash-locked: CSS override)', () => {
  const css = motionCss();
  assert.match(css, /#globalToastContainer > \*\s*\{[^}]*transition-property:\s*transform,\s*opacity !important/);
  assert.match(css, /#globalToastContainer > \*\s*\{[^}]*transition-duration:\s*var\(--fl-dur-small\) !important/);
  assert.match(css, /#globalToastContainer > \.opacity-0\s*\{[^}]*var\(--fl-dur-small-exit\)/);
  assert.match(css, /#globalToastContainer > \*\s*\{[^}]*font-weight:\s*var\(--fl-fw-600\)/);
});

test('hover only where a pointer can hover: every Tailwind hover: rule sits inside @media (hover: hover)', () => {
  const css = read('vendor/tailwind-site.css');
  const stack = [];
  let buf = '', inside = 0, outside = 0;
  for (const ch of css) {
    if (ch === '{') {
      const sel = buf.trim(); stack.push(sel); buf = '';
      if (sel.includes(':hover')) stack.some(s => s.startsWith('@media (hover: hover)')) ? inside++ : outside++;
    } else if (ch === '}') { stack.pop(); buf = ''; } else buf += ch;
  }
  assert.equal(outside, 0, `${outside} Tailwind hover rules outside @media (hover: hover)`);
  assert.ok(inside > 0);
  assert.match(read('scripts/build-tailwind.cjs'), /hoverOnlyWhenSupported:\s*true/);
});

test('hover only where a pointer can hover: the hand-written ui-comfort.css hover rules are wrapped', () => {
  const css = noComments(read('ui-comfort.css'));
  const stack = [];
  let buf = '', bare = [];
  for (const ch of css) {
    if (ch === '{') {
      const sel = buf.trim(); stack.push(sel); buf = '';
      if (/:hover\b/.test(sel) && !stack.some(s => /@media[^{]*\(hover:\s*hover\)/.test(s))) bare.push(sel.slice(0, 80));
    } else if (ch === '}') { stack.pop(); buf = ''; } else buf += ch;
  }
  assert.deepEqual(bare, []);
});

test('the open drawer can be dragged closed (phone down, tablet left) and the tablet drawer does not scroll the page', () => {
  const js = read('ui-comfort.js');
  assert.match(js, /navDrag/);
  assert.match(js, /addEventListener\('touchmove'[\s\S]{0,1500}?\{passive:\s*false\}/);
  assert.match(read('ui-theme.js'), /flDragFrom/);
  assert.match(motionCss(), /@media \(max-width: 1279\.98px\)\s*\{\s*#mainNavigation\s*\{\s*overscroll-behavior:\s*contain/);
});

test('3D hit and video keep 1.75× (PO-10): PACE and PLAY_SPEED untouched', () => {
  assert.match(read('spray3d.js'), /PACE\s*=\s*1\.75/);
  assert.match(read('game-video.js'), /PLAY_SPEED\s*=\s*1\.75/);
});

test('scroll-in: at most 6 pieces per section, no per-row stagger', () => {
  const js = read('ui-delight.js');
  assert.match(js, /MAX_PIECES = 6/);
  assert.ok(!/kind: 'row'/.test(js), 'no row kind');
});
