// ui-look.js — PO-336: the two looks. boot.js draws one at random on every open; here the tools panel lets the reader change
// it for this visit and lists where the aircraft photographs come from (their licences ask for author, licence and source).
(() => {
  const PHOTOS = [
    ["投手分析、數據分析", "協和號", "Lothar Weber", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:1984-10-01_West-Berlin_Flughafen_Berlin-Tegel_Air_France_Concorde_F-BVFA_a.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["指標說明、打線安排", "協和號", "Spaceaero2", "CC BY-SA 3.0", "https://commons.wikimedia.org/wiki/File:Concorde_1_94-9-5_kix_%28cropped%29.jpg", "https://creativecommons.org/licenses/by-sa/3.0/"],
    ["主頁", "F-16 雷鳥", "Tech. Sgt. Manuel Martinez", "公有領域", "https://commons.wikimedia.org/wiki/File:Thunderbirds_perform_at_Mountain_Home_Air_Force_Base_140919-F-RR679-504.jpg", ""],
    ["排行榜、投手分析", "F-16 雷鳥", "Tech. Sgt. Manuel Martinez", "公有領域", "https://commons.wikimedia.org/wiki/File:Thunderbirds_perform_in_the_Gulf_Coast_Salute_Air_Show_150412-F-RR679-671.jpg", ""],
    ["打線安排", "自強號 AT-3", "玄史生", "CC0", "https://commons.wikimedia.org/wiki/File:ROCAF_Thundertigers_AT-3_0846_Taxiing_at_Hualien_Air_Force_Base_Apron_20160813.jpg", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["比賽覆盤、隊史紀錄", "雷虎小組 AT-3", "ltdccba", "CC BY-SA 2.0", "https://commons.wikimedia.org/wiki/File:Thunder_Tiger_Aerobatics_Team_%2836585075102%29.jpg", "https://creativecommons.org/licenses/by-sa/2.0/"],
    ["雙人比較、球員名冊", "經國號 IDF", "玄史生", "CC0", "https://commons.wikimedia.org/wiki/File:Five_F-CK-1As_of_427th_Wing%2C_ROCAF_Flypast_over_Hualien_Air_Force_Base_20170923a.jpg", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["球員名冊", "幻象 2000", "總統府", "CC BY 2.0", "https://commons.wikimedia.org/wiki/File:07.02_%E7%B8%BD%E7%B5%B1%E5%B0%88%E6%A9%9F%E8%BF%94%E5%9C%8B%E6%99%82%2C%E7%A9%BA%E8%BB%8D%E5%B9%BB%E8%B1%A1%E6%88%B0%E6%A9%9F%E5%89%8D%E5%BE%80%E8%BF%8E%E6%8E%A5%E4%B8%A6%E8%AD%B7%E9%80%81%E8%BF%94%E5%9C%8B_%2827456693684%29.jpg", "https://creativecommons.org/licenses/by/2.0/"],
    ["隊史紀錄、排行榜", "A380", "Bahnfrend", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Emirates_Airbus_A380_A6-EOE_Perth_2024_%2801%29.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["全隊總覽、球員檔案、主頁", "747-8", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:Lufthansa_Boeing_747-8i_D-ABYC_departing_Boston_July_2026_4.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["數據分析", "特技飛機", "Matti Blume", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Paris_Air_Show_2019%2C_Le_Bourget_%28SIAE9619%29.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["球員檔案、雙人比較、數據分析", "A380", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:Etihad_Airbus_A380_A6-APH_during_cruise_over_Boston_Dec_2024.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["場記、版本紀錄、指標說明", "月亮與凝結尾", "Ilka Franz", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Moonraker.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["賽後和個人影片、開賽設定", "客機窗外", "Draceane", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Atlantsk%C3%BD_oce%C3%A1n,_asi_15N_45W,_let_KL743,_2023.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["雙人比較", "協和號", "Eric Salard", "CC BY-SA 2.0", "https://commons.wikimedia.org/wiki/File:F-BVFB_last_commercial_flight_05-31-2003_(16092025288).jpg", "https://creativecommons.org/licenses/by-sa/2.0/"],
    ["主頁、指標說明", "F-16", "Michael Seeley", "CC BY 2.0", "https://commons.wikimedia.org/wiki/File:F16_Demo_team_at_the_Melbourne_Air_and_Space_Show_(25575730604).jpg", "https://creativecommons.org/licenses/by/2.0/"],
    ["投手分析", "雷虎小組 AT-3", "ltdccba", "CC BY-SA 2.0", "https://commons.wikimedia.org/wiki/File:Thunder_Tiger_Aerobatics_Team_(36707830876).jpg", "https://creativecommons.org/licenses/by-sa/2.0/"],
    ["比賽覆盤", "雷虎小組 AT-3", "玄史生", "CC0", "https://commons.wikimedia.org/wiki/File:Three_Thundertigers_AT-3_Flight_over_Hsinchu_AFB_20151121.jpg", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["球員名冊", "幻象 2000", "玄史生", "CC BY-SA 3.0", "https://commons.wikimedia.org/wiki/File:ROCAF_Mirage_2000-5EI_2014_Flight_Demonstration_in_Ching_Chuang_Kang_AFB_20140719d.jpg", "https://creativecommons.org/licenses/by-sa/3.0/"],
    ["打線安排", "787", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:Etihad_Boeing_787-9_A6-BLJ_departing_Boston_March_2025_3.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["球員檔案", "787", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:EVA_Air_Boeing_787-10_B-17815_departing_Taoyuan_February_2026_1.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["全隊總覽", "A350", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:Air_France_Airbus_A350-900_F-HUVM_on_final_approach_to_Boston_July_2026_1.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["全隊總覽", "A380", "Alan Wilson", "CC BY-SA 2.0", "https://commons.wikimedia.org/wiki/File:Airbus_A380-861_%E2%80%98A6-EEW%E2%80%99_Emirates_(Dubai_Expo_livery)_(52193260672).jpg", "https://creativecommons.org/licenses/by-sa/2.0/"],
    ["排行榜", "747", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:China_Airlines_Cargo_Boeing_747-400F_B-18720_departing_Taoyuan_February_2026_2.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["場記、版本紀錄", "客機窗外", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:34%2C000_feet_over_the_Pacific_February_2026.jpg", "https://creativecommons.org/licenses/by/4.0/"],
    ["版本紀錄、場記", "客機窗外", "Olga Ernst", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Cloud_cover_over_France.jpg", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["比賽覆盤", "紅箭小組", "Tony Hisgett", "CC BY 2.0", "https://commons.wikimedia.org/wiki/File:Red_Arrows_Concorde_(3628597249).jpg", "https://creativecommons.org/licenses/by/2.0/"],
    ["隊史紀錄", "787", "4300streetcar", "CC BY 4.0", "https://commons.wikimedia.org/wiki/File:Etihad_Boeing_787-9_A6-BLJ_departing_Boston_March_2025_2.jpg", "https://creativecommons.org/licenses/by/4.0/"]
  ];
  const esc = window.escHtml || (s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])));
  const root = document.documentElement, now = () => root.classList.contains('art-sky') ? 'sky' : 'star';
  // PO-376: every page has its own photograph, and it used to start downloading only when the page was opened. Once the
  // first page is up, the other pages' photographs of this look are fetched one after another in idle time. The addresses
  // are read from the styles themselves: a hidden <body> per page answers what that page would show at this window size.
  const kept = new Map(); // url -> Image, kept so the browser does not drop them
  const PAGES = ['Profile', 'Games', 'Scorebook', 'Overview', 'Leaderboard', 'Compare', 'Health', 'Lineup', 'Analytics', 'Pitching', 'Records', 'Home', 'Glossary', 'Changelog'];
  const photosOf = () => {
    const box = document.createElement('div'); box.hidden = true;
    const probes = [...PAGES, 'Scorebook'].map((page, i) => { const b = document.createElement('body'); b.dataset.page = page; if (i === PAGES.length) b.className = 'v2-setup-on'; box.append(b); return b; });
    root.append(box);
    const urls = probes.map(b => {
      const style = getComputedStyle(b), of = name => (/url\(["']?([^"')]+)/.exec(style.getPropertyValue(name)) || [])[1];
      return now() === 'sky' || b.dataset.page === 'Home' ? of('--a-photo') : of('--scene-url');
    });
    box.remove();
    return [...new Set(urls.filter(Boolean))];
  };
  const link = navigator.connection;
  let round = 0;
  const fetchPhotos = () => {
    if (link && (link.saveData || /(^|-)2g$/.test(link.effectiveType || ''))) return; // the reader asked to save data
    const mine = ++round, queue = photosOf().filter(url => !kept.has(url));
    const next = () => {
      const url = mine === round && queue.shift(); if (!url) return;
      const img = new Image();
      img.fetchPriority = 'low'; img.decoding = 'async';
      img.onload = next; img.onerror = () => { kept.delete(url); next(); };
      kept.set(url, img); img.src = url;
    };
    next(); next(); next(); // three at a time
  };
  const idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, {timeout: 1000}) : setTimeout(fn, 200));
  const whenUp = () => (root.classList.contains('fl-booting') ? setTimeout(whenUp, 100) : idle(fetchPhotos));
  if (document.readyState === 'complete') whenUp(); else window.addEventListener('load', whenUp, {once: true});
  let turned = 0; // a rotated phone or a resized window can use other photographs
  window.addEventListener('resize', () => { clearTimeout(turned); turned = setTimeout(() => idle(fetchPhotos), 600); }, {passive: true});
  const mount = () => {
    const tools = document.querySelector('#flTools'); if (!tools || tools.querySelector('[data-k="look"]')) return !!tools;
    const group = document.createElement('div');
    group.className = 'fl-tools-group'; group.dataset.k = 'look';
    group.innerHTML = `<h3>背景</h3><div class="ua-looks" role="group" aria-label="背景"><button type="button" data-look="star">星空</button><button type="button" data-look="sky">藍天</button><button type="button" data-art-next>換一組照片</button></div>
      <p class="ua-note">每次打開網站會隨機換一種，每種有三組照片。</p>
      <details class="ua-credits"><summary>飛機照片來源</summary><p class="ua-note">照片經過裁切和調色。</p><ul>${PHOTOS.map(([page, what, who, licence, url, licenceUrl]) => `<li>${esc(page)}：<a href="${esc(url)}" target="_blank" rel="noopener">${esc(what)}</a>，${esc(who)}，${licenceUrl ? `<a href="${esc(licenceUrl)}" target="_blank" rel="noopener">${esc(licence)}</a>` : esc(licence)}</li>`).join('')}</ul><p>照片都裁切並縮小過，上面加了一層深藍色。</p></details>`;
    const mark = () => group.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.look === now())));
    group.addEventListener('click', event => {
      if (event.target.closest('[data-art-next]')) { // PO-438: the next of the three picture sets, kept for this visit
        const next = root.dataset.art = String((Number(root.dataset.art) + 1) % 3);
        try { sessionStorage.setItem('fl_art', next); } catch (error) { /* private mode */ }
        idle(fetchPhotos); return;
      }
      const look = event.target.closest('[data-look]')?.dataset.look; if (!look) return;
      root.classList.remove('art-star', 'art-sky'); root.classList.add('art-' + look);
      try { sessionStorage.setItem('fl_look', look); } catch (error) { /* private mode */ }
      mark();
      idle(fetchPhotos);
    });
    mark();
    const status = tools.querySelector('[data-k="status"]');
    if (status) status.before(group); else tools.append(group);
    return true;
  };
  if (!mount()) document.addEventListener('DOMContentLoaded', mount, {once: true});
})();
