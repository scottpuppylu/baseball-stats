// WO-17 G2: static guards from the WO-17 regression table (PO-157/174: fixed or refused things must not come back).
// Baselines are the counts at 321cbe9; they may only go down.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CSS = ['ui-comfort.css', 'ui-theme.css', 'ui-v2.css'];
const allCss = () => CSS.map(read).join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');
const count = (text, re) => (text.match(re) || []).length;

test('row 7: no new gradient-filled text (background-clip: text) — refused by DESIGN-DRAFT / apple', () => {
  assert.ok(count(allCss(), /background-clip\s*:\s*text/g) <= 8);
});

test('row 18: no light mode (OD-26)', () => {
  assert.equal(count(allCss(), /prefers-color-scheme\s*:\s*light/g), 0);
});

test('row 19: scorebook keeps using --fl-* (the --v2-* declarations only go down)', () => {
  assert.ok(count(read('ui-v2.css').replace(/\/\*[\s\S]*?\*\//g, ' '), /--v2-[a-z0-9-]+\s*:/g) <= 99);
});

test('row 10: Tailwind duration-* classes do not grow (F3)', () => {
  const files = ['index.html', ...fs.readdirSync(ROOT).filter(f => /^app-.*\.js$/.test(f))];
  // index.html is only counted, never printed (it carries a credential line).
  const n = files.reduce((sum, f) => sum + count(read(f), /\bduration-(75|100|150|200|300|500|700|1000)\b/g), 0);
  assert.ok(n <= 6, `Tailwind duration classes: ${n}`);
});

test('row 21 / C-2: every colour token holds exactly the colour its name says (token pass keeps values)', () => {
  const theme = read('ui-theme.css');
  const tokens = [...theme.matchAll(/(--fl-c-([0-9a-fA-F]{3,8}))\s*:\s*([^;]+);/g)];
  for (const [, name, hex, value] of tokens) assert.equal(value.trim().toLowerCase(), '#' + hex.toLowerCase(), name);
});

test('row 8 / F1: the motion multiplier stays 1 (animation lengths = today\'s values, PO-10 1.75x already in them)', () => {
  const m = read('ui-theme.css').match(/--fl-motion-scale\s*:\s*([^;]+);/);
  assert.ok(m, '--fl-motion-scale is defined');
  assert.equal(m[1].trim(), '1');
  // --fl-dur-N = calc(<N ms written in seconds> * scale): seconds keep the computed time bit-identical to the old literals.
  let n = 0;
  for (const [, ms, sec] of read('ui-theme.css').matchAll(/--fl-dur-(\d+)\s*:\s*calc\((\d*\.?\d+)s \* var\(--fl-motion-scale\)\);/g)) {
    assert.equal(Math.round(Number(sec) * 1000), Number(ms), `--fl-dur-${ms}`); n++;
  }
  assert.equal(n, (read('ui-theme.css').match(/--fl-dur-[\w]+\s*:/g) || []).length, 'every --fl-dur-* has the calc(Ns * var(--fl-motion-scale)) form');
});

test('row 15: still no :has() in the stylesheets', () => {
  assert.equal(count(allCss(), /:has\(/g), 0);
});
test('G5: all site CSS is in ONE cascade layer `fl` (more layers would let layer order beat specificity)', () => {
  for (const f of ['ui-comfort.css', 'ui-theme.css', 'ui-v2.css', 'vendor/tailwind-site.css']) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(css, /^\s*@layer fl \{/, `${f} starts inside @layer fl`);
    assert.match(css, /\}\s*$/, `${f} ends by closing the layer`);
    // a stray '}' would close the layer early and leave the rest of the file unlayered (it would then beat everything)
    const flat = css.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
    let depth = 0, closedAt = -1;
    for (let i = 0; i < flat.length; i++) { if (flat[i] === '{') depth++; else if (flat[i] === '}' && --depth === 0 && closedAt < 0) closedAt = i; }
    assert.equal(depth, 0, `${f} braces balance`);
    assert.ok(closedAt >= flat.trimEnd().length - 1, `${f}: @layer fl closes only at the end of the file`);
  }
  const names = new Set();
  for (const f of ['ui-comfort.css', 'ui-theme.css', 'ui-v2.css', 'vendor/tailwind-site.css', 'index.html', 'scorebook-v2.js'])
    for (const [, n] of read(f).matchAll(/@layer\s+([\w-]+)/g)) names.add(n);
  assert.deepEqual([...names], ['fl']);
  assert.match(read('index.html'), /<style>\s*@layer fl \{/, 'the inline <style> is in the layer');
  // WO-18: the Lineup gap rule moved from an injected <style> (rewriting it restyled the whole page) into ui-simple.css.
  assert.match(read('ui-simple.css'), /^[\s\S]*@layer fl \{[\s\S]*body\[data-page="Lineup"\] \.ui-section-bar[^{]*\{ margin-right: var\(--v2lu-gap/, 'the Lineup gap rule is in the layer');
  assert.doesNotMatch(read('scorebook-v2.js'), /v2lu-gap[^\n]*\{ ?margin-right/, 'the gap rule is not injected again');
});
