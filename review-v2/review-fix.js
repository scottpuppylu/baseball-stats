// review-v2/review-fix.js — 覆盤「⋯」裡少用的補救（WO-21b）：改打線與守位、修改紀錄、找回刪掉的比賽。按到才載入。
//
// 存檔都走 reviewV2Edit.commit／sync（同一條佇列、同一種「復原」提示）。
// 修改紀錄和找回比賽只讀 data 分支的上傳歷史（index.html fetchGitHubHistory）；要改回去時才照一般存檔寫一次。
(function () {
  'use strict';
  const R = window.reviewV2, E = window.reviewV2Edit;
  if (!R || !E) return;
  const {esc, RESULT_NAME, DEF_NAME} = R;
  const LIVE_MSG = '這場比賽還在記錄中：請在場記修改；結束比賽後才能在覆盤編輯。';
  const copy = x => JSON.parse(JSON.stringify(x));
  const POS = {P: '投手', C: '捕手', '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外', SF: '自由', RC: '右中', RF: '右外', DH: '指定打擊'};

  // ---------- 改打線、守位（RG-08） ----------
  // 每一棒是先發的人；換掉名字，這一棒記在原本那個人名下的打席跟著改。選到別棒的人就兩棒對調，守位也一樣。
  function openLineup(id) {
    if (R.isLive(id)) { R.toast(LIVE_MSG, 'warning'); return; }
    const g = R.findGame(id);
    if (!g) return;
    const from = [...(g.startingLineup && g.startingLineup.length ? g.startingLineup : g.lineup || [])];
    const posFrom = from.map((_, i) => (g.lineupPositions && g.lineupPositions[i]) || (g.hasDh && g.dhSlot === i + 1 ? 'DH' : ''));
    const names = [...from], pos = [...posFrom];
    const dh = from.length > 10 || g.hasDh;
    const all = E.names(g, '');
    const plays = i => (g.innings || []).reduce((t, inn) => t + (R.ourBat(g, inn) ? (inn.plateAppearances || []).filter(p => E.slotOf(p) === i + 1 && p.batterName === from[i]).length : 0), 0);
    const render = () => {
      const moved = names.map((n, i) => (n !== from[i] ? plays(i) : 0)).reduce((a, b) => a + b, 0);
      return R.sheet.head('改打線、守位')
        + '<div class="v2r-form"><p class="v2r-sub">選到別棒的人，兩個人會對調。中途換人請到「逐局」點那個打席，按「編輯」換名字。</p><div class="v2r-lu">'
        + names.map((n, i) => {
          const subs = (g.substitutions || []).filter(s => Number(s.slot) === i + 1).map(s => `${R.halfName(s.inning, s.half)}換 ${s.inPlayer}`);
          return `<div class="v2r-lu-row"><b>${i + 1}</b><select class="v2r-select" data-f="n" data-i="${i}" aria-label="第 ${i + 1} 棒">${E.options(all.includes(n) ? all : [n, ...all], n)}</select>`
            + `<select class="v2r-select" data-f="p" data-i="${i}" aria-label="第 ${i + 1} 棒守位"><option value="">未記錄</option>${Object.keys(POS).filter(k => k !== 'DH' || dh).map(k => `<option value="${k}"${k === pos[i] ? ' selected' : ''}>${POS[k]}</option>`).join('')}</select>`
            + (subs.length ? `<small>${esc(subs.join('、'))}</small>` : '') + '</div>';
        }).join('')
        + `</div>${moved ? `<p class="v2r-sub" role="status">會一起改 ${moved} 個打席的名字。</p>` : ''}</div>`
        + '<div class="v2r-sheet-foot v2r-save-bar"><button type="button" class="v2s-primary" data-r="save">儲存</button></div>';
    };
    const put = (list, i, value) => { const other = value ? list.indexOf(value) : -1; if (other >= 0 && other !== i) list[other] = list[i]; list[i] = value; };
    R.sheet.open('edit-lineup', render(), {
      change: el => { const i = Number(el.dataset.i), f = el.dataset.f; put(f === 'n' ? names : pos, i, el.value); R.sheet.set(render()); R.ui.sheet.querySelector(`[data-f="${f}"][data-i="${i}"]`)?.focus({preventScroll: true}); },
      save: () => E.commit(id, game => {
        const hadStart = game.startingLineup && game.startingLineup.length;
        names.forEach((name, i) => {
          const was = from[i];
          if (name === was) return;
          (game.innings || []).forEach(inn => (inn.plateAppearances || []).forEach(p => { if (E.slotOf(p) === i + 1 && p.batterName === was) E.rename(p, name); }));
          (game.substitutions || []).forEach(s => { if (Number(s.slot) !== i + 1) return; if (s.outPlayer === was) s.outPlayer = name; else if (s.inPlayer === was) s.inPlayer = name; });
          if (game.lineup && game.lineup[i] === was) game.lineup[i] = name;
          if (hadStart) game.startingLineup[i] = name;
        });
        if (pos.some((p, i) => p !== posFrom[i])) {
          // 整場沒換過守位時，開賽守位就是現在這份
          const same = !(game.positionChanges || []).length;
          game.lineupPositions = [...pos];
          if (same) game.startingPositions = [...pos];
          if (dh) { game.hasDh = pos.includes('DH'); game.dhSlot = game.hasDh ? pos.indexOf('DH') + 1 : null; }
        }
        return true;
      }, '已儲存打線')
    });
  }

  // ---------- 兩個版本差在哪 ----------
  const paWord = p => `${p.batterName || '跑者'}　${RESULT_NAME[R.isRunnerOut(p) ? 'OUT' : p.result] || p.result || ''}`;
  // 同一個人只寫一次名字：「某某　三振 → 保送」
  const change = (x, y) => { const a = x.split('　'), b = y.split('　'); return a[0] === b[0] && b[1] ? `${b[0]}　${a[1]} → ${b[1]}` : `${x} → ${y}`; };
  const defWord = d => `${DEF_NAME[d.type] || d.type}${d.pitcher ? `（投手 ${d.pitcher}）` : ''}`;
  const role = g => ({先攻: '先攻', 後攻: '後攻'}[g.ourRole] || '未記錄');
  const score = g => (g.finalScore && g.scoreTracked !== false ? `${g.finalScore.us}:${g.finalScore.opp}` : '未記錄');
  // 回傳 [{t: 標題, d: 改之前 → 改之後}]
  function diff(a, b) {
    const out = [];
    const line = (t, x, y) => { if (x !== y) out.push({t, d: `${x || '沒填'} → ${y || '沒填'}`}); };
    line('比分', score(a), score(b)); line('對手', a.opponent, b.opponent); line('日期', a.date, b.date); line('標籤', a.tag, b.tag);
    line('先攻後攻', role(a), role(b)); line('先發投手', a.pitcherName, b.pitcherName);
    const starters = g => (g.startingLineup && g.startingLineup.length ? g.startingLineup : g.lineup || []);
    starters(b).forEach((n, i) => line(`第 ${i + 1} 棒`, starters(a)[i], n));
    (b.lineupPositions || []).forEach((p, i) => line(`第 ${i + 1} 棒守位`, POS[(a.lineupPositions || [])[i]], POS[p]));
    const subs = g => (g.substitutions || []).map(s => `${R.halfName(s.inning, s.half)} 第 ${s.slot} 棒 ${s.outPlayer} 換 ${s.inPlayer}`);
    subs(b).filter(s => !subs(a).includes(s)).forEach(s => out.push({t: '多了換人', d: s}));
    subs(a).filter(s => !subs(b).includes(s)).forEach(s => out.push({t: '少了換人', d: s}));
    const flat = g => {
      const m = new Map();
      (g.innings || []).forEach(inn => {
        const half = R.halfName(inn.inningNum, inn.topBottom);
        (inn.plateAppearances || []).forEach((p, i) => m.set(`p${p.playId || `${half}${i}`}`, {half, word: paWord(p), extra: [p.location || '', p.trajectory || ''].join('|'), outs: Number(p.outsAdded) || 0, runs: Number(p.runsScored) || 0}));
        (inn.defensiveEvents || []).forEach((d, i) => m.set(`d${d.id || `${half}${i}`}`, {half, word: defWord(d), extra: d.desc || '', outs: Number(d.outsAdded) || 0, runs: Number(d.runs) || 0}));
      });
      return m;
    };
    const A = flat(a), B = flat(b), swapped = a.ourRole !== b.ourRole;
    B.forEach((y, k) => {
      const x = A.get(k);
      if (!x) out.push({t: `${y.half}　補了一筆`, d: y.word});
      else if (x.word !== y.word) out.push({t: y.half, d: change(x.word, y.word)});
      else if (x.runs !== y.runs) out.push({t: `${y.half}　${y.word}`, d: `得失分 ${x.runs} → ${y.runs}`});
      else if (x.outs !== y.outs) out.push({t: `${y.half}　${y.word}`, d: `這一筆的出局 ${x.outs} → ${y.outs}`});
      else if (x.extra !== y.extra) out.push({t: `${y.half}　${y.word}`, d: '改了落點、球種或說明'});
      else if (!swapped && x.half !== y.half) out.push({t: y.word, d: `${x.half} → ${y.half}`});
    });
    A.forEach((x, k) => { if (!B.has(k)) out.push({t: `${x.half}　刪了一筆`, d: x.word}); });
    const halves = g => (g.innings || []).map(inn => R.halfName(inn.inningNum, inn.topBottom));
    if (!swapped) {
      halves(b).filter(h => !halves(a).includes(h)).forEach(h => { if (!out.some(o => o.t.startsWith(h))) out.push({t: '補了半局', d: h}); });
      halves(a).filter(h => !halves(b).includes(h)).forEach(h => { if (!out.some(o => o.t.startsWith(h))) out.push({t: '刪了半局', d: h}); });
    }
    // 只動到畫面上看不到的欄位（座標、時間）時也照實說
    if (!out.length && JSON.stringify(a) !== JSON.stringify(b)) out.push({t: '其他', d: '只改了細節，結果和比分不變'});
    return out;
  }

  // ---------- 上傳歷史 ----------
  const versions = new Map(); // sha → 那個版本的全部比賽（同一頁只讀一次）
  async function gamesAt(sha) {
    if (!versions.has(sha)) versions.set(sha, (await fetchGitHubContent(GAMES_FILE_PATH, 10000, sha)).content || []);
    return versions.get(sha);
  }
  const when = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const KIND = [[/^修改賽事紀錄/, '賽後改紀錄'], [/^賽事完賽/, '比賽結束存檔'], [/^場記同步/, '比賽中存檔'], [/^刪除賽事/, '刪除比賽'], [/^找回賽事/, '找回比賽'], [/^登入場記/, '算進全隊數據']];
  const kindOf = message => (KIND.find(([re]) => re.test(message)) || [null, '存檔'])[1];
  const wait = (name, title) => R.sheet.open(name, R.sheet.head(title) + '<p class="v2r-empty" role="status">讀取中…</p>', {});
  const failed = (name, title, retry) => R.sheet.open(name, R.sheet.head(title) + '<p class="v2r-empty" role="alert">現在讀不到，可能是網路不穩。紀錄沒有被改動。</p><div class="v2r-sheet-foot"><button type="button" class="v2s-primary" data-r="retry">再試一次</button></div>', {retry});
  const showing = name => R.ui.sheetName === name;
  const HISTORY_PAGES = 3; // 每頁 100 次上傳
  const PREVIEWS = 8;
  async function history(match) {
    const list = [];
    for (let page = 1; page <= HISTORY_PAGES; page++) {
      const rows = await fetchGitHubHistory(GAMES_FILE_PATH, page);
      list.push(...rows.filter(c => c.parent && match(c.message)));
      if (rows.length < 100) break;
    }
    return list;
  }

  async function openHistory(id) {
    const g = R.findGame(id);
    if (!g) return;
    const NAME = 'history', title = '修改紀錄';
    wait(NAME, title);
    let list;
    try { list = await history(m => m.includes(String(g.date)) && m.includes(String(g.opponent || ''))); } catch (error) { if (showing(NAME)) failed(NAME, title, () => openHistory(id)); return; }
    if (!showing(NAME)) return;
    const twin = allGames.some(x => String(x.id) !== String(id) && x.date === g.date && x.opponent === g.opponent);
    R.sheet.open(NAME, R.sheet.head(title)
      + (list.length
        ? `<p class="v2r-sub">點一次修改，看改了什麼。${twin ? '同一天對同一隊有兩場，會一起列出。' : ''}</p><div class="v2r-hist">${list.map((c, k) => `<button type="button" data-r="ver" data-i="${k}"><span>${esc(when(c.date))}</span><small>${esc(kindOf(c.message))}</small></button>`).join('')}</div>`
        : '<p class="v2r-empty">這場存檔後還沒改過。</p>'), {
      ver: t => openVersion(id, list[Number(t.dataset.i)])
    });
    // 最近幾次先讀好，直接寫出改了什麼（讀不到就維持原本的字，點進去還能再讀）
    for (let k = 0; k < Math.min(PREVIEWS, list.length); k++) {
      let text = '';
      try {
        const [a, b] = await Promise.all([gamesAt(list[k].parent), gamesAt(list[k].sha)]);
        const was = a.find(x => String(x.id) === String(id)), now = b.find(x => String(x.id) === String(id));
        const rows = was && now ? diff(was, now) : [];
        text = !now ? '' : !was ? '這場比賽存進來' : !rows.length ? '沒有改到這場' : `${rows[0].t}　${rows[0].d}${rows.length > 1 ? `，共 ${rows.length} 項` : ''}`;
      } catch (error) { return; }
      if (!showing(NAME)) return;
      const cell = R.ui.sheet.querySelector(`[data-r="ver"][data-i="${k}"] small`);
      if (cell && text) cell.textContent = text;
    }
  }
  async function openVersion(id, c) {
    const NAME = 'history-one', title = when(c.date);
    wait(NAME, title);
    let was, now;
    try {
      const [a, b] = await Promise.all([gamesAt(c.parent), gamesAt(c.sha)]);
      was = a.find(x => String(x.id) === String(id)); now = b.find(x => String(x.id) === String(id));
    } catch (error) { if (showing(NAME)) failed(NAME, title, () => openVersion(id, c)); return; }
    if (!showing(NAME)) return;
    const rows = was && now ? diff(was, now) : [];
    const same = was && JSON.stringify(was) === JSON.stringify(R.findGame(id));
    const body = !now ? '這次存檔裡沒有這場比賽。' : !was ? '這場比賽是這次存進來的。' : !rows.length ? '這次沒有改到這場的紀錄。' : '';
    const canBack = was && rows.length && !same && !R.isLive(id) && was.finalScore;
    R.sheet.open(NAME, R.sheet.head(esc(title))
      + (body ? `<p class="v2r-empty">${body}</p>` : `<ul class="v2r-diff">${rows.map(r => `<li>${esc(r.d)}<small>${esc(r.t)}</small></li>`).join('')}</ul>`)
      + (canBack ? '<p class="v2r-sub">改回去的話，這次和之後的修改都會取消。</p>' : '')
      + `<div class="v2r-sheet-foot"><button type="button" class="v2s-secondary" data-r="back">回列表</button>${canBack ? '<button type="button" class="v2s-primary" data-r="restore">改回這次之前</button>' : ''}</div>`, {
      back: () => openHistory(id),
      restore: () => E.commit(id, game => { Object.keys(game).forEach(k => delete game[k]); Object.assign(game, copy(was)); return true; }, '已改回之前的紀錄')
    });
  }

  // ---------- 找回刪掉的比賽（RG-17） ----------
  function putBack(game, index) {
    return E.queue(async () => {
      if (R.findGame(game.id)) return false;
      allGames.splice(index >= 0 ? Math.min(index, allGames.length) : 0, 0, game);
      R.ui.id = game.id;
      R.snack('正在找回…', null, 'neutral');
      const ok = await E.sync(game.id, '找回賽事');
      R.snack(ok ? '已找回這場比賽' : '已找回（尚未完整同步）', null, ok ? 'hit' : 'run');
      return ok;
    });
  }
  async function openDeleted() {
    const NAME = 'deleted', title = '找回刪掉的比賽';
    wait(NAME, title);
    const found = [];
    try {
      const list = (await history(m => /^(刪除賽事|delete)/i.test(m))).slice(0, 12);
      const pairs = await Promise.all(list.map(c => Promise.all([gamesAt(c.parent), gamesAt(c.sha)]).then(([a, b]) => ({c, a, b}))));
      pairs.forEach(({c, a, b}) => a.forEach((x, index) => {
        if (b.some(y => String(y.id) === String(x.id)) || R.findGame(x.id) || found.some(f => f.game.id === x.id)) return;
        if (!x.finalScore || !(x.innings || []).some(inn => (inn.plateAppearances || []).length || (inn.defensiveEvents || []).length)) return; // 沒打完或空的比賽不列
        found.push({game: x, index, date: c.date});
      }));
    } catch (error) { if (showing(NAME)) failed(NAME, title, openDeleted); return; }
    if (!showing(NAME)) return;
    R.sheet.open(NAME, R.sheet.head(title)
      + (found.length
        ? `<p class="v2r-sub">點一場就放回比賽清單，成績也會算回來。</p><div class="v2r-hist">${found.map((f, k) => `<button type="button" data-r="put" data-i="${k}"><span>${esc(f.game.date)} vs ${esc(f.game.opponent || '對手')}　${esc(score(f.game))}</span><small>${esc(when(f.date))} 刪除</small></button>`).join('')}</div>`
        : '<p class="v2r-empty">沒有可以找回的比賽。</p>'), {
      put: t => { const f = found[Number(t.dataset.i)]; R.sheet.close(); putBack(copy(f.game), f.index); }
    });
  }

  window.reviewV2Fix = {openLineup, openHistory, openVersion, openDeleted, putBack, diff};
})();
