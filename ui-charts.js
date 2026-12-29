// WO-38 (PO-366/369/370): one drawing kit for every "read it at a glance" chart, plus the numbers behind each one.
// House rules: the title is the answer; words and numbers sit on the marks; white = the point, grey = the rest; no codes, no legend
// lookup; a small sample is still drawn, with its count beside it (PO-367). Display-layer counting only (PO-99).
(function (root) {
  'use strict';
  const BASES = {'1H': 1, '2H': 2, '3H': 3, HR: 4};
  const STRIKEOUT = new Set(['K', '界外K']);
  const RESULT_WORD = {'1H': '安打', '2H': '二安', '3H': '三安', HR: '全壘打', BB: '保送', K: '三振', '界外K': '三振', E: '失誤上壘', FO: '高飛', LO: '平飛', GO: '滾地', FC: '野選', SF: '犧飛', DP: '雙殺'};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const isHit = r => r in BASES;
  const kindOf = r => isHit(r) ? 'h' : r === 'BB' ? 'w' : 'o';
  const dayOf = d => { const p = String(d || '').split('-'); return p.length === 3 ? `${+p[1]}/${+p[2]}` : String(d || ''); };
  const rate3 = v => v.toFixed(3).replace(/^0/, '');

  // ---- numbers ----
  // Games oldest first; runner-only rows are not a trip to the plate.
  // Two games on one day follow their start time, as everywhere else (StatsCore.compareGames).
  const core = typeof StatsCore !== 'undefined' ? StatsCore : typeof require === 'function' ? require('./stats-core.js') : null;
  const byPlay = (a, b) => (core ? core.compareGames(a, b) : String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  function plateRows(games, {ourBat = () => true, skip = () => false} = {}) {
    const rows = [];
    [...games].sort(byPlay).forEach((g, gi) => {
      (g.innings || []).filter(inn => ourBat(g, inn)).forEach(inn => (inn.plateAppearances || []).forEach(pa => {
        if (!pa || pa.isRunnerOut || pa.result === 'OUT' || !pa.batterName || skip(pa.batterName)) return;
        rows.push({game: gi, gameId: g.id, date: g.date, opponent: g.opponent, inning: inn.inningNum, name: pa.batterName, slot: Number(pa.slot),
          result: pa.result, kind: kindOf(pa.result), location: pa.location, x: pa.x, y: pa.y, playId: pa.playId});
      }));
    });
    return rows;
  }
  // Largest remainder, so the parts always add up to 10. Fewer than 10 are drawn as they are: 1 of 7 never reads 2 of 10.
  // Two bars side by side always share one base (per): 7 real trips beside a team's 10 read as equal counts (blank-user test, WO-29).
  function perTen(counts, keys, per = 10) {
    const n = keys.reduce((t, k) => t + (counts[k] || 0), 0);
    if (!n) return null;
    if (n <= per) return Object.fromEntries(keys.map(k => [k, counts[k] || 0]));
    const raw = keys.map(k => (counts[k] || 0) * per / n), out = raw.map(Math.floor);
    let left = per - out.reduce((a, b) => a + b, 0);
    raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, left).forEach(([, i]) => { out[i]++; });
    return Object.fromEntries(keys.map((k, i) => [k, out[i]]));
  }
  const tally = (rows, f) => rows.reduce((t, r) => { const k = f(r); if (k !== null) t[k] = (t[k] || 0) + 1; return t; }, {});
  const outKind = r => r.kind !== 'o' || r.result === 'E' ? null : STRIKEOUT.has(r.result) ? 'k' : r.result === 'FO' || r.result === 'SF' ? 'f' : r.result === 'GO' || r.result === 'DP' ? 'g' : 'x';
  // The old scorebook filled these two spots in by itself; they are not where the ball went.
  const defaultSpot = r => Boolean(core && core.untappedSpot(r)); // the spray pages use the same test, so both count the same balls
  const ZONE = {LF: 'ol', SF: 'ol', LC: 'ol', CF: 'ol', RC: 'or', RF: 'or', '3B': 'il', SS: 'il', '2B': 'ir', '1B': 'ir'};
  const ZONE_NAME = {ol: '左外野', or: '右外野', il: '內野左邊', ir: '內野右邊'};
  const inPlay = r => r.result !== 'BB' && !STRIKEOUT.has(r.result) && ZONE[r.location] && !defaultSpot(r);

  // ---- marks ----
  // parts: [{k, n, label, tone: 'good' | 'plain' | 'quiet'}] — one bar cut into parts, words inside.
  function shareBar(parts, {unit = '次'} = {}) {
    const on = parts.filter(p => p.n > 0);
    return `<div class="fc-share" role="img" aria-label="${esc(on.map(p => `${p.label} ${p.n} ${unit}`).join('、'))}">${on.map(p =>
      `<span class="fc-part is-${p.tone}" style="flex:${p.n} 1 0;min-width:${[...p.label].length * 13 + 4}px"><b>${p.n}</b><i>${esc(p.label)}</i></span>`).join('')}</div>`;
  }
  // rows: [{label, value (0..max), text, on, name}] — sorted bars; avg draws one dashed line with its words.
  function rankBars(rows, {max, avg, avgText, tap = '', keep = 0} = {}) {
    if (keep && rows.length > keep + 2) { const m = max || Math.max(...rows.map(r => r.value), avg || 0) || 1; return `${rankBars(rows.slice(0, keep), {max: m, avg, avgText, tap})}<details class="fl-shape-more"><summary>看全部 ${rows.length} 人</summary>${rankBars(rows.slice(keep), {max: m, tap})}</details>`; }
    const top = max || Math.max(...rows.map(r => r.value), avg || 0) || 1;
    return `<div class="fc-rank${avg === undefined ? '' : ' has-avg'}"${avg === undefined ? '' : ` style="--avg:${(avg / top).toFixed(4)}"`}>${avg === undefined ? '' : `<p class="fc-avg"><span>${esc(avgText)}</span></p>`}${rows.map(r => {
      const tag = r.name && tap ? 'button' : 'div', act = r.name && tap ? ` type="button" ${tap}="${esc(r.name)}"` : '';
      return `${r.head ? `<p class="fc-split">${esc(r.head)}</p>` : ''}<${tag} class="fc-row${r.on ? ' is-on' : ''}${r.sub ? ' has-sub' : ''}"${act}><span class="fc-name">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="fc-track"><i style="width:${(r.value / top * 100).toFixed(1)}%"></i></span><span class="fc-val">${esc(r.text)}</span></${tag}>`;
    }).join('')}</div>`;
  }
  // cols: [{h (0..levels.length), tone, date, note}] — columns that stand on a floor; an out is a short dash.
  function columns(cols, {levels = [], tall = 190} = {}) {
    const n = levels.length, W = 342, left = n ? 48 : 0, step = tall / Math.max(1, n || Math.max(...cols.map(c => c.h), 1)), floor = tall + 20;
    const groups = []; cols.forEach(c => { const g = groups[groups.length - 1]; if (g && g.key === c.group) g.items.push(c); else groups.push({key: c.group, date: c.date, items: [c]}); });
    const gap = groups.length > 1 ? Math.min(9, 60 / groups.length) : 0, w = Math.min(cols.length <= 6 ? 52 : 34, (W - left - gap * (groups.length - 1)) / Math.max(1, cols.length));
    let x = left, s = ''; const days = []; // one label per day, centred under that day's columns
    levels.forEach((t, i) => { const y = floor - (i + 1) * step; s += `<path class="fc-grid" d="M${left} ${y.toFixed(1)}H${W}"/><text class="fc-axis" x="0" y="${(y + 5).toFixed(1)}">${esc(t)}</text>`; });
    groups.forEach(g => {
      const x0 = x;
      g.items.forEach(c => {
        const h = c.h > 0 ? c.h * step : 4;
        s += `<g class="fc-col is-${c.tone}"><title>${esc(c.note)}</title><rect x="${(x + w * 0.08).toFixed(1)}" y="${(floor - h).toFixed(1)}" width="${(w * 0.84).toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>${c.top ? `<text class="fc-top" x="${(x + w / 2).toFixed(1)}" y="${(floor - h - 7).toFixed(1)}">${esc(c.top)}</text>` : ''}</g>`;
        x += w;
      });
      const d = days[days.length - 1]; if (d && d.date === g.date) d.to = x; else days.push({date: g.date, from: x0, to: x});
      x += gap;
    });
    let end = -99;
    days.forEach(d => { const half = String(d.date).length * 3.7, at = Math.min(W - half, Math.max(half, (d.from + d.to) / 2)); if (at - half < end + 5) return; end = at + half; s += `<text class="fc-date" text-anchor="middle" x="${at.toFixed(1)}" y="${floor + 20}">${esc(d.date)}</text>`; });
    return `<svg class="fc-svg" viewBox="0 0 ${W} ${floor + 28}" role="img" aria-label="${esc(cols.map(c => c.note).join('、'))}">${s}</svg>`;
  }
  const ZONE_PATH = {ol: ['M200 372 L200 20 Q80 20 24 196 Z', 126, 122], or: ['M200 372 L200 20 Q320 20 376 196 Z', 274, 122], il: ['M200 372 L200 176 Q128 178 80 252 Z', 150, 256], ir: ['M200 372 L200 176 Q272 178 320 252 Z', 250, 256]};
  // zones: {ol: {v (0..1 shade), text}, …}
  function field(zones) {
    return `<svg class="fc-svg fc-field" viewBox="0 0 400 384" role="img" aria-label="${esc(Object.keys(ZONE_PATH).map(k => `${ZONE_NAME[k]} ${zones[k].text}`).join('、'))}">${Object.entries(ZONE_PATH).map(([k, [d]]) =>
      `<path class="fc-ground" d="${d}"/><path class="fc-heat" d="${d}" style="fill-opacity:${(0.05 + 0.33 * zones[k].v).toFixed(2)}"/>`).join('')}${Object.entries(ZONE_PATH).map(([k, [, x, y]]) =>
      `<g><text class="fc-zone" x="${x}" y="${y - 16}">${ZONE_NAME[k]}</text><text class="fc-znum${zones[k].text.length > 3 ? ' is-long' : ''}" x="${x}" y="${y + 14}">${esc(zones[k].text)}</text></g>`).join('')}</svg>`;
  }
  // rows: [{label, from, to (0..1), text}] — a dot for before, a filled dot for now, one line between.
  function slope(rows, {fromText, toText}) {
    const pos = v => (4 + 92 * v).toFixed(1);
    return `<div class="fc-slope"><p class="fc-key"><i class="is-from"></i>${esc(fromText)}<i class="is-to"></i>${esc(toText)}</p>${rows.map(r =>
      `<button type="button" data-fc-player="${esc(r.label)}" class="fc-row${r.to > r.from ? ' is-on' : ''}"><span class="fc-name">${esc(r.label)}</span><span class="fc-line"><u style="left:${pos(Math.min(r.from, r.to))}%;width:${(92 * Math.abs(r.to - r.from)).toFixed(1)}%"></u><i class="is-from" style="left:${pos(r.from)}%"></i><i class="is-to" style="left:${pos(r.to)}%"></i></span><span class="fc-val">${esc(r.text)}</span></button>`).join('')}</div>`;
  }
  const card = (id, title, sub, body, more = '') => `<div class="fc-card" data-chart="${id}"><h4 class="fc-title">${esc(title)}</h4><p class="fc-sub">${esc(sub)}</p>${body}${more ? `<details class="fc-more"><summary>看詳細</summary><div>${more}</div></details>` : ''}</div>`;
  const table = (head, rows) => `<table class="fc-table"><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

  // ---- charts: each takes plate rows and returns a card, or '' when there is nothing recorded ----
  const TEN = {h: ['安打', 'good'], w: ['保送', 'plain'], e: ['失誤', 'plain'], o: ['出局', 'quiet']};
  // A batter who reached on an error is not out: his own part, or 「5 次出局」 stood beside 「4 次出局」 on the next tab.
  const trip = r => r.result === 'E' ? 'e' : r.kind;
  const tenBar = (rows, order = ['h', 'w', 'e', 'o'], names = TEN, per = 10) => { const q = perTen(tally(rows, trip), order, per); return {q, html: q ? shareBar(order.map(k => ({k, n: q[k], label: names[k][0], tone: names[k][1]}))) : ''}; };
  const charts = {
    recent(rows, name) {
      const mine = rows.filter(r => r.name === name).slice(-20); if (!mine.length) return '';
      const on = mine.filter(r => r.kind !== 'o').length;
      return card('recent', `最近 ${mine.length} 次上場，${on} 次上壘`, '柱子越高，跑到越後面的壘包',
        columns(mine.map(r => ({h: BASES[r.result] || (r.kind === 'w' ? 1 : 0), tone: r.kind === 'h' ? 'good' : r.kind === 'w' ? 'plain' : 'quiet', group: r.gameId, date: dayOf(r.date), note: `${dayOf(r.date)} ${RESULT_WORD[r.result] || '出局'}`})), {levels: ['一壘', '二壘', '三壘', '全壘打']})
        + '<p class="fc-key"><i class="is-good"></i>安打<i class="is-plain"></i>保送<i class="is-quiet"></i>出局</p>',
        table(['日期', '對手', '局', '結果'], [...mine].reverse().map(r => [dayOf(r.date), r.opponent, r.inning, RESULT_WORD[r.result] || '出局'])));
    },
    ten(rows, name) {
      const mine = rows.filter(r => r.name === name); if (!mine.length) return '';
      const per = Math.min(10, mine.length), a = tenBar(mine), b = tenBar(rows, undefined, undefined, per), c = tally(mine, trip), t = tally(rows, trip);
      return card('ten', `${per} 次上場，${a.q.h} 次安打`, mine.length < 10 ? `全隊也換算成每 ${per} 次上場` : `${mine.length} 打席，換算成每 10 次上場`, `<p class="fc-lab">${esc(name)}</p>${a.html}<p class="fc-lab">全隊平均</p>${b.html}`,
        table(['', '安打', '保送', '失誤上壘', '出局', '打席'], [[name, c.h || 0, c.w || 0, c.e || 0, c.o || 0, mine.length], ['全隊', t.h || 0, t.w || 0, t.e || 0, t.o || 0, rows.length]]) + `<p>出局包含野手選擇。每 ${per} 次的數字四捨五入，加起來一定是 ${per}。</p>`);
    },
    // two players' batted balls by kind; takes the page's own season counts, so the parts match its other numbers
    balls(a, b) {
      const names = {l: '平飛', g: '滾地', f: '高飛', p: '內野高飛'}, order = ['l', 'g', 'f', 'p'];
      const make = p => { const t = {l: Number(p && p.typeLd) || 0, g: Number(p && p.typeGb) || 0, f: Number(p && p.typeFb) || 0, p: Number(p && p.typePu) || 0}, n = order.reduce((s, k) => s + t[k], 0); return {name: p && p.name, t, n}; };
      const both = [make(a), make(b)]; if (!both.some(x => x.n)) return '';
      const per = Math.min(10, ...both.map(p => p.n).filter(Boolean)); both.forEach(p => { p.q = perTen(p.t, order, per); });
      const [x, y] = both, few = !x.n || !y.n || per < 4, [hi, lo] = !few && y.q.l > x.q.l ? [y, x] : [x, y], gap = few ? 0 : hi.q.l - lo.q.l;
      const title = few ? both.filter(p => p.n).map(p => `${p.name} ${p.n} 球有 ${p.t.l} 球平飛`).join('，') : gap ? `每 ${per} 球，${hi.name}多 ${gap} 球平飛` : `平飛球：${both.map(p => `${p.name} ${Math.round(p.t.l * 100 / p.n)}%`).join('，')}`;
      return card('balls', title, !x.n || !y.n ? '只算有記型態的球' : `只算有記型態的球，換算成每 ${per} 球`, both.map(p => `<p class="fc-lab">${esc(p.name)}（${p.n} 球）</p>${p.q ? shareBar(order.map((k, i) => ({k, n: p.q[k], label: names[k], tone: i === 0 ? 'good' : 'quiet'})), {unit: '球'}) : '<p class="fc-sub">還沒有紀錄</p>'}`).join(''),
        table(['', ...order.map(k => names[k])], both.map(p => [p.name, ...order.map(k => p.t[k])])));
    },
    side(rows, name) {
      const mine = rows.filter(r => r.name === name && inPlay(r)); if (!mine.length) return '';
      const z = tally(mine, r => ZONE[r.location]), m = Math.max(...Object.values(z)), left = (z.ol || 0) + (z.il || 0), n = mine.length;
      const [side, c] = left * 2 >= n ? ['左', left] : ['右', n - left];
      const title = n < 10 ? `${n} 球有 ${c} 球往${side}邊打` : `10 球有 ${Math.round(c * 10 / n)} 球往${side}邊打`;
      return card('side', title, `${n} 球有記落點`, field(Object.fromEntries(Object.keys(ZONE_PATH).map(k => [k, {v: (z[k] || 0) / m, text: String(z[k] || 0)}]))));
    },
    steady(rows, name) {
      const mine = rows.filter(r => r.name === name); if (!mine.length) return '';
      const g = [...new Set(mine.map(r => r.gameId))].map(id => { const v = mine.filter(r => r.gameId === id); return {id, date: dayOf(v[0].date), opp: v[0].opponent, n: v.length, h: v.filter(r => r.kind === 'h').length}; });
      const w = g.filter(x => x.h).length;
      return card('steady', `${g.length} 場有 ${w} 場打安打`, '一根柱子是一場，數字是安打數', columns(g.map((x, i) => ({h: x.h, top: x.h || '0', tone: x.h ? 'good' : 'quiet', group: i, date: x.date, note: `${x.date} ${x.n} 打席 ${x.h} 安打`})), {tall: 150}),
        table(['日期', '對手', '打席', '安打'], [...g].reverse().map(x => [x.date, x.opp, x.n, x.h])));
    },
    outs(rows, name) {
      const names = {f: '高飛', g: '滾地', k: '三振', x: '其他'}, order = ['f', 'g', 'k', 'x'];
      let per = 10;
      const make = v => { const t = tally(v, outKind), q = perTen(t, order, per); return {t, q, n: Object.values(t).reduce((a, b) => a + b, 0), html: q ? shareBar(order.map((k, i) => ({k, n: q[k], label: names[k], tone: i === 0 ? 'plain' : 'quiet'}))) : ''}; };
      const mine = make(name ? rows.filter(r => r.name === name) : rows); if (!mine.n) return '';
      per = Math.min(10, mine.n); const all = make(rows);
      const top = [...order.slice(0, 3)].sort((a, b) => (mine.t[b] || 0) - (mine.t[a] || 0))[0], tied = order.slice(0, 3).filter(k => mine.t[k] && mine.t[k] === mine.t[top]);
      return card('outs', tied.length > 1 ? `${mine.n} 次出局，${tied.map(k => names[k]).join('、')}各 ${mine.t[top]} 次` : `${mine.n} 次出局，${mine.t[top] || 0} 次是${names[top]}`, mine.n < 10 ? (name ? `全隊也換算成每 ${per} 次出局` : '') : '換算成每 10 次出局', `${name ? `<p class="fc-lab">${esc(name)}</p>` : ''}${mine.html}${name ? `<p class="fc-lab">全隊平均</p>${all.html}` : ''}`,
        table(['', ...order.map(k => names[k])], (name ? [[name, mine], ['全隊', all]] : [['全隊', all]]).map(([l, v]) => [l, ...order.map(k => v.t[k] || 0)])) + '<p>高飛包含高飛犧牲打，滾地包含雙殺，其他是平飛和野手選擇。</p>');
    },
    power(rows, name) {
      const hits = v => tally(v.filter(r => r.kind === 'h'), r => r.result), mine = hits(rows.filter(r => r.name === name)), all = hits(rows);
      const n = Object.values(mine).reduce((a, b) => a + b, 0); if (!n) return '';
      const long = n - (mine['1H'] || 0), lab = {'1H': '一壘', '2H': '二壘', '3H': '三壘', HR: '全壘打'}, ord = Object.keys(lab);
      const per = Math.min(10, n), bar = t => { const q = perTen(t, ord, per); return shareBar(ord.map(k => ({k, n: q[k], label: lab[k], tone: k === '1H' ? 'quiet' : 'good'})), {unit: '支'}); };
      return card('power', long ? `${n} 支安打，${long} 支是長打` : `${n} 支安打都是一壘安打`, n < 10 ? `全隊也換算成每 ${per} 支安打` : '換算成每 10 支安打', `<p class="fc-lab">${esc(name)}</p>${bar(mine)}<p class="fc-lab">全隊平均</p>${bar(all)}`, table(['', ...Object.values(lab)], [[name, mine], ['全隊', all]].map(([l, t]) => [l, ...ord.map(k => t[k] || 0)])) + '<p>二壘安打以上算長打。</p>');
    },
    share(rows) {
      const t = Object.entries(tally(rows.filter(r => r.kind === 'h'), r => r.name)).sort((a, b) => b[1] - a[1]); const n = t.reduce((s, x) => s + x[1], 0); if (!n) return '';
      let k = 0, s = 0; while (k < t.length && s * 2 < n) s += t[k++][1];
      return card('share', `${k} 個人打了全隊一半的安打`, `全隊 ${n} 支`, rankBars(t.map(([name, v], i) => ({label: name, name, value: v, text: `${v} 支`, on: i < k})), {tap: 'data-fc-player'}));
    },
    streaky(rows) {
      const t = [...new Set(rows.map(r => r.name))].map(name => { const v = rows.filter(r => r.name === name), g = new Set(v.map(r => r.gameId)), h = new Set(v.filter(r => r.kind === 'h').map(r => r.gameId)); return {name, g: g.size, h: h.size}; }).filter(x => x.g).sort((a, b) => b.h / b.g - a.h / a.g || b.g - a.g);
      const main = t.filter(x => x.g >= 5), first = (main.length ? main : t)[0], rest = t.filter(x => !main.includes(x)); if (!first) return '';
      return card('streaky', `${first.name} ${first.g} 場有 ${first.h} 場打安打`, '長條越長，越常有安打', rankBars([...main, ...rest].map(x => ({head: main.length && x === rest[0] ? '上場不到 5 場' : '', label: x.name, name: x.name, value: x.h / x.g, text: `${x.h}／${x.g} 場`, on: x === first})), {max: 1, tap: 'data-fc-player', keep: 8}));
    },
    better(rows) {
      const games = [...new Set(rows.map(r => r.game))], cut = games[Math.floor(games.length / 2)]; if (games.length < 2) return '';
      const on = v => v.filter(r => r.kind !== 'o').length;
      const t = [...new Set(rows.map(r => r.name))].map(name => { const v = rows.filter(r => r.name === name), a = v.filter(r => r.game < cut), b = v.filter(r => r.game >= cut); return a.length && b.length ? {name, a, b, d: on(b) / b.length - on(a) / a.length} : null; }).filter(Boolean).sort((x, y) => y.d - x.d);
      const main = t.filter(x => x.a.length >= 5 && x.b.length >= 5); if (!main.length) return '';
      const up = main.filter(x => x.d > 0).length;
      return card('better', `${main.length} 個人裡，${up} 個後半季更常上壘`, '每 10 次上場，上壘幾次', slope(main.map(x => ({label: x.name, from: on(x.a) / x.a.length, to: on(x.b) / x.b.length, text: `${Math.round(on(x.a) * 10 / x.a.length)}→${Math.round(on(x.b) * 10 / x.b.length)}`})), {fromText: '前半季', toText: '後半季'}),
        table(['', '前半季上壘', '後半季上壘'], t.map(x => [x.name, `${on(x.a)}／${x.a.length}`, `${on(x.b)}／${x.b.length}`])) + '<p>次數不多，差一兩次就會看起來差很多。</p>');
    },
    zones(rows) {
      const v = rows.filter(inPlay); if (!v.length) return '';
      const z = Object.fromEntries(Object.keys(ZONE_PATH).map(k => { const a = v.filter(r => ZONE[r.location] === k), h = a.filter(r => r.kind === 'h').length; return [k, {n: a.length, h, r: a.length ? h / a.length : 0}]; }));
      const outN = z.ol.n + z.or.n, outH = z.ol.h + z.or.h, inN = z.il.n + z.ir.n, inH = z.il.h + z.ir.h, m = Math.max(...Object.values(z).map(x => x.r)) || 1;
      return card('zones', outH * inN === inH * outN ? '打到內外野，安打機會一樣' : `打到${outH * inN > inH * outN ? '外' : '內'}野，更容易變成安打`, `外野 ${outN} 球 ${outH} 支安打，內野 ${inN} 球 ${inH} 支`, field(Object.fromEntries(Object.entries(z).map(([k, x]) => [k, {v: x.r / m, text: `${x.h}／${x.n}`}]))), '<p>斜線左邊是安打，右邊是打過去的球數。投手和捕手前面的球沒有分左右，不算在內。</p>');
    },
    slots(rows) {
      const s = {}; rows.forEach(r => { if (r.slot >= 1 && r.slot <= 15) (s[r.slot] = s[r.slot] || []).push(r.kind !== 'o'); });
      const t = Object.entries(s).map(([k, v]) => ({k: +k, n: v.length, r: v.filter(Boolean).length / v.length})); if (!t.length) return '';
      const avg = rows.filter(r => r.kind !== 'o').length / rows.length, best = [...t].filter(x => x.n >= 10).sort((a, b) => b.r - a.r).slice(0, 2).map(x => x.k).sort((a, b) => a - b);
      return card('slots', best.length ? `第 ${best.join('、')} 棒最常上壘` : '每一棒的上壘率', `有逐打席紀錄的 ${rows.length} 個打席，白色高過平均`, rankBars(t.map(x => ({label: `第 ${x.k} 棒`, sub: `${x.n} 打席`, value: x.r, text: rate3(x.r), on: x.r >= avg})), {avg, avgText: `平均 ${rate3(avg)}`}),
        table(['', '上壘', '打席'], t.map(x => [`第 ${x.k} 棒`, Math.round(x.r * x.n), x.n])));
    },
    night(rows, gameId) {
      const v = rows.filter(r => r.gameId === gameId), rest = rows.filter(r => r.gameId !== gameId); if (!v.length || !rest.length) return '';
      const per = Math.min(10, v.length, rest.length), a = tenBar(v, undefined, undefined, per), b = tenBar(rest, undefined, undefined, per), on = t => rate3(t.filter(r => r.kind !== 'o').length / t.length);
      return card('night', `這場上壘率 ${on(v)}，平常 ${on(rest)}`, `換算成每 ${per} 次上場`, `<p class="fc-lab">這場</p>${a.html}<p class="fc-lab">其他比賽</p>${b.html}`);
    },
    // What this game set: more than every earlier game, never a tie. team = [{label, unit, now, before: [earlier games]}];
    // earlier(name) = hits per game on earlier days, including games kept only as totals.
    news(rows, gameId, team = [], earlier = () => []) {
      const at = rows.findIndex(r => r.gameId === gameId); if (at < 0 && !team.length) return '';
      const out = team.filter(t => t.before.length && t.now > Math.max(...t.before)).map(t => ({who: `全隊${t.label}`, now: t.now, old: Math.max(...t.before), unit: t.unit}));
      const mine = rows.filter(r => r.gameId === gameId), past = at < 0 ? [] : rows.slice(0, at);
      [...new Set(mine.map(r => r.name))].forEach(name => {
        const hits = v => v.filter(r => r.kind === 'h').length, old = past.filter(r => r.name === name), games = [...new Set(old.map(r => r.gameId))];
        const now = hits(mine.filter(r => r.name === name)), days = earlier(name), top = Math.max(0, ...days, ...games.map(id => hits(old.filter(r => r.gameId === id))));
        if (Math.max(games.length, days.length) >= 2 && now >= 2 && now > top) out.push({who: name, name, now, old: top, unit: '支安打'});
      });
      if (!out.length) return '';
      return card('news', `這場寫下 ${out.length} 項新高`, '和以前有紀錄的每一場比', `<ul class="fc-news">${out.map(o => `<li>${o.name ? `<button type="button" class="fc-who" data-fc-player="${esc(o.name)}">${esc(o.who)}</button>` : `<span>${esc(o.who)}</span>`}<b>${o.now} ${o.unit}</b><i>原本 ${o.old}</i></li>`).join('')}</ul>`);
    },
    boxscore(rows, gameId) {
      const v = rows.filter(r => r.gameId === gameId); if (!v.length) return '';
      const who = [...new Set(v.map(r => `${r.slot}|${r.name}`))].map(k => { const [slot, name] = k.split('|'); return {slot: +slot, name, v: v.filter(r => r.name === name && r.slot === +slot)}; }).sort((a, b) => a.slot - b.slot);
      const hits = x => x.v.filter(r => r.kind === 'h').length, m = Math.max(...who.map(hits)), best = who.filter(x => hits(x) === m), turns = Math.max(...who.map(x => x.v.length));
      return card('boxscore', m ? (best.length <= 2 ? `${best.map(x => x.name).join('、')} ${m} 安打，全場最多` : `${best.length} 個人各打 ${m} 安打`) : '這場沒有安打', `${dayOf(v[0].date)} vs ${v[0].opponent}`,
        `<div class="fc-box" style="--turns:${turns}"><div class="fc-boxhead"><span></span>${Array.from({length: turns}, (_, i) => `<i>第 ${i + 1} 次</i>`).join('')}</div>${who.map(x => `<div><span>${esc(x.name)}</span>${x.v.map(r => `<i class="is-${r.kind}">${RESULT_WORD[r.result] || '出局'}</i>`).join('')}</div>`).join('')}</div>`);
    },
    // Extra-base hits are their own part: two players can be one hit apart and still be far apart in what the hits are worth
    // (PO-381). The title says what the better one has more of (a part that only rounds apart, 4.7% against 4.9%, is not named); when no part differs by a whole trip it gives both on-base rates.
    versus(rows, a, b) {
      const kind = r => (BASES[r.result] > 1 ? 'x' : trip(r)), order = ['x', 'h', 'w', 'e', 'o'];
      const names = {x: ['長打', 'good'], h: ['一壘安打', 'plain'], w: ['保送', 'plain'], e: ['失誤', 'plain'], o: ['出局', 'quiet']};
      const side = name => { const v = rows.filter(r => r.name === name), t = tally(v, kind); if (!v.length) return null;
        return {name, t, n: v.length, on: v.filter(r => r.kind !== 'o').length / v.length, bases: v.reduce((t, r) => t + (BASES[r.result] || (r.kind === 'w' ? 1 : 0)), 0) / v.length}; };
      const A = side(a), B = side(b); if (!A || !B) return '';
      const [hi, lo] = B.bases > A.bases ? [B, A] : [A, B], per = Math.min(10, A.n, B.n); [A, B].forEach(p => { p.q = perTen(p.t, order, per); });
      const more = per < 4 ? [] : [['x', '支'], ['h', '支'], ['w', '次']].filter(([k]) => hi.q[k] > lo.q[k] && (hi.t[k] || 0) * per / hi.n - (lo.t[k] || 0) * per / lo.n >= 0.5).map(([k, unit]) => `${hi.q[k] - lo.q[k]} ${unit}${names[k][0]}`);
      const bar = p => `<p class="fc-lab">${esc(p.name)}（${p.n} 打席）</p>${shareBar(order.map(k => ({k, n: p.q[k], label: names[k][0], tone: names[k][1]})))}`;
      return card('versus', more.length ? `每 ${per} 次上場，${hi.name}多 ${more.join('、')}` : `上壘率：${A.name} ${rate3(A.on)}，${B.name} ${rate3(B.on)}`, `換算成每 ${per} 次上場`, bar(A) + bar(B));
    }
  };

  // ---- pitching: defence events ----
  const FACED = new Set(['HIT', 'BB', 'K', '界外K', 'FO', 'GO', 'DP', 'LO', 'E']);
  function pitchRows(games, {ourBat = () => false} = {}) {
    const rows = [];
    [...games].sort(byPlay).forEach(g => (g.innings || []).filter(inn => !ourBat(g, inn)).forEach(inn => (inn.defensiveEvents || []).forEach(e => {
      if (e && e.pitcher && FACED.has(e.type)) rows.push({gameId: g.id, date: g.date, opponent: g.opponent, name: e.pitcher, type: e.type, kind: e.type === 'HIT' ? 'h' : e.type === 'BB' ? 'w' : 'o'});
    })));
    return rows;
  }
  const PT = {h: ['被安打', 'quiet'], w: ['保送', 'plain'], o: ['出局', 'good']};
  const pitching = {
    ten(rows, name) {
      const mine = rows.filter(r => r.name === name); if (!mine.length) return '';
      const per = Math.min(10, mine.length), a = tenBar(mine, ['o', 'w', 'h'], PT, per), b = tenBar(rows, ['o', 'w', 'h'], PT, per);
      return card('pit-ten', `${per} 個打者，解決 ${a.q.o} 個`, `面對 ${mine.length} 人，換算成每 ${per} 個打者`, `<p class="fc-lab">${esc(name)}</p>${a.html}<p class="fc-lab">全隊投手</p>${b.html}`);
    },
    // Two pitchers, the same ten batters each (WO-58). The title names who gets more of them out; when they only round apart, the shares.
    versus(rows, a, b) {
      const side = name => { const v = rows.filter(r => r.name === name), t = tally(v, r => r.kind); return v.length ? {name, t, n: v.length, out: (t.o || 0) / v.length} : null; };
      const A = side(a), B = side(b); if (!A || !B) return '';
      const per = Math.min(10, A.n, B.n), [hi, lo] = B.out > A.out ? [B, A] : [A, B], pct = p => `${Math.round(p.out * 100)}%`;
      [A, B].forEach(p => { p.q = perTen(p.t, ['o', 'w', 'h'], per); });
      const more = hi.q.o - lo.q.o, bar = p => `<p class="fc-lab">${esc(p.name)}（面對 ${p.n} 人）</p>${shareBar(['o', 'w', 'h'].map(k => ({k, n: p.q[k], label: PT[k][0], tone: PT[k][1]})), {unit: '人'})}`;
      return card('pit-versus', more > 0 && (hi.out - lo.out) * per >= 0.5 ? `每 ${per} 個打者，${hi.name}多解決 ${more} 個` : more === 0 ? `每 ${per} 個打者，兩人都解決 ${hi.q.o} 個` : `解決打者 ${pct(A)} 比 ${pct(B)}`, `換算成每 ${per} 個打者`, bar(A) + bar(B));
    },
    outs(rows, a, b) {
      const f = r => r.kind !== 'o' ? null : STRIKEOUT.has(r.type) ? 'k' : r.type === 'FO' ? 'f' : r.type === 'LO' ? 'l' : 'g', names = {f: '高飛', g: '滾地', k: '三振', l: '平飛'}, ord = ['f', 'g', 'k', 'l'];
      const side = name => { const t = tally(rows.filter(r => r.name === name), f), n = Object.values(t).reduce((x, y) => x + y, 0), top = [...ord].sort((x, y) => (t[y] || 0) - (t[x] || 0))[0]; return n ? {name, t, n, top, most: t[top] / n > 0.5} : null; };
      const A = side(a), B = side(b); if (!A || !B) return '';
      const way = p => `${p.most ? '多半' : '最常'}靠${names[p.top]}`;
      const bar = p => `<p class="fc-lab">${esc(p.name)}（解決 ${p.n} 人）</p>${shareBar(ord.map(k => ({k, n: p.t[k] || 0, label: names[k], tone: k === p.top ? 'good' : 'quiet'})), {unit: '人'})}`;
      return card('pit-outs', way(A) === way(B) ? `兩人都${way(A)}解決打者` : `${A.name}${way(A)}，${B.name}${way(B)}`, '怎麼讓打者出局', bar(A) + bar(B));
    },
    how(rows, name) {
      const f = r => r.kind !== 'o' ? null : STRIKEOUT.has(r.type) ? 'k' : r.type === 'FO' ? 'f' : r.type === 'LO' ? 'l' : 'g', names = {f: '高飛', g: '滾地', k: '三振', l: '平飛'}, ord = ['f', 'g', 'k', 'l'];
      const t = tally(rows.filter(r => r.name === name), f), n = Object.values(t).reduce((a, b) => a + b, 0); if (!n) return '';
      const top = [...ord].sort((a, b) => (t[b] || 0) - (t[a] || 0))[0];
      return card('pit-how', `解決 ${n} 人，${t[top]} 個是${names[top]}`, '怎麼讓打者出局', shareBar(ord.map(k => ({k, n: t[k] || 0, label: names[k], tone: k === top ? 'good' : 'quiet'})), {unit: '人'}));
    },
    walks(rows, name) {
      const mine = rows.filter(r => r.name === name); if (!mine.length) return '';
      const g = [...new Set(mine.map(r => r.gameId))].map(id => { const v = mine.filter(r => r.gameId === id); return {date: dayOf(v[0].date), opp: v[0].opponent, n: v.length, w: v.filter(r => r.kind === 'w').length}; }), last = g[g.length - 1];
      return card('pit-walks', `最近一場面對 ${last.n} 人，保送 ${last.w} 個`, '一根柱子是一場，數字是保送數', columns(g.map((x, i) => ({h: x.w, top: x.w, tone: x.w ? 'plain' : 'quiet', group: i, date: x.date, note: `${x.date} 面對 ${x.n} 人保送 ${x.w} 個`})), {tall: 150}),
        table(['日期', '對手', '面對', '保送'], [...g].reverse().map(x => [x.date, x.opp, `${x.n} 人`, x.w])));
    },
    control(rows) {
      const t = [...new Set(rows.map(r => r.name))].map(name => { const v = rows.filter(r => r.name === name); return {name, n: v.length, w: v.filter(r => r.kind === 'w').length}; }).sort((a, b) => a.w / a.n - b.w / b.n || b.n - a.n), main = t.filter(x => x.n >= 20), rest = t.filter(x => x.n < 20), first = (main.length ? main : t)[0]; if (!first) return '';
      return card('pit-control', `${first.name}面對 ${first.n} 人，只保送 ${first.w} 個`, '長條越短越好', rankBars([...main, ...rest].map(x => ({head: main.length && x === rest[0] ? '面對不到 20 人' : '', label: x.name, name: x.name, value: x.w / x.n, text: `${x.w}／${x.n} 人`, on: x === first})), {tap: 'data-fc-pitcher'}));
    }
  };
  root.FLCharts = {plateRows, pitchRows, perTen, charts, pitching, marks: {shareBar, rankBars, columns, field, slope, card, table}, ZONE, inPlay};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FLCharts;
})(typeof window !== 'undefined' ? window : globalThis);

// ---- where each chart goes. Hosts are added beside what is already on the page; nothing is taken away (PO-345). ----
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.siteHooks) return;
  const K = window.FLCharts, C = K.charts, P = K.pitching;
  /* global getAnalysisAgg, allGames, dataVersion, includeChien, selectedPlayerName, selectedPitcherName, comparePlayerAName, comparePlayerBName, isInningOurBat, isGuestPlayerName, isStatsExcludedGame, isGameInDateRange, isSimulatedGame, isSprayChartArchived, isRunnerOutPlay, isGameScoreRecorded */
  const ourBat = (g, inn) => isInningOurBat(g.ourRole, inn.topBottom);
  const counted = g => g && !isSimulatedGame(g) && !g.excludedFromLogs && !isStatsExcludedGame(g) && isGameInDateRange(g);
  const skip = name => isGuestPlayerName(name) || (!includeChien && name === '簡承均'); // the same switch as the analysis pages
  // Archived spots were estimated: the trip counts, where the ball went does not.
  const usable = g => ({...g, innings: (g.innings || []).map(inn => ({...inn, plateAppearances: (inn.plateAppearances || []).filter(pa => pa && !isRunnerOutPlay(pa)).map(pa => isSprayChartArchived(g) ? {...pa, location: null} : pa)}))});
  let memo = {key: null};
  function rows() {
    const at = id => document.getElementById(id)?.value || '', games = window.allGames || allGames;
    const key = [dataVersion, games.length, at('filterStartDate'), at('filterEndDate'), includeChien].join('|');
    if (memo.key !== key) {
      const use = games.filter(counted).map(usable);
      memo = {key, bat: K.plateRows(use, {ourBat, skip}), pit: K.pitchRows(use, {ourBat}).filter(r => !isGuestPlayerName(r.name)), n: use.filter(g => g.innings.some(i => i.plateAppearances.length)).length};
    }
    return memo;
  }
  // Charts that only need totals use the same season totals as the numbers on the page (older games have no play-by-play).
  const season = () => (getAnalysisAgg().players || []).flatMap(p => {
    const n = v => Math.max(0, Number(v) || 0), row = (k, result, kind) => Array.from({length: k}, () => ({name: p.name, result, kind}));
    const long = n(p.h2) + n(p.h3) + n(p.hr), h = n(p.h);
    const e = rows().bat.filter(r => r.name === p.name && r.result === 'E').length; // the totals file it under outs; the play-by-play knows better
    return [...row(h - long, '1H', 'h'), ...row(n(p.h2), '2H', 'h'), ...row(n(p.h3), '3H', 'h'), ...row(n(p.hr), 'HR', 'h'), ...row(n(p.bb), 'BB', 'w'), ...row(e, 'E', 'o'), ...row(n(p.pa) - h - n(p.bb) - e, '', 'o')];
  });
  // A host is made once; an empty one is hidden, so no empty frame is left.
  function host(id, place) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; el.className = 'fc-host'; if (place(el) === false || !el.isConnected) return null; }
    return el;
  }
  function paint(id, place, cards, note) {
    const el = host(id, place); if (!el) return;
    const html = cards.filter(Boolean).join('');
    if (el.dataset.sig === html) return;
    el.dataset.sig = html; el.hidden = !html; el.dataset.n = cards.filter(Boolean).length;
    el.innerHTML = html && note ? `${html}<p class="fc-from">${note}</p>` : html;
  }
  const $ = id => document.getElementById(id), after = ref => el => ref ? ref.after(el) : false, before = ref => el => ref ? ref.before(el) : false;
  const from = d => `只算有逐次紀錄的 ${d.n} 場。`;
  const draw = {
    Profile() {
      const d = rows(), me = selectedPlayerName;
      paint('fcAbility', after($('uaCore')?.closest('.rad-top')), [C.ten(season(), me), C.power(season(), me)]);
      paint('fcForm', after($('insightGameLogSection')?.firstElementChild), [C.recent(d.bat, me), C.steady(d.bat, me)], from(d));
      paint('fcOuts', before($('diagnosticsContent')), [C.outs(d.bat, me)], from(d));
      paint('fcSide', before($('profileSprayPointsContainer')?.closest('.grid')), [C.side(d.bat, me)], from(d));
    },
    Analytics() {
      const d = rows(), grid = $('teamHitMixCard')?.parentElement;
      paint('fcTeam', el => grid ? grid.append(el) : false, [C.streaky(d.bat), C.outs(d.bat)], from(d));
      paint('fcTrend', after($('insightTeamGameLogSection')?.firstElementChild), [C.better(d.bat)]);
      paint('fcZones', before($('teamSpatialShiftAdvisoryCard')?.closest('.grid')), [C.zones(d.bat)]);
    },
    Lineup() { paint('fcSlots', after($('customLineupPickersContainer')), [C.slots(rows().bat)]); },
    Compare() {
      const at = n => getAnalysisAgg().players.find(p => p.name === n);
      paint('fcBalls', before($('compareSprayTacticalSummary')), [C.balls(at(comparePlayerAName), at(comparePlayerBName))]);
      paint('fcVersus', el => { const side = document.querySelector('#panelCompare .rad-side'); if (!side) return false; side.append(el); }, [C.versus(season(), comparePlayerAName, comparePlayerBName)]);
    },
    Pitching() {
      const d = rows();
      paint('fcPitcher', before($('pitcherWalkGamesCard')), [P.ten(d.pit, selectedPitcherName)]);
      const side = document.querySelector('#pitcherCompare .rad-side');
      if (side && side.dataset.a) paint('fcPitchPair', el => { side.append(el); }, [P.versus(d.pit, side.dataset.a, side.dataset.b), P.outs(d.pit, side.dataset.a, side.dataset.b)]);
    }
  };
  const run = page => { const f = draw[page || document.body.dataset.page]; if (f) f(); };
  const soon = page => requestAnimationFrame(() => { try { run(page); } catch (error) { console.error('[ui-charts]', error); } });
  window.flPitchPair = () => soon('Pitching'); // two other pitchers were picked (app-pitching.js)
  const hook = (name, page) => window.siteHooks.after(name, 'ui-charts', () => soon(page));
  hook('renderAll'); hook('switchMainTab'); hook('renderPlayerProfile', 'Profile'); hook('renderComparison', 'Compare'); hook('renderLineupAnalysis', 'Lineup');
  // 投手: picking another pitcher redraws this function only.
  if (typeof window.renderPitchingStudio === 'function') {
    const base = window.renderPitchingStudio;
    window.siteHooks.replace('renderPitchingStudio', 'ui-charts', function (...args) { const out = base.apply(this, args); soon('Pitching'); return out; });
  }
  document.addEventListener('click', event => {
    const b = event.target.closest('[data-fc-player], [data-fc-pitcher]'); if (!b || !window.wo20) return;
    if (b.dataset.fcPitcher) window.wo20.openPitcher(b.dataset.fcPitcher); else window.wo20.openPlayer(b.dataset.fcPlayer);
  });
  // 覆盤 asks for its own cards while it writes a panel (review-core.js); one game, everyone who batted.
  window.FLCharts.live = {rows, season}; // the numbers check compares these with the page
  window.flReviewCharts = (game, tab) => {
    const all = (window.allGames || allGames).filter(g => g && !isSimulatedGame(g)).map(usable), bat = K.plateRows(all, {ourBat});
    const order = [...all].sort(StatsCore.compareGames);
    const i = order.findIndex(g => g.id === game.id), done = order.slice(0, Math.max(0, i)).filter(g => (g.innings || []).some(n => (n.plateAppearances || []).length));
    const hits = g => bat.filter(r => r.gameId === g.id && r.kind === 'h').length, hr = g => bat.filter(r => r.gameId === g.id && r.result === 'HR').length;
    const scored = g => isGameScoreRecorded(g), us = g => Number(g.finalScore.us);
    const team = i < 0 ? [] : [{label: '單場安打', unit: '支', now: hits(order[i]), before: done.map(hits)}, {label: '單場全壘打', unit: '支', now: hr(order[i]), before: done.map(hr)},
      ...(scored(order[i]) ? [{label: '單場得分', unit: '分', now: us(order[i]), before: done.filter(scored).map(us)}] : [])];
    const earlier = name => { const rec = window.teamRecords && !isGuestPlayerName(name) ? window.teamRecords.playerRecord(name) : null; return rec ? rec.single.filter(g => String(g.date) < String(game.date) && g.stats.pa).map(g => Number(g.stats.h) || 0) : []; };
    const html = tab === 'summary' ? C.news(bat, game.id, team, earlier) + C.night(bat, game.id) : tab === 'batters' ? C.boxscore(bat, game.id) : '';
    return html ? `<div class="fc-host" data-n="${(html.match(/data-chart="/g) || [1]).length}">${html}</div>` : '';
  };
  soon();
})();
