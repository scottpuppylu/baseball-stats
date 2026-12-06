"""Build the fixed, anonymised statistics snapshot used by the statistics tests (WO-22 / R27).

Reads the data branch READ-ONLY with `git show <commit>:data/<file>` (OD-20): it never checks out,
writes or pushes the data branch. Player names, opponents, pitcher names and free-text play
descriptions are replaced by stable codes (P01, P02, ... / OPP01 ...), so the snapshot holds no
personal names. The name-to-code map is never written anywhere.

Usage (from the repo root):
    python -I -X utf8 scripts/make-stats-snapshot.py <data-commit> tests/fixtures/stats-snapshot

Codes are assigned in order of each player's first appearance in data/logs.json sorted by
(date, id), then any remaining names in Unicode order, so re-running on the same commit gives
byte-identical output.
"""
import json
import os
import re
import subprocess
import sys

FILES = ['games', 'logs', 'defense']
TAG_WHITELIST = {'系壘例行賽', '練球', '總統盃', '聯賽', '友誼賽', '盃賽'}


def git_show(commit, path):
    out = subprocess.run(['git', 'show', f'{commit}:{path}'], capture_output=True, check=True)
    return json.loads(out.stdout.decode('utf8'))


def collect_names(games, logs, defense):
    names = set()
    for row in logs:
        names.add(row['name'])
    for g in games:
        for key in ('lineup', 'startingLineup'):
            names.update(n for n in g.get(key) or [] if n)
        if g.get('pitcherName'):
            names.add(g['pitcherName'])
        for s in g.get('substitutions') or []:
            names.update(n for n in (s.get('outPlayer'), s.get('inPlayer')) if n)
        for c in g.get('positionChanges') or []:
            for k, v in c.items():
                if isinstance(v, str) and k.lower().endswith(('player', 'name')):
                    names.add(v)
        for inn in g.get('innings') or []:
            for pa in inn.get('plateAppearances') or []:
                if pa.get('batterName'):
                    names.add(pa['batterName'])
            for ev in inn.get('defensiveEvents') or []:
                if ev.get('pitcher'):
                    names.add(ev['pitcher'])
    for v in defense.values():
        names.update(n for n in v if n)
    names.discard('')
    return names


def main():
    commit, out_dir = sys.argv[1], sys.argv[2]
    full = subprocess.run(['git', 'rev-parse', commit], capture_output=True, check=True, text=True).stdout.strip()
    date = subprocess.run(['git', 'show', '-s', '--format=%cI', full], capture_output=True, check=True, text=True).stdout.strip()
    data = {f: git_show(full, f'data/{f}.json') for f in FILES}
    games, logs, defense = data['games'], data['logs'], data['defense']
    names = collect_names(games, logs, defense)
    order = []
    for row in sorted(logs, key=lambda r: (r.get('date', ''), r.get('id', ''))):
        if row['name'] not in order:
            order.append(row['name'])
    order += sorted(n for n in names if n not in order)
    code = {n: f'P{i + 1:02d}' for i, n in enumerate(order)}
    opponents = sorted({g.get('opponent', '') for g in games} - {''})
    opp_code = {n: f'OPP{i + 1:02d}' for i, n in enumerate(opponents)}
    odd_tags = sorted({g.get('tag', '') for g in games} - TAG_WHITELIST - {''})
    tag_code = {n: f'TAG{i + 1:02d}' for i, n in enumerate(odd_tags)}
    # Every original string (player, opponent, odd tag) is replaced wherever it appears, including inside
    # free text such as a log row's "tag: home vs opponent". Longest first so a name inside another is replaced whole.
    every = {**code, **opp_code, **tag_code}
    pattern = re.compile('|'.join(re.escape(n) for n in sorted(every, key=len, reverse=True))) if every else None

    def scrub(value, key=None):
        if isinstance(value, dict):
            return {scrub(k): scrub(v, k) for k, v in value.items()}
        if isinstance(value, list):
            return [scrub(v, key) for v in value]
        if isinstance(value, str):
            if value in every:
                return every[value]
            return pattern.sub(lambda m: every[m.group(0)], value) if pattern else value
        return value

    clean = {f: scrub(data[f]) for f in FILES}
    # The hard-coded "include/exclude this player" toggle in app-stats.js (R33): record its code, not the name.
    toggle = None
    src = open('app-stats.js', encoding='utf8').read()
    m = re.search(r"l\.name !== '([^']+)'", src)
    if m and m.group(1) in code:
        toggle = code[m.group(1)]
    texts = {f: json.dumps(clean[f], ensure_ascii=False, indent=1) + '\n' for f in FILES}
    text_all = ''.join(texts.values())
    leaks = [n for n in names | set(opponents) | set(odd_tags) if n in text_all]
    if leaks:
        raise SystemExit(f'snapshot still contains {len(leaks)} original names; nothing written')
    # Official roster (the app's isOfficialTeamPlayer): DEFAULT_JERSEY_MAP values plus names with a 'reg_' log row.
    # Only the map literal is regex-extracted from index.html; nothing else in that file is read or printed.
    official = set()
    html = open('index.html', encoding='utf8').read()
    jm = re.search(r'DEFAULT_JERSEY_MAP\s*=\s*(\{[^}]*\})', html)
    del html
    if jm:
        official.update(re.findall(r":\s*['\"]([^'\"]+)['\"]", jm.group(1)))
    official.update(r['name'] for r in logs if str(r.get('id', '')).startswith('reg_'))
    official_codes = sorted(code[n] for n in official if n in code)
    os.makedirs(out_dir, exist_ok=True)
    for f in FILES:
        with open(os.path.join(out_dir, f'{f}.json'), 'w', encoding='utf8', newline='\n') as fh:
            fh.write(texts[f])
    meta = {
        'source': 'origin/data (read-only via git show)',
        'dataCommit': full,
        'dataCommitDate': date,
        'files': [f'data/{f}.json' for f in FILES],
        'games': len(games),
        'logRows': len(logs),
        'players': len(code),
        'anonymised': 'player/pitcher names -> Pnn, opponents -> OPPnn, non-generic tags -> TAGnn; map not stored',
        'excludeToggleCode': toggle,
        'officialCodes': official_codes,
    }
    with open(os.path.join(out_dir, 'meta.json'), 'w', encoding='utf8', newline='\n') as fh:
        fh.write(json.dumps(meta, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == '__main__':
    main()
