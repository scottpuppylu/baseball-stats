/* stats-core.js: shared statistics primitives (WO-22 rev 3). Pure functions only: no DOM, storage or network.
 *
 * One home for the rules every page must agree on, so the same number is never computed two ways:
 *  - rate():            a ratio whose denominator is 0 (or missing) is "no value" (null), never 0 (R07, G63).
 *  - percentileRank():  the single team percentile (R04/R05, G42/G104): Hazen mid-rank 100 x (worse + 0.5 x same) / n
 *                       inside the qualified pool, the player counted in the pool. Whether the player is in the pool
 *                       is passed explicitly (inPool); a player outside it gets no PR (null, shown as "還沒排（n／20 打席）").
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
  // PO-134 (12/8): only the 4 latest games (12/5, 12/6) have a confirmed score; the 10/16 practice game's 2:2 is not
  // confirmed either (no W/L, no MVP, same as OD-31). A ruling table, not a formula.
  const SCORE_UNTRACKED_OVERRIDES = Object.freeze({'game_20261031_7eaa4623aeb2445c72f06092f9e5eeaa': 'OD-31=C',
    'game_20261016_4140a5bd43ad9cd245311a4133c8d2d4': 'PO-134'});
  // WO-23: a PO-ruled override game (10/31 kind) gets its own hint: 這場比分待確認 (no "fill in the score" advice).
  const isScoreOverride = game => !!(game && SCORE_UNTRACKED_OVERRIDES[game.id]);
  // PO-103 (b) / WO-25 G1 verdict 6: games whose half-inning runs the PO ruled unreliable (runs entered in one half). Their
  // final score still counts as a complete score; only the per-inning split is untrusted (item 19, inningTrust).
  const HALF_RUNS_UNTRUSTED = Object.freeze({
    'game_20261205_dd450080ecd9ae8a08a207923cfbe14c': 'PO-103', 'game_20261205_c5e2e67180095bf59da0e3f6f1c4b942': 'PO-103',
    'game_20261206_35e51b49c1a34f4789d1607e69e8861a': 'PO-103', 'game_20261206_ecceb3a335f737d3c21f4abbb2255d96': 'PO-103'});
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

  // WO-21 (KI-GPT1216-AUTOCHECK): plays in our half-innings that cannot fit what came before them, for the person who fixes
  // records. Read only: no algorithm uses it, nothing is blocked, the scorer types nothing new.
  function recordChecks(game, isOurBat) {
    const rows = [], WHY = {FC: '野手選擇', DP: '雙殺', SF: '高飛犧牲打'};
    let least = 0, listed = 0;
    const halves = ((game && game.innings) || []).filter(inn => inn && isOurBat(game.ourRole, inn.topBottom));
    for (const inn of halves) for (const p of inn.plateAppearances || []) listed += num(p.runsScored) || 0;
    for (const inn of halves) {
      let most = 0, on = 0, outs = 0, came = 0; // runners on base: at most, at least; runs written on the play before
      const plays = inn.plateAppearances || [];
      plays.forEach((p, index) => {
        const r = p.result, runs = num(p.runsScored) || 0, added = num(p.outsAdded) || 0, runnerOut = isRunnerOutRecord(p);
        const flag = text => rows.push({inning: num(inn.inningNum), topBottom: inn.topBottom, index, playId: p.playId, batter: p.batterName, result: r, text});
        const needs = !runnerOut && WHY[r], empty = needs && most === 0, hr = r === 'HR';
        const reached = !runnerOut && REACH.has(r);
        const lost = runnerOut ? Math.max(1, added) : r === 'FC' || r === 'DP' ? 1 : reached ? added : Math.max(0, added - 1);
        let gone = reached ? lost : 0; // a runner put out on this play is written as its own line right after it
        for (let j = index + 1; j < plays.length && isRunnerOutRecord(plays[j]); j++) gone++;
        if (outs >= 3) flag('前面已經三出局');
        if (empty) flag(`${came ? `前一棒記 ${came} 分後，` : ''}壘上沒有人，卻記${WHY[r]}`);
        else if (runs > most + (reached ? 1 : 0)) flag(`壘上最多 ${most} 人，卻記 ${runs} 分`); // a batter can come all the way home on a bad throw
        // who must have come home on this play: everyone on a homer, everyone ahead of a triple, all but one ahead of a double
        const forced = runnerOut ? 0 : hr ? on + 1 : Math.max(0, (r === '3H' ? on : r === '2H' ? on - 1 : r === 'SF' ? 1 : 0) - gone);
        if (!empty && listed > 0 && forced > runs) flag(`${{HR: '全壘打', '3H': '三壘安打', '2H': '二壘安打', SF: '高飛犧牲打'}[r]}${on > 0 ? `，壘上 ${on} 人` : ''}：至少 ${forced} 分，卻記 ${runs} 分`);
        const home = Math.max(runs, forced), batterOn = reached && !hr ? 1 : 0;
        least += home;
        most = hr ? 0 : Math.min(3, Math.max(0, most + batterOn - lost - home)); // the batter may be one of those who came home
        on = hr ? 0 : Math.max(0, on + batterOn - lost - home);
        if (on > 3) { least += on - 3; on = 3; }
        came = runs;
        outs += added;
      });
    }
    const score = scoreCheck(game, isOurBat), final = score.tracked ? score.us.final : null;
    return {rows, final, listed, least, total: final === null ? '' : least > final ? `照每一棒算至少 ${least} 分，終場卻是 ${final} 分`
      : listed !== final ? `每一棒的得分加起來 ${listed} 分，終場是 ${final} 分` : ''};
  }

  // WO-23 item 6: one wording for a player below the ranking threshold (20 PA / 20 BF since PO-123, stats-thresholds.js).
  // WO-28 G3 (B02): display text only. PO-367: the count itself, never 「還沒排」; the logic is unchanged.
  function unrankedText(n, need, unit = 'PA') { // eslint-disable-line no-unused-vars
    return `只有 ${Math.max(0, Math.floor(Number(n) || 0))} ${unit === 'BF' ? '位打者' : '打席'}`;
  }

  // WO-24 item 8 (R12, G31): on-base allowed by a pitcher = (H + BB) / BF, the same definition as the ability card's
  // 被上壘率 (no HBP in the scorebook). Shown as a number only, never as the pitcher's main score (B5). null without BF.
  function pitcherOnBase(c) {
    const bf = Number(c && (c.bf ?? c.tbf)) || 0;
    if (!(bf > 0)) return null;
    return ((Number(c.h ?? c.hit) || 0) + (Number(c.bb) || 0)) / bf;
  }


  // ================================================================================================================
  // WO-25 G2a additions (pure). Root causes and sources: out\WO-25\ROOT_CAUSE.md, PITCHER_RANK.md, A06/DEFENSE/SPRAY
  // research notes. Display of every value below belongs to WO-28 / WO-20; the data gate (scripts/data-gate.cjs) keeps
  // the gated ones hidden until their threshold.
  // ================================================================================================================

  // Wilson score interval (Wilson 1927; Brown, Cai & DasGupta 2001). The third argument is a confidence level (< 1,
  // e.g. 0.95, 0.68) or a z value (>= 1). Returns [lo, hi] as proportions, or null without trials.
  const Z_OF = {0.68: 0.994458, 0.8: 1.281552, 0.9: 1.644854, 0.95: 1.959964, 0.99: 2.575829};
  function zOf(level) {
    const v = Number(level);
    if (!(v > 0)) return 1.959964;
    if (v >= 1) return v;
    return Z_OF[Math.round(v * 100) / 100] ?? 1.959964;
  }
  function wilson(k, n, level = 0.95) {
    n = Number(n) || 0; k = Math.min(n, Math.max(0, Number(k) || 0));
    if (!(n > 0)) return null;
    const z = zOf(level), p = k / n, d = 1 + z * z / n;
    const c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
  }

  // Item 27 (PO-116, G114 A4/B14, C29): the pitcher ranking reads BB/BF (lower is better, default) and K/BF (incl. foul
  // strikeouts) only. Runs, hits, BIP-out share and on-base allowed depend on the defence and never rank (item 33).
  // The ranking threshold comes from stats-thresholds.js (pitcher.rankTbf, 20 BF since PO-123); never a local copy.
  // Read lazily: in the page stats-thresholds.js loads after this file.
  const th = () => ((typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require('./stats-thresholds.js')
    : (root.STATS_THRESHOLDS || null));
  const rankTbfNow = () => { const T = th(); return T && T.pitcher ? T.pitcher.rankTbf : 20; };
  function pitcherRankInputs(c, rankTbf = rankTbfNow()) {
    const bf = Number(c && (c.bf ?? c.tbf)) || 0, bb = Number(c && c.bb) || 0, k = Number(c && c.k) || 0;
    const r = (x) => (bf > 0 ? x / bf : null);
    return {
      bf, bb, k, eligible: bf >= rankTbf, smallSample: sampleFlag(bf, 'BF').smallSample && bf >= rankTbf,
      rankBy: {bbRate: r(bb), kRate: r(k)},
      bbCI95: wilson(bb, bf, 0.95), bbCI68: wilson(bb, bf, 0.68),
      kCI95: wilson(k, bf, 0.95), kCI68: wilson(k, bf, 0.68)
    };
  }
  // G114 B14 rank intervals: a pitcher's rank runs from 1 + (others certainly better) to n − (others certainly worse).
  // WO-31 R-M03 (PO-161 b): "certainly" is now the batters' rule (ability-card.js rankIntervals, marginal csranks-style
  // sets, Mogstad, Romano, Shaikh & Wilhelm 2024): the difference of two shares exceeds a Bonferroni critical value over
  // the n − 1 comparisons, se = sqrt(se1² + se2²). Before: the two 95 % Wilson intervals did not overlap (no multiple-
  // comparison correction). Equal ranges show tied (e.g. 第 1～2 名).
  // Inverse standard normal (Acklam), the same function as ability-card.js normInv (stats-core loads without it).
  function normInv(p) {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const q = p < 0.5 ? p : 1 - p;
    let x;
    if (q < 0.02425) {
      const r = Math.sqrt(-2 * Math.log(q));
      x = (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
    } else {
      const r = q - 0.5, s = r * r;
      x = (((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
    }
    return p < 0.5 ? x : -x;
  }
  // A share's standard error with the floor the batters' OBP ranking uses (0.25 / n), so a 0 % share still has a width.
  function shareSe(x, n) {
    n = Number(n) || 0;
    if (!(n > 0)) return 0;
    const p = (Number(x) || 0) / n;
    return Math.sqrt(Math.max(p * (1 - p), 0.25 / n) / n);
  }
  // items: [{value, se}]; returns [{rankLo, rankHi, n, place}] in the same order; place = the order by value alone (PO-383: the page shows it, the range opens under it). Bonferroni over n − 1 comparisons.
  function bonferroniRanks(items, lowerIsBetter) {
    const n = items.length;
    const zc = n > 1 ? normInv(1 - 0.05 / (2 * (n - 1))) : 1.959964;
    return items.map(e => {
      let better = 0, worse = 0, place = 1;
      for (const o of items) {
        if (o === e) continue;
        const diff = (o.value - e.value) * (lowerIsBetter ? -1 : 1);
        if (diff > 0) place++;
        const se = Math.sqrt(e.se * e.se + o.se * o.se);
        if (diff > zc * se) better++;
        else if (-diff > zc * se) worse++;
      }
      return {rankLo: 1 + better, rankHi: n - worse, n, place};
    });
  }
  function pitcherRankIntervals(rows, key = 'bbRate', lowerIsBetter = true) {
    const list = (rows || []).filter(r => r && r.eligible && r.rankBy && r.rankBy[key] !== null);
    const items = list.map(r => ({value: r.rankBy[key], se: shareSe(key === 'bbRate' ? r.bb : r.k, r.bf)}));
    const ranks = bonferroniRanks(items, lowerIsBetter);
    return list.map((r, i) => ({name: r.name, value: r.rankBy[key], ...ranks[i]}));
  }

  // PO-123 / PO-123a: one flag for every ranked row. ranked from rankPa / rankTbf (20); smallSample while ranked but under
  // sampleSolidPa / sampleSolidBf (40). The visible wording is WO-28's; pages reuse the existing 樣本少 hint.
  function sampleFlag(n, kind = 'PA') {
    const T = th(), t = T ? (kind === 'BF' ? T.pitcher : T.batter) : null;
    const rank = t ? (kind === 'BF' ? t.rankTbf : t.rankPa) : 20, solid = t ? (kind === 'BF' ? t.sampleSolidBf : t.sampleSolidPa) : 40;
    const v = Number(n) || 0, ranked = v >= rank;
    return {n: v, ranked, smallSample: ranked && v < solid, need: rank, solid};
  }

  // Item 15 (B12 + C26, G37): strikeout split counts always; the foul share only from 10 K (ratioEligible).
  function kSplit(k, foul, swing, minK = 10) {
    const p = kParts(k, foul, swing);
    const ratioEligible = p.total >= minK;
    return {...p, ratioEligible, foulShare: ratioEligible && p.total > 0 ? p.foul / p.total : null};
  }
  // Item 14 (B32): a rate is given only with enough balls in play; below, the caller shows the raw counts.
  function rateEligible(n, need) { return (Number(n) || 0) >= (Number(need) || 0); }

  // Item 16 (B05, G46 / G90 / R28): the source of a log row is read from the data already saved (no scorebook field):
  // a row carrying a gameId (or a log_game_ id) came from the electronic scorebook, any other row was typed from paper.
  function logSource(row) {
    return row && (row.gameId || /^log_game_/.test(String(row.id || ''))) ? 'scorebook' : 'paper';
  }
  // The same row imported twice (same id) counts once; rows without an id are kept as they are (nothing to match on).
  function dedupeLogs(rows) {
    const seen = new Set();
    return (rows || []).filter(r => {
      if (!r || r.id === undefined || r.id === null || r.id === '') return true;
      const k = String(r.id);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  // Batted-ball type coverage: typed balls in play / all balls in play (AB - K - HR + SF from every row), by source.
  function typeCoverage(rows) {
    const out = {typed: 0, bip: 0, bySource: {paper: {rows: 0, bip: 0, typed: 0}, scorebook: {rows: 0, bip: 0, typed: 0}}};
    (rows || []).forEach(r => {
      const g = k => Math.max(0, Number(r && r[k]) || 0);
      const ab = Math.max(0, g('pa') - g('bb') - g('sf'));
      const bip = Math.max(0, ab - g('k') - g('hr') + g('sf'));
      const typed = Math.min(bip, g('ld') + g('gb') + g('fb') + g('pu'));
      const src = out.bySource[logSource(r)];
      src.rows++; src.bip += bip; src.typed += typed;
      out.bip += bip; out.typed += typed;
    });
    out.share = out.bip > 0 ? out.typed / out.bip : null;
    return out;
  }

  // Item 8 (B04): same-day order. The scorebook ids carry the creation time (play_<ms>, def_<ms>_…); the earliest one
  // is the game's start, used only when it falls on the game's own Taipei date (games typed in later keep id order).
  const TAIPEI_MS = 8 * 3600 * 1000;
  function gameStartMs(game) {
    if (!game) return null;
    let min = Infinity;
    for (const inn of game.innings || []) {
      for (const p of inn.plateAppearances || []) { const m = /^play_(\d{12,})/.exec(String(p.playId || '')); if (m) min = Math.min(min, +m[1]); }
      for (const e of inn.defensiveEvents || []) { const m = /^def_(\d{12,})/.exec(String(e.id || '')); if (m) min = Math.min(min, +m[1]); }
    }
    if (!Number.isFinite(min)) return null;
    const day = new Date(min + TAIPEI_MS).toISOString().slice(0, 10);
    return day === String(game.date || '').slice(0, 10) ? min : null;
  }
  // Order key for {date, key, start}: date, then start time when both games have one, then the id (old fallback).
  function compareGameOrder(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const sa = a.start ?? null, sb = b.start ?? null;
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    return String(a.key || '').localeCompare(String(b.key || ''));
  }

  // The old editor filled in one of these two spots when nobody tapped the field: no spot was recorded, so none is drawn.
  const untappedSpot = p => (p.location === 'P' && p.x === 0.5 && p.y === 0.7) || (p.location === '2B' && p.x === 0.6 && p.y === 0.55);

  // The same rule for two game records: oldest first (negate the result for newest first).
  const compareGames = (a, b) => compareGameOrder({date: String(a.date || ''), start: gameStartMs(a), key: a.id}, {date: String(b.date || ''), start: gameStartMs(b), key: b.id});

  // Item 4 (B24): an on-base streak continues on a hit or a walk only (FC and E are not on-base by the batter).
  const ON_BASE_RESULTS = Object.freeze(['1H', '2H', '3H', 'HR', 'BB']);

  // Item 19 (B27, PO-103): per-game trust flags for half-inning runs. Three checks: the final score is filled in, the
  // half-inning runs add up to it, and no half fails halfInningCheck. Games in SCORE_UNTRACKED_OVERRIDES and the PO-103
  // games keep their final score as a complete score (G1 verdict 6) but their innings are untrusted.
  function inningTrust(game, isOurBat) {
    const sc = scoreCheck(game, isOurBat);
    const flagged = halfInningCheck(game, isOurBat);
    let sumUs = 0, sumOpp = 0;
    (game && game.innings || []).forEach(inn => { if (isOurBat(game.ourRole, inn.topBottom)) sumUs += num(inn.runs) || 0; else sumOpp += num(inn.runs) || 0; });
    const fs = game && game.finalScore || {};
    const sumsMatch = sc.tracked && sumUs === num(fs.us) && sumOpp === num(fs.opp);
    const po103 = !!(game && HALF_RUNS_UNTRUSTED[game.id]);
    const trusted = !!(sc.tracked && sumsMatch && !flagged.length && !isScoreOverride(game) && !po103);
    return {id: game && game.id, finalScoreComplete: !!sc.tracked, sumsMatch: !!sumsMatch, flaggedHalves: flagged.length,
      inningsTrusted: trusted, reason: trusted ? '' : !sc.tracked ? 'no final score' : !sumsMatch ? 'half-inning runs do not add up'
        : flagged.length ? 'runs cannot match the runners (PO-103)' : po103 ? 'half-inning runs ruled unreliable (PO-103)'
          : 'score override (PO-103)'};
  }

  // WO-31 R-M01 / R-M18 / PO-159: half-inning TOTALS are trusted when the final score is filled in (not a PO override)
  // and the halves add up to it. This is the half-total level only; per-PA runs inside a half are checked separately
  // by halfPlayTrust. (PO-103's game list marks the per-inning split for inning analysis; PO-159 later ruled the
  // 4 latest games' half totals and final score usable, so that list is not read here.)
  function halfTotalsTrusted(game, isOurBat) {
    const sc = scoreCheck(game, isOurBat);
    if (!sc.tracked || isScoreOverride(game)) return false;
    let us = 0, opp = 0;
    (game.innings || []).forEach(inn => { if (isOurBat(game.ourRole, inn.topBottom)) us += num(inn.runs) || 0; else opp += num(inn.runs) || 0; });
    return us === num(game.finalScore.us) && opp === num(game.finalScore.opp);
  }

  // WO-31 R-M06 / PO-159: read-side feasibility check of the plays inside one half-inning. The PO recorded one half in
  // each of the 4 latest games so that its total adds up while its per-PA runs contradict each other; the record is
  // never changed and no scorebook field is added. A half that fails here keeps its total (and the final score), but
  // its per-PA runs (and RBI, single-game contribution and key moments built on them) are not used.
  // Our half: runners on base n and outs o are walked play by play. Contradictions:
  //   after-third-out   a record after the 3rd out
  //   no-runner         FC / DP / SF with nobody on base, or a runner out with fewer runners than outs
  //   sf-no-run         SF with 0 runs
  //   runs-exceed       runs > runners who can score (HR: runs ≠ runners + 1)
  //   bases-overflow    after the play more runners than bases (3H leaves 1, 2H at most 2, else 3) and the half goes on
  //   third-out-run     a batter-out play makes the 3rd out and runs score on it
  //   sum-mismatch      per-PA runs do not add up to the half's runs
  // Their half (defensive events): no event after the 3rd out; a half that is not the game's last ends with 3 outs; and
  // 0 ≤ reached − runs − runner outs ≤ 3. Halves with no plays are skipped (nothing to trust). Pure, read only.
  const BATTER_OUT = new Set(['K', '界外K', 'K_FOUL', 'GO', 'FO', 'LO', 'PO', 'SF', 'DP']);
  const BATTER_ON = new Set(['1H', '2H', '3H', 'BB', 'E', 'FC']);
  const playOuts = p => {
    if (finite(p.outsAdded) && num(p.outsAdded) >= 0) return Math.min(3, num(p.outsAdded));
    if (isRunnerOutRecord(p)) return 1;
    return p.result === 'DP' ? 2 : BATTER_OUT.has(p.result) ? 1 : 0;
  };
  function ourHalfIssues(inn) {
    const pas = inn.plateAppearances || [];
    const issues = [];
    let n = 0, o = 0, sum = 0;
    pas.forEach((p, i) => {
      const add = (code) => { if (!issues.some(x => x.code === code && x.pa === i)) issues.push({code, pa: i}); };
      if (o >= 3) add('after-third-out');
      const r = Math.max(0, num(p.runsScored) || 0), outs = playOuts(p);
      sum += r;
      if (isRunnerOutRecord(p)) {
        if (outs > n) add('no-runner');
        if (r > Math.max(0, n - outs)) add('runs-exceed');
        n = Math.max(0, n - outs - r);
        o += outs;
        return;
      }
      const res = p.result;
      const batterOut = BATTER_OUT.has(res);
      const runnerOuts = Math.max(0, batterOut ? outs - 1 : outs);
      if ((res === 'FC' || res === 'DP' || res === 'SF') && n === 0) add('no-runner');
      else if (runnerOuts > n) add('no-runner');
      if (res === 'SF' && r === 0) add('sf-no-run');
      const free = Math.max(0, n - runnerOuts);
      if (res === 'HR') { if (r !== free + 1) add('runs-exceed'); }
      else if (r > free) add('runs-exceed');
      const after = o + outs;
      if (batterOut && after >= 3 && r > 0) add('third-out-run');
      let next = res === 'HR' ? 0 : Math.max(0, free - r) + (BATTER_ON.has(res) ? 1 : 0);
      if (after < 3) {
        const cap = res === '3H' ? 1 : res === '2H' ? 2 : 3;
        if (next > cap) add('bases-overflow');
      }
      n = Math.min(3, next);
      o = after;
    });
    if (pas.length && sum !== (num(inn.runs) || 0)) issues.push({code: 'sum-mismatch', pa: null});
    return issues;
  }
  const DEF_REACH = new Set(['HIT', 'BB', 'E', 'FC']);
  function theirHalfIssues(inn, isLast) {
    const ev = inn.defensiveEvents || [];
    const issues = [];
    let o = 0, reached = 0, runnerOuts = 0;
    ev.forEach((e, i) => {
      if (o >= 3) issues.push({code: 'after-third-out', pa: i});
      const outs = defOuts(e);
      if (DEF_REACH.has(e.type)) reached++;
      if (e.type === 'RUNNER_OUT') runnerOuts += outs;
      else if (e.type === 'DP') runnerOuts += Math.max(0, outs - 1);
      else if (e.type === 'FC') runnerOuts += outs;
      o += outs;
    });
    const runs = num(inn.runs) || 0;
    if (ev.length && !isLast && o < 3) issues.push({code: 'half-not-finished', pa: null});
    const left = reached - runs - runnerOuts;
    if (ev.length && (left < 0 || left > 3)) issues.push({code: 'runners-do-not-add-up', pa: null});
    return issues;
  }
  // Every half with a problem: [{inning, topBottom, side: 'us'|'opp', issues: [{code, pa}]}]. Only games whose per-PA
  // runs were recorded at all are read (the score is filled in, or some play carries runs); the 9/19–9/20 0:0 games never
  // recorded runs, which the score check already covers.
  function halfPlayTrust(game, isOurBat) {
    const out = [];
    if (!game) return out;
    const inns = game.innings || [];
    const sc = scoreCheck(game, isOurBat);
    const anyPlayRuns = inns.some(inn => (inn.plateAppearances || []).some(p => (num(p.runsScored) || 0) > 0)
      || (inn.defensiveEvents || []).some(e => (num(e.runs) || 0) > 0));
    if (!sc.tracked && !anyPlayRuns && !isScoreOverride(game)) return out;
    let lastIdx = -1;
    inns.forEach((inn, i) => { if ((inn.plateAppearances || []).length || (inn.defensiveEvents || []).length) lastIdx = i; });
    inns.forEach((inn, i) => {
      const ours = isOurBat(game.ourRole, inn.topBottom);
      const issues = ours ? ourHalfIssues(inn) : theirHalfIssues(inn, i === lastIdx);
      if (issues.length) out.push({inning: num(inn.inningNum), topBottom: inn.topBottom, side: ours ? 'us' : 'opp', issues});
    });
    return out;
  }
  // True when the per-PA runs of this half can be used (PO-159). Computed each time (a game has at most ~100 plays), so
  // an edit in the review page is read at once.
  function playRunsTrusted(game, inn, isOurBat) {
    if (!game || !inn) return true;
    const key = `${num(inn.inningNum)}|${inn.topBottom}`;
    return !halfPlayTrust(game, isOurBat).some(h => `${h.inning}|${h.topBottom}` === key);
  }

  // ---------------- PO-120 / PO-122: our fielding error 'E' in the defence pad ----------------
  // Defensive event outs (same table as app-pitching defaultOutsForDefenseEvent; E adds no out).
  const DEF_OUTS = t => (t === 'DP' ? 2 : ['GO', 'FO', 'K', '界外K', 'RUNNER_OUT'].includes(t) ? 1 : 0);
  const defOuts = e => (finite(e.outsAdded) ? num(e.outsAdded) : DEF_OUTS(e.type));
  // PO-122 item 2 (correction): unearned-run BOUNDS for one defensive half-inning, never a single earned-run number and
  // never an ERA. OBR 9.16(a)(4)/(b) reconstructs the inning without the errors: each E counts as an out. Runs after the
  // reconstructed third out are certainly unearned (a). Runs after an E but before the reconstructed third out may or
  // may not be unearned, because OBR 9.16 also needs the runner who scored (9.16(a)(1)-(3): reached on error, advanced by
  // error) and the scorebook keeps no runner identity or base state; they count toward the upper bound only, at most one
  // per E-reached batter not yet used (each such runner scores once). Returns {min: a, max: b, runs, errors}.
  function errorRunBounds(events) {
    let realOuts = 0, errs = 0, certain = 0, ambiguous = 0, runs = 0, slots = 0;
    for (const e of events || []) {
      if (!e) continue;
      if (e.type === 'E') { errs++; slots++; continue; }
      if (e.type === 'RUN') {
        const r = Math.max(0, num(e.runs) || 0);
        runs += r;
        if (errs > 0 && realOuts + errs >= 3) certain += r; // no error in the half: every run stays earned
        else if (errs > 0) { const take = Math.min(r, slots); ambiguous += take; slots -= take; }
        continue;
      }
      realOuts += defOuts(e);
    }
    return {min: certain, max: certain + ambiguous, runs, errors: errs};
  }
  function sumBounds(list) {
    return (list || []).reduce((a, b) => ({min: a.min + b.min, max: a.max + b.max, runs: a.runs + b.runs, errors: a.errors + b.errors}),
      {min: 0, max: 0, runs: 0, errors: 0});
  }
  // Bounds per pitcher: each RUN / E event is charged to the pitcher recorded on it (inherited runners are not traced;
  // docs/KNOWN_ISSUES.md). Half-innings are reconstructed whole, then split by pitcher.
  function errorRunBoundsByPitcher(events) {
    const by = {};
    let realOuts = 0, errs = 0, slots = [];
    for (const e of events || []) {
      if (!e) continue;
      const who = e.pitcher || '未知投手';
      const b = by[who] = by[who] || {min: 0, max: 0, runs: 0, errors: 0};
      if (e.type === 'E') { errs++; b.errors++; slots.push(who); continue; }
      if (e.type === 'RUN') {
        const r = Math.max(0, num(e.runs) || 0);
        b.runs += r;
        if (errs > 0 && realOuts + errs >= 3) { b.min += r; b.max += r; }
        else if (errs > 0) { const take = Math.min(r, slots.length); slots.splice(0, take); b.max += take; }
        continue;
      }
      realOuts += defOuts(e);
    }
    return by;
  }

  // PO-122 item 1 (B14 split): on-base allowed = hits + walks + our errors, each with its own Wilson interval over BF.
  function onBaseSplit(c) {
    const bf = Number(c && (c.bf ?? c.tbf)) || 0, h = Number(c && (c.h ?? c.hit ?? c.hits)) || 0;
    const bb = Number(c && c.bb) || 0, e = Number(c && (c.e ?? c.errors)) || 0;
    const part = k => ({count: k, rate: bf > 0 ? k / bf : null, ci95: wilson(k, bf, 0.95)});
    return {bf, hits: part(h), walks: part(bb), errors: part(e), total: part(h + bb + e)};
  }
  // PO-122 item 3: team defence from the defensive events. Balls in play = GO + FO + DP + HIT + E (K, BB and the
  // runner-out button are not balls in play; RUN is not a play). Defensive efficiency = BIP outs / BIP (James 1978
  // DER as recomputed by Tango, error counted as a non-out); HR cannot be removed because HIT keeps no hit type.
  const BIP_DEF = new Set(['GO', 'FO', 'DP', 'HIT', 'E']);
  function defenseEfficiency(events) {
    let bip = 0, outs = 0, hits = 0, errors = 0;
    for (const e of events || []) {
      if (!e || !BIP_DEF.has(e.type)) continue;
      bip++;
      if (e.type === 'HIT') hits++; else if (e.type === 'E') errors++; else outs++;
    }
    return {bip, outs, hits, errors, der: bip ? outs / bip : null, derCI95: wilson(outs, bip, 0.95),
      hitShare: bip ? hits / bip : null, errorShare: bip ? errors / bip : null, errorCI95: wilson(errors, bip, 0.95)};
  }

  // Item 51 (A06): team-normalised runs created (Bill James' Win Shares / Handbook practice; FanGraphs BaseRuns
  // league calibration): k = actual team runs / sum of individual RC over the same games, RC_i' = RC_i × k, so the
  // players add up to the team's real runs. Returns {k, rows} or null when either side is missing.
  function scaledRunsCreated(rcList, teamRuns) {
    const total = (rcList || []).reduce((a, r) => a + (Number(r.rc) || 0), 0);
    const runs = Number(teamRuns);
    if (!(total > 0) || !Number.isFinite(runs)) return null;
    const k = runs / total;
    return {k, total, runs, rows: rcList.map(r => ({...r, rcScaled: (Number(r.rc) || 0) * k}))};
  }

  // WO-33 COV-CA3 (G72, R1-12/13/14): the team-level run comparison is BaseRuns, never the sum of individual RC.
  // BaseRuns (David Smyth; the form in WO-24 WEIGHTS_REPORT §2a): A = H + BB - HR + E, B = (1.4 TB - 0.6 H - 3 HR + 0.1 BB)
  // x mult, C = AB - H - E, D = HR; runs = A x B / (B + C) + D. mult 1.02 is the uncalibrated published multiplier;
  // baseRunsMultiplier() solves the multiplier that makes the team estimate equal the actual runs (G72: "B 係數先調到全隊
  // 估計＝實際得分", because the formula overstates runs when OBA > .500). Team totals only; no individual BaseRuns.
  // WO-33 G87: one version string for the site's metric definitions (the weights keep their own version in
  // stats-weights.js). Bump it whenever a definition function below changes; tests/ki-regressions-wo33s2.test.cjs pins
  // a fingerprint of those functions to this string, so a changed definition without a new version fails the test.
  const METRIC_VERSION = '2026-12-15.wo33';
  const METRIC_DEFINITIONS = Object.freeze(['hitParts', 'singles', 'kParts', 'batterOuts', 'rcPer3', 'pitcherRate', 'goShare',
    'wilson', 'scaledRunsCreated', 'baseRuns', 'rPer3Shrunk']);
  function metricVersionText(weightsVersion) {
    return `指標定義 ${METRIC_VERSION}${weightsVersion ? `／權重 ${weightsVersion}` : ''}`;
  }
  const BASERUNS_MULT = 1.02;
  function baseRunsParts(t) {
    const n = k => Math.max(0, Number(t && t[k]) || 0);
    const h = n('h'), bb = n('bb'), hr = n('hr'), e = n('e'), ab = n('ab'), tb = n('tb');
    return {A: h + bb - hr + e, B0: 1.4 * tb - 0.6 * h - 3 * hr + 0.1 * bb, C: Math.max(0, ab - h - e), D: hr};
  }
  function baseRuns(t, mult = BASERUNS_MULT) {
    const {A, B0, C, D} = baseRunsParts(t), B = B0 * mult;
    return B + C > 0 ? A * B / (B + C) + D : D;
  }
  function baseRunsMultiplier(t, runs) {
    const {A, B0, C, D} = baseRunsParts(t), r = Number(runs) - D;
    if (!(B0 > 0) || !(r > 0) || !(A > r)) return null; // no positive multiplier reproduces these runs
    return (C * r / (A - r)) / B0;
  }

  // Item 54 (A29): double-play risk = DP / DP chances. The scorebook keeps no base state, so a chance is approximated
  // by a ground ball (GO, DP, FC) with fewer than 2 outs before the play (outsAtEnd − outsAdded); runners on base are
  // unknown, so the rate understates the true risk. Labelled 近似.
  function dpRisk(pas) {
    let chances = 0, dp = 0;
    for (const p of pas || []) {
      if (!p || isRunnerOutRecord(p) || !['GO', 'DP', 'FC'].includes(p.result)) continue;
      const before = finite(p.outsAtEnd) && finite(p.outsAdded) ? num(p.outsAtEnd) - num(p.outsAdded) : null;
      if (before !== null && before >= 2) continue;
      chances++;
      if (p.result === 'DP') dp++;
    }
    return {dp, chances, rate: chances ? dp / chances : null, ci95: wilson(dp, chances, 0.95), approximate: true};
  }

  // Item 31 (A28): walk-free halves = complete defensive halves (one pitcher, 3 recorded outs; item 29) with no walk, over
  // all such halves, with a Wilson 95 % interval. Root cause and definition: ROOT_CAUSE.md §16. Auxiliary only: it
  // never ranks and is not a radar axis (a half-inning share depends on how long the half lasted).
  function walkFreeShare(walkFree, halves) {
    const n = Math.max(0, Number(halves) || 0), k = Math.min(n, Math.max(0, Number(walkFree) || 0));
    return {walkFree: k, halves: n, rate: n ? k / n : null, ci95: wilson(k, n, 0.95), auxiliary: true, ranked: false};
  }

  // Item 28 (PO-114): pitchers are not shown as an in-team PR; each metric gets a fixed scale (same bounds for every
  // pitcher and every season), the team average, the pitcher's range, 「主力 n 人中第幾」 as a rank range, and the pitcher's
  // own earlier vs later appearances. Short data returns insufficient + one reason (the card collapses in WO-28). The
  // PR's 5-pitcher pool (pitcher.minPool) is unchanged and not used here.
  // Scale bounds: chosen once to hold this league's observed spread (PITCHER_RANK.md G2a §item 28); a value outside is
  // drawn at the edge with offScale: true. Ranges: Wilson 95 % for shares; Byar's approximation (Breslow & Day 1987,
  // vol. II §2.2) of the exact Poisson 95 % interval for per-3-outs rates.
  const FIXED_SCALE = Object.freeze({
    bbRate: Object.freeze({lo: 0, hi: 0.6, lowerIsBetter: true, kind: 'share', ranked: true}),
    kRate: Object.freeze({lo: 0, hi: 0.3, lowerIsBetter: false, kind: 'share', ranked: true}),
    onBase: Object.freeze({lo: 0, hi: 1, lowerIsBetter: true, kind: 'share', ranked: false, defenseDependent: true}),
    bbPer3: Object.freeze({lo: 0, hi: 6, lowerIsBetter: true, kind: 'per3', ranked: false}),
    rPer3: Object.freeze({lo: 0, hi: 10, lowerIsBetter: true, kind: 'per3', ranked: false, defenseDependent: true})
  });
  function byar(k, level = 0.95) {
    const z = zOf(level), lo = k > 0 ? k * Math.pow(1 - 1 / (9 * k) - z / (3 * Math.sqrt(k)), 3) : 0;
    const k1 = k + 1, hi = k1 * Math.pow(1 - 1 / (9 * k1) + z / (3 * Math.sqrt(k1)), 3);
    return [Math.max(0, lo), hi];
  }
  // One metric from raw counts {bf, bb, k, h, outs, runs}: {value, range} or null when the denominator is empty.
  function fixedMetric(key, c) {
    const bf = Number(c.bf) || 0, outs = Number(c.outs) || 0;
    const share = (x) => (bf > 0 ? {value: x / bf, range: wilson(x, bf, 0.95), n: bf} : null);
    const per3 = (x) => (outs > 0 ? {value: x * 3 / outs, range: byar(x).map(v => v * 3 / outs), n: outs} : null);
    if (key === 'bbRate') return share(Number(c.bb) || 0);
    if (key === 'kRate') return share(Number(c.k) || 0);
    if (key === 'onBase') return share((Number(c.h) || 0) + (Number(c.bb) || 0));
    if (key === 'bbPer3') return per3(Number(c.bb) || 0);
    // WO-31 R-M18: R/3 reads runs and outs from halves whose events are trusted (rRuns / rOuts, PO-159); same formula.
    if (key === 'rPer3') {
      const ro = c.rOuts ?? outs, rr = c.rRuns ?? (Number(c.runs) || 0);
      return ro > 0 ? {value: rr * 3 / ro, range: byar(rr).map(v => v * 3 / ro), n: ro} : null;
    }
    return null;
  }
  // WO-33 ALGO-C16 (G112 §1 放行 C16; WO-22 RADAR_CORR §6.3/§6.5: R/3 reliability .56, Poisson approximation, includes
  // the fielders): R/3 is shrunk toward the team average the same way the research measured it. Each pitcher's
  // y = 3 R / outs has Poisson sampling variance v = 9 λ / outs (λ = all pitchers' runs per out); the spread between
  // pitchers τ² is the DerSimonian-Laird estimate (DerSimonian & Laird 1986, the method of out/WO-22/tools/
  // ability_study.py dl_tau2); the estimate is the normal posterior (y / v + m / τ²) / (1 / v + 1 / τ²) with m = the
  // team average beside the pitcher (others, R-M14) and a 95 % range ±1.96 sd. Lower is better (反向). Fewer than 3
  // pitchers with outs, λ = 0 or τ² = 0: no estimate (between-pitcher spread cannot be told apart). Data only: no
  // score and no rank (G114 #1); the page keeps the raw R/3 and its Poisson range.
  function rPer3Spread(list) {
    const ps = (list || []).filter(c => c.rOuts > 0);
    const outs = ps.reduce((a, c) => a + c.rOuts, 0), runs = ps.reduce((a, c) => a + c.rRuns, 0);
    if (ps.length < 3 || !(runs > 0)) return {tau2: 0, lambda: outs ? runs / outs : null, pitchers: ps.length};
    const lambda = runs / outs;
    const y = ps.map(c => 3 * c.rRuns / c.rOuts), w = ps.map(c => c.rOuts / (9 * lambda));
    const sw = w.reduce((a, b) => a + b, 0), ybar = y.reduce((a, v, i) => a + w[i] * v, 0) / sw;
    const q = y.reduce((a, v, i) => a + w[i] * (v - ybar) ** 2, 0), c = sw - w.reduce((a, b) => a + b * b, 0) / sw;
    return {tau2: c > 0 ? Math.max(0, (q - (ps.length - 1)) / c) : 0, lambda, pitchers: ps.length};
  }
  function rPer3Shrunk(c, prior, spread) {
    if (!spread || !(spread.tau2 > 0) || !(spread.lambda > 0) || !(c.rOuts > 0) || !Number.isFinite(prior)) return null;
    const y = 3 * c.rRuns / c.rOuts, v = 9 * spread.lambda / c.rOuts, prec = 1 / v + 1 / spread.tau2;
    const value = (y / v + prior / spread.tau2) / prec, sd = Math.sqrt(1 / prec);
    return {value, range: [Math.max(0, value - 1.959964 * sd), value + 1.959964 * sd], weight: (1 / v) / prec,
      tau2: spread.tau2, reliability: spread.tau2 / (spread.tau2 + v), lowerIsBetter: true, ranked: false};
  }
  const countsOf = r => ({bf: Number(r.tbf ?? r.bf) || 0, bb: Number(r.bb) || 0, k: Number(r.k_total ?? r.k) || 0,
    h: Number(r.hits ?? r.h) || 0, outs: Number(r.outs) || 0, runs: Number(r.runs) || 0,
    rOuts: Number(r.rateOuts ?? r.outs) || 0, rRuns: Number(r.rateRuns ?? r.runs) || 0});
  const addCounts = (a, b) => ({bf: a.bf + b.bf, bb: a.bb + b.bb, k: a.k + b.k, h: a.h + b.h, outs: a.outs + b.outs, runs: a.runs + b.runs,
    rOuts: a.rOuts + b.rOuts, rRuns: a.rRuns + b.rRuns});
  const ZERO = Object.freeze({bf: 0, bb: 0, k: 0, h: 0, outs: 0, runs: 0, rOuts: 0, rRuns: 0});
  function pitcherFixedScale(rows) {
    const T = th(), P = (T && T.pitcher) || {rankTbf: 20, drawTbf: 15, rateOuts: 6};
    const list = (rows || []).filter(r => r && r.name && !r.unknown);
    const team = list.reduce((a, r) => addCounts(a, countsOf(r)), ZERO);
    // WO-31 R-M14 (PO-161 i): the team average beside a pitcher leaves that pitcher out (before: every pitcher incl.
    // him, which pulled the line toward his own value; with 2 main pitchers the gap shrank about 41 %, R3 BL N-6).
    const others = c => Object.fromEntries(Object.keys(ZERO).map(k => [k, team[k] - c[k]]));
    const main = list.filter(r => countsOf(r).bf >= P.rankTbf);
    const r3Spread = rPer3Spread(list.map(countsOf)); // WO-33 ALGO-C16
    // WO-31 R-M03: one Bonferroni rank set per ranked metric over the main pitchers (same rule as pitcherRankIntervals).
    const mainRanks = {};
    for (const [key, sc] of Object.entries(FIXED_SCALE)) {
      if (!sc.ranked || main.length < 2) continue;
      const items = main.map(o => { const oc = countsOf(o), m = fixedMetric(key, oc); return m ? {value: m.value, se: shareSe(key === 'bbRate' ? oc.bb : oc.k, oc.bf)} : null; });
      if (items.some(x => !x)) continue;
      mainRanks[key] = bonferroniRanks(items, sc.lowerIsBetter);
    }
    // 總監 12/24 (PO-318): the screen compares with one team average, every pitcher included, the same as the team page, the
    // radar and 逐場保送. teamAvg (without him, R-M14) stays for the shrinkage and the tap layer.
    const tAll = Object.fromEntries(Object.keys(FIXED_SCALE).map(k => { const m = fixedMetric(k, team); return [k, m ? m.value : null]; }));
    const out = {};
    for (const r of list) {
      const c = countsOf(r);
      const cardShort = c.bf < P.drawTbf;
      // Earlier vs later: the pitcher's appearances in game order split in two halves (odd count: the middle game goes
      // to the later half). Each half needs drawTbf batters faced, else that comparison is insufficient.
      const lines = (r.gameLines || []).slice().sort(compareGameOrder);
      const cut = Math.floor(lines.length / 2);
      const early = lines.slice(0, cut).reduce((a, l) => addCounts(a, countsOf(l)), ZERO);
      const late = lines.slice(cut).reduce((a, l) => addCounts(a, countsOf(l)), ZERO);
      const metrics = {};
      for (const [key, sc] of Object.entries(FIXED_SCALE)) {
        const m = fixedMetric(key, c), tAvg = fixedMetric(key, others(c));
        const outsOf = h => (key === 'rPer3' ? h.rOuts : h.outs); // WO-31 R-M18: R/3 counts trusted outs only
        const need = sc.kind === 'per3' ? (outsOf(c) >= P.rateOuts) : !cardShort;
        const value = m ? m.value : null;
        const rec = {
          key, scaleLo: sc.lo, scaleHi: sc.hi, lowerIsBetter: sc.lowerIsBetter, defenseDependent: !!sc.defenseDependent,
          value, range: m ? m.range : null, offScale: value !== null && (value < sc.lo || value > sc.hi),
          teamAvg: tAvg ? tAvg.value : null, teamAll: tAll[key], insufficient: cardShort || !need || !m, reason: null, rank: null, trend: null
        };
        if (cardShort) rec.reason = `面對打者 ${c.bf} 人，未滿 ${P.drawTbf} 人`;
        else if (!m || !need) rec.reason = sc.kind === 'per3' ? `出局數 ${outsOf(c)}，未滿 ${P.rateOuts} 個` : '沒有可算的打席';
        // Rank range among the main pitchers (rankTbf): WO-31 R-M03 Bonferroni sets (mainRanks above).
        if (sc.ranked && main.includes(r) && mainRanks[key]) rec.rank = {...mainRanks[key][main.indexOf(r)]};
        if (key === 'rPer3') rec.shrunk = rPer3Shrunk(c, rec.teamAvg, r3Spread); // WO-33 ALGO-C16: data only, raw stays
        const e = fixedMetric(key, early), l = fixedMetric(key, late);
        const halfOk = (h) => (sc.kind === 'per3' ? outsOf(h) >= P.rateOuts : h.bf >= P.drawTbf);
        if (lines.length >= 2 && e && l && halfOk(early) && halfOk(late)) {
          rec.trend = {early: {value: e.value, range: e.range, games: cut}, late: {value: l.value, range: l.range, games: lines.length - cut},
            diff: l.value - e.value, separated: e.range[1] < l.range[0] || l.range[1] < e.range[0], insufficient: false};
        } else {
          rec.trend = {insufficient: true, reason: lines.length < 2 ? `出賽 ${lines.length} 場，前後期至少要 2 場`
            : (sc.kind === 'per3' ? `前期或後期出局數未滿 ${P.rateOuts} 個` : `前期或後期面對打者未滿 ${P.drawTbf} 人`)};
        }
        metrics[key] = rec;
      }
      out[r.name] = {name: r.name, bf: c.bf, mainPitcher: main.includes(r), mainN: main.length, insufficient: cardShort,
        reason: cardShort ? `面對打者 ${c.bf} 人，未滿 ${P.drawTbf} 人，資料不足` : null, metrics};
    }
    return out;
  }

  // Item 55 (C01): Cohen's kappa (Cohen 1960) for two scorers' calls on the same plays (e.g. hit vs error).
  function kappa(pairs) {
    const list = (pairs || []).filter(p => p && p[0] !== undefined && p[1] !== undefined);
    const n = list.length;
    if (!n) return null;
    const cats = [...new Set(list.flat())];
    const po = list.filter(([a, b]) => a === b).length / n;
    const pe = cats.reduce((s, c) => s + (list.filter(p => p[0] === c).length / n) * (list.filter(p => p[1] === c).length / n), 0);
    return {n, po, pe, kappa: pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe)};
  }

  // Item 56 (C03): spray spread index (SSI) = normalised Shannon entropy of the left / centre / right thirds of fair
  // territory (thirds: FanGraphs Pull/Cent/Oppo, Weinberg 2015; entropy: Shannon 1948). 0 = all one way, 1 = even.
  // Angle from home plate at (0.5, 0.925) of the field diagram; + is the right-field side.
  function sprayAngle(x, y) {
    const X = Number(x), Y = Number(y);
    if (!Number.isFinite(X) || !Number.isFinite(Y)) return null;
    return Math.atan2(X - 0.5, 0.925 - Y) * 180 / Math.PI;
  }
  function ssi(angles, cuts = [-15, 15]) {
    const a = (angles || []).filter(Number.isFinite);
    if (!a.length) return null;
    const bins = new Array(cuts.length + 1).fill(0);
    a.forEach(v => { let i = 0; while (i < cuts.length && v > cuts[i]) i++; bins[i]++; });
    let h = 0;
    bins.forEach(c => { if (c) h -= (c / a.length) * Math.log(c / a.length); });
    return {n: a.length, bins, ssi: h / Math.log(bins.length)};
  }
  // Item 56 (C03): team runs-allowed residual. Least-squares line runs ~ (H + BB + E) over complete-score games; each
  // game's residual = actual − fitted. Needs at least 3 games; the data gate opens it at 15.
  function runsResidual(games) {
    const g = (games || []).filter(x => Number.isFinite(x.runs) && Number.isFinite(x.onBase));
    if (g.length < 3) return null;
    const mx = g.reduce((s, x) => s + x.onBase, 0) / g.length, my = g.reduce((s, x) => s + x.runs, 0) / g.length;
    const sxx = g.reduce((s, x) => s + (x.onBase - mx) ** 2, 0);
    const b = sxx ? g.reduce((s, x) => s + (x.onBase - mx) * (x.runs - my), 0) / sxx : 0, a = my - b * mx;
    return {n: g.length, a, b, rows: g.map(x => ({...x, fitted: a + b * x.onBase, residual: x.runs - (a + b * x.onBase)}))};
  }

  // Item 57 (C06): ICC(1), one-way random effects (Shrout & Fleiss 1979), rows = players, columns = seasons (or
  // halves). Rows with a missing cell are left out.
  function icc(matrix) {
    const rows = (matrix || []).filter(r => Array.isArray(r) && r.length >= 2 && r.every(Number.isFinite));
    const n = rows.length;
    if (n < 2) return null;
    const k = Math.min(...rows.map(r => r.length));
    const data = rows.map(r => r.slice(0, k));
    const grand = data.flat().reduce((s, v) => s + v, 0) / (n * k);
    const msb = k * data.reduce((s, r) => s + (r.reduce((a, v) => a + v, 0) / k - grand) ** 2, 0) / (n - 1);
    const msw = data.reduce((s, r) => { const m = r.reduce((a, v) => a + v, 0) / k; return s + r.reduce((a, v) => a + (v - m) ** 2, 0); }, 0) / (n * (k - 1));
    const den = msb + (k - 1) * msw;
    return {n, k, msb, msw, icc: den ? (msb - msw) / den : null};
  }

  // Item 60 (C04): growth trend = on-base rate of the last `window` games against the player's earlier games, with a
  // Newcombe (1998, method 10) interval for the difference of two Wilson proportions. Window 5 games = RECENT_GAMES
  // (team-insights); OBP needs ~460 PA to stabilise (Carleton 2012), so the interval is shown with every value.
  function growthTrend(games, window = 5) {
    const list = (games || []).filter(g => g && Number(g.pa) > 0);
    if (list.length <= window) return {insufficient: true, reason: `需要超過 ${window} 場`, games: list.length};
    const recent = list.slice(-window), early = list.slice(0, -window);
    const sum = (a, k) => a.reduce((s, g) => s + (Number(g[k]) || 0), 0);
    const r = {on: sum(recent, 'on'), pa: sum(recent, 'pa')}, e = {on: sum(early, 'on'), pa: sum(early, 'pa')};
    const p1 = r.on / r.pa, p2 = e.on / e.pa, w1 = wilson(r.on, r.pa), w2 = wilson(e.on, e.pa);
    const d = p1 - p2;
    const lo = d - Math.sqrt((p1 - w1[0]) ** 2 + (w2[1] - p2) ** 2), hi = d + Math.sqrt((w1[1] - p1) ** 2 + (p2 - w2[0]) ** 2);
    return {insufficient: false, window, recent: {...r, rate: p1}, early: {...e, rate: p2}, diff: d, ci95: [lo, hi]};
  }

  // Spearman rank correlation (average ranks for ties); null when fewer than 3 pairs or no spread. Data gate C2/C10s/C05.
  function spearman(xs, ys) {
    const n = Math.min((xs || []).length, (ys || []).length);
    if (n < 3) return null;
    const rank = v => { const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(v.length);
      for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r; };
    const a = rank(xs.slice(0, n)), b = rank(ys.slice(0, n));
    const ma = a.reduce((t, x) => t + x, 0) / n, mb = b.reduce((t, x) => t + x, 0) / n;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
    return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
  }

  // ---------- WO-20 pitcher stability (PITCHER_STABILITY.md §6; coordinator additions 12/19) ----------
  // The batters our defence faced in one game, in play order: innings by number, top before bottom, events in record
  // order. The pitcher is the per-event field (else the game pitcher); the positionChanges 換投 records are never read
  // (only 6 of 17 were real changes). Guests stay in the sequence so a change to a guest still ends the stint.
  const SEQ_FACED = ['GO', 'FO', 'K', '界外K', 'DP', 'BB', 'HIT', 'E'];
  function defensePaSequence(game, isOurBat) {
    const half = inn => (inn.topBottom === 'top' ? 0 : 1);
    const out = [];
    (game && game.innings || []).slice().sort((a, b) => (Number(a.inningNum) - Number(b.inningNum)) || half(a) - half(b)).forEach(inn => {
      if (isOurBat(game.ourRole, inn.topBottom)) return;
      const key = `${inn.inningNum}${inn.topBottom}`;
      (inn.defensiveEvents || []).forEach(evt => {
        if (SEQ_FACED.includes(evt.type)) out.push({pitcher: evt.pitcher || game.pitcherName || '未知投手', type: evt.type, inning: Number(inn.inningNum), half: inn.topBottom, key});
      });
    });
    return out;
  }
  // Seeded generator (mulberry32) so a page shows the same chance on every visit.
  function seeded(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // Between-game spread of walk counts: chi-square of walks per game against one fixed walk rate (Tarone 1979).
  function walkChi2(bbs, ns) {
    const B = bbs.reduce((t, x) => t + x, 0), N = ns.reduce((t, x) => t + x, 0), p = N > 0 ? B / N : 0;
    if (p <= 0 || p >= 1) return 0;
    return bbs.reduce((t, b, i) => t + (ns[i] ? (b - ns[i] * p) ** 2 / (ns[i] * p * (1 - p)) : 0), 0);
  }
  // Chance of a spread this large by luck alone when the pitcher is pulled after 3 walks in his last 5 batters
  // (analyze.py pull_aware_sim): plan = batters he would have faced had he not been pulled.
  function pullAwareChance(plan, bbs, ns, sims = 2000, seed = 20261219) {
    const B = bbs.reduce((t, x) => t + x, 0), N = ns.reduce((t, x) => t + x, 0);
    if (!N || !B || B === N) return null;
    const p = B / N, obs = walkChi2(bbs, ns), rnd = seeded(seed);
    let hit = 0;
    for (let s = 0; s < sims; s++) {
      const sb = [], sn = [];
      plan.forEach(L => {
        const seq = [];
        for (let i = 0; i < L; i++) {
          seq.push(rnd() < p ? 1 : 0);
          if (i < L - 1 && seq.slice(-5).reduce((t, x) => t + x, 0) >= 3) break;
        }
        sb.push(seq.reduce((t, x) => t + x, 0)); sn.push(seq.length);
      });
      if (walkChi2(sb, sn) >= obs - 1e-12) hit++;
    }
    return hit / sims;
  }
  // One pitcher over a list of game sequences ([{seq, id, date, start}], play order):
  //  連續保送: a walk whose next batter (same half) walks again or is faced by another pitcher; a walk that ends the half
  //  or the game is not counted. near3: the batters he faced within 3 after any of his walks (same half), walks among them.
  //  失控局: a half in which he walked 3 or more. apps: one per game with his cells, stints and whether he was pulled.
  function pitcherSequenceStats(games, name) {
    let bf = 0, bb = 0, walks = 0, consec = 0, halves = 0;
    const near = new Set(), wild = [], apps = [];
    games.forEach((gm, gi) => {
      const seq = gm.seq, cells = [], halfBb = {}, seen = new Set();
      seq.forEach((pa, i) => {
        if (pa.pitcher !== name) return;
        bf++;
        if (!seen.has(pa.key)) { seen.add(pa.key); halves++; }
        const cell = {i, type: pa.type, inning: pa.inning, half: pa.half, boxed: false, pulledAfter: false};
        cells.push(cell);
        if (pa.type !== 'BB') return;
        bb++;
        halfBb[pa.key] = (halfBb[pa.key] || 0) + 1;
        for (let j = i + 1; j <= i + 3 && j < seq.length && seq[j].key === pa.key && seq[j].pitcher === name; j++) near.add(`${gi}:${j}`);
        const next = seq[i + 1];
        if (!next || next.key !== pa.key) return;
        walks++;
        if (next.type === 'BB' || next.pitcher !== name) { consec++; cell.boxed = true; cell.run = true; }
      });
      if (!cells.length) return;
      // a consecutive walk boxes the next cell too when he faced that batter himself
      cells.forEach((c, k) => { if (c.run && cells[k + 1] && cells[k + 1].i === c.i + 1) cells[k + 1].boxed = true; });
      cells.forEach(c => { const nx = seq[c.i + 1]; c.pulledAfter = !!(nx && nx.pitcher !== name); c.midHalf = !!(nx && nx.pitcher !== name && nx.key === seq[c.i].key); });
      Object.entries(halfBb).forEach(([key, n]) => { if (n >= 3) { const c = cells.find(x => seq[x.i].key === key); wild.push({gi, date: gm.date, id: gm.id, inning: c.inning, half: c.half, bb: n}); } });
      const last = cells[cells.length - 1];
      apps.push({gi, id: gm.id, date: gm.date, start: gm.start, cells, bf: cells.length, bb: cells.filter(c => c.type === 'BB').length,
        pulled: last.pulledAfter, plan: last.pulledAfter ? seq.length - cells[0].i : cells.length});
    });
    let nearN = 0, nearBb = 0;
    near.forEach(k => { const [gi, j] = k.split(':').map(Number); nearN++; if (games[gi].seq[j].type === 'BB') nearBb++; });
    const usual = bf > 0 ? bb / bf : null;
    const runRate = walks > 0 ? consec / walks : null;
    return {name, bf, bb, walks, consec, runRate, usual, runValue: runRate === null || usual === null ? null : runRate - usual,
      nearN, nearBb, halves, wild, apps};
  }

  // WO-25 item 26 (PO-117/PO-121, B35): the one list of batter radar axes, read by both radars (app-stats.js) and the
  // diagnosis bars (player-diagnostics.js). No axis is a formula part of another: AVG (≈ (1−K%)·BABIP), wOBA, SLG, OBP
  // are left out (RADAR_AXES.md §3). A 5th axis was tested (spray spread / entropy / coverage) and failed PO-121 (a)/(b);
  // it is a data-gate row (RADAR5). Order keeps BB% at index 2. field: the per-player rate; lowerIsBetter flips the PR.
  // WO-28 item 3: label = short = plain Chinese (no capitals, no brackets), the same on both radars and the diagnosis bars.
  const RADAR_AXES = Object.freeze([
    Object.freeze({key: 'power', field: 'iso', label: '長打力', short: '長打力', hint: 'ISO', lowerIsBetter: false}),
    Object.freeze({key: 'babip', field: 'babip', label: '場內安打率', short: '場內安打率', hint: 'BABIP', lowerIsBetter: false}),
    Object.freeze({key: 'discipline', field: 'bb_pct', label: '選球', short: '選球', hint: 'BB%', lowerIsBetter: false}),
    Object.freeze({key: 'contact', field: 'k_pct', label: '三振率', short: '三振率', hint: 'K%', lowerIsBetter: true})
  ]);
  const radarValue = (p, axis) => axis.field === 'k_pct' ? (p.pa > 0 ? (p.k || 0) / p.pa : (p.k_pct ?? null)) : p[axis.field];

  const api = {spearman, RADAR_AXES, radarValue, MIN_POOL, MIN_RATE_OUTS, unrankedText, pitcherOnBase, isRunnerOutRecord, rate, percentileRank, sharedRanks, batterOuts, rcPer3, smallSample,
    goShare, pitcherRate, hitParts, singles, scoreCheck, kParts, kSplitText, halfInningCheck, recordChecks, isScoreOverride,
    wilson, sampleFlag, pitcherRankInputs, pitcherRankIntervals, bonferroniRanks, shareSe, kSplit, rateEligible, gameStartMs, compareGameOrder, compareGames, untappedSpot, ON_BASE_RESULTS, halfTotalsTrusted, halfPlayTrust, playRunsTrusted,
    inningTrust, errorRunBounds, sumBounds, errorRunBoundsByPitcher, onBaseSplit, defenseEfficiency, scaledRunsCreated, baseRuns, baseRunsMultiplier, BASERUNS_MULT, METRIC_VERSION, METRIC_DEFINITIONS, metricVersionText, dpRisk, walkFreeShare, pitcherFixedScale, rPer3Spread, rPer3Shrunk, FIXED_SCALE, kappa,
    sprayAngle, ssi, runsResidual, icc, growthTrend, logSource, dedupeLogs, typeCoverage,
    defensePaSequence, walkChi2, pullAwareChance, pitcherSequenceStats};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StatsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
