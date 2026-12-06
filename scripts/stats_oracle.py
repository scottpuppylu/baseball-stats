"""Independent reference implementation of the standard batting rates (WO-22 rev 3, G48 layer 5).

Reads the anonymised snapshot (tests/fixtures/stats-snapshot) and recomputes, per player code, the
rates the page shows, written from the definitions rather than from the page's JavaScript:

  PA      plate appearances; a runner out (RUNNER_OUT, OUT, isRunnerOut, playId play_runner_*) is not one
  AB      PA - BB - SF
  AVG     H / AB                     OBP  (H + BB) / (AB + BB + SF)
  SLG     TB / AB                    OPS  OBP + SLG          ISO  SLG - AVG
  wOBA    (0.69 BB + 0.89 1B + 1.27 2B + 1.62 3B + 2.10 HR) / PA   (the site's weights)
  BABIP   (H - HR) / (AB - K - HR + SF)
  K%      K / PA                     BB%  BB / PA
  outs    outs charged to the batter on scorebook plays (E 0, DP 2, FC as recorded)

A zero denominator gives None. A manual row that kept only an H total (no hit types) makes SLG, OPS, ISO
and wOBA not computable for that player (G95); its hits are not guessed as singles. A row with long hits
but no singles field has singles = H - 2B - 3B - HR (R67). Guests (not in meta.officialCodes) are left out.

Usage: python -I -X utf8 scripts/stats_oracle.py [snapshot_dir] [out.json]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SNAP = os.path.join(HERE, '..', 'tests', 'fixtures', 'stats-snapshot')
WEIGHTS = {'bb': 0.69, 'h1': 0.89, 'h2': 1.27, 'h3': 1.62, 'hr': 2.10}
OUT_RESULTS = {'K', '界外K', 'K_FOUL', 'GO', 'FO', 'LO', 'PO', 'SF', 'DP', 'FC'}
SIMULATED = {'game_20260315_mech', 'demo_game_1'}


def load(d, name):
    with open(os.path.join(d, name + '.json'), encoding='utf-8') as f:
        return json.load(f)


def is_number(v):
    if isinstance(v, bool) or v is None or v == '':
        return False
    try:
        float(v)
        return True
    except (TypeError, ValueError):
        return False


def num(v):
    return max(0.0, float(v)) if is_number(v) else 0.0


def is_runner_out(pa):
    # WO-23 item 11: a runner-out play recorded with a play_runner_ id is not a plate appearance either.
    return (pa.get('result') in ('RUNNER_OUT', 'OUT') or pa.get('isRunnerOut') is True
            or str(pa.get('playId') or '').startswith('play_runner_'))


def batter_outs(pa):
    if is_runner_out(pa) or pa.get('result') not in OUT_RESULTS:
        return 0
    added = pa.get('outsAdded')
    if is_number(added) and float(added) >= 0:
        return min(3, int(float(added)))
    return {'DP': 2, 'FC': 0}.get(pa['result'], 1)


def blank():
    return {'pa': 0, 'bb': 0, 'sf': 0, 'k': 0, 'h': 0, 'h1': 0, 'h2': 0, 'h3': 0, 'hr': 0,
            'outs': 0, 'outsKnown': True, 'typesKnown': True}


def div(a, b):
    return None if b is None or b <= 0 or a is None else a / b


def main():
    snap = sys.argv[1] if len(sys.argv) > 1 else SNAP
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(snap, 'oracle.json')
    games, logs, meta = load(snap, 'games'), load(snap, 'logs'), load(snap, 'meta')
    official = set(meta['officialCodes'])
    players = {}

    def get(code):
        return players.setdefault(code, blank())

    # Scorebook games: one count per plate appearance.
    for g in games:
        if not g or g.get('excludedFromLogs') or g.get('id') in SIMULATED:
            continue
        for inn in g.get('innings') or []:
            for pa in inn.get('plateAppearances') or []:
                code = pa.get('batterName')
                if code not in official or is_runner_out(pa):
                    continue
                p = get(code)
                r = pa.get('result')
                p['pa'] += 1
                p['outs'] += batter_outs(pa)
                if r == 'BB':
                    p['bb'] += 1
                elif r == 'SF':
                    p['sf'] += 1
                elif r in ('K', '界外K', 'K_FOUL'):
                    p['k'] += 1
                elif r in ('1H', '2H', '3H', 'HR'):
                    key = {'1H': 'h1', '2H': 'h2', '3H': 'h3', 'HR': 'hr'}[r]
                    p[key] += 1
                    p['h'] += 1

    # Manual and legacy rows (no scorebook plays): season totals typed by hand.
    for row in logs:
        rid = str(row.get('id') or '')
        if not rid or rid.startswith('log_game_') or rid.startswith('log_auto_'):
            continue
        code = row.get('name')
        if code not in official or not num(row.get('pa')) > 0:
            continue
        p = get(code)
        h = num(row.get('h'))
        h2, h3, hr = num(row.get('h2')), num(row.get('h3')), num(row.get('hr'))
        has_part = any(is_number(row.get(k)) for k in ('h1', 'h2', 'h3', 'hr'))
        if is_number(row.get('h1')):
            h1 = num(row.get('h1'))
        elif has_part:
            h1 = max(0.0, h - h2 - h3 - hr)
        else:
            h1 = 0.0
        parts = h1 + h2 + h3 + hr
        if parts < h:
            p['typesKnown'] = False
        p['pa'] += num(row.get('pa'))
        p['bb'] += num(row.get('bb'))
        p['sf'] += num(row.get('sf'))
        p['k'] += num(row.get('k'))
        p['h'] += max(h, parts)
        p['h1'] += h1
        p['h2'] += h2
        p['h3'] += h3
        p['hr'] += hr
        p['outsKnown'] = False  # a typed total has no plays, so its outs cannot be confirmed

    result = {}
    for code in sorted(players):
        p = players[code]
        ab = max(0.0, p['pa'] - p['bb'] - p['sf'])
        tb = p['h1'] + 2 * p['h2'] + 3 * p['h3'] + 4 * p['hr']
        known = p['typesKnown']
        avg = div(p['h'], ab)
        obp = div(p['h'] + p['bb'], ab + p['bb'] + p['sf'])
        slg = div(tb, ab) if known else None
        ops = obp + slg if obp is not None and slg is not None else None
        iso = slg - avg if slg is not None and avg is not None else None
        woba = div(WEIGHTS['bb'] * p['bb'] + WEIGHTS['h1'] * p['h1'] + WEIGHTS['h2'] * p['h2']
                   + WEIGHTS['h3'] * p['h3'] + WEIGHTS['hr'] * p['hr'], p['pa']) if known else None
        result[code] = {
            'pa': p['pa'], 'ab': ab, 'h': p['h'], 'bb': p['bb'], 'sf': p['sf'], 'k': p['k'],
            'h1': p['h1'], 'h2': p['h2'], 'h3': p['h3'], 'hr': p['hr'], 'typesKnown': known,
            'scorebookOuts': p['outs'], 'outsConfirmedOnly': p['outsKnown'],
            'avg': avg, 'obp': obp, 'slg': slg, 'ops': ops, 'iso': iso, 'woba': woba,
            'babip': div(p['h'] - p['hr'], ab - p['k'] - p['hr'] + p['sf']),
            'k_pct': div(p['k'], p['pa']), 'bb_pct': div(p['bb'], p['pa']),
        }
    leak = [c for c in result if c not in official]
    if leak:
        raise SystemExit('oracle: non-roster code in output')
    with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump({'source': 'scripts/stats_oracle.py', 'snapshot': meta.get('dataCommit'), 'players': result},
                  f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write('\n')
    print(f'oracle: {len(result)} players -> {os.path.relpath(out_path)}')


if __name__ == '__main__':
    main()
