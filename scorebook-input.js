// scorebook-input.js — 場記與覆盤共用的打席輸入（WO-21a）。
// 場記（scorebook-v2.js）和覆盤的編輯（review-v2/review-edit.js）用同一份：結果鍵、出局數、型態規則、落點換算、
// 句子、出局防呆。這裡的常數與函式是從 scorebook-v2.js 原樣搬出來的（場記行為不變）；新加的只有
// applyResult、blockAt、recountOuts、nextBatter、outsProblems、pickFromPoint、offKeys，給覆盤用。
// 比賽中的寫入仍走 app-scorebook.js 的 submitBattedBallPlay 等舊函式，這個檔不寫任何資料。
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // ---------- 結果與顏色（PO-34／F6；覆盤的結果標籤用同一份，B5 起從 window.uiV2.RESULT_TONE 讀） ----------
  // out＝紅（會出局的 9 個結果）、hit＝綠、on＝藍（保送、失誤上壘）、run＝琥珀（對方得分）。
  const RESULT_TONE = Object.freeze({
    K: 'out', '界外K': 'out', GO: 'out', FO: 'out', LO: 'out', SF: 'out', FC: 'out', DP: 'out', RO: 'out', OUT: 'out', RUNNER_OUT: 'out',
    '1H': 'hit', '2H': 'hit', '3H': 'hit', HR: 'hit', HIT: 'hit',
    BB: 'on', E: 'on',
    R1: 'run', R2: 'run', RUN: 'run'
  });
  const RESULT_NAME = {
    '1H': '一安', '2H': '二安', '3H': '三安', HR: '全壘打', BB: '保送', GO: '滾地出局', FO: '飛球接殺', LO: '平飛接殺', K: '三振', '界外K': '界外K',
    DP: '雙殺', FC: '野選', SF: '高飛犧牲打', RO: '跑者出局', OUT: '跑者出局', E: '失誤上壘'
  };
  const DEF_NAME = {K: '三振', GO: '滾地刺殺', FO: '接殺', DP: '雙殺', '界外K': '界外K', RUNNER_OUT: '跑者出局', BB: '保送', HIT: '被安打', E: '我方失誤', RUN: '失分'};
  // 進攻 5×3：所有結果都在主盤，沒有「更多」（PO-35／F7）。[代碼, 大字, 小字]
  // WO-06 R2（C1）：固定格位、同類相鄰——安打在第一列左四格，其他上壘（保送、失誤）是右上直排，出局全在左下一塊（K 和界外K 上下相鄰）。
  const OFF_PAD = [
    ['1H', '1H', '一安'], ['2H', '2H', '二安'], ['3H', '3H', '三安'], ['HR', 'HR', '全壘打'], ['BB', 'BB', '保送'],
    ['GO', '滾地', '出局'], ['FO', '飛球', '接殺'], ['LO', '平飛', '接殺'], ['K', 'K', '三振'], ['E', '失誤', '上壘'],
    ['DP', '雙殺', '兩出局'], ['FC', '野選', '出局'], ['SF', '高飛', '犧牲打'], ['界外K', '界外K', '三振'], ['RO', '跑者', '出局']
  ];
  const QUICK = new Set(['K', '界外K', 'BB', 'RO']); // 不用落點與型態，按下就記
  const HITS = ['1H', '2H', '3H', 'HR'];
  // 和 index.html 的 TRAJECTORY_RULES 相同（舊版才是準則；原型的 FO 只能高飛、LO 只能平飛不採用）。
  const TRAJ_RULES = {GO: ['grounder'], FO: ['fly', 'line'], LO: ['line', 'fly'], SF: ['fly', 'line']};
  const TRAJ_LABEL = {grounder: '滾地', line: '平飛', fly: '高飛'};
  const INFIELD = ['P', 'C', '1B', '2B', '3B', 'SS'];
  const POS_NAME = {P: '投手', C: '捕手', '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外', SF: '自由/左中', RC: '右中', RF: '右外'};
  // 舊版 submitBattedBallPlay 的出局數表（9722-9726）
  const outsFor = code => (['GO', 'FO', 'LO', 'K', '界外K', 'FC'].includes(code) ? 1 : code === 'DP' ? 2 : code === 'SF' ? 1 : 0);
  const DEF_OUTS = type => (type === 'DP' ? 2 : ['GO', 'FO', 'K', '界外K', 'RUNNER_OUT'].includes(type) ? 1 : 0);

  // ---------- 球場（和舊版同一套 400×400 座標；落點存成 0–1，toFixed(3)） ----------
  // 守位判斷沿用舊版場記的落點分區（B8-3 起舊函式已移除，規則只留在這裡）。
  function zoneAt(x, y) {
    if (y > 340) return 'C';
    if (y > 230 && y <= 340 && x >= 160 && x <= 240) return 'P';
    if (y > 230 && y <= 340 && x > 240) return '1B';
    if (y > 230 && y <= 340 && x < 160) return '3B';
    if (y >= 180 && y <= 230 && x >= 200) return '2B';
    if (y >= 180 && y <= 230 && x < 200) return 'SS';
    if (y < 180) { if (x < 120) return 'LF'; if (x < 200) return 'SF'; if (x < 280) return 'RC'; return 'RF'; }
    return 'SS';
  }
  // B8-2（PROPOSAL §9）：1B／3B 往外移，字框（含描邊）不碰界外線；中心仍落在 zoneAt 的同一守位。
  const LABELS = [['C', 200, 392], ['P', 200, 308], ['1B', 314, 300], ['2B', 246, 214], ['3B', 86, 300], ['SS', 154, 214],
    ['LF', 85, 168], ['SF', 155, 118], ['RC', 245, 118], ['RF', 315, 168]];
  // extra（WO-21a，覆盤用）：加在 <svg> 上的屬性，例如 data-r；場記不傳，輸出和原本一樣。
  function fieldSvg(dots, interactive, extra) {
    const dotMarks = dots.map(d => `<circle class="v2f-dot tone-${d.tone}" cx="${(d.x * 400).toFixed(1)}" cy="${(d.y * 400).toFixed(1)}" r="7"/>`).join('');
    return `<svg class="v2f${interactive ? ' v2f-pick' : ''}" viewBox="0 40 400 352" preserveAspectRatio="xMidYMid meet"${interactive ? ' data-v2-field role="img" aria-label="球場，點一下標落點"' : ''}${extra || ''}>`
      + '<path class="v2f-grass" d="M 4.1 174.1 A 215 215 0 0 1 395.9 174.1 L 200 370 Z"/>'
      + '<path class="v2f-dirt" d="M 93.9 263.9 A 107.8 107.8 0 0 1 306.1 263.9 L 200 370 Z"/>'
      + '<line class="v2f-line" x1="200" y1="370" x2="4.1" y2="174.1"/><line class="v2f-line" x1="200" y1="370" x2="395.9" y2="174.1"/>'
      + '<polygon class="v2f-diamond" points="200,370 282.5,287.5 200,205 117.5,287.5"/>'
      + LABELS.map(([k, x, y]) => `<text class="v2f-label" x="${x}" y="${y}" text-anchor="middle">${k}</text>`).join('')
      // WO-06 R2（D）：外野方向字，放在全壘打牆外，不擋守位字與落點。
      // B8-2（PROPOSAL §9）：左右外野字原本壓在全壘打牆弧線上，往外上方移到牆外（字框離弧線 ≥4）。
      + [['左外野', 40, 84], ['中外野', 200, 76], ['右外野', 360, 84]].map(([t, x, y]) => `<text class="v2f-dir" x="${x}" y="${y}" text-anchor="middle">${t}</text>`).join('')
      + dotMarks
      + (interactive ? '<g class="v2f-mark" hidden><circle class="v2f-ring" r="14"/><circle class="v2f-core" r="3.5"/></g>' : '')
      + '</svg>';
  }
  // 落點：getScreenCTM().inverse() 換算成 400 座標（放大後也準），存法和舊版場記一樣（0–1，toFixed(3)）。
  // 回傳 {pos, x, y, px, py}；px／py 是 400 座標（畫標記用）。
  function pickFromPoint(svg, clientX, clientY) {
    const ctm = svg && svg.getScreenCTM && svg.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    const px = Math.max(0, Math.min(400, pt.x));
    const py = Math.max(0, Math.min(400, pt.y));
    return {pos: zoneAt(px, py), x: parseFloat((px / 400).toFixed(3)), y: parseFloat((py / 400).toFixed(3)), px, py};
  }

  // ---------- 型態與句子 ----------
  function trajDefault(code, pos) {
    if (TRAJ_RULES[code]) return TRAJ_RULES[code][0];
    if (!pos || INFIELD.includes(pos)) return 'grounder';
    return HITS.includes(code) ? 'line' : 'fly';
  }
  // 和 submitBattedBallPlay 同一套句子。WO-21a D2：沒有落點時和比賽中送出的寫法相同（不寫「null 方向」）。
  function paDesc(p) {
    const name = p.batterName;
    const loc = p.location;
    if (p.result === 'K') return `${name} 揮棒落空遭三振 (+1 出局)`;
    if (p.result === '界外K') return `${name} 兩好球後擊出界外球，界外三振出局 (+1 出局)`;
    if (p.result === 'BB') return `${name} 選到四壞球保送上壘`;
    if (p.result === 'HR') return `${name} 掃出中外野強勁大號全壘打！(+${p.runsScored} 分)`;
    if (p.result === '1H') return loc ? `${name} 擊出 ${loc} 方向一壘安打` : `${name} 擊出一壘安打`;
    if (p.result === '2H') return loc ? `${name} 掃出 ${loc} 平飛二壘安打` : `${name} 掃出平飛二壘安打`;
    if (p.result === '3H') return `${name} 擊出深遠三壘安打`;
    if (p.result === 'DP') return `${name} 擊出雙殺打 (+2 出局)`;
    if (p.result === 'FC') return `${name} 野手選擇上壘，壘上跑者出局 (+1 出局)`;
    return loc ? `${name} 擊出 ${loc} 方向 ${p.result}` : `${name} 擊出 ${p.result}`;
  }
  const runnerDesc = name => `壘上跑者 遭觸殺/刺殺出局 (+1 出局，${name} 仍在打擊區)`; // recordRunnerOut 的句子（沒有壘包資訊時）
  const DEF_DESC = {GO: '內野滾地刺殺 (+1 出局)', FO: '外野高飛/平飛接殺 (+1 出局)', K: '投手送出漂亮三振 K！(+1 出局)', '界外K': '投手好投逼出對手界外三振 (+1 出局)',
    DP: '內野俐落雙殺 DP！(+2 出局)', RUNNER_OUT: '我方守備觸殺/刺殺對方跑壘者出局 (+1 出局)', BB: '投手投出四壞保送', HIT: '被擊出安打', E: '我方失誤，打者上壘'};
  // WO-23 item 14: hits get no automatic spot any more; this only picks the default trajectory chip (unchanged).
  const HIT_TRAJ_ZONE = {'1H': '2B', '2H': 'LF', '3H': 'RC', HR: 'SF'};

  // ---------- 出局防呆 ----------
  // B8-5（PO-55c）：已 2 出局不能記雙殺、高飛犧牲打（按鍵 disabled，旁邊一行說明）；只看出局數，不看壘包（場記不追蹤跑者）。
  // 改一筆：看「那一筆之前的出局數」（照 recountHalfOuts 的算法），改了會讓這半局 outsAdded 加總超過 3 也不讓改。
  // outsFor／DEF_OUTS 的算法與資料結構都不變。
  const TWO_OUT_BLOCK = {DP: '雙殺', SF: '高飛犧牲打'};
  const twoOutNote = codes => `已 2 出局，不能記${codes.map(c => TWO_OUT_BLOCK[c]).join('、')}`;
  const blockedAtTwo = (kind, code, outs) => outs >= 2 && (kind === 'pa' ? code in TWO_OUT_BLOCK : code === 'DP');
  function outsBeforeRecord(list, ref) {
    let outs = 0;
    for (const item of list) { if (item === ref) break; outs = Math.min(3, outs + (item.outsAdded || 0)); }
    return outs;
  }
  // 跑者出局的判斷和 index.html isRunnerOutPlay／stats-core isRunnerOutRecord 相同。
  const isRunnerOutRecord = p => !!p && (p.result === 'RUNNER_OUT' || p.result === 'OUT' || p.isRunnerOut === true || /^play_runner_/.test(String(p.playId || '')));
  // 進攻紀錄的鍵：跑者出局（含舊版覆盤寫成 1H 的 play_runner_）一律是 RO。
  const paCode = p => (isRunnerOutRecord(p) ? 'RO' : p.result);
  const outsOfCode = (kind, code) => (kind === 'pa' ? (code === 'RO' || code === 'OUT' ? 1 : outsFor(code)) : DEF_OUTS(code));
  // 改成／插入 code 會不會被擋；擋下時回傳說明，否則 ''。mode 'replace'＝改 list[index]，'insert'＝在 index 之前插一筆新的。
  function blockAt(kind, list, index, code, mode) {
    const name = kind === 'pa' ? RESULT_NAME[code] : DEF_NAME[code];
    let before = 0;
    for (let k = 0; k < Math.min(index, list.length); k++) before = Math.min(3, before + (list[k].outsAdded || 0));
    if (blockedAtTwo(kind, code, before)) return `這一筆之前已 2 出局，不能記${name}`;
    const next = outsOfCode(kind, code);
    const old = mode === 'insert' ? 0 : ((list[index] && list[index].outsAdded) || 0);
    const total = list.reduce((sum, item, k) => sum + (mode !== 'insert' && k === index ? next : item.outsAdded || 0), 0) + (mode === 'insert' ? next : 0);
    if (total > 3 && next > old) return '這樣改會讓這半局超過 3 出局';
    return '';
  }
  function recBlock(kind, ref, list, code) {
    const name = kind === 'pa' ? RESULT_NAME[code] : DEF_NAME[code];
    if (blockedAtTwo(kind, code, outsBeforeRecord(list, ref))) return `這一筆之前已 2 出局，不能記${name}`;
    const next = kind === 'pa' ? outsFor(code) : DEF_OUTS(code);
    const total = list.reduce((sum, item) => sum + (item === ref ? next : item.outsAdded || 0), 0);
    if (total > 3 && next > (ref.outsAdded || 0)) return '這樣改會讓這半局超過 3 出局';
    return '';
  }
  // 依 outsAdded 逐筆重算 outsAtEnd（和 app-scorebook.js recountHalfOuts 同一個算法）；回傳半局出局數。
  function recountOuts(list) {
    let outs = 0;
    for (const item of list) { outs = Math.min(3, outs + (item.outsAdded || 0)); item.outsAtEnd = outs; }
    return outs;
  }
  // 整場的出局問題（同 app-review.js reviewOutsProblems 的兩條規則），每個問題帶一個不隨位置改變的 key：
  // 用紀錄本身（物件）或 playId／id 當鍵，插入一筆後舊問題不會被當成新問題。
  function outsProblems(game, isOurBat) {
    const out = [];
    (game && game.innings || []).forEach(inn => {
      const ours = isOurBat(game.ourRole, inn.topBottom);
      const list = (ours ? inn.plateAppearances : inn.defensiveEvents) || [];
      const half = `${inn.inningNum}${inn.topBottom}`;
      let outs = 0;
      list.forEach(item => {
        const code = ours ? item.result : item.type;
        if (outs >= 2 && (code === 'DP' || (ours && code === 'SF'))) out.push({key: `two:${half}:${item.playId || item.id || ''}:${code}`, text: `之前已 2 出局，不能記${code === 'DP' ? '雙殺' : '高飛犧牲打'}`});
        outs += Number(item.outsAdded) || 0;
      });
      if (outs > 3) out.push({key: `over:${half}`, text: '這樣改會讓這半局超過 3 出局'});
    });
    return out;
  }

  // 一筆打席的說明句：跑者出局用 runnerDesc，其餘用 paDesc。改結果、改打者都用這一個（WO-21a）。
  const descOf = ref => (isRunnerOutRecord(ref) ? runnerDesc(ref.batterName) : paDesc(ref));

  // ---------- 改一筆的連動（WO-21a：場記「全部紀錄改一筆」與覆盤共用） ----------
  // 改結果時跟著改：型態（TRAJ_RULES）、K／BB 與跑者出局的固定落點、捕手／壘上落點清除、outsAdded、desc。
  function applyResult(ref, code) {
    if (code === 'RO') {
      ref.result = 'OUT'; ref.isRunnerOut = true; ref.trajectory = 'none'; ref.location = 'Bases'; ref.x = 0.5; ref.y = 0.7;
      ref.outsAdded = 1;
      ref.desc = descOf(ref);
      return ref;
    }
    if (isRunnerOutRecord(ref)) { // 跑者出局改成打擊結果：拿掉跑者出局的標記（舊版 play_runner_ 的 id 也要換，否則仍被當成跑者出局）
      delete ref.isRunnerOut; delete ref.runnerBase;
      if (/^play_runner_/.test(String(ref.playId || ''))) ref.playId = String(ref.playId).replace(/^play_runner_/, 'play_');
      if (ref.location === 'Bases') ref.location = 'C';
    }
    ref.result = code;
    if (code === 'K' || code === '界外K' || code === 'BB') { ref.trajectory = 'none'; ref.location = 'C'; ref.x = 0.5; ref.y = 0.93; }
    else {
      const rule = TRAJ_RULES[code];
      if (!ref.trajectory || ref.trajectory === 'none' || (rule && !rule.includes(ref.trajectory))) ref.trajectory = trajDefault(code, ref.location);
      // WO-23 item 14: a strikeout/walk spot (C) is not a ball-in-play spot; clear it instead of inventing one (未記落點).
      if (ref.location === 'C' || ref.location === 'Bases') { ref.location = null; ref.x = null; ref.y = null; }
    }
    ref.outsAdded = outsFor(code);
    ref.desc = descOf(ref);
    return ref;
  }

  // ---------- 預設打者（WO-21a RG-05） ----------
  // 前一筆的下一棒：同半局前一筆；半局第一筆就找前面最近一個我方進攻半局的最後一筆；都沒有＝第 1 棒。
  // 前一筆是跑者出局時，打者還在打擊區（同一棒）。名字用這場在插入點之前、最近一次這一棒上場的人（中途換人時較準），
  // 沒有才用目前打線。
  function nextBatter(game, innIdx, index, isOurBat) {
    const lineup = (game && game.lineup) || [];
    const n = Math.max(1, lineup.length);
    const ours = inn => isOurBat(game.ourRole, inn.topBottom);
    const before = [];
    (game.innings || []).forEach((inn, a) => {
      if (a > innIdx || !ours(inn)) return;
      const list = inn.plateAppearances || [];
      (a === innIdx ? list.slice(0, Math.max(0, index)) : list).forEach(p => before.push(p));
    });
    const prev = before[before.length - 1];
    let slot = 1;
    if (prev) {
      const s = Number(prev.slot) || (lineup.indexOf(prev.batterName) + 1) || 0;
      slot = s ? (isRunnerOutRecord(prev) ? s : (s % n) + 1) : 1;
    }
    let name = '';
    for (let k = before.length - 1; k >= 0; k--) if (Number(before[k].slot) === slot && before[k].batterName) { name = before[k].batterName; break; }
    if (!name) name = lineup[slot - 1] || '';
    return {slot, name};
  }

  // ---------- 畫面片段：進攻結果鍵 ----------
  // opts.act／attr(code)：場記用 data-act="off"；覆盤傳自己的屬性。blocked：{code: 說明}；blockedSmall：被擋時的小字。
  // 場記呼叫時輸出和原本 renderPad 逐字相同。
  function offKeys(opts) {
    const {blocked = {}, attr, pressed, fb = true, blockedSmall = '不能記'} = opts;
    return OFF_PAD.map(([code, big, small]) => {
      const a = attr(code);
      const p = pressed === undefined ? '' : ` aria-pressed="${pressed === code}"`;
      return code in blocked
        ? `<button type="button" class="v2l-key v2l-key-off tone-${RESULT_TONE[code]}" ${a} disabled${p} aria-label="${esc(RESULT_NAME[code])}（${esc(blocked[code])}）"><b>${esc(big)}</b><small>${esc(blockedSmall)}</small></button>`
        : `<button type="button" class="v2l-key tone-${RESULT_TONE[code]}" ${a}${fb ? ' data-v2-fb data-v2-hap' : ''}${p} aria-label="${esc(RESULT_NAME[code])}"><b>${esc(big)}</b><small>${esc(small)}</small></button>`;
    }).join('');
  }

  window.scoreInput = Object.freeze({
    esc, RESULT_TONE, RESULT_NAME, DEF_NAME, OFF_PAD, QUICK, HITS, TRAJ_RULES, TRAJ_LABEL, INFIELD, POS_NAME, HIT_TRAJ_ZONE, TWO_OUT_BLOCK, DEF_DESC, LABELS,
    outsFor, DEF_OUTS, zoneAt, fieldSvg, pickFromPoint, trajDefault, paDesc, runnerDesc, descOf,
    twoOutNote, blockedAtTwo, outsBeforeRecord, recBlock, blockAt, isRunnerOutRecord, paCode,
    applyResult, recountOuts, outsProblems, nextBatter, offKeys
  });
})();
