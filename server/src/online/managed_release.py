"""A14-02 signed local deployment rehearsal. No staging/production execution.

Trust boundary: a trusted checkout, Python interpreter, operator and pinned public
key. Source verification is not a sandbox or protection from a local administrator.
"""
from __future__ import annotations
import argparse
from collections import Counter
import hashlib
import hmac
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sys
import threading
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives import serialization
from cryptography.exceptions import InvalidSignature
from .realm_boundary import Realm, realm_config
from . import realm_server
from ..db import recovery

ROOT = Path(__file__).resolve().parents[3]
ENVIRONMENTS = ('development', 'test', 'staging', 'production')
REGIONS = ('cn', 'global')
INPUTS = ('server', 'assets', 'tools', 'settings', '.creator', 'package.json', 'package-lock.json', 'project.json', 'tsconfig.json')
DATA = 'server/src/fortress/starter-tasks-v1/data/'
REWARD = '90e6ac32fbc4587a56d795deae17baf53670f8decdc35e532ba23a18a99eeaf6'
JOINT = 'd7ad4bc991be985cc4592bdd93720dfbb5ec97ff9061d0b7b58950972b6c84b4'
REVIEW = '6b21ccfac02c6ba141e6bd1484fe3a400651216fea7af325a55748ac53632ce1'
CANDIDATES = {'reward': [DATA+REWARD+'.json', REWARD], 'joint': [DATA+'lean-manifest.json', JOINT], 'review': [DATA+REVIEW+'.json', REVIEW], 'gacha': ['server/src/assets/gacha-v1/data/test-pool.json', '7a0759f1203a9a8edc04264f7b7510051e0caf114acead19ef7ba31410349695']}
HEX = re.compile(r'[0-9a-f]{64}')
PURPOSES = ('AUTH_SECRET', 'PHONE_SECRET', 'ENCRYPTION_SECRET', 'BACKUP_SECRET')
MAX_MANIFEST = 4*1024*1024


def need(ok, error):
    if not ok: raise ValueError(error)


def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(',', ':'), ensure_ascii=True, allow_nan=False).encode('ascii')


def digest(raw): return hashlib.sha256(raw).hexdigest()


def strict_json(raw):
    def unique(pairs):
        d = {}
        for k,v in pairs:
            need(k not in d, 'DUPLICATE_JSON_KEY'); d[k]=v
        return d
    return json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _: (_ for _ in ()).throw(ValueError('NONFINITE_JSON')))


def external_path(p, root=ROOT):
    p=Path(p)
    need(p.is_absolute() and p.resolve()==p and not p.is_relative_to(root.resolve()), 'EXTERNAL_CANONICAL_PATH_REQUIRED')
    return p


def private_dir(p, root=ROOT):
    p=external_path(p,root)
    need(p.is_dir() and not p.is_symlink(), 'PRIVATE_DIRECTORY_REQUIRED')
    need(os.name!='posix' or (p.stat().st_mode & 0o077)==0, 'PRIVATE_DIRECTORY_PERMISSIONS_REQUIRED')
    return p


def regular(p, *, private=False):
    need(p.is_file() and not p.is_symlink() and p.resolve()==p and p.stat().st_nlink==1, 'REGULAR_UNLINKED_FILE_REQUIRED')
    if private: need(os.name!='posix' or not p.stat().st_mode & 0o077, 'PRIVATE_FILE_PERMISSIONS_REQUIRED')
    return p


def new_file(p, raw):
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'wb') as f: f.write(raw);f.flush();os.fsync(f.fileno())


def keygen(folder):
    folder=external_path(folder); private_dir(folder.parent); folder.mkdir(mode=0o700)
    k=Ed25519PrivateKey.generate()
    raw=k.private_bytes(serialization.Encoding.Raw,serialization.PrivateFormat.Raw,serialization.NoEncryption())
    pub=k.public_key().public_bytes(serialization.Encoding.Raw,serialization.PublicFormat.Raw)
    new_file(folder/'signing.key',raw);new_file(folder/'signing.pub',pub)
    return digest(pub)


def inventory(root=ROOT):
    root=Path(root).resolve(); files={}
    for name in INPUTS:
        p=root/name;need(p.exists() and not p.is_symlink(),'SOURCE_INPUT_MISSING_OR_SYMLINK')
        for f in (p.rglob('*') if p.is_dir() else (p,)):
            need(not f.is_symlink(),'SOURCE_SYMLINK_FORBIDDEN')
            if f.is_dir():
                need(f.name!='__pycache__','REMOVE_BYTECODE_BEFORE_SIGNING');continue
            need(f.is_file() and f.suffix not in ('.pyc','.pyo'), 'SOURCE_SPECIAL_FILE_OR_BYTECODE')
            files[f.relative_to(root).as_posix()]=recovery.sha(f)
    return dict(sorted(files.items()))


def scope_policy(environment,region,mode):
    need(environment in ENVIRONMENTS and region in REGIONS,'UNKNOWN_SCOPE')
    need(environment in ('development','test'),'NONLOCAL_DEPLOYMENT_BLOCKED')
    need(mode in ('identity','starter','starter-r2'),'UNKNOWN_MODE')
    need(mode=='identity' or region=='cn','STARTER_GLOBAL_CANDIDATE_NOT_AVAILABLE')


def payload(environment,region,mode,root=ROOT):
    scope_policy(environment,region,mode)
    return {'schemaVersion':1,'environment':environment,'region':region,'mode':mode,'productionApproved':False,
            'candidates':CANDIDATES if mode in ('starter','starter-r2') else {},'files':inventory(root)}


def sign(environment,region,mode,key,out,root=ROOT):
    key=regular(external_path(key,root),private=True);private_dir(key.parent,root)
    out=external_path(out,root);private_dir(out.parent,root)
    p=payload(environment,region,mode,root)
    raw=regular(key,private=True).read_bytes();need(len(raw)==32,'INVALID_SIGNING_KEY')
    sig=Ed25519PrivateKey.from_private_bytes(raw).sign(canonical(p)).hex()
    new_file(out,canonical({'payload':p,'signature':sig}));return digest(canonical(p))


def verify(file,pub,pin,root=ROOT):
    file=regular(external_path(file,root));pub=regular(external_path(pub,root))
    need(file.stat().st_size<=MAX_MANIFEST and pub.stat().st_size==32,'INVALID_MANIFEST_SIZE')
    raw=pub.read_bytes();need(isinstance(pin,str) and HEX.fullmatch(pin) and hmac.compare_digest(digest(raw),pin),'UNTRUSTED_SIGNING_KEY')
    e=strict_json(file.read_bytes());need(isinstance(e,dict) and set(e)=={'payload','signature'},'INVALID_ENVELOPE')
    p=e['payload'];need(isinstance(p,dict) and set(p)=={'schemaVersion','environment','region','mode','productionApproved','candidates','files'},'INVALID_PAYLOAD')
    need(type(p['schemaVersion']) is int and p['schemaVersion']==1 and p['productionApproved'] is False,'INVALID_RELEASE_POLICY')
    scope_policy(p['environment'],p['region'],p['mode'])
    need(isinstance(e['signature'],str) and re.fullmatch(r'[0-9a-f]{128}',e['signature']),'INVALID_SIGNATURE')
    try: Ed25519PublicKey.from_public_bytes(raw).verify(bytes.fromhex(e['signature']),canonical(p))
    except InvalidSignature: raise ValueError('INVALID_SIGNATURE') from None
    need(p['candidates']==(CANDIDATES if p['mode'] in ('starter','starter-r2') else {}),'CANDIDATE_POLICY_MISMATCH')
    need(p['files']==inventory(root),'SOURCE_INVENTORY_MISMATCH')
    return p,digest(canonical(p))


def asset_manifest(p,release):
    files={k:v for k,v in p['files'].items() if k.startswith('assets/')}
    version=digest(canonical(files))
    return {'scope':scope_name(p,release),'assetVersion':version,'cacheNamespace':f"{p['environment']}/{p['region']}/{version}",
            'files':files,'cdnPublished':False,'productionApproved':False}


def scope_name(p,release): return f"{p['environment']}.{p['region']}.{release}"


def credentials(p,release,env=None):
    env=os.environ if env is None else env
    prefix=f"RH_MANAGED_{p['environment'].upper()}_{p['region'].upper()}_"
    values=[env.get(prefix+k,'') for k in PURPOSES]
    need(all(isinstance(x,str) and HEX.fullmatch(x) for x in values) and len(set(values))==4,'FOUR_DISTINCT_SCOPED_256BIT_HEX_SECRETS_REQUIRED')
    # Refuse accidental reuse against other configured scope/purpose secrets.
    for key,value in env.items():
        if key.startswith('RH_MANAGED_') and key not in {prefix+k for k in PURPOSES} and value in values:
            raise ValueError('CROSS_SCOPE_SECRET_REUSE')
    return [hmac.new(bytes.fromhex(v),f'RH/A14/v1/{scope_name(p,release)}/{purpose}'.encode(),hashlib.sha256).hexdigest() for v,purpose in zip(values,PURPOSES)]


def workspace(base,p,release,*,create=False):
    base=private_dir(base);need(HEX.fullmatch(release),'INVALID_RELEASE_ID')
    for name in (p['environment'],p['region'],release):
        base=base/name
        if create:
            try: base.mkdir(mode=0o700)
            except FileExistsError: pass
        private_dir(base)
    path=base/'player.sqlite3'
    if path.exists() or path.is_symlink(): regular(path,private=True)
    for suffix in ('-wal','-shm','-journal'):
        side=Path(str(path)+suffix)
        if side.exists() or side.is_symlink(): regular(side,private=True)
    return base,path


def config(p,release,path,secrets):
    realm=Realm(p['region']);cfg=realm_config(realm,path,auth_secret=secrets[0],phone_secret=secrets[1],encryption_secret=secrets[2],test_auth=True)
    cfg.managed_scope=scope_name(p,release)
    return realm,cfg


class Metrics:
    def __init__(self,scope): self.scope=scope;self.counts=Counter();self.lock=threading.Lock()
    def record(self,status):
        with self.lock: self.counts[f'{int(status)//100}xx']+=1
    def report(self):
        with self.lock: counts=dict(self.counts)
        return {'scope':self.scope,'requestsByStatusClass':counts,'productionReady':False,'alertInternalErrors':counts.get('5xx',0)>0}


def monitored_server(service,port,*,battle_preview=None,browser_origin=None):
    need(0<=port<=65535 and getattr(service.cfg,'managed_scope',None),'MANAGED_SERVER_REQUIRED')
    metrics=Metrics(service.cfg.managed_scope)
    base=realm_server.handler_for(service,battle_preview,browser_origin=browser_origin)
    class ManagedHandler(base):
        def send_response(self,code,message=None):
            metrics.record(code);super().send_response(code,message)
        def do_GET(self):
            if self.path=='/__ops/health':
                try:
                    with service.read_db() as db: db.execute('SELECT 1').fetchone()
                    self._json(200,{'status':'ok','scope':metrics.scope,'productionReady':False})
                except Exception: self._json(503,{'status':'unavailable','productionReady':False})
                return
            if self.path=='/__ops/metrics': self._json(200,metrics.report());return
            super().do_GET()
    class ManagedServer(ThreadingHTTPServer):
        def handle_error(self,request,client_address):
            # No raw exception, request path, IP, auth header or request body in logs.
            metrics.record(500)
    return ManagedServer(('127.0.0.1',port),ManagedHandler)


def serve(p,release,base,port,env=None):
    scope_policy(p['environment'],p['region'],p['mode']);need(type(port) is int and 1<=port<=65535,'INVALID_PORT')
    secrets=credentials(p,release,env);_,path=workspace(base,p,release,create=True)
    realm,cfg=config(p,release,path,secrets)
    def factory(r,db,*,test_auth=False):
        need(r==realm and Path(db)==path and test_auth is True,'MANAGED_CONFIG_OVERRIDE');return cfg
    args=['--region',realm.region,'--db',str(path),'--port',str(port),'--test-auth']
    if p['mode'] in ('starter','starter-r2'):
        args+=['--story-settlement-preview','--story-reward-file',str(ROOT/CANDIDATES['reward'][0]),'--story-reward-sha',REWARD,
               '--story-fortress-file',str(ROOT/CANDIDATES['joint'][0]),'--story-fortress-sha',JOINT,
               '--starter-review-file',str(ROOT/CANDIDATES['review'][0]),'--starter-review-sha',REVIEW,
               '--story-preview-origin','http://localhost:7456']
    if p['mode']=='starter-r2':args+=['--gacha-r2']
    print(json.dumps({'event':'managed_start','scope':scope_name(p,release),'productionReady':False}),flush=True)
    return realm_server.main(args,_config_factory=factory,_server_factory=monitored_server)


def backup_or_restore(p,release,base,operation,name,source=None,env=None):
    need(re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',name or ''),'INVALID_SNAPSHOT_NAME')
    secrets=credentials(p,release,env);folder,path=workspace(base,p,release);realm,cfg=config(p,release,path,secrets)
    if operation=='backup':
        return recovery.backup(path,folder/('backup-'+name),realm,cfg,secrets[3])['sha256']
    need(operation=='rehearse' and re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',source or ''),'INVALID_SNAPSHOT_NAME')
    return recovery.rehearse(folder/('backup-'+source),folder/('restore-'+name),realm,cfg,secrets[3])['candidateSha256']


def matrix():
    return [{'environment':e,'region':r,'localExecution':e in ('development','test'),'productionApproved':False,
             'identityMode':e in ('development','test'),'starterMode':e in ('development','test') and r=='cn',
             'database':'isolated SQLite rehearsal' if e in ('development','test') else 'BLOCKED: production adapter and approvals required'} for e in ENVIRONMENTS for r in REGIONS]


def main(argv=None):
    a=argparse.ArgumentParser(description=__doc__);sub=a.add_subparsers(dest='op',required=True)
    sub.add_parser('matrix');k=sub.add_parser('keygen');k.add_argument('--out',required=True)
    s=sub.add_parser('sign');s.add_argument('--environment',required=True,choices=ENVIRONMENTS);s.add_argument('--region',required=True,choices=REGIONS);s.add_argument('--mode',required=True,choices=('identity','starter','starter-r2'));s.add_argument('--key',required=True);s.add_argument('--out',required=True)
    for op in ('verify','assets','serve','backup','rehearse'):
        q=sub.add_parser(op);q.add_argument('--file',required=True);q.add_argument('--pub',required=True);q.add_argument('--pin',required=True)
        if op not in ('verify','assets'):q.add_argument('--workspace',required=True)
        if op=='assets':q.add_argument('--out',required=True)
        if op=='serve':q.add_argument('--port',type=int,required=True)
        if op in ('backup','rehearse'):q.add_argument('--name',required=True)
        if op=='rehearse':q.add_argument('--source',required=True)
    args=a.parse_args(argv)
    try:
        if args.op=='matrix': print(json.dumps(matrix(),indent=2));return 0
        if args.op=='keygen': print(keygen(args.out));return 0
        if args.op=='sign': print(sign(args.environment,args.region,args.mode,args.key,args.out));return 0
        p,release=verify(args.file,args.pub,args.pin)
        if args.op=='verify': print(json.dumps({'scope':scope_name(p,release),'fileCount':len(p['files']),'productionApproved':False}));return 0
        if args.op=='assets':
            out=external_path(args.out);private_dir(out.parent);new_file(out,canonical(asset_manifest(p,release)));return 0
        if args.op=='serve':return serve(p,release,args.workspace,args.port)
        print(backup_or_restore(p,release,args.workspace,args.op,args.name,getattr(args,'source',None)));return 0
    except Exception:
        # Fixed diagnostic: never echo operator-controlled paths, secrets or malformed manifest text.
        print('MANAGED_RELEASE_REFUSED: verify scope, signature, inventory, permissions and credentials',file=sys.stderr);return 2


if __name__=='__main__':raise SystemExit(main())
