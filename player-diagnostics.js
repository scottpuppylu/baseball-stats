/* Player batting diagnostics 3.0: read-only, replaces the original renderDiagnostics.
   Every judgement is relative to this team (slowpitch norms are far from MLB), shrunk toward the team
   average by sample size, and cross-checks two or more stats before naming a cause. It never claims
   things the scorebook does not record (pitch locations, counts, swing mechanics measured by sensors). */
(() => {
  'use strict';

  // ---------- Pure analysis (no DOM) ----------
  // Prior weights: how many PA / AB / balls in play of "team average" each rate is blended with.
  // Strikeouts and walks settle fastest, power slower, batted-ball mix in between (cf. MLB stabilisation
  // research, scaled down for a team that plays a few dozen PA per player a season).
  // B6 / G33: kept as they were (no held-out check beat them). Since WO-24 they are only the fallback for the axes the
  // ability card has no between-player variance for (the batted-ball mix); K, BB, ISO and wOBA use the card's tau2.
  const PRIOR = {k: 20, bb: 30, iso: 40, bip: 6};
  // WO-24 item 9 (B13 / G70, director G1 rulings 3–4): an axis is read only when its own denominator is big enough —
  // PA >= 20 for the per-PA axes (K, BB, ISO, overall value) and, on top of that, BIP >= 25 for the batted-ball axes
  // (line drive, ground ball, fly ball). It triggers only when the whole shrunk 95% range sits on one side of the team
  // baseline (team totals; the trimmed baseline was checked in G1 and changed no trigger, B1). Wording: 「觀察」.
  const TRIGGER = {pa: 20, bip: 25};
  // WO-23 item 6: players below the one ranking threshold (stats-thresholds.js batter.rankPa) are shown, but not used
  // for team percentiles.
  const MIN_PA = (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter) ? STATS_THRESHOLDS.batter.rankPa : 20;
  const sum = (list, key) => list.reduce((s, p) => s + (Number(p[key]) || 0), 0);
  const shrink = (count, n, prior, weight) => (count + prior * weight) / (n + weight);
  // WO-31 R-M08 (PO-161 e): batted-ball types read the counts without the type-default games (app-stats.js typeBip,
  // typeLd, …: the 4 old games whose hits were saved as line drives by default). A player object without them keeps
  // its own bip / ld / gb / fb / pu. BABIP, the radar's tracked check and direction are unchanged.
  const typedView = p => (p && p.typeBip !== undefined ? {...p, bip: p.typeBip, ld: p.typeLd, gb: p.typeGb, fb: p.typeFb, pu: p.typePu} : p);

  // Team totals (not averages of averages) over everyone in the current view.
  function teamContext(players, rates) {
    const typed = players.map(typedView); // WO-31 R-M08
    const pa = sum(players, 'pa') || 1, ab = sum(players, 'ab') || 1, bip = sum(typed, 'bip');
    const h = sum(players, 'h'), tb = sum(players, 'h') + sum(players, 'h2') + 2 * sum(players, 'h3') + 3 * sum(players, 'hr');
    const qualified = players.filter(p => p.pa >= MIN_PA);
    return {
      k: sum(players, 'k') / pa, bb: sum(players, 'bb') / pa, iso: (tb - h) / ab, avg: h / ab,
      babip: (() => { const d = sum(players, 'ab') - sum(players, 'k') - sum(players, 'hr') + sum(players, 'sf'); return d > 0 ? (h - sum(players, 'hr')) / d : null; })(),
      woba: (() => { const w = players.filter(p => Number.isFinite(p.woba) && p.pa > 0); const n = sum(w, 'pa'); return n ? w.reduce((a, p) => a + p.woba * p.pa, 0) / n : null; })(),
      events: {ab: sum(players, 'ab'), h: sum(players, 'h'), h2: sum(players, 'h2'), h3: sum(players, 'h3'), hr: sum(players, 'hr')},
      ld: bip ? sum(typed, 'ld') / bip : 0, gb: bip ? sum(typed, 'gb') / bip : 0,
      air: bip ? (sum(typed, 'fb') + sum(typed, 'pu')) / bip : 0,
      bip, rates: rates || null, qualified: qualified.length ? qualified : players
    };
  }

  // G42/G104: team PR on the same 0–100 scale and pool as the stats pages (StatsCore.percentileRank): batters with at
  // least STATS_THRESHOLDS.batter.rankPa PA and a value; null when the player is not in that pool or it has fewer than
  // StatsCore.MIN_POOL players (shown as 「未排名」). inPool defaults to "the value is one of the pool's".
  const radarAxes = () => (typeof StatsCore !== 'undefined' && StatsCore.RADAR_AXES) || []; // WO-25 item 20: StatsCore owns the list
  const rankPa = () => (typeof STATS_THRESHOLDS !== 'undefined' && STATS_THRESHOLDS.batter ? STATS_THRESHOLDS.batter.rankPa : 20);
  function percentile(value, list, key, lowerIsBetter = false, inPool) {
    const values = list.filter(p => !(Number(p.pa) < rankPa())).map(p => (typeof key === 'function' ? key(p) : p[key])).filter(Number.isFinite);
    const member = inPool === undefined ? values.includes(value) : inPool === true;
    try {
      return StatsCore.percentileRank(value, values, {inPool: member, lowerIsBetter}).pr;
    } catch (e) {
      return null;
    }
  }

  const pct = x => `${(x * 100).toFixed(0)}%`;
  const r3 = x => (Number.isFinite(x) ? x.toFixed(3).replace(/^0\./, '.').replace(/^-0\./, '-.') : '無資料');

  // WO-28 G3 (D-05, NUMBER_INVENTORY 120): the badge says 「紀錄夠多／還不多／還少（n 打席、n 顆有型態的擊球）」;
  // the levels and their thresholds are unchanged.
  function reliability(p) {
    const bip = typedView(p).bip || 0;
    const counts = `（${p.pa} 打席、${bip} 顆有型態的擊球）`;
    if (p.pa >= TRIGGER.pa && bip >= TRIGGER.bip) return {level: 'high', label: `紀錄夠多${counts}`, note: `打席與擊球都夠（${TRIGGER.pa} 打席、${TRIGGER.bip} 顆有型態的擊球）；下面只寫明顯和隊平均不一樣的項目。`};
    if (p.pa >= TRIGGER.pa) return {level: 'mid', label: `紀錄還不多${counts}`, note: `三振、保送、長打可以看；記了型態的擊球有 ${bip} 顆。`};
    return {level: 'low', label: `紀錄還少${counts}`, note: `目前 ${p.pa} 打席，下面照這些打席看。`};
  }
  // WO-28 G3 (D-05): the range written as 「大約 a～b」 inside the observation sentence.
  const about = (lo, hi) => `大約 ${lo}～${hi}`;

  // R64 / R51 #82: the shrunk value and its 95% range for each axis, from the same posterior the ability card uses
  // (ability-card.js betaPosterior / normalPosterior with ability-params.js tau2 and unitVar), centred on this view's
  // team baseline. The batted-ball axes have no tau2 on the card, so they fall back to the old PRIOR pseudo-counts
  // (B6). null when the axis has no denominator.
  const abilityCard = () => (typeof AbilityCard !== 'undefined' ? AbilityCard : (typeof window !== 'undefined' ? window.AbilityCard : null));
  const params = () => (typeof ABILITY_PARAMS !== 'undefined' ? ABILITY_PARAMS : (typeof window !== 'undefined' ? window.ABILITY_PARAMS : null));
  function priorBeta(x, n, m, w) {
    if (!(n > 0) || !(m > 0 && m < 1)) return null;
    const a = m * w + x, b = (1 - m) * w + (n - x);
    const C = abilityCard();
    return {mean: a / (a + b), range: C ? [C.betaQuantile(0.025, a, b), C.betaQuantile(0.975, a, b)] : [a / (a + b), a / (a + b)]};
  }
  function shrunkRanges(p, team) {
    const C = abilityCard(), P = params();
    const items = P && P.items ? P.items : {};
    const beta = (x, n, m, key, w) => (C && items[key] ? C.betaPosterior(x, n, m, items[key].tau2) : priorBeta(x, n, m, w));
    const normal = (y, n, m, key, w) => {
      if (!(n > 0) || !Number.isFinite(y) || !Number.isFinite(m)) return null;
      if (C && items[key] && items[key].unitVar > 0) return C.normalPosterior(y, items[key].unitVar / n, m, items[key].tau2);
      const mean = (y * n + m * w) / (n + w);
      return {mean, range: [mean, mean]};
    };
    const t = typedView(p), bip = t.bip || 0, air = (t.fb || 0) + (t.pu || 0);
    return {
      k: beta(p.k || 0, p.pa || 0, team.k, 'k_pct', PRIOR.k),
      bb: beta(p.bb || 0, p.pa || 0, team.bb, 'bb_pct', PRIOR.bb),
      iso: normal(p.iso || 0, p.ab || 0, team.iso, 'iso', PRIOR.iso),
      woba: Number.isFinite(p.woba) && Number.isFinite(team.woba) ? normal(p.woba, p.pa || 0, team.woba, 'woba', PRIOR.iso) : null,
      ld: priorBeta(t.ld || 0, bip, team.ld, PRIOR.bip),
      gb: priorBeta(t.gb || 0, bip, team.gb, PRIOR.bip),
      air: priorBeta(air, bip, team.air, PRIOR.bip),
      // G3 (B35): BABIP has no ability-card item (no tau2), so it takes the batted-ball fallback like ld/gb/air.
      babip: priorBeta(Math.max(0, (p.h || 0) - (p.hr || 0)), Math.max(0, (p.ab || 0) - (p.k || 0) - (p.hr || 0) + (p.sf || 0)), team.babip, PRIOR.bip)
    };
  }

  // G3 (B35, director ruling 1): the bars rank the shrunk values above (the ability card's posterior and parameters),
  // not the raw rates, so a 20-PA player's bar does not jump on one game. Each axis maps to one shrunkRanges key.
  const AXIS_SHRUNK = {power: 'iso', babip: 'babip', discipline: 'bb', contact: 'k'};
  const shrunkCache = new WeakMap();
  function shrunkAxisValue(p, team, axisKey) {
    let byP = shrunkCache.get(team);
    if (!byP) { byP = new WeakMap(); shrunkCache.set(team, byP); }
    let post = byP.get(p);
    if (!post) { post = shrunkRanges(p, team); byP.set(p, post); }
    const v = post[AXIS_SHRUNK[axisKey]];
    return v && Number.isFinite(v.mean) ? v.mean : null;
  }

  // G3 (director ruling, radar = bars): the PR of each radar axis, from the shrunk values. The diagnosis bars, the profile
  // radar and the compare radar all call this, so one axis has one number on every page.
  function axisScores(p, team) {
    const q = team.qualified, ranked = Number(p.pa) >= rankPa(), bip = p.bip || 0;
    return Object.fromEntries(radarAxes().map(a => {
      if (a.key === 'babip' && !bip) return [a.key, null];
      const key = x => shrunkAxisValue(x, team, a.key);
      return [a.key, percentile(key(p), a.key === 'babip' ? q.filter(x => x.bip > 0) : q, key, a.lowerIsBetter, ranked)];
    }));
  }
  // Radar helper for app-stats.js: same team context as analyze() (everyone in the view with PA > 0), cached per list.
  const teamCache = new WeakMap();
  function radarPrs(p, players) {
    let team = teamCache.get(players);
    if (!team) { team = teamContext(players.filter(x => x.pa > 0), null); teamCache.set(players, team); }
    const s = axisScores(p, team);
    return radarAxes().map(a => s[a.key]);
  }

  // The core: returns archetype, strengths, issues (with the evidence behind them), cross-checked
  // insights and a prioritised plan with measurable targets.
  function diagnose(p, team) {
    const rawP = p; // radar axes (BABIP pool, shrunk cache) read the player as the radar does: R-M08 leaves BABIP alone
    p = typedView(p); // WO-31 R-M08
    const rel = reliability(p);
    const bip = p.bip || 0;
    const air = (p.fb || 0) + (p.pu || 0);
    const post = shrunkRanges(p, team);
    const shrunk = Object.fromEntries(Object.entries(post).map(([k, v]) => [k, v ? v.mean : null]));
    const paOk = (p.pa || 0) >= TRIGGER.pa, bipOk = paOk && bip >= TRIGGER.bip;
    // above / below: the whole 95% range is on that side of the team baseline.
    const above = (key, base) => !!(post[key] && Number.isFinite(base) && post[key].range[0] > base);
    const below = (key, base) => !!(post[key] && Number.isFinite(base) && post[key].range[1] < base);
    const kRate = shrunk.k ?? team.k, isoRate = shrunk.iso ?? team.iso;
    const q = team.qualified;
    const ranked = Number(p.pa) >= rankPa();
    // WO-25 item 20 (B35): the bars use the radar's axis list (StatsCore.RADAR_AXES): 1−K%, BB%, ISO, BABIP. The old
    // 平飛比例 bar (unreliable line-drive label, C07/C10) and the wOBA bar (a formula of the others, now the card total) left.
    // G3: each bar is the PR of the player's shrunk value among the pool's shrunk values (shrunkAxisValue).
    const scores = axisScores(rawP, team); // same object as radarPrs, so bars == radar
    const issues = [], strengths = [], insights = [], plan = [];
    const range = key => post[key] ? `（${about(pct(post[key].range[0]), pct(post[key].range[1]))}）` : '';
    // ISO cannot go below 0; the normal-approximation range can (WO-24 G3), so the shown lower end stops at .000. Display only.
    const rangeIso = () => post.iso ? `（${about(r3(Math.max(0, post.iso.range[0])), r3(post.iso.range[1]))}）` : '';

    // 1. Strikeouts. In slowpitch almost every K is avoidable; a foul third strike (界外K) is a separate cause.
    const kHigh = paOk && (p.k || 0) >= 2 && above('k', team.k);
    if (kHigh) {
      const foulShare = p.k ? (p.k_foul || 0) / p.k : 0;
      issues.push({key: 'k', group: 'contact', severity: kRate >= team.k * 2 ? 3 : 2,
        // WO-28 G3 (D-05, NUMBER_INVENTORY 122): plain sentence; the 界外／揮空 split and its share are in the glossary card.
        title: `觀察：三振率 ${pct(p.k_pct)}${range('k')}，隊平均 ${pct(team.k)}`,
        evidence: `${p.k} 次三振／${p.pa} 打席。慢壘幾乎每球都能擊進場內，三振等於直接送出一個出局且跑者無法推進。`});
      if (foulShare >= 0.5) {
        insights.push({title: '三振主要來自兩好球後的界外', text: '多數不是揮空，而是兩好球後打成界外。問題在擊球時機與擊球點，而非選球。'});
        plan.push({key: 'k', focus: '兩好球後把球打進界內', drill: '兩好球後握短棒、站位略靠近本壘板，以「打向中外野」為目標；打擊練習用兩好球情境，每輪只計界內球。', target: `界外K 降為 0、K% 降到 ${pct(team.k)} 以下`});
      } else {
        plan.push({key: 'k', focus: '減少揮空', drill: '兩好球後縮短揮棒、以接觸為先；T座與拋打練習把目標放在「每球都碰到球心」，再逐步加速。', target: `K% 降到 ${pct(team.k)} 以下（全隊平均）`});
      }
    } else if ((p.k || 0) === 0 && paOk && below('k', team.k)) {
      strengths.push({title: '零三振', evidence: `${p.pa} 打席沒有三振：每個打席都讓守備必須處理球。`});
    }

    // 2. Walks: in slowpitch walks are rare and not a goal in themselves; only flag when combined with outs on early contact.
    const bbHigh = paOk && (p.bb || 0) >= 3 && above('bb', team.bb);
    if (bbHigh) strengths.push({title: '選球上壘', evidence: `BB% ${pct(p.bb_pct)}（全隊 ${pct(team.bb)}，${range('bb')}）：上壘不只靠安打。`});

    // 3. Batted-ball mix (described, never used to estimate hits: R26 / A9). Read only from BIP 25 on.
    const airHeavy = bipOk && air >= 2 && above('air', team.air);
    const gbHeavy = bipOk && (p.gb || 0) >= 2 && above('gb', team.gb);
    const ldStrong = bipOk && above('ld', team.ld);
    if (airHeavy) {
      const power = isoRate >= team.iso * 1.15 && (p.hr || 0) >= 2;
      issues.push({key: 'air', group: 'trajectory', severity: power ? 1 : 2,
        title: `觀察：高飛球 ${pct(air / bip)}${range('air')}，隊平均 ${pct(team.air)}`,
        evidence: `${bip} 球中有 ${air} 球高飛${p.pu ? `（內野飛球 ${p.pu}）` : ''}。高飛球沒飛出去多半被接殺。`});
      insights.push(power
        ? {title: '高飛＋長打：力量型打者的取捨', text: `ISO ${r3(p.iso)}、全壘打 ${p.hr}：高飛帶來長打，但沒飛出去的多半被接殺。目標是把仰角壓低成強勁平飛，保留距離、減少被接殺。`}
        : {title: '高飛但沒有長打：擊球點偏下', text: `高飛多但 ISO ${r3(p.iso)} 不高，代表球打得高卻不遠——常見於擊球點在球的下半部或揮棒軌跡過度上撈。`});
      plan.push({key: 'air', focus: '把高飛壓成平飛', drill: '擊球點瞄準球的中線偏上、揮棒平面與來球軌跡貼合；T座把球放胸高，以打到正前方網子中段為目標，打到上方網子不算。', target: `高飛＋內飛比例降到 ${pct(team.air)} 以下`});
    }
    if (gbHeavy) {
      const power = isoRate <= team.iso * 0.8;
      issues.push({key: 'gb', group: 'trajectory', severity: 2,
        title: `觀察：滾地球 ${pct((p.gb || 0) / bip)}${range('gb')}，隊平均 ${pct(team.gb)}`,
        evidence: `${bip} 球中有 ${p.gb} 球滾地，滾地球容易形成封殺或雙殺。`});
      insights.push({title: power ? '滾地＋缺乏長打：擊球點太前或砍得太下' : '滾地多但仍有長打：時機不穩', text: power
        ? '球多半被打進地面且沒有長打，通常是出棒太早（在身體前方就擊球）或刻意往下砍。'
        : '有長打能力，滾地球多半來自時機忽早忽晚，修正節奏就能把部分滾地變成平飛。'});
      plan.push({key: 'gb', focus: '把滾地抬成平飛', drill: '等球進到前腳附近再擊球、保持頭部穩定；拋打練習以「打過內野手頭頂」為目標。', target: `滾地比例降到 ${pct(team.gb)} 以下`});
    }
    if (ldStrong) strengths.push({title: '平飛球比例高', evidence: `平飛 ${pct(p.ld_pct)}（全隊 ${pct(team.ld)}）（只描述擊球型態，不據此推算安打）。`});

    // 4. Power.
    const isoLow = paOk && below('iso', team.iso);
    const isoHigh = paOk && above('iso', team.iso) && ((p.h2 || 0) + (p.h3 || 0) + (p.hr || 0)) >= 3; // B53: missing fields count as 0, not NaN
    if (isoHigh) strengths.push({title: '長打火力', evidence: `ISO ${r3(p.iso)}（全隊 ${r3(team.iso)}）：二安 ${p.h2}、三安 ${p.h3}、全壘打 ${p.hr}，一棒就能把跑者送回。`});
    if (isoLow) {
      issues.push({key: 'iso', group: 'power', severity: (p.avg || 0) >= team.avg ? 1 : 2,
        title: `觀察：長打力 ${r3(p.iso)}${rangeIso()}，隊平均 ${r3(team.iso)}`,
        evidence: `${p.h} 支安打中長打 ${p.h2 + p.h3 + p.hr} 支。外野可以前移防守，安打很難把一壘跑者送回本壘。`});
      if ((p.avg || 0) >= team.avg) insights.push({title: '安打多但都是短打：能碰到球，缺的是擊球強度', text: `打擊率 ${r3(p.avg)} 不低於全隊，但 ISO 偏低，代表接觸沒問題，球打不遠。優先練下半身帶動，而不是改變擊球點。`});
      plan.push({key: 'iso', focus: '提升擊球強度', drill: '後腳蹬地帶動轉髖、完整送棒（follow-through）；以平飛打向外野手之間（左中、右中）為目標。', target: `ISO 提高到 ${r3(team.iso * 0.8)} 以上`});
    }

    // 6. Direction.
    // PO-367: below rateBip balls in play (data-layer flag rateEligible) the shares are written with their counts, no conclusion.
    if ((p.direction_n ?? bip) > 0 && p.directionTracked !== false && p.rateEligible === false) {
      insights.push({title: `擊球方向：拉打 ${pct(p.pull_pct || 0)}、中間 ${pct(p.cent_pct || 0)}、推打 ${pct(p.oppo_pct || 0)}`, text: `拉打 ${p.pull || 0}、中間 ${p.cent || 0}、推打 ${p.oppo || 0} 球。`});
    } else if ((p.direction_n ?? bip) >= 5 && p.directionTracked !== false) {
      if ((p.pull_pct || 0) >= 0.75) insights.push({title: `幾乎都往拉打方向（${pct(p.pull_pct)}）`, text: (p.gb || 0) / bip >= 0.4
        ? '拉打又多滾地，守備可以整體往拉打側站位。練習把外角球推向中間與反方向，讓守備不能偏站。'
        : '方向集中，對手容易針對站位。拉打本身沒問題，但加入中間方向能讓防守無法偏移。'});
      else if ((p.oppo_pct || 0) >= 0.5) insights.push({title: `以反方向為主（${pct(p.oppo_pct)}）`, text: '多半是晚一點出棒或刻意推打；若長打偏少，可試著提早一點擊球，用拉打側換取距離。'});
    }

    // 7. Overall value.
    // WO-23 item 3: judged on 隊內 OPS 比 (OPS / team OPS x 100, team includes the player).
    // WO-24 item 9: the low-value issue also needs the shrunk wOBA range to sit below the team.
    if (p.pa >= MIN_PA && Number.isFinite(p.ops_plus)) {
      // WO-17a (PO-153): show the index itself beside the one baseline line, no 成 conversion. Triggers unchanged.
      const idx = Math.round(p.ops_plus);
      if (p.ops_plus >= 120) strengths.push({title: '進攻產值高於全隊', evidence: `攻擊指數 ${idx}（100＝隊平均，隊平均有算進他自己）。`});
      else if (p.ops_plus < 75 && !issues.length && below('woba', team.woba)) issues.push({key: 'value', group: 'value', severity: 1, title: `觀察：攻擊指數 ${idx}（100＝隊平均）`, evidence: '單項指標沒有明顯缺口，但綜合打擊往隊平均調整後，仍然整段低於全隊，上壘與長打都略低，先從最容易改善的擊球型態開始。'});
    }

    // Archetype from the strongest signal, in order of how much it shapes the at-bat.
    let archetype;
    if (rel.level === 'low') archetype = {label: `目前 ${p.pa} 打席`, tone: 'slate'};
    else if (isoHigh && (p.hr || 0) >= 2) archetype = {label: '長打重砲型', tone: 'sky'};
    else if (kHigh) archetype = {label: '三振風險型', tone: 'rose'};
    else if (ldStrong && (p.avg || 0) >= team.avg) archetype = {label: '平飛安打型', tone: 'emerald'};
    else if (airHeavy) archetype = {label: '高飛風險型', tone: 'amber'};
    else if (gbHeavy) archetype = {label: '滾地型', tone: 'amber'};
    else if (bbHigh) archetype = {label: '選球上壘型', tone: 'sky'};
    else if (isoLow && (p.avg || 0) >= team.avg) archetype = {label: '短打安打型', tone: 'amber'};
    else if ((p.ops_plus || 0) >= 110) archetype = {label: '全能穩定型', tone: 'emerald'};
    else archetype = {label: '均衡發展型', tone: 'slate'};

    issues.sort((a, b) => b.severity - a.severity);
    const order = new Map(issues.map((x, i) => [x.key, i]));
    plan.sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99));
    if (issues.some(x => x.key === 'value')) plan.push({key: 'value', focus: '先提高擊球強度與平飛比例', drill: '固定打擊練習以強勁平飛打向外野手之間為目標，每輪記錄平飛球數；比賽中鎖定好打的球全力擊出，不求推打。', target: `攻擊指數拉到隊平均的 9 成以上、平飛比例達 ${pct(team.ld)}`});
    if (!plan.length && rel.level === 'low') plan.push({key: 'sample', focus: '把擊球型態記完整', drill: '每場把擊球型態和落點記下來，診斷會自動更新。', target: `目前 ${p.pa} 打席、${bip} 球有記型態`});
    if (!plan.length) plan.push({key: 'keep', focus: '維持目前打法', drill: '各項沒有明顯缺口；固定打擊練習以平飛打向外野空檔為主，維持節奏。', target: '維持目前平飛比例與三振率'});
    const severity = issues.reduce((s, x) => s + x.severity, 0) * (rel.level === 'low' ? 0.5 : 1);
    return {name: p.name, archetype, reliability: rel, scores, strengths, issues, insights, plan: plan.slice(0, 3), severity,
      groups: [...new Set(issues.map(x => x.group))], shrunk, ranges: Object.fromEntries(Object.entries(post).map(([k, v]) => [k, v ? v.range : null]))};
  }

  function analyze(agg, rates) {
    const players = agg.players.filter(p => p.pa > 0);
    const team = teamContext(players, rates);
    return {team, results: players.map(p => diagnose(p, team))};
  }

  const api = {PRIOR, TRIGGER, MIN_PA, AXIS_SHRUNK, shrunkAxisValue, axisScores, radarPrs, shrink, shrunkRanges, teamContext, percentile, reliability, diagnose, analyze};
  if (typeof window !== 'undefined') window.PlayerDiagnostics = api;
  if (typeof document === 'undefined' || typeof window === 'undefined' || typeof window.renderDiagnostics !== 'function') return;

  // ---------- Rendering ----------
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  // WO-28 G3 fix1 (LAYMAN_R1 盤點表以外「全能穩定型怎麼判定」): one plain sentence per type, matching the rules above.
  const ARCHETYPE_WHY = {
    '長打重砲型': '長打明顯比隊平均多，且至少 3 支長打、2 支全壘打',
    '三振風險型': '被三振的比例明顯比隊平均高',
    '平飛安打型': '平飛球比隊平均多，打擊率也不低於隊平均',
    '高飛風險型': '高飛球比隊平均多，容易被接殺',
    '滾地型': '滾地球比隊平均多',
    '選球上壘型': '保送比例明顯比隊平均高',
    '短打安打型': '打擊率不低於隊平均，但長打比隊平均少',
    '全能穩定型': '沒有特別突出或偏低的單項，攻擊指數在 110 以上',
    '均衡發展型': '沒有特別突出或偏低的單項'
  };
  const TONES = {
    slate: 'border-slate-600 bg-slate-800 text-slate-300', sky: 'border-sky-700/60 bg-sky-950/40 text-sky-300',
    rose: 'border-rose-700/60 bg-rose-950/40 text-rose-300', emerald: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300',
    amber: 'border-amber-700/60 bg-amber-950/40 text-amber-300'
  };
  const REL_TONES = {high: 'text-emerald-300 border-emerald-700/50', mid: 'text-sky-300 border-sky-700/50', low: 'text-amber-300 border-amber-700/50'};
  const dimensions = () => radarAxes().map(a => [a.key, a.field === 'bb_pct' ? '保送率' : a.short, a.hint]); // WO-52: named as on the radar and the bars; WO-25 item 20 (B35): same list as the radar
  const MODES = {
    single: r => r.name === selectedPlayerName,
    all: () => true,
    urgent: r => r.issues.some(x => x.severity >= 2),
    power: r => r.groups.includes('power'),
    contact: r => r.groups.includes('contact'),
    trajectory: r => r.groups.includes('trajectory')
  };

  // WO-20 批 2 (PO-255/273, R1 corrected 12/19): each bar is the radar's own actual-value position (the middle line
  // is the team average, one straight scale) with the actual number beside it; no PR text. R72: WO-28 item 2/3 「贏過 x
  // 成」 retired. model = app-stats batterRadarModel (same scale as the radar); without it the bars stay empty.
  function bars(scores, pa, p, model) {
    const radii = model && p ? model.radii(p) : [], texts = model && p ? model.texts(p) : [];
    return `${AbilityCard.VS_AVG_KEY}<div class="space-y-2" data-diag-scores>${dimensions().map(([key, label], i) => {
      const v = radii[i] === undefined ? null : radii[i], own = v === null ? 50 : Math.max(0, Math.min(100, v));
      const text = v === null ? '無資料' : String(texts[i] || '').replace(/^(保送|三振) /, '');
      return `<div class="fl-diag-row"><span class="text-xs text-slate-300">${esc(label)}</span>${AbilityCard.vsAvgBarHtml(own, 50, v === null || own === 50 ? '' : own > 50 ? 'is-above' : 'is-below')}<b class="text-xs tabular-nums ${v === null ? 'text-slate-500' : 'text-slate-200'}" data-diag-pr>${esc(text)}</b></div>${/三振/.test(label) ? kParts(p) : ''}`;
    }).join('')}</div>`;
  }
  // PO-383: with no strength or weakness past the rules, the card still says his best and his weakest of the four, from the
  // same positions the bars draw (above 50 = better than the team average).
  function ends(p, model) {
    const radii = model ? model.radii(p) : [], texts = model ? model.texts(p) : [];
    const list = dimensions().map(([, label], i) => ({label, v: radii[i], text: String(texts[i] || '').replace(/^(保送|三振) /, '')})).filter(x => Number.isFinite(x.v)).sort((a, b) => b.v - a.v);
    if (!list.length) return '還沒有打席紀錄。';
    const best = list[0], last = list[list.length - 1], say = x => `${x.label} ${x.text}`;
    if (best === last || best.v === last.v) return `${say(best)}。`;
    return `${best.v > 50 ? '最好的是' : '最接近隊平均的是'}${say(best)}，${last.v < 50 ? '最該加強的是' : '其次要顧的是'}${say(last)}。`;
  }
  // PO-124a (missed until 12/24): under the strikeout row, how the strikeouts came about, as one thin two-part line (WO-47: from the first one, PO-383).
  function kParts(p) {
    const s = p && window.StatsCore && typeof StatsCore.kSplit === 'function' ? StatsCore.kSplit(p.k, p.k_foul, p.k_swing) : null;
    if (!s) return '';
    const foul = Number(p.k_foul) || 0, swing = Number(p.k_swing) || 0, sum = foul + swing;
    if (!sum) return '';
    return `<div class="fl-ksplit" data-diag-ksplit role="img" aria-label="三振裡界外 ${foul} 次、揮空 ${swing} 次"><span style="flex:${foul}"></span><span style="flex:${swing}"></span></div><p class="fl-ksplit-note"><span>界外 ${foul}</span><span>揮空 ${swing}</span></p>`;
  }

  // 總監 12/24 (REVIEW 21): bars under the team line with 「沒有明顯弱點」 and 「維持目前打法」 below them read as a contradiction. With
  // nothing observed the card says why in one line; 優勢, 弱點 and 改善 show only when they have something. The rules are unchanged.
  function card(r, p, wide, model) {
    const nothing = !r.strengths.length && !r.issues.length, plain = r.archetype.label === '均衡發展型'; // WO-47: 「沒有特別偏低的單項」 above a listed weakness was a contradiction
    const plan = r.issues.length ? r.plan : [];
    const list = (items, cls, render) => items.length ? `<ul class="space-y-1.5">${items.map(render).join('')}</ul>` : `<p class="text-[11px] text-slate-500">${cls}</p>`;
    return `<div class="bg-slate-950/90 p-3.5 sm:p-4 rounded-2xl border border-slate-800/80 space-y-3 shadow-lg ${wide ? 'md:col-span-2' : ''}" data-diag-card="${esc(r.name)}">
      <div class="flex items-center gap-3 border-b border-slate-800/80 pb-3">
        <button type="button" class="shrink-0" data-diag-player="${esc(r.name)}" title="開啟 ${esc(r.name)} 的檔案">${renderAvatarElement(r.name, 'w-14 h-14 text-xl ring-2 ring-rose-500/50 shadow-md')}</button>
        <div class="flex-1 min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-black text-white text-sm sm:text-base">#${esc(NAME_TO_JERSEY[r.name] ?? '--')} ${esc(r.name)}</span>
            ${plain ? '' : `<span class="text-[10px] px-2 py-0.5 rounded-full border ${TONES[r.archetype.tone]}" data-diag-archetype>${esc(r.archetype.label)}</span>`}
            <span class="text-[10px] px-1.5 py-0.5 rounded border ${REL_TONES[r.reliability.level]}" title="${esc(r.reliability.note)}">${esc(r.reliability.label)}</span>
          </div>
          <div class="text-[10px] text-slate-400">${p.pa} 打席・擊球型態 ${typedView(p).bip || 0} 球・打擊率 <span class="font-mono">${r3(p.avg)}</span>・整體攻擊 (OPS) <span class="font-mono">${r3(p.ops)}</span>${Number.isFinite(p.ops_plus) ? `・攻擊指數 ${p.ops_plus.toFixed(0)}（隊平均 100）` : ''}</div>
          ${!plain && ARCHETYPE_WHY[r.archetype.label] ? `<div class="text-[10px] text-slate-500" data-diag-archetype-why>${esc(r.archetype.label)}：${ARCHETYPE_WHY[r.archetype.label]}</div>` : ''}
        </div>
      </div>
      ${bars(r.scores, p.pa, p, model)}
      ${r.reliability.level !== 'high' ? `<p class="text-[11px] text-amber-200/80 bg-amber-950/20 border border-amber-900/40 rounded-lg px-2.5 py-1.5">${esc(r.reliability.note)}</p>` : ''}
      ${nothing ? `<p class="text-xs text-slate-300" data-diag-none>${esc(ends(p, model))}</p>` : `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${r.strengths.length ? `<div>
          <div class="text-[11px] font-bold text-emerald-400 mb-1">優勢</div>
          ${list(r.strengths, '暫無明顯突出的項目', s => `<li class="bg-emerald-950/20 border border-emerald-900/30 rounded-lg p-2" data-diag-strength><b class="text-emerald-300 text-[11px] block">${esc(s.title)}</b><span class="text-[11px] text-slate-400">${esc(s.evidence)}</span></li>`)}
        </div>` : ''}
        ${r.issues.length ? `<div>
          <div class="text-[11px] font-bold text-rose-400 mb-1">弱點</div>
          ${list(r.issues, '沒有明顯弱點', s => `<li class="bg-rose-950/20 border border-rose-900/30 rounded-lg p-2" data-diag-issue="${esc(s.key)}"><b class="text-rose-300 text-[11px] block">${esc(s.title)}</b><span class="text-[11px] text-slate-400">${esc(s.evidence)}</span></li>`)}
        </div>` : ''}
      </div>`}
      ${r.insights.length ? `<div>
        <div class="text-[11px] font-bold text-purple-300 mb-1">交叉判讀</div>
        <ul class="space-y-1.5">${r.insights.map(s => `<li class="bg-purple-950/20 border border-purple-900/30 rounded-lg p-2" data-diag-insight><b class="text-purple-200 text-[11px] block">${esc(s.title)}</b><span class="text-[11px] text-slate-400">${esc(s.text)}</span></li>`).join('')}</ul>
      </div>` : ''}
      ${plan.length ? `<div class="border-t border-slate-800/80 pt-2.5">
        <div class="text-[11px] font-bold text-sky-300 mb-1">改善方針（依優先順序）</div>
        <ol class="space-y-1.5">${plan.map((s, i) => `<li class="text-[11px] text-slate-300" data-diag-plan><b class="text-sky-200">${i + 1}. ${esc(s.focus)}</b>：${esc(s.drill)}<span class="block text-[10px] text-sky-300/80 font-mono">目標：${esc(s.target)}</span></li>`).join('')}</ol>
      </div>` : ''}
    </div>`;
  }

  const GUIDE = `<details class="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400" data-diag-guide>
    <summary class="cursor-pointer text-slate-300 font-bold">怎麼讀這份診斷？（指標意義與交叉判讀）</summary>
    <ul class="mt-2 space-y-1.5 leading-relaxed">
      <li><b class="text-slate-200">比較基準</b>：一律與本隊同期比較（慢壘的打擊率、長打率遠高於棒球，套用大聯盟標準會失真）。上方四條長條和雷達同一套刻度：中間的線是隊平均，往右比較好，右邊寫實際數字；打席少的人也畫，旁邊看得到打席數。</li>
      <li><b class="text-slate-200">什麼時候才判讀</b>：三振、保送、長打要滿 ${TRIGGER.pa} 打席；擊球型態還要滿 ${TRIGGER.bip} 球。打席還少時，數字會先往隊平均調整一點（和能力長條的算法一樣），調整後的 95% 範圍整段高於或低於全隊，才列為「觀察」；沒有這種項目時，直接說四項裡最好和最該加強的是哪一項。</li>
      <li><b class="text-slate-200">K%（三振率）</b>：慢壘幾乎每球都能打進場內，三振是最可避免的出局；界外K 多代表兩好球後時機或擊球點問題，而非選球。</li>
      <li><b class="text-slate-200">BB%（保送率）</b>：慢壘保送少，高 BB% 是加分，但低 BB% 本身不是問題。</li>
      <li><b class="text-slate-200">ISO（純長打率）</b>：長打率減打擊率，只看長打；搭配打擊率可分出「碰得到但打不遠」與「打得遠但不穩」。</li>
      <li><b class="text-slate-200">擊球型態</b>：平飛、滾地、高飛、內飛的比例，只做描述。型態是看到結果後才標記的，不拿來估算「應該有幾支安打」。</li>
      <li><b class="text-slate-200">方向</b>：拉打／中間／反方向比例；過度集中會讓守備可以偏站。</li>
      <li><b class="text-slate-200">攻擊指數</b>：自己的整體攻擊 (OPS) ÷ 全隊 OPS × 100，100＝隊平均（有算進他自己）。綜合產值長條用 wOBA 的隊內排名。</li>
      <li><b class="text-slate-200">限制</b>：場記沒有球路、球數、揮棒速度，因此不判斷「追打壞球」或動作細節；改善方針是依結果推定的訓練方向，請搭配教練實際觀察。</li>
    </ul>
  </details>`;

  function renderDiagnostics(agg) {
    const container = document.getElementById('diagnosticsCardsContainer');
    const select = document.getElementById('diagFilterMode');
    if (!container || !select) return;
    const {results} = analyze(agg, null);
    const byName = new Map(agg.players.map(p => [p.name, p]));
    const mode = MODES[select.value] ? select.value : 'single';
    let shown = results.filter(MODES[mode]);
    if (mode !== 'single') shown = shown.sort((a, b) => b.severity - a.severity || byName.get(b.name).pa - byName.get(a.name).pa);
    let guide = document.getElementById('diagnosticsGuide');
    if (!guide) {
      guide = document.createElement('div');
      guide.id = 'diagnosticsGuide';
      guide.innerHTML = GUIDE;
      container.before(guide);
    }
    const model = typeof batterRadarModel === 'function' && window.flRadarScale ? batterRadarModel(agg.players) : null; // eslint-disable-line no-undef
    container.innerHTML = shown.length ? shown.map(r => card(r, byName.get(r.name), mode === 'single', model)).join('')
      : `<p class="text-xs text-slate-500 md:col-span-2 p-4 text-center">${mode === 'single' ? '目前選取的球員在此範圍內沒有打擊紀錄。' : '目前沒有符合此條件的球員。'}</p>`;
  }

  // Replace the original renderer (renderAll and the mode selector both call the global name).
  window.siteHooks.replace('renderDiagnostics', 'player-diagnostics', renderDiagnostics);
  document.getElementById('diagnosticsCardsContainer')?.addEventListener('click', event => {
    const target = event.target.closest('[data-diag-player]');
    if (!target) return;
    selectedPlayerName = target.dataset.diagPlayer;
    renderAll(); // keeps the player selector, profile and this panel in step
    document.getElementById('playerProfileCard')?.scrollIntoView({behavior: 'smooth', block: 'start'});
  });
  try { renderDiagnostics(getAnalysisAgg()); } catch (error) { console.error('[player-diagnostics] init', error); }
})();
