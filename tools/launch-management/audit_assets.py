#!/usr/bin/env python3
"""Inventory from published assets and actual bytes; never writes assets or drafts."""
import argparse, collections, csv, json, struct, subprocess, sys, zlib, xml.etree.ElementTree as ET
from pathlib import Path
from manage import ROOT, MEDIA, load, dump, sha
D='docs/launch-management/art/'
IMAGE={'.png','.jpg','.jpeg','.webp'}; AUDIO={'.wav','.mp3','.ogg','.aac','.m4a','.flac'}; FONT={'.ttf','.otf','.woff','.woff2'}

def png_info(p):
    data=p.read_bytes();assert data[:8]==b'\x89PNG\r\n\x1a\n','bad signature';at=8;dims=None;end=False
    while at+12<=len(data):
        n,=struct.unpack_from('>I',data,at); typ=data[at+4:at+8]; val=data[at+8:at+8+n];assert at+12+n<=len(data),'truncated chunk';assert zlib.crc32(typ+val)&0xffffffff==struct.unpack_from('>I',data,at+8+n)[0],'CRC mismatch'
        if typ==b'IHDR':dims=struct.unpack_from('>II',val);assert all(dims),'zero size'
        at+=12+n
        if typ==b'IEND':end=True;break
    assert dims and end,'missing IHDR/IEND';return dims

def csvout(p,rows,fields=None):
    p.parent.mkdir(parents=True,exist_ok=True)
    with p.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields or list(rows[0]));w.writeheader();w.writerows(rows)

def scan(root):
    aroot=root/'assets';res=aroot/'resources';story=res/'story';cat=load(story/'approved_actor_catalog.json');catalog=load(story/'story_catalog.json');scripts=load(story/'dialogue_scripts.json')['scripts'];offline=load(story/'offline_battle_catalog.json')['scenarios'];registry=load(story/'character_presentations.json');lib=load(root/'tools/story-studio/character_library.json');byid={r['id']:r for r in registry['characters']};libids={x['id'] for x in lib['characters']}
    expected=set(); actual=set()
    for p in aroot.rglob('*'):
        if not p.is_file():continue
        if p.suffix.lower() in MEDIA:actual.add(p.relative_to(root).as_posix())
        if p.suffix=='.meta' and Path(p.stem).suffix.lower() in MEDIA:expected.add(p.relative_to(root).as_posix()[:-5])
    rows=[]; bypath={}; bad=[]
    for key in sorted(expected|actual):
        p=root/key;present=p.is_file();mp=root/(key+'.meta');uid='';meta='missing';dim='';error=''
        if mp.is_file():
            try:uid=load(mp).get('uuid','');meta='present' if uid else 'no_uuid'
            except (ValueError,OSError):meta='invalid'
        if present and p.suffix.lower()=='.png':
            try:dim='x'.join(map(str,png_info(p)))
            except (AssertionError,struct.error,OSError) as e:error=str(e);bad.append(key)
        state='missing_file' if not present else ('invalid_png' if error else ('meta_pending' if meta!='present' else 'present'))
        row={'path':key,'state':state,'meta':meta,'uuid':uid,'bytes':p.stat().st_size if present else 0,'dimensions':dim,'sha256':sha(p) if present else '', 'error':error};rows.append(row);bypath[key]=row
    actors=[]; issues=[]
    def state(rel):return bypath.get('assets/resources/'+rel,{}).get('state','unregistered_or_missing')
    def key_state(k):
        choices=[(k+e,state(k+e)) for e in sorted(IMAGE|AUDIO)]
        hit=[(p,s) for p,s in choices if s!='unregistered_or_missing'];return ';'.join(p+':'+s for p,s in hit) or 'unregistered_or_missing'
    for a in cat['actors']:
        p=res/a['model'];rig=load(p);slots=rig['slots'];motions=rig['animations'];base=p.parent.relative_to(res).as_posix();parts=[base+'/'+s['name']+'.png' for s in slots];good=sum(state(p)=='present' for p in parts);mm=sum((res/(p+'.meta')).is_file() for p in parts);hashok=sha(p)==a['rigSha256'];framesok=True
        for m in a['motions']:
            data=motions.get(m,{});frames=data.get('frames',[])
            if not isinstance(data.get('duration'),(float,int)) or data.get('duration',0)<=0 or len(frames)<2 or any(len(f)!=len(slots)*5 for f in frames):framesok=False
        ok=hashok and set(motions)==set(a['motions']) and len(motions)==16 and len(slots)==a['parts'] and framesok and a['actor'] in byid and a['actor'] in libids and (p.parent/'rig.json.meta').is_file()
        if not ok:issues.append(a['actor']+': rig/registration contract')
        actors.append({'number':a['number'],'actor':a['actor'],'name':a['name'],'rig':a['model'],'sha_matches':hashok,'data_contract':ok,'motions':len(motions),'parts_expected':len(parts),'parts_present':good,'parts_meta':mm,'portrait':state(a['portrait']),'avatar':state(a['avatar']),'static':state(a['static']),'creator_visual':'not_run','missing_parts':';'.join(x for x in parts if state(x)!='present')})
    # Ask the existing ACG/Story Studio contract for exact reference semantics, explicitly use published defaults (no draft).
    js="const c=require('./tools/story-studio/core');const l=require('./tools/story-studio/character_library.json');const p=c.published();console.log(JSON.stringify(c.assetUsage(p.scripts,l).where));"
    usage=json.loads(subprocess.check_output(['node','-e',js],cwd=root,encoding='utf-8'))
    script_ids=set(scripts);refs=[]
    for k,where in sorted(usage.items()):
        direct=[w for w in where if w.split('.',1)[0] in script_ids]
        if direct:refs.append({'key':k,'state':key_state(k),'uses':len(direct),'locations':';'.join(direct)})
    chapters=[];maps=[]
    for p in sorted(res.glob('battle-maps/*/*.tmx')):
        t=ET.parse(p).getroot();dep=[]
        for i in t.findall('.//image')+t.findall('./tileset[@source]'):
            dep.append((p.parent/i.attrib['source']).relative_to(root).as_posix())
            if i.tag=='tileset':
                ts=p.parent/i.attrib['source']
                for image in ET.parse(ts).getroot().findall('.//image'):dep.append((ts.parent/image.attrib['source']).relative_to(root).as_posix())
        hd=p.parent/'background-hd.png';bg=p.parent/'background.png';maps.append({'tmx':p.relative_to(root).as_posix(),'purpose':'lab' if p.parent.name=='v11-lab' else 'mainline','grid':t.attrib['width']+'x'+t.attrib['height'],'tile':t.attrib['tilewidth']+'x'+t.attrib['tileheight'],'background':bypath.get(bg.relative_to(root).as_posix(),{}).get('dimensions','missing'),'hd':bypath.get(hd.relative_to(root).as_posix(),{}).get('dimensions','not_found'),'dependencies':';'.join(dep),'missing_dependencies':';'.join(x for x in dep if not (root/x).is_file()),'visual':'not_run'})
    for book in catalog['books']:
        for ch in book.get('chapters',[]):
            for s in ch.get('sections',[]):
                sid=s['id'];script=scripts.get(s.get('scriptId'),{});ph=script.get('phases',{});lines=sum(len(x) for x in ph.values());events=script.get('combatEvents',[]);scriptrefs=[r['key'] for r in refs if any(w.startswith(str(s.get('scriptId'))+'.') for w in r['locations'].split(';'))];sp=root/'tools/story-studio/scenarios'/f'{sid}.json';scenario=load(sp) if sp.is_file() else {};bg=script.get('background','') or ''
                chapters.append({'book':book['id'],'chapter':ch['id'],'section':sid,'title':s['title'],'script':s.get('scriptId') or '', 'dialogue_lines':lines,'event_lines':sum(len(e.get('lines',[])) for e in events),'script_status':'has_lines' if lines else ('empty_script' if script else 'no_script'),'offline_scenario':offline.get(sid,''),'map':scenario.get('map',''),'background':bg,'background_status':key_state(bg) if bg else 'not_specified','resource_refs':';'.join(scriptrefs),'brief_status':'existing_config_review' if lines else 'await_A04_brief','creator_visual':'not_run'})
    summary={'media_expected_from_meta':len(expected),'media_actual':len(actual),'media_missing':len(expected-actual),'media_without_meta':len(actual-expected),'media_by_kind':dict(collections.Counter(Path(p).suffix.lower() for p in actual)),'png_invalid':bad,'actors':len(actors),'motions':sum(a['motions'] for a in actors),'rig_contract_pass':sum(a['data_contract'] for a in actors),'parts_expected':sum(a['parts_expected'] for a in actors),'parts_present':sum(a['parts_present'] for a in actors),'parts_meta':sum(a['parts_meta'] for a in actors),'mainline_sections':len(chapters),'script_bound':sum(bool(a['script']) for a in chapters),'nonempty_scripts':sum(a['script_status']=='has_lines' for a in chapters),'compiled_offline':sum(bool(a['offline_scenario']) for a in chapters),'direct_story_refs':len(refs),'direct_story_missing_refs':[a for a in refs if ':present' not in a['state']],'issues':issues,'visual_status':'not_run','scope':'assets actual files + media sidecars; published story and approved actor directory; excludes drafts, caches, candidate art and license proof outside supplied materials'}
    return summary,rows,actors,refs,chapters,maps

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--out',type=Path,help='Write report to explicit directory; default stdout only');p.add_argument('--require-complete',action='store_true',help='Fail if files missing, metadata incomplete, references or rig contract invalid (not a visual gate)');a=p.parse_args();s,media,actors,refs,chapters,maps=scan(a.root.resolve());print(json.dumps(s,ensure_ascii=False,indent=2));
    if a.out:
        dump(a.out/'summary.json',s)
        for n,r in [('media_inventory',media),('approved_actors',actors),('story_references',refs),('mainline_sections',chapters),('maps',maps)]:csvout(a.out/(n+'.csv'),r)
    return int(bool(s['issues'] or s['png_invalid'] or (a.require_complete and (s['media_missing'] or s['media_without_meta'] or s['direct_story_missing_refs'] or any(r['state']!='present' for r in media) or s['parts_present']!=s['parts_expected'] or any(r[k]!='present' for r in actors for k in ('portrait','avatar','static')) or any(r['missing_dependencies'] for r in maps)))))
if __name__=='__main__':sys.exit(main())
