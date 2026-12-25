/* 打線頁的「推薦」（WO-29）：今天建議的棒次清單。算法在 lineup-recommender.js；這裡只畫結果和按鈕。
   Loaded with the recommender the first time the page opens. Stores nothing of its own and never writes game data. */
(() => {
  'use strict';
  const section = document.getElementById('luRec'), board = document.getElementById('luBoard');
  if (!section || !board) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  const SAME = 0.05; // runs a game: less than this is shown as 「一樣」, the same rule as the rest of the site
  const PIN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const say = parts => parts.map(t => `<span>${t}</span>`).join('');
  const number = name => (typeof NAME_TO_JERSEY === 'object' && NAME_TO_JERSEY[name] != null ? `#${NAME_TO_JERSEY[name]} ` : '');
  const open = new Set(); // names whose detail is open
  let benchOpen = false;

  function headline(sim) {
    const locked = sim.lockedSlots.length, cost = sim.freeRuns - sim.runs;
    if (locked) return cost < SAME ? [`固定 ${locked} 人後，`, '和不固定一樣好'] : [`固定 ${locked} 人後，`, `每場少約 ${cost.toFixed(2)} 分`];
    const gain = sim.worstRuns == null ? 0 : sim.runs - sim.worstRuns;
    return gain < SAME ? ['今天這些人，', '怎麼排都一樣'] : ['比把強打者排後面，', `每場多約 ${gain.toFixed(2)} 分`];
  }
  // Beside the common order it is usually a tie: said here, so the title is never read as a gain on it (blank-user test, WO-29).
  function against(sim) {
    const out = sim.freeNames.filter(n => !sim.names.includes(n));
    if (out.length) return [`${out.join('、')}改坐板凳，`, '守位也跟著重排。'];
    if (sim.lockedSlots.length || sim.bookRuns == null) return ['用 60 分鐘的比賽模擬算的，'];
    const d = sim.runs - sim.bookRuns;
    return ['最強的三個人排第 1、2、4 棒，', Math.abs(d) < SAME ? '每場得分也一樣；' : `每場會${d > 0 ? '少' : '多'}約 ${Math.abs(d).toFixed(2)} 分；`];
  }
  const slots = (name, size, now) => `<label class="lu-slot"><span>固定在</span><select data-lu-slot="${esc(name)}" aria-label="${esc(name)} 固定在第幾棒"><option value="0">不固定</option>${
    Array.from({length: size}, (_, i) => `<option value="${i + 1}"${now === i + 1 ? ' selected' : ''}>第 ${i + 1} 棒</option>`).join('')}</select></label>`;

  function row(item, size, locks) {
    const {name} = item.player, m = item.model, on = open.has(name), locked = m.locked;
    const place = item.posInfo.isDh ? '指定打擊' : item.posInfo.label.replace(/ ?\(.*\)$/, '');
    const swap = locked ? '你固定在這一棒' : !Number.isFinite(m.loss) ? '其他棒次都固定了' : m.loss < SAME ? (m.same.length >= size - 1 ? '排第幾棒都一樣好' : `排第 ${(m.same.length ? m.same : [m.partnerSlot]).join('、')} 棒也一樣好`) : `換到別棒，每場少約 ${m.loss.toFixed(2)} 分`;
    const facts = [['長打率', statFix(item.player.slg, 3)], ['OPS', statFix(item.player.ops, 3)], ['OPS+', statFix(item.player.ops_plus, 1)], ['生涯打席', item.histPa],
      ['守位', item.posInfo.isDh ? '不守備' : `${place}・${item.posInfo.rankText.replace('優先守位', '順位')}`]];
    return `<li class="lu-row${locked ? ' is-locked' : ''}${on ? ' is-open' : ''}" data-lu-name="${esc(name)}">
      <button type="button" class="lu-main" aria-expanded="${on}"><b class="lu-no">${item.slot}</b>${renderAvatarElement(name, 'w-10 h-10 text-sm')}
        <span class="lu-who"><b>${number(name)}${esc(name)}</b><small>${esc(place)}</small></span>
        <span class="lu-num">${statFix(item.player.obp, 3)}</span><span class="lu-num lu-wide">${statFix(item.player.slg, 3)}</span><span class="lu-num lu-wide">${m.pa.toFixed(1)}</span></button>
      <button type="button" class="lu-pin" aria-pressed="${locked}" aria-label="${locked ? `放開${esc(name)}` : `把${esc(name)}固定在第 ${item.slot} 棒`}">${PIN}<span>${locked ? '已固定' : '固定'}</span></button>
      <div class="lu-more"${on ? '' : ' hidden'}><p>${say([`${swap}，`, `一場大約打 ${m.pa.toFixed(1)} 次。`])}</p>
        <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${slots(name, size, locks[name])}</div></li>`;
  }

  function short(have, size, kept) {
    const locks = Object.entries(kept);
    return `<h3 class="lu-say">${say([`今天點了 ${have} 個人，`, `還差 ${Math.max(1, 9 - have)} 個才排得出來`])}</h3>
      <p class="lu-note">${say(['至少要 9 個人，', '人到了就去「出席」點回來。'])}</p>
      ${locks.length ? `<p class="lu-note">${say(['固定的人還記著：', ...locks.map(([n, k]) => `${esc(n)}第 ${k} 棒`)])}</p>` : ''}
      <div class="lu-foot"><button type="button" data-lu-go="attend">去點出席</button>${size === 11 ? '<button type="button" data-lu-go="nodh">改成 10 棒</button>' : ''}</div>`;
  }

  const show = target => window.uiSections?.show(target);
  const attend = () => document.getElementById('attendanceGrid')?.closest('section');

  function draw() {
    const now = window.lineupRecNow && window.lineupRecNow();
    if (!now) return;
    const size = isDhEnabled ? 11 : 10;
    if (now.pending) {
      section.dataset.luState = board.querySelector('.lu-list') ? 'again' : 'waiting';
      const status = board.querySelector('.lu-status');
      if (status) status.textContent = '重新排…'; else if (!board.querySelector('.lu-list')) board.innerHTML = '<p role="status">正在排今天的棒次…</p>';
      return;
    }
    const {result, locks} = now;
    if (!result) {
      const present = Object.values(JERSEY_TO_NAME).filter(n => presentPlayersSet.has(n)).length;
      const none = !getFullAgg().players.length;
      section.dataset.luState = 'short';
      board.innerHTML = none ? '<p role="status">這段期間沒有打擊紀錄，換個日期範圍再看。</p>' : short(present, size, locks);
      return;
    }
    const {items, sim} = result;
    const before = new Map([...board.querySelectorAll('.lu-row')].map(li => [li.dataset.luName, li.getBoundingClientRect().top]));
    const focus = document.activeElement, held = board.contains(focus) && focus.closest('.lu-row') ? [focus.closest('.lu-row').dataset.luName, focus.className.split(' ')[0] || focus.tagName] : null;
    const bench = sim.present.filter(n => !sim.names.includes(n));
    section.dataset.luState = 'ready';
    board.innerHTML = `<h3 class="lu-say">${say(headline(sim))}</h3>
      <p class="lu-note">${say([...against(sim), '先攻、後攻排出來一樣。'])}<span class="lu-status" role="status"></span></p>
      ${items.length < size ? `<p class="lu-note">${say([`今天 ${items.length} 個人，先排 ${items.length} 棒，`, `再來 ${size - items.length} 個就排滿 ${size} 棒。`])}</p>` : ''}
      ${sim.ignoredLocks.length ? `<ul class="lu-skip">${sim.ignoredLocks.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="lu-head" aria-hidden="true"><span>棒次</span><span>上壘率</span><span class="lu-wide">長打率</span><span class="lu-wide">一場打幾次</span></div>
      <ol class="lu-list">${items.map(item => row(item, items.length, locks)).join('')}</ol>
      ${bench.length ? `<details class="lu-bench"${benchOpen ? ' open' : ''}><summary>沒排進去的 ${bench.length} 個人</summary><ul>${bench.map(n => `<li data-lu-name="${esc(n)}"><b>${number(n)}${esc(n)}</b>${slots(n, items.length, locks[n])}</li>`).join('')}</ul></details>` : ''}
      <div class="lu-foot"><button type="button" data-lu-go="custom">拿去自己改</button>${Object.keys(locks).length ? '<button type="button" data-lu-go="free">全部放開</button>' : ''}</div>`;
    if (held) [...board.querySelectorAll('.lu-row')].find(li => li.dataset.luName === held[0])?.querySelector(held[1] === 'SELECT' ? 'select' : `.${held[1]}`)?.focus({preventScroll: true});
    // Rows that changed place slide there, so the eye can follow who moved.
    if (before.size && !matchMedia('(prefers-reduced-motion: reduce)').matches) board.querySelectorAll('.lu-row').forEach(li => {
      const from = before.get(li.dataset.luName), by = from == null ? 0 : from - li.getBoundingClientRect().top;
      if (Math.abs(by) > 1) li.animate([{transform: `translateY(${by}px)`}, {transform: 'none'}], {duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)'});
    });
  }

  board.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const li = button.closest('.lu-row'), name = li?.dataset.luName;
    if (button.classList.contains('lu-main')) {
      const on = !open.has(name);
      if (on) open.add(name); else open.delete(name);
      li.classList.toggle('is-open', on);
      button.setAttribute('aria-expanded', String(on));
      li.querySelector('.lu-more').hidden = !on;
    } else if (button.classList.contains('lu-pin')) {
      const on = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(on)); // answers at once; the new order follows
      button.querySelector('span').textContent = on ? '已固定' : '固定';
      window.setLineupLock(name, on ? Number(li.querySelector('.lu-no').textContent) : 0);
    } else if (button.dataset.luGo === 'free') window.clearLineupLocks();
    else if (button.dataset.luGo === 'attend') show(attend());
    else if (button.dataset.luGo === 'nodh') window.setDhRule(false);
    else if (button.dataset.luGo === 'custom') {
      window.applyRecommendedToCustom();
      show(document.getElementById('customLineupPickersContainer')?.closest('section'));
    }
  });
  board.addEventListener('change', event => {
    if (event.target.dataset.luSlot) window.setLineupLock(event.target.dataset.luSlot, event.target.value);
  });
  board.addEventListener('toggle', event => { if (event.target.classList?.contains('lu-bench')) benchOpen = event.target.open; }, true);
  window.siteHooks.after('renderLineupAnalysis', 'ui-lineup', draw);
  draw();
})();
