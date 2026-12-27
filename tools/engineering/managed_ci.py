"""A14-02 local CI evidence runner; no deployment, signing key or production approval."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from server.src.online import managed_release as m


def run(out,allow_system=False):
    out=m.external_path(out);m.private_dir(out.parent);out.mkdir(mode=0o700)
    # Never inherit deployment credentials or provider configuration into test subprocesses.
    env={k:v for k,v in os.environ.items() if not k.startswith(('RH_','RAVENHOLDT_')) and k not in ('PYTHONPATH','PYTHONHOME','NODE_OPTIONS','NODE_PATH')}
    env.update(PYTHONDONTWRITEBYTECODE='1',PYTHONUTF8='1')
    py=[sys.executable,'-B'];rows=[]
    def save(complete=False):
        d={'schemaVersion':1,'productionApproved':False,'deploymentPerformed':False,'complete':complete,'allChecksPassed':complete and all(x['status']=='pass' for x in rows),'checks':rows}
        tmp=out/'report.tmp';tmp.write_text(json.dumps(d,indent=2)+'\n',encoding='utf8');tmp.replace(out/'report.json');return d
    def record(name,status,**kw):
        rows.append({'id':name,'status':status,**kw});save();print(name,status,flush=True)
    def step(name,cmd,*,expected=None):
        start=time.monotonic();log=out/(name+'.log')
        try:
            with log.open('wb') as f:rc=subprocess.run(cmd,cwd=ROOT,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=180).returncode
        except subprocess.TimeoutExpired:rc=124
        except OSError:rc=127
        ok=rc==0 and (expected is None or log.read_text(encoding='utf8',errors='replace').strip()==expected)
        record(name,'pass' if ok else 'fail',exitCode=rc,seconds=round(time.monotonic()-start,2),log=log.name);return ok
    step('managed-boundary',py+['-m','unittest','server.src.online.test_managed_release','server.src.assets.test_gacha_r2','-v'])
    step('account-asset-recovery',py+['-m','unittest','server.src.online.test_realm_boundary','server.src.online.test_account_service','server.src.db.test_recovery','server.src.assets.test_ledger','server.src.assets.test_growth','server.src.assets.test_reward_batch','server.src.assets.test_gacha','server.src.fortress.test_story_fortress_v1','-v'])
    step('migration-rehearsal',py+['-m','unittest','server.src.db.test_managed_migration','-v'])
    step('release-evidence',py+['-m','unittest','discover','-s','tools/engineering','-p','test_release_evidence.py','-v'])
    step('authority-archive',py+['-m','server.src.battle.runtime_v1','verify'])
    step('governance-ledger',py+['tools/launch-management/manage.py','ledger'])
    step('scene-source-stage',py+['tools/engineering/release_scenes.py','stage','--out',str(out/'scene-input')])
    step('strict-resource-audit',py+['tools/launch-management/audit_assets.py','--require-complete'])
    tsc=ROOT/'node_modules/typescript/bin/tsc';compiler=['node',str(tsc)]
    locked=step('locked-compiler',compiler+['--version'],expected='Version 5.8.2') if tsc.is_file() else False
    if not tsc.is_file():record('locked-compiler','blocked',reason='Install lockfile TypeScript 5.8.2 via approved CI dependency process')
    if not locked:
        if allow_system and shutil.which('tsc'):
            compiler=['tsc'];step('system-compiler-evidence',compiler+['--version'])
        else:compiler=None
    if compiler:
        step('view-typecheck',compiler+['-p','tests/tsconfig.view.json','--pretty','false'])
        if step('view-compile',compiler+['-p','tests/tsconfig.view-run.json','--pretty','false','--outDir',str(out/'client-build')]):
            step('managed-client', ['node','tests/run-a14-managed-client.js',str(out/'client-build')])
        else:record('managed-client','blocked',reason='view compile failed')
    else:record('client-checks','blocked',reason='locked compiler unavailable')
    for name,reason in [('production-runtime','Real DB adapter, identity, TLS, independently approved deployments and keys not available'),('signed-mobile-build','Creator build, package signing, device evidence unavailable'),('cdn-and-monitoring','No actual CDN, metrics collector, alert receiver or production recovery target')]:record(name,'not_run',reason=reason)
    return save(complete=True)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',required=True);p.add_argument('--allow-system-compiler',action='store_true');a=p.parse_args()
    return 0 if run(a.out,a.allow_system_compiler)['allChecksPassed'] else 1

if __name__=='__main__':raise SystemExit(main())
