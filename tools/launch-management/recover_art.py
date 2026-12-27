#!/usr/bin/env python3
"""Export exact historical PNG matches and separate unverified cache candidates.
Never writes to assets, changes UUIDs, or treats a cache UUID as byte-level proof.
"""
import argparse, ast, csv, hashlib, json, re, struct, zipfile, zlib
from pathlib import Path, PurePosixPath
from manage import ROOT, normalized


def digest(data): return hashlib.sha256(data).hexdigest()


def png_size(data):
    if data[:8] != b'\x89PNG\r\n\x1a\n': raise ValueError('PNG signature')
    at=8; dims=None; idat=False
    while at+12 <= len(data):
        n,=struct.unpack_from('>I',data,at); end=at+12+n
        if end>len(data): raise ValueError('truncated PNG chunk')
        typ=data[at+4:at+8]; val=data[at+8:at+8+n]
        if zlib.crc32(typ+val)&0xffffffff != struct.unpack_from('>I',data,at+8+n)[0]: raise ValueError('PNG CRC')
        if typ==b'IHDR':
            if at!=8 or n!=13: raise ValueError('PNG IHDR')
            dims=struct.unpack_from('>II',val)
            if not all(dims): raise ValueError('PNG dimensions')
        if typ==b'IDAT': idat=True
        if typ==b'IEND':
            if n or end!=len(data) or not dims or not idat: raise ValueError('PNG IEND')
            return dims
        at=end
    raise ValueError('PNG incomplete')


def historical(root):
    # Parse only literal manifest data; do not execute legacy scripts.
    tree=ast.parse((root/'DEV1220_check_resources.py').read_text(encoding='utf-8-sig'))
    raw=next(ast.literal_eval(x.value) for x in tree.body if isinstance(x,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='MANIFEST' for t in x.targets))
    expected={normalized(k):(v[0],(v[1],v[2])) for k,v in raw.items() if k.endswith('.png')}
    reg=json.loads((root/'tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json').read_text(encoding='utf-8'))
    cat=json.loads((root/'assets/resources/story/approved_actor_catalog.json').read_text(encoding='utf-8'))
    approved={a['actor']:a for a in cat['actors']}
    if len(approved)!=28 or set(approved)!={a['actor'] for a in reg['actors']}: raise ValueError('approved actor set mismatch')
    for row in reg['actors']:
        actor=approved[row['actor']]
        if row['model']!=actor['model'] or row['files'][row['model']]!=actor['rigSha256'] or digest((root/'assets/resources'/actor['model']).read_bytes())!=actor['rigSha256']:
            raise ValueError('approved rig mismatch: '+row['actor'])
        for k,h in row['files'].items():
            if not k.endswith('.png'):continue
            p=normalized('assets/resources/'+k)
            if p in expected and expected[p][0]!=h: raise ValueError('historical actor PNG conflict: '+p)
            if p not in expected: expected[p]=(h,None)
    return expected


def meta_identity(path):
    raw=path.read_bytes(); m=json.loads(raw); frames=[x for x in m.get('subMetas',{}).values() if x.get('importer')=='sprite-frame' and x.get('uuid') and x.get('imported') is not False]
    if m.get('imported') is False or not isinstance(m.get('uuid'),str) or len(frames)!=1: raise ValueError('invalid sprite metadata')
    u=frames[0].get('userData',{}); dims=(u.get('rawWidth'),u.get('rawHeight'))
    if not all(type(v) is int and v>0 for v in dims): raise ValueError('metadata dimensions')
    return m['uuid'],dims,digest(raw)


def scan(root,backup,expected):
    entries={}; by_hash={}; by_uuid={}
    with zipfile.ZipFile(backup) as z:
        for info in sorted(z.infolist(),key=lambda x:x.filename):
            # Only canonical Creator cache PNG entries; never extract arbitrary paths.
            if not re.fullmatch(r'library/[0-9a-f]{2}/[0-9a-f-]{36}\.png',info.filename):continue
            if info.filename in entries:raise ValueError('duplicate cache entry')
            data=z.read(info); h=digest(data); entries[info.filename]=(data,h)
            by_hash.setdefault(h,[]).append(info.filename);by_uuid.setdefault(PurePosixPath(info.filename).stem,[]).append(info.filename)
    rows=[]; verified={}; candidates={}
    for meta in sorted((root/'assets').rglob('*.png.meta')):
        p=normalized(meta.relative_to(root).as_posix()[:-5]); path=root/p
        row={'path':p,'status':'unresolved','expected_sha256':'','cache_sha256':'','width':'','height':'','meta_uuid':'','meta_sha256':'','cache_entry':'','reason':''}
        h,hd=expected.get(p,('',None));row['expected_sha256']=h
        try:
            if path.is_file():
                # Existing atlas/image assets need not have exactly one sprite frame.
                b=path.read_bytes();dims=png_size(b);raw=meta.read_bytes();m=json.loads(raw)
                row.update(meta_uuid=m.get('uuid',''),meta_sha256=digest(raw),width=dims[0],height=dims[1])
                if not row['meta_uuid'] or (hd and hd!=dims) or (h and digest(b)!=h):raise ValueError('existing bytes/metadata conflict')
                row['status']='present';rows.append(row);continue
            uid,dims,mh=meta_identity(meta);row.update(meta_uuid=uid,meta_sha256=mh,width=dims[0],height=dims[1])
            if hd and hd!=dims: raise ValueError('historical/metadata size conflict')
            exact=by_hash.get(h,[]) if h else []
            hints=by_uuid.get(uid,[])
            if exact:
                name=exact[0];b,ch=entries[name]
                if png_size(b)!=dims:raise ValueError('exact match dimension conflict')
                row.update(status='verified_recoverable',cache_entry=name,cache_sha256=ch,reason='historical SHA-256 + PNG CRC + metadata size');verified[p]=b
            elif len(hints)==1:
                name=hints[0];b,ch=entries[name];row.update(cache_entry=name,cache_sha256=ch)
                if h:row['reason']='cache UUID match but historical hash differs; not exported'
                elif png_size(b)==dims:
                    row.update(status='cache_candidate',reason='UUID and size only; original hash unavailable');candidates[p]=b
                else:row['reason']='cache UUID match but dimensions differ'
            else:row['reason']='no exact historical SHA or unique cache UUID match'
        except (ValueError,KeyError,TypeError,OSError,struct.error) as e:row.update(status='blocked',reason=str(e))
        rows.append(row)
    return rows,verified,candidates


def export_zip(path,files):
    with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for name,b in sorted(files.items()):z.writestr(name,b)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--backup',required=True,type=Path);p.add_argument('--out',required=True,type=Path);a=p.parse_args();root=a.root.resolve();out=a.out.resolve()
    if out==root or root in out.parents:raise ValueError('report directory must be outside project')
    rows,verified,candidates=scan(root,a.backup,historical(root));out.mkdir(parents=True,exist_ok=False)
    with (out/'recovery-review.csv').open('w',encoding='utf-8-sig',newline='') as f:w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    export_zip(out/'verified-recovery.zip',verified);export_zip(out/'unverified-cache-candidates.zip',{'UNVERIFIED_ONLY/'+k:v for k,v in candidates.items()})
    print(json.dumps({s:sum(r['status']==s for r in rows) for s in sorted({r['status'] for r in rows})}))

if __name__=='__main__':main()
