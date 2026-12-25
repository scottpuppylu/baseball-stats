/* Postgame and player-history videos for Instagram stories (1080×1920, 30 fps), drawn in code and encoded in the
   browser. A game video opens with a title and plays every plate appearance inning by inning on the 3D field
   (video-stage.js) with its own camera, the batter's picture and the result; the score changes only when an inning is
   over, and the postgame card (team-insights.js) ends it. It always runs 59 seconds: the plays share one speed. A
   player's video uses the replay's field (spray3d.js). Encoding uses WebCodecs (H.264) and a small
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
  const INTRO_T = 2.0, GAME_T = 1.0, HOLD_T = 10;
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
    const photos = {};
    if (game && typeof playerAvatars !== 'undefined') await Promise.race([Promise.all([...new Set((game.innings || []).flatMap(i => (i.plateAppearances || []).map(p => p.batterName)))].filter(n => playerAvatars[n]).map(n => { photos[n] = new Image(); photos[n].src = playerAvatars[n]; return photos[n].decode().catch(() => {}); })), new Promise(resolve => setTimeout(resolve, 2500))]);
    return {logo: logo.img, mvpPhoto, photos};
  }

  // ---------- Game video (WO-44): a recap with weight ----------
  // A title, then every plate appearance in order with its own shot: extra bases get more time and large words, a strikeout
  // fills the frame with a K (PO-410). Runs swell the score when their inning is over. The best ball is seen once more,
  // slowly, from beyond the outfield. The postgame card closes it.
  const VS = () => window.videoStage;
  const VALUE = {HR: 4, '3H': 3, '2H': 2, '1H': 1};
  // Every plate appearance gets its own shot (PO-409). Outs last about as long as a single; only extra bases last longer, step by step,
  // and a home run never longer than 4 seconds.
  const SECONDS = {HR: 4, '3H': 3.3, '2H': 2.7, '1H': 2, BB: 1.5, K: 1.9, '界外K': 1.9, K_FOUL: 1.9}, OTHER_T = 1.9;
  const SLOWEST = {HR: 4, '3H': 3.6, '2H': 3.2};
  const NAME_T = 1.6, CALL_AT = 0.42, REPLAY_T = 2.8, BEAT_T = 0.85, SCORE_T = 2, SWAP_T = 1.2, STILL_T = [4, 8], CARD_SPEED = 1.35;
  function reelPlan(game) {
    const base = gamePlan(game), TI = window.teamInsights;
    // The running score is shown only when the innings add up to the final one.
    const final = TI.scoreOf(game), sum = (game.innings || []).reduce((a, i) => { a[(typeof isInningOurBat === 'function' ? isInningOurBat(game.ourRole, i.topBottom) : (i.plateAppearances || []).length > 0) ? 'us' : 'opp'] += i.runs || 0; return a; }, {us: 0, opp: 0});
    const scored = base.scored && sum.us === final.us && sum.opp === final.opp;
    const all = base.innings.flatMap(inn => inn.plays.map(play => ({play, inn})));
    const far = p => (p.ball ? Math.hypot(p.ball.land.x, p.ball.land.z) : 0);
    const hero = all.filter(x => x.play.pa.result in VALUE).sort((a, b) => VALUE[b.play.pa.result] - VALUE[a.play.pa.result] || !!b.play.ball - !!a.play.ball || b.inn.runs - a.inn.runs || far(b.play) - far(a.play))[0] || null;
    const items = inn => inn.plays.flatMap((play, i) => [{kind: 'play', play, first: i, len: SECONDS[play.pa.result] || OTHER_T}, ...(hero && play === hero.play && play.ball ? [{kind: 'replay', play, first: i, len: REPLAY_T, fixed: true}] : [])]);
    // An inning's runs, both sides', are told only once its plays are over (PO-408): the score on screen while it is played is the one before it.
    const total = upTo => (game.innings || []).filter(i => i.inningNum <= upTo).reduce((a, i) => { a[(typeof isInningOurBat === 'function' ? isInningOurBat(game.ourRole, i.topBottom) : (i.plateAppearances || []).length > 0) ? 'us' : 'opp'] += i.runs || 0; return a; }, {us: 0, opp: 0});
    for (const inn of base.innings) inn.before = total(inn.num - 1);
    return {...base, scored, final, hero, innings: base.innings.map(inn => ({...inn, items: items(inn)}))};
  }
  // Screen seconds to play seconds: a short breath, the flight (quick off the bat, slower as it comes down), the running.
  function playClock(play, t, len, slow) {
    // A strikeout is called on the third light; a walk starts for first on the fourth.
    if (!play.ball && !play.bases) return t / (len * CALL_AT) * play.decided;
    if (play.pa.result === 'BB') { const a = t / (len * 0.52); return a < 1 ? a * play.runStart : lerp(play.runStart, play.done + 0.05, clamp((a - 1) / 0.8)); }
    const pre = slow ? 0.25 : 0.16, land = play.ball ? play.ball.landAt : play.runStart, end = Math.max(play.done, play.decided, land + 0.5) + 0.05;
    const hold = Math.min(0.75, len * 0.28), run = len - pre - hold, share = play.ball ? clamp(0.62 + (play.bases > 1 ? -0.06 : 0.12), 0, 0.8) : 0.05;
    if (t <= pre) return 0;
    const a = (t - pre) / (run * share); if (a < 1) return land * (1 - Math.pow(1 - a, 1.3));
    const b = (t - pre - run * share) / (run * (1 - share)); return b < 1 ? lerp(land, end, b) : end + (t - pre - run);
  }
  const lerp = (a, b, f) => a + (b - a) * f;

  function buildGameVideo(game, assets) {
    const TI = window.teamInsights, plan = reelPlan(game), look = TI.artLook();
    const card = document.createElement('canvas');
    const drawCard = u => TI.drawGameImage(game, {mvpPhoto: assets.mvpPhoto, canvas: card, reveal: u, look, photo: TI.videoArt(look)});
    drawCard(0);
    const reveal = (card.revealEnd || 5) / CARD_SPEED, photos = assets.photos || {};
    const numberOf = name => (typeof NAME_TO_JERSEY !== 'undefined' && NAME_TO_JERSEY[name] !== undefined ? String(NAME_TO_JERSEY[name]) : '');
    const marks = TI.gameRecords(game, TI.gameSummary(game).rows).marks || [];
    const allPlays = plan.innings.flatMap(i => i.plays);
    // A milestone belongs to a ball only when he hit just one of that kind in this game.
    const markOf = play => { const n = play.pa.batterName, hr = play.pa.result === 'HR', mine = allPlays.filter(p => p.pa.batterName === n && (hr ? p.pa.result === 'HR' : p.pa.result in VALUE)); if (mine.length !== 1) return ''; const m = marks.find(x => x.startsWith(n + ' ') && x.endsWith(hr ? '全壘打' : '安打')); return m ? m.slice(n.length + 1) : ''; };

    // ----- the running order -----
    const segs = [], at0 = {us: 0, opp: 0};
    segs.push({type: 'title', len: NAME_T});
    let last = at0, hit = 0;
    plan.innings.forEach((inn, i) => {
      const prev = plan.innings[i - 1], from = last;
      const change = plan.scored && (inn.before.us !== from.us || inn.before.opp !== from.opp);
      segs.push({type: 'beat', prev, inn, from, to: inn.before, change, len: change ? SCORE_T : BEAT_T}); last = inn.before;
      for (const it of inn.items) { const s = {type: it.kind, ...it, inn, elastic: !it.fixed}; if (it.kind === 'play' && it.play.pa.result in VALUE) s.turn = hit++; segs.push(s); }
    });
    const endScore = plan.innings.length ? {us: plan.final.us, opp: plan.final.opp} : last;
    if (plan.scored && (endScore.us !== last.us || endScore.opp !== last.opp)) segs.push({type: 'beat', prev: plan.innings[plan.innings.length - 1], inn: null, from: last, to: endScore, change: true, len: SCORE_T});
    // Every video runs 59 seconds (PO-411): all plays share one speed, faster in a long game and slower in a short one.
    // The finished card then stays still for 4 to 8 seconds; only a game with too few plays leaves it longer (PO-412).
    let still = STILL_T[0];
    const sum = f => segs.filter(f).reduce((a, s) => a + s.len, 0), scale = (f, k) => segs.forEach(s => { if (f(s)) s.len *= k; });
    const play = s => s.elastic, beat = s => s.type === 'beat', spare = () => MAX_T - reveal - still - sum(() => true), pace = () => 1 + spare() / Math.max(0.1, sum(play));
    segs.forEach(s => { s.base = s.len; });
    // Crowded: the replay goes first, then the inning titles tighten.
    if (allPlays.length && pace() < 0.7) { const k = segs.findIndex(s => s.type === 'replay'); if (k >= 0) segs.splice(k, 1); }
    if (allPlays.length && pace() < 0.7) scale(beat, 0.8);
    // The card gives up its seconds, 8 down to 4, before the plays run faster than 0.9 of their time.
    still = clamp(still + spare() + 0.1 * sum(play), STILL_T[0], STILL_T[1]);
    let speed = 1;
    if (spare() < 0) { speed = pace(); scale(play, speed); }
    else if (allPlays.length) {
      // Slower, up to 1.3 of their time; a home run never passes 4 s and the order of the extra bases holds.
      const slow = k => s => Math.min(s.base * k, SLOWEST[s.play.pa.result] || s.base * k), at = k => segs.filter(play).reduce((a, s) => a + slow(k)(s) - s.base, 0), room = spare();
      let lo = 1, hi = 1.3; if (at(hi) <= room) lo = hi; else for (let n = 0; n < 30; n++) { const m = (lo + hi) / 2; if (at(m) <= room) lo = m; else hi = m; }
      speed = lo; segs.forEach(s => { if (s.elastic) s.len = slow(lo)(s); });
      // Still too short (a handful of plays): more hits in slow motion, longer titles.
      const more = segs.filter(s => s.type === 'play' && s.play !== (plan.hero && plan.hero.play) && s.play.ball && s.play.pa.result in VALUE).sort((a, b) => VALUE[b.play.pa.result] - VALUE[a.play.pa.result]);
      for (const m of more) { if (spare() < REPLAY_T) break; segs.splice(segs.indexOf(m) + 1, 0, {...m, type: 'replay', elastic: false, len: REPLAY_T, base: REPLAY_T}); }
      scale(beat, Math.min(1.5, 1 + spare() / Math.max(0.1, sum(beat))));
    }
    const hold = allPlays.length ? spare() + still : STILL_T[1];
    segs.push({type: 'outro', len: reveal + hold});
    let at = 0; for (const s of segs) { s.start = at; at += s.len; }
    const duration = at;

    // ----- pictures and words -----
    const bg = makeBackground(look), stage = VS().make(W, H, look), pan = {x: 0, y: 0, z: 1.1};
    const ourName = TEAM.replace('系壘', ''), oppName = game.opponent || '對手', C = r => window.spray3d.COLOR[r] || window.spray3d.COLOR.out;
    const shorten = (str, max) => (str.length > max ? `${str.slice(0, max)}…` : str);
    const io = u => { const x = clamp(u); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
    // One entrance for every word: it rises from behind a line (0.45 s, no bounce).
    function rise(c, y, size, u, draw) {
      if (u <= 0) return; const e = 1 - Math.pow(1 - clamp(u / 0.45), 4);
      c.save(); c.beginPath(); c.rect(0, y - size * 1.05, W, size * 1.36); c.clip(); c.translate(0, (1 - e) * size * 1.3); draw(); c.restore();
    }
    function ground(c, dt, still) {
      const f = stage.cam.f, k = 1 - Math.exp(-2.4 * dt), tx = still ? 0 : -f.x * 46, ty = still ? 0 : clamp(f.y + 0.3, -0.6, 0.6) * 60;
      pan.x += (tx - pan.x) * k; pan.y += (ty - pan.y) * k; pan.z += ((still ? 1 : 1.1) - pan.z) * (1 - Math.exp(-(still ? 7 : 2) * dt));
      const w = W * pan.z, h = H * pan.z, mx = (w - W) / 2, my = (h - H) / 2; c.drawImage(bg, -mx + clamp(pan.x, -mx, mx), -my + clamp(pan.y, -my, my), w, h);
    }
    // q: 0 in its place under the masthead, 1 in the middle of the frame. Only a figure that changed moves, once.
    function score(c, P, s, q, roll) {
      const y = lerp(350, 940, q), size = lerp(96, 300, q), gap = lerp(34, 96, q), ny = lerp(336, 640, q), ns = lerp(44, 64, q);
      c.save(); c.globalAlpha *= clamp(Math.abs(q - 0.5) * 4 - 0.8); P.title(shorten(ourName, 6), P0, ny, ns); P.title(shorten(oppName, 6), RIGHT, ny, ns, P.INK, 'right'); c.restore(); // out of the figures' way while they grow
      if (!plan.scored) { P.text('vs', W / 2, lerp(336, 640, q), lerp(40, 52, q), P.SUB, 'center'); return; }
      P.text('：', W / 2, y - size * 0.1, size * 0.66, P.SUB, 'center');
      const figure = (side, x, align) => {
        const r = roll && roll[side]; if (!r || r.u <= 0) { P.text(r ? r.from : s[side], x, y, size, P.INK, align, 700); return; }
        const e = 1 - Math.pow(1 - clamp(r.u / 0.5), 4);
        c.save(); c.beginPath(); c.rect(0, y - size * 0.92, W, size * 1.08); c.clip();
        if (e < 1) { c.save(); c.translate(0, -e * size * 1.1); P.text(r.from, x, y, size, P.INK, align, 700); c.restore(); } c.translate(0, (1 - e) * size * 1.1); P.text(r.to, x, y, size, P.INK, align, 700); c.restore();
        c.save(); c.globalAlpha *= clamp((r.u - 0.25) / 0.2) * q; P.text(`＋${r.to - r.from}`, side === 'us' ? W / 2 - gap : W / 2 + gap, y + 110, 64, P.INK, align, 700); c.restore();
      };
      figure('us', W / 2 - gap, 'right'); figure('opp', W / 2 + gap, 'left');
    }
    function masthead(c, P) {
      const tx = ok(assets.logo) ? P0 + 78 : P0; if (ok(assets.logo)) c.drawImage(assets.logo, P0, SAFE.top, 60, 60);
      P.title(TEAM, tx, SAFE.top + 41, 32); P.text([game.date, tagLabel(game.tag)].filter(Boolean).join('　'), RIGHT, SAFE.top + 40, 28, P.INK, 'right', 500);
    }
    function outsRow(P, c, inn, n) {
      P.text(`第 ${inn.num} 局`, W / 2 - (n == null ? 0 : 20), 420, 32, P.INK, n == null ? 'center' : 'right', 700); if (n == null) return;
      for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(W / 2 + 14 + i * 32, 409, 9, 0, 7); if (i < n) { c.fillStyle = P.INK; c.fill(); } else { c.lineWidth = 2; c.strokeStyle = P.SUB; c.stroke(); } }
    }
    // The inning so far, one cell for each batter - the same cells as on the closing card.
    function strip(c, P, inn, done, now, u) {
      // Ten at most: a longer inning slides along with the batters.
      const all = inn.plays.length, n = Math.min(10, all), from = clamp(done - n + 1, 0, all - n), gap = 8, w = Math.min(150, (RIGHT - P0 - gap * (n - 1)) / n), y = 1664, h = 52;
      inn.plays.slice(from, from + n).forEach((p, i) => {
        const x = P0 + i * (w + gap), on = i + from < done; c.beginPath(); c.roundRect(x, y, w, h, 12);
        const isHit = TI.isHitCode(p.pa.result); c.fillStyle = !on ? 'rgba(255,255,255,0.07)' : isHit ? '#ffffff' : p.pa.result === 'BB' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.12)'; c.fill();
        if (!on) return; const word = TI.PA_WORD[p.pa.result] || '出局'; let fs = 28; while (fs > 18 && P.width(word, fs, 700) > w - 8) fs--;
        P.text(word, x + w / 2, y + h / 2 + fs * 0.36, fs, isHit ? '#0b1322' : P.INK, 'center', isHit ? 700 : 500);
      });
    }
    function face(c, P, name, x, y, size, a = 1) {
      const img = photos[name], r = size * 0.18; c.save(); c.globalAlpha *= a; c.beginPath(); c.roundRect(x, y, size, size, r); c.clip();
      if (ok(img)) { const s = Math.min(img.naturalWidth, img.naturalHeight); c.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x, y, size, size); }
      else { c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(x, y, size, size); P.text(numberOf(name) || name.slice(0, 1), x + size / 2, y + size * 0.66, size * 0.46, P.INK, 'center', 700); }
      c.restore();
    }
    // One batter: face, name, how he hit it; the result when it is decided. Extra bases get the big word.
    function batter(c, P, play, u, t, {big = play.bases > 1 && play.pa.result in VALUE, told = t > play.decided, since = 0, note = ''} = {}) {
      const p = play.pa, sit = window.spray3d.situation(play, t), S = 156, y = 1470, tx = P0 + S + 30;
      if (big && told) { const g = c.createLinearGradient(0, 1040, 0, 1240), a = clamp(since / 0.25); g.addColorStop(0, `rgba(${world},0)`); g.addColorStop(1, `rgba(${world},${0.6 * a})`); c.save(); c.globalCompositeOperation = 'source-over'; c.fillStyle = g; c.fillRect(0, 1040, W, H - 1040); c.restore(); }
      face(c, P, p.batterName, P0, y, S, clamp(u / 0.25));
      const label = window.spray3d.LABEL[p.result] || p.result, slot = p.slot && p.slot < 90 ? `第 ${p.slot} 棒` : '替補';
      rise(c, y + 84, 84, u, () => P.fit(p.batterName, tx, y + 84, 84, big ? 700 : 380));
      rise(c, y + 140, 34, u - 0.06, () => P.text([slot, note || (play.ball ? sit.hit : '')].filter(Boolean).join('　'), tx, y + 140, 34, P.INK, 'left', 500));
      if (!told) return;
      if (big) rise(c, 1400, p.result === 'HR' ? 210 : 176, since, () => P.title(label, P.look === 'sky' ? P0 : W / 2, 1400, p.result === 'HR' ? 210 : 176, P.INK, P.look === 'sky' ? 'left' : 'center'));
      else rise(c, y + 82, 64, since, () => P.result(label, y + 82, 64, C(p.result), 400));
    }

    const shade = (c, a) => { if (a > 0) { c.fillStyle = `rgba(${world},${a})`; c.fillRect(0, 0, W, H); } };
    let prevT = 0, prevSeg = null;
    const world = {star: '0,0,0', sky: '8,26,60'}[look];
    function put(c, alpha, low = 1) { // the stage over the photograph, then the words' ground
      stage.melt([300, 640], [1080, 1500, 0.86 * low]); c.save(); c.globalAlpha = alpha; c.drawImage(stage.canvas, 0, 0); c.restore();
      const g = c.createLinearGradient(0, 1080, 0, 1480); g.addColorStop(0, `rgba(${world},0)`); g.addColorStop(1, `rgba(${world},${0.5 * low})`); c.fillStyle = g; c.fillRect(0, 1080, W, H - 1080);
      const k = c.createLinearGradient(0, 300, 0, 560); k.addColorStop(0, `rgba(${world},0.3)`); k.addColorStop(1, `rgba(${world},0)`); c.fillStyle = k; c.fillRect(0, 0, W, 560);
    }
    const CAMERA = s => { const r = s.play.pa.result; if (!s.play.ball) return r === 'BB' ? 'walk' : r in VALUE || r === 'E' ? 'run' : 'plate'; if (s.play.bases > 1) return 'chase'; if (r in VALUE) return ['high', 'side', 'chase'][s.turn % 3]; return ['high', 'side'][s.first % 2]; };
    function playScene(c, dt, s, u, kind, sim, cut, opts = {}) {
      const play = s.play, flying = play.ball && sim < play.ball.landAt + 0.12, k = !flying && play.bases > 1 && !opts.stay ? 'run' : kind;
      const sh = VS().shot(k, play, sim, play.ball ? clamp(sim / play.ball.landAt) : u); if (cut) s.ran = false; const turn = k === 'run' && kind !== 'run' && !s.ran; if (turn) s.ran = true; sh.cut = cut || turn; // the broadcast's cut: from the ball to the batter
      stage.follow(sh, dt);
      const told = sim > play.decided, tint = clamp((sim - Math.min(play.decided, play.ball ? play.ball.landAt : 9)) / 0.35), leave = clamp((s.len - u) / 0.16), color = C(play.pa.result);
      const head = play.ball && k !== 'run' ? window.spray3d.geo.ballAt(play.ball, Math.min(sim, play.ball.total)) : window.spray3d.geo.runnerAt(play, sim);
      stage.field({x: head.x, y: 0, z: head.z});
      stage.way(play, sim, play.bases ? '#ffffff' : 'rgba(255,255,255,0.45)', leave);
      stage.ball(play.ball, sim, color, {alpha: leave, tint, body: sim < (play.ball ? play.ball.total + 0.4 : 0)});
      if (play.ball) stage.mark(play.ball, color, sim - play.ball.landAt, leave);
      if (!opts.noman) stage.man(play, sim, photos[play.pa.batterName], numberOf(play.pa.batterName), {alpha: leave * (told && !play.bases ? clamp(1 - (sim - play.decided) / 0.5) : 1)});
      return {told, tint};
    }
    // The scorebook's K, filling the frame the moment the third strike lights up; it stays until the next batter.
    function bigK(c, P, v, left) {
      if (v <= 0) return; const e = 1 - Math.pow(1 - clamp(v / 0.28), 4), size = 900, a = clamp(v / 0.1) * clamp(left / 0.12);
      c.save(); c.globalAlpha = a; const g = c.createLinearGradient(0, 430, 0, 1420); [[0, 0], [0.18, 0.5], [0.75, 0.5], [1, 0]].forEach(([p, o]) => g.addColorStop(p, `rgba(${world},${o})`)); c.fillStyle = g; c.fillRect(0, 430, W, 990);
      c.translate(W / 2, 850); c.scale(1.35 - 0.35 * e, 1.35 - 0.35 * e); P.title('K', 0, size * 0.36, size, P.INK, 'center'); c.restore();
    }
    // A strikeout is three strikes and a walk four balls: one light for each, then the result.
    function lights(c, P, r, u, len) {
      const k = r in {K: 1, '界外K': 1, K_FOUL: 1}, n = k ? 3 : r === 'BB' ? 4 : 0, end = k ? CALL_AT : 0.52; if (!n) return;
      const y = 1360, R = 24, gap = 84, x = P0 + 170, a = clamp((u - 0.05) / 0.2) * clamp((len - u) / 0.12);
      c.save(); c.globalAlpha = a; P.title(k ? '好球' : '壞球', P0, y + 18, 54);
      for (let i = 0; i < n; i++) {
        const v = clamp((u - len * (0.12 + (end - 0.12) * i / (n - 1))) / 0.12), cx = x + i * gap;
        c.beginPath(); c.arc(cx, y, R, 0, 7); c.lineWidth = 4; c.strokeStyle = P.INK; c.stroke();
        if (v > 0) { c.beginPath(); c.arc(cx, y, R * (1 - Math.pow(1 - v, 3)), 0, 7); c.fillStyle = k && i === n - 1 ? C(r) : P.INK; c.fill(); }
      }
      c.restore();
    }
    function draw(c, t) {
      const dt = clamp(t - prevT, 1 / FPS, 0.2); prevT = t;
      const s = segs.find(x => t < x.start + x.len) || segs[segs.length - 1], u = t - s.start, cut = s !== prevSeg; prevSeg = s;
      const P = painter(c, look); ground(c, dt, s.type === 'outro');
      if (s.type === 'outro') { drawCard(Math.max(0, u - 0.1) * CARD_SPEED); c.save(); c.globalAlpha = clamp(u / 0.45); c.drawImage(card, 0, 0); c.restore(); return; }
      if (s.type === 'title') { const v = u + 0.65; // the first frame already shows the title
        stage.follow({...VS().shot('wide', null, 0, u), cut}, dt); stage.field({x: 0, y: 0, z: 90}); put(c, 0.16 * clamp(v / 0.3), 0.4); shade(c, 0.4 * clamp(v / 0.3));
        const x = P.look === 'sky' ? P0 : W / 2, y = P.look === 'sky' ? 1330 : 900, a = 1 - clamp((u - s.len + 0.12) / 0.12);
        c.save(); c.globalAlpha = a; const e = ease(v / 0.5);
        if (ok(assets.logo)) { const z = 200; c.save(); c.globalAlpha = a * clamp(v / 0.3); c.drawImage(assets.logo, P.look === 'sky' ? P0 : W / 2 - z / 2, y - 310 + (1 - e) * 24, z, z); c.restore(); }
        rise(c, y + 40, 136, v - 0.05, () => P.fit('賽後重播', x, y + 40, 136, RIGHT - P0, P.align));
        rise(c, y + 150, 52, v - 0.13, () => P.fit(`${ourName} vs ${oppName}`, x, y + 150, 52, RIGHT - P0, P.align));
        rise(c, y + 216, 32, v - 0.2, () => P.text([game.date, tagLabel(game.tag), `${plan.total} 個打席`].filter(Boolean).join('　'), x, y + 216, 32, P.INK, P.align)); c.restore(); return;
      }
      if (s.type === 'replay') {
        const sim = 0.12 + u * (s.play.ball.landAt + 0.25) / (s.len - 0.9);
        playScene(c, dt, s, u, 'out', Math.min(sim, s.play.ball.total + 1), cut, {stay: true, noman: true}); put(c, 1);
        masthead(c, P); rise(c, 350, 56, u, () => P.title('慢動作重播', P.look === 'sky' ? P0 : W / 2, 350, 56, P.INK, P.align));
        batter(c, P, s.play, u, sim, {big: false, told: true, since: u + 0.45, note: markOf(s.play)}); return;
      }
      if (s.type === 'beat') {
        const L = s.base, u = (t - s.start) * L / s.len;
        stage.follow({...VS().shot('wide', null, 0, u), cut: segs.indexOf(s) < 3 && cut}, dt); stage.field({x: 0, y: 0, z: 90});
        const inA = clamp(u / 0.25), outA = clamp((u - L + 0.3) / 0.3), first = !s.prev;
        put(c, lerp(first ? 0.16 : 1, 0.16, inA) + (s.inn ? 0.84 * outA : -0.16 * outA), 0.4); shade(c, 0.4 * (first ? 1 : inA) * (s.inn ? 1 - outA : 1)); masthead(c, P);
        const q = s.change ? io(u / 0.42) * (s.inn ? 1 - io((u - L + 0.42) / 0.42) : 1) : 0, a = clamp(u / 0.2);
        c.save(); c.globalAlpha = first ? a : 1; const our = s.to.us !== s.from.us, t1 = u - 0.42, t2 = u - (our ? 0.72 : 0.42);
        score(c, P, s.to, q, s.change ? {us: {from: s.from.us, to: s.to.us, u: s.to.us !== s.from.us ? t1 : 0}, opp: {from: s.from.opp, to: s.to.opp, u: s.to.opp !== s.from.opp ? t2 : 0}} : null); c.restore();
        const big = s.change ? 1270 : P.look === 'sky' ? 1240 : 930, x = P.look === 'sky' ? P0 : W / 2, two = s.change && s.prev && s.inn, gone = 1 - clamp((u - L + 0.22) / 0.2);
        const word = (str, v) => rise(c, big, 150, v, () => P.title(str, x, big, 150, P.INK, P.align)), line = (str, v) => rise(c, big + 78, 40, v, () => P.text(str, x, big + 78, 40, P.INK, P.align, 500));
        const hits = s.prev && (s.prev.hits ? `我們打了 ${s.prev.hits} 支安打` : '我們沒有安打');
        // First the inning that is over and its runs, then the name of the next one.
        c.save(); c.globalAlpha = two ? 1 - clamp((u - SWAP_T + 0.16) / 0.16) : gone;
        if (two || !s.inn) { if (!two || u < SWAP_T) { word(s.inn ? `第 ${s.prev.num} 局結束` : '比賽結束', u - 0.04); line(s.inn ? hits : `第 ${s.prev.num} 局${hits}`, u - 0.12); } }
        else { word(`第 ${s.inn.num} 局`, u - 0.04); if (s.prev) line(plan.scored ? `第 ${s.prev.num} 局雙方都沒有得分` : `第 ${s.prev.num} 局${hits}`, u - 0.12); } c.restore();
        if (two && u > SWAP_T) { c.save(); c.globalAlpha = gone; word(`第 ${s.inn.num} 局`, u - SWAP_T); c.restore(); } return;
      }
      // An inning's plays.
      const inn = s.inn;
      const sim = playClock(s.play, u, s.len), r = playScene(c, dt, s, u, CAMERA(s), sim, cut); put(c, 1);
      masthead(c, P); score(c, P, inn.before, 0); const told = s.play.bases > 1 && s.play.ball ? sim > s.play.ball.landAt : s.play.pa.result === 'BB' ? sim > s.play.runStart : r.told; if (cut) s.toldAt = null; if (told && s.toldAt == null) s.toldAt = u;
      outsRow(P, c, inn, window.spray3d.situation(s.play, sim).outs);
      if (s.play.strikeout && told) bigK(c, P, u - s.toldAt + 0.02, s.len - u);
      c.save(); c.globalAlpha = clamp((s.len - u) / 0.12); batter(c, P, s.play, u, sim, {told, since: told ? u - s.toldAt : 0, note: r.told && markOf(s.play)}); c.restore(); if (!s.play.ball) lights(c, P, s.play.pa.result, u, s.len); strip(c, P, inn, s.first + (told ? 1 : 0));
    }
    return {duration, draw, speed, hold, segments: segs.map(s => ({type: s.type, len: s.len, start: s.start, inn: s.inn && s.inn.num, prev: s.prev && s.prev.num, from: s.from, to: s.to, bar: s.inn && s.inn.before, result: s.play && s.play.pa.result, plays: (s.plays || (s.play ? [s.play] : [])).map(p => p.pa)}))};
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
