// WO-20 圖表段 (PO-270/272/273/274, D-DATAVIZ, CHART_PLAN A): one set of data colours and three small Chart.js
// helpers every chart can opt into. Loaded right after Chart.js so the helpers exist before any page draws.
//   flBarEnd   — the number at the end of each bar (DVZ: key values written on the chart, not only in a tooltip)
//   flAvgTick  — a grey dashed 隊平均 tick per category (one baseline style site-wide, D-DATAVIZ 3)
//   flSegLabel — the share written inside each part of a 100 % stacked bar
// Colours come from CSS tokens (--fl-d-*, ui-night.css), never hex in chart code (P-2).
// WO-20 圖表段 批 2 (D-WO20-RADAR-R, R1 corrected 12/19, R3, R4; PO-254/255/256): the radar shows each person's actual
// value against the team average, never a percentile. Display-layer arithmetic only (PO-99: no algorithm changes).
//   R1  each axis is centred on the team average; half-width = max(avg − 5th percentile, 95th percentile − avg); the
//       scale is avg ± half-width, one straight piece. Beyond the outer end → the outer ring. Below the inner end, or
//       when the inner end is an impossible value (a rate under 0), the point keeps its real proportion (value ÷ avg on
//       the inner half) instead of being pushed to the centre. Lower-is-better axes are turned around.
//   R3  fewer than 5 qualified people → the history pool (player × season); still fewer than 5 → the current min / max;
//       then the two ends are made symmetric by the half-width rule. Always drawn.
//   R4  the team average includes the person and is weighted by plate appearances (batters faced for pitchers).
(function (root) {
  const fin = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  function quantile(values, q) {
    const a = values.filter(fin).map(Number).sort((x, y) => x - y);
    if (!a.length) return null;
    const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return a[lo] + (a[hi] - a[lo]) * (i - lo);
  }
  function weightedAvg(rows) {
    let w = 0, t = 0;
    for (const r of rows || []) if (fin(r.v) && Number(r.w) > 0) { w += Number(r.w); t += Number(r.w) * Number(r.v); }
    return w > 0 ? t / w : null;
  }
  // pool: qualified people now; history: person × season values; all: everyone now with a value (R3 last step).
  function axisScale(avg, pool, history, all) {
    if (!fin(avg)) return null;
    const P = (pool || []).filter(fin), H = (history || []).filter(fin), A = (all || []).filter(fin);
    let source, lo, hi;
    if (P.length >= 5) { source = 'pool'; lo = quantile(P, 0.05); hi = quantile(P, 0.95); }
    else if (H.length >= 5) { source = 'history'; lo = quantile(H, 0.05); hi = quantile(H, 0.95); }
    else { source = 'minmax'; const B = A.length ? A : P; lo = B.length ? Math.min(...B) : avg; hi = B.length ? Math.max(...B) : avg; }
    let hw = Math.max(Number(avg) - lo, hi - Number(avg));
    if (!(hw > 0)) { hw = Math.abs(Number(avg)) * 0.5 || 0.05; source += '-flat'; }
    return {avg: Number(avg), hw, lo: Number(avg) - hw, hi: Number(avg) + hw, source, n: source.startsWith('pool') ? P.length : source.startsWith('history') ? H.length : A.length};
  }
  // One straight scale: 50 = the team average, 100 = avg + half-width (the outer ring, values beyond it stay there),
  // 0 = avg − half-width. A value below that inner end is NOT pushed to the centre: it keeps going on the same scale
  // (a negative radius) and the chart lowers its centre to fit it (radarMin). When the inner end is an impossible
  // value (a rate under 0), every real value is already above it, so it keeps its real proportion by itself.
  function radius(v, sc, lowerIsBetter) {
    if (!fin(v) || !sc) return null;
    const d = (lowerIsBetter ? sc.avg - Number(v) : Number(v) - sc.avg) / sc.hw;
    return Math.min(100, 50 + 50 * d);
  }
  const radarMin = rs => Math.min(0, Math.floor(Math.min(...rs.filter(fin).map(Number), 0) / 10) * 10 - (rs.some(r => fin(r) && r < 0) ? 10 : 0));
  const api = {quantile, weightedAvg, axisScale, radius, radarMin};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.flRadarScale = api;
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof window !== 'undefined') (() => {
  'use strict';
  const css = () => getComputedStyle(document.documentElement);
  const tok = (name, fallback) => (css().getPropertyValue(name).trim() || fallback);
  // CHART_PLAN A1-A4: red = above (good / hot), blue = below, neutral for data with no better or worse; amber only for
  // a small sample; the accent never paints data.
  const colors = () => ({
    above: tok('--fl-d-above', '#ff8a7a'), below: tok('--fl-d-below', '#6fa8ff'), neutral: tok('--fl-d-neutral', '#c9d1dc'),
    avg: tok('--fl-d-avg', '#8e98a6'), band: tok('--fl-d-band', 'rgba(201, 209, 220, .22)'), track: tok('--fl-d-track', 'rgba(255, 255, 255, .08)'),
    s2: tok('--fl-d-s2', '#7aa7ff'), s3: tok('--fl-d-s3', '#bca7ff'), s4: tok('--fl-d-s4', '#8a919c'), small: tok('--fl-d-small', '#f2c36b'),
    ink: tok('--fl-ink', '#e8ebf0'), ink2: tok('--fl-ink-2', '#b4bcc8'), ink3: tok('--fl-ink-3', '#8e98a6'),
    font: tok('--fl-font', 'system-ui').replace(/\s+/g, ' ')
  });
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : {matches: false};
  // CHART_PLAN A6: rates as .312 (no leading zero below 1), 1.105 at or above 1; missing stays 「無資料」 (R7).
  const rate = v => (v === null || v === undefined || !Number.isFinite(Number(v))) ? '無資料' : (Number(v) < 1 && Number(v) >= 0 ? Number(v).toFixed(3).replace(/^0/, '') : Number(v).toFixed(3));
  window.flDataViz = {colors, rate};
  if (!window.Chart || !Chart.defaults) return;

  // CHART_PLAN A12/A13: nearest point without aiming exactly, straight segments, no motion when asked for less.
  Chart.defaults.interaction = Object.assign({}, Chart.defaults.interaction, {mode: 'nearest', intersect: false});
  // Scatter charts have defaults of their own, which won over the line above: a finger or mouse 16 px off the dot still finds it.
  if (Chart.overrides && Chart.overrides.scatter) Chart.overrides.scatter.interaction = {mode: 'nearest', intersect: true};
  if (Chart.defaults.elements && Chart.defaults.elements.point) Chart.defaults.elements.point.hitRadius = 16;
  if (Chart.defaults.elements && Chart.defaults.elements.line) Chart.defaults.elements.line.tension = 0;
  if (reduce.matches) Chart.defaults.animation = false;

  const font = (size, weight) => `${weight || 600} ${size}px ${colors().font}`;

  Chart.register({
    id: 'flBarEnd',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || typeof opts.format !== 'function') return;
      const {ctx} = chart; const c = colors(); const horizontal = chart.options.indexAxis === 'y';
      ctx.save(); ctx.font = font(opts.size || 12); ctx.fillStyle = opts.color || c.ink;
      chart.data.datasets.forEach((ds, di) => {
        if (opts.datasets && !opts.datasets.includes(di)) return;
        const meta = chart.getDatasetMeta(di); if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          const v = ds.data[i]; if (v === null || v === undefined || Number.isNaN(v)) return;
          const text = opts.format(v, i, di); if (!text) return;
          if (horizontal) {
            // PO-317: the dashed average never runs through a number; a number it would cross starts after it.
            const line = chart.options.plugins.flAvgLine, tick = chart.options.plugins.flAvgTick;
            const avg = line && Number.isFinite(line.value) ? line.value : tick && Array.isArray(tick.values) ? tick.values[i] : null;
            const p = Number.isFinite(avg) ? chart.scales.x.getPixelForValue(avg) : null;
            const x = p !== null && p > bar.x + 1 && p < bar.x + 9 + ctx.measureText(text).width ? p + 6 : bar.x + 6;
            ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, bar.y);
          }
          else { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(text, bar.x, bar.y - 4); }
        });
      });
      ctx.restore();
    }
  });

  Chart.register({
    id: 'flAvgTick',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || !Array.isArray(opts.values)) return;
      const {ctx, scales} = chart; const c = colors(); const horizontal = chart.options.indexAxis === 'y';
      const vScale = horizontal ? scales.x : scales.y; const cScale = horizontal ? scales.y : scales.x;
      if (!vScale || !cScale) return;
      ctx.save(); ctx.strokeStyle = c.avg; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      const half = (cScale.getPixelForValue(1) - cScale.getPixelForValue(0)) * 0.42 || 12;
      let labelled = false;
      opts.values.forEach((v, i) => {
        if (v === null || v === undefined || Number.isNaN(v)) return;
        const p = vScale.getPixelForValue(v); const m = cScale.getPixelForValue(i);
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(p, m - Math.abs(half)); ctx.lineTo(p, m + Math.abs(half)); }
        else { ctx.moveTo(m - Math.abs(half), p); ctx.lineTo(m + Math.abs(half), p); }
        ctx.stroke();
        if (!labelled && opts.label) { // the words 「隊平均」 once per card (CHART_PLAN A4)
          ctx.setLineDash([]); ctx.font = font(11, 500); ctx.fillStyle = c.ink3;
          if (horizontal) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.label, p, m - Math.abs(half) - 2); }
          else { ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.label, m + Math.abs(half) + 2, p - 2); }
          ctx.setLineDash([3, 3]); labelled = true;
        }
      });
      ctx.restore();
    }
  });

  // One team-average line across the whole plot (horizontal bars: vertical line), its value written at the top.
  Chart.register({
    id: 'flAvgLine',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || opts.value === null || opts.value === undefined || !Number.isFinite(opts.value)) return;
      const {ctx, chartArea: a, scales} = chart; const c = colors(); const horizontal = chart.options.indexAxis === 'y';
      const scale = horizontal ? scales.x : scales.y; if (!scale) return;
      const p = scale.getPixelForValue(opts.value);
      ctx.save(); ctx.strokeStyle = c.avg; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.beginPath();
      if (horizontal) { ctx.moveTo(p, a.top); ctx.lineTo(p, a.bottom); } else { ctx.moveTo(a.left, p); ctx.lineTo(a.right, p); }
      ctx.stroke(); ctx.setLineDash([]);
      if (opts.label) {
        ctx.font = font(11, 500); ctx.fillStyle = c.ink3;
        if (horizontal) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.label, p, a.top - 2); }
        else { ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(opts.label, a.right, p - 3); }
      }
      ctx.restore();
    }
  });

  Chart.register({
    id: 'flSegLabel',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || typeof opts.format !== 'function') return;
      const {ctx} = chart; const c = colors();
      ctx.save(); ctx.font = font(12); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di); if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          const v = ds.data[i]; if (!v) return;
          const w = Math.abs(bar.x - bar.base); const text = opts.format(v, i, di); if (!text) return;
          if (w < ctx.measureText(text).width + 8) return; // a part too narrow keeps its number in the tap layer
          ctx.fillStyle = opts.color ? opts.color(di) : '#0a1024';
          ctx.fillText(text, (bar.x + bar.base) / 2, bar.y);
        });
      });
      ctx.restore();
    }
  });

})();
