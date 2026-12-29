/* The stage of the postgame video (WO-44): the same field as spray3d.js, drawn over the whole story frame by a free
   camera that can stand anywhere - behind home, beside a base, behind the ball in flight or beyond the outfield wall.
   Only recorded things are drawn: the ball's path, the batter and the bases he reached. No fielders. */
(function() {
  'use strict';
  const G = window.spray3d.geo;
  const {FAN, STRIPES, DIRT, BASES, MOUND, FENCE, WALL_H, FOUL_L, FOUL_R, fenceAt, ballAt, runnerAt} = G;
  const NEAR = 3;
  const lerp = (a, b, f) => a + (b - a) * f, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const V = (x, y, z) => ({x, y, z});
  const add = (a, b, s = 1) => V(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
  const mix = (a, b, f) => V(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f));
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const norm = a => { const l = Math.hypot(a.x, a.y, a.z) || 1; return V(a.x / l, a.y / l, a.z / l); };
  const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

  // Night under lights on the star look, daylight on the sky look (the greens of spray3d.js, a little fuller).
  const PAINT = {
    star: {grass: '#153f2d', mow: 'rgba(255,255,255,0.035)', dirt: '#5a3c28', track: '#4b3222', infield: '#1a4a35', mound: '#694630', foul: '#0f3022', edge: '#0a1812', wall: '#0c2219', chalk: 'rgba(245,245,247,0.9)', path: 'rgba(245,245,247,0.4)', fall: '0,0,0'},
    sky: {grass: '#2f6f47', mow: 'rgba(255,255,255,0.06)', dirt: '#8a5b3b', track: '#7c5236', infield: '#347a50', mound: '#96684a', foul: '#29623f', edge: '#173a2b', wall: '#1b4633', chalk: 'rgba(255,255,255,0.95)', path: 'rgba(255,255,255,0.5)', fall: '6,18,44'}
  };
  // The whole field with its foul ground, as one slab: a rounded corner behind home and a strip outside both lines.
  const FOUL = 30;
  const SLAB = (() => {
    const nR = norm(V(FOUL_R.z, 0, -FOUL_R.x)), nL = norm(V(-FOUL_L.z, 0, FOUL_L.x)), pts = [];
    const a0 = Math.atan2(nL.z, nL.x), a1 = Math.atan2(nR.z, nR.x) ;
    let from = a0, to = a1; if (to < from) to += Math.PI * 2; // the short way round, behind home
    for (let i = 0; i <= 20; i++) { const a = from + (to - from) * i / 20; pts.push(V(Math.cos(a) * FOUL * 1.25, 0, Math.sin(a) * FOUL * 1.25)); }
    pts.push(add(V(FOUL_R.x, 0, FOUL_R.z), nR, FOUL * 0.55));
    for (let i = 0; i <= 64; i++) { const p = fenceAt(FENCE.a1 + (FENCE.a0 - FENCE.a1) * i / 64); pts.push(V(p.x, 0, p.z)); }
    pts.push(add(V(FOUL_L.x, 0, FOUL_L.z), nL, FOUL * 0.55));
    return pts;
  })();
  const arc = (r, y = 0) => { const out = []; for (let i = 0; i <= 64; i++) { const a = FENCE.a1 + (FENCE.a0 - FENCE.a1) * i / 64; out.push(V(FENCE.cx + r * Math.cos(a), y, FENCE.cz + r * Math.sin(a))); } return out; };
  const TRACK = [...arc(FENCE.r), ...arc(FENCE.r - 13).reverse()];
  const disc = (x, z, r, n = 28) => Array.from({length: n}, (_, i) => V(x + r * Math.cos(i / n * Math.PI * 2), 0, z + r * Math.sin(i / n * Math.PI * 2)));
  const flat = pts => pts.map(p => V(p.x, p.y || 0, p.z));
  const INFIELD = BASES.map(b => V(MOUND.x + (b.x - MOUND.x) * 0.74, 0, MOUND.z + (b.z - MOUND.z) * 0.74));
  const box = (x0, z0, x1, z1) => [V(x0, 0, z0), V(x1, 0, z0), V(x1, 0, z1), V(x0, 0, z1)];

  function make(W, H, look) {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d'), col = PAINT[look];
    const cam = {eye: V(0, 60, -95), at: V(0, 0, 110), F: 1100, cx: W / 2, cy: 860, f: V(0, 0, 1), r: V(1, 0, 0), u: V(0, 1, 0)};
    let fresh = true;
    function aim() { cam.f = norm(add(cam.at, cam.eye, -1)); cam.r = norm(cross(V(0, 1, 0), cam.f)); cam.u = cross(cam.f, cam.r); }
    // The camera operator: every value eases toward the shot (never past it), the look a little quicker than the feet.
    function follow(shot, dt) {
      if (fresh || shot.cut) { cam.eye = {...shot.eye}; cam.at = {...shot.at}; cam.F = shot.F; fresh = false; }
      else {
        const e = 1 - Math.exp(-(shot.feet || 3.4) * dt), l = 1 - Math.exp(-(shot.head || 5.5) * dt);
        cam.eye = mix(cam.eye, shot.eye, e); cam.at = mix(cam.at, shot.at, l); cam.F = lerp(cam.F, shot.F, e);
      }
      cam.eye.y = Math.max(4, cam.eye.y); aim();
    }
    const toCam = p => { const d = add(p, cam.eye, -1); return V(dot(d, cam.r), dot(d, cam.u), dot(d, cam.f)); };
    const screen = q => ({x: cam.cx + q.x / q.z * cam.F, y: cam.cy - q.y / q.z * cam.F, z: q.z, s: cam.F / q.z});
    const project = p => { const q = toCam(p); return q.z < NEAR ? null : screen(q); };
    // Everything behind the camera is cut off at a near plane, so it can stand inside the field.
    function clip(pts) {
      const q = pts.map(toCam), out = [];
      for (let i = 0; i < q.length; i++) {
        const a = q[i], b = q[(i + 1) % q.length], ia = a.z >= NEAR, ib = b.z >= NEAR;
        if (ia) out.push(a);
        if (ia !== ib) out.push(mix(a, b, (NEAR - a.z) / (b.z - a.z)));
      }
      return out.map(p => screen(p.z < NEAR ? V(p.x, p.y, NEAR) : p));
    }
    function poly(pts, fill) {
      const q = clip(pts); if (q.length < 3) return;
      c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); c.fillStyle = fill; c.fill();
    }
    // A painted line: a flat strip on the ground, so it is wide up close and thin far away.
    function strip(a, b, w, fill) {
      const d = norm(add(b, a, -1)), n = V(-d.z * w / 2, 0, d.x * w / 2);
      poly([add(a, n), add(b, n), add(b, n, -1), add(a, n, -1)], fill);
    }
    function wire(pts, color, width) {
      c.beginPath(); let on = false;
      for (const p of pts) { const q = project(p); if (!q) { on = false; continue; } on ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); on = true; }
      c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.stroke();
    }

    function field(focus) {
      c.clearRect(0, 0, W, H);
      // The slab's side: the field floats over the photograph.
      for (let i = 0; i < SLAB.length; i++) { const a = SLAB[i], b = SLAB[(i + 1) % SLAB.length]; poly([a, b, V(b.x, -9, b.z), V(a.x, -9, a.z)], col.edge); }
      poly(SLAB, col.foul); poly(flat(FAN), col.grass);
      for (const s of STRIPES) poly(flat(s), col.mow);
      for (const r of [188, 160]) poly([...arc(r), ...arc(r - 14).reverse()], col.mow);
      poly(TRACK, col.track); poly(flat(DIRT), col.dirt); poly(disc(0, 0, 19), col.dirt);
      poly(INFIELD, col.infield); poly(disc(MOUND.x, MOUND.z, 10), col.mound);
      strip(V(-3.4, 0, MOUND.z), V(3.4, 0, MOUND.z), 1.3, col.chalk);
      for (let i = 0; i < 4; i++) { const a = BASES[i], b = BASES[(i + 1) % 4]; strip(V(a.x, 0, a.z), V(b.x, 0, b.z), 1, col.path); }
      strip(V(0, 0, 0), V(FOUL_L.x, 0, FOUL_L.z), 1.5, col.chalk); strip(V(0, 0, 0), V(FOUL_R.x, 0, FOUL_R.z), 1.5, col.chalk);
      for (const s of [-1, 1]) { const b = box(s * 5.5, -7, s * 12.5, 8); b.forEach((p, i) => strip(p, b[(i + 1) % 4], 0.6, col.path)); }
      // The light falls off away from the play.
      const q = focus && project(focus);
      if (q) {
        const g = c.createRadialGradient(q.x, q.y, 120, q.x, q.y, 1250);
        g.addColorStop(0, `rgba(${col.fall},0)`); g.addColorStop(0.35, `rgba(${col.fall},0.06)`); g.addColorStop(1, `rgba(${col.fall},${look === 'star' ? 0.62 : 0.42})`);
        c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(0, 0, W, H); c.restore();
      }
      const foot = arc(FENCE.r), top = arc(FENCE.r, WALL_H);
      for (let i = 0; i < 64; i++) poly([foot[i], foot[i + 1], top[i + 1], top[i]], col.wall);
      wire(top, col.chalk, 3);
      for (const p of [fenceAt(FENCE.a0), fenceAt(FENCE.a1)]) wire([V(p.x, 0, p.z), V(p.x, 58, p.z)], col.chalk, 4);
      for (let i = 1; i < 4; i++) bag(i, 1);
      poly([V(-3.4, 0, 1.6), V(3.4, 0, 1.6), V(3.4, 0, -1), V(0, 0, -4), V(-3.4, 0, -1)], '#ffffff');
    }
    function bag(i, size) { const b = BASES[i % 4], s = 3.6 * size; poly([V(b.x - s, 0.4, b.z), V(b.x, 0.4, b.z + s), V(b.x + s, 0.4, b.z), V(b.x, 0.4, b.z - s)], '#ffffff'); }

    // The ball's way: a ribbon in perspective over a faint curtain down to the grass. White while it is in the air; the
    // colour of the result runs along it once the play is decided (tint 0-1).
    function ball(plan, t, color, {alpha = 1, tint = 0, body = true, curtain = true} = {}) {
      if (!plan || t <= 0) return;
      const tt = Math.min(t, plan.total), n = Math.max(10, Math.ceil(tt * 34)), P = [];
      for (let i = 0; i <= n; i++) P.push(ballAt(plan, tt * i / n));
      c.save(); c.globalAlpha = alpha;
      if (curtain) for (let i = 0; i < n; i++) poly([P[i], P[i + 1], V(P[i + 1].x, 0, P[i + 1].z), V(P[i].x, 0, P[i].z)], look === 'star' ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.1)');
      const Q = P.map(project), wide = s => clamp(s * 1.15, 5, 26);
      const run = (from, to, style, extra) => { c.lineCap = 'round'; for (let i = Math.max(1, from); i <= to; i++) { const a = Q[i - 1], b = Q[i]; if (!a || !b) continue; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.strokeStyle = style; c.lineWidth = wide(b.s) * (0.35 + 0.65 * i / n) + extra; c.stroke(); } };
      if (look === 'sky') { c.globalAlpha = alpha * 0.4; run(1, n, '#06121f', 5); c.globalAlpha = alpha; }
      run(1, n, '#ffffff', 0); if (tint > 0) run(1, Math.round(n * tint), color, 0);
      const p = P[n], q = Q[n];
      if (body && q) {
        const sh = 2 + p.y * 0.02; poly(disc(p.x, p.z, sh, 16), `rgba(0,0,0,${0.42 - Math.min(0.22, p.y / 500)})`);
        const r = clamp(q.s * 2, 9, 46);
        c.beginPath(); c.arc(q.x, q.y, r, 0, 7); c.fillStyle = '#ffffff'; c.fill();
        if (r > 15) { // up close: the ball's own seams, turning
          c.save(); c.beginPath(); c.arc(q.x, q.y, r, 0, 7); c.clip(); c.translate(q.x, q.y); c.rotate(t * 5); c.strokeStyle = '#c8102e'; c.lineWidth = Math.max(1.5, r * 0.08);
          for (const s of [-1, 1]) { c.beginPath(); c.arc(s * r * 1.15, 0, r * 0.85, 0, 7); c.stroke(); } c.restore();
        }
      }
      c.restore();
    }
    // Where it came down: one ring that opens once, then a dot that stays.
    function mark(plan, color, since, alpha = 1) {
      if (!plan || since < 0) return;
      const p = plan.land, u = clamp(since / 0.55), e = 1 - Math.pow(1 - u, 3);
      c.save(); c.globalAlpha = alpha; poly(disc(p.x, p.z, 4), color);
      if (u < 1) { c.globalAlpha = alpha * (1 - u); wire([...disc(p.x, p.z, 5 + e * 22), V(p.x + 5 + e * 22, 0, p.z)], color, 6 * (1 - u) + 1); }
      c.restore();
    }
    // The bases the batter takes: his way lights up behind him, and each bag he touches grows for a moment.
    function way(play, t, color, alpha = 1) {
      const r = runnerAt(play, t), legs = r.legs; if (legs <= 0) return;
      c.save(); c.globalAlpha = alpha;
      for (let i = 0; i < Math.ceil(legs); i++) { const a = BASES[i % 4], b = BASES[(i + 1) % 4], f = Math.min(1, legs - i); strip(V(a.x, 0.2, a.z), V(lerp(a.x, b.x, f), 0.2, lerp(a.z, b.z, f)), 3, color); }
      if (play.bases) for (let i = 1; i <= Math.min(play.bases, Math.floor(legs + 1e-6)); i++) { const since = t - play.runStart - i * play.legT; bag(i, 1 + 0.9 * Math.max(0, 1 - since / 0.5)); }
      c.restore();
    }
    // The batter himself: his photograph (or his number) running the bases.
    function man(play, t, photo, number, {alpha = 1, scale = 1} = {}) {
      const r = runnerAt(play, t), q = project(V(r.x, 9, r.z)); if (!q || alpha <= 0) return;
      const R = clamp(q.s * 8.5, 30, 62) * scale;
      alpha *= clamp((Math.min(q.x, W - q.x) - R - 6) / 40); if (alpha <= 0) return; // he leaves the picture whole: never half a face at the edge
      c.save(); c.globalAlpha = alpha;
      poly(disc(r.x, r.z, 4.5, 18), 'rgba(0,0,0,0.38)');
      c.beginPath(); c.arc(q.x, q.y, R + 4, 0, 7); c.fillStyle = '#ffffff'; c.fill();
      c.beginPath(); c.arc(q.x, q.y, R, 0, 7);
      if (photo && photo.naturalWidth) { c.save(); c.clip(); const s = Math.min(photo.naturalWidth, photo.naturalHeight); c.drawImage(photo, (photo.naturalWidth - s) / 2, (photo.naturalHeight - s) / 2, s, s, q.x - R, q.y - R, R * 2, R * 2); c.restore(); }
      else if (number) { c.fillStyle = '#10233f'; c.font = `700 ${R * 0.95}px "TK Gothic",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(number, q.x, q.y + 2); }
      c.restore();
    }
    // The field melts into the photograph above and into the words' ground below.
    function melt(top, bottom) {
      const g = c.createLinearGradient(0, top[0], 0, top[1]); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
      const h = c.createLinearGradient(0, bottom[0], 0, bottom[1]); h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(1, `rgba(0,0,0,${bottom[2]})`);
      c.save(); c.globalCompositeOperation = 'destination-out'; c.fillStyle = g; c.fillRect(0, 0, W, top[1]); c.fillStyle = h; c.fillRect(0, bottom[0], W, H - bottom[0]); c.restore();
    }
    return {canvas, cam, follow, field, ball, mark, way, man, melt, project, reset: () => { fresh = true; }};
  }

  // ---------- Shots: where the camera stands, by what is known of the play ----------
  const ZERO = V(0, 0, 0);
  const headOf = (play, t) => (play.ball ? ballAt(play.ball, clamp(t, 0, play.ball.total)) : V(0, 5, 0));
  function shot(kind, play, t, u = 0) {
    const b = play && play.ball, B = play ? headOf(play, t) : ZERO, next = play ? headOf(play, t + 0.35) : ZERO;
    const L = b ? (b.out ? b.land : b.end) : V(0, 0, 60), len = Math.hypot(L.x, L.z) || 1, d = V(L.x / len, 0, L.z / len), R = play ? runnerAt(play, Math.max(0, t)) : ZERO;
    const lead = mix(B, next, 0.6), side = L.x >= 0 ? -1 : 1; // look at the play from across the field
    if (kind === 'wide') return {eye: V(Math.sin(u * 0.5) * 60, 205, -150), at: V(0, 0, 100), F: 900, feet: 2, head: 2.4};
    if (kind === 'top') return {eye: V(0, 400, 16), at: V(0, 0, 92), F: 940, feet: 3, head: 3};
    if (kind === 'plate') return {eye: V(20, 13, -46 + 20 * clamp(u / 1.7)), at: V(2, 9, 20), F: 900, feet: 4, head: 5};
    if (kind === 'walk') return {eye: V(-22, 26, -44), at: V(R.x * 0.72 + 12, 4, R.z * 0.72 + 16), F: 980, feet: 3.4, head: 4};
    // High behind home, the broadcast's own shot: it leans after the ball and closes in as it lands.
    if (kind === 'high') return {eye: V(-L.x * 0.22, 74 + B.y * 0.12, -96 + 40 * clamp(u)), at: V(lead.x * 0.8, lead.y * 0.55, lerp(70, lead.z, 0.75)), F: 1040 + 260 * clamp(u), feet: 3.4, head: 5};
    // Behind the ball, in the air with it.
    if (kind === 'chase') { const back = 112; return {eye: V(B.x - d.x * back + side * d.z * 62, 58 + B.y * 0.62, B.z - d.z * back - side * d.x * 62), at: V(lead.x * 0.92 + d.x * 14, lead.y * 0.62, lead.z * 0.92 + d.z * 14), F: 860, feet: 4.6, head: 6}; }
    // From the side of the infield, low.
    if (kind === 'side') return {eye: V(side * 128, 78, -34), at: V(lerp(0, lead.x, 0.8), lead.y * 0.62, lerp(38, lead.z, 0.8)), F: 940 + 180 * clamp(u), feet: 3, head: 5};
    // Following the batter round the bases.
    if (kind === 'run') return {eye: V(R.x * 0.3 - 46, 92, R.z * 0.3 - 92), at: V(R.x * 0.62, 0, R.z * 0.5 + 26), F: 1080, feet: 2.4, head: 3.6};
    // Beyond the landing, looking back at the plate while the ball comes to us: the replay.
    if (kind === 'out') { const back = Math.max(len + 74, 150); return {eye: V(d.x * back + d.z * 44, 78, d.z * back - d.x * 44), at: V(B.x * 0.8, B.y * 0.5, B.z * 0.8 + 4), F: 860 + 120 * clamp(u), feet: 3, head: 5}; }
    return shot('wide', play, t, u);
  }
  window.videoStage = {make, shot};
})();
