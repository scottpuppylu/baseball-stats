(function() {
  const panel = document.getElementById('panelHealth');
  let selected = '', dirty = false;
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const zodiacIcons = {'牡羊座':'♈','金牛座':'♉','雙子座':'♊','巨蟹座':'♋','獅子座':'♌','處女座':'♍','天秤座':'♎','天蠍座':'♏','射手座':'♐','摩羯座':'♑','水瓶座':'♒','雙魚座':'♓'};
  function birthdayInfo(profile = {}) {
    const age = PlayerHealth.age(profile.birthDate || '');
    const sign = PlayerHealth.zodiac(profile.birthDate || '');
    return {age:age === null ? '年齡未填寫' : `${age} 歲`, sign:sign ? `${zodiacIcons[sign]} ${sign}` : '星座未填寫'};
  }
  const THROWS = {R:'右投',L:'左投',B:'雙投'};
  // Batting side is the only field the statistics use, so an unset one is called out.
  function handedness(profile = {}) {
    const bats = ['R','L','S'].includes(profile.bats) ? PlayerHealth.BATS[profile.bats] : '';
    if (!bats) return {text:'打擊側未設定', missing:true};
    return {text:THROWS[profile.throws] ? `${THROWS[profile.throws]}・${bats}` : bats, missing:false};
  }
  const inputClass = 'w-full min-w-0 bg-slate-950 border border-slate-700 text-slate-100 rounded-lg px-3 py-2 text-sm';
  panel.innerHTML = `<section class="fl-health-edit bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
    <h2 class="text-xl text-white font-black">編輯球員資料</h2>
    <p class="text-sm text-slate-400">打擊慣用側用來判定拉打／推打；其他欄位僅作紀錄，可留空。</p>
    <label class="block text-sm text-slate-300">球員<select data-health-player class="${inputClass} mt-1"></select></label>
    <div data-health-identity class="flex items-center gap-3 text-white font-bold"></div>
    <form data-health-form class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label class="block text-sm text-slate-300">身高（cm）<input name="heightCm" type="number" min="50" max="250" step="0.1" inputmode="decimal" class="${inputClass} mt-1" placeholder="未填寫"></label>
        <label class="block text-sm text-slate-300">體重（kg）<input name="weightKg" type="number" min="10" max="300" step="0.1" inputmode="decimal" class="${inputClass} mt-1" placeholder="未填寫"></label>
        <label class="block text-sm text-slate-300">打擊慣用側<select name="bats" class="${inputClass} mt-1">${Object.entries(PlayerHealth.BATS).map(([v,t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label class="block text-sm text-slate-300">傳球慣用手<select name="throws" class="${inputClass} mt-1"><option value="U">未設定</option><option value="R">右手</option><option value="L">左手</option><option value="B">雙手</option></select></label>
        <label class="block text-sm text-slate-300">出生年月日<input name="birthDate" type="date" min="1900-01-01" max="${PlayerHealth.today()}" class="${inputClass} mt-1"></label>
        <div class="text-sm text-slate-300 self-end pb-2" data-health-birthday></div>
      </div>
      <p class="text-xs text-slate-400">修改打擊側後，未個別指定側別的打席會立即重算；左右開弓者請在場記或歷史編輯指定每個打席的實際側。</p>
      <div class="fl-health-actions flex flex-wrap gap-2"><button type="submit" class="bg-sky-600 text-white font-bold px-4 py-2 rounded-lg text-sm">儲存並同步</button><button type="button" data-health-reset class="bg-slate-800 text-slate-200 px-4 py-2 rounded-lg text-sm">還原未儲存輸入</button><button type="button" data-health-retry class="bg-amber-700 text-white px-4 py-2 rounded-lg text-sm hidden">重試待同步資料</button></div>
      <p data-health-status role="status" aria-live="polite" class="text-sm text-amber-300"></p>
    </form>
  </section><section class="fl-health-list bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-3"><div class="fl-health-head flex items-center justify-between gap-2"><h3 class="font-bold text-slate-100">球員名冊</h3><button type="button" data-health-add class="fl-fold-toggle shrink-0">＋新增球員</button></div><div data-health-add-slot></div><p data-health-summary class="text-sm"></p><div data-health-roster class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"></div></section>`;
  // WO-20 G2 (R8, G1 RS-01/02): the roster comes first (desktop already places it left by grid), and 「＋新增球員」 sits
  // at its top right. It opens the same form as 總覽 → 管理 (#addPlayerForm, moved here while this page is open).
  panel.prepend(panel.querySelector('.fl-health-list'));
  const addForm = document.getElementById('addPlayerForm');
  const addHome = addForm && {parent: addForm.parentElement, next: addForm.nextSibling};
  const returnAddForm = () => {
    if (!addForm || !addHome || addForm.parentElement === addHome.parent) return;
    addForm.classList.add('hidden');
    addForm.querySelectorAll('input,select,button,textarea').forEach(el => { el.disabled = false; }); // this page's busy lock is not the form's
    addHome.parent.insertBefore(addForm, addHome.next && addHome.next.parentNode === addHome.parent ? addHome.next : null);
  };
  panel.querySelector('[data-health-add]').addEventListener('click', () => {
    if (!addForm) return;
    const slot = panel.querySelector('[data-health-add-slot]');
    if (addForm.parentElement !== slot) { slot.append(addForm); addForm.classList.remove('hidden'); }
    else addForm.classList.toggle('hidden');
    if (!addForm.classList.contains('hidden')) { addForm.querySelector('input')?.focus({preventScroll: true}); addForm.scrollIntoView({block: 'nearest'}); }
  });
  const form = panel.querySelector('form'), picker = panel.querySelector('[data-health-player]');
  const status = panel.querySelector('[data-health-status]');
  function state() {
    const s = PlayerHealthStore.status();
    panel.querySelectorAll('input,select,button').forEach(el => {el.disabled = !s.ready || s.busy;});
    form.querySelector('button[type="submit"]').disabled = !s.ready || s.busy;
    panel.querySelector('[data-health-retry]').classList.toggle('hidden',!s.pending);
    panel.querySelector('[data-health-retry]').disabled = !s.ready || s.busy;
    status.textContent = !s.ready ? '正在讀取雲端資料…' : s.busy ? '正在同步…' : s.pending ? `有 ${s.pending} 位球員的資料只保存在本機，請重試同步。` : dirty ? '有尚未儲存的輸入。' : ''; // KI-AUD1215-73: nothing to say when all is saved (one note stays, at the top)
  }
  function birth() {
    const date = form.elements.birthDate.value;
    const info = birthdayInfo({birthDate:date});
    panel.querySelector('[data-health-birthday]').textContent = PlayerHealth.validBirthDate(date) ? `${info.age} · ${info.sign}（一般日期區間，僅供趣味註記）` : '年齡與星座：未填寫';
  }
  function fill() {
    const p = PlayerHealthStore.data()[selected] || PlayerHealth.normalize();
    for (const key of ['heightCm','weightKg','bats','throws','birthDate']) form.elements[key].value = p[key] ?? '';
    panel.querySelector('[data-health-identity]').innerHTML = renderAvatarElement(selected,'health-player-avatar text-3xl') + `<span>${esc(selected)}</span>`;
    birth();
  }
  function render() {
    const roster = getAllAvailablePlayerNames();
    const names = [...new Set([...roster.teamNames,...roster.guestNames])];
    if (!names.includes(selected)) selected = names[0] || '';
    const profiles = PlayerHealthStore.data();
    const unset = names.filter(n => handedness(profiles[n]).missing).length;
    const summary = panel.querySelector('[data-health-summary]');
    summary.className = `text-sm ${unset ? 'text-slate-300' : 'text-emerald-300'}`; // AUDIT 11: not an orange warning
    summary.textContent = `打擊側已設定 ${names.length - unset}／${names.length} 位${unset ? '；沒設定的不算拉打、推打' : ''}。`; // G3 round 2 (AUDIT_1215 11): one short line
    picker.innerHTML = names.map(n => `<option value="${esc(n)}">${esc(n)}${roster.guestNames.includes(n) ? '（支援）' : ''}</option>`).join('');
    picker.value = selected;
    if (!dirty) fill();
    panel.querySelector('[data-health-roster]').innerHTML = names.map(n => {
      const profile = profiles[n] || {};
      const info = birthdayInfo(profile);
      // KI-AUD1215-70: a field that is not filled in is left out (no 「未填寫」 rows); the editor still shows what is missing.
      const facts = (...xs) => xs.filter(x => x && !x.includes('未填寫')).map(x => `<span>${x}</span>`).join('');
      const height = profile.heightCm == null ? '' : `身高 ${profile.heightCm} cm`;
      const weight = profile.weightKg == null ? '' : `體重 ${profile.weightKg} kg`;
      const hand = handedness(profile);
      return `<button type="button" data-health-name="${esc(n)}" aria-pressed="${n === selected}" class="health-roster-card fl-roster-row rounded-lg border ${n === selected ? 'border-sky-400 bg-sky-950/40' : 'border-slate-700'} p-3 text-sm text-left">
        ${renderAvatarElement(n,'health-player-avatar text-3xl')}
        <span class="health-roster-details">
          <span class="text-slate-100 font-bold block break-words">${esc(n)}</span>
          <span data-roster-birthday class="health-roster-facts text-xs text-slate-400">${facts(info.age, info.sign)}</span>
          <span data-roster-measurements class="health-roster-facts text-xs text-slate-300">${facts(height, weight)}</span>
          ${hand.missing ? '' : `<span data-roster-bats class="text-sky-300 block mt-1">${hand.text}</span>`}
        </span>
      </button>`;
    }).join('');
    state();
  }
  function choose(name) {
    if (dirty && name !== selected) { picker.value = selected; showToast('請先儲存或還原目前輸入，再切換球員','warning'); return; }
    selected = name; picker.value = name; fill(); markSelected(); state();
  }
  function markSelected() {
    panel.querySelectorAll('[data-health-name]').forEach(card => {
      const on = card.dataset.healthName === selected;
      card.setAttribute('aria-pressed',String(on));
      card.classList.toggle('border-sky-400',on); card.classList.toggle('bg-sky-950/40',on); card.classList.toggle('border-slate-700',!on);
    });
  }
  picker.addEventListener('change',() => choose(picker.value));
  panel.addEventListener('click',e => {
    const b = e.target.closest('[data-health-name]'); if (!b) return;
    const before = selected;
    choose(b.dataset.healthName);
    // The roster sits below the form; bring the form into view so the tap visibly opens that player.
    const identity = panel.querySelector('[data-health-identity]');
    const header = () => document.querySelector('header')?.getBoundingClientRect().bottom || 0;
    // Also when it is only partly visible (cut off by the header or the bottom edge).
    const hidden = () => { const box = identity.getBoundingClientRect(); return box.top < header() || box.bottom > innerHeight; };
    if (selected === before || !hidden()) return;
    identity.scrollIntoView({block:'center',behavior:'smooth'});
    // The browser drops a smooth scroll when the layout shifts meanwhile (a web font arriving, say): finish it directly.
    setTimeout(() => { if (identity.isConnected && hidden()) identity.scrollIntoView({block:'center',behavior:'auto'}); }, 700);
  });
  // WO-03 G3 v2: on phones the save bar is pinned to the bottom; a field that gets focus under it is scrolled to just above it.
  form.addEventListener('focusin', event => {
    const field = event.target, bar = form.querySelector('.fl-health-actions');
    if (!bar || !field.matches('input, select, textarea')) return;
    requestAnimationFrame(() => {
      if (!matchMedia((window.flBreakpoints || {}).phone || '(max-width: 767.98px)').matches || getComputedStyle(bar).position !== 'sticky') return;
      const b = bar.getBoundingClientRect(), r = field.getBoundingClientRect();
      if (r.bottom > b.top - 12) window.scrollBy(0, r.bottom - b.top + 16);
    });
  });
  form.addEventListener('input',() => {dirty=true; birth(); state();});
  form.addEventListener('change',() => {dirty=true; birth(); state();});
  panel.querySelector('[data-health-reset]').addEventListener('click',() => {dirty=false; fill(); state();});
  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      const raw = Object.fromEntries(new FormData(form));
      await PlayerHealthStore.save(selected,raw);
      dirty=false; render(); showToast('名冊資料已同步');
    } catch (error) { state(); status.textContent += ` ${error.message}`; showToast(`儲存未完成：${error.message}`,'error'); }
  });
  panel.querySelector('[data-health-retry]').addEventListener('click',async () => {
    try { await PlayerHealthStore.sync(); render(); showToast('待同步資料已上傳'); }
    catch(error) {state(); status.textContent += ` ${error.message}`;}
  });
  document.addEventListener('change',event => {
    if (!event.target.matches('[data-live-batting-side]') || !activeGame) return;
    currentPlayInput.battingSide = event.target.value;
    currentPlayInput.battingSideBatter = activeGame.lineup[activeGame.currentBatterIdx];
  });
  document.getElementById('btnTabHealth').addEventListener('click',() => switchMainTab('tabHealth'));
  function renderProfileHealth(agg) {
    const player = agg.players.find(p => p.name === selectedPlayerName);
    const column = document.querySelector('#playerProfileBio .flex-1.min-w-0.space-y-2');
    if (!player || !column) return;
    const profile = PlayerHealthStore.data()[player.name] || {};
    const info = birthdayInfo(profile);
    const block = document.createElement('div');
    block.dataset.profileHealth = '';
    block.className = 'pf-basics flex flex-wrap items-center gap-1.5 text-xs text-slate-300';
    // Only what is filled in; everything missing becomes one 「＋補資料」 that opens this player's editor (編輯球員資料).
    const side = handedness(profile), hasBirth = PlayerHealth.age(profile.birthDate || '') !== null;
    const values = [side.missing ? '' : side.text, profile.heightCm == null ? '' : `身高 ${profile.heightCm} cm`, profile.weightKg == null ? '' : `體重 ${profile.weightKg} kg`, hasBirth ? info.age : '', hasBirth && !info.sign.includes('未填寫') ? info.sign : ''].filter(Boolean);
    const missing = side.missing || profile.heightCm == null || profile.weightKg == null || !hasBirth;
    block.innerHTML = values.map(value => `<span class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1">${esc(value).replace(/^(身高 |體重 |\S+ (?=\S+座$))/, '<i class="pf-lab">$1</i>')}</span>`).join('')
      + (missing ? `<button type="button" class="pf-fill rounded-lg px-2 py-1" data-health-open="${esc(player.name)}" title="${esc(side.missing ? '打擊側未設定，拉打／推打無法判定' : '補上身高、體重、生日等資料')}">＋補資料</button>` : '');
    column.querySelector('[data-profile-health]')?.remove();
    column.prepend(block);
  }
  // 「＋補資料」: open 編輯球員資料 on that player.
  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('[data-health-open]');
    if (!button) return;
    const name = button.dataset.healthOpen;
    switchMainTab('tabHealth');
    const roster = getAllAvailablePlayerNames(); // {teamNames, guestNames}, not an array
    if ([...roster.teamNames, ...roster.guestNames].includes(name)) choose(name);
    requestAnimationFrame(() => panel.querySelector('[data-health-identity]')?.scrollIntoView({block: 'center'}));
  });
  siteHooks.after('renderPlayerProfile','player-health',renderProfileHealth);
  siteHooks.after('switchMainTab','player-health',tab => {if(tab==='tabHealth') render(); else returnAddForm();});
  siteHooks.after('renderAll','player-health',() => {if(!panel.classList.contains('hidden')) render();});
  window.addEventListener('player-health-status',state);
  render();
  renderProfileHealth(getAnalysisAgg());
})();
