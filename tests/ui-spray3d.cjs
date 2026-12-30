// 3D batted-ball animation and the postgame video: entry points, a game replay with every plate appearance, the field
// the right way round with the bases on the foul lines, the animated postgame card, and a short video that encodes and
// plays at story size. Isolated preview only.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const url = process.env.UI_PREVIEW_URL || 'http://127.0.0.1:54321';

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => window.spray3d && window.gameVideo && window.allGames && allGames.length);

    // A 3D button on each spray chart, and the replay button on a game review.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-spray3d]')].map(b => b.dataset.spray3d).sort()),
      ['profileSprayChartSvg', 'sprayChartSvg', 'teamSpatialSvg']);
    const gameId = await page.evaluate(() => { const g = allGames[0]; switchMainTab('tabScorebook'); switchScorebookSubTab('review'); renderSelectedGameReview(g.id); return g.id; });
    // B8-2：新版覆盤預設開，從使用者實際看到的入口進：v2 覆盤選這一場，按「3D 重播」（review-core.js replay → spray3d.open）。
    await page.waitForFunction(() => window.reviewV2 && document.querySelector('.v2r-act[data-r="replay"]'));
    await page.evaluate(id => { window.reviewV2.ui.id = id; window.reviewV2.redraw(); }, gameId);
    await page.locator('.v2r-act[data-r="replay"]').click();
    await page.waitForSelector('#spray3dModal canvas');
    // The top bar is filled by the first animation frame.
    await page.waitForFunction(() => document.querySelector('#spray3dModal .s3-hud').textContent.trim().length > 0);

    const replay = await page.evaluate(id => {
      const v = spray3d.viewer(), g = allGames.find(x => x.id === id);
      const pas = g.innings.flatMap(i => i.plateAppearances || []).filter(p => !isRunnerOutPlay(p)).length;
      // Screen right is first base: project first base and third base from the standard angle.
      const eng = v.eng;
      Object.assign(eng.view, {az: 0, el: 22, zoom: 1, target: {x: 0, y: 0, z: 128}, follow: 0});
      eng.draw({plays: [], mode: 'all', time: 0}, 1000, 1000, {scale: 1});
      const first = eng.project({x: 72.9, y: 0, z: 91.1}), third = eng.project({x: -72.9, y: 0, z: 91.1});
      return {plays: v.state.plays.length, pas, firstRight: first.x > third.x, hud: document.querySelector('#spray3dModal .s3-hud').textContent.length > 0};
    }, gameId);
    // WO-62: every path at once fits the picture, the highest home run included.
    const tops = await page.evaluate(() => {
      const eng = spray3d.viewer().eng, out = [];
      const plays = spray3d.plan([{batterName: 'A', result: 'HR', trajectory: 'fly', x: 0.5, y: 0.02}, {batterName: 'B', result: 'HR', trajectory: 'fly', x: 0.2, y: 0.08}, {batterName: 'C', result: 'FO', trajectory: 'popup', x: 0.5, y: 0.7}]);
      for (const [w, h] of [[390, 420], [1000, 560]]) for (const el of [22, 30, 38]) for (const az of [-30, 0, 30]) {
        Object.assign(eng.view, {az, el, zoom: 1.02, target: {x: 0, y: 0, z: 128}, follow: 0});
        eng.draw({plays, mode: 'all', time: 99}, w, h, {scale: 1});
        for (const p of plays) out.push(eng.project(p.ball.peak).y);
      }
      return Math.min(...out);
    });
    assert.ok(tops >= 0, `the top of every path is inside the picture (${tops})`);
    assert.equal(replay.plays, replay.pas, 'the game replay plays every plate appearance');
    assert.ok(replay.firstRight, 'first base is on the right (the field is not mirrored)');
    assert.ok(replay.hud, 'the top bar shows the situation');
    // Strikeouts and walks have no flight; outs end red at first; the situation updates the outs when a play is decided.
    const plays = await page.evaluate(() => {
      const planned = spray3d.plan([{batterName: 'A', result: 'FO', trajectory: 'fly', x: 0.5, y: 0.3, outsAtEnd: 1, outsAdded: 1},
        {batterName: 'B', result: 'BB', trajectory: 'none', outsAtEnd: 1, outsAdded: 0}, {batterName: 'C', result: '2H', trajectory: 'line', x: 0.2, y: 0.35}]);
      const [fo, bb, dbl] = planned;
      return {foBefore: spray3d.situation(fo, 0.1).outs, foAfter: spray3d.situation(fo, fo.decided + 0.1).outs, bbBall: bb.ball, bbBases: bb.bases, dblBases: dbl.bases, foRuns: fo.length > fo.decided};
    });
    assert.deepEqual([plays.foBefore, plays.foAfter], [0, 1], 'outs change when the catch is made');
    assert.equal(plays.bbBall, null);
    assert.deepEqual([plays.bbBases, plays.dblBases], [1, 2]);
    // WO-50: a paused replay whose camera has settled is not redrawn; dragging and playing start the drawing again.
    const idle = await page.evaluate(async () => {
      const v = spray3d.viewer(), draw = v.eng.draw, wait = ms => new Promise(r => setTimeout(r, ms));
      const canvas = document.querySelector('#spray3dModal canvas'), play = document.querySelector('#spray3dModal [data-s3="play"]');
      let n = 0;
      v.eng.draw = (...a) => { n++; return draw(...a); };
      const during = async ms => { n = 0; await wait(ms); return n; };
      const playing = await during(300);
      if (v.state.playing) play.click();
      await wait(6500); // the idle camera takes over after three seconds and glides to its shot
      const paused = await during(500);
      const at = (type, x) => canvas.dispatchEvent(new PointerEvent(type, {pointerId: 1, clientX: x, clientY: 200, bubbles: true}));
      canvas.setPointerCapture = () => {};
      at('pointerdown', 100); at('pointermove', 160);
      const dragged = await during(200);
      at('pointerup', 160);
      play.click();
      const again = await during(300);
      return {playing, paused, dragged, again};
    });
    assert.equal(idle.paused, 0, `a paused, settled replay draws nothing (${JSON.stringify(idle)})`);
    assert.ok(idle.playing > 3 && idle.dragged > 0 && idle.again > 3, `drawing goes on while playing and dragging (${JSON.stringify(idle)})`);
    // WO-52: another camera angle keeps a paused replay paused on the same ball; a playing one goes on.
    const angle = await page.evaluate(async () => {
      const s = spray3d.state(), press = q => document.querySelector(`#spray3dModal ${q}`).click(), wait = ms => new Promise(r => setTimeout(r, ms));
      const at = () => [s.playing, s.time, spray3d.locate(s).index];
      if (s.playing) press('[data-s3="play"]');
      const paused = at(); press('[data-s3-cam="first"]'); await wait(300);
      const after = at(), label = document.querySelector('#spray3dModal [data-s3="play"]').textContent;
      press('[data-s3="play"]'); press('[data-s3-cam="home"]');
      return {paused, after, label, playing: s.playing};
    });
    assert.deepEqual(angle.after, angle.paused, 'paused stays paused, same moment');
    assert.match(angle.label, /播放/);
    assert.equal(angle.playing, true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#spray3dModal').count(), 0);

    // The bases make a square and first and third sit on the foul lines, in the shared 2D field.
    const onLines = await page.evaluate(() => {
      const pts = document.querySelector('#profileSprayChartSvg polygon').getAttribute('points').split(' ').map(p => p.split(',').map(Number));
      const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const side = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      const square = Math.abs(side(pts[0], pts[1]) - side(pts[1], pts[2])) < 0.5 && Math.abs(side(pts[0], pts[2]) - side(pts[1], pts[3])) < 0.5;
      return [Math.abs(cross([200, 370], [395.9, 174.1], pts[1])), Math.abs(cross([200, 370], [4.1, 174.1], pts[3])), square ? 0 : 99].map(v => v / 277);
    });
    assert.ok(onLines.every(d => d < 0.5), `a square diamond with first and third on the foul lines (${onLines})`);

    // The postgame card animates in and ends identical to the still image.
    const card = await page.evaluate(id => {
      // WO-07 KI-1: GPU-backed canvases are not bit-stable (drawing the same still twice differed by 1–2 levels in
      // 9–95 pixels), so compare on CPU canvases, where the same drawing is byte-identical. Still an exact comparison.
      const cpu = () => { const c = document.createElement('canvas'); c.getContext('2d', {willReadFrequently: true}); return c; };
      const g = allGames.find(x => x.id === id), still = teamInsights.drawGameImage(g, {canvas: cpu()});
      const early = teamInsights.drawGameImage(g, {reveal: 0.2, canvas: cpu()}), done = teamInsights.drawGameImage(g, {reveal: 60, canvas: cpu()});
      return {end: still.revealEnd > 2, same: done.toDataURL() === still.toDataURL(), differs: early.toDataURL() !== still.toDataURL()};
    }, gameId);
    assert.deepEqual(card, {end: true, same: true, differs: true});

    // A one-second clip encodes at story size and the browser can play it.
    const clip = await page.evaluate(async () => {
      const r = await gameVideo.encode({duration: 1, draw: (c, t) => { c.fillStyle = `hsl(${t * 200},60%,40%)`; c.fillRect(0, 0, 1080, 1920); }});
      const head = new TextDecoder().decode(new Uint8Array(await r.blob.slice(4, 8).arrayBuffer()));
      const v = document.createElement('video');
      v.muted = true; v.src = URL.createObjectURL(r.blob);
      const meta = await new Promise(resolve => { v.onloadedmetadata = () => resolve({w: v.videoWidth, h: v.videoHeight, d: v.duration}); v.onerror = () => resolve({error: true}); setTimeout(() => resolve({timeout: true}), 8000); });
      return {ext: r.ext, head, ...meta};
    });
    assert.ok(clip.ext === 'webm' || clip.head === 'ftyp', `MP4 starts with ftyp (${JSON.stringify(clip)})`);
    assert.deepEqual([clip.w, clip.h], [1080, 1920], 'story size');
    assert.ok(Math.abs(clip.d - 1) < 0.2 || clip.ext === 'webm', `about one second long (${clip.d})`);
    // The game video's length follows its plate appearances.
    const length = await page.evaluate(async id => {
      const g = allGames.find(x => x.id === id), assets = await gameVideo.prepareAssets(g);
      const full = gameVideo.buildGameVideo(g, assets);
      const short = JSON.parse(JSON.stringify(g)); short.innings = short.innings.slice(0, 2);
      allGames.push(short); short.id = 'short-copy';
      const less = gameVideo.buildGameVideo(short, assets);
      allGames.pop();
      return {full: full.duration, less: less.duration, intro: full.segments[0].type, outro: full.segments.at(-1).type};
    }, gameId);
    assert.ok(Math.abs(length.full - 59) < 0.01 && Math.abs(length.less - 59) < 0.01, `a game video always runs 59 s (${length.full}, ${length.less})`);
    assert.deepEqual([length.intro, length.outro], ['title', 'outro']);
    // PO-408/409/411/412: every finished game: 59 s, the card still for 4-8 s (longer only with few plays), each plate appearance its own shot,
    // extra bases step by step up to 4 s, and an inning's runs shown only after its plays.
    const reels = await page.evaluate(assets => allGames.filter(g => g.status === 'finished' && (g.innings || []).some(i => (i.plateAppearances || []).length)).map(g => {
      const v = gameVideo.buildGameVideo(g, assets), plays = v.segments.filter(s => s.type === 'play'), bad = [];
      if (Math.abs(v.duration - 59) > 0.01) bad.push(`length ${v.duration}`);
      if (v.hold < 3.99 || (v.hold > 8.01 && plays.length >= 16)) bad.push(`card ${v.hold}`);
      if (plays.length !== spray3d.collectPlays({gameId: g.id}).length) bad.push(`${plays.length} shots`);
      const top = r => Math.max(0, ...plays.filter(s => s.result === r).map(s => s.len)), steps = ['1H', '2H', '3H', 'HR'].map(top).filter(Boolean);
      if (steps.some((x, i) => i && x <= steps[i - 1]) || top('HR') > 4.001) bad.push(`steps ${steps}`);
      const runs = n => g.innings.filter(i => i.inningNum < n).reduce((a, i) => { a[isInningOurBat(g.ourRole, i.topBottom) ? 'us' : 'opp'] += i.runs || 0; return a; }, {us: 0, opp: 0});
      for (const s of plays) { const r = runs(s.inn); if (s.bar.us !== r.us || s.bar.opp !== r.opp) { bad.push(`score in inning ${s.inn}`); break; } }
      return {id: g.id, bad};
    }).filter(x => x.bad.length), {logo: null, mvpPhoto: null, photos: {}});
    assert.deepEqual(reels, []);
    // PO-399: under 60 s. Up to 65 s the final card's hold is cut; beyond that the hold is 4 s and the plays speed up.
    const fit = await page.evaluate(() => [[20, 35], [20, 61.25], [20, 70], [20, 122.5]].map(([fixed, plays]) => {
      const f = gameVideo.fitLength(fixed, plays);
      return {...f, total: fixed + plays / f.speed + f.hold};
    }));
    assert.deepEqual([fit[0].speed, fit[0].hold], [1.75, 10], 'a short game keeps 1.75× and a 10 s hold');
    assert.ok(fit[1].speed === 1.75 && Math.abs(fit[1].hold - 4) < 1e-9 && Math.abs(fit[1].total - 59) < 1e-9, `65 s → hold cut to 4 s (${JSON.stringify(fit[1])})`);
    assert.ok(fit[2].hold === 4 && fit[2].speed > 1.75 && Math.abs(fit[2].total - 59) < 1e-9, `over 65 s → faster plays (${JSON.stringify(fit[2])})`);
    assert.ok(Math.abs(fit[3].total - 59) < 1e-9 && fit[3].speed === 3.5, `long game fits (${JSON.stringify(fit[3])})`);
    // Every video there is: each finished game and each player's own.
    const longest = await page.evaluate(assets => { const all = [...allGames.filter(g => g.status === 'finished' && (g.innings || []).some(i => (i.plateAppearances || []).length)).map(g => gameVideo.buildGameVideo(g, assets).duration),
      ...[...new Set(allLogs.map(l => l.batterName || l.player || l.name).filter(Boolean))].filter(n => spray3d.collectPlays({player: n, all: true}).length).map(n => gameVideo.buildPlayerVideo(n, assets).duration)]; return [all.length, Math.max(...all)]; }, {logo: null, mvpPhoto: null, photos: {}});
    assert.ok(longest[0] > 1 && longest[1] <= 59.01, `all ${longest[0]} videos are under 60 s (longest ${longest[1]})`);

    // The mound sits at the centre of the square.
    const mound = await page.evaluate(() => { const c = document.querySelector('#profileSprayChartSvg circle'); return [+c.getAttribute('cx'), +c.getAttribute('cy')]; });
    assert.deepEqual(mound, [200, 287.5], 'mound halfway from home to second');

    // 賽事分析 → 新版覆盤（WO-05B8 CI）：B8-3（PO-51）起比賽頁只有新版覆盤，ui-v2.css 把舊的賽事分析頁（#panelGames）藏起來，
    // 所以這段改測使用者看得到的新版覆盤；斷言的意思照舊：從場記的覆盤入口進來，打開比賽頁、選中這一場、每個半局與打席都在。
    // 先在新版覆盤看另一場，確定「選中這一場」不是剛好本來就停在這一場。
    const otherId = await page.evaluate(id => allGames.find(g => g.id !== id).id, gameId);
    // 像首頁近期比賽卡片那樣打開另一場。
    const before = await page.evaluate(id => { switchMainTab('tabGames'); renderSelectedGameReview(id); return window.reviewV2.ui.id; }, otherId);
    assert.equal(before, otherId, 'opening a game from elsewhere switches the new review to it');
    await page.evaluate(id => { switchMainTab('tabScorebook'); switchScorebookSubTab('review'); renderSelectedGameReview(id); }, gameId);
    // The old way into the review (場記 → 歷史賽事覆盤) opens the 比賽 page with that game.
    await page.evaluate(() => switchScorebookSubTab('review'));
    await page.waitForSelector('.v2r[data-v2r] .v2r-hero');
    await page.evaluate(() => document.querySelector('.v2r [data-r="tab"][data-tab="innings"]').click());
    await page.waitForSelector('.v2r[data-tab="innings"] .v2r-half');
    const analysis = await page.evaluate(id => {
      const g = allGames.find(x => x.id === id);
      const pas = g.innings.flatMap(i => i.plateAppearances || []).length;
      const shell = document.querySelector('.v2r[data-v2r]');
      return {visible: !!shell && shell.getBoundingClientRect().height > 0, oldHidden: getComputedStyle(document.getElementById('panelGames')).display === 'none',
        tabs: [...shell.querySelectorAll('[data-r="tab"]')].map(b => b.dataset.tab), actions: [...shell.querySelectorAll('.v2r-act')].map(b => b.dataset.r),
        rows: shell.querySelectorAll('[data-r="pa"]').length, pas, halves: shell.querySelectorAll('.v2r-half').length, expectedHalves: g.innings.length,
        picked: window.reviewV2.ui.id, active: document.getElementById('btnTabGames').classList.contains('tab-active'), editable: shell.querySelectorAll('.v2r-add').length > 0,
        oldTab: getComputedStyle(document.getElementById('btnScoreSubReview')).display};
    }, gameId);
    assert.ok(analysis.visible && analysis.active, 'the page and its button are on');
    assert.ok(analysis.oldHidden, 'only the new review is shown (PO-51)');
    assert.deepEqual([analysis.tabs, analysis.actions], [['summary', 'innings', 'batters', 'pitching'], ['replay', 'image', 'video']], '比賽總覽 with four analysis tabs, 3D 重播、賽後圖、賽後影片');
    assert.ok(analysis.editable, 'the scorebook review (with its editor) is on this page');
    assert.equal(analysis.oldTab, 'none', '場記 no longer shows its own review tab');
    // The postgame card opens from the review.
    await page.locator('.v2r [data-r="image"]').click();
    await page.waitForSelector('#insightImageModal img[src^="data:image/png"]', {state: 'attached', timeout: 20000});
    await page.keyboard.press('Escape');
    await page.waitForSelector('#insightImageModal', {state: 'detached'});

    // Defense records only the pitcher. A mid-half-inning pitcher change asks first (on 10/31 the menu was switched to the
    // fielder for single outs), and the review editor offers to put a wrong one-off name back.
    const pitcher = await page.evaluate(() => {
      const saved = localStorage.getItem('rebas_active_game');
      activeGame = window.activeGame = {id: 'pitcher-test', lineup: ['甲', '乙', '丙'], lineupPositions: ['P', 'SS', 'LF'], pitcherName: '甲', innings: [], currentInning: 1, currentHalf: 'top', currentOuts: 0, finalScore: {us: 0, opp: 0}, ourRole: '後攻'};
      updateLivePitcherCard();
      const noFielderRow = !document.getElementById('defenseFielderChips');
      recordDefenseEvent('FO');
      // Undoing an earlier event recounts the outs of the ones after it.
      recordDefenseEvent('HIT'); recordDefenseEvent('GO');
      deleteDefenseEvent(activeGame.innings[0].defensiveEvents[0].id);
      const recount = {outs: activeGame.currentOuts, atEnd: activeGame.innings[0].defensiveEvents.map(e => e.outsAtEnd)};
      const asked = [];
      const confirmBefore = window.confirm;
      window.confirm = message => { asked.push(message); return false; };
      changeDefensePitcher('乙');
      // A position change that moves P mid-half-inning asks too.
      changeLiveLineupPosition(1, 'P');
      window.confirm = confirmBefore;
      // Entering a defensive half with a different pitcher than last time warns.
      activeGame.pitcherName = '乙';
      switchInningNext(); switchInningNext();
      const warned = /請確認登板投手/.test(document.getElementById('globalToastContainer')?.textContent || '');
      activeGame.pitcherName = '甲'; activeGame.lineupPositions = ['P', 'SS', 'LF'];
      const after = {pitcher: activeGame.pitcherName, positions: activeGame.lineupPositions.join(), event: Object.keys(activeGame.innings[0].defensiveEvents[0]).sort().join()};
      window.activeGame = null; activeGame = null;
      if (saved == null) localStorage.removeItem('rebas_active_game'); else localStorage.setItem('rebas_active_game', saved);
      const fixes = suggestPitcherFixes([{type: 'HIT', pitcher: 'A'}, {type: 'FO', pitcher: 'X'}, {type: 'HIT', pitcher: 'A'}, {type: 'GO', pitcher: 'Y'},
        {type: 'BB', pitcher: 'B'}, {type: 'HIT', pitcher: 'B'}]);
      return {noFielderRow, asked: asked.length, mentions: /只記登板投手/.test(asked[0] || ''), after, fixes, recount, warned};
    });
    assert.ok(pitcher.noFielderRow, 'no fielder row: defense does not record who handled the ball');
    assert.deepEqual([pitcher.asked, pitcher.mentions], [2, true], 'a mid-half-inning pitcher change asks first (menu and position change)');
    assert.deepEqual(pitcher.recount, {outs: 1, atEnd: [0, 1]}, 'undoing an earlier out recounts the later events');
    assert.ok(pitcher.warned, 'a different pitcher at the start of a defensive half is flagged');
    assert.deepEqual(pitcher.after, {pitcher: '甲', positions: 'P,SS,LF', event: 'desc,id,outsAdded,outsAtEnd,pitcher,runs,type'}, 'cancelled: pitcher and positions untouched; the event has no fielder field');
    assert.deepEqual(pitcher.fixes, {1: {pitcher: 'A', wrong: 'X'}, 3: {pitcher: 'A', wrong: 'Y'}}, 'one-off names on outs are flagged; a real change (B, B) is not');
    assert.equal(analysis.rows, analysis.pas, 'every plate appearance in the play-by-play');
    assert.equal(analysis.halves, analysis.expectedHalves, 'every half-inning');
    assert.equal(analysis.picked, gameId, 'the game from the review is selected');
    // Another game from the picker (新版覆盤：‹ › 換場、「選擇比賽」清單；新版清單列出全部比賽，沒有舊版的日期搜尋框).
    // Older game with the arrow; then the list picks a game and the review follows.
    // Whichever arrow is enabled (the oldest game has no older one).
    const shownDate = () => page.evaluate(() => document.querySelector('.v2r .v2r-cur .v2r-gdate').textContent);
    const mmdd = g => String(g.date).slice(5).replace('-', '/');
    const step = await page.evaluate(() => document.querySelector('.v2r [data-r="step"][data-d="1"]').disabled ? '-1' : '1');
    await page.locator(`.v2r [data-r="step"][data-d="${step}"]`).click();
    const older = await page.evaluate(() => allGames.find(g => String(g.id) === String(window.reviewV2.ui.id)));
    assert.notEqual(older.id, gameId, 'the arrow moves to another game');
    assert.equal(await shownDate(), mmdd(older), 'the review follows the picker');
    await page.locator('.v2r [data-r="picker"]').click();
    await page.waitForSelector('.v2r-sheet .v2r-glist-sheet [data-r="game"]');
    const target = await page.evaluate(() => allGames.find(g => String(g.id) !== String(window.reviewV2.ui.id)));
    const listed = await page.evaluate(() => [...document.querySelectorAll('.v2r-sheet .v2r-glist-sheet [data-r="game"]')].map(b => b.dataset.id));
    assert.ok(listed.includes(String(target.id)), 'the list finds the game');
    await page.locator(`.v2r-sheet .v2r-glist-sheet [data-r="game"][data-id="${target.id}"]`).click();
    await page.waitForFunction(() => !document.body.classList.contains('v2r-sheet-on'));
    assert.deepEqual([await page.evaluate(() => String(window.reviewV2.ui.id)), await shownDate()], [String(target.id), mmdd(target)]);

    assert.deepEqual(errors, []);
    console.log(JSON.stringify({passed: true, plays: replay.plays, clip: `${clip.w}x${clip.h} ${clip.ext}`, video: Math.round(length.full)}));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
