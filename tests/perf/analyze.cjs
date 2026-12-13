// DD-32 summary of tabload.cjs raw files (WO-17 G2). Per tab and version: median / p90 of readyMs, visMs, clickMs,
// long tasks; median difference with a bootstrap 95 % interval. Several raw files = several interleaved rounds; the
// K-36-style close rule ("every round's median difference <= the limit") is checked with --limit.
// Usage: node tests/perf/analyze.cjs [--limit 10] [--tab Profile] [--metric readyMs] raw-1.json raw-2.json ...
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const LIMIT = opt('limit', null), RULE_TAB = opt('tab', 'Profile'), RULE_METRIC = opt('metric', 'readyMs');
const q = (a, p) => { const v = a.filter(x => x != null).sort((x, y) => x - y); if (!v.length) return null; const i = (v.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return v[lo] + (v[hi] - v[lo]) * (i - lo); };
// Deterministic bootstrap (fixed seed) so the same raw files always print the same interval.
function bootstrapPct(base, cur, n = 2000) {
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = a => Array.from(a, () => a[Math.floor(rnd() * a.length)]);
  const out = [];
  for (let i = 0; i < n; i++) { const b = q(pick(base), .5), c = q(pick(cur), .5); if (b) out.push((c - b) / b * 100); }
  return [q(out, .025), q(out, .975)];
}
const fmt = x => (x == null ? '—' : Math.round(x));
const lines = [], rule = [];
for (const f of args) {
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  lines.push(`\n### ${path.basename(f)}（CPU ${d.cpu}×）錯誤 ${d.errors.length} 筆${d.errors.length ? '：' + [...new Set(d.errors.map(e => e.replace(/^[^:]*: /, '')))].join('；') : ''}`);
  lines.push('| 頁 | 指標 | BASE 中位 | BASE p90 | 現在 中位 | 現在 p90 | 中位差 % | 中位差 95% 區間 | p90 差 % | n | timeout |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const tab of d.tabs) for (const k of ['readyMs', 'visMs', 'clickMs', 'ltSum', 'ltMax', 'loafSumB']) {
    const b = d.rows.filter(r => r.tab === tab && r.ver === 'base'), c = d.rows.filter(r => r.tab === tab && r.ver === 'cur');
    const bv = b.map(r => r[k]).filter(x => x != null), cv = c.map(r => r[k]).filter(x => x != null);
    const bm = q(bv, .5), bp = q(bv, .9), cm = q(cv, .5), cp = q(cv, .9);
    const pct = (x, y) => (x ? (y - x) / x * 100 : null);
    const ci = bv.length && cv.length ? bootstrapPct(bv, cv) : [null, null];
    lines.push(`| ${tab} | ${k} | ${fmt(bm)} | ${fmt(bp)} | ${fmt(cm)} | ${fmt(cp)} | ${pct(bm, cm)?.toFixed(1) ?? '—'} | ${ci[0] == null ? '—' : `${ci[0].toFixed(1)}～${ci[1].toFixed(1)}`} | ${pct(bp, cp)?.toFixed(1) ?? '—'} | ${b.length}/${c.length} | ${b.filter(r => r.timeout).length}/${c.filter(r => r.timeout).length} |`);
    if (tab === RULE_TAB && k === RULE_METRIC) rule.push({file: path.basename(f), diff: pct(bm, cm), ci});
  }
}
if (LIMIT != null && rule.length) {
  const ok = rule.every(r => r.diff != null && r.diff <= +LIMIT);
  lines.push(`\n結案規則：${RULE_TAB} ${RULE_METRIC} 每一輪中位差 ≤ +${LIMIT}%（${rule.length} 輪）：${rule.map(r => `${r.diff?.toFixed(1)}%`).join('、')} → ${ok ? '達標' : '未達標'}`);
  process.exitCode = ok ? 0 : 2;
}
console.log(lines.join('\n'));
