#!/usr/bin/env python3
"""Read-only verification of a recorded integration candidate, not a release authorization."""
import argparse, hashlib, json, stat, sys, zipfile
from pathlib import Path
from manage import ROOT, DOC, load, sha, digest, tracked, compare, normalized, validate_ledger, owner


def is_sha(value):
    return isinstance(value,str) and len(value)==64 and all(c in '0123456789abcdef' for c in value)


def chain(parent, patches):
    """Reconstruct path hashes; every entry must match its exact previous state.

    Rows are add/modify when `after` carries a SHA-256. A row with `deleted: true`
    removes the path: `before` must equal the recorded state being removed and
    `after` must be absent or null (no tombstone hash, no resurrection here).
    """
    files = dict(parent)
    seen_tasks = set()
    previous_order = None
    for patch in patches:
        if patch['taskId'] in seen_tasks or (previous_order is not None and patch['order'] != previous_order + 1):
            raise ValueError('patch order or task duplication: order ' + str(patch.get('order')) + ' task ' + str(patch.get('taskId')))
        seen_tasks.add(patch['taskId']); previous_order = patch['order']
        paths = set()
        for row in patch['files']:
            path = normalized(row['path'])
            if path.casefold() in paths or files.get(path) != row['before']:
                raise ValueError('duplicate or precondition mismatch: ' + path + ' (order ' + str(patch['order']) + ')')
            paths.add(path.casefold())
            deleted = row.get('deleted', False)
            if not isinstance(deleted, bool):
                raise ValueError('bad deleted flag: ' + path + ' (order ' + str(patch['order']) + ')')
            new = row.get('after')
            if deleted:
                if new is not None:
                    raise ValueError('deletion row must not carry after: ' + path + ' (order ' + str(patch['order']) + ')')
                if not is_sha(row['before']) or path not in files:
                    raise ValueError('deletion of missing path: ' + path + ' (order ' + str(patch['order']) + ')')
                files.pop(path)
                continue
            if not is_sha(new):
                raise ValueError('bad SHA-256: ' + path + ' (order ' + str(patch['order']) + ')')
            files[path] = new
    return files


def verify_patch(path, entry):
    if sha(path) != entry['sha256']:
        raise ValueError('patch hash mismatch: ' + path.name)
    with zipfile.ZipFile(path) as z:
        expected = {r['path']:r['after'] for r in entry.get('archiveFiles',entry['files'])}
        seen = set()
        for item in z.infolist():
            name = normalized(item.filename)
            if item.is_dir() or stat.S_ISLNK(item.external_attr >> 16) or name.casefold() in seen or name not in expected:
                raise ValueError('invalid ZIP member: ' + name)
            seen.add(name.casefold())
            if hashlib.sha256(z.read(item)).hexdigest() != expected[name]:
                raise ValueError('member hash mismatch: ' + name)
        if seen != {p.casefold() for p in expected}:
            raise ValueError('missing ZIP members')


def verify(root, patch_dir=None):
    doc = root / DOC; area = doc / 'integration'
    baseline = load(doc/'baseline.json'); receipt = load(area/'merge-receipt.json')
    registry = load(area/'runtime-registry.json'); decisions = load(area/'decisions.json'); blockers = load(area/'release-blockers.json')
    ledger = load(doc/'tasks.json'); rules = load(doc/'ownership.json')['rules']
    if any(d['baselineId'] != baseline['baselineId'] for d in (receipt,registry,decisions,blockers,ledger)):
        raise ValueError('baseline ID mismatch')
    if receipt['candidateOnly'] is not True or receipt['productionApproved'] is not False or blockers['productionApproved'] is not False or registry['productionProfile'] is not None:
        raise ValueError('candidate unexpectedly promoted')
    if receipt['parentBaselineId'] != baseline['parentBaselineId']:
        raise ValueError('parent ID mismatch')
    hist = root / normalized(receipt['parentGovernanceArchive'])
    if sha(hist) != receipt['parentGovernanceArchiveSha256']:
        raise ValueError('parent governance archive mismatch')
    with zipfile.ZipFile(hist) as z:
        parent = json.loads(z.read(DOC+'baseline.json'))
        full_parent = json.loads(z.read('full-parent-inventory.json')) if receipt.get('schemaVersion') == 2 else None
    if parent['baselineId'] != receipt['parentBaselineId'] or digest(parent['files']) != parent['sourceDigest']:
        raise ValueError('parent manifest mismatch')
    reconstructed = chain(parent['files'],receipt['patches'])
    if reconstructed != baseline['files'] or digest(reconstructed) != baseline['sourceDigest'] or receipt['sourceDigest'] != baseline['sourceDigest']:
        raise ValueError('hash chain does not reconstruct baseline')
    if baseline['patchSequence'][-len(receipt['patches']):] != [{k:p[k] for k in ('order','file','sha256')} for p in receipt['patches']]:
        raise ValueError('patch history mismatch')
    delta = compare(baseline['files'],tracked(root))
    if any(delta.values()): raise ValueError('baseline drift: ' + json.dumps(delta))
    errors=validate_ledger(ledger,rules,baseline)
    if errors: raise ValueError('ledger errors: ' + '; '.join(errors))
    if any(owner(p,rules)['owner']=='UNASSIGNED' for p in reconstructed):raise ValueError('unassigned tracked path')
    tracked_scope=set(parent['files'])|set(reconstructed)|{r['path'] for p in receipt['patches'] for r in p['files']}
    for p in receipt['patches']:
        if p['files']!=[r for r in p['archiveFiles'] if r['path'] in tracked_scope]:
            raise ValueError('tracked patch members do not match full inventory: order '+str(p['order']))
        if p.get('synthetic') is True and (p.get('file') is not None or not isinstance(p.get('reason'),str) or p['sha256']!=digest({'files':p['files'],'archiveFiles':p['archiveFiles']})):
            raise ValueError('synthetic patch identity invalid: order '+str(p['order']))
    final={}
    for p in receipt['patches']:
        for r in p['files']:
            if r.get('deleted') is True: final.pop(r['path'],None)
            else: final[r['path']]=r['after']
    if final != receipt['finalFiles'] or len(final)!=receipt['finalFileCount'] or sum(len(p['files']) for p in receipt['patches'])!=receipt['patchMemberCount']:
        raise ValueError('receipt file count or final hashes mismatch')
    for path, expected in final.items():
        if sha(root/normalized(path)) != expected: raise ValueError('integrated member drift: '+path)
    for p in registry['profiles']:
        if p['productionApproved'] is not False or sha(root/normalized(p['manifest'])) != p['manifestSha256']:
            raise ValueError('runtime manifest or approval mismatch: '+p['id'])
        if 'archive' in p and sha(root/normalized(p['archive'])) != p['archiveSha256']:
            raise ValueError('runtime archive mismatch: '+p['id'])
    full_result={}
    if full_parent is not None:
        if any(full_parent.get(k)!=v for k,v in parent['files'].items()):
            raise ValueError('full parent inventory does not bind tracked parent')
        full_patches=[{**p,'files':p['archiveFiles']} for p in receipt['patches']]
        full=chain(full_parent,full_patches)
        if len(full)!=receipt['preGovernanceFullCount'] or digest(full)!=receipt['preGovernanceFullDigest'] or sum(len(p['files']) for p in full_patches)!=receipt['fullPatchMemberCount']:
            raise ValueError('full patch chain mismatch')
        exclusions=receipt['governanceChangedPaths']
        if len(exclusions)!=len(set(exclusions)) or any(k not in full or k in reconstructed or not (k=='AGENTS.md' or k.startswith(('docs/launch-management/','tools/launch-management/'))) for k in exclusions):
            raise ValueError('invalid governance exceptions')
        for k,v in full.items():
            if k not in exclusions and sha(root/normalized(k))!=v:
                raise ValueError('full integrated member drift: '+k)
        full_result={'preGovernanceFiles':len(full),'fullPatchMembers':receipt['fullPatchMemberCount'],'governanceExceptions':len(exclusions)}
    if patch_dir is not None:
        for p in receipt['patches']:
            if p.get('synthetic') is True: continue
            verify_patch(patch_dir/normalized(p['file']),p)
    return {'baseline':baseline['baselineId'],'trackedFiles':len(reconstructed),'patches':len(receipt['patches']),'syntheticPatches':sum(1 for p in receipt['patches'] if p.get('synthetic') is True),'patchMembers':receipt['patchMemberCount'],'uniquePaths':len(final),'originalPatchBytesVerified':patch_dir is not None,'ledgerTasks':len(ledger['tasks']),'productionApproved':False,'result':'candidate_integrity_ok',**full_result}


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',type=Path,default=ROOT);p.add_argument('--patch-dir',type=Path,help='Optionally verify all five original patch ZIPs');a=p.parse_args()
    try: print(json.dumps(verify(a.root.resolve(),a.patch_dir),ensure_ascii=False,indent=2));return 0
    except (ValueError,KeyError,OSError,zipfile.BadZipFile) as e: print(str(e),file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
