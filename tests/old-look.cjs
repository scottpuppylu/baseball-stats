// Runs inside the page and lists what still wears the old look (PO-363, PO-384): a gradient ground, a rim on all four
// sides, an inner gloss, a coloured ground, or a button with square corners. Left out on purpose: the photograph, the
// fields drawn in colour, the fades above the bottom bars, the out lamps, the hollow chart dot and the team-average line.
module.exports = () => { const num = v => (v.match(/[\d.]+/g) || []).map(Number), al = v => { const m = num(v); return m.length > 3 ? m[3] : v === 'transparent' ? 0 : 1; }; const out = new Set();
     for (const e of document.querySelectorAll('body *')) { if (e.closest('svg, #clawdHost, [data-loc-field], .v2l-field, #previewNotice') || e.matches('#appWorkspace, .ui-mobile-nav, .v2-live, .v2l-out, .v2u-startbar, .is-from, [data-lb-team] > td')) continue; const q = e.getBoundingClientRect(); if (q.width < 14 || q.height < 10 || q.bottom < 0 || q.top > innerHeight || e.matches('img, canvas, video') || !e.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue;
      for (const ps of ['', '::before', '::after']) { const s = getComputedStyle(e, ps || null); if (ps && (s.content === 'none' || s.display === 'none' || s.opacity === '0')) continue; const why = [];
       if (/gradient/.test(s.backgroundImage)) why.push('gradient'); if (['Top', 'Right', 'Bottom', 'Left'].every(k => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== 'none' && al(s[`border${k}Color`]) > .04)) why.push('rim');
       if (/inset/.test(s.boxShadow) && !ps) why.push('gloss'); const m = num(s.backgroundColor); if (al(s.backgroundColor) > .1 && Math.max(...m.slice(0, 3)) - Math.min(...m.slice(0, 3)) > 60 && q.width < 500) why.push('colour ' + s.backgroundColor);
       if (!ps && e.matches('button, [role="button"], a') && al(s.backgroundColor) > .05 && parseFloat(s.borderTopLeftRadius) < 10 && !/%/.test(s.borderTopLeftRadius)) why.push('square');
       if (why.length) out.add(`${why.join('+')} ${e.tagName}${e.id ? '#' + e.id : ''}.${String(e.className).split(/\s+/).slice(0, 3).join('.')}${ps} 「${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 10)}」`); } }
     return [...out]; };
