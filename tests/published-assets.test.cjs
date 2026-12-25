const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {extras, publicOnly} = require('../scripts/build-pwa.cjs');

// KI-FONT-MISSING: a character outside the site's own typeface falls back to a system font and looks heavier or lighter than its
// neighbours. vendor/fonts/tk-charset.txt lists what the fonts hold. Missing one? Rebuild them (scripts/build-fonts.py, docs/MAINTENANCE.md).
test('every Chinese character the site shows is in its own typeface', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const held = new Set(fs.readFileSync(path.join(root, 'vendor/fonts/tk-charset.txt'), 'utf8')), missing = new Map();
  const files = ['index.html', 'manifest.webmanifest', ...fs.readdirSync(root).filter(f => f.endsWith('.js'))];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    for (const c of text) if (c >= '一' && c <= '鿿' && !held.has(c)) missing.set(c, f);
  }
  assert.deepEqual([...missing], [], 'characters missing from vendor/fonts');
});
const root = path.join(__dirname, '..');
const sheets = fs.readdirSync(root).filter(f => f.endsWith('.css')), read = f => fs.readFileSync(path.join(root, f), 'utf8');
// Images referenced only from stylesheets are not discovered from the HTML; the build must list them or the
// deployed site serves 404s (the page scenes went missing this way once).
test('every image a stylesheet references is published by the build', () => {
  const published = new Set([...extras, ...publicOnly]);
  for (const css of sheets) { // every stylesheet: the list once named two old ones and missed the wide-screen photographs (PO-374)
    const refs = [...fs.readFileSync(path.join(root, css), 'utf8').matchAll(/url\(\s*["']?(assets\/[^"')]+)["']?\s*\)/g)].map(m => m[1]);
    for (const ref of new Set(refs)) {
      assert.ok(published.has(ref), `${css} uses ${ref}, which the build does not publish`);
      assert.ok(fs.existsSync(path.join(root, ref)), `${ref} exists`);
    }
  }
});

// PO-374: on phones the sky was hidden by a second, darker veil set in another stylesheet. One place sets each page's veil.
test('the blue sky keeps one light veil per page', () => {
  const rules = sheets.flatMap(f => [...read(f).matchAll(/([^{}]*art-sky[^{}]*)\{([^{}]*--a-veil:[^{}]*)\}/g)].map(m => ({f, sel: m[1].replace(/:not\(#\w+\)/g, '').trim(), body: m[2]})));
  assert.ok(rules.length >= 2);
  for (const r of rules.filter(r => !/Home/.test(r.sel) && r.f !== 'ui-art.css')) assert.match(r.sel, /data-page="(Overview|Records)"/, `${r.f} sets another blue-sky veil: ${r.sel}`);
  for (const r of rules.filter(r => r.f === 'ui-art.css' && !/Home/.test(r.sel))) {
    const alphas = [...r.body.match(/--a-veil:[^;]*/)[0].matchAll(/,\s*(0?\.\d+|1)\)/g)].map(m => +m[1]);
    assert.ok(Math.max(...alphas) <= .5, `veil hides the photograph: ${r.sel} ${alphas}`);
  }
});
test('the radar has a clear outer edge and quiet inner rings', () => {
  const js = read('app-stats.js'), grid = js.match(/radarEdge\(ctx\) \? 'rgba\(255, 255, 255, ([\d.]+)\)' : 'rgba\(255, 255, 255, ([\d.]+)\)'/);
  assert.ok(+grid[1] >= .6 && +grid[2] <= .35, grid[0]);
});
