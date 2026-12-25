/* Postgame and player-history videos for Instagram stories (1080×1920, 30 fps), drawn in code and encoded in the
   browser. A game video opens with a title, plays every plate appearance inning by inning on the 3D field (spray3d.js)
   with the inning, outs, batter and how the ball was hit across the bottom, and ends with the postgame card animating
   in (team-insights.js). Its length follows the number of plate appearances. Encoding uses WebCodecs (H.264) and a small
   MP4 writer; where that is missing it records the canvas in real time instead. Nothing is uploaded or saved anywhere. */
(function() {
  'use strict';

  const W = 1080, H = 1920, FPS = 30;
  const SAFE = {top: 160, bottom: 1730};
  const SANS = '"TK Gothic","Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
  const MINCHO = '"TK Mincho","Noto Serif TC","Songti TC",serif';
  const TEAM = '淡江航太系壘';
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = u => 1 - Math.pow(1 - clamp(u), 3);
  const tagLabel = tag => String(tag || '').replace(/^場記賽事:\s*/, '') || '';

  // ---------- MP4 writer (one H.264 track, constant frame rate, index at the front) ----------
  const enc = new TextEncoder();
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function u16(n) { return [(n >>> 8) & 255, n & 255]; }
  function cat(parts) {
    const len = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const bytes = arr => (arr instanceof Uint8Array ? arr : new Uint8Array(arr));
  function box(type, ...payload) {
    const body = cat(payload.map(bytes));
    return cat([new Uint8Array(u32(body.length + 8)), enc.encode(type), body]);
  }
  const full = (type, version, flags, ...payload) => box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...payload);
  const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32);
  function muxMp4({width, height, fps, samples, avcC}) {
    const timescale = fps * 1000, delta = 1000, n = samples.length, duration = n * delta;
    // Presentation offsets, in case the encoder reordered frames (B-frames).
    const offsets = samples.map((smp, i) => Math.round(smp.ts * timescale / 1e6) - i * delta);
    const reordered = offsets.some(o => o !== 0);
    const ftyp = box('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41'));
    const stbl = offset => box('stbl',
      full('stsd', 0, 0, u32(1), box('avc1', new Array(6).fill(0), u16(1), new Array(16).fill(0), u16(width), u16(height),
        u32(0x00480000), u32(0x00480000), u32(0), u16(1), new Array(32).fill(0), u16(0x18), u16(0xffff), box('avcC', avcC))),
      full('stts', 0, 0, u32(1), u32(n), u32(delta)),
      ...(reordered ? [full('ctts', 1, 0, u32(n), ...offsets.map(o => [...u32(1), ...u32(o >>> 0)]))] : []),
      full('stss', 0, 0, u32(samples.filter(s => s.key).length), ...samples.map((s, i) => (s.key ? u32(i + 1) : [])).filter(a => a.length)),
      full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
      full('stsz', 0, 0, u32(0), u32(n), ...samples.map(s => u32(s.data.length))),
      full('stco', 0, 0, u32(1), u32(offset)));
    const moov = offset => box('moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(Math.round(n * 1000 / fps)), u32(0x00010000), u16(0x0100), new Array(10).fill(0), MATRIX, new Array(24).fill(0), u32(2)),
      box('trak',
        full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(Math.round(n * 1000 / fps)), new Array(8).fill(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16)),
        box('mdia',
          full('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0)),
          full('hdlr', 0, 0, u32(0), enc.encode('vide'), new Array(12).fill(0), enc.encode('VideoHandler\0')),
          box('minf', full('vmhd', 0, 1, new Array(8).fill(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl(offset)))));
    const size = moov(0).length;
    const data = cat(samples.map(s => s.data));
    const mdat = cat([new Uint8Array(u32(data.length + 8)), enc.encode('mdat'), data]);
    return new Blob([ftyp, moov(ftyp.length + size + 8), mdat], {type: 'video/mp4'});
  }

  // ---------- Encoding ----------
  const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640032', 'avc1.42e032'];
  async function pickConfig() {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
    for (const codec of CODECS) {
      const config = {codec, width: W, height: H, bitrate: 3_200_000, framerate: FPS, latencyMode: 'quality', avc: {format: 'avc'}};
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch (error) { /* try the next */ }
    }
    return null;
  }
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  // draw(ctx, t) paints frame t (seconds) on a 1080×1920 canvas.
  async function encode({duration, draw, onProgress, signal}) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const frames = Math.max(1, Math.round(duration * FPS));
    const config = await pickConfig();
    if (!config) return record({canvas, ctx, frames, draw, onProgress, signal});
    const samples = [];
    let avcC = null, failure = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !avcC) {
          const d = meta.decoderConfig.description;
          avcC = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({data, key: chunk.type === 'key', ts: chunk.timestamp});
      },
      error: error => { failure = error; }
    });
    encoder.configure(config);
    for (let i = 0; i < frames; i++) {
      if (signal && signal.aborted) { encoder.close(); throw new DOMException('cancelled', 'AbortError'); }
      if (failure) throw failure;
      draw(ctx, i / FPS);
      const frame = new VideoFrame(canvas, {timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS)});
      encoder.encode(frame, {keyFrame: i % (FPS * 2) === 0});
      frame.close();
      while (encoder.encodeQueueSize > 4) await new Promise(resolve => setTimeout(resolve, 4));
      if (i % 6 === 0) { onProgress && onProgress(i / frames); await tick(); }
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    if (!avcC) throw new Error('no decoder configuration');
    onProgress && onProgress(1);
    return {blob: muxMp4({width: W, height: H, fps: FPS, samples, avcC}), ext: 'mp4'};
  }
  // Fallback: record the canvas while frames are drawn on time (takes as long as the video).
  async function record({canvas, ctx, frames, draw, onProgress, signal}) {
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw new Error('此瀏覽器無法產生影片');
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('此瀏覽器無法產生影片');
    const stream = canvas.captureStream(FPS), chunks = [];
    const recorder = new MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 3_200_000});
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    draw(ctx, 0);
    recorder.start(250);
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      if (signal && signal.aborted) { recorder.stop(); throw new DOMException('cancelled', 'AbortError'); }
      const wait = start + i * 1000 / FPS - performance.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      draw(ctx, i / FPS);
      if (i % 6 === 0) onProgress && onProgress(i / frames);
    }
    recorder.stop();
    await done;
    return {blob: new Blob(chunks, {type: type.split(';')[0]}), ext: type.includes('mp4') ? 'mp4' : 'webm'};
  }

  // ---------- Shared drawing ----------
  const images = {};
  function loadImage(src) {
    if (!images[src]) {
      const img = new Image();
      images[src] = {img, ready: new Promise(resolve => { img.onload = img.onerror = resolve; img.src = src; })};
    }
    return images[src];
  }
  const ok = img => img && img.complete && img.naturalWidth > 0;
  // WO-42 (PO-395/396): the videos wear the site's two looks. The photograph fills the frame, the field lies straight on
  // it, and the words sit above and below without panels, rims or outlined labels. One look per video.
  // Each look keeps the character of its home page: star is centred under a night field; sky stands left, in daylight.
  const VEIL = {
    star: [[0, 'rgba(0,0,0,0.25)'], [0.45, 'rgba(0,0,0,0.12)'], [0.68, 'rgba(0,0,0,0.4)'], [1, 'rgba(0,0,0,0.5)']],
    sky: [[0, 'rgba(8,26,60,0.56)'], [0.2, 'rgba(8,26,60,0.56)'], [0.4, 'rgba(8,26,60,0.2)'], [0.6, 'rgba(8,26,60,0.6)'], [0.7, 'rgba(8,26,60,0.7)'], [1, 'rgba(8,26,60,0.8)']]
  };
  function makeBackground(look) {
    const bg = document.createElement('canvas');
    bg.width = W; bg.height = H;
    window.teamInsights.paintGround(bg.getContext('2d'), W, H, window.teamInsights.videoArt(look), VEIL[look]);
    return bg;
  }
  const P0 = 64, RIGHT = W - P0; // the postgame card's margins
  function painter(c, look) {
    const {ink: INK, sub: SUB, line: RULE} = window.teamInsights.ART[look];
    const text = (str, x, y, size, color = INK, align = 'left', weight = 400, family = SANS) => {
      c.font = `${weight} ${size}px ${family}`; c.fillStyle = color; c.textAlign = align; c.fillText(String(str), x, y);
    };
    const width = (str, size, weight = 400, family = SANS) => { c.font = `${weight} ${size}px ${family}`; return c.measureText(String(str)).width; };
    const title = (str, x, y, size, color = INK, align = 'left') => text(str, x, y, size, color, align, 900, MINCHO);
    // A title that has to share its line: smaller until it fits.
    const fit = (str, x, y, size, max, align = 'left') => { let s = size; while (s > 30 && width(str, s, 900, MINCHO) > max) s -= 2; title(str, x, y, s, INK, align); return width(str, s, 900, MINCHO); };
    // How the play ended: large words, and a dot in the ball's colour.
    const result = (str, y, size, color, max) => { const w = fit(str, RIGHT, y, size, max, 'right'); c.beginPath(); c.arc(RIGHT - w - 30, y - size * 0.36, 11, 0, 7); c.fillStyle = color; c.fill(); };
    // How far the video has come: a hairline that fills.
    const progress = (u, y) => { c.fillStyle = RULE; c.fillRect(P0, y, RIGHT - P0, 3); c.fillStyle = INK; c.fillRect(P0, y, (RIGHT - P0) * clamp(u), 3); };
    const left = look === 'sky';
    return {text, title, fit, width, result, progress, INK, SUB, RULE, look, x: left ? P0 : W / 2, align: left ? 'left' : 'center'};
  }

  // The 3D field: as wide as the frame, its own camera (spray3d), its top and bottom melting into the photograph.
  const STAGE = {x: 0, y: 372, w: W, h: 1000};
  function makeStage() {
    const canvas = document.createElement('canvas');
    canvas.width = STAGE.w; canvas.height = STAGE.h;
    const engine = window.spray3d.engine(canvas);
    return {canvas, engine, ctx: canvas.getContext('2d')};
  }
  function drawStage(c, stage, alpha = 1) {
    const k = stage.ctx, edge = (y0, y1) => { const g = k.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); k.fillStyle = g; k.fillRect(0, Math.min(y0, y1), STAGE.w, Math.abs(y1 - y0)); };
    k.save(); k.globalCompositeOperation = 'destination-out'; edge(0, 90); edge(STAGE.h, STAGE.h - 90); k.restore();
    c.save(); c.globalAlpha = alpha; c.drawImage(stage.canvas, STAGE.x, STAGE.y); c.restore();
  }
  const K = 2.3; // line and label scale inside the stage
  // Words over the field: the field steps back (drawStage's alpha) and the words arrive on the photograph itself.
  const DIM = 0.88;
  function over(c, alpha, left, lines) { // left (the sky look): under the aircraft, on open sky
    if (alpha <= 0) return;
    c.save(); c.globalAlpha = alpha; lines(left ? 1240 : STAGE.y + STAGE.h / 2); c.restore();
  }
  function renderScene(stage, state, dt, look) {
    window.spray3d.glide(stage.engine.view, window.spray3d.shot(state, false), dt);
    return stage.engine.draw(state, STAGE.w, STAGE.h, {scale: K, pad: {l: 40, r: 40, t: 90, b: 60}, art: look, labels: false});
  }
  // The opening: the badge and the title on the photograph alone.
  function opening(c, P, assets, u, name, sub, note) {
    const a = ease(u / 0.5), alpha = Math.min(1, u / 0.3) * (1 - clamp((u - INTRO_T + 0.35) / 0.35)); // 1.2× pace
    over(c, alpha, P.look === 'sky', cy => {
      const y = P.look === 'sky' ? 1330 : cy;
      if (ok(assets.logo)) { const s = 200 * (0.9 + 0.1 * a); c.drawImage(assets.logo, P.look === 'sky' ? P0 : W / 2 - s / 2, y - 310 - (s - 200) / 2, s, s); }
      P.fit(name, P.x, y + 40, 136, RIGHT - P0, P.align);
      P.fit(sub, P.x, y + 150, 52, RIGHT - P0, P.align);
      P.text(note, P.x, y + 216, 32, P.INK, P.align);
    });
  }

  // ---------- Game video ----------
  function inningOrder(game) {
    const half = inn => (inn.topBottom === 'top' ? 0 : 1);
    return (game.innings || []).slice().sort((a, b) => a.inningNum - b.inningNum || half(a) - half(b));
  }
  function gamePlan(game) {
    const all = window.spray3d.collectPlays({gameId: game.id});
    const ourBat = inn => (typeof isInningOurBat === 'function' ? isInningOurBat(game.ourRole, inn.topBottom) : (inn.plateAppearances || []).length > 0);
    const order = inningOrder(game);
    const scored = typeof isGameScoreRecorded === 'function' ? isGameScoreRecorded(game) : true;
    let us = 0, opp = 0;
    const innings = [];
    for (const inn of order) {
      if (ourBat(inn)) {
        const plays = window.spray3d.plan(all.filter(p => p.inningNum === inn.inningNum));
        if (plays.length) {
          const hits = plays.filter(p => p.pa.result in {'1H': 1, '2H': 1, '3H': 1, HR: 1}).length;
          innings.push({num: inn.inningNum, plays, before: {us, opp}, runs: inn.runs || 0, hits});
        }
        us += inn.runs || 0;
      } else opp += inn.runs || 0;
    }
    return {innings, scored, total: all.length};
  }
  // The opening with the badge plays at 1.2× (2.4 s → 2 s); plays at PLAY_SPEED. HOLD_T: the finished postgame card stays still.
  const TITLE_T = 0.8, END_T = 0.75, INTRO_T = 2.0, GAME_T = 1.0, HOLD_T = 10;
  const PLAY_SPEED = 1.75; // plays run at 1.75× (the same pace as the 3D viewer) unless the postgame video has to fit 60 s
  // PO-399: every video stays under 60 s (one IG story clip). The final card's hold is shortened first (10 s → 4 s);
  // beyond that the hold is 4 s and the plays speed up until it fits. fixed: everything but the plays and the hold.
  // A player's video follows it too: its closing totals hold 7 s, 4 s at the least.
  const MAX_T = 59, MIN_HOLD_T = 4;
  function fitLength(fixed, playTotal, full = HOLD_T) {
    const over = fixed + playTotal / PLAY_SPEED + full - MAX_T;
    if (over <= 0) return {speed: PLAY_SPEED, hold: full};
    if (over <= full - MIN_HOLD_T) return {speed: PLAY_SPEED, hold: full - over};
    return {speed: playTotal / Math.max(1, MAX_T - fixed - MIN_HOLD_T), hold: MIN_HOLD_T};
  }

  async function prepareAssets(game) {
    const logo = loadImage('assets/logo-256.webp');
    await Promise.all([Promise.race([logo.ready, new Promise(resolve => setTimeout(resolve, 2500))]), window.teamInsights ? teamInsights.imageReady(teamInsights.videoArt()) : null]); // the photograph and the fonts
    let mvpPhoto = null;
    if (game && window.teamInsights) {
      const s = teamInsights.gameSummary(game), m = teamInsights.gameMvp(game, s.rows);
      const data = m && typeof playerAvatars !== 'undefined' ? playerAvatars[m.name] : null;
      if (data) { mvpPhoto = new Image(); mvpPhoto.src = data; await Promise.race([mvpPhoto.decode().catch(() => {}), new Promise(resolve => setTimeout(resolve, 1500))]); }
    }
    return {logo: logo.img, mvpPhoto};
  }

  function buildGameVideo(game, assets) {
    const plan = gamePlan(game), look = window.teamInsights.artLook();
    const card = document.createElement('canvas');
    window.teamInsights.drawGameImage(game, {mvpPhoto: assets.mvpPhoto, canvas: card, reveal: 0, look, photo: window.teamInsights.videoArt(look)});
    const playTotal = plan.innings.reduce((a, inn) => a + inn.plays.reduce((b, p) => b + p.length, 0), 0);
    const {speed, hold} = fitLength(INTRO_T + plan.innings.length * (TITLE_T + END_T) + (card.revealEnd || 5), playTotal);
    const segments = [{type: 'intro', len: INTRO_T}];
    for (const inn of plan.innings) segments.push({type: 'inning', inn, len: TITLE_T + inn.plays.reduce((a, p) => a + p.length, 0) / speed + END_T});
    const outroLen = (card.revealEnd || 5) + hold;
    segments.push({type: 'outro', len: outroLen});
    let at = 0;
    for (const s of segments) { s.start = at; at += s.len; }
    const turns = segments.filter(s => s.type === 'inning');
    if (turns.length) { turns[0].first = true; turns[turns.length - 1].last = true; }
    const duration = at;
    const bg = makeBackground(look), stage = makeStage();
    const ourName = TEAM.replace('系壘', ''), oppName = game.opponent || '對手';

    const shorten = (str, max) => (str.length > max ? `${str.slice(0, max)}…` : str);
    // The card's masthead, then the two names around the score as it stood when this inning began.
    function header(c, P, s) {
      const tx = ok(assets.logo) ? P0 + 78 : P0;
      if (ok(assets.logo)) c.drawImage(assets.logo, P0, SAFE.top, 60, 60);
      P.title(TEAM, tx, SAFE.top + 41, 32);
      P.text([game.date, tagLabel(game.tag)].filter(Boolean).join('　'), RIGHT, SAFE.top + 40, 28, P.INK, 'right', 500);
      P.title(shorten(ourName, 6), P0, 336, 44);
      P.title(shorten(oppName, 6), RIGHT, 336, 44, P.INK, 'right');
      if (plan.scored && s) {
        P.text(s.us, W / 2 - 34, 350, 96, P.INK, 'right', 700);
        P.text('：', W / 2, 340, 64, P.SUB, 'center');
        P.text(s.opp, W / 2 + 34, 350, 96, P.INK, 'left', 700);
      } else P.text('vs', W / 2, 336, 40, P.SUB, 'center');
    }
    // Who is up and how it ended are the two large things; the inning, outs and the count of batters are small around them.
    function bottomBar(c, P, inn, shown, idx) {
      P.progress((idx - (shown && shown.play ? 1 - clamp(shown.t / shown.play.length) : 1)) / Math.max(1, plan.total), 1700);
      if (!shown || !shown.play) return;
      P.title(`第 ${inn.num} 局`, P0, 1436, 44);
      const play = shown.play, sit = window.spray3d.situation(play, shown.t), pa = play.pa;
      if (sit.outs != null) { // C16: outs that were not recorded are left out, never shown as 0
        P.text(`${sit.outs} 出局`, RIGHT, 1434, 30, P.INK, 'right', 500);
        const w = P.width(`${sit.outs} 出局`, 30, 500);
        for (let i = 0; i < 3; i++) {
          c.beginPath(); c.arc(RIGHT - w - 100 + i * 34, 1424, 10, 0, Math.PI * 2);
          if (i < sit.outs) { c.fillStyle = P.INK; c.fill(); } else { c.lineWidth = 2; c.strokeStyle = P.SUB; c.stroke(); }
        }
      }
      const slot = pa.slot && pa.slot < 90 ? `第 ${pa.slot} 棒` : '替補';
      P.fit(pa.batterName, P0, 1566, 92, 470);
      P.text(`${slot}　${sit.hit}`, P0, 1636, 32, P.INK, 'left', 500);
      if (sit.decided) {
        c.save(); c.globalAlpha = ease((shown.t - play.decided) / 0.3);
        P.result(sit.result, 1562, 68, window.spray3d.COLOR[pa.result] || window.spray3d.COLOR.out, 420); c.restore();
      }
      P.text(`第 ${idx}／${plan.total} 打席`, RIGHT, 1636, 28, P.SUB, 'right');
    }

    let prevT = 0;
    function draw(c, t) {
      const dt = Math.max(1 / FPS, Math.min(0.2, t - prevT)); prevT = t;
      const P = painter(c, look);
      const seg = segments.find(s => t < s.start + s.len) || segments[segments.length - 1];
      const u = t - seg.start;
      c.drawImage(bg, 0, 0);
      if (seg.type === 'outro') {
        // The card's own photograph is this one, so its parts simply arrive on it.
        window.teamInsights.drawGameImage(game, {mvpPhoto: assets.mvpPhoto, canvas: card, reveal: u, look, photo: window.teamInsights.videoArt(look)});
        c.drawImage(card, 0, 0);
        return;
      }
      if (seg.type === 'intro') {
        opening(c, P, assets, u, '賽後重播', `${ourName} vs ${oppName}`, [game.date, tagLabel(game.tag), `${plan.total} 個打席`].filter(Boolean).join('　'));
        return;
      }
      // An inning: its title, each plate appearance, then how the inning went.
      const inn = seg.inn;
      const playLen = seg.len - TITLE_T - END_T;
      const local = clamp(u - TITLE_T, 0, playLen) * (inn.plays.reduce((a, p) => a + p.length, 0) / Math.max(0.001, playLen));
      const state = {plays: inn.plays, mode: 'seq', time: local};
      const shown = renderScene(stage, state, dt, look);
      const titleA = u < TITLE_T ? Math.min(1, u / 0.2) * (1 - clamp((u - TITLE_T + 0.25) / 0.25)) : 0;
      const endU = u - (seg.len - END_T);
      const endA = endU > 0 ? Math.min(1, endU / 0.2) * (seg.last ? 1 - clamp((endU - END_T + 0.2) / 0.2) : 1) : 0;
      // The field fades in once, after the opening, and steps back under every title.
      drawStage(c, stage, (seg.first ? clamp((u - TITLE_T + 0.3) / 0.3) : 1) * (1 - DIM * Math.max(u < TITLE_T ? 1 - clamp((u - TITLE_T + 0.25) / 0.25) : 0, endA)));
      const leaving = seg.last && endU > 0 ? 1 - clamp((endU - END_T + 0.2) / 0.2) : 1;
      c.save(); c.globalAlpha = (seg.first ? clamp(u / 0.3) : 1) * leaving;
      header(c, P, plan.scored ? inn.before : null);
      const index = segments.filter(s => s.type === 'inning' && s.start < seg.start).reduce((a, s) => a + s.inn.plays.length, 0) + (shown.index >= 0 ? shown.index + 1 : 1);
      bottomBar(c, P, inn, u >= TITLE_T ? shown : null, index);
      c.restore();
      over(c, titleA, P.look === 'sky', cy => {
        P.title(`第 ${inn.num} 局`, P.x, cy + 20, 168, P.INK, P.align);
        P.text('本隊進攻', P.x, cy + 104, 40, P.INK, P.align, 500);
      });
      over(c, endA, P.look === 'sky', cy => {
        P.title(`第 ${inn.num} 局結束`, P.x, cy - 20, 104, P.INK, P.align);
        P.text(`${inn.hits} 安打${plan.scored ? `　得 ${inn.runs} 分` : ''}`, P.x, cy + 66, 44, P.INK, P.align, 500);
      });
    }
    return {duration, draw, speed, hold, segments: segments.map(s => ({type: s.type, len: s.len}))};
  }

  // ---------- Player history video ----------
  function buildPlayerVideo(player, assets) {
    const all = window.spray3d.collectPlays({player, all: true}); // every plate appearance, strikeouts and walks too
    const balls = all.filter(p => p.trajectory && p.trajectory !== 'none');
    const byGame = [];
    for (const p of all) {
      let g = byGame[byGame.length - 1];
      if (!g || g.gameId !== p.gameId) { g = {gameId: p.gameId, date: p.gameDate, opponent: p.opponent, plays: []}; byGame.push(g); }
      g.plays.push(p);
    }
    byGame.forEach(g => { g.plays = window.spray3d.plan(g.plays); });
    const {speed, hold} = fitLength(INTRO_T + byGame.length * GAME_T, byGame.reduce((a, g) => a + g.plays.reduce((b, p) => b + p.length, 0), 0), 7);
    const segments = [{type: 'intro', len: INTRO_T}];
    for (const g of byGame) segments.push({type: 'game', g, len: GAME_T + g.plays.reduce((a, p) => a + p.length, 0) / speed});
    segments.push({type: 'summary', len: hold});
    let at = 0;
    for (const s of segments) { s.start = at; at += s.len; }
    const look = window.teamInsights.artLook(), bg = makeBackground(look), stage = makeStage();
    const photoSrc = typeof playerAvatars !== 'undefined' ? playerAvatars[player] : null;
    const photo = photoSrc ? Object.assign(new Image(), {src: photoSrc}) : null;
    const jersey = typeof NAME_TO_JERSEY !== 'undefined' && NAME_TO_JERSEY[player] !== undefined ? `#${NAME_TO_JERSEY[player]}` : '';
    const hits = all.filter(p => ['1H', '2H', '3H', 'HR'].includes(p.result)).length;
    const xbh = all.filter(p => ['2H', '3H', 'HR'].includes(p.result)).length;
    const counts = ['line', 'grounder', 'fly', 'popup'].map(k => [k, balls.filter(p => p.trajectory === k).length]);
    const strikeouts = all.filter(p => ['K', '界外K', 'K_FOUL'].includes(p.result)).length, walks = all.filter(p => p.result === 'BB').length;
    const planned = window.spray3d.plan(balls);

    const games = segments.filter(s => s.type === 'game'), span = Math.max(0.001, games.reduce((a, s) => a + s.len, 0)), at0 = seg => seg.start - games[0].start;
    function head(c, P) {
      const S = 144, y = SAFE.top + 4;
      c.save(); c.beginPath(); c.roundRect(P0, y, S, S, 26); c.clip();
      if (ok(photo)) { const s = Math.max(S / photo.naturalWidth, S / photo.naturalHeight); c.drawImage(photo, P0 + (S - photo.naturalWidth * s) / 2, y + (S - photo.naturalHeight * s) / 2, photo.naturalWidth * s, photo.naturalHeight * s); }
      else { c.fillStyle = P.RULE; c.fillRect(P0, y, S, S); P.title(player.slice(0, 1), P0 + S / 2, y + S / 2 + 26, 74, P.INK, 'center'); }
      c.restore();
      const x = P0 + S + 30, w = P.fit(player, x, y + 68, 64, 420);
      if (jersey) P.text(jersey, x + w + 18, y + 66, 32, P.SUB, 'left', 500);
      P.text('擊球落點紀錄', x, y + 122, 30, P.SUB);
      P.text(`${all.length} 打席　${hits} 安打`, RIGHT, y + 122, 32, P.INK, 'right', 500);
    }
    let prevT = 0;
    function draw(c, t) {
      const dt = Math.max(1 / FPS, Math.min(0.2, t - prevT)); prevT = t;
      const P = painter(c, look);
      const seg = segments.find(s => t < s.start + s.len) || segments[segments.length - 1];
      const u = t - seg.start;
      c.drawImage(bg, 0, 0);
      if (seg.type === 'intro') {
        opening(c, P, assets, u, '個人擊球回顧', player, `${byGame.length} 場比賽　${all.length} 個打席　${balls.length} 顆擊球`);
        return;
      }
      if (seg.type === 'game') {
        const playLen = seg.len - GAME_T;
        const local = clamp(u - GAME_T, 0, playLen) * (seg.g.plays.reduce((a, p) => a + p.length, 0) / Math.max(0.001, playLen));
        const shown = renderScene(stage, {plays: seg.g.plays, mode: 'seq', time: local, single: true}, dt, look);
        const first = seg.g === byGame[0], date = (seg.g.date || '').slice(5).replace('-', '/'), rival = seg.g.opponent || '對手';
        const titleA = u < GAME_T ? Math.min(1, u / 0.2) * (1 - clamp((u - GAME_T + 0.25) / 0.25)) : 0;
        drawStage(c, stage, (first ? clamp((u - GAME_T + 0.25) / 0.25) : 1) * (1 - DIM * (u < GAME_T ? 1 - clamp((u - GAME_T + 0.25) / 0.25) : 0)));
        c.save(); c.globalAlpha = first ? clamp(u / 0.3) : 1;
        head(c, P);
        P.progress((at0(seg) + u) / span, 1700);
        if (u >= GAME_T && shown.play) {
          const sit = window.spray3d.situation(shown.play, shown.t), pa = shown.play.pa;
          P.fit(`${date} vs ${rival}`, P0, 1436, 44, 620);
          P.text(sit.inning, RIGHT, 1434, 30, P.INK, 'right', 500);
          P.text(sit.hit, P0, 1562, 44, P.INK, 'left', 500);
          if (sit.decided) { c.save(); c.globalAlpha *= ease((shown.t - shown.play.decided) / 0.3); P.result(sit.result, 1562, 68, window.spray3d.COLOR[pa.result] || window.spray3d.COLOR.out, 420); c.restore(); }
          P.text(`第 ${shown.index + 1}／${seg.g.plays.length} 打席`, RIGHT, 1636, 28, P.SUB, 'right');
        }
        c.restore();
        over(c, titleA, P.look === 'sky', cy => { P.title(date, P.x, cy + 10, 150, P.INK, P.align); P.fit(`vs ${rival}`, P.x, cy + 100, 52, RIGHT - P0, P.align); });
        return;
      }
      // Summary: every ball at once, the camera sweeping, and the totals.
      renderScene(stage, {plays: planned, mode: 'all', time: u * 1.2}, dt, look);
      drawStage(c, stage);
      head(c, P);
      c.save(); c.globalAlpha = ease(u / 0.6);
      [['打席', all.length, P0, 'left'], ['安打', hits, W / 2, 'center'], ['長打', xbh, RIGHT, 'right']].forEach(([label, v, x, align]) => {
        P.text(v, x, 1540, 128, P.INK, align, 700); P.text(label, x, 1592, 30, P.SUB, align);
      });
      P.text([...counts.filter(([, n]) => n).map(([k, n]) => `${window.spray3d.TRAJ[k]} ${n}`), strikeouts ? `三振 ${strikeouts}` : '', walks ? `保送 ${walks}` : ''].filter(Boolean).join('　'), W / 2, 1680, 32, P.INK, 'center', 500);
      const credit = window.teamInsights.ART[window.teamInsights.videoArt(look)].credit;
      if (credit) P.text(credit, W / 2, 1724, 22, P.SUB, 'center');
      c.restore();
    }
    return {duration: at, draw, speed, segments: segments.map(s => ({type: s.type, len: s.len}))};
  }

  // ---------- Public ----------
  async function makeGameVideo(gameId, opts = {}) {
    const game = (typeof allGames !== 'undefined' ? allGames : []).find(g => g.id === gameId);
    if (!game) throw new Error('找不到這場比賽');
    const assets = await prepareAssets(game);
    const video = buildGameVideo(game, assets);
    const out = await encode({duration: video.duration, draw: video.draw, onProgress: opts.onProgress, signal: opts.signal});
    return {...out, duration: video.duration, filename: `${TEAM}_${game.date}_vs_${game.opponent || '對手'}_賽後影片.${out.ext}`.replace(/[\\/:*?"<>|\s]+/g, '_')};
  }
  async function makePlayerVideo(player, opts = {}) {
    const assets = await prepareAssets(null);
    const video = buildPlayerVideo(player, assets);
    const out = await encode({duration: video.duration, draw: video.draw, onProgress: opts.onProgress, signal: opts.signal});
    return {...out, duration: video.duration, filename: `${TEAM}_${player}_擊球回顧.${out.ext}`.replace(/[\\/:*?"<>|\s]+/g, '_')};
  }

  // A small progress sheet over whatever is open; resolves with the result or null when cancelled.
  async function withProgress(label, run) {
    const sheet = document.createElement('div');
    sheet.className = 'fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-6'; sheet.id = 'gvProgress';
    sheet.innerHTML = `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-sm space-y-3">
        <p class="text-sm font-bold text-slate-100">${String(label ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]))}</p>
        <div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="gv-bar h-full" style="width:0%"></div></div>
        <div class="flex items-center justify-between text-xs text-slate-400"><span class="gv-pct">0%</span><button type="button" class="s3-chip">取消</button></div>
        <p class="text-[11px] text-slate-500">影片在這台裝置上製作，不會上傳；製作期間請保持此頁開啟。</p>
      </div>`;
    document.body.appendChild(sheet);
    const controller = new AbortController();
    sheet.querySelector('button').addEventListener('click', () => controller.abort());
    try {
      return await run({signal: controller.signal, onProgress: p => {
        sheet.querySelector('.gv-bar').style.width = `${Math.round(p * 100)}%`;
        sheet.querySelector('.gv-pct').textContent = `${Math.round(p * 100)}%`;
      }});
    } catch (error) {
      if (error.name !== 'AbortError') { console.error('[game-video]', error); if (typeof showToast === 'function') showToast(`影片製作失敗：${error.message}`, 'error'); }
      return null;
    } finally { sheet.remove(); }
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function share(files, title) {
    if (navigator.canShare && navigator.canShare({files})) {
      try { await navigator.share({files, title}); return true; } catch (error) { return error.name === 'AbortError'; }
    }
    return false;
  }

  // The finished video: play it here, share it (straight to an IG story from the phone's share sheet) or save it.
  function showResult(result, title) {
    const url = URL.createObjectURL(result.blob);
    const sheet = document.createElement('div');
    sheet.id = 'gameVideoResult';
    sheet.className = 'fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-3';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', title);
    sheet.innerHTML = `<div class="bg-slate-900 border border-slate-700 rounded-2xl p-3 w-full max-w-sm max-h-full flex flex-col gap-3">
        <div class="flex items-center justify-between"><h3 class="text-sm font-black text-sky-200 truncate"></h3><button type="button" data-gv="close" class="text-slate-400 hover:text-white px-2 py-1" aria-label="關閉">✕</button></div>
        <video class="w-full rounded-lg bg-black" style="aspect-ratio:9/16;max-height:62vh" controls playsinline autoplay muted loop></video>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" data-gv="share" class="bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold rounded-lg py-2.5">分享影片</button>
          <button type="button" data-gv="download" class="bg-slate-700 hover:bg-slate-600 text-white text-sm font-bold rounded-lg py-2.5">下載影片</button>
        </div>
        <p class="text-[11px] text-slate-500">IG 限動規格 1080×1920、30fps，長 ${Math.round(result.duration)} 秒${result.duration > 60.5 ? '；超過 60 秒時 IG 會自動分段' : ''}。</p>
      </div>`;
    sheet.querySelector('h3').textContent = title;
    sheet.querySelector('video').src = url;
    document.body.appendChild(sheet);
    const close = () => { sheet.remove(); URL.revokeObjectURL(url); };
    sheet.addEventListener('click', async e => {
      const action = e.target.closest('[data-gv]')?.dataset.gv || (e.target === sheet ? 'close' : '');
      if (action === 'close') close();
      if (action === 'download') download(result.blob, result.filename);
      if (action === 'share') {
        const file = new File([result.blob], result.filename, {type: result.blob.type});
        if (!(await share([file], title))) { download(result.blob, result.filename); if (typeof showToast === 'function') showToast('此裝置不支援直接分享，已改為下載影片'); }
      }
    });
    sheet.querySelector('[data-gv="close"]').focus();
    return sheet;
  }
  const videoCache = new Map(); // gameId → result, so 下載 and 分享 reuse one render while the page stays open
  async function gameVideoFor(gameId) {
    const game = (typeof allGames !== 'undefined' ? allGames : []).find(g => g.id === gameId);
    const key = `${gameId}|${JSON.stringify(game && game.innings)}`; // an edited game renders again
    if (videoCache.has(key)) return videoCache.get(key);
    const result = await withProgress('正在製作賽後影片…', opts => makeGameVideo(gameId, opts));
    if (result) videoCache.set(key, result);
    return result;
  }

  window.gameVideo = {makeGameVideo, gameVideoFor, showResult, makePlayerVideo, buildGameVideo, buildPlayerVideo, fitLength, prepareAssets, encode, muxMp4, withProgress, download, share, W, H, FPS, SAFE};
})();
