/* Read-only insight layer: game logs, small-sample notes and post-game images.
   It reuses the site's own aggregation, never writes game data and never calls cloud APIs. */
(() => {
  'use strict';
  // Rate stats below this many PA swing heavily; about six or seven games for this team.
  // WO-23 item 6. PO-123a's smallSample flag (20-39 PA) is data only here; WO-28 decides how the page shows it.
  const SAMPLE_PA = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.smallSamplePa : 20;
  const RECENT_GAMES = 5;
  // A stored score may be text ("10"): compare and add it as a number, and let nothing else reach the page (V-40).
  const scoreOf = game => ({us: Number(game?.finalScore?.us) || 0, opp: Number(game?.finalScore?.opp) || 0});
  const TEAM_NAME = '淡江航太系壘';
  // Team badge for the post-game image; loaded once, and the image is drawn without it if it fails.
  const LOGO = typeof Image === 'function' ? new Image() : null;
  const logoReady = LOGO ? new Promise(resolve => { LOGO.onload = LOGO.onerror = resolve; LOGO.src = 'assets/logo-256.webp'; }) : Promise.resolve();
  const logoLoaded = () => !!(LOGO && LOGO.complete && LOGO.naturalWidth > 0);

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const rate = value => (Number.isFinite(value) ? value.toFixed(3).replace(/^0\./, '.') : '無資料'); // no at-bat has no rate, it is not .000
  const gameLabel = tag => String(tag || '').replace(/^場記賽事:\s*/, '') || '手動紀錄';
  const statsFor = logs => getAggregatedStats(logs).players[0];
  const once = fn => (typeof statsOnce === 'function' ? statsOnce(fn) : fn()); // WO-47: one read of the whole-team values per call

  // WO-28 G3 (D-03, NUMBER_INVENTORY 79): the under-20 note uses the ability card's words (PO-367: the plate appearances, never 還沒排).
  // The 20-39 PA hint 「n 打席」 is written once, on the ability card (app-stats.js), not again here.
  function sampleNoteHtml(name, pa) {
    return `<div class="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
      <span aria-hidden="true">⚠️</span>
      <span data-sample-note-text><b>${esc(name)}</b> 只有 ${pa} 打席，一兩場就會讓數字大起大落</span>
    </div>`;
  }

  // ---------- 1. Player game log and recent form ----------
  // Scorebook logs carry their game id (field or id prefix), so two games on one day stay apart.
  const gameIdOf = log => log.gameId || (String(log.id || '').match(/^log_(?:game|auto)_(.+)_[^_]+$/) || [])[1] || '';
  // Manual season totals such as "114年度總數據" are not single games.
  const isSummaryTag = tag => /總數據|彙總|總計|總結/.test(String(tag || ''));
  // WO-25 item 8 (B04): same-day games follow the first recorded event time (StatsCore.gameStartMs: play_<ms> / def_<ms>
  // ids, used only when they fall on the game's own date); without it the old id order stays. One order for the game
  // log, form, streaks, comparisons, attendance and the game records.
  // WO-31 R-S04: the cache keeps the game object it read; a reloaded or edited game (a new object) is read again.
  const startCache = new Map();
  function gameStartOf(key) {
    const g = (typeof allGames !== 'undefined' ? allGames : []).find(x => x.id === key);
    const hit = startCache.get(key);
    if (hit && hit.g === g) return hit.v;
    const v = g && typeof StatsCore !== 'undefined' && StatsCore.gameStartMs ? StatsCore.gameStartMs(g) : null;
    startCache.set(key, {g, v});
    return v;
  }
  function byGameOrder(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const sa = gameStartOf(a.key), sb = gameStartOf(b.key);
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    return String(a.key).localeCompare(String(b.key));
  }

  // Two games on one day read 「第 1 場」「第 2 場」 wherever a game is named by its date; a day with one game says nothing.
  function dayNumber(game) {
    if (!game || !game.date || typeof allGames === 'undefined') return '';
    const day = (allGames || []).filter(g => g && g.date === game.date).map(g => ({date: g.date, key: g.id})).sort(byGameOrder);
    const at = day.findIndex(g => String(g.key) === String(game.id));
    return day.length > 1 && at >= 0 ? `第 ${at + 1} 場` : '';
  }

  // WO-48 (R61): the totals up to each game, worked out when a screen reads them. Most screens read the last game only: that is
  // one total, where working out all of them made the work grow with the square of the number of games. A screen that reads
  // another game (a trend line, the table) wants them all: they are worked out together, on one read of the whole-team values.
  const totalsTo = (rows, stats) => { const ends = [], got = [], one = i => { if (got[i] === undefined) got[i] = ends[i] ? stats(rows.slice(0, ends[i])) : null; };
    return () => { const i = ends.push(rows.length) - 1; return () => { if (got[i] === undefined) once(() => (i === ends.length - 1 ? one(i) : ends.forEach((_, k) => one(k)))); return got[i]; }; }; };
  function playerGames(name, logs = getFilteredLogs()) {
    const groups = new Map();
    for (const log of logs) {
      if (log.name !== name) continue;
      const key = gameIdOf(log) || `${log.date}|${log.tag || ''}`;
      if (!groups.has(key)) groups.set(key, {key, date: log.date, tag: log.tag, summary: isSummaryTag(log.tag), logs: []});
      groups.get(key).logs.push(log);
    }
    const games = [...groups.values()]
      .filter(g => g.logs.some(l => Number(l.pa) > 0)) // registration entries have no plate appearances
      .sort(byGameOrder);
    // WO-25 item 5b: the cumulative line runs over single games only (a season summary row such as 114年度總數據 is not
    // a game), the same rows as form().base and the sparkline, so the table, the line and 近況 end on one value.
    // careerToDate keeps every row (season summaries included) for the career records (team-records.js); toDate is null
    // until the first single game (a summary row before any game has no single-game running line).
    const running = [], all = [], season = totalsTo(running, statsFor), lifetime = totalsTo(all, statsFor);
    return once(() => games.map(game => {
      if (!game.summary) running.push(...game.logs);
      all.push(...game.logs);
      const single = season(), career = lifetime();
      return {...game, stats: statsFor(game.logs), get toDate() { return single(); }, get careerToDate() { return career(); }};
    }));
  }

  // ---------- 1b. Streaks, single-game highs and career milestones ----------
  const HIT_MILESTONES = [10, 25, 50, 75, 100, 150, 200, 300];
  const totalBases = s => s.h + s.h2 + 2 * s.h3 + 3 * s.hr;

  // Streaks over single games in order. A game with no at-bat (only walks or sacrifice flies) neither
  // extends nor breaks a hitting streak; any game with a plate appearance counts for the on-base streak.
  function streaks(games) {
    const run = {hit: 0, onBase: 0}, best = {hit: 0, onBase: 0};
    for (const g of games) {
      if (g.summary) continue;
      const s = g.stats;
      if (s.ab > 0) run.hit = s.h > 0 ? run.hit + 1 : 0;
      if (s.pa > 0) run.onBase = s.h + s.bb > 0 ? run.onBase + 1 : 0;
      best.hit = Math.max(best.hit, run.hit);
      best.onBase = Math.max(best.onBase, run.onBase);
    }
    return {hit: run.hit, onBase: run.onBase, bestHit: best.hit, bestOnBase: best.onBase};
  }

  function singleGameHighs(games) {
    const single = games.filter(g => !g.summary);
    const top = (key, value) => {
      let bestGame = null;
      for (const g of single) if (value(g.stats) > 0 && (!bestGame || value(g.stats) > value(bestGame.stats))) bestGame = g;
      return bestGame ? {key, value: value(bestGame.stats), date: bestGame.date, tag: bestGame.tag} : null;
    };
    return [top('安打', s => s.h), top('全壘打', s => s.hr), top('壘打數', totalBases), top('保送', s => s.bb)].filter(Boolean);
  }

  // Career milestones reached in single games: every home run number and hit totals at fixed marks.
  // Season summaries count toward the totals but are not games where a milestone happened.
  function milestones(careerGames) {
    const out = [];
    let hr = 0, h = 0;
    for (const g of careerGames) {
      const s = g.stats;
      if (!g.summary) {
        for (let n = hr + 1; n <= hr + s.hr; n++) out.push({key: g.key, date: g.date, tag: g.tag, kind: 'hr', n, text: n === 1 ? '生涯首支全壘打' : `生涯第 ${n} 支全壘打`});
        for (const mark of HIT_MILESTONES) if (h < mark && h + s.h >= mark) out.push({key: g.key, date: g.date, tag: g.tag, kind: 'h', n: mark, text: `生涯第 ${mark} 支安打`});
      }
      hr += s.hr;
      h += s.h;
    }
    return out;
  }

  const careerGamesOf = name => playerGames(name, typeof allLogs !== 'undefined' ? allLogs : []);
  // WO-28 G3 fix1 (LAYMAN_R1 §6-8): the empty list said 「尚未達成」 while the career total was past 10 hits (hits from a
  // season summary row are not a single game where a milestone happened). Display only: say so and name the next mark.
  function milestoneEmptyText(career) {
    const h = career.reduce((t, g) => t + (Number(g.stats.h) || 0), 0);
    const hr = career.reduce((t, g) => t + (Number(g.stats.hr) || 0), 0);
    const next = HIT_MILESTONES.find(m => m > h);
    const fromSummary = career.some(g => g.summary);
    // WO-28 G3 fix2 (LAYMAN_R2 §6-8): the fix1 sentence read as 「很繞」; short form, the summary caveat only when it matters.
    const nextText = [next ? `第 ${next} 支安打（目前 ${h} 支）` : '', hr === 0 ? '首支全壘打' : ''].filter(Boolean).join('或');
    return `還沒有里程碑。${nextText ? `下一個：${nextText}。` : ''}${fromSummary && h >= HIT_MILESTONES[0] ? '年度彙總的安打沒有日期，不算里程碑。' : ''}`;
  }

  function recordsHtml(name, games) {
    const single = games.filter(g => !g.summary);
    if (!single.length) return '';
    const st = streaks(games);
    const highs = singleGameHighs(games);
    const career = careerGamesOf(name);
    const marks = milestones(career).slice(-6).reverse();
    const streakCell = (label, now, best) => `<li class="flex justify-between gap-2"><span class="text-slate-300">${label}</span><span class="font-mono"><b class="text-white">${now}</b> 場 <span class="text-slate-500">最長 ${best} 場</span></span></li>`;
    return `<div class="grid grid-cols-1 md:grid-cols-3 gap-3" data-records>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2">
        <div class="text-[11px] text-slate-400">現在連續幾場</div>
        <ul class="text-xs space-y-1" data-streaks>${streakCell('連續安打', st.hit, st.bestHit)}${streakCell('連續有上壘的場數', st.onBase, st.bestOnBase)}</ul>
      </div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
        <div class="text-[11px] text-slate-400 mb-1">本期單場最佳</div>
        ${highs.length ? `<ul class="text-xs space-y-1">${highs.map(x => `<li class="flex justify-between gap-2"><span class="text-slate-300">${x.key}</span><span class="font-mono"><b class="text-white">${x.value}</b> <span class="text-slate-500">${esc(x.date)}</span></span></li>`).join('')}</ul>` : '<div class="text-xs text-slate-500">尚無</div>'}
      </div>
      <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
        <div class="text-[11px] text-slate-400 mb-1">生涯里程碑（全部紀錄）</div>
        ${marks.length ? `<ul class="text-xs space-y-1">${marks.map(m => `<li class="flex justify-between gap-2"><span class="${m.kind === 'hr' ? 'text-amber-300' : 'text-emerald-300'}">${esc(m.text)}</span><span class="font-mono text-slate-500">${esc(m.date)}</span></li>`).join('')}</ul>` : `<div class="text-xs text-slate-500" data-milestone-empty>${esc(milestoneEmptyText(career))}</div>`}
      </div>
    </div>`;
  }

  function sparkline(games) {
    if (games.length < 2) return '';
    // Cumulative over single games only, so a season summary row does not flatten the line.
    // WO-25 item 5b: the same running total as playerGames().toDate (single games only).
    const values = games.filter(g => !g.summary).map(g => (g.toDate ? g.toDate.ops : null)).filter(Number.isFinite);
    if (values.length < 2) return '';
    // WO-20 圖表段 DVZ-08/09/81/92 (PO-274): one neutral line, the last point larger with its value written beside it,
    // the first value at the start, and the spoken label carries both. The running total itself is unchanged (R6).
    const max = Math.max(1, ...values);
    const step = 270 / (values.length - 1);
    const X = i => (i * step).toFixed(1), Y = v => (56 - (v / max) * 48).toFixed(1);
    const points = values.map((v, i) => `${X(i)},${Y(v)}`).join(' ');
    const last = values.length - 1;
    return `<svg viewBox="-4 0 324 60" class="w-full h-16" role="img" aria-label="累計整體攻擊走勢：${values.length} 場，從 ${rate(values[0])} 到 ${rate(values[last])}">
      <polyline points="${points}" fill="none" stroke="var(--fl-d-neutral, #c9d1dc)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${values.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="${i === last ? 4 : 2.2}" fill="var(--fl-d-neutral, #c9d1dc)"><title>第 ${i + 1} 場後 ${rate(v)}</title></circle>`).join('')}
      <text x="${(last * step + 7).toFixed(1)}" y="${(Number(Y(values[last])) + 4).toFixed(1)}" font-size="11" font-weight="700" fill="var(--fl-ink, #e8ebf0)">${rate(values[last])}</text>
    </svg>`;
  }

  // WO-28 item 5 (B18, B09, PO-127a; RECENT_FORM_BACKTEST option 甲): the recent card always shows the real numbers
  // first, then how much the on-base rate moved, however few the games (PO-383). `separated` (the ranges do not overlap and
  // the window has 15 PA) stays in the data.
  const FORM_MIN_PA = 15;
  const onBaseRange = s => (s && s.pa > 0 && typeof StatsCore !== 'undefined' && StatsCore.wilson
    ? StatsCore.wilson((Number(s.h) || 0) + (Number(s.bb) || 0), s.pa, 0.95) : null);
  function rangesApart(a, b) {
    const x = onBaseRange(a), y = onBaseRange(b);
    return !!(x && y && (x[1] < y[0] || y[1] < x[0]));
  }
  function formCompare(recent, base, n = RECENT_GAMES) {
    if (!recent || !base || !(recent.pa > 0)) return {separated: false, text: `近 ${n} 場還沒有打席`};
    const d = (Number(recent.obp) || 0) - (Number(base.obp) || 0), same = rate(Math.abs(d)) === rate(0);
    return {separated: recent.pa >= FORM_MIN_PA && rangesApart(recent, base), diff: d, text: same ? `近 ${n} 場上壘率和之前一樣` : `近 ${n} 場上壘率比之前${d > 0 ? '高' : '低'} ${rate(Math.abs(d))}`};
  }
  // WO-31 G2 (R-M09 wording): the longer 「之前的比賽上壘率 .500」 split as 「上壘／率」 on a tablet; 「之前的比賽上壘率 …」 stays on one line.
  const keepLastRate = t => { const i = t.lastIndexOf('之前的比賽上壘率') >= 0 ? t.lastIndexOf('之前的比賽上壘率') : t.lastIndexOf('上壘率'); return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<span class="whitespace-nowrap">${esc(t.slice(i))}</span>`; };
  const formNumbersText = (recent, base, n) => `近 ${n} 場：${recent.ab} 打數 ${recent.h} 安打、上壘 ${(Number(recent.h) || 0) + (Number(recent.bb) || 0)} 次（上壘率 ${rate(recent.obp)}）；之前的比賽上壘率 ${base ? rate(base.obp) : '無資料'}`;
  const verdictHtml = (c, cls = '') => `<span class="${cls} text-sky-300 font-bold" style="white-space:normal" data-form-verdict>${esc(c.text)}</span>`;
  const formMore = (html, title = '細節') => `<details class="fl-form-more"><summary>${title}</summary><div>${html}</div></details>`;
  // B09: who the recent games were against (game record field `opponent`, else the scorebook tag 「賽事 vs 對手」) and
  // any rule change the data keeps (only the DH switch is recorded).
  function opponentOf(g) {
    const rec = (typeof allGames !== 'undefined' ? allGames : []).find(x => x.id === g.key);
    if (rec && rec.opponent) return String(rec.opponent);
    const m = String(g.tag || '').match(/vs\.?\s*(.+)$/i);
    return m ? m[1].trim() : '';
  }
  function recentContextText(played) {
    const games = played.slice(-RECENT_GAMES);
    const opps = games.map(opponentOf).filter(Boolean);
    const recs = games.map(g => (typeof allGames !== 'undefined' ? allGames : []).find(x => x.id === g.key)).filter(Boolean);
    const dh = recs.filter(r => typeof r.hasDh === 'boolean');
    let rule = '資料未記錄規則變動';
    if (dh.length && dh.length === games.length) {
      const on = dh.filter(r => r.hasDh).length;
      rule = on === 0 ? '本隊規則：先發 10 人都打擊、也都守備（換上場的替補另外算）' : on === dh.length ? '規則：都是 11 棒，有指定打擊 (DH)' : `規則有變：${on} 場 11 棒有指定打擊 (DH)、${dh.length - on} 場 10 人都打擊也都守備`;
    }
    return {opponents: opps.length ? `對手：${[...new Set(opps)].join('、')}` : '對手：資料未記錄', rule};
  }
  // WO-28 G3 (B09 follow-up): opponents and the rule line are two lines; the old 「・」 joiner was left hanging at the end
  // of the first line whenever the rule wrapped (「對手：友隊選手・」).
  const opponentLines = c => `<span class="block">${esc(c.opponents)}</span><span class="block">${esc(c.rule)}</span>`;

  // Recent form against the whole period; season summaries never count as recent games.
  function form(games, extra = '') {
    const played = games.filter(g => !g.summary);
    // WO-25 item 5a: the period number shown next to 近況 is the same single-game baseline the diff is taken against
    // (G112 A11a); before, the card showed toDate incl. the summary row while the diff used base, so the sign could
    // contradict the two numbers on screen (ROOT_CAUSE §5).
    const season = played.length ? statsFor(played.flatMap(g => g.logs)) : games[games.length - 1].careerToDate;
    const recentCount = Math.min(RECENT_GAMES, played.length);
    const recent = recentCount ? statsFor(played.slice(-RECENT_GAMES).flatMap(g => g.logs)) : null;
    // G112 A11a: the baseline for 近況 reads the same kind of rows as the recent window (single games only), so a
    // season summary row (e.g. 114年度總數據) no longer moves it.
    // WO-31 R-M09 (PO-161 f): the baseline is the games before the recent window only. Before: every single game,
    // so the last 5 were in both sides and the gap shrank (R3 BL I-10, B12). FORM_MIN_PA (15) and the rule are unchanged.
    const before = played.length > RECENT_GAMES ? played.slice(0, -RECENT_GAMES) : [];
    const base = before.length ? statsFor(before.flatMap(g => g.logs)) : season;
    const diff = recent && recent.ops !== null && base.ops !== null ? recent.ops - base.ops : 0;
    // WO-28 item 5: real numbers first, then the quantity sentence (formCompare).
    const compare = played.length <= RECENT_GAMES ? {separated: false, text: `目前只有 ${played.length} 場${recent ? `，上壘率 ${rate(recent.obp)}` : ''}`}
      : formCompare(recent, base, recentCount);
    const numbers = recent ? formNumbersText(recent, base, recentCount) : '';
    // 總監 12/24 (REVIEW 9): the card is the recent line and one conclusion; the counts, the reason and the opponents open under it.
    const trend = verdictHtml(compare, 'block') + formMore(`<p data-form-numbers>${esc(numbers)}</p>${extra}`);
    return {season, base, played, recentCount, recent, diff, trend, compare, numbers};
  }
  const line = s => `${rate(s.avg)} / ${rate(s.obp)} / ${rate(s.slg)}`;

  function renderGameLog(name) {
    const anchor = document.getElementById('playerProfileCard');
    if (!anchor) return;
    const profileSection = anchor.closest('section');
    let section = document.getElementById('insightGameLogSection');
    if (!section) {
      section = document.createElement('section');
      section.id = 'insightGameLogSection';
      section.className = 'bg-slate-900/80 border border-slate-800/90 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 backdrop-blur-sm';
      profileSection.after(section);
    }
    const games = name ? playerGames(name) : [];
    if (!games.length) {
      section.innerHTML = '<p class="text-xs text-slate-500">此日期範圍內沒有逐場紀錄。</p>';
      return;
    }
    const contextHtml = c => `<p data-form-opponents>${opponentLines(c)}</p>`;
    const {season, played, recentCount, recent, trend} = form(games, contextHtml(recentContextText(games.filter(g => !g.summary))));
    const marksByGame = new Map();
    for (const m of milestones(careerGamesOf(name))) marksByGame.set(m.key, [...(marksByGame.get(m.key) || []), m.text]);
    const rows = games.slice().reverse().map(g => `
      <tr class="hover:bg-slate-800/50 ${g.summary ? 'bg-slate-800/40' : ''}">
        <td class="p-2 font-mono whitespace-nowrap">${esc(g.date)}</td>
        <td class="p-2 text-slate-300 whitespace-nowrap" data-game-tag>${esc(gameLabel(g.tag))}${g.summary ? ' <span class="text-[10px] text-slate-400 border border-slate-600 rounded px-1">年度彙總</span>' : ''}${(marksByGame.get(g.key) || []).map(t => ` <span class="text-[10px] text-amber-300 border border-amber-500/40 rounded px-1" data-milestone>${esc(t)}</span>`).join('')}</td>
        <td class="p-2 text-center font-mono">${g.stats.pa}</td>
        <td class="p-2 text-center font-mono font-bold text-white">${g.stats.h}-${g.stats.ab}</td>
        <td class="p-2 text-center font-mono">${g.stats.h2}</td>
        <td class="p-2 text-center font-mono">${g.stats.h3}</td>
        <td class="p-2 text-center font-mono text-amber-300">${g.stats.hr}</td>
        <td class="p-2 text-center font-mono">${g.stats.bb}</td>
        <td class="p-2 text-center font-mono text-rose-300" data-game-k>${g.stats.k}</td>
        <td class="p-2 text-center font-mono whitespace-nowrap" data-to-date>${g.toDate ? `<span class="block text-emerald-300">打擊率 ${rate(g.toDate.avg)}</span><span class="block text-sky-300">OPS ${rate(g.toDate.ops)}</span>` : '無資料'}</td>
      </tr>`).join('');
    section.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <span class="bg-sky-500/10 text-sky-400 border border-sky-500/30 text-xs px-2.5 py-0.5 rounded-full font-mono font-bold ui-deco">GAME LOG</span>
        <h3 class="text-lg font-black text-sky-200">${esc(name)} 逐場成績與近況</h3>
        <span class="text-xs text-slate-400">依目前日期範圍，共 ${played.length} 場${games.length > played.length ? '＋年度彙總' : ''}</span>
      </div>
      ${recordsHtml(name, games)}
      <details class="fl-all"><summary>看每一場的數字</summary>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          ${recent ? `<div class="text-[11px] text-slate-400 ui-pair"><span>近 ${recentCount} 場（${recent.pa} 打席）</span><span class="ui-pair-unit">打擊率／上壘率／長打率</span></div>
          <div class="font-mono font-black text-white text-lg">${line(recent)}</div>
          <div class="text-xs mt-1 space-y-0.5">${trend}</div>` : '<div class="text-xs text-slate-400">此範圍只有年度彙總，沒有單場紀錄可看近況。</div>'}
        </div>
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <div class="text-[11px] text-slate-400 ui-pair"><span${games.length > played.length ? ' style="white-space:normal"' : ''}>${games.length > played.length ? `逐場合計（${season.pa} 打席，<span style="white-space:nowrap">不含年度彙總）</span>` : `本期全部（${season.pa} 打席）`}</span><span class="ui-pair-unit">打擊率／上壘率／長打率</span></div>
          <div class="font-mono font-black text-slate-200 text-lg">${line(season)}</div>
          <div class="text-xs mt-1 text-slate-400">OPS ${rate(season.ops)}</div>
        </div>
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <div class="text-[11px] text-slate-400">累計 OPS 走勢（由舊到新）</div>
          ${sparkline(played) || '<div class="text-xs text-slate-500 mt-2">至少兩場才有走勢</div>'}
        </div>
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-800" tabindex="0">
        <table class="w-full text-xs text-slate-200 min-w-[640px]" data-gamelog>
          <thead class="bg-slate-950 text-slate-400">
            <tr><th class="p-2 text-left">日期</th><th class="p-2 text-left">賽事</th><th class="p-2">打席</th><th class="p-2">安打／打數</th><th class="p-2">二安</th><th class="p-2">三安</th><th class="p-2">全壘打</th><th class="p-2">保送</th><th class="p-2">三振</th><th class="p-2">到這場為止</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rows}</tbody>
        </table>
      </div>
      ${formMore(`<p class="text-[11px] text-slate-500">場記賽事依比賽區分；手動補登以同一天同一標籤視為一場。年度彙總不列入近況與走勢。「到這場為止」＝本期從第一場加到這一場的打擊率和 OPS；打數＝打席扣掉保送、高飛犧牲打，與全站算法相同。</p>`, '這一頁怎麼算')}
      </details>`;
  }

  // ---------- 2. Small-sample notes ----------
  function renderProfileNote(agg) {
    const anchor = document.getElementById('playerProfileCard');
    if (!anchor) return;
    let note = document.getElementById('insightSampleNote');
    if (!note) {
      note = document.createElement('div');
      note.id = 'insightSampleNote';
      anchor.before(note);
    }
    const player = agg.players.find(p => p.name === selectedPlayerName);
    note.innerHTML = player && player.pa < SAMPLE_PA ? sampleNoteHtml(player.name, player.pa) : '';
  }

  function renderCompareNote(agg) {
    const head = document.querySelector('#panelCompare > section > div');
    if (!head) return;
    if (!agg.players.length) { document.getElementById('insightCompareSampleNote')?.remove(); return; }
    let note = document.getElementById('insightCompareSampleNote');
    if (!note) {
      note = document.createElement('div');
      note.id = 'insightCompareSampleNote';
      note.className = 'space-y-2';
      head.after(note);
    }
    // Same fallback the comparison itself uses when nobody is selected yet.
    const list = agg.players;
    const a = list.find(p => p.name === comparePlayerAName) || list[0];
    const b = list.find(p => p.name === comparePlayerBName) || (list.length > 1 ? list[1] : list[0]);
    note.innerHTML = [...new Set([a, b])].filter(p => p && p.pa < SAMPLE_PA).map(p => sampleNoteHtml(p.name, p.pa)).join('');
  }

  // ---------- 2b. Head-to-head game log and recent form (compare page) ----------
  const COLORS = {a: '#38bdf8', b: '#fbbf24'}; // 總監 12/24: 甲 blue, 乙 gold, as on the rest of the page. Before: // WO-20 圖表段 (A3): amber only marks a small sample, so 乙 is the second series colour s3

  // Both players' cumulative OPS on one timeline of every game either of them played.
  function dualSparkline(timeline, byKeyA, byKeyB) {
    if (timeline.length < 2) return '';
    const series = [byKeyA, byKeyB].map(byKey => {
      const running = [];
      return timeline.map((key, i) => {
        const game = byKey.get(key);
        if (!game) return null;
        running.push(...game.logs);
        return {i, v: statsFor(running).ops};
      }).filter(Boolean);
    });
    const max = Math.max(1, ...series.flat().map(p => p.v));
    const step = 300 / (timeline.length - 1);
    const xy = p => `${(p.i * step).toFixed(1)},${(56 - (p.v / max) * 52).toFixed(1)}`;
    // WO-20 圖表段 DVZ-10/81 (PO-274): each line's last value is written at its end; 乙 dots are hollow so the two read
    // apart without colour.
    const draw = (points, color, hollow) => points.length ? `
      <polyline points="${points.map(xy).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${points.map(p => `<circle cx="${xy(p).split(',')[0]}" cy="${xy(p).split(',')[1]}" r="2.6" fill="${hollow ? 'none' : color}" stroke="${color}" stroke-width="1.4"/>`).join('')}
` : '';
    // PO-317: both end values stand in one column right of the plot, at least a line apart, so neither is cut or covered.
    const ends = series.map((sr, i) => sr.length ? {color: i ? COLORS.b : COLORS.a, v: sr[sr.length - 1].v, y: Number(xy(sr[sr.length - 1]).split(',')[1]) + 4} : null).filter(Boolean).sort((p, q) => p.y - q.y);
    if (ends.length === 2 && ends[1].y - ends[0].y < 14) { const mid = Math.min(50, Math.max(21, (ends[0].y + ends[1].y) / 2)); ends[0].y = mid - 7; ends[1].y = mid + 7; }
    const endLabels = ends.map(e => `<text x="308" y="${Math.min(57, Math.max(14, e.y)).toFixed(1)}" font-size="12" font-weight="700" fill="${e.color}">${rate(e.v)}</text>`).join('');
    const endText = (sr, who) => sr.length ? `${who}到 ${rate(sr[sr.length - 1].v)}` : `${who}沒有紀錄`;
    return `<svg viewBox="-4 0 358 60" class="w-full h-16" role="img" aria-label="兩人累計整體攻擊走勢：${endText(series[0], '甲')}、${endText(series[1], '乙')}">${draw(series[0], COLORS.a)}${draw(series[1], COLORS.b, true)}${endLabels}</svg>`;
  }

  // R72 WO-28 G3 audit (B2): since WO-25 item 5a the period line is single games only (form().season, the same baseline
  // the 近況 numbers are compared with), but the compare card still said 「本期 n 場＋年度彙總」 over that number. The label
  // now says what the number is, in the profile game log's words (「逐場合計（n 打席，不含年度彙總）」). Display only.
  function seasonHeadText(games, played, season) {
    return games.length > played.length
      ? `本期 ${played.length} 場・逐場合計（${season.pa} 打席，<span style="white-space:nowrap">不含年度彙總）</span>`
      : `本期 ${played.length} 場・${season.pa} 打席`;
  }

  function compareCard(name, games, color, better) {
    if (!games.length) return `<div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs text-slate-400"><b style="color:${color}">${esc(name)}</b>：此日期範圍內沒有逐場紀錄。</div>`;
    const {season, played, recentCount, recent, trend} = form(games);
    return `<div class="bg-slate-950/70 border rounded-xl p-3 space-y-1.5 ${better ? 'border-emerald-500/50' : 'border-slate-800'}" data-h2h-card>
      <div class="flex items-center justify-between gap-2">
        <b class="text-sm" style="color:${color}">${esc(name)}</b>
        ${better ? `<span class="text-[10px] font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-600/50 rounded px-1.5 py-0.5">${esc(better)}</span>` : ''}
      </div>
      ${recent ? `<div class="text-[11px] text-slate-400 ui-pair"><span>近 ${recentCount} 場（${recent.pa} 打席）</span><span class="ui-pair-unit">打擊率／上壘率／長打率</span></div>
      <div class="font-mono font-black text-white text-base">${line(recent)}<span class="text-xs text-slate-400 font-semibold">　OPS ${rate(recent.ops)}</span></div>
      <div class="text-xs space-y-0.5">${trend}</div>` : '<div class="text-xs text-slate-400">只有年度彙總，沒有單場紀錄可看近況。</div>'}
      <div class="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80" data-h2h-season>${seasonHeadText(games, played, season)}　${line(season)}　OPS ${rate(season.ops)}</div>
    </div>`;
  }

  // WO-28 G3 (D-04, NUMBER_INVENTORY 107/110): plain words for the head-to-head lines. The old way of deciding the
  // single-game winner (higher single-game OPS, A22) is kept; only the words change.
  const h2hLine = s => `${s.h} 安打／${s.ab} 打數、${s.hr} 全壘打、${s.bb} 保送、${s.k} 三振`;
  // WO-20 (KI-AUD1215-05): no Latin abbreviation on screen; a name never breaks across lines
  const sharedText = (a, b, winsA, winsB, even) => `單場整體攻擊較高：<span style="color:${COLORS.a};white-space:nowrap">${esc(a)}</span> ${winsA} 場、<span style="color:${COLORS.b};white-space:nowrap">${esc(b)}</span> ${winsB} 場${even ? `、一樣 ${even} 場` : ''}`;

  function compareCells(game, other) {
    if (!game) return '<td class="p-2 text-center text-slate-600" colspan="5">未出賽</td>';
    const s = game.stats;
    const win = other && !game.summary && s.ops > other.stats.ops;
    // WO-28 G3 (D-04, NUMBER_INVENTORY 110): 「安打／打數」 written with the slash, K one number (the 界外／揮空 split
    // lives in the glossary card 三振, PO-124), and the higher single-game attack index says 「較高」 instead of ▲.
    return `<td class="p-2 text-center font-mono font-bold text-white">${s.h}／${s.ab}</td>
      <td class="p-2 text-center font-mono text-amber-300">${s.hr}</td>
      <td class="p-2 text-center font-mono">${s.bb}</td>
      <td class="p-2 text-center font-mono text-rose-300" data-game-k>${s.k}</td>
      <td class="p-2 text-center font-mono ${win ? 'text-emerald-300 font-black' : 'text-slate-300'}">${game.summary ? '不適用' : rate(s.ops)}${win ? '<span class="block text-[10px] font-sans font-semibold" data-h2h-better>較高</span>' : ''}</td>`;
  }

  function renderCompareGameLog(agg) {
    const panel = document.getElementById('panelCompare');
    if (!panel) return;
    if (!agg.players.length) { document.getElementById('insightCompareGameLogSection')?.remove(); return; }
    let section = document.getElementById('insightCompareGameLogSection');
    if (!section) {
      section = document.createElement('section');
      section.id = 'insightCompareGameLogSection';
      section.className = 'bg-slate-900/80 border border-slate-800/90 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 backdrop-blur-sm';
      panel.appendChild(section);
    }
    // Same fallback the comparison itself uses when nobody is selected yet.
    const list = agg.players;
    const a = (list.find(p => p.name === comparePlayerAName) || list[0]).name;
    const b = (list.find(p => p.name === comparePlayerBName) || (list.length > 1 ? list[1] : list[0])).name;
    const head = `<div class="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <span class="bg-purple-500/10 text-purple-400 border border-purple-500/30 text-xs px-2.5 py-0.5 rounded-full font-mono font-bold ui-deco">GAME LOG H2H</span>
        <h3 class="text-lg font-black text-purple-200">逐場成績與近況對決</h3>
      </div>`;
    if (a === b) {
      section.innerHTML = `${head}<p class="text-xs text-slate-400">請在上方選擇兩位不同的球員。</p>`;
      return;
    }
    const gamesA = playerGames(a), gamesB = playerGames(b);
    const byKeyA = new Map(gamesA.map(g => [g.key, g])), byKeyB = new Map(gamesB.map(g => [g.key, g]));
    const all = new Map([...gamesA, ...gamesB].map(g => [g.key, g]));
    const keys = [...all.values()].sort(byGameOrder).map(g => g.key);
    const timeline = keys.filter(k => !all.get(k).summary);
    // Shared single games, compared by that game's OPS.
    const shared = timeline.filter(k => byKeyA.has(k) && byKeyB.has(k));
    let winsA = 0, winsB = 0;
    for (const k of shared) {
      const diff = byKeyA.get(k).stats.ops - byKeyB.get(k).stats.ops;
      if (diff > 0) winsA++; else if (diff < 0) winsB++;
    }
    // The better recent on-base rate gets the badge, however few the plate appearances (PO-383).
    const recentOf = games => { const f = games.length ? form(games) : null; return f && f.recent ? f : null; };
    const fa = recentOf(gamesA), fb = recentOf(gamesB);
    let hotter = '', hotterText = '';
    if (fa && fb && fa.recent.pa > 0 && fb.recent.pa > 0 && rate(Math.abs(fa.recent.obp - fb.recent.obp)) !== rate(0)) {
      const d = (Number(fa.recent.obp) || 0) - (Number(fb.recent.obp) || 0);
      hotter = d >= 0 ? 'a' : 'b';
      hotterText = `近 ${RECENT_GAMES} 場上壘率高 ${rate(Math.abs(d))}`;
    }
    const rows = keys.slice().reverse().map(k => {
      const g = all.get(k), ga = byKeyA.get(k), gb = byKeyB.get(k);
      return `<tr class="hover:bg-slate-800/50 ${g.summary ? 'bg-slate-800/40' : ''}">
        <td class="p-2 font-mono whitespace-nowrap">${esc(g.date)}</td>
        <td class="p-2 text-slate-300 whitespace-nowrap">${esc(gameLabel(g.tag))}${g.summary ? ' <span class="text-[10px] text-slate-400 border border-slate-600 rounded px-1">年度彙總</span>' : ''}</td>
        ${compareCells(ga, gb)}${compareCells(gb, ga)}
      </tr>`;
    }).join('');
    // Phone version of the same table: one block per game, each player on one line (every value kept).
    const phoneLine = (name, color, game, other) => {
      if (!game) return `<div class="flex justify-between gap-2"><span style="color:${color}">● ${esc(name)}</span><span class="text-slate-500">未出賽</span></div>`;
      const st = game.stats;
      const win = other && !game.summary && st.ops > other.stats.ops;
      return `<div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"><span style="color:${color}" class="font-bold">● ${esc(name)}</span>
        <span class="text-slate-200" data-h2h-phone-line>${h2hLine(st)}　單場整體攻擊 (OPS) <b class="font-mono ${win ? 'text-emerald-300' : ''}">${game.summary ? '不適用' : rate(st.ops)}</b>${win ? '<span class="text-emerald-300 font-semibold" data-h2h-better>（單場整體攻擊較高）</span>' : ''}</span></div>`;
    };
    const phoneList = keys.slice().reverse().map(k => {
      const g = all.get(k), ga = byKeyA.get(k), gb = byKeyB.get(k);
      return `<div class="py-2 space-y-1" data-h2h-phone-row>
        <div class="text-[11px] text-slate-400 font-mono">${esc(g.date)}・${esc(gameLabel(g.tag))}${g.summary ? '・年度彙總' : ''}</div>
        ${phoneLine(a, COLORS.a, ga, gb)}${phoneLine(b, COLORS.b, gb, ga)}
      </div>`;
    }).join('');
    const sub = '<th class="p-2">安打／打數</th><th class="p-2">全壘打</th><th class="p-2">保送</th><th class="p-2">三振</th><th class="p-2">單場整體攻擊 (OPS)</th>';
    // WO-38 (PO-369): who was better in each shared game, one row per game: 甲 to the left, 乙 to the right, the weaker bar faded.
    const top = Math.max(1, ...shared.flatMap(k => [byKeyA.get(k).stats.ops, byKeyB.get(k).stats.ops]));
    const duelTitle = winsA === winsB ? `同場 ${shared.length} 場，兩人各有 ${winsA} 場打得比較好` : `同場 ${shared.length} 場，${esc(winsA > winsB ? a : b)} ${Math.max(winsA, winsB)} 場打得比較好`;
    const duelRow = k => { const x = byKeyA.get(k).stats.ops, y = byKeyB.get(k).stats.ops, d = String(all.get(k).date);
      const bar = (v, o, c) => `<i class="${v < o ? 'is-less' : ''}" style="width:${Math.max(1.5, v / top * 100).toFixed(1)}%;background:${c}"></i>`;
      return `<li><b class="${x < y ? 'is-less' : ''}">${rate(x)}</b><span class="is-a">${bar(x, y, COLORS.a)}</span><em>${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}</em><span>${bar(y, x, COLORS.b)}</span><b class="${y < x ? 'is-less' : ''}">${rate(y)}</b></li>`; };
    const duel = shared.length ? `<div class="fc-host" data-n="1"><div class="fc-card" data-chart="duel"><h4 class="fc-title">${duelTitle}</h4><p class="fc-sub">一列是一場的 OPS，長的那邊打得比較好</p>
        <div class="ins-duel-names"><span style="color:${COLORS.a}">${esc(a)}</span><span style="color:${COLORS.b}">${esc(b)}</span></div><ol class="ins-duel">${shared.slice().reverse().map(duelRow).join('')}</ol></div></div>` : '';
    section.innerHTML = `${head}${duel}
      <details class="fl-all"${shared.length ? '' : ' open'}><summary>看每一場的數字</summary>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        ${compareCard(a, gamesA, COLORS.a, hotter === 'a' ? hotterText : '')}
        ${compareCard(b, gamesB, COLORS.b, hotter === 'b' ? hotterText : '')}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3" data-h2h-shared>
          <div class="text-[11px] text-slate-400"><span>同場出賽 ${shared.length} 場</span></div>
          ${shared.length ? `<div class="text-sm text-slate-200 leading-relaxed" data-h2h-shared-line>${sharedText(a, b, winsA, winsB, shared.length - winsA - winsB)}</div>` : '<div class="text-xs text-slate-400 mt-1">此範圍內兩人沒有同場出賽紀錄。</div>'}
        </div>
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3 md:col-span-2">
          <div class="text-[11px] text-slate-400 flex flex-wrap gap-x-3">累計 OPS 走勢（由舊到新）
            <span style="color:${COLORS.a}">● ${esc(a)}</span><span style="color:${COLORS.b}">● ${esc(b)}</span></div>
          ${dualSparkline(timeline, byKeyA, byKeyB) || '<div class="text-xs text-slate-500 mt-2">至少兩場才有走勢</div>'}
        </div>
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-800 ui-wide-only" tabindex="0">
        <table class="w-full text-xs text-slate-200 min-w-[760px]">
          <thead class="bg-slate-950 text-slate-400">
            <tr><th class="p-2 text-left" rowspan="2">日期</th><th class="p-2 text-left" rowspan="2">賽事</th>
              <th class="p-2" colspan="5" style="color:${COLORS.a}">${esc(a)}</th><th class="p-2" colspan="5" style="color:${COLORS.b}">${esc(b)}</th></tr>
            <tr>${sub}${sub}</tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rows}</tbody>
        </table>
      </div>
      <div class="ui-phone-only rounded-xl border border-slate-800 px-3 divide-y divide-slate-800/80 text-xs" data-h2h-phone>${phoneList}</div>
      <p class="text-[11px] text-slate-500">依目前日期範圍；與個人頁「逐場成績與近況」同一套分場與算法。「較高」是同一場單場整體攻擊 (OPS) 較高的人；近況標籤給近 ${RECENT_GAMES} 場上壘率較高的人。年度彙總不列入近況、走勢與同場比較。</p>
      </details>`;
  }

  // ---------- 2c. Team game log and player form board (analytics page) ----------
  // One combined batting line for a set of logs (team totals), with the site's own formulas.
  const teamStats = logs => statsFor(logs.map(l => ({...l, name: '__team__'})));

  function teamGames(names) {
    const groups = new Map();
    for (const log of getFilteredLogs()) {
      if (!names.has(log.name) || isSummaryTag(log.tag)) continue;
      const key = gameIdOf(log) || `${log.date}|${log.tag || ''}`;
      if (!groups.has(key)) groups.set(key, {key, date: log.date, tag: log.tag, logs: []});
      groups.get(key).logs.push(log);
    }
    const games = [...groups.values()]
      .filter(g => g.logs.some(l => Number(l.pa) > 0))
      .sort(byGameOrder);
    const running = [], season = totalsTo(running, teamStats);
    return once(() => games.map(game => {
      running.push(...game.logs);
      const scored = (typeof allGames !== 'undefined' ? allGames : []).find(g => g.id === game.key);
      const soFar = season();
      return {...game, game: scored || null, stats: teamStats(game.logs), get toDate() { return soFar(); }};
    }));
  }

  // Per-game team OPS bars with the cumulative OPS line on top.
  // WO-38 (PO-369/373): one column per game, the last one white, a dashed line at this span's own level with its number.
  // The running total after each game stays in the table (累計 OPS).
  function teamTrendSvg(games, usual) {
    if (games.length < 2) return '';
    const W = 340, H = 150, top = 22, base = 122, max = Math.max(usual, ...games.map(g => g.stats.ops)) || 1;
    const step = W / games.length, bar = Math.min(20, step * .56), y = v => base - (v / max) * (base - top), tight = games.length > 12;
    const lastG = games[games.length - 1], level = y(usual).toFixed(1);
    return `<svg viewBox="0 0 ${W} ${H}" class="ins-trend" role="img" aria-label="全隊每場 OPS：${games.length} 場，最近一場 ${rate(lastG.stats.ops)}，這段期間 ${rate(usual)}">
      <line x1="0" x2="${W}" y1="${level}" y2="${level}"/>
      ${games.map((g, i) => { const x = i * step + step / 2, v = g.stats.ops, last = g === lastG, show = !tight || last;
        const day = `${Number(String(g.date).slice(5, 7))}/${Number(String(g.date).slice(8, 10))}`, first = !i || games[i - 1].date !== g.date;
        let j = i; while (games[j + 1] && games[j + 1].date === g.date) j++;
        const mid = ((i + j) / 2) * step + step / 2;
        return `<rect x="${(x - bar / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bar.toFixed(1)}" height="${Math.max(2, base - y(v)).toFixed(1)}" rx="3" class="${last ? 'is-hi' : ''}"><title>${esc(g.date)} OPS ${rate(v)}</title></rect>`
          + (show ? `<text x="${x.toFixed(1)}" y="${(y(v) - 5).toFixed(1)}" text-anchor="middle" class="${last ? 'is-hi' : ''}">${v.toFixed(1)}</text>` : '')
          + (first && !tight ? `<text x="${mid.toFixed(1)}" y="${H - 8}" text-anchor="middle">${day}</text>` : ''); }).join('')}
    </svg>`;
  }

  // Players' last five games against their own period, hottest first.
  function formBoard(agg) {
    return agg.players.map(p => {
      const games = playerGames(p.name);
      const f = games.length ? form(games) : null;
      if (!f || !f.recent) return null;
      // WO-23 item 5: the board uses the same single-game baseline as form() (no season-summary rows).
      return {name: p.name, games: f.played.length, recentCount: f.recentCount, recent: f.recent, season: f.base,
        diff: f.diff, comparable: f.played.length > RECENT_GAMES};
    }).filter(Boolean).sort((a, b) => (b.comparable - a.comparable) || (b.diff - a.diff) || (b.recent.ops - a.recent.ops));
  }

  // WO-28 G3 (D-06, NUMBER_INVENTORY 143): the record in plain words, 「3 勝 6 敗 1 和；得 40 分、失 60 分」 (no 和 when 0).
  // PO-134: ties are always written (「x 勝 y 敗 z 和」).
  const recordText = r => `${r.w} 勝 ${r.l} 敗 ${r.t} 和；得 ${r.rs} 分、失 ${r.ra} 分`;

  function renderTeamGameLog(agg) {
    const panel = document.getElementById('panelAnalytics');
    if (!panel) return;
    let section = document.getElementById('insightTeamGameLogSection');
    if (!section) {
      section = document.createElement('section');
      section.id = 'insightTeamGameLogSection';
      section.className = 'bg-slate-900/80 border border-emerald-900/50 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4 backdrop-blur-sm';
      const first = panel.querySelector(':scope > section');
      if (first) first.after(section); else panel.appendChild(section);
      // Names open the player's profile; delegated so no inline handlers are added.
      section.addEventListener('click', event => {
        const target = event.target.closest('[data-insight-player]');
        if (!target) return;
        selectedPlayerName = target.dataset.insightPlayer;
        switchMainTab('tabProfile');
      });
    }
    const head = `<div class="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <span class="bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs px-2.5 py-0.5 rounded-full font-mono font-bold ui-deco">TEAM GAME LOG</span>
        <h3 class="text-base sm:text-lg font-black text-emerald-300 tracking-tight">逐場成績與近況</h3>
        <span class="text-xs text-slate-400">全隊與每位球員近 ${RECENT_GAMES} 場走勢</span>
      </div>`;
    const games = teamGames(new Set(agg.players.map(p => p.name)));
    if (!games.length) {
      section.innerHTML = `${head}<p class="text-xs text-slate-500">此日期範圍內沒有逐場紀錄。</p>`;
      return;
    }
    const season = games[games.length - 1].toDate;
    const recentGames = games.slice(-RECENT_GAMES);
    const recent = teamStats(recentGames.flatMap(g => g.logs));
    // WO-31 R-M09: the team card compares with the games before the recent window too (same rule as form()).
    const beforeTeam = games.length > RECENT_GAMES ? teamStats(games.slice(0, -RECENT_GAMES).flatMap(g => g.logs)) : season;
    // WO-28 item 5: the same rule as the player card (numbers first, then the quantity sentence).
    const teamCompare = games.length <= RECENT_GAMES ? {separated: false, text: `目前只有 ${games.length} 場，上壘率 ${rate(recent.obp)}`}
      : formCompare(recent, beforeTeam, recentGames.length);
    const trend = verdictHtml(teamCompare) + formMore(`<p data-form-numbers>${keepLastRate(formNumbersText(recent, beforeTeam, recentGames.length))}</p><p data-form-opponents>${opponentLines(recentContextText(games))}</p>`);
    // A 0:0 final means no score was kept for that game (not a real softball result).
    const hasScore = g => isGameScoreRecorded(g.game);
    const scored = games.filter(hasScore);
    // WO-28 G3 fix2 (OD-33 A-25, PO-134): the record counts the score-confirmed games only; every other finished game
    // in the period is named as 比分未確認 (no W/L, no MVP). The batting numbers keep every game with batting records.
    const sd = document.getElementById('filterStartDate')?.value || '', ed = document.getElementById('filterEndDate')?.value || '';
    // WO-31 R-M11: a game switched off from the stats (or simulated) is not counted as 比分未確認 either.
    const unconfirmed = (typeof allGames !== 'undefined' ? allGames : []).filter(g => g && g.status !== 'in_progress' && !statsExcluded(g)
      && (!sd || g.date >= sd) && (!ed || g.date <= ed) && !isGameScoreRecorded(g)).length;
    const record = scored.reduce((r, g) => {
      const s = scoreOf(g.game);
      if (s.us > s.opp) r.w++; else if (s.us < s.opp) r.l++; else r.t++;
      r.rs += s.us || 0; r.ra += s.opp || 0;
      return r;
    }, {w: 0, l: 0, t: 0, rs: 0, ra: 0});
    const result = g => {
      if (!hasScore(g)) return '<span class="text-slate-500">比分未記</span>';
      const s = scoreOf(g.game);
      const [label, cls] = s.us > s.opp ? ['勝', 'text-emerald-300'] : s.us < s.opp ? ['敗', 'text-rose-300'] : ['和', 'text-amber-300'];
      return `<span class="${cls} font-bold">${label}</span> <span class="font-mono">${s.us}:${s.opp}</span>`;
    };
    const rows = games.slice().reverse().map(g => `
      <tr class="hover:bg-slate-800/50">
        <td class="p-2 font-mono whitespace-nowrap">${esc(g.date)}</td>
        <td class="p-2 text-slate-300 whitespace-nowrap">${esc(gameLabel(g.tag))}</td>
        <td class="p-2 text-center whitespace-nowrap">${result(g)}</td>
        <td class="p-2 text-center font-mono">${new Set(g.logs.filter(l => Number(l.pa) > 0).map(l => l.name)).size}</td>
        <td class="p-2 text-center font-mono">${g.stats.pa}</td>
        <td class="p-2 text-center font-mono font-bold text-white">${g.stats.h}-${g.stats.ab}</td>
        <td class="p-2 text-center font-mono text-amber-300">${g.stats.h2 + g.stats.h3 + g.stats.hr}</td>
        <td class="p-2 text-center font-mono">${g.stats.bb}</td>
        <td class="p-2 text-center font-mono text-rose-300" data-game-k>${g.stats.k}</td>
        <td class="p-2 text-center font-mono">${line(g.stats)}</td>
        <td class="p-2 text-center font-mono text-sky-300">${rate(g.stats.ops)}</td>
        <td class="p-2 text-center font-mono text-emerald-300">${rate(g.toDate.ops)}</td>
      </tr>`).join('');
    const board = formBoard(agg);
    const boardRows = board.map(p => {
      // WO-28 item 5: no fixed ±.050 arrow and no 火熱／下滑 words; the item 5 rule decides whether anything is said.
      const verdict = p.comparable ? formCompare(p.recent, p.season, p.recentCount) : null;
      const tag = !verdict ? '<span class="text-slate-500">只有這幾場</span>'
        : Number.isFinite(verdict.diff) ? `<span class="text-sky-300 font-bold">上壘率${verdict.diff >= 0 ? '高' : '低'} ${rate(Math.abs(verdict.diff))}</span>`
          : '<span class="text-slate-500" data-form-same>—</span>';
      return `<tr class="hover:bg-slate-800/50" data-form-row>
        <td class="p-2 whitespace-nowrap"><button type="button" data-insight-player="${esc(p.name)}" class="font-bold text-sky-300 hover:text-sky-200 underline-offset-2 hover:underline">${esc(p.name)}</button></td>
        <td class="p-2 text-center font-mono">${p.recentCount}／${p.games}</td>
        <td class="p-2 text-center font-mono">${p.recent.pa}</td>
        <td class="p-2 text-center font-mono">${line(p.recent)}</td>
        <td class="p-2 text-center font-mono text-white font-bold">${rate(p.recent.ops)}</td>
        <td class="p-2 text-center font-mono text-slate-400">${rate(p.season.ops)}</td>
        <td class="p-2 text-center font-mono whitespace-nowrap ${p.comparable ? 'text-slate-200' : 'text-slate-500'}">${p.comparable ? `${p.diff >= 0 ? '+' : '−'}${rate(Math.abs(p.diff))}` : '無資料'}</td>
        <td class="p-2 text-center whitespace-nowrap">${tag}</td>
      </tr>`;
    }).join('');
    const latest = games[games.length - 1];
    section.innerHTML = `${head}
      ${games.length > 1 ? `<div class="fc-host" data-n="1"><div class="fc-card" data-chart="team-games"><h4 class="fc-title">最近一場全隊 OPS ${rate(latest.stats.ops)}</h4><p class="fc-sub">一根柱子是一場；虛線是這段期間合計 ${rate(season.ops)}</p>${teamTrendSvg(games, season.ops)}</div></div>` : ''}
      <details class="fl-all"><summary>看每一場、每個人的數字</summary>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3" data-team-recent>
          <div class="text-[11px] text-slate-400 ui-pair"><span>全隊近 ${recentGames.length} 場（${recent.pa} 打席）</span><span class="ui-pair-unit">AVG / OBP / SLG</span></div>
          <div class="font-mono font-black text-white text-lg">${line(recent)}</div>
          <div class="text-xs mt-1 flex flex-col gap-0.5 whitespace-nowrap"><span>OPS ${rate(recent.ops)}</span>${trend}</div>
        </div>
        <div class="bg-slate-950/70 border border-slate-800 rounded-xl p-3" data-team-season>
          <div class="text-[11px] text-slate-400 ui-pair"><span data-team-season-head>全隊本期有打擊紀錄的 ${games.length} 場（${season.pa} 打席）</span><span class="ui-pair-unit">打擊率／上壘率／長打率</span></div>
          <div class="font-mono font-black text-slate-200 text-lg">${line(season)}</div>
          <div class="text-xs mt-1 text-slate-400">OPS ${rate(season.ops)}${scored.length ? `<span class="block" data-team-record>戰績（比分確認的 ${scored.length} 場）：${recordText(record)}</span>` : ''}</div>
          ${formMore(`<p data-team-bat-range>打擊數字用本期有打擊紀錄的全部 ${games.length} 場。</p>${unconfirmed ? `<p data-team-unconfirmed>本期另有 ${unconfirmed} 場比分未確認，不算勝負、不選 MVP</p>` : ''}`)}
        </div>
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-800" tabindex="0">
        <table class="w-full text-xs text-slate-200 min-w-[860px]" data-team-log>
          <thead class="bg-slate-950 text-slate-400">
            <tr><th class="p-2 text-left">日期</th><th class="p-2 text-left">賽事</th><th class="p-2">比分</th><th class="p-2" data-team-onfield>上場<span class="block text-[9px] font-normal text-slate-500">含替補</span></th><th class="p-2">打席</th><th class="p-2">安打／打數</th><th class="p-2">長打</th><th class="p-2">保送</th><th class="p-2">三振</th><th class="p-2">打擊率／上壘率／長打率</th><th class="p-2">單場 OPS</th><th class="p-2">累計 OPS</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rows}</tbody>
        </table>
      </div>
      <div class="space-y-2">
        <h4 class="text-sm font-bold text-slate-200">球員近況榜 <span class="text-xs text-slate-400 font-normal">近 ${RECENT_GAMES} 場 OPS 對比之前的比賽，點姓名看個人逐場成績</span></h4>
        <div class="overflow-x-auto rounded-xl border border-slate-800" tabindex="0">
          <table class="w-full text-xs text-slate-200 min-w-[680px]" data-form-board>
            <thead class="bg-slate-950 text-slate-400">
              <tr><th class="p-2 text-left">球員</th><th class="p-2">近況場數／本期</th><th class="p-2">近況打席</th><th class="p-2">近況 打擊率／上壘率／長打率</th><th class="p-2">近況 OPS</th><th class="p-2">之前 OPS</th><th class="p-2">OPS 差</th><th class="p-2">近況上壘率</th></tr>
            </thead>
            <tbody class="divide-y divide-slate-800/80">${boardRows}</tbody>
          </table>
        </div>
      </div>
      ${formMore(`<p class="text-[11px] text-slate-500">依目前日期範圍與「納入／排除」按鈕的設定，與個人頁「逐場成績與近況」同一套分場與算法；年度彙總不列入逐場、近況與「之前 OPS」。「之前」＝近 ${RECENT_GAMES} 場以前的單場。比分只有記了最終比分的場記賽事才有（0:0 視為未記比分）。本期不足 ${RECENT_GAMES + 1} 場時，近況等於全部單場，不比較；「近況上壘率」直接寫比之前高多少或低多少；打席少的時候起伏大。</p>`, '這一頁怎麼算')}
      </details>`;
  }

  // ---------- 2d. Attendance (overview page) ----------
  // Games in the date range: finished scorebook games (lineups and substitutes count as appearances) plus
  // manually logged games (a plate appearance counts). Season summaries are not games.
  // WO-31 R-M11: one rule for "this game is not in the stats" (the stats-exclude switch, or a simulated game).
  function statsExcluded(g) {
    return !!(g && (g.excludedFromLogs || g.isSimulated || (typeof isSimulatedGame === 'function' && isSimulatedGame(g))));
  }
  function attendance() {
    const s = document.getElementById('filterStartDate')?.value || '';
    const e = document.getElementById('filterEndDate')?.value || '';
    const inRange = date => (!s || date >= s) && (!e || date <= e);
    const games = new Map();
    for (const game of (typeof allGames !== 'undefined' ? allGames : [])) {
      // WO-31 R-M11: games switched off from the stats are not attendance games (10 -> 9 with 10/16 off).
      if (!game || game.status === 'in_progress' || statsExcluded(game) || !inRange(game.date)) continue;
      const players = new Map();
      for (const b of getGameOrderedBatters(game)) if (!players.has(b.name)) players.set(b.name, b.isSub ? 'sub' : 'start');
      games.set(game.id, {key: game.id, date: game.date, players});
    }
    for (const log of getFilteredLogs()) {
      if (isSummaryTag(log.tag) || !(Number(log.pa) > 0)) continue;
      const key = gameIdOf(log) || `${log.date}|${log.tag || ''}`;
      if (gameIdOf(log)) continue; // scorebook games are counted from their lineups above
      if (!games.has(key)) games.set(key, {key, date: log.date, players: new Map()});
      games.get(key).players.set(log.name, 'log');
    }
    const ordered = [...games.values()].sort(byGameOrder);
    const roster = [...new Set(Object.values(typeof JERSEY_TO_NAME !== 'undefined' ? JERSEY_TO_NAME : {}))]
      .filter(name => isOfficialTeamPlayer(name) && !isGuestPlayerName(name));
    const rows = roster.map(name => {
      let played = 0, start = 0, sub = 0, last = '', since = 0;
      for (const g of ordered) {
        const role = g.players.get(name);
        if (role) { played++; if (role === 'start') start++; if (role === 'sub') sub++; last = g.date; since = 0; } else since++;
      }
      return {name, jersey: typeof NAME_TO_JERSEY !== 'undefined' ? NAME_TO_JERSEY[name] : undefined, played, start, sub, last, since: played ? since : ordered.length,
        rate: ordered.length ? played / ordered.length : 0};
    }).sort((a, b) => b.played - a.played || a.since - b.since || a.name.localeCompare(b.name));
    const appearances = ordered.reduce((sum, g) => sum + [...g.players.keys()].filter(n => roster.includes(n)).length, 0);
    return {games: ordered.length, rows, perGame: ordered.length ? appearances / ordered.length : 0, range: [s, e]};
  }

  function renderAttendance() {
    const anchor = document.getElementById('summaryTableBody')?.closest('section');
    if (!anchor) return;
    let section = document.getElementById('insightAttendanceSection');
    if (!section) {
      section = document.createElement('section');
      section.id = 'insightAttendanceSection';
      section.className = 'bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4 backdrop-blur-sm';
      anchor.after(section);
    }
    const a = attendance();
    const range = a.range[0] || a.range[1] ? `${a.range[0] || '最早'} ～ ${a.range[1] || '最新'}` : '全部日期';
    const head = `<div class="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <h3 class="text-base sm:text-lg font-black text-teal-200">出賽率</h3>
        <span class="text-xs text-slate-400">${esc(range)}・共 ${a.games} 場比賽（場記上每一場都算，含只記比分的）${a.games ? `・平均每場 ${a.perGame.toFixed(1)} 位隊員上場` : ''}</span>
      </div>`;
    if (!a.games) {
      section.innerHTML = `${head}<p class="text-xs text-slate-500">此日期範圍內沒有比賽紀錄。</p>`;
      return;
    }
    const rows = a.rows.map(r => {
      const pct = Math.round(r.rate * 100);
      return `<tr class="hover:bg-slate-800/50" data-attendance-row>
        <td class="p-2 whitespace-nowrap"><span class="text-slate-500 font-mono">${r.jersey !== undefined ? `#${esc(r.jersey)}` : ''}</span> <b class="text-slate-100">${esc(r.name)}</b></td>
        <td class="p-2 text-center font-mono font-bold text-white">${r.played}／${a.games}</td>
        <td class="p-2 min-w-[140px]"><div class="flex items-center gap-2"><div class="ins-att-bar"><i style="width:${pct}%"></i></div><span class="font-mono text-xs w-10 text-right">${pct}%</span></div></td>
        <td class="p-2 text-center font-mono">${r.start}</td>
        <td class="p-2 text-center font-mono">${r.sub}</td>
        <td class="p-2 text-center font-mono text-slate-300 whitespace-nowrap">${r.last ? esc(r.last) : '未出賽'}</td>
        <td class="p-2 text-center font-mono tabular-nums ${r.since >= 3 ? 'text-slate-100 font-bold' : 'text-slate-400'}">${r.since}</td>
      </tr>`;
    }).join('');
    section.innerHTML = `${head}
      <div class="overflow-x-auto rounded-xl border border-slate-800" tabindex="0">
        <table class="w-full text-xs text-slate-200 min-w-[640px]" data-attendance>
          <thead class="bg-slate-950 text-slate-400">
            <tr><th class="p-2 text-left">隊員</th><th class="p-2">出賽／總場數</th><th class="p-2">出賽率</th><th class="p-2">先發</th><th class="p-2">替補</th><th class="p-2">最近出賽</th><th class="p-2">連續未出賽</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rows}</tbody>
        </table>
      </div>
      <p class="text-[11px] text-slate-500">依頁首日期範圍（可用學年按鈕切換學期）。場記賽事以先發打線與替補名單計算出場（未打到打席的替補也算）；手動補登以有打席計算，先發／替補欄只統計場記賽事。進行中的比賽與年度彙總不列入。只列正式隊員；支援選手不列入。</p>`;
  }

  // ---------- 3. Post-game image ----------
  function gameSummary(game) {
    const ourRuns = {}, ourHits = {}, oppRuns = {};
    for (const inn of game.innings || []) {
      if (isInningOurBat(game.ourRole, inn.topBottom)) {
        ourRuns[inn.inningNum] = (ourRuns[inn.inningNum] || 0) + (Number(inn.runs) || 0); // WO-31 R-S04: text runs read as numbers
        // WO-25 item 6 (A24): hits recounted from the plays (runner outs left out), not the half-inning counter;
        // the counter matches on every recorded game today (guard test) but an edited record can leave it stale.
        const hitsFromPlays = (inn.plateAppearances || []).filter(p => !isRunnerOutPlay(p) && ['1H', '2H', '3H', 'HR'].includes(p.result)).length;
        ourHits[inn.inningNum] = (ourHits[inn.inningNum] || 0) + hitsFromPlays;
      } else {
        oppRuns[inn.inningNum] = (oppRuns[inn.inningNum] || 0) + (Number(inn.runs) || 0);
      }
    }
    const batters = getGameOrderedBatters(game).map(b => ({...b}));
    const box = new Map(batters.map(b => [b.name, {pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, kf: 0, dp: 0}]));
    // Mirrors the review box score: runner outs never count as the batter's plate appearance.
    for (const inn of game.innings || []) {
      for (const pa of inn.plateAppearances || []) {
        if (isRunnerOutPlay(pa)) continue;
        if (!box.has(pa.batterName)) {
          box.set(pa.batterName, {pa: 0, ab: 0, h: 0, h2: 0, h3: 0, hr: 0, bb: 0, sf: 0, k: 0, kf: 0, dp: 0});
          batters.push({slot: pa.slot || 99, name: pa.batterName, isSub: true});
        }
        const p = box.get(pa.batterName);
        p.pa++;
        if (!['BB', 'SF'].includes(pa.result)) p.ab++;
        if (['1H', '2H', '3H', 'HR'].includes(pa.result)) p.h++;
        if (pa.result === '2H') p.h2++;
        if (pa.result === '3H') p.h3++;
        if (pa.result === 'HR') p.hr++;
        if (pa.result === 'BB') p.bb++;
        if (pa.result === 'SF') p.sf++;
        if (pa.result === 'DP') p.dp++; // WO-25 item 1 (B34): the MVP's double-play cost reads this (G28)
        if (['K', 'K_FOUL', '界外K'].includes(pa.result)) p.k++;
        if (['K_FOUL', '界外K'].includes(pa.result)) p.kf++;
      }
    }
    const maxInning = Math.max(7, ...(game.innings || []).map(i => i.inningNum));
    return {ourRuns, ourHits, oppRuns, maxInning, rows: batters.map(b => ({...b, ...box.get(b.name)}))};
  }

  // Milestones reached and streaks alive as of this game, using everything recorded before it plus this
  // game's own box score (so it works before the game is posted to the team logs).
  const STREAK_SHOW = {hit: 3, onBase: 5};
  function gameRecords(game, rows) {
    const out = {marks: [], hitStreaks: [], onBaseStreaks: []};
    const before = g => byGameOrder(g, {date: game.date, key: game.id}) < 0; // WO-25 item 8: same-day order by start time
    for (const r of rows) {
      if (!r.pa || isGuestPlayerName(r.name)) continue;
      const history = careerGamesOf(r.name).filter(g => g.key !== game.id && before(g));
      const current = {key: game.id, date: game.date, tag: game.tag, summary: false, stats: {pa: r.pa, ab: r.ab, h: r.h, h2: r.h2, h3: r.h3, hr: r.hr, bb: r.bb}};
      const games = [...history, current];
      for (const m of milestones(games)) if (m.key === game.id) out.marks.push(`${r.name} ${m.text}`);
      const st = streaks(games);
      if (r.h > 0 && st.hit >= STREAK_SHOW.hit) out.hitStreaks.push(`${r.name} ${st.hit} 場`);
      if (r.h + r.bb > 0 && st.onBase >= STREAK_SHOW.onBase) out.onBaseStreaks.push(`${r.name} ${st.onBase} 場`);
    }
    return out;
  }

  // ---------- Game MVP（單場最佳打者（MVP））----------
  // Batting only (PO-105: no pitcher award). Each batting event is worth its run value, read from the weights version
  // in force on the game's date (stats-weights.js; G20, G48). A player's game score is the runs he produced above what
  // an average team batter would have produced in the same plate appearances. A strikeout is an ordinary out (A17a:
  // the old extra K penalty is gone); a sacrifice fly earns the version's sf runs above an average PA (A19) and a double
  // play costs its dp runs beyond an ordinary out (G28). RBI are not recorded, so they play no part. Players with the
  // same score share the award (tied); the tie-break (more total bases, more hits, fewer strikeouts, earlier in the
  // order) only decides who is listed first.
  const FALLBACK_WEIGHTS = {version: 'borrowed-mlb2013', label: '借用 MLB 2013 比例', scale: 1.2,
    values: {bb: 0.69, h1: 0.89, h2: 1.27, h3: 1.62, hr: 2.10, sf: 0.15, dp: -0.5}};
  const weightsOf = date => {
    const W = typeof StatsWeights !== 'undefined' ? StatsWeights : (typeof window !== 'undefined' && window.StatsWeights);
    return W && typeof W.weightsFor === 'function' ? W.weightsFor(date) : FALLBACK_WEIGHTS;
  };
  // WO-31 R-S04: one tie rule for the shared award and the shared rank (G15: equal at 2 decimals), so the MVP card never
  // reads 「並列第 1」 while the award goes to one player (or the reverse).
  const scoreKey = score => Math.round(score * 100);
  // WO-33 R71: singles = H - 2B - 3B - HR clamped at 0 (the StatsCore.singles rule): an old row whose extra-base parts
  // exceed H no longer subtracts runs through a negative single count.
  const eventRuns = (l, v) => {
    const h = +l.h || 0, h2 = +l.h2 || 0, h3 = +l.h3 || 0, hr = +l.hr || 0;
    return v.bb * (+l.bb || 0) + v.h1 * Math.max(0, h - h2 - h3 - hr) + v.h2 * h2 + v.h3 * h3 + v.hr * hr;
  };
  // G48 / item 11: the baseline for one game uses only what was known before it: logs dated before the game, never the
  // game's own rows, never other games on the same date (a doubleheader's order is not recorded). Undated logs are
  // historical season totals and stay in. It follows the stats-exclude switch: when the page provides its analysis logs
  // (players switched off left out), those are read. Without a game every log counts (season-level use).
  // WO-31 R-M05 (drift): the header date filter is not applied here; the baseline is every game before this one, so the
  // same game's MVP does not change with the filter. The weights are unchanged (PO-161).
  function preGameLogs(game) {
    const source = typeof getAnalysisLogs === 'function' ? getAnalysisLogs({allDates: true}) : (typeof allLogs !== 'undefined' ? allLogs : []);
    const asOf = game && game.date ? String(game.date) : null;
    return (source || []).filter(l => Number(l.pa) > 0 && !isGuestPlayerName(l.name)
      && !(asOf && (l.gameId === game.id || (l.date && !(String(l.date) < asOf)))));
  }
  function teamWobaBaseline(game) {
    const v = weightsOf(game && game.date).values;
    let num = 0, pa = 0;
    for (const l of preGameLogs(game)) { num += eventRuns(l, v); pa += +l.pa; }
    return pa ? num / pa : null;
  }
  function mvpScore(r, base, weights) {
    const w = weights || weightsOf(null);
    const v = w.values;
    const sf = Math.max(0, Number(r.sf) || 0); // rows without the field (older callers) have no SF
    const dp = Math.max(0, Number(r.dp) || 0);
    return (eventRuns(r, v) - base * (r.pa - sf)) / (w.scale || 1.2) + v.sf * sf + v.dp * dp;
  }
  function gameMvp(game, rows) {
    // G49 / item 11: no MVP for a game whose score is not recorded (the score and the plays disagree, or an unkept 0:0).
    if (typeof isGameScoreRecorded === 'function' && !isGameScoreRecorded(game)) return null;
    const weights = weightsOf(game && game.date);
    const batters = rows.filter(r => r.pa > 0 && !isGuestPlayerName(r.name)); // 0 PA is never rated
    // G82: no pre-game data -> the team average of this game's own batters, and the card says so.
    let base = teamWobaBaseline(game), baselineKind = 'pre-game';
    if (base === null) {
      const pa = batters.reduce((a, r) => a + r.pa, 0);
      base = pa ? batters.reduce((a, r) => a + eventRuns(r, weights.values), 0) / pa : 0;
      baselineKind = 'team-average';
    }
    const ranked = batters
      .map(r => ({...r, tb: r.h + r.h2 + 2 * r.h3 + 3 * r.hr, xbh: r.h2 + r.h3 + r.hr, score: mvpScore(r, base, weights)}))
      .sort((a, b) => b.score - a.score || b.tb - a.tb || b.h - a.h || a.k - b.k || (a.slot || 99) - (b.slot || 99));
    const m = ranked[0];
    if (!m || m.score <= 0) return null;
    const tied = ranked.filter(r => scoreKey(r.score) === scoreKey(m.score)).map(r => r.name);
    // What made the game, strongest first: milestones, a perfect day, home runs, three hits, extra bases,
    // the team's best total, walks, then streaks still going.
    const rec = gameRecords(game, rows);
    const own = list => list.filter(t => t.startsWith(`${m.name} `)).map(t => t.slice(m.name.length + 1));
    const tags = [...own(rec.marks)];
    if (m.ab >= 2 && m.h === m.ab) tags.push(`${m.ab} 打數全部安打`);
    else if (m.pa >= 2 && m.h + m.bb === m.pa) tags.push('每個打席都上壘');
    if (m.hr > 1) tags.push(`單場 ${m.hr} 轟`);
    else if (m.hr && !tags.some(t => t.includes('全壘打'))) tags.push('擊出全壘打'); // a home-run milestone already says it
    if (m.h >= 3) tags.push(`猛打賞（${m.h} 安）`);
    if (m.xbh >= 2) tags.push(`${m.xbh} 支長打`);
    if (m.tb > 0 && m.tb === Math.max(...ranked.map(r => r.tb))) tags.push(`全隊最多壘打數（${m.tb}）`);
    if (m.bb >= 2) tags.push(`${m.bb} 次保送`);
    tags.push(...own(rec.hitStreaks).map(t => `連續 ${t}安打`));
    if (!tags.length) tags.push(`全隊最高打擊貢獻`);
    // WO-25 item 34: the game's actual line (no RBI: the scorebook does not record it) and 「本場打擊貢獻全隊第 n」 as a
    // shared rank (equal scores at 2 decimals share the rank; G15). Display is WO-28's.
    const actualOf = r => ({pa: r.pa, ab: r.ab, h: r.h, h2: r.h2, h3: r.h3, hr: r.hr, bb: r.bb, sf: r.sf || 0, k: r.k});
    const line = mvpLineText(actualOf(m)); // WO-28 item 9: the one formatter shared by the site card and the share image
    ranked.forEach((r, i) => {
      const key = scoreKey(r.score);
      const first = ranked.findIndex(x => scoreKey(x.score) === key);
      r.contributionRank = first + 1;
      r.contributionTied = ranked.filter(x => scoreKey(x.score) === key).length > 1;
      r.actual = actualOf(r);
    });
    return {name: m.name, slot: m.slot, score: m.score, line, actual: actualOf(m), contributionRank: m.contributionRank,
      contributionOf: ranked.length, tags: [...new Set(tags)].slice(0, 3), ranked, baseline: base,
      baselineKind, tied, weightsVersion: weights.version, weightsLabel: weights.label, award: '單場最佳打者（MVP）'};
  }

  // WO-28 item 9 (PO-118, ruling D9): ONE formatter for the website card (game analysis) and the share image.
  // Main line: the game's actual line, zero items left out, 壘打數 kept; never runs batted in (not recorded by the
  // scorebook) and never a decimal score. Sub line: 「本場打擊貢獻全隊第 n」, 「並列第 n」 when the rank is shared.
  function mvpCounts(a) {
    if (!a) return [];
    const n = k => Math.max(0, Math.round(Number(a[k]) || 0));
    return [[n('ab'), '打數'], [n('h'), '安打'], [n('h2'), '二壘安打'], [n('h3'), '三壘安打'], [n('hr'), '全壘打'], [n('bb'), '保送'],
      [n('sf'), '高飛犧牲打'], [n('k'), '三振'], [n('h') + n('h2') + 2 * n('h3') + 3 * n('hr'), '壘打數']].filter(([v]) => v);
  }
  function mvpLineText(a) {
    const say = ([v, label]) => (label === '壘打數' ? `${label} ${v}` : `${v} ${label}`), all = mvpCounts(a), head = all.filter(([, l]) => l === '打數' || l === '安打');
    return [head.map(say).join(' '), ...all.filter(x => !head.includes(x)).map(say)].filter(Boolean).join('、');
  }
  function mvpRankText(m) {
    const rank = m && Math.round(Number(m.contributionRank));
    if (!(rank >= 1)) return '';
    const tied = !!(m.contributionTied || (m.tied && m.tied.length > 1) || (m.ranked && m.ranked[0] && m.ranked[0].contributionTied));
    return `本場打擊貢獻全隊${tied ? '並列' : ''}第 ${rank}`;
  }
  const mvpText = m => (m ? {line: mvpLineText(m.actual) || m.line || '', rank: mvpRankText(m)} : {line: '', rank: ''});

  // PO-122(4) / ruling D8: the 「失誤導致失分」 note shows only when the data gate row E-RUNS is READY. The gate itself
  // runs in Node (scripts/data-gate.cjs), so the page counts on its own: finished games dated on or after the day the
  // scorebook error key went live (WO-25 go-live day, 2026-12-07) that hold at least one E in our defensive halves,
  // against STATS_THRESHOLDS.gates.errorGames (5). Below that nothing is shown and no space is kept.
  const ERROR_KEY_SINCE = '2026-12-07'; // WO-25 go-live day (error key in the scorebook)
  const defensiveEventsOf = game => (game && game.innings || [])
    .filter(inn => !(typeof isInningOurBat === 'function' ? isInningOurBat(game.ourRole, inn.topBottom) : (inn.plateAppearances || []).length > 0))
    .map(inn => inn.defensiveEvents || []);
  function errorGateCount(games) {
    return (games || []).filter(g => g && g.status !== 'in_progress' && !g.excludedFromLogs && !g.isSimulated
      && String(g.date || '') >= ERROR_KEY_SINCE && defensiveEventsOf(g).some(list => list.some(e => e && e.type === 'E'))).length;
  }
  function errorGateReady(games) {
    const T = typeof STATS_THRESHOLDS !== 'undefined' ? STATS_THRESHOLDS : (typeof window !== 'undefined' && window.STATS_THRESHOLDS);
    const need = (T && T.gates && T.gates.errorGames) || 5;
    return errorGateCount(games !== undefined ? games : (typeof allGames !== 'undefined' ? allGames : [])) >= need;
  }
  function errorRunNote(game, games) {
    if (!game || !errorGateReady(games) || typeof StatsCore === 'undefined' || !StatsCore.errorRunBounds) return '';
    const b = defensiveEventsOf(game).map(list => StatsCore.errorRunBounds(list))
      .reduce((a, x) => ({min: a.min + x.min, max: a.max + x.max, errors: a.errors + x.errors}), {min: 0, max: 0, errors: 0});
    if (!b.errors) return '';
    return b.min === b.max ? `失誤導致失分：${b.min} 分` : `失誤導致失分：至少 ${b.min} 分、最多 ${b.max} 分`;
  }

  // ---------- Post-game image ----------
  // WO-42 (PO-395/396): the site's two looks (PO-336) on an Instagram story. The photograph fills the frame; there is no
  // panel, rim, glow or coloured label. One order: the score, the innings, the best batter, what stood out, every batter.
  // White is what matters, softer white is the rest; a hairline parts the groups. Titles 思源宋體, everything else 黑體.
  const SANS = '"TK Gothic","Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
  const MINCHO = '"TK Mincho","Noto Serif TC","Songti TC",serif';
  // Which photograph each look puts behind the image and the videos: the home page's own (public domain or the team's).
  const ART = {
    star: {src: 'assets/bg-orbit-portrait.webp', top: 1, base: '#000', ink: '#f5f5f7', sub: 'rgba(245,245,247,0.78)', line: 'rgba(245,245,247,0.22)', veil: [[0, 'rgba(0,0,0,0.2)'], [0.3, 'rgba(0,0,0,0.3)'], [0.5, 'rgba(0,0,0,0.6)'], [0.68, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0.5)']]},
    sky: {credit: '照片 Manuel Martinez', src: 'assets/sky-07-m.webp', top: 0.12, base: '#0b1c38', ink: '#ffffff', sub: 'rgba(255,255,255,0.94)', line: 'rgba(255,255,255,0.36)', veil: [[0, 'rgba(8,26,60,0.56)'], [0.3, 'rgba(8,26,60,0.66)'], [0.6, 'rgba(8,26,60,0.8)'], [1, 'rgba(8,26,60,0.84)']]}
  };
  // PO-398: in the 藍天 look the videos stand on their own photograph, a wing from an airliner's window; the image keeps the home page's.
  ART.wing = {...ART.sky, credit: '照片 Draceane（CC BY-SA 4.0）', src: 'assets/sky-60-m.webp', top: 0};
  const videoArt = (look = artLook()) => (look === 'sky' ? 'wing' : look);
  const artLook = () => (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList.contains('art-sky') ? 'sky' : 'star');
  // The photograph is fetched when an image or a video is first asked for, not on every visit.
  const grounds = new Map();
  function ground(look = artLook()) {
    if (!grounds.has(look)) {
      const img = typeof Image === 'function' ? new Image() : null;
      const entry = {img, ready: img ? new Promise(resolve => { img.onload = img.onerror = resolve; img.src = ART[look].src; }) : Promise.resolve()};
      grounds.set(look, entry);
    }
    return grounds.get(look);
  }
  // Photograph (covering, edge to edge) and one even veil that keeps words at 4.5:1 or better.
  function paintGround(c, w, h, look = artLook(), veilStops = ART[look].veil) {
    const art = ART[look], {img} = ground(look);
    c.fillStyle = art.base; c.fillRect(0, 0, w, h);
    if (img && img.complete && img.naturalWidth > 0) {
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight), dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      c.drawImage(img, (w - dw) / 2, (h - dh) * art.top, dw, dh);
    }
    const veil = c.createLinearGradient(0, 0, 0, h);
    veilStops.forEach(([at, color]) => veil.addColorStop(at, color));
    c.fillStyle = veil; c.fillRect(0, 0, w, h);
  }
  // Canvas text only uses web fonts that are already loaded, so the faces are requested first.
  const fontsReady = () => (typeof document !== 'undefined' && document.fonts
    ? Promise.all(['900 40px "TK Mincho"', '400 24px "TK Gothic"', '500 24px "TK Gothic"', '700 24px "TK Gothic"']
      .map(f => document.fonts.load(f, '淡江航太系壘賽後成績0123456789').catch(() => {})))
    : Promise.resolve());

  // The badge, this look's photograph and the fonts: awaited (briefly) before the first drawing.
  const imageReady = (look = artLook()) => Promise.race([Promise.all([logoReady, ground(look).ready, fontsReady()]), new Promise(resolve => setTimeout(resolve, 2500))]);

  // An Instagram story (1080×1920). Instagram draws the progress bar and the poster's avatar and name over the top ~150 px
  // and, on most phones, the reply bar over the bottom ~180 px, so everything sits between SAFE.top and SAFE.bottom with
  // just that clearance; only the photograph runs edge to edge. Content keeps its natural size when it fits and otherwise
  // scales down as one block, so a long box score never loses a column.
  const STORY = {w: 1080, h: 1920};
  const SAFE = {top: 160, bottom: 1730};

  // One plate appearance in two or three words, for the cells of the image.
  const PA_WORD = {'1H': '一安', '2H': '二安', '3H': '三安', HR: '全壘打', BB: '保送', K: '三振', '界外K': '三振', K_FOUL: '三振', GO: '滾地', FO: '飛球', LO: '平飛', FC: '野選', DP: '雙殺', SF: '犧飛', E: '失誤'};
  const isHitCode = code => ['1H', '2H', '3H', 'HR'].includes(code);

  function drawGameImage(game, options = {}) {
    const s = gameSummary(game);
    const score = scoreOf(game); // stored text "10" still compares as 10 (V-40b)
    // A 0:0 final means the score was not kept (as in the stats pages): show hits instead of a fake tie.
    const scored = isGameScoreRecorded(game);
    const result = !scored ? null : score.us > score.opp ? ['勝'] : score.us < score.opp ? ['敗'] : ['和'];
    const look = options.look || artLook(), photo = options.photo || look, {ink: INK, sub: SUB, line: RULE, credit} = ART[photo]; // photo: the video's own (PO-398)
    const W = STORY.w, H = STORY.h, P = 64, RIGHT = W - P;
    const mvp = gameMvp(game, s.rows);
    const teamHits = s.rows.reduce((a, r) => a + r.h, 0), teamXbh = s.rows.reduce((a, r) => a + r.h2 + r.h3 + r.hr, 0);

    // WO-43 (PO-402~404): nothing is said twice. A batter's row holds his plate appearances, one cell each, and his streaks.
    const records = gameRecords(game, s.rows);
    const streakOf = (list, name) => (list.find(t => t.startsWith(`${name} `)) || '').slice(name.length + 1);
    const best = mvp ? (mvp.tied && mvp.tied.length ? mvp.tied : [mvp.name]) : []; // WO-31 R-S04: every co-MVP
    const turns = new Map(s.rows.map(r => [r.name, []]));
    for (const inn of game.innings || []) for (const pa of inn.plateAppearances || []) if (!isRunnerOutPlay(pa) && turns.has(pa.batterName)) turns.get(pa.batterName).push(pa.result);

    const canvas = options.canvas || document.createElement('canvas'); // the video reuses one canvas for every frame
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    const font = (size, weight = 400, family = SANS) => `${weight} ${size}px ${family}`;
    const text = (str, x, y, size, color = INK, align = 'left', weight = 400, family = SANS) => {
      c.font = font(size, weight, family);
      c.fillStyle = color;
      c.textAlign = align;
      c.fillText(String(str), x, y);
    };
    const title = (str, x, y, size, color = INK, align = 'left') => text(str, x, y, size, color, align, 900, MINCHO);
    const width = (str, size, weight = 400, family = SANS) => { c.font = font(size, weight, family); return c.measureText(String(str)).width; };
    const rule = y => { c.fillStyle = RULE; c.fillRect(P, y, W - P * 2, 1.5); };
    // One language for the cells: solid is a hit or an inning with runs, half lit is a walk, faint is an out or a zero.
    const cell = (str, x, y, w, h, size, level) => {
      c.beginPath(); c.roundRect(x, y, w, h, 10); c.fillStyle = level === 2 ? INK : `rgba(255,255,255,${level ? 0.2 : 0.07})`; c.fill();
      let fit = size; while (fit > 14 && width(str, fit, 700) > w - 10) fit -= 1;
      text(str, x + w / 2, y + h / 2 + fit * 0.36, fit, level === 2 ? ART[photo].base : level ? INK : SUB, 'center', level === 2 ? 700 : level ? 500 : 400);
    };
    // Numbers side by side, a hairline between them, each with its name underneath.
    const numbers = (list, x0, y, w, size) => list.forEach(([value, label], i) => {
      const step = w / list.length, x = x0 + (i + 0.5) * step;
      if (i) { c.fillStyle = RULE; c.fillRect(x0 + i * step, y + 4, 1.5, size + 32); }
      text(value, x, y + size * 0.84, size, INK, 'center', 700);
      let fit = 24; while (fit > 16 && width(label, fit) > step - 20) fit -= 1;
      text(label, x, y + size + 32, fit, SUB, 'center');
    });

    // ---- Layout (y from the top of the content block) ----
    const totals = {pa: 0, ab: 0, h: 0, xb: 0, bb: 0, k: 0, kf: 0};
    for (const r of s.rows) {
      totals.pa += r.pa; totals.ab += r.ab; totals.h += r.h; totals.xb += r.h2 + r.h3 + r.hr; totals.bb += r.bb; totals.k += r.k; totals.kf += r.kf || 0;
    }
    const PHOTO = 232, MX = P + PHOTO + 36, G = 28; // the best batter: photograph, then the words beside it; G: air on each side of a hairline
    const HERO = {y: 62 + 34, h: 226};
    // WO-52: the innings can add up to less than the final score (the review page says the same under its line score).
    const inningSum = runs => Object.values(runs).reduce((a, v) => a + v, 0), sumUs = inningSum(s.ourRuns), sumOpp = inningSum(s.oppRuns);
    const gap = scored && (sumUs !== score.us || sumOpp !== score.opp) ? `有些得分沒有逐局紀錄（逐局合計 ${sumUs}:${sumOpp}，總比分 ${score.us}:${score.opp}）` : '';
    const LINE = {y: HERO.y + HERO.h + 38, h: (scored ? 36 + 52 * 2 : 36 + 52) + (gap ? 34 : 0)};
    const BEST = {y: LINE.y + LINE.h + G * 2, h: mvp ? PHOTO : 0};
    const MILE = {y: BEST.y + BEST.h + (mvp ? (records.marks.length ? 26 : G * 2) : 0), h: records.marks.length * 42};
    const BOX = {y: MILE.y + MILE.h + (MILE.h ? G * 2 : 0), head: 64};
    const SUM_H = 14 + 54 + 32 + 10, FOOT_H = 40, zoneH = SAFE.bottom - SAFE.top;
    // The batters take the room that is left (between 40 and 66 px each), then the whole block scales if it still overflows.
    const rowH = Math.max(40, Math.min(66, Math.floor((zoneH - BOX.y - BOX.head - SUM_H - FOOT_H) / Math.max(1, s.rows.length))));
    const SUM = {y: BOX.y + BOX.head + s.rows.length * rowH + 14}, FOOT = {y: SUM.y + SUM_H};
    const contentH = FOOT.y + FOOT_H;
    const k = Math.min(1, zoneH / contentH);

    paintGround(c, W, H, photo);

    // ---- Content, from the top of the safe zone ----
    c.save();
    c.translate(W * (1 - k) / 2, SAFE.top + (zoneH - contentH * k) / 2);
    c.scale(k, k);

    // The video's ending animates this card: options.reveal is the time (s) since it appeared, and each part fades and
    // rises in turn, the score counting up. Without it everything is drawn at once.
    const R = options.reveal;
    const at = (start, dur = 0.5) => (R == null ? 1 : Math.max(0, Math.min(1, (R - start) / dur)));
    const ease = u => 1 - Math.pow(1 - u, 3);
    const section = (u, draw) => {
      if (u <= 0) return;
      if (u >= 1) { draw(); return; }
      const e = ease(u);
      c.save(); c.globalAlpha *= e; c.translate(0, (1 - e) * 28); draw(); c.restore();
    };
    const count = (v, start) => (R == null ? v : Math.round(v * ease(at(start, 0.9))));
    const T = {hero: 0, score: 0.3, line: 0.8, mvp: 1.15, row: 0.07};
    T.mile = T.mvp + (mvp ? 0.35 : 0);
    T.box = T.mile + (MILE.h ? 0.35 : 0);
    T.total = T.box + 0.2 + s.rows.length * T.row;
    T.foot = T.total + 0.3;
    canvas.revealEnd = T.foot + 1.0;

    // Masthead and score: the score is the largest thing on the image; the side with more runs is white, the other softer.
    const ourName = TEAM_NAME.replace('系壘', '');
    const oppName = game.opponent || '對手';
    const shorten = (str, max) => (str.length > max ? `${str.slice(0, max)}…` : str);
    section(at(T.hero), () => {
      const logoSize = 60, tx = logoLoaded() ? P + logoSize + 18 : P;
      if (logoLoaded()) c.drawImage(LOGO, P, 0, logoSize, logoSize);
      title(TEAM_NAME, tx, 41, 32);
      text([game.date, gameLabel(game.tag || '')].filter(Boolean).join('　'), RIGHT, 40, 28, INK, 'right', 500);
      const y = HERO.y;
      const us = shorten(ourName, 6), opp = shorten(oppName, 6), usW = width(us, 44, 900, MINCHO), oppW = width(opp, 44, 900, MINCHO);
      title(us, P, y + 42, 44);
      title(opp, RIGHT, y + 42, 44, INK, 'right');
      const otherRole = {先攻: '後攻', 後攻: '先攻'}[game.ourRole];
      text(otherRole ? game.ourRole : '本隊', P + usW + 18, y + 40, 26, SUB);
      text(otherRole || '對手', RIGHT - oppW - 18, y + 40, 26, SUB, 'right');
      if (scored) {
        const tone = mine => (mine ? INK : SUB);
        text(String(count(score.us, T.score)), P - 6, y + 224, 212, tone(score.us >= score.opp), 'left', 700);
        text(String(count(score.opp, T.score)), RIGHT + 6, y + 224, 212, tone(score.opp >= score.us), 'right', 700);
        section(at(T.score + 0.8, 0.35), () => {
          text('終場', W / 2, y + 120, 28, SUB, 'center', 500);
          title(result[0], W / 2, y + 212, 76, INK, 'center');
        });
      } else {
        // WO-28 G3 (D-07, NUMBER_INVENTORY 160): no score kept → 「這場比分待確認」 and 「安打 n、長打 n」.
        title('這場比分待確認', P, y + 144, 68);
        text(`安打 ${count(teamHits, T.score)}、長打 ${teamXbh}`, P, y + 210, 36, INK, 'left', 500);
      }
    });

    // Runs by inning, or our hits by inning when no score was kept: an inning with something in it is lit.
    section(at(T.line), () => {
      const n = s.maxInning, x0 = P + 230, step = (RIGHT - x0 + 8) / n;
      text(scored ? '局' : '每局安打', P, LINE.y + 22, 24, SUB);
      for (let i = 0; i < n; i++) text(i + 1, x0 + i * step + (step - 8) / 2, LINE.y + 22, 24, SUB, 'center');
      const teamLine = (name, row, of, weight) => {
        const y = LINE.y + 36 + row * 52;
        text(shorten(name, 6), P, y + 34, 30, INK, 'left', weight);
        for (let i = 0; i < n; i++) { const v = of(i + 1); cell(v, x0 + i * step, y, step - 8, 46, 28, v > 0 ? 2 : 0); }
      };
      if (!scored) { teamLine(ourName, 0, i => s.ourHits[i] ?? '-', 700); return; }
      const first = game.ourRole === '先攻'; // WO-55: an inning with no record was not played (most games stop before the 7th), so it shows - and not 0
      teamLine(ourName, first ? 0 : 1, i => s.ourRuns[i] ?? '-', 700);
      teamLine(oppName, first ? 1 : 0, i => s.oppRuns[i] ?? '-', 400);
      if (gap) text(gap, P, LINE.y + LINE.h, 24, SUB);
    });

    // The best batter: a face, a name and why.
    if (mvp) section(at(T.mvp, 0.6), () => {
      const y = BEST.y;
      rule(y - G);
      c.save(); c.beginPath(); c.roundRect(P, y, PHOTO, PHOTO, 32); c.clip();
      const photo = options.mvpPhoto;
      if (photo && photo.complete && photo.naturalWidth) {
        const scale = Math.max(PHOTO / photo.naturalWidth, PHOTO / photo.naturalHeight), dw = photo.naturalWidth * scale, dh = photo.naturalHeight * scale;
        c.drawImage(photo, P + (PHOTO - dw) / 2, y + (PHOTO - dh) / 2, dw, dh);
      } else {
        c.fillStyle = RULE; c.fillRect(P, y, PHOTO, PHOTO);
        title(mvp.name.slice(0, 1), P + PHOTO / 2, y + PHOTO / 2 + 34, 96, INK, 'center');
      }
      c.restore();
      // WO-24: ties are co-MVPs (director ruling 6). WO-28 G3 (D-07, NUMBER_INVENTORY 153): the baseline is in the glossary.
      const coMvp = (mvp.tied || []).length > 1 ? `並列 ${mvp.tied.length} 人` : '只看打擊';
      text(`★ ${mvp.award || '單場最佳打者（MVP）'}`, MX, y + 22, 26, SUB, 'left', 500);
      text(coMvp, RIGHT, y + 22, 26, SUB, 'right');
      const jersey = typeof NAME_TO_JERSEY !== 'undefined' && NAME_TO_JERSEY[mvp.name] !== undefined ? `#${NAME_TO_JERSEY[mvp.name]}` : '';
      let nameSize = 56;
      while (nameSize > 34 && width(mvp.name, nameSize, 900, MINCHO) > 400) nameSize -= 2;
      title(mvp.name, MX, y + 86, nameSize);
      if (jersey) text(jersey, MX + width(mvp.name, nameSize, 900, MINCHO) + 18, y + 86, 30, SUB, 'left', 500);
      text(mvpText(mvp).rank, RIGHT, y + 86, 26, SUB, 'right');
      // Streaks and milestones have their own place, and the numbers below already count the home runs.
      const own = records.marks.map(m => m.replace(`${mvp.name} `, ''));
      const why = mvp.tags.filter(t => !/^連續 /.test(t) && t !== '擊出全壘打' && !own.includes(t)).join('、');
      let whySize = 28; while (whySize > 20 && width(why, whySize) > RIGHT - MX) whySize -= 1;
      text(why, MX, y + 128, whySize);
      numbers(mvpCounts(mvp.actual), MX, y + 158, RIGHT - MX, 42);
    });

    if (MILE.h) section(at(T.mile), () => {
      if (!mvp) rule(MILE.y - G);
      text('里程碑', P, MILE.y + 30, 28, SUB);
      records.marks.forEach((line, i) => { let size = 28; while (size > 18 && width(line, size, 500) > RIGHT - P - 160) size -= 1; text(line, P + 160, MILE.y + 30 + i * 42, size, INK, 'left', 500); });
    });

    // Every batter and substitute, one cell for each plate appearance; in the video the rows arrive one by one.
    const runs = [[records.hitStreaks, ['連續', '安打']], [records.onBaseStreaks, ['連續有', '上壘']]].filter(([list]) => list.length);
    const most = Math.max(3, ...[...turns.values()].map(list => list.length));
    const col = {ab: RIGHT - runs.length * 104 - 102, h: RIGHT - runs.length * 104 - 28, run: i => RIGHT - (runs.length - 1 - i) * 104 - 34};
    const cx = P + 240, cw = Math.min(124, (col.ab - 44 - cx) / most), fs = Math.round(Math.min(30, rowH * 0.56));
    section(at(T.box), () => {
      rule(BOX.y - G);
      const y = BOX.y + BOX.head - 14;
      text('棒', P + 16, y, 24, SUB, 'center'); text('打者', P + 48, y, 24, SUB); text('每個打席', cx, y, 24, SUB);
      text('打數', col.ab, y, 24, SUB, 'center'); text('安打', col.h, y, 24, SUB, 'center');
      runs.forEach(([, words], i) => words.forEach((word, j) => text(word, col.run(i), y - 28 + j * 28, 24, SUB, 'center')));
    });
    s.rows.forEach((r, i) => section(at(T.box + 0.2 + i * T.row, 0.35), () => {
      const y = BOX.y + BOX.head + i * rowH, base = y + rowH / 2 + fs * 0.36, isBest = best.includes(r.name);
      text(r.isSub ? '替' : r.slot, P + 16, base, fs - 2, SUB, 'center');
      let size = fs; while (size > 16 && width(r.name, size, 700) > cx - P - (isBest ? 88 : 56)) size -= 1;
      text(r.name, P + 48, base, size, INK, 'left', isBest ? 700 : 400);
      if (isBest) text('★', P + 48 + width(r.name, size, 700) + 8, base, size - 4, INK);
      turns.get(r.name).forEach((code, j) => cell(PA_WORD[code] || '出局', cx + j * cw, y + 3, cw - 6, rowH - 6, fs - 4, isHitCode(code) ? 2 : code === 'BB' ? 1 : 0));
      text(r.ab, col.ab, base, fs, SUB, 'center');
      text(r.h, col.h, base, fs, r.h ? INK : SUB, 'center', r.h ? 700 : 400);
      runs.forEach(([list], j) => { const value = streakOf(list, r.name); if (value) text(value, col.run(j), base, fs - 2, INK, 'center', 500); });
    }));
    section(at(T.total), () => {
      rule(SUM.y);
      const avg = totals.ab ? (totals.h / totals.ab).toFixed(3).replace(/^0/, '') : '無資料';
      numbers([[totals.pa, '打席'], [totals.ab, '打數'], [totals.h, '安打'], [totals.xb, '長打'], [totals.bb, '保送'], [totals.k, '三振'], [avg, '全隊打擊率']], P, SUM.y + 14, RIGHT - P, 50);
    });

    section(at(T.foot), () => {
      if (credit) text(credit, P, FOOT.y + 34, 20, SUB);
      text('長打含二壘安打、三壘安打、全壘打', RIGHT, FOOT.y + 34, 22, SUB, 'right');
    });
    c.restore();
    return canvas;
  }

  function closeImageModal() {
    document.getElementById('insightImageModal')?.remove();
    document.removeEventListener('keydown', onModalKey);
  }
  function onModalKey(event) {
    if (event.key === 'Escape') closeImageModal();
  }

  async function openImageModal(gameId) {
    // Wait briefly for the badge, the scene and the fonts so the first image already carries them.
    await imageReady();
    const game = allGames.find(g => g.id === gameId);
    if (!game) return;
    closeImageModal();
    const s0 = gameSummary(game);
    const mvp = gameMvp(game, s0.rows);
    let mvpPhoto = null;
    const photoData = mvp && typeof playerAvatars !== 'undefined' ? playerAvatars[mvp.name] : null;
    if (photoData) {
      mvpPhoto = new Image();
      mvpPhoto.src = photoData;
      await Promise.race([mvpPhoto.decode().catch(() => {}), new Promise(resolve => setTimeout(resolve, 1500))]);
    }
    const canvas = drawGameImage(game, {mvpPhoto});
    const filename = `${TEAM_NAME}_${game.date}_vs_${game.opponent || '對手'}.png`.replace(/[\\/:*?"<>|\s]+/g, '_');
    const modal = document.createElement('div');
    modal.id = 'insightImageModal';
    modal.className = 'fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '賽後成績圖');
    modal.innerHTML = `
      <div class="bg-slate-900 border border-slate-700 rounded-2xl p-4 w-full max-w-md max-h-full flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black text-sky-200">賽後成績圖</h3>
          <button type="button" data-insight="close" class="text-slate-400 hover:text-white px-2 py-1" aria-label="關閉">✕</button>
        </div>
        <div class="overflow-auto rounded-lg border border-slate-800"><img alt="賽後成績圖預覽" class="w-full block"></div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" data-insight="share" class="bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold rounded-lg py-2.5">分享圖片</button>
          <button type="button" data-insight="download" class="bg-slate-700 hover:bg-slate-600 text-white text-sm font-bold rounded-lg py-2.5">${window.gameVideo ? '下載圖片＋影片' : '下載圖片'}</button>
          ${window.gameVideo ? '<button type="button" data-insight="video" class="col-span-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-bold rounded-lg py-2.5">賽後影片（預覽／分享）</button>' : ''}
        </div>
        <p class="text-[11px] text-slate-500">IG 限動規格 1080×1920，上方留給 IG 頭像、下方留給回覆列。手機上按「分享」可直接發 IG 限動或傳 LINE；不支援時請用「下載」。賽後影片在這台裝置上製作，依打席數約 1 分鐘。</p>
      </div>`;
    modal.querySelector('img').src = canvas.toDataURL('image/png');
    document.body.appendChild(modal);
    document.addEventListener('keydown', onModalKey);
    modal.addEventListener('click', async event => {
      const action = event.target.closest('[data-insight]')?.dataset.insight || (event.target === modal ? 'close' : '');
      if (action === 'close') closeImageModal();
      if (action === 'download') {
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = filename;
        link.click();
        // The game's video comes with the image.
        if (window.gameVideo) {
          const video = await window.gameVideo.gameVideoFor(gameId);
          if (video) window.gameVideo.download(video.blob, video.filename);
        }
      }
      if (action === 'video' && window.gameVideo) {
        const video = await window.gameVideo.gameVideoFor(gameId);
        if (video) window.gameVideo.showResult(video, `${game.date} vs ${game.opponent || '對手'} 賽後影片`);
      }
      if (action === 'share') {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const file = new File([blob], filename, {type: 'image/png'});
        if (navigator.canShare && navigator.canShare({files: [file]})) {
          try { await navigator.share({files: [file], title: `${TEAM_NAME} vs ${game.opponent || ''}`}); } catch (error) { /* user cancelled */ }
        } else {
          showToast('此裝置不支援直接分享，請改用「下載圖片」');
        }
      }
    });
    modal.querySelector('[data-insight="close"]').focus();
  }

  function addImageButton(gameId) {
    const group = document.querySelector('#reviewGameSummaryBadge > div');
    if (!group || isEditingReviewGame || group.querySelector('[data-insight-image]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.insightImage = '';
    button.className = 'bg-sky-950/60 hover:bg-sky-900/80 border border-sky-600/70 text-sky-300 text-xs px-3 py-1 rounded-lg transition font-bold';
    button.textContent = '🖼️ 賽後成績圖';
    button.addEventListener('click', () => openImageModal(gameId));
    group.appendChild(button);
  }

  // ---------- Hooks: run after the original renderers, never instead of them ----------
  // Runs after the site's renderer (registered on index.html's siteHooks; see siteHooks.list()).
  const after = (name, hook) => window.siteHooks.after(name, 'team-insights', hook);
  after('renderPlayerProfile', agg => {
    renderProfileNote(agg);
    renderGameLog(agg.players.some(p => p.name === selectedPlayerName) ? selectedPlayerName : '');
  });
  after('renderComparison', agg => {
    renderCompareNote(agg);
    renderCompareGameLog(agg);
  });
  after('renderSelectedGameReview', addImageButton);
  after('renderLuckRegressionChart', renderTeamGameLog);
  after('renderSummaryTable', renderAttendance);

  // The first render happened before this file loaded.
  try {
    renderProfileNote(getAnalysisAgg());
    renderGameLog(selectedPlayerName);
    renderCompareNote(getFullAgg());
    renderCompareGameLog(getFullAgg());
    renderTeamGameLog(getAnalysisAgg());
    renderAttendance();
    if (selectedReviewGameId) addImageButton(selectedReviewGameId);
  } catch (error) { console.error('[team-insights] init', error); }

  window.teamInsights = {isSummaryTag, SAMPLE_PA, RECENT_GAMES, playerGames, form, teamGames, formBoard, streaks, milestones, gameRecords, byGameOrder, dayNumber, gameMvp, mvpScore, mvpCounts, mvpLineText, mvpRankText, mvpText, formCompare, recentContextText, FORM_MIN_PA, ERROR_KEY_SINCE, errorGateCount, errorGateReady, errorRunNote, teamWobaBaseline, attendance, PA_WORD, isHitCode, scoreOf, gameSummary, drawGameImage, openImageModal, ART, artLook, videoArt, paintGround, imageReady, STORY, SAFE, milestoneEmptyText};
})();
