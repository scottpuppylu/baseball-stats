// review-v2/review-edit.js — 新版覆盤的編輯（WO-05 B6）。首屏畫完、閒置時才載入。
//
// 一筆一筆改：打席（結果、型態、落點、得分、打者）、防守事件（類型、出局、失分、投手、說明）、比賽資訊。
// 儲存鍵固定在 sheet 底部，不用捲就按得到；按下就寫入，跳出「已儲存・復原」提示 6 秒。
// 復原＝把編輯前的整場資料放回去，再完整同步一次（雲端會看到第二次寫入，內容等於編輯前）。
// 寫入與同步照抄舊版 saveEditedReviewGame：本機快取 → commitGamesToGitHub → syncAllGamesToTeamLogs → commitLogsToGitHub
// （賽事失敗就不送日誌，日誌改存本機草稿）；失敗訊息相同。所有寫入排成一條佇列依序執行。
// 和舊版的差別（B6）：只寫有改的欄位、只重算被改的那個半局，而且值不同才寫；不碰 battingSide（PO-31：新紀錄不寫）。
// 新增打席／防守事件的預設內容與舊版相同（G-30／G-32）。比賽還在記錄中時不能改（CP-19）。
(function () {
  'use strict';
  const R = window.reviewV2;
  if (!R) return;
  const {esc, TONE, RESULT_NAME, DEF_NAME, TRAJ, PLACE, HITS} = R;
  const RESULTS = ['1H', '2H', '3H', 'HR', 'BB', 'K', '界外K', 'GO', 'FO', 'LO', 'SF', 'E', 'FC', 'DP', 'OUT'];
  const DEF_TYPES = ['GO', 'FO', 'K', '界外K', 'DP', 'RUNNER_OUT', 'BB', 'HIT', 'E', 'RUN']; // PO-120: E (0 outs, not a hit)
  const LOCS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'SF', 'RC', 'RF'];
  const LIVE_MSG = '這場比賽還在記錄中：請在場記修改；結束比賽後才能在覆盤編輯。';
  const defaultOuts = type => (typeof defaultOutsForDefenseEvent === 'function' ? defaultOutsForDefenseEvent(type) : ({DP: 2, GO: 1, FO: 1, K: 1, '界外K': 1, RUNNER_OUT: 1}[type] || 0));

  // ---------- 名單 ----------
  function names(g, current) {
    const list = [];
    const add = n => { if (n && !list.includes(n)) list.push(n); };
    (g.lineup || []).forEach(add);
    if (typeof getAllAvailablePlayerNames === 'function') { const all = getAllAvailablePlayerNames(); all.teamNames.forEach(add); all.guestNames.forEach(add); }
    add(current);
    return list;
  }
  const options = (list, value) => list.map(n => `<option value="${esc(n)}"${n === value ? ' selected' : ''}>${esc(n)}</option>`).join('');

  // ---------- 寫入佇列與同步 ----------
  let chain = Promise.resolve();
  const queue = job => (chain = chain.then(job, job));
  const stats = {writes: 0, undos: 0};
  async function sync(id, what = '修改賽事紀錄(含投手數據)') {
    const g = R.findGame(id) || {};
    const label = `${g.date} vs ${g.opponent}`;
    localCache.set('rebas_all_games', JSON.stringify(allGames));
    const gamesSynced = await commitGamesToGitHub(allGames, `${what}: ${label}`);
    syncAllGamesToTeamLogs();
    const logsSynced = gamesSynced ? await commitLogsToGitHub(allLogs, `連動更新賽事日誌: ${label}`) : (stagePendingChanges(DATA_FILE_PATH, allLogs), false);
    stats.writes++;
    R.cache.drop(id);
    if (!gamesSynced || !logsSynced) {
      showSyncResult(false, '', gamesSynced ? '修改資料尚未完整同步；已保留本機變更，請再次點擊儲存重試。' : '修改資料尚未完整同步：賽事上傳失敗，日誌也先不送出；已保留本機變更，請再次點擊儲存重試。');
    }
    // WO-18: a finished upload has already rendered the site once (commitLogsToGitHub); only a failed one still needs it.
    // The review was drawn when the change was made (show), so it is drawn again only if the cloud's copy differs.
    if (!logsSynced && typeof renderAll === 'function') renderAll();
    R.draw();
    return gamesSynced && logsSynced;
  }
  // 改一場：mutate(game) 回傳 false 表示沒有變更。成功後跳出可復原的提示。
  function commit(id, mutate, text) {
    if (R.isLive(id)) { R.toast(LIVE_MSG, 'warning'); return Promise.resolve(false); }
    return queue(async () => {
      const g = R.findGame(id);
      if (!g) return false;
      const before = JSON.stringify(g);
      if (mutate(g) === false || JSON.stringify(g) === before) { R.sheet.close(); return false; }
      R.sheet.close();
      R.redraw(); // the new content at once; the upload goes on behind it
      R.snack(`${text}，正在同步…`, null, 'neutral');
      const ask = finalAsk(JSON.parse(before), g);
      const ok = await sync(id);
      R.snack((ok ? `${text}` : `${text}（尚未完整同步）`) + (ask ? `。${ask.text}` : ''), () => undo(id, before), ok ? 'hit' : 'run', ask && {label: ask.label, run: () => commit(id, ask.apply, `終場改成 ${ask.score}`)});
      return ok;
    });
  }
  function undo(id, before) {
    return queue(async () => {
      const i = allGames.findIndex(x => String(x.id) === String(id));
      if (i < 0) return false;
      allGames[i] = JSON.parse(before);
      stats.undos++;
      R.redraw();
      R.snack('正在復原…', null, 'neutral');
      const ok = await sync(id);
      R.snack(ok ? '已復原' : '已復原（尚未完整同步）', null, ok ? 'neutral' : 'run');
      return ok;
    });
  }
  // WO-21b（RG-03）：這次修改讓逐局加起來和終場不同時，問一句要不要一起改終場；終場為準，不自動改（PO-103）。
  // 改之前就對不上的比賽（例如漏記半局）不問。
  function finalAsk(before, after) {
    const a = before.finalScore, b = after.finalScore;
    if (!a || !b || (typeof isGameScoreRecorded === 'function' && !isGameScoreRecorded(after))) return null;
    if (Number(a.us) !== Number(b.us) || Number(a.opp) !== Number(b.opp)) return null; // the score itself was edited
    const sum = (g, ours) => (g.innings || []).reduce((t, inn) => t + (R.ourBat(g, inn) === ours ? Number(inn.runs) || 0 : 0), 0);
    for (const [key, ours] of [['us', true], ['opp', false]]) {
      const was = sum(before, ours), now = sum(after, ours);
      if (was === now || was !== Number(a[key])) continue;
      const next = {us: Number(b.us) || 0, opp: Number(b.opp) || 0, [key]: now};
      return {text: `${ours ? '我們' : '對手'}逐局加起來是 ${now} 分，終場寫 ${was} 分`, label: `終場改成 ${next.us}:${next.opp}`, score: `${next.us}:${next.opp}`, apply: g => { g.finalScore[key] = now; return true; }};
    }
    return null;
  }

  // ---------- 從某一筆起一起改（WO-21b：RG-09 換投、RG-08 換人） ----------
  // 換投：這一筆之後、到下一次換投之前，原本記在同一位投手名下的防守紀錄。
  const pitcherOf = (g, e) => e.pitcher || g.pitcherName || '';
  function after(g, innIdx, i, ours) {
    const order = R.inningOrder(g).filter(k => R.ourBat(g, g.innings[k]) === ours);
    const out = [];
    order.slice(order.indexOf(innIdx)).forEach(k => ((ours ? g.innings[k].plateAppearances : g.innings[k].defensiveEvents) || []).forEach((x, j) => { if (k !== innIdx || j > i) out.push(x); }));
    return out;
  }
  function pitcherRun(g, innIdx, i) {
    const name = pitcherOf(g, g.innings[innIdx].defensiveEvents[i]);
    const list = after(g, innIdx, i, false);
    const end = list.findIndex(e => pitcherOf(g, e) !== name);
    return end < 0 ? list : list.slice(0, end);
  }
  // 這一筆之前最後一位投手（插入、新增時的預設；整場還沒有紀錄就是先發投手）。
  function pitcherBefore(g, innIdx, i) {
    let name = g.pitcherName || '';
    for (const k of R.inningOrder(g)) {
      if (R.ourBat(g, g.innings[k])) continue;
      const list = g.innings[k].defensiveEvents || [];
      (k === innIdx ? list.slice(0, i) : list).forEach(e => { name = pitcherOf(g, e); });
      if (k === innIdx) break;
    }
    return name;
  }
  // 換人：同一棒從這個打席起、名字還是原本那個人的打席（到下一次換人為止）。
  const slotOf = p => Number(p.slot || p.batterOrder) || 0;
  function batterRun(g, innIdx, i) {
    const pa = g.innings[innIdx].plateAppearances[i];
    const list = after(g, innIdx, i, true).filter(p => slotOf(p) === slotOf(pa));
    const end = list.findIndex(p => p.batterName !== pa.batterName);
    return end < 0 ? list : list.slice(0, end);
  }
  // 說明句是自動寫的就重寫；自己打的字只把名字換掉。
  const rename = (p, name) => { const own = !p.desc || p.desc === S.descOf(p), was = p.batterName; p.batterName = name; p.desc = own ? S.descOf(p) : p.desc.split(was).join(name); };
  // 記成換人：這一棒從這個打席起換成 name，換人紀錄、目前打線一起改；先發打線保留。
  function substitute(g, innIdx, i, name) {
    const inn = g.innings[innIdx], pa = inn.plateAppearances[i], slot = slotOf(pa), out = pa.batterName;
    if (!g.startingLineup || !g.startingLineup.length) g.startingLineup = [...(g.lineup || [])];
    batterRun(g, innIdx, i).forEach(p => rename(p, name));
    rename(pa, name);
    const subs = g.substitutions = g.substitutions || [];
    const same = subs.find(s => Number(s.slot) === slot && s.outPlayer === out && s.inPlayer === name);
    const back = subs.findIndex(s => Number(s.slot) === slot && s.outPlayer === name && s.inPlayer === out);
    const gone = !(g.innings || []).some(x => (x.plateAppearances || []).some(p => slotOf(p) === slot && p.batterName === out));
    if (same) { same.inning = inn.inningNum; same.half = inn.topBottom; } // 換人記晚了：把時間點往前移
    else if (back >= 0 && gone) subs.splice(back, 1); // 換人記錯了、改回原本的人：拿掉那次換人
    else subs.push({inning: inn.inningNum, half: inn.topBottom, slot, outPlayer: out, inPlayer: name, timestamp: Date.now()});
    if (g.lineup && g.lineup[slot - 1] === out) g.lineup[slot - 1] = name;
  }
  const scopeSeg = (value, one, many, label) => `<div class="v2s-group"><span class="v2s-label">${label}</span><div class="v2s-seg v2r-scope" role="radiogroup" aria-label="${label}">${[['one', one], ['many', many]].map(([v, text]) => `<button type="button" role="radio" aria-checked="${value === v}" data-r="set" data-k="scope" data-v="${v}">${text}</button>`).join('')}</div></div>`;

  // ---------- 半局（WO-21b RG-10） ----------
  function nextHalf(g) {
    for (let n = 1; ; n++) for (const half of ['top', 'bottom']) if (!(g.innings || []).some(x => x.inningNum === n && x.topBottom === half)) return {inningNum: n, topBottom: half};
  }
  const sortHalves = g => g.innings.sort((a, b) => (a.inningNum - b.inningNum) || ((a.topBottom === 'top' ? 0 : 1) - (b.topBottom === 'top' ? 0 : 1)));
  function addHalf(id) {
    const g = R.findGame(id);
    if (!g) return;
    const h = nextHalf(g);
    commit(id, game => { game.innings = game.innings || []; game.innings.push({...h, runs: 0, hits: 0, plateAppearances: [], defensiveEvents: []}); sortHalves(game); return true; }, `已補上 ${R.halfName(h.inningNum, h.topBottom)}`);
  }
  const emptyHalf = inn => !(inn.plateAppearances || []).length && !(inn.defensiveEvents || []).length && !(Number(inn.runs) || 0);
  function delHalf(id, innIdx) {
    const g = R.findGame(id), inn = g && g.innings[innIdx];
    if (!inn || !emptyHalf(inn)) return;
    commit(id, game => { game.innings.splice(innIdx, 1); return true; }, `已刪掉 ${R.halfName(inn.inningNum, inn.topBottom)}`);
  }
  // 先攻後攻選錯（RG-12）：每個半局的上下對調，換人、守位紀錄的半局跟著改；誰得幾分不變。
  const flip = h => (h === 'top' ? 'bottom' : h === 'bottom' ? 'top' : h);
  function swapSides(g) {
    g.ourRole = g.ourRole === '先攻' ? '後攻' : '先攻';
    (g.innings || []).forEach(inn => { inn.topBottom = flip(inn.topBottom); });
    if (g.innings) sortHalves(g);
    [...(g.substitutions || []), ...(g.positionChanges || [])].forEach(s => { if (s.half) s.half = flip(s.half); });
    if (g.currentHalf) g.currentHalf = flip(g.currentHalf);
  }

  // 只重算被改的半局；值不同才寫（舊資料原樣保留）。
  function recount(g, inn) {
    const ours = R.ourBat(g, inn);
    const list = ours ? (inn.plateAppearances || []) : (inn.defensiveEvents || []);
    const runs = ours ? list.reduce((t, p) => t + (Number(p.runsScored) || 0), 0) : list.reduce((t, e) => t + (Number(e.runs) || 0), 0); // B154: never concatenate text
    const hits = ours ? list.filter(p => HITS.includes(p.result)).length : list.filter(e => e.type === 'HIT').length;
    if (window.scoreInput) window.scoreInput.recountOuts(list); // WO-21a：outsAtEnd 跟著 outsAdded 重算（同場記 recountHalfOuts）
    if ((Number(inn.runs) || 0) !== runs || inn.runs === undefined) inn.runs = runs;
    if ((Number(inn.hits) || 0) !== hits || inn.hits === undefined) inn.hits = hits;
  }
  const setIf = (obj, key, value) => { if (obj[key] !== value) obj[key] = value; };

  // ---------- 共用的 sheet 片段 ----------
  const chips = (key, list, value, label, tone) => `<div class="v2s-group" role="group" aria-label="${label}"><span class="v2s-label">${label}</span><div class="v2s-chips">${list.map(([v, text]) => `<button type="button" class="v2s-chip${tone ? ` tone-${tone(v)}` : ''}" data-r="set" data-k="${key}" data-v="${esc(v)}" aria-pressed="${String(v) === String(value)}">${esc(text)}</button>`).join('')}</div></div>`;
  const stepper = (key, value, max, label) => `<div class="v2s-group v2s-runs"><span class="v2s-label">${label}</span><div class="v2r-stepper"><button type="button" class="v2s-step" data-r="inc" data-k="${key}" data-d="-1" aria-label="${label}減一"${value <= 0 ? ' disabled' : ''}>−</button><b aria-live="polite">${value}</b><button type="button" class="v2s-step" data-r="inc" data-k="${key}" data-d="1" aria-label="${label}加一"${value >= max ? ' disabled' : ''}>＋</button></div></div>`;
  const foot = (adding, canDelete) => `<div class="v2r-sheet-foot v2r-save-bar">${canDelete ? '<button type="button" class="v2s-danger" data-r="del">刪除</button>' : ''}<button type="button" class="v2s-primary" data-r="save">${adding ? '新增' : '儲存'}</button></div>`;
  function form(state, render, handlers) {
    // 選單與文字欄在重畫前先記下來
    const read = () => R.ui.sheet.querySelectorAll('[data-f]').forEach(el => { state[el.dataset.f] = el.type === 'number' ? el.value : el.value; });
    return Object.assign({
      set: t => { read(); const k = t.dataset.k; state[k] = t.dataset.v; if (handlers.onSet) handlers.onSet(k); R.sheet.set(render()); },
      inc: t => { read(); const k = t.dataset.k; state[k] = Math.max(0, Math.min(state[`${k}Max`] ?? 4, (Number(state[k]) || 0) + Number(t.dataset.d))); R.sheet.set(render()); },
      read
    }, handlers);
  }

  // ---------- 打席（WO-21a：和場記同一套輸入——結果鍵盤、點球場落點、型態規則、出局數、句子、出局防呆） ----------
  // mode：'edit'＝改 plateAppearances[i]（原位置）；'insert'＝在第 i 筆之前插入；'append'＝加在半局最後（＋新增）。
  // 新增／插入：打者預設＝前一筆的下一棒，結果預設「未選」，沒選結果「新增」按不下去（RG-05，D1）。
  // 存檔前在副本上試算整場出局問題，只擋這次新造成的問題；擋下時原因寫在 sheet 裡，資料不動、不上傳（RG-02）。
  const S = window.scoreInput;
  const padV = code => (code === 'RO' ? 'OUT' : code); // 覆盤的結果值：跑者出局沿用 'OUT'
  const padCode = v => (v === 'OUT' || v === 'RUNNER_OUT' ? 'RO' : v);
  const problemsOf = g => new Set(S.outsProblems(g, (role, half) => R.ourBat({ourRole: role}, {topBottom: half})).map(p => p.key));
  function newProblems(before, draft) {
    const old = problemsOf(before);
    return S.outsProblems(draft, (role, half) => R.ourBat({ourRole: role}, {topBottom: half})).filter(p => !old.has(p.key));
  }
  function openPa(id, innIdx, i, mode) {
    if (R.isLive(id)) { R.toast(LIVE_MSG, 'warning'); return; }
    const g = R.findGame(id), inn = g && g.innings && g.innings[innIdx];
    if (!inn) return;
    const list0 = inn.plateAppearances || [];
    mode = mode || (i === null || i === undefined ? 'append' : 'edit');
    const adding = mode !== 'edit';
    const at = mode === 'append' ? list0.length : Number(i);
    const pa = adding ? null : list0[at];
    if (!adding && !pa) return;
    if (mode === 'insert' && !(at >= 0 && at <= list0.length)) return;
    const guess = adding ? S.nextBatter(g, innIdx, at, (role, half) => R.ourBat({ourRole: role}, {topBottom: half})) : null;
    const fallback = '廖仲毅'; // 舊版新增打席的預設名字（PO-106 保留）
    const origCode = pa ? S.paCode(pa) : '';
    const hasSpot = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.location && p.location !== 'C' && p.location !== 'Bases';
    const state = adding
      ? {code: '', batterName: (guess && guess.name) || (g.lineup && g.lineup[0]) || fallback, slot: (guess && guess.slot) || 1, traj: '', trajPicked: false, spot: null, runsScored: 0, why: ''}
      : {scope: 'one', code: origCode, batterName: pa.batterName, slot: pa.slot, traj: pa.trajectory, trajPicked: !!pa.trajectory && pa.trajectory !== 'none', spot: hasSpot(pa) ? {pos: pa.location, x: pa.x, y: pa.y} : null, spotTouched: false, runsScored: Number(pa.runsScored) || 0, why: ''};
    const needsSpot = code => !!code && !S.QUICK.has(code);
    const blocked = () => {
      const out = {};
      for (const [code] of S.OFF_PAD) {
        if (!adding && code === origCode) continue;
        const why = S.blockAt('pa', list0, at, code, adding ? 'insert' : 'replace');
        if (why) out[code] = why;
      }
      return out;
    };
    const fixTraj = () => {
      if (!needsSpot(state.code)) return;
      const rule = S.TRAJ_RULES[state.code];
      if (!state.trajPicked || !state.traj || state.traj === 'none' || (rule && !rule.includes(state.traj))) {
        state.traj = S.trajDefault(state.code, state.spot ? state.spot.pos : (S.HITS.includes(state.code) ? S.HIT_TRAJ_ZONE[state.code] : '2B'));
        state.trajPicked = false;
      }
    };
    // WO-21b（RG-08）：名字換成別棒以外的人，才可能是換人；別棒的人只是這一筆記錯。
    const canSub = () => !adding && origCode !== 'RO' && slotOf(pa) > 0 && slotOf(pa) < 90 && state.batterName !== pa.batterName && !(g.lineup || []).some((n, k) => n === state.batterName && k + 1 !== slotOf(pa));
    const subRest = adding ? 0 : batterRun(g, innIdx, at).length;
    const title = mode === 'edit' ? `編輯 ${esc(pa.batterName || '打席')}` : mode === 'insert' ? `在第 ${at + 1} 筆之前插入` : '新增打席';
    const render = () => {
      const off = blocked();
      const reasons = [...new Set(Object.values(off))];
      const trajs = ['grounder', 'line', 'fly'].concat(state.traj === 'popup' ? ['popup'] : []);
      const rule = S.TRAJ_RULES[state.code];
      const spotDot = state.spot ? [{x: state.spot.x, y: state.spot.y, tone: S.RESULT_TONE[state.code] || 'on'}] : [];
      return R.sheet.head(`${R.halfName(inn.inningNum, inn.topBottom)}・${title}`)
        + '<div class="v2r-form v2r-pa-form">'
        + `<label class="v2s-group v2r-field-row"><span class="v2s-label">打者</span><select class="v2r-select" data-f="batterName">${options(names(g, state.batterName), state.batterName)}</select></label>`
        + (adding ? '<p class="v2r-sub">預設是前一筆的下一棒</p>' : '')
        + (canSub() ? scopeSeg(state.scope, '只改這一筆', subRest ? `從這裡換人<small>後面 ${subRest} 個打席一起改</small>` : '從這裡換人', '怎麼改') : '')
        + `<div class="v2s-group"><span class="v2s-label">${state.code ? '結果' : '結果（未選）'}</span>`
        + `<div class="v2l-pad v2l-pad5 v2r-pad" role="group" aria-label="打擊結果">${S.offKeys({blocked: off, attr: code => `data-r="set" data-k="result" data-v="${esc(padV(code))}"`, pressed: state.code, fb: false})}</div>`
        + (reasons.length ? `<p class="v2s-why v2r-why">${reasons.map(esc).join('；')}</p>` : '') + '</div>'
        + (needsSpot(state.code)
          ? '<div class="v2s-group"><span class="v2s-label">落點</span>'
            + `<div class="v2s-field v2r-spot">${S.fieldSvg(spotDot, true, ' data-r="spot"')}</div>`
            + `<p class="v2r-sub" data-v2r-loc>${state.spot ? `落點：${esc(state.spot.pos)} ${esc(S.POS_NAME[state.spot.pos] || '')}` : '點球場標落點（可略過）'}</p></div>`
            + `<div class="v2s-group"><span class="v2s-label">型態</span><div class="v2s-seg" role="radiogroup" aria-label="型態">${trajs.map(t => {
              const dis = rule && !rule.includes(t);
              return `<button type="button" role="radio" aria-checked="${state.traj === t}" data-r="set" data-k="traj" data-v="${t}"${dis ? ' disabled' : ''}>${esc(S.TRAJ_LABEL[t] || TRAJ[t] || t)}</button>`;
            }).join('')}</div></div>`
          : '')
        + stepper('runsScored', state.runsScored, 4, '得分')
        + (state.why ? `<p class="v2s-why v2r-why" role="alert">${esc(state.why)}</p>` : '')
        + '</div>'
        + `<div class="v2r-sheet-foot v2r-save-bar">${adding ? '' : '<button type="button" class="v2s-danger" data-r="del">刪除</button>'}<button type="button" class="v2s-primary" data-r="save"${state.code ? '' : ' disabled'}>${adding ? '新增' : '儲存'}</button></div>`;
    };
    // 套用這次的輸入，回傳要存的紀錄（不碰原資料）。
    function build() {
      const lineup = g.lineup || [];
      const rec = adding
        ? {playId: (state.code === 'RO' ? 'play_runner_' : 'play_') + Date.now(), batterName: state.batterName, slot: state.slot, result: '', trajectory: '', location: null, x: null, y: null, runsScored: 0, outsAdded: 0, outsAtEnd: 0, desc: ''}
        : JSON.parse(JSON.stringify(pa));
      // 換打者時棒次跟著改（新增／插入和修改既有紀錄一致；換成名單外的人就保留原棒次）。
      const batterChanged = adding ? !!guess && state.batterName !== guess.name : state.batterName !== pa.batterName;
      if (batterChanged && !(state.scope === 'many' && canSub()) && lineup.includes(state.batterName)) rec.slot = lineup.indexOf(state.batterName) + 1;
      rec.batterName = state.batterName;
      rec.runsScored = Number(state.runsScored) || 0;
      const changed = adding || state.code !== origCode;
      if (changed) S.applyResult(rec, state.code);
      else if (state.code === 'RO') { rec.result = 'OUT'; rec.isRunnerOut = true; rec.location = 'Bases'; rec.trajectory = 'none'; if (!Number.isFinite(rec.x)) { rec.x = 0.5; rec.y = 0.7; } rec.outsAdded = 1; }
      else rec.outsAdded = S.outsFor(state.code); // RG-01：舊紀錄的 outsAdded 跟結果對齊
      if (needsSpot(state.code)) {
        if (state.traj && rec.trajectory !== state.traj) rec.trajectory = state.traj;
        if (state.spot && (changed || state.spotTouched)) { rec.location = state.spot.pos; rec.x = state.spot.x; rec.y = state.spot.y; }
        if (changed || state.spotTouched) rec.desc = S.paDesc(rec);
      }
      if (!changed && state.code === 'HR' && (Number(pa.runsScored) || 0) !== rec.runsScored) rec.desc = S.paDesc(rec); // 全壘打的句子含得分
      if (!changed && batterChanged) rec.desc = S.descOf(rec); // 換打者：說明句換成新名字（和改結果同一個函式）
      return rec;
    }
    const place = (half, rec) => {
      if (!half.plateAppearances) half.plateAppearances = [];
      if (mode === 'edit') half.plateAppearances[at] = rec;
      else half.plateAppearances.splice(Math.min(at, half.plateAppearances.length), 0, rec);
    };
    const h = form(state, render, {
      set: t => {
        h.read();
        const k = t.dataset.k, v = t.dataset.v;
        if (k === 'scope') state.scope = v;
        else if (k === 'result') { state.code = padCode(v); state.why = ''; fixTraj(); }
        else if (k === 'traj') { state.traj = v; state.trajPicked = true; }
        R.sheet.set(render());
      },
      spot: (t, event) => {
        if (!event || !Number.isFinite(event.clientX)) return;
        h.read();
        const p = S.pickFromPoint(t.closest('svg') || t, event.clientX, event.clientY);
        if (!p) return;
        state.spot = {pos: p.pos, x: p.x, y: p.y};
        state.spotTouched = true;
        fixTraj();
        R.sheet.set(render());
      },
      save: () => {
        h.read();
        if (!state.code) return;
        const rec = build(), sub = state.scope === 'many' && canSub();
        // RG-02：先在副本上試算，只擋這次新造成的出局問題。
        const draft = JSON.parse(JSON.stringify(g));
        place(draft.innings[innIdx], rec);
        S.recountOuts(draft.innings[innIdx].plateAppearances);
        const added = newProblems(g, draft);
        if (added.length) { state.why = `不能存：${[...new Set(added.map(p => p.text))].join('；')}`; R.sheet.set(render()); return; }
        commit(id, game => {
          const half = game.innings[innIdx];
          if (!half) return false;
          if (sub) substitute(game, innIdx, at, state.batterName);
          place(half, JSON.parse(JSON.stringify(rec)));
          recount(game, half);
          return true;
        }, sub ? `已記成換人：${state.batterName} 上場` : mode === 'edit' ? '已儲存' : mode === 'insert' ? '已插入打席' : '已新增打席');
      },
      del: () => commit(id, game => { const half = game.innings[innIdx]; half.plateAppearances.splice(at, 1); recount(game, half); return true; }, '已刪除打席')
    });
    h.change = el => { if (el.dataset.f === 'batterName') { h.read(); R.sheet.set(render()); R.ui.sheet.querySelector('[data-f="batterName"]')?.focus({preventScroll: true}); } };
    R.sheet.open('edit-pa', render(), h);
  }

  // ---------- 防守事件 ----------
  function openDef(id, innIdx, i, mode) {
    if (R.isLive(id)) { R.toast(LIVE_MSG, 'warning'); return; }
    const g = R.findGame(id), inn = g && g.innings && g.innings[innIdx];
    if (!inn) return;
    // WO-21b（RG-13）：mode 'insert'＝在第 i 筆之前插入；出局數由 recount 重算。
    const list0 = inn.defensiveEvents || [];
    const adding = i === null || i === undefined || mode === 'insert';
    const at = i === null || i === undefined ? list0.length : Number(i);
    const d = adding ? null : list0[at];
    if (!adding && !d) return;
    const rest = adding ? [] : pitcherRun(g, innIdx, at);
    const state = adding
      ? {type: 'GO', outsAdded: 1, runs: 0, pitcher: pitcherBefore(g, innIdx, at), desc: S.DEF_DESC.GO}
      : {scope: 'one', type: d.type, outsAdded: Number(d.outsAdded) || 0, runs: Number(d.runs) || 0, pitcher: d.pitcher || '', desc: d.desc || ''};
    state.outsAddedMax = 3; // B155: a triple play can be recorded
    const canRun = () => !adding && rest.length > 0 && !!state.pitcher && state.pitcher !== pitcherOf(g, d);
    const render = () => R.sheet.head(`${R.halfName(inn.inningNum, inn.topBottom)}・${mode === 'insert' ? `在第 ${at + 1} 筆之前插入` : adding ? '新增防守事件' : `編輯防守第 ${at + 1} 筆`}`)
      + '<div class="v2r-form">'
      + chips('type', DEF_TYPES.map(v => [v, DEF_NAME[v] || v]), state.type, '類型', v => TONE[v] || 'neutral')
      + stepper('outsAdded', state.outsAdded, 3, '出局')
      + stepper('runs', state.runs, 4, '失分')
      + `<label class="v2s-group v2r-field-row"><span class="v2s-label">投手</span><select class="v2r-select" data-f="pitcher"><option value=""${state.pitcher ? '' : ' selected'}>—</option>${options(names(g, state.pitcher), state.pitcher)}</select></label>`
      + (canRun() ? scopeSeg(state.scope, '只改這一筆', `從這裡換投<small>後面 ${rest.length} 筆一起改</small>`, '怎麼改') : '')
      + `<label class="v2s-group v2r-field-row"><span class="v2s-label">說明</span><input class="v2r-input" data-f="desc" maxlength="60" value="${esc(state.desc)}"></label>`
      + (state.why ? `<p class="v2s-why v2r-why" role="alert">${esc(state.why)}</p>` : '')
      + '</div>' + foot(adding, !adding);
    const h = form(state, render, {
      onSet: k => {
        state.why = '';
        if (k !== 'type') return;
        state.outsAdded = defaultOuts(state.type); // 換類型時出局數回到預設（同舊版）
        if (adding && (!state.desc || Object.values(S.DEF_DESC).includes(state.desc))) state.desc = S.DEF_DESC[state.type] || ''; // 新的一筆：說明跟著類型，不會留著「滾地刺殺」
      },
      save: () => {
        h.read();
        const desc = String(state.desc || '').trim();
        if (typeof rejectUnsafeText === 'function' && rejectUnsafeText(desc)) return;
        const apply = game => {
          const half = game.innings[innIdx];
          if (!half) return false;
          if (adding) {
            // 與舊版「＋新增防守事件」相同的預設物件（G-32），再套上這次的值。
            // WO-21b：投手預設改成前一筆的投手（換投之後補記才不會算到先發頭上）。
            const def = {id: 'def_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4), pitcher: game.pitcherName || '', type: 'GO', runs: 0, outsAdded: 1, outsAtEnd: 1, desc: '內野滾地刺殺 (+1 出局)'};
            def.pitcher = state.pitcher; def.type = state.type; def.runs = Number(state.runs) || 0; def.outsAdded = Number(state.outsAdded) || 0; def.desc = desc;
            if (!half.defensiveEvents) half.defensiveEvents = [];
            half.defensiveEvents.splice(Math.min(at, half.defensiveEvents.length), 0, def);
          } else {
            const e = half.defensiveEvents[at];
            if (state.scope === 'many' && canRun()) pitcherRun(game, innIdx, at).forEach(x => { x.pitcher = state.pitcher; });
            setIf(e, 'pitcher', state.pitcher);
            setIf(e, 'type', state.type);
            if ((Number(e.outsAdded) || 0) !== (Number(state.outsAdded) || 0)) e.outsAdded = Number(state.outsAdded) || 0;
            if ((Number(e.runs) || 0) !== (Number(state.runs) || 0)) e.runs = Number(state.runs) || 0;
            if ((e.desc || '') !== desc) e.desc = desc;
          }
          recount(game, half);
          return true;
        };
        // WO-21a（RG-02）：防守事件也先在副本上試算，只擋這次新造成的出局問題（例如第 4 個出局、2 出局後雙殺）。
        const draft = JSON.parse(JSON.stringify(g));
        apply(draft);
        const added = newProblems(g, draft);
        if (added.length) { state.why = `不能存：${[...new Set(added.map(p => p.text))].join('；')}`; R.sheet.set(render()); return; }
        commit(id, apply, mode === 'insert' ? '已插入防守事件' : adding ? '已新增防守事件' : state.scope === 'many' && canRun() ? `已記成換投：${state.pitcher}，共改 ${rest.length + 1} 筆` : '已儲存');
      },
      del: () => commit(id, game => { const half = game.innings[innIdx]; half.defensiveEvents.splice(at, 1); recount(game, half); return true; }, '已刪除防守事件')
    });
    h.change = el => { if (el.dataset.f === 'pitcher') { h.read(); R.sheet.set(render()); R.ui.sheet.querySelector('[data-f="pitcher"]')?.focus({preventScroll: true}); } };
    R.sheet.open('edit-def', render(), h);
  }

  // ---------- 比賽資訊 ----------
  function openInfo(id) {
    if (R.isLive(id)) { R.toast(LIVE_MSG, 'warning'); return; }
    const g = R.findGame(id);
    if (!g) return;
    const fs = g.finalScore || null;
    // R63: an unrecorded score opens as empty boxes (placeholder 「未記錄」), never as 0:0.
    const recorded = typeof isGameScoreRecorded === 'function' ? isGameScoreRecorded(g) : !!fs;
    const state = {role: g.ourRole || '', scope: 'one', opponent: g.opponent || '', date: g.date || '', tag: g.tag || '', pitcherName: g.pitcherName || '', us: fs && recorded ? String(fs.us ?? '') : '', opp: fs && recorded ? String(fs.opp ?? '') : ''};
    const input = (f, label, type, extra) => `<label class="v2s-group v2r-field-row"><span class="v2s-label">${label}</span><input class="v2r-input" data-f="${f}" type="${type}" value="${esc(state[f])}"${extra || ''}></label>`;
    // WO-21b（RG-12）：對調之後每一局的樣子，存之前先看。
    const preview = () => {
      const draft = JSON.parse(JSON.stringify(g));
      swapSides(draft);
      const nums = [...new Set((draft.innings || []).map(x => x.inningNum))].sort((a, b) => a - b);
      const row = half => {
        const ours = R.ourBat(draft, {topBottom: half});
        return `<tr><th scope="row">${ours ? R.US : esc(g.opponent || '對手')}</th>${nums.map(n => { const x = draft.innings.find(y => y.inningNum === n && y.topBottom === half); return `<td>${x ? Number(x.runs) || 0 : '—'}</td>`; }).join('')}</tr>`;
      };
      return `<p class="v2r-sub">存檔後改成我們${esc(state.role)}，每局的上下半對調，得分和紀錄都不變：</p><div class="v2r-table v2r-swap" tabindex="0" role="region" aria-label="對調後的逐局得分"><table><thead><tr><th scope="col">局</th>${nums.map(n => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>${row('top')}${row('bottom')}</tbody></table></div>`;
    };
    // 先發投手改了：之前記在原先發名下的防守紀錄（到換投為止）要不要一起改。
    const firstDef = () => { for (const k of R.inningOrder(g)) if (!R.ourBat(g, g.innings[k]) && (g.innings[k].defensiveEvents || []).length) return k; return -1; };
    const starterRun = () => { const k = firstDef(); if (k < 0 || !g.pitcherName || pitcherOf(g, g.innings[k].defensiveEvents[0]) !== g.pitcherName) return 0; return pitcherRun(g, k, 0).length + 1; };
    const canRun = () => !!state.pitcherName && state.pitcherName !== (g.pitcherName || '') && starterRun() > 0;
    const render = () => R.sheet.head('比賽資訊')
      + '<div class="v2r-form">'
      + input('opponent', '對手', 'text', ' maxlength="30"') + input('date', '日期', 'date', '') + input('tag', '標籤', 'text', ' maxlength="40"')
      + `<label class="v2s-group v2r-field-row"><span class="v2s-label">先發投手</span><select class="v2r-select" data-f="pitcherName"><option value=""${state.pitcherName ? '' : ' selected'}>—</option>${options(names(g, state.pitcherName), state.pitcherName)}</select></label>`
      + (canRun() ? scopeSeg(state.scope, '只改名字', `防守紀錄也改<small>到換投前 ${starterRun()} 筆</small>`, '怎麼改') : '')
      + (g.ourRole ? `<div class="v2s-group"><span class="v2s-label">我們是</span><div class="v2s-seg v2r-scope" role="radiogroup" aria-label="先攻或後攻">${['先攻', '後攻'].map(v => `<button type="button" role="radio" aria-checked="${state.role === v}" data-r="set" data-k="role" data-v="${v}">${v}</button>`).join('')}</div></div>${state.role !== g.ourRole ? preview() : ''}` : '')
      + `<div class="v2s-group v2r-score-row"><span class="v2s-label">比分</span><input class="v2r-input" data-f="us" type="number" inputmode="numeric" min="0" max="99" aria-label="${R.US}得分" placeholder="未記錄" value="${esc(state.us)}"><span>:</span><input class="v2r-input" data-f="opp" type="number" inputmode="numeric" min="0" max="99" aria-label="對手得分" placeholder="未記錄" value="${esc(state.opp)}"></div>`
      + (state.why ? `<p class="v2s-why v2r-why" role="alert">${esc(state.why)}</p>` : '')
      + '</div>' + foot(false, false);
    const h = form(state, render, {
      save: () => {
        h.read();
        const opponent = String(state.opponent).trim(), tag = String(state.tag).trim();
        if (typeof rejectUnsafeText === 'function' && rejectUnsafeText(opponent, tag)) return;
        const us = parseInt(state.us, 10), opp = parseInt(state.opp, 10);
        const bothSet = Number.isFinite(us) && Number.isFinite(opp), bothEmpty = String(state.us).trim() === '' && String(state.opp).trim() === '';
        // 只填一格：不存（空格當 0 會變成假比分），提示在 sheet 裡。
        if (!bothSet && !bothEmpty) { state.why = '比分要兩隊都填，或兩格都清空（未記錄）'; R.sheet.set(render()); return; }
        commit(id, game => {
          setIf(game, 'opponent', opponent);
          if (state.date) setIf(game, 'date', state.date);
          setIf(game, 'tag', tag);
          if (state.scope === 'many' && canRun()) { const k = firstDef(), list = [game.innings[k].defensiveEvents[0], ...pitcherRun(game, k, 0)]; list.forEach(e => { e.pitcher = state.pitcherName; }); }
          else if ((game.pitcherName || '') !== state.pitcherName && game.pitcherName) (game.innings || []).forEach(inn => (inn.defensiveEvents || []).forEach(e => { if (!e.pitcher) e.pitcher = game.pitcherName; })); // 沒寫投手的舊紀錄原本就算在先發名下
          if (state.role && game.ourRole && state.role !== game.ourRole) swapSides(game);
          if ((game.pitcherName || '') !== state.pitcherName) game.pitcherName = state.pitcherName;
          // R63: both scores typed in for a game whose score was not recorded -> a real score (0:0 included).
          if (!recorded && bothSet) { game.finalScore = {us, opp}; game.scoreTracked = true; return true; }
          // WO-21a（RG-22）：兩格都清空＝比分未記錄（不是 0:0）。只標 scoreTracked=false（scoreCheck → flagged-untracked），
          // finalScore 物件留著：舊畫面用「有沒有 finalScore」判斷比賽是否結束，刪掉會被當成進行中。
          if (bothEmpty) {
            if (recorded) game.scoreTracked = false;
            return true;
          }
          if (game.finalScore) {
            if ((Number(game.finalScore.us) || 0) !== us || game.finalScore.us === undefined) game.finalScore.us = us;
            if ((Number(game.finalScore.opp) || 0) !== opp || game.finalScore.opp === undefined) game.finalScore.opp = opp;
          } else game.finalScore = {us, opp};
          return true;
        }, '已儲存比賽資訊');
      }
    });
    h.change = el => { if (el.dataset.f === 'pitcherName') { h.read(); R.sheet.set(render()); R.ui.sheet.querySelector('[data-f="pitcherName"]')?.focus({preventScroll: true}); } };
    R.sheet.open('edit-info', render(), h);
  }

  window.reviewV2Edit = {openPa, openDef, openInfo, addHalf, delHalf, nextHalf, emptyHalf, names, options, slotOf, rename, queue, commit, undo, sync, recount, stats, idle: () => chain};
})();
