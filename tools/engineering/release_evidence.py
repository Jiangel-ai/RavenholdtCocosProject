"""Run local CI and seal its exact evidence against a verified signed source.
No deployment or production approval. Operator/interpreter remain trusted.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey,Ed25519PublicKey
from cryptography.hazmat.primitives import serialization
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT))
from server.src.online import managed_release as m
from server.src.db import recovery as r

REQUIRED={'managed-boundary','account-asset-recovery','authority-archive','governance-ledger','scene-source-stage','strict-resource-audit','locked-compiler','production-runtime','signed-mobile-build','cdn-and-monitoring','migration-rehearsal','release-evidence'}
OPTIONAL={'system-compiler-evidence','view-typecheck','view-compile','managed-client','client-checks'}


def check_report(report,files):
    m.need(type(report) is dict and report.get('schemaVersion')==1 and report.get('complete') is True and report.get('productionApproved') is False and report.get('deploymentPerformed') is False,'INVALID_CI_REPORT')
    rows=report.get('checks');m.need(type(rows) is list,'INVALID_CHECKS');ids=set();logs=set()
    for row in rows:
        name=row.get('id');status=row.get('status');m.need(name in REQUIRED|OPTIONAL and name not in ids and status in ('pass','fail','blocked','not_run'),'INVALID_CHECK');ids.add(name)
        if 'log' in row:
            log=row['log'];m.need(log==name+'.log' and log in files,'MISSING_OR_INVALID_LOG');logs.add(log)
            m.need(type(row.get('exitCode')) is int and (status!='pass' or row['exitCode']==0),'INVALID_CHECK_EXIT')
        else:m.need(status in ('blocked','not_run'),'MISSING_LOG')
        if name in ('production-runtime','signed-mobile-build','cdn-and-monitoring'):m.need(status=='not_run','EXTERNAL_GATE_NOT_EXECUTED')
    m.need(REQUIRED<=ids and set(files)==logs,'INCOMPLETE_EVIDENCE')
    m.need(report.get('allChecksPassed') is False,'PRODUCTION_GATE_MUST_REMAIN_CLOSED')
    return {s:sum(x['status']==s for x in rows) for s in ('pass','fail','blocked','not_run')}


def seal(out,manifest,pub,pin,key,ci_dir,*,root=ROOT):
    p,release=m.verify(manifest,pub,pin,root);out=m.external_path(out,root);m.private_dir(out.parent,root)
    key=m.regular(m.external_path(key,root),private=True);m.private_dir(key.parent,root);signer=Ed25519PrivateKey.from_private_bytes(key.read_bytes())
    m.need(m.digest(signer.public_key().public_bytes(serialization.Encoding.Raw,serialization.PublicFormat.Raw))==pin,'SIGNER_MISMATCH')
    ci_dir=m.private_dir(ci_dir,root);report_raw=m.regular(ci_dir/'report.json').read_bytes();report=m.strict_json(report_raw)
    logs={row['log']:m.regular(ci_dir/row['log']).read_bytes() for row in report['checks'] if 'log' in row and row['log']==row.get('id','')+'.log' and re.fullmatch(r'[a-z-]+\.log',row['log'])}
    counts=check_report(report,logs);data={'source.json':Path(manifest).read_bytes(),'report.json':report_raw,**logs}
    payload={'schemaVersion':1,'scope':m.scope_name(p,release),'releaseSha256':release,'signerPin':pin,'kind':'local-ci-evidence','files':{k:m.digest(v) for k,v in sorted(data.items())},'counts':counts,'productionApproved':False,'deploymentPerformed':False}
    out.mkdir(mode=0o700)
    for name,raw in data.items():m.new_file(out/name,raw)
    m.new_file(out/'attestation.json',m.canonical({'payload':payload,'signature':signer.sign(m.canonical(payload)).hex()}))
    return payload


def verify(bundle,pub,pin,*,root=ROOT):
    bundle=m.private_dir(bundle,root);pub=m.regular(m.external_path(pub,root));m.need(m.digest(pub.read_bytes())==pin,'SIGNER_PIN_MISMATCH')
    e=m.strict_json(m.regular(bundle/'attestation.json').read_bytes());p=e['payload']
    m.need(set(e)=={'payload','signature'} and p['schemaVersion']==1 and p['kind']=='local-ci-evidence' and p['signerPin']==pin and p['productionApproved'] is False and p['deploymentPerformed'] is False,'INVALID_ATTESTATION')
    Ed25519PublicKey.from_public_bytes(pub.read_bytes()).verify(bytes.fromhex(e['signature']),m.canonical(p))
    m.need(set(x.name for x in bundle.iterdir())==set(p['files'])|{'attestation.json'},'EVIDENCE_INVENTORY_MISMATCH')
    for n,h in p['files'].items():
        m.need(n in ('source.json','report.json') or re.fullmatch(r'[a-z-]+\.log',n),'INVALID_EVIDENCE_PATH');m.need(r.sha(m.regular(bundle/n))==h,'EVIDENCE_HASH_MISMATCH')
    source,release=m.verify(bundle/'source.json',pub,pin,root);m.need(p['scope']==m.scope_name(source,release) and p['releaseSha256']==release,'RELEASE_MISMATCH')
    counts=check_report(m.strict_json((bundle/'report.json').read_bytes()),set(p['files'])-{'source.json','report.json'});m.need(counts==p['counts'],'REPORT_COUNTS_MISMATCH');return p


def run(out,manifest,pub,pin,key,allow_system=False):
    _,before=m.verify(manifest,pub,pin);out=m.external_path(out);m.private_dir(out.parent);m.need(not out.exists(),'OUTPUT_EXISTS')
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        ci=Path(temp)/'ci';cmd=[sys.executable,'-B',str(ROOT/'tools/engineering/managed_ci.py'),'--out',str(ci)]
        if allow_system:cmd.append('--allow-system-compiler')
        rc=subprocess.run(cmd,cwd=ROOT,timeout=900).returncode
        m.need(rc in (0,1),'CI_EXECUTION_FAILED');_,after=m.verify(manifest,pub,pin);m.need(before==after,'SOURCE_CHANGED_DURING_CI')
        return seal(out,manifest,pub,pin,key,ci)


def main(argv=None):
    a=argparse.ArgumentParser(description=__doc__);sub=a.add_subparsers(dest='op',required=True)
    for op in ('run','verify'):
        q=sub.add_parser(op);q.add_argument('--pub',required=True);q.add_argument('--pin',required=True);q.add_argument('--out',required=True)
        if op=='run':q.add_argument('--file',required=True);q.add_argument('--key',required=True);q.add_argument('--allow-system-compiler',action='store_true')
    v=a.parse_args(argv)
    try:
        p=run(v.out,v.file,v.pub,v.pin,v.key,v.allow_system_compiler) if v.op=='run' else verify(v.out,v.pub,v.pin)
        print(json.dumps({'scope':p['scope'],'counts':p['counts'],'productionApproved':False,'deploymentPerformed':False}));return 0
    except Exception:
        print('RELEASE_EVIDENCE_REFUSED: verify source, CI output, pinned key and private directories',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
