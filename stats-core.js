/* stats-core.js: shared statistics primitives (WO-22 rev 3). Pure functions only: no DOM, storage or network.
 *
 * One home for the rules every page must agree on, so the same number is never computed two ways:
 *  - rate():            a ratio whose denominator is 0 (or missing) is "no value" (null), never 0 (R07, G63).
 *  - percentileRank():  the single team percentile (R04/R05, G42/G104): Hazen mid-rank 100 x (worse + 0.5 x same) / n
 *                       inside the qualified pool, the player counted in the pool. Whether the player is in the pool
 *                       is passed explicitly (inPool); a player outside it gets no PR (null, shown as "未排名（n/40 打席）").
 *                       A pool under minPool (6 batters; 5 pitchers, G112 A14) gives no PR at all. Missing values are
 *                       left out, never counted as 0 (R03).
 *  - sharedRanks():     standings where values equal at the displayed precision share a rank: 1, 1, 3 (G15).
 *  - batterOuts():      outs the batter is charged with on one plate appearance, from the recorded play (R02).
 *  - rcPer3():          RC per 3 outs (outs at least 1); the caller passes scorebook outs (E 0, DP 2) plus AB - H + SF
 *                       for paper rows (G112 A1a). Always a number; smallSample() marks fewer than 6 outs (G112 D4).
 *  - goShare():         GO% = GO / (GO + FO) (G112 A13b; DP not added, A13a).
 *  - pitcherRate():     a per-3-outs pitcher rate; no outs -> null; under 6 outs the page adds 「樣本少」 (G112 D4).
 *  - (G112 A2a, B1, B2: the 隊內打擊指數 and its trimmed leave-one-out base were not adopted; OPS+ stays OPS / team OPS.)
 *  - hitParts():        a log row's singles/doubles/triples/HR; a row that only kept an H total has unknown parts and
 *                       no SLG/ISO, its hits are not guessed as singles (R67/R71, G95).
 *  - scoreCheck():      whether a game's score is recorded (final score filled in; PO-103), with mismatches reported (R63, G49).
 *  - halfInningCheck(): our half-innings whose runs cannot match the runners on base (PO-103, read only).
 */
(function (root) {
  'use strict';

  const MIN_POOL = 6;        // G42 / R05: a pool of fewer players than this gives no percentile, value only
  // A runner out recorded by the runner-out button (OUT / RUNNER_OUT / isRunnerOut), or by the old review editor as a
  // 1H with a playId starting play_runner_ (WO-23 item 11; the records are read this way, never rewritten).
  const isRunnerOutRecord = pa => !!pa && (pa.isRunnerOut === true || pa.result === 'RUNNER_OUT' || pa.result === 'OUT' ||
    /^play_runner_/.test(String(pa.playId || '')));
  const MIN_RATE_OUTS = 6;   // R02 / G17: per-3-outs rates need at least 6 confirmed outs

  const num = v => (typeof v === 'number' ? v : Number(v));
  const finite = v => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(num(v));

  function rate(numerator, denominator) {
    if (!finite(numerator) || !finite(denominator) || num(denominator) <= 0) return null;
    return num(numerator) / num(denominator);
  }

  /**
   * Team percentile (0-100) of one player's value.
   * @param {number|null} value   the player's value (null/NaN = no value -> no PR)
   * @param {Array<*>} poolValues the values of the qualified pool, the player's own value included when inPool
   * @param {{inPool:boolean, lowerIsBetter?:boolean, minPool?:number}} options  inPool is required
   * @returns {{pr:number|null, n:number, reason:string|null}}
   */
  function percentileRank(value, poolValues, options) {
    if (!options || typeof options.inPool !== 'boolean') throw new TypeError('percentileRank: options.inPool must be given');
    const {inPool, lowerIsBetter = false, minPool = MIN_POOL} = options;
    const pool = (poolValues || []).filter(finite).map(num);
    const out = {pr: null, n: pool.length, reason: null};
    if (!finite(value)) { out.reason = 'no-value'; return out; }
    if (!inPool) { out.reason = 'out-of-pool'; return out; }
    if (pool.length < minPool) { out.reason = 'small-pool'; return out; }
    const v = num(value);
    let worse = 0, same = 0;
    pool.forEach(x => {
      if (x === v) same++;
      else if (lowerIsBetter ? x > v : x < v) worse++;
    });
    if (same === 0) throw new RangeError('percentileRank: inPool is true but the value is not in the pool');
    out.pr = 100 * (worse + 0.5 * same) / pool.length;
    return out;
  }

  /**
   * Standings ranks. Values that look the same at the displayed precision share a rank (1, 1, 3).
   * @param {Array<*>} values   in any order; null/NaN get rank null
   * @param {{decimals:number, lowerIsBetter?:boolean}} options
   * @returns {Array<number|null>} rank per input position
   */
  function sharedRanks(values, {decimals, lowerIsBetter = false}) {
    const shown = values.map(v => (finite(v) ? Number(num(v).toFixed(decimals)) : null));
    return shown.map(s => (s === null ? null : 1 + shown.filter(o => o !== null && (lowerIsBetter ? o < s : o > s)).length));
  }

  // Results that put the batter out, and how many outs the batter is charged with.
  // E (reached on error) is not an out. FC and DP take the outs actually recorded on the play
  // (an FC where every runner was safe adds no out). A runner-out play is not a plate appearance.
  const OUT_RESULTS = new Set(['K', '界外K', 'K_FOUL', 'GO', 'FO', 'LO', 'PO', 'SF', 'DP', 'FC', 'OUT']);
  function batterOuts(pa) {
    // 'OUT' is only written by the runner-out button (isRunnerOutPlay in index.html), so it is a runner out too.
    if (!pa || isRunnerOutRecord(pa)) return 0;
    if (!OUT_RESULTS.has(pa.result)) return 0;
    if (finite(pa.outsAdded) && num(pa.outsAdded) >= 0) return Math.min(3, num(pa.outsAdded));
    return pa.result === 'DP' ? 2 : pa.result === 'FC' ? 0 : 1;
  }

  // RC per 3 outs (G112 A1a / D4): always a number when RC and outs are known (outs at least 1, as before);
  // under MIN_RATE_OUTS outs the page adds a 「樣本少」 mark (smallSample), it never hides the number.
  function rcPer3(rc, outs) {
    if (!finite(rc) || !finite(outs)) return null;
    return num(outs) > 0 ? num(rc) * 3 / num(outs) : null; // G112 D4: 0 outs is 無資料; under 6 the page adds 樣本少
  }

  // True when a per-3-outs rate rests on fewer than min outs (G112 D4: show the number with a 「樣本少」 mark).
  function smallSample(n, min = MIN_RATE_OUTS) {
    return !finite(n) || num(n) < min;
  }

  // GO% = GO / (GO + FO) (G112 A13b replaces the old GO/FO ratio, which returned GO when FO was 0).
  // A DP is not added to GO (G112 A13a keeps the old counting: a DP counts by its own trajectory).
  function goShare(go, fo) {
    return rate(num(go) || 0, (num(go) || 0) + (num(fo) || 0));
  }

  // A pitcher's per-3-outs rate (BB/3, R/3, ...): count x 3 / outs; no outs -> null (「無資料」). Under
  // MIN_RATE_OUTS outs the page keeps the number and adds 「樣本少（n 出局）」 with the raw count (G112 D4).
  function pitcherRate(count, outs) {
    if (!finite(count) || !finite(outs) || num(outs) <= 0) return null;
    return num(count) * 3 / num(outs);
  }

  /**
   * Hits by type for one log row. known=false when the row only kept an H total (the parts add up to less
   * than H): those hits are not guessed as singles, and SLG/ISO cannot be computed from the row (G95).
   * H stays the larger of the stored H and the parts (R67: a row is never counted with fewer hits than it has).
   */
  function hitParts(row) {
    const has = k => finite(row && row[k]);
    const g = k => Math.max(0, num(row && row[k]) || 0);
    const h = g('h'), h2 = g('h2'), h3 = g('h3'), hr = g('hr');
    const anyPart = ['h1', 'h2', 'h3', 'hr'].some(has);
    // Only an H total: the types are unknown (G95). Long hits kept but no singles field: the rest are singles (R67).
    const h1 = has('h1') ? g('h1') : anyPart ? Math.max(0, h - h2 - h3 - hr) : 0;
    const parts = h1 + h2 + h3 + hr;
    return {h: Math.max(h, parts), h1, h2, h3, hr, known: parts >= h};
  }

  // Singles from totals, never negative (R71).
  function singles(h, h2, h3, hr) {
    return Math.max(0, (num(h) || 0) - (num(h2) || 0) - (num(h3) || 0) - (num(hr) || 0));
  }

  /**
   * Score completeness (G49). For each side the final score is compared with the half-inning runs and with the
   * per-play runs (our plate appearances' runsScored; their half-innings' defensive-event runs) where plays exist.
   * tracked=false when any recorded source disagrees, or for a 0:0 game with no runs anywhere that is not flagged
   * scoreTracked:true (the old convention: 0:0 = not recorded). scoreTracked:false always means not recorded.
   * @param {object} game
   * @param {(ourRole:string, topBottom:string)=>boolean} isOurBat
   * @returns {{tracked:boolean, reason:string|null, us:object, opp:object}}
   */
  // OD-31 = C: games the PO ruled stay "score not fully recorded" even though a final score is filled in (id -> ruling).
  const SCORE_UNTRACKED_OVERRIDES = Object.freeze({'game_20261031_7eaa4623aeb2445c72f06092f9e5eeaa': 'OD-31=C'});
  // WO-23: a PO-ruled override game (10/31 kind) gets its own hint: 這場比分待確認 (no "fill in the score" advice).
  const isScoreOverride = game => !!(game && SCORE_UNTRACKED_OVERRIDES[game.id]);
  function scoreCheck(game, isOurBat) {
    const res = {tracked: false, reason: null, us: {final: null, innings: 0, plays: null}, opp: {final: null, innings: 0, plays: null}};
    if (!game) { res.reason = 'no-game'; return res; }
    const fs = game.finalScore || {};
    res.us.final = finite(fs.us) ? num(fs.us) : null;
    res.opp.final = finite(fs.opp) ? num(fs.opp) : null;
    (game.innings || []).forEach(inn => {
      const side = isOurBat(game.ourRole, inn.topBottom) ? res.us : res.opp;
      side.innings += num(inn.runs) || 0;
      const plays = side === res.us ? (inn.plateAppearances || []) : (inn.defensiveEvents || []);
      const key = side === res.us ? 'runsScored' : 'runs';
      if (plays.length) side.plays = (side.plays || 0) + plays.reduce((a, p) => a + (num(p[key]) || 0), 0);
    });
    if (game.scoreTracked === false) { res.reason = 'flagged-untracked'; return res; }
    if (SCORE_UNTRACKED_OVERRIDES[game.id]) { res.reason = 'override-untracked'; return res; }
    if (res.us.final === null || res.opp.final === null) { res.reason = 'no-final-score'; return res; }
    const anyRuns = res.us.final + res.opp.final + res.us.innings + res.opp.innings + (res.us.plays || 0) + (res.opp.plays || 0) > 0;
    // An unflagged 0:0 is the old editor's default, not a filled-in score: no runs anywhere -> not recorded (old convention);
    // runs in the half-innings or plays -> the final was never filled in, so it is not recorded either.
    if (res.us.final === 0 && res.opp.final === 0 && game.scoreTracked !== true) { res.reason = anyRuns ? 'zero-zero-unfilled' : 'zero-zero-unrecorded'; return res; }
    // PO-103 / G2 ruling 1: the final score is what counts. Half-inning and play-by-play runs that disagree with it are
    // only reported (res.mismatch, shown by the PO-103 consistency check); they no longer make the score unrecorded.
    res.mismatch = [];
    for (const [name, s] of [['us', res.us], ['opp', res.opp]]) {
      if (s.innings !== s.final) res.mismatch.push(`${name}-innings-mismatch`);
      if (s.plays !== null && s.plays !== s.final) res.mismatch.push(`${name}-plays-mismatch`);
    }
    res.tracked = true;
    return res;
  }

  // G113: strikeouts are always shown as 合計 / 界外K / 揮空K. G114 A10: a missing swinging count is not guessed as
  // swinging; the strikeouts that are neither recorded foul nor recorded swinging are 未分類K (paper rows: all of them),
  // so 合計 = 界外 + 揮空 + 未分類. Formulas do not merge the two kinds.
  const count = v => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));
  function kParts(k, foul, swing) {
    const f = count(foul) ?? 0;
    let s = count(swing);
    const t = count(k) ?? (f + (s ?? 0));
    if (s === null) s = 0; // G114 A10: not imputed as swinging
    return {total: t, foul: f, swing: s, unclassified: Math.max(0, t - f - s)};
  }
  function kSplitText(k, foul, swing, withTotal = true) {
    const p = kParts(k, foul, swing);
    return `${withTotal ? `合計${p.total}／` : ''}界外${p.foul}／揮空${p.swing}${p.unclassified ? `／未分類${p.unclassified}` : ''}`;
  }

  // PO-103 (c): read-only consistency check of our half-innings. Every runner who reached base either scored, was put
  // out on the bases or was left on base (at most 3), so 上壘 − 得分 > 3 + 跑壘出局 cannot happen. 上壘 = 1H 2H 3H HR BB
  // E FC (the batter reaches); 跑壘出局 = the runner-out button (OUT / RUNNER_OUT / isRunnerOut, its outsAdded, else 1)
  // plus the runner removed on an FC or a DP (1 each). 得分 = the half-inning's runs. Returns the flagged halves only;
  // it never changes the record. Half-inning runs are display only (PO-103 b): no algorithm reads them.
  const REACH = new Set(['1H', '2H', '3H', 'HR', 'BB', 'E', 'FC']);
  function halfInningCheck(game, isOurBat) {
    const out = [];
    if (!game) return out;
    (game.innings || []).forEach(inn => {
      if (!isOurBat(game.ourRole, inn.topBottom)) return;
      const pas = inn.plateAppearances || [];
      let onBase = 0, runnerOuts = 0;
      pas.forEach(p => {
        if (REACH.has(p.result) && !isRunnerOutRecord(p)) onBase++;
        if (isRunnerOutRecord(p)) runnerOuts += finite(p.outsAdded) && num(p.outsAdded) > 0 ? num(p.outsAdded) : 1;
        else if (p.result === 'FC' || p.result === 'DP') runnerOuts++;
      });
      const runs = num(inn.runs) || 0;
      if (onBase - runs > 3 + runnerOuts) out.push({inning: num(inn.inningNum), topBottom: inn.topBottom, pa: pas.length, onBase, runs, runnerOuts});
    });
    return out;
  }

  // WO-23 item 6: one wording for a player below the ranking threshold (40 PA / 40 BF, stats-thresholds.js).
  function unrankedText(n, need, unit = 'PA') {
    return `未排名（${Math.max(0, Math.floor(Number(n) || 0))}/${need} ${unit === 'BF' ? '打者' : '打席'}）`;
  }

  // WO-24 item 8 (R12, G31): on-base allowed by a pitcher = (H + BB) / BF, the same definition as the ability card's
  // 被上壘率 (no HBP in the scorebook). Shown as a number only, never as the pitcher's main score (B5). null without BF.
  function pitcherOnBase(c) {
    const bf = Number(c && (c.bf ?? c.tbf)) || 0;
    if (!(bf > 0)) return null;
    return ((Number(c.h ?? c.hit) || 0) + (Number(c.bb) || 0)) / bf;
  }

  const api = {MIN_POOL, MIN_RATE_OUTS, unrankedText, pitcherOnBase, isRunnerOutRecord, rate, percentileRank, sharedRanks, batterOuts, rcPer3, smallSample,
    goShare, pitcherRate, hitParts, singles, scoreCheck, kParts, kSplitText, halfInningCheck, isScoreOverride};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StatsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
