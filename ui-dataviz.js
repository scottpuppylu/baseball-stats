// WO-20 圖表段 (PO-270/272/273/274, D-DATAVIZ, CHART_PLAN A): one set of data colours and three small Chart.js
// helpers every chart can opt into. Loaded right after Chart.js so the helpers exist before any page draws.
//   flBarEnd   — the number at the end of each bar (DVZ: key values written on the chart, not only in a tooltip)
//   flAvgTick  — a grey dashed 隊平均 tick per category (one baseline style site-wide, D-DATAVIZ 3)
//   flSegLabel — the share written inside each part of a 100 % stacked bar
// Colours come from CSS tokens (--fl-d-*, ui-night.css), never hex in chart code (P-2).
(() => {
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
          if (horizontal) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, bar.x + 6, bar.y); }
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
