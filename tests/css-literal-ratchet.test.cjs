// WO-17 G2 (C-13): literal ratchet for the site CSS. After the token pass, raw hex colours, animation/transition times
// and single-value border-radius literals outside token definitions may only go DOWN. When a later order removes more
// literals, lower the numbers in LIMIT in the same commit; never raise them (add a token in ui-theme.css :root instead).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FILES = ['ui-comfort.css', 'ui-theme.css', 'ui-v2.css'];
const LIMIT = {
  'ui-comfort.css': {hex: 0, time: 4, radius: 1},
  'ui-theme.css': {hex: 5, time: 4, radius: 6},
  'ui-v2.css': {hex: 2, time: 0, radius: 4},
};

// Comments, strings, url(...) and @font-face blocks are blanked first; custom-property declarations (--x: ...) are tokens.
function declarations(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/url\([^)]*\)/g, 'url()').replace(/@font-face\s*\{[^}]*\}/g, ' ');
  const out = [];
  for (const m of clean.matchAll(/(?<=[{;\s])(-?[a-zA-Z][a-zA-Z-]*)\s*:\s*([^;{}:]+?)\s*(?=;|\})/g)) out.push([m[1], m[2]]);
  return out;
}
function count(css) {
  const c = {hex: 0, time: 0, radius: 0};
  for (const [prop, value] of declarations(css)) {
    c.hex += (value.match(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g) || []).length;
    if (/^(transition|animation)(-duration|-delay)?$/.test(prop)) c.time += (value.replace(/var\([^)]*\)|calc\([^)]*\)/g, '').match(/(?<![\w.-])\d*\.?\d+m?s\b/g) || []).length;
    if (prop === 'border-radius' && /^\d*\.?\d+(px|%|rem|em)?(\s*!important)?$/.test(value.trim())) c.radius += 1;
  }
  return c;
}

for (const file of FILES) {
  test(`${file}: raw hex / time / radius literals do not grow (C-13 ratchet)`, () => {
    const got = count(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    for (const kind of Object.keys(LIMIT[file])) {
      assert.ok(got[kind] <= LIMIT[file][kind], `${file} ${kind}: ${got[kind]} > ${LIMIT[file][kind]} — use a token from ui-theme.css :root instead of a new literal`);
    }
  });
}
module.exports = {count};
