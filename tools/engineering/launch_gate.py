"""G0 launch readiness audit. Reports all failures; never authorizes deployment."""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from release_scenes import ROOT, stage

PY = sys.executable
TSC = ['node', 'node_modules/typescript/bin/tsc']


def steps():
    def py(*args): return [PY, '-B', *args]
    def node(*args): return ['node', *args]
    def ts(name): return TSC+['-p', 'tests/tsconfig.'+name+'.json', '--pretty', 'false']
    return [
        ('scene-policy', py('tools/engineering/release_scenes.py','inspect'), ()),
        ('governance', py('tools/launch-management/manage.py','ledger'), ()),
        ('governance-baseline', py('tools/launch-management/manage.py','verify','--details'), ()),
        ('gate-tests', py('tools/engineering/test-gates.py'), ()),
        ('scene-gate-tests', py('tools/engineering/test_launch_gate.py'), ()),
        ('core-build', ts('core'), ('compiler',)),
        ('view-typecheck', ts('view'), ('compiler',)),
        ('view-build', ts('view-run'), ('compiler',)),
        ('authority-candidate', py('-m','server.src.battle.runtime_v1','verify'), ()),
        ('legacy-archive', py('tools/runtime-archive.py','verify'), ()),
        ('native-build', node('tools/story-studio/build-runtime.dev123.js'), ('compiler',)),
        ('legacy-runtime-current', py('tools/engineering/verify-runtime.py','--profile','current'), ('core-build','native-build')),
        ('frozen-combat-regression', node('tests/.build/tests/run-ravenholdt-v35-dev3-tests.js'), ('core-build',)),
        ('battle-core-regression', node('tests/.build/tests/run-ravenholdt-m0-confirmed-tests.js'), ('core-build',)),
        ('approved-actors', node('tests/run-approved-actors.js'), ('view-build',)),
        ('turn-modes', node('tests/run-story-turn-modes.js'), ('view-build',)),
        ('scene-routing', node('tests/run-story-s35-route.js'), ('view-build',)),
        ('story-event-regression', node('tests/run-story-s34-battle.js'), ('view-build',)),
        ('story-account-regression', node('tests/run-story-s35-account.js'), ('view-build',)),
        ('account-asset-recovery', py('-m','unittest','server.src.online.test_account_service','server.src.online.test_realm_boundary','server.src.assets.test_ledger','server.src.db.test_recovery','test_online_identity','test_online_http','test_p1b2_fortress','test_p1b2_http','test_p1b2c_extensions','test_p1b2c_http','-v'), ()),
        ('authority-http', py('-m','unittest','server.src.battle.test_authority_v1','-v'), ('authority-candidate',)),
        ('studio-release', py('-m','unittest','server.src.battle.test_studio_release','-v'), ('authority-candidate',)),
        ('studio-regression', ['node','--test','--test-concurrency=1', *sorted(str(p.relative_to(ROOT)) for p in (ROOT/'tools/story-studio/tests').glob('*.test.js'))], ('compiler',)),
        ('media-audit', py('tools/launch-management/audit_assets.py'), ()),
        ('media-complete', py('tools/launch-management/audit_assets.py','--require-complete'), ()),
    ]


EXTERNAL = {
    'approval-and-baseline': 'A00 must approve cumulative handoffs and production runtime selection; not done by this tool.',
    'production-client': 'Signed Android/iOS artifacts, no debug authentication/routes, Cocos import and packaged scene inventory, device tests.',
    'production-service': 'Production DB/auth/HTTPS, secrets, regional deployment, operational recovery, load and security acceptance.',
    'production-content': 'Approved reward/economy/content versions, current story regression resolution, resource licensing and launch scope.',
    'full-regression': 'Existing engineering release suite and manual QA evidence; this audit is an incremental G0 suite, not a replacement.',
}


def summary(rows):
    counts = {s:sum(r['status']==s for r in rows) for s in ('pass','fail','blocked','not_run')}
    return counts, all(r['status']=='pass' for r in rows)


def audit(out, timeout=180):
    out=Path(out).resolve()
    if out.is_relative_to(ROOT) or out.exists(): raise ValueError('REPORT_DIR_MUST_BE_NEW_AND_OUTSIDE_PROJECT')
    out.mkdir(parents=True)
    env={**os.environ,'PYTHONUTF8':'1','PYTHONDONTWRITEBYTECODE':'1'}
    # Test fixtures are explicit, not inherited accidentally from another release.
    env.pop('RH_A05_STUDIO_FIXTURE',None)
    # Historical tests import siblings by top-level module name.
    env['PYTHONPATH']=os.pathsep.join([str(ROOT/'tests'),str(ROOT)])
    rows=[];status={}
    def save(complete=False):
        counts,passed=summary(rows)
        data={'schemaVersion':1,'profile':'G0_LAUNCH_READINESS_AUDIT','complete':complete,'counts':counts,'automatedPass':complete and passed,'productionApproved':False,'steps':rows,'externalBlockers':EXTERNAL}
        t=out/'report.json.tmp';t.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8');t.replace(out/'report.json')
        return data
    def add(label,state,**extra):
        rows.append({'id':label,'status':state,**extra});status[label]=state;save();print(label,state,flush=True)
    def run(label,cmd,deps=(),expected=None):
        if any(status.get(d)!='pass' for d in deps):
            add(label,'blocked',dependencies=list(deps));return
        start=time.monotonic();log=out/(label+'.log')
        try:
            with log.open('wb') as f:
                rc=subprocess.run(cmd,cwd=ROOT,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=timeout).returncode
        except subprocess.TimeoutExpired: rc=124
        except OSError as e: rc=127;log.write_text(str(e),encoding='utf8')
        text=log.read_text(encoding='utf8',errors='replace')
        ok=rc==0 and (expected is None or (text.strip()==expected if label=='compiler' else expected in text))
        add(label,'pass' if ok else 'fail',command=cmd,exitCode=rc,seconds=round(time.monotonic()-start,2),log=log.name)
    save()
    run('compiler',TSC+['--version'],expected='Version 5.8.2')
    with tempfile.TemporaryDirectory(prefix='rh-g0-scene-') as tmp:
        dest=Path(tmp)/'input'
        try:
            info=stage(ROOT,dest);add('scene-isolation','pass',scenes=len(info['scenes']),files=len(info['files']),omitted=info['omitted'])
        except (ValueError,OSError,KeyError,IndexError) as e: add('scene-isolation','fail',error=str(e))
        run('strict-release-input',['node','tools/verify_final_project.js','--root',str(dest)],('scene-isolation',),expected='FINAL_PROJECT_OK')
    for label,cmd,deps in steps():run(label,cmd,deps)
    # A05 unittest deliberately skips its real joint-release fixture by default.
    add('studio-real-joint-release','not_run',reason='Requires a verified real joint-release fixture; no substitute or placeholder is accepted as production evidence.')
    for key,reason in EXTERNAL.items():add(key,'not_run',reason=reason)
    return save(True)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--out',type=Path,required=True);p.add_argument('--timeout',type=int,default=180);p.add_argument('--confirm-disposable-copy',action='store_true',help='Tests compile/write generated files; use a clean, disposable checkout only.');a=p.parse_args()
    if not a.confirm_disposable_copy:p.error('run in a disposable project copy and pass --confirm-disposable-copy')
    if a.timeout<=0:p.error('timeout must be positive')
    report=audit(a.out,a.timeout);print(json.dumps(report['counts']));return 0 if report['automatedPass'] and report['productionApproved'] else 1

if __name__=='__main__':sys.exit(main())
