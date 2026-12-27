#!/usr/bin/env python3
"""Published mainline inventory, no writes to game data, no implied content approval."""
import argparse
import csv
import json
import re
import sys
from pathlib import Path
from manage import ROOT, load, dump, sha

STORY = 'assets/resources/story/'
PACK = 'assets/resources/v11packs/story-battles.json'
SOURCES = 'tools/story-studio/scenarios/'
LEGACY = 'tests/run-story-s34-battle.js'
PHASES = ('scene', 'preBattle', 'inBattle', 'postBattle')
SIDE_NODE_ID = re.compile(r'side\.[a-z0-9]+(?:-[a-z0-9]+)*\.[1-9]\d*')
LINE_ID = re.compile(r'line\.[a-z0-9]+(?:-[a-z0-9]+)*')


def event_index(events):
    return {e['id']: e for e in events}


def inspect_storylines(catalog, scripts, offline, compiled, root, source_paths):
    """Side-storyline inventory: same row semantics as sections, independent node ID rule."""
    lines_out, rows, errors = [], [], []
    authored = catalog.get('storylines')
    if authored is None:
        authored = []
    if not isinstance(authored, list):
        return {'summary': {'lines': 0, 'nodes': 0, 'battle': 0, 'dialogue': 0, 'errors': 1}, 'lines': [], 'nodes': [], 'errors': ['storylines: invalid list']}
    for line in authored:
        if not isinstance(line, dict):
            errors.append('storylines: invalid line entry'); continue
        lid = line.get('id', '')
        if not isinstance(lid, str) or not LINE_ID.fullmatch(lid):
            errors.append(f'{lid}: invalid line ID'); continue
        prefix = lid[5:]
        out = {'id': lid, 'title': line.get('title'), 'contentReady': line.get('contentReady', True), 'unlockConditions': line.get('unlockConditions', []), 'chapters': []}
        chapters = line.get('chapters') if isinstance(line.get('chapters'), list) else []
        ordered = [c for _, c in sorted(enumerate(chapters), key=lambda x: (x[1].get('index') if isinstance(x[1], dict) and isinstance(x[1].get('index'), int) else 0, x[0])) if isinstance(c, dict)]
        prev = None
        for chapter in ordered:
            ch_out = {'id': chapter.get('id'), 'index': chapter.get('index'), 'title': chapter.get('title'), 'sections': []}
            for n in chapter.get('sections') or []:
                if not isinstance(n, dict):
                    continue
                sid = n.get('id', '')
                if not isinstance(sid, str) or not SIDE_NODE_ID.fullmatch(sid):
                    errors.append(f'{sid}: invalid side node ID'); continue
                if sid.rsplit('.', 1)[0] != 'side.' + prefix:
                    errors.append(f'{sid}: side node ID does not match line {lid}'); continue
                unlock = n.get('unlockConditions', [])
                expected = [] if prev is None else [{'kind': 'sideQuestCompleted', 'id': prev}]
                if unlock != expected:
                    errors.append(f'{sid}: side sections must unlock in line order')
                prev = sid
                kind = n.get('completionKind', 'battle')
                if kind not in ('battle', 'dialogue'):
                    errors.append(f'{sid}: invalid completionKind')
                script_id = n.get('scriptId')
                script = scripts.get(script_id, {})
                if script_id and script_id not in scripts:
                    errors.append(f'{sid}: missing script {script_id}')
                phases = script.get('phases', {})
                phase_lines = [x for v in phases.values() if isinstance(v, list) for x in v]
                presentations = script.get('combatEvents', [])
                pi = event_index(presentations)
                if len(pi) != len(presentations):
                    errors.append(f'{sid}: duplicate presentation ID')
                all_lines = phase_lines + [x for e in presentations for x in e.get('lines', [])]
                cast = sorted({c['characterId'] for line in all_lines for c in line.get('cast', []) if c.get('characterId')})
                speakers = sorted({l['speaker'] for l in all_lines if l.get('speaker')})
                srcpath = SOURCES + sid + '.json'
                source = load(root / srcpath) if (root / srcpath).is_file() else {}
                if source:
                    source_paths.append(srcpath)
                scenario_id = offline.get(sid)
                scenario = compiled.get(scenario_id, {})
                if scenario_id and not scenario:
                    errors.append(f'{sid}: offline scenario not in compiled pack')
                if scenario_id and (source.get('scenarioId') != scenario_id or source.get('nodeId') != sid):
                    errors.append(f'{sid}: source/registration mismatch')
                if scenario_id and not source:
                    errors.append(f'{sid}: compiled scenario lacks source')
                if kind == 'battle' and script_id and not source:
                    errors.append(f'{sid}: battle node lacks scenario source')
                if kind == 'dialogue':
                    if scenario_id:
                        errors.append(f'{sid}: dialogue node must not be registered offline')
                    if not script_id or not phases.get('scene'):
                        errors.append(f'{sid}: dialogue node needs bound scene script')
                map_key = source.get('map')
                if map_key:
                    map_path = 'assets/resources/' + map_key
                    if not (root / map_path).is_file():
                        errors.append(f'{sid}: map missing')
                    else:
                        source_paths.append(map_path)
                source_events = source.get('events', [])
                compiled_events = scenario.get('storyRules', {}).get('events', [])
                se, ce = event_index(source_events), event_index(compiled_events)
                if scenario_id:
                    if len(se) != len(source_events) or len(ce) != len(compiled_events):
                        errors.append(f'{sid}: duplicate battle event ID')
                    if set(se) != set(ce):
                        errors.append(f'{sid}: source/compiled event IDs differ')
                text_count = sum(bool(str(x.get('text') or '').strip()) for x in all_lines)
                row = {'line': lid, 'chapter': chapter.get('id'), 'section': sid, 'title': n.get('title'), 'completionKind': kind, 'prerequisites': [x.get('id') for x in unlock if isinstance(x, dict) and x.get('kind') == 'sideQuestCompleted'] if isinstance(unlock, list) else [], 'unlockConditions': unlock, 'scriptId': script_id, 'textStatus': 'has_text' if text_count else ('empty_script' if script_id else 'unbound'), 'phaseLines': {k: len(phases.get(k) or []) if isinstance(phases.get(k), list) else 0 for k in PHASES}, 'eventLines': sum(len(e.get('lines', [])) for e in presentations), 'speakers': speakers, 'castIds': cast, 'background': script.get('background'), 'scenarioId': scenario_id, 'registeredOffline': bool(scenario_id), 'map': map_key, 'grid': [scenario.get('width'), scenario.get('height')] if scenario else None, 'eventIds': list(se), 'unboundPresentationIds': sorted(set(pi) - {e.get('presentationId') for e in source_events}), 'victory': source.get('victory', []), 'defeat': source.get('defeat', []), 'maxRounds': source.get('maxRounds'), 'accountExperience': n.get('accountExperience'), 'globalOnFirstClear': n.get('globalOnFirstClear'), 'contentReady': out['contentReady'], 'approvedForRelease': False, 'onlineAcceptance': 'not_run', 'visualAcceptance': 'not_run'}
                ch_out['sections'].append(row); rows.append(row)
            out['chapters'].append(ch_out)
        lines_out.append(out)
    summary = {'lines': len(lines_out), 'nodes': len(rows), 'battle': sum(r['completionKind'] == 'battle' for r in rows), 'dialogue': sum(r['completionKind'] == 'dialogue' for r in rows), 'errors': len(errors)}
    return {'summary': summary, 'lines': lines_out, 'nodes': rows, 'errors': errors}


def inspect(root):
    catalog = load(root / (STORY + 'story_catalog.json'))
    scripts = load(root / (STORY + 'dialogue_scripts.json'))['scripts']
    offline = load(root / (STORY + 'offline_battle_catalog.json'))['scenarios']
    pack = load(root / PACK)
    compiled = event_index(pack['scenarios'])
    nodes = [(b['id'], c['id'], n) for b in catalog['books'] for c in b['chapters'] for n in c['sections']]
    ids = [n['id'] for _, _, n in nodes]
    errors = []
    if len(ids) != len(set(ids)):
        errors.append('duplicate section ID')
    seen = set()
    rows, events = [], []
    source_paths = [STORY + f for f in ('story_catalog.json', 'dialogue_scripts.json', 'offline_battle_catalog.json')] + [PACK, LEGACY]
    for book, chapter, n in nodes:
        sid = n['id']
        if not re.fullmatch(r'\d+-\d+', sid):
            errors.append(f'{sid}: invalid section ID'); continue
        unlock = n.get('unlockConditions', [])
        prereqs = [x['id'] for x in unlock if x.get('kind') == 'storyCompleted']
        if any(x not in seen for x in prereqs):
            errors.append(f'{sid}: missing/forward story prerequisite')
        if catalog.get('mainlineUnlockPolicy') == 'LINEAR' and seen and ids[ids.index(sid)-1] not in prereqs:
            errors.append(f'{sid}: previous section not a prerequisite')
        seen.add(sid)
        script_id = n.get('scriptId')
        script = scripts.get(script_id, {})
        if script_id and script_id not in scripts:
            errors.append(f'{sid}: missing script {script_id}')
        phases = script.get('phases', {})
        lines = [x for v in phases.values() for x in v]
        presentations = script.get('combatEvents', [])
        pi = event_index(presentations)
        if len(pi) != len(presentations):
            errors.append(f'{sid}: duplicate presentation ID')
        all_lines = lines + [x for e in presentations for x in e.get('lines', [])]
        cast = sorted({c['characterId'] for line in all_lines for c in line.get('cast', []) if c.get('characterId')})
        speakers = sorted({l['speaker'] for l in all_lines if l.get('speaker')})
        srcpath = SOURCES + sid + '.json'
        source = load(root / srcpath) if (root / srcpath).is_file() else {}
        if source:
            source_paths.append(srcpath)
        scenario_id = offline.get(sid)
        scenario = compiled.get(scenario_id, {})
        if scenario_id and not scenario:
            errors.append(f'{sid}: offline scenario not in compiled pack')
        if source and (source.get('scenarioId') != scenario_id or source.get('nodeId') != sid):
            errors.append(f'{sid}: source/registration mismatch')
        if scenario_id and not source:
            errors.append(f'{sid}: compiled scenario lacks source')
        map_key = source.get('map')
        if map_key:
            map_path = 'assets/resources/' + map_key
            if not (root / map_path).is_file():
                errors.append(f'{sid}: map missing')
            else:
                source_paths.append(map_path)
        source_events = source.get('events', [])
        compiled_events = scenario.get('storyRules', {}).get('events', [])
        se, ce = event_index(source_events), event_index(compiled_events)
        if len(se) != len(source_events) or len(ce) != len(compiled_events):
            errors.append(f'{sid}: duplicate battle event ID')
        if set(se) != set(ce):
            errors.append(f'{sid}: source/compiled event IDs differ')
        for eid in sorted(set(se) | set(ce)):
            e = se.get(eid, ce.get(eid, {})); pid = e.get('presentationId')
            if eid in se and eid in ce and any(se[eid].get(k) != ce[eid].get(k) for k in ('when','presentationId')):
                errors.append(f'{sid}: event {eid} trigger/presentation differs')
            if pid and pid not in pi:
                errors.append(f'{sid}: event {eid} missing presentation {pid}')
            events.append({'section': sid, 'event': eid, 'trigger': e.get('when'), 'presentation': pid, 'presentationText': [l.get('text','') for l in pi.get(pid, {}).get('lines', [])], 'presentInSource': eid in se, 'presentInPack': eid in ce, 'runtimeReachability': 'not_proven'})
        text_count = sum(bool(str(x.get('text') or '').strip()) for x in all_lines)
        rows.append({'book': book, 'chapter': chapter, 'section': sid, 'title': n['title'], 'prerequisites': prereqs, 'unlockConditions': unlock, 'scriptId': script_id, 'textStatus': 'has_text' if text_count else ('empty_script' if script_id else 'unbound'), 'phaseLines': {k: len(phases.get(k, [])) for k in PHASES}, 'eventLines': sum(len(e.get('lines', [])) for e in presentations), 'speakers': speakers, 'castIds': cast, 'background': script.get('background'), 'scenarioId': scenario_id, 'map': map_key, 'grid': [scenario.get('width'), scenario.get('height')] if scenario else None, 'eventIds': list(se), 'unboundPresentationIds': sorted(set(pi)-{e.get('presentationId') for e in source_events}), 'victory': source.get('victory', []), 'defeat': source.get('defeat', []), 'maxRounds': source.get('maxRounds'), 'turnModeConfigured': source.get('turnMode'), 'accountExperience': n.get('accountExperience'), 'globalOnFirstClear': n.get('globalOnFirstClear'), 'productionStatus': 'existing_review' if text_count else 'await_brief', 'approvedForRelease': False, 'onlineAcceptance': 'not_run', 'visualAcceptance': 'not_run'})
    authored = catalog.get('storylines') if isinstance(catalog.get('storylines'), list) else []
    side_ids = {s.get('id') for l in authored if isinstance(l, dict) for c in (l.get('chapters') if isinstance(l.get('chapters'), list) else []) if isinstance(c, dict) for s in (c.get('sections') if isinstance(c.get('sections'), list) else []) if isinstance(s, dict)}
    for sid in sorted(set(offline)-set(ids)-side_ids):
        errors.append(f'{sid}: orphan offline registration')
    storylines = inspect_storylines(catalog, scripts, offline, compiled, root, source_paths)
    errors.extend(storylines.pop('errors'))
    legacy_expected = sorted(set(re.findall(r"presented\.includes\(['\"]([^'\"]+)['\"]\)", (root / LEGACY).read_text(encoding='utf-8'))))
    current = {e['event'] for e in events if e['section']=='0-2'}
    missing = sorted(set(legacy_expected)-current)
    return {'schemaVersion': 1, 'scope': 'published configuration only; no drafts, no production approval; section text and scenario registration are not playability', 'sourceHashes': {p: sha(root/p) for p in sorted(set(source_paths))}, 'summary': {'sections': len(rows), 'withText': sum(r['textStatus']=='has_text' for r in rows), 'emptyScript': sum(r['textStatus']=='empty_script' for r in rows), 'unbound': sum(r['textStatus']=='unbound' for r in rows), 'registeredOffline': sum(bool(r['scenarioId']) for r in rows), 'approvedForRelease': 0}, 'sections': rows, 'events': events, 'storylines': storylines, 'base03': {'test': LEGACY, 'expectedIds': legacy_expected, 'missingCurrentIds': missing, 'decision': 'await_producer' if missing else 'no_missing_ids_only', 'note': 'Presence is not reachability. Do not change legacy test or event source without approved intent.'}, 'structuralErrors': errors}


def write_reports(out, report):
    out.mkdir(parents=True, exist_ok=True)
    dump(out/'inventory.json', report)
    rows=report['sections']
    fields=['book','chapter','section','title','prerequisites','textStatus','phaseLines','eventLines','speakers','castIds','scenarioId','map','grid','eventIds','accountExperience','productionStatus','onlineAcceptance','visualAcceptance','approvedForRelease']
    with (out/'sections.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader()
        for r in rows:
            w.writerow({k:json.dumps(r[k],ensure_ascii=False,separators=(',',':')) if isinstance(r[k],(dict,list,bool)) else r[k] for k in fields})
    srows=report.get('storylines',{}).get('nodes',[])
    sfields=['line','chapter','section','title','completionKind','prerequisites','textStatus','phaseLines','eventLines','speakers','castIds','scenarioId','registeredOffline','map','grid','eventIds','contentReady','approvedForRelease','onlineAcceptance','visualAcceptance']
    with (out/'storylines.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=sfields);w.writeheader()
        for r in srows:
            w.writerow({k:json.dumps(r.get(k),ensure_ascii=False,separators=(',',':')) if isinstance(r.get(k),(dict,list,bool)) else r.get(k) for k in sfields})


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--out',type=Path,help='explicit report directory (outside assets)');p.add_argument('--strict',action='store_true',help='also fail for unresolved legacy event IDs; not a release gate');a=p.parse_args()
    r=inspect(a.root.resolve())
    if a.out:
        if (a.root.resolve()/'assets') in (a.out.resolve(), *a.out.resolve().parents):
            p.error('report cannot be written under assets')
        write_reports(a.out,r)
    print(json.dumps({k:r[k] for k in ('summary','base03','structuralErrors')},ensure_ascii=False,indent=2))
    return int(bool(r['structuralErrors'] or (a.strict and r['base03']['missingCurrentIds'])))

if __name__=='__main__':
    sys.exit(main())
