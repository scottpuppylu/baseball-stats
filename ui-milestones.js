// 開發里程碑: how the site grew, at the top of 版本紀錄. Data and scores: milestones.js. Loaded by ui-app.js when the page opens.
// One line is bright (the chosen measure), the other eight stay faint; the x axis is one step per milestone, not per day,
// because the last weeks hold most of them. Rows, slider, arrows, chart and keyboard all move the same two values.
(function() {
  'use strict';
  const {STAGES, METRICS, state, score, now} = window.MILESTONES;
  const esc = v => String(v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const table = METRICS.map(m => STAGES.map((s, i) => score(m, i)));
  let metric = 0, stage = now;

  const arrow = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  function shell() {
    const list = window.CHANGELOG || [], day = v => { const d = /^v(\d\d)(\d\d)(\d\d)/.exec(v || ''); return d ? Date.UTC(2000 + +d[1], d[2] - 1, +d[3]) : 0; };
    const days = list.length ? Math.round((day(list[0].v) - day(list[list.length - 1].v)) / 864e5) + 1 : 0;
    return `<div class="ms-head">
        <h2 class="ms-title" id="msTitle">從一張成績表，<span>變成整場比賽都能記</span></h2>
        <p class="ms-sub">這個網站幫系壘記比賽、算成績，<span>看每個人強在哪。</span>${days ? `<span>上線 ${days} 天，共改了 ${list.length} 版。</span>` : ''}</p>
      </div>
      <div class="ms-main">
        <div class="ms-stage">
          <figure class="ms-shot"><button type="button" data-ms-open aria-label="放大看當時的畫面"><img alt="" width="480" height="935" decoding="async" data-ms-shot></button><figcaption><span data-ms-page></span><span>點一下放大</span></figcaption></figure>
          <div class="ms-plot">
            <div class="ms-now" aria-live="polite"><b data-ms-score></b><p><span data-ms-metric></span><span data-ms-change></span><span data-ms-weak></span></p></div>
            <div class="ms-chart" data-ms-chart></div>
            <p class="ms-key"><span>淡線是其他八項</span><span>虛線是預計</span></p>
          </div>
        </div>
        <div class="ms-step">
          <button type="button" data-ms-go="-1" aria-label="上一個里程碑">${arrow('M15 5l-7 7 7 7')}</button>
          <p><b data-ms-name></b><span data-ms-day></span></p>
          <button type="button" data-ms-go="1" aria-label="下一個里程碑">${arrow('M9 5l7 7-7 7')}</button>
        </div>
        <input class="ms-range" type="range" min="0" max="${STAGES.length - 1}" step="1" aria-label="選里程碑" data-ms-range>
        <dl class="ms-story" data-ms-story></dl>
        <dialog class="ms-big" data-ms-big aria-label="當時的畫面"><img alt="" width="480" height="935"><p></p></dialog>
      </div>
      <div class="ms-side">
        <h3 class="ms-pick">點一項，看它怎麼變</h3>
        <div class="ms-rows" role="group" aria-label="選一項看它的變化">${METRICS.map((m, k) => `<button type="button" class="ms-row" data-ms-row="${k}"><span>${esc(m.name)}</span><i><u></u></i><b></b><small></small></button>`).join('')}</div>
        <details class="ms-why"><summary data-ms-ask></summary><div data-ms-checks></div></details>
        <p class="ms-note">分數是自己評的。<span>每項有 10 個看得到的檢查，</span><span>做到一個得 10 分，</span><span>發現問題就往下修。</span></p>
      </div>`;
  }

  function chart(box) {
    const W = Math.max(160, Math.round(box.clientWidth)), H = Math.max(150, box.clientHeight), L = 30, R = 8, T = 10, B = 26;
    const n = STAGES.length, x = i => L + (W - L - R) * i / (n - 1), y = v => T + (H - T - B) * (1 - v / 100);
    const path = (row, a, b) => row.slice(a, b + 1).map((v, k) => `${k ? 'L' : 'M'}${x(a + k).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    const line = (row, cls) => `<path class="ms-line ${cls}" d="${path(row, 0, now)}"/>${now < n - 1 ? `<path class="ms-line is-plan ${cls}" d="${path(row, now, n - 1)}"/>` : ''}`;
    const text = (at, label, anchor, on) => `<text x="${at.toFixed(1)}" y="${H - 6}" text-anchor="${anchor}"${on ? ' class="is-on"' : ''}>${esc(label)}</text>`;
    // First day, the chosen one and the last one; a label that would touch the chosen one steps aside.
    const near = i => Math.abs(x(i) - x(stage)) < 58;
    const labels = [stage !== 0 && !near(0) ? text(x(0), STAGES[0].day, 'start') : '', stage !== n - 1 && !near(n - 1) ? text(x(n - 1), STAGES[n - 1].day, 'end') : '',
      text(x(stage), STAGES[stage].day, stage === 0 ? 'start' : stage > n - 3 ? 'end' : 'middle', true)];
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`${METRICS[metric].name}：${STAGES.map((s, i) => `${s.day} ${table[metric][i]}`).join('、')}`)}">
      ${[0, 50, 100].map(v => `<path class="ms-grid" d="M${L} ${y(v)}H${W - R}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      <path class="ms-at" d="M${x(stage).toFixed(1)} ${T}V${H - B}"/>
      ${table.map((row, k) => (k === metric ? '' : line(row, ''))).join('')}${line(table[metric], 'is-on')}
      <circle class="ms-dot" cx="${x(stage).toFixed(1)}" cy="${y(table[metric][stage]).toFixed(1)}" r="5"/>${labels.join('')}</svg>`;
    box.dataset.left = L; box.dataset.right = R;
  }

  const MARK = {yes: '做到', plan: '預計', lost: '退步', no: '還沒'};
  function checks(m) {
    if (!m.checks) return `<p class="ms-mean">${METRICS.filter(k => k.checks).map(k => `<span>${esc(k.name)} ${score(k, stage)}</span>`).join('')}</p><p class="ms-sub">八項加起來除以 8。點上面任一項，看它的 10 個檢查。</p>`;
    const order = {yes: 0, plan: 1, lost: 2, no: 3};
    return `<ul>${m.checks.map(c => [state(c, stage), c]).sort((a, b) => order[a[0]] - order[b[0]]).map(([s, [text, from, proof, more]]) => {
      const when = from && s !== 'no' ? `${STAGES.find(k => k.id === from).day}・` : '';
      const note = s === 'lost' ? more.why : s === 'no' && from ? `${STAGES.find(k => k.id === from).day} 才做到` : `${when}${proof}`;
      return `<li class="is-${s}"><em>${MARK[s]}</em><span>${esc(text)}<small>${esc(note)}</small></span></li>`; }).join('')}</ul>`;
  }

  function paint(host) {
    const m = METRICS[metric], s = STAGES[stage], v = table[metric][stage], prev = stage ? v - table[metric][stage - 1] : 0, $ = k => host.querySelector(`[data-ms-${k}]`);
    $('score').textContent = v;
    $('metric').textContent = m.name + (s.v ? '' : '（預計）');
    $('change').textContent = !stage ? '滿分 100' : prev ? `比前一個${prev > 0 ? '多' : '少'} ${Math.abs(prev)} 分` : '和前一個一樣';
    $('name').textContent = s.name; $('day').textContent = s.v ? `${s.day}・里程碑 ${stage + 1}／${now + 1}` : '還沒做・下一個里程碑';
    const low = METRICS.map((x, k) => k).slice(1).reduce((a, b) => (table[b][stage] < table[a][stage] ? b : a));
    $('weak').textContent = metric ? m.about : !stage ? '從這裡開始' : `最弱：${METRICS[low].name} ${table[low][stage]} 分`;
    const shot = $('shot'), fig = shot.closest('figure'); // the newest one stays, dimmed, for a milestone still to come
    shot.src = `assets/milestones/${(s.shot ? s : STAGES[now]).id}.webp`; fig.classList.toggle('is-plan', !s.shot);
    shot.alt = s.shot ? `${s.day} 的${s.shot}畫面` : ''; $('page').textContent = s.shot ? `當時的${s.shot}` : '現在的畫面';
    const range = $('range'); range.value = stage; range.setAttribute('aria-valuetext', `${s.day} ${s.name}`); range.style.setProperty('--at', `${stage / (STAGES.length - 1) * 100}%`);
    host.querySelector('[data-ms-go="-1"]').disabled = !stage; host.querySelector('[data-ms-go="1"]').disabled = stage === STAGES.length - 1;
    $('story').innerHTML = [[s.v ? '做了什麼' : '要做什麼', s.did], ['為什麼', s.why], ['難在哪', s.hard]].map(([k, t]) => `<div><dt>${k}</dt><dd>${esc(t)}</dd></div>`).join('');
    host.querySelectorAll('[data-ms-row]').forEach((row, k) => {
      const value = table[k][stage]; row.setAttribute('aria-pressed', String(k === metric)); row.querySelector('u').style.transform = `scaleX(${value / 100})`; row.querySelector('b').textContent = value;
      const diff = stage ? value - table[k][stage - 1] : 0; row.querySelector('small').textContent = diff ? `${diff > 0 ? '+' : '−'}${Math.abs(diff)}` : ''; });
    $('ask').textContent = `${m.name}為什麼是 ${v} 分`;
    $('checks').innerHTML = checks(m);
    chart($('chart'));
  }

  window.renderMilestones = function(host) {
    stage = now; metric = 0;
    host.innerHTML = shell(); paint(host);
    const go = i => { const next = Math.max(0, Math.min(STAGES.length - 1, i)); if (next !== stage) { stage = next; paint(host); } };
    host.addEventListener('click', event => {
      const step = event.target.closest('[data-ms-go]'), row = event.target.closest('[data-ms-row]'), plot = event.target.closest('[data-ms-chart]');
      const big = host.querySelector('[data-ms-big]');
      if (event.target.closest('[data-ms-big]')) big.close();
      else if (event.target.closest('[data-ms-open]')) {
        const from = host.querySelector('[data-ms-shot]'), to = big.querySelector('img'); to.src = from.src; to.alt = from.alt;
        big.querySelector('p').textContent = `${host.querySelector('[data-ms-page]').textContent}，名字都是假的。點一下關閉。`; big.showModal();
      }
      else if (step) go(stage + Number(step.dataset.msGo));
      else if (row) {
        metric = Number(row.dataset.msRow); paint(host);
        // On a phone the rows sit below the chart: bring the line that just changed back into view.
        const top = host.querySelector('.ms-now'), y = top.getBoundingClientRect().top;
        if (y < 0) top.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
      }
      else if (plot) { const r = plot.getBoundingClientRect(), l = +plot.dataset.left; go(Math.round((event.clientX - r.left - l) / (r.width - l - plot.dataset.right) * (STAGES.length - 1))); }
    });
    host.querySelector('[data-ms-shot]').addEventListener('error', event => { event.target.closest('figure').hidden = true; }); // offline: the pictures are not kept on the device
    host.querySelector('[data-ms-range]').addEventListener('input', event => go(Number(event.target.value)));
    const box = host.querySelector('[data-ms-chart]'); let size = '';
    new ResizeObserver(() => { const next = `${box.clientWidth}x${box.clientHeight}`; if (box.clientWidth && next !== size) { size = next; chart(box); } }).observe(box);
  };
})();
