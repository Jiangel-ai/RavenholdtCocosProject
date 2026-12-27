#!/usr/bin/env python3
"""Explicit engineering gates; no production deployment or publication."""
import argparse,json,os,re,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PY=sys.executable
TSC=['node','node_modules/typescript/bin/tsc']
def ts(name):return TSC+['-p','tests/tsconfig.'+name+'.json','--pretty','false']
def node(path):return ['node',path]
def commands(mode):
    base=[('compiler',TSC+['--version']),('core-build',ts('core')),('session-build',TSC+['-p','tests/tsconfig.session.json','--pretty','false']),('view-typecheck',ts('view')),('native-build',node('tools/story-studio/build-runtime.dev123.js')),('runtime-bytes',[PY,'tools/engineering/verify-runtime.py','--profile','current']),('legacy-archive',[PY,'tools/runtime-archive.py','verify']),('battle-assets',[PY,'tools/battle-assets/compile.py','--check']),('battle-assets-tests',[PY,'-m','unittest','tests.test_battle_asset_pipeline','tests.test_dev1171_gait','tests.test_dev1168_assets','tests.test_dev1169_assets','-v']),('character-production',[PY,'tools/battle-assets/characters/check.py']),('character-intake-tests',[PY,'-m','unittest','tests.test_character_production','-v']),('structure',node('tools/verify_final_project.js')),('acg-sync',node('tools/story-studio/build-acg-client.js')+['--check']),('layout-sync',node('tools/story-studio/build-layout.js')+['--check'])]
    if mode=='build':return base
    quick=base+[('audit-selftest',[PY,'tools/architecture-audit/test_audit.py']),('archive-test',[PY,'-m','unittest','tests.test_dev132_archive','-v']),('overlay-test',['node','--test','tools/story-studio/tests/dev132-overlay.test.js']),('dev102',node('tests/.build/tests/run-ravenholdt-v35-dev102-tests.js')),('dev101',node('tests/.build/tests/run-ravenholdt-v35-dev101-tests.js')),('view-build',ts('view-run')),('session-test',node('tests/.build-session/tests/run-battle-session-v1-tests.js')),('session-scope',[PY,'-m','unittest','tests.test_battle_session_contract','-v']),('route',node('tests/run-story-s35-route.js')),('ui',node('tests/run-ravenholdt-v35-dev111-ui.js'))]
    if mode=='quick':return quick
    devs=sorted(p.stem for p in (ROOT/'tests').glob('run-ravenholdt-v35-dev*-tests.ts'))
    smoke=json.loads((ROOT/'package.json').read_text(encoding='utf8'))['scripts']['test:battle-smoke']
    smoke_paths=re.findall(r'node (tests/\.build/tests/[\w-]+\.js)',smoke)
    if not devs or not smoke_paths:raise RuntimeError('missing regression inventory')
    skip={'run-ravenholdt-v35-dev102-tests','run-ravenholdt-v35-dev101-tests'}
    full=quick+[(x,node('tests/.build/tests/'+x+'.js')) for x in devs if x not in skip]+[(Path(x).stem,node(x)) for x in smoke_paths]
    full += [('fortress-build',ts('fortress')),('fortress-simulation',node('tests/.build-fortress/tests/run-fortress-simulation.js')),('fortress-content',node('tests/.build-fortress/tests/run-fortress-content-validate.js')),('fortress-authority',node('tests/.build-fortress/tests/run-fortress-authority.js')),('fortress-view',node('tests/.build-view-run/tests/run-fortress-view.js')),('e2e-build',ts('e2e')),('fortress-e2e',node('tests/.build-e2e/tests/run-fortress-e2e.js')),('tables-build',ts('tables')),('fortress-tables',node('tests/.build-tables/tests/run-fortress-tables.js'))]
    full += [('studio-all',['node','--test','--test-concurrency=1']+sorted(str(p.relative_to(ROOT)) for p in (ROOT/'tools/story-studio/tests').glob('*.test.js'))),('server-regression',[PY,'-m','unittest','tests.test_p2_battle','tests.test_p2b_story','tests.test_dev112_server','tests.test_dev113_server','tests.test_dev113p_server','-v'])]
    if mode=='full':return full
    return full+[('browser-121',[PY,'tools/story-studio/tests/dev121-browser.py']),('browser-122',[PY,'tools/story-studio/tests/dev122-browser.py']),('browser-123',[PY,'tools/story-studio/tests/dev123-browser.py']),('performance',node('tools/engineering/benchmark.cjs'))]
def main():
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['build','quick','full','release']);p.add_argument('--list',action='store_true');p.add_argument('--report',type=Path);a=p.parse_args();plan=commands(a.mode)
    if a.list:print(json.dumps(plan,ensure_ascii=False,indent=2));return 0
    if not (ROOT/TSC[1]).is_file():p.error('locked TypeScript missing: run npm ci')
    version=subprocess.check_output(TSC+['--version'],cwd=ROOT,text=True).strip()
    if version!='Version 5.8.2':p.error('expected TypeScript 5.8.2, got '+version)
    env={**os.environ,'PYTHONUTF8':'1','PYTHONDONTWRITEBYTECODE':'1'}
    result={'mode':a.mode,'compiler':version,'steps':[],'externalAcceptance':'NOT_RUN: Cocos GPU/mobile/production','plannedSteps':len(plan)}
    code=0
    for label,cmd in plan:
        print('=== '+label,flush=True);t=time.perf_counter()
        try:rc=subprocess.run(cmd,cwd=ROOT,env=env,timeout=360).returncode
        except subprocess.TimeoutExpired:rc=124
        except OSError as e:print(e,file=sys.stderr);rc=127
        result['steps'].append({'step':label,'command':cmd,'exitCode':rc,'seconds':round(time.perf_counter()-t,3)})
        if a.report:a.report.write_text(json.dumps({**result,'passed':False},indent=2)+'\n',encoding='utf8')
        if rc:code=rc;break
    result['passed']=code==0
    if a.report:a.report.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
    print('GATE_'+('PASS' if not code else 'FAIL'),len(result['steps']),'/',len(plan),flush=True);return min(abs(code),125)
if __name__=='__main__':sys.exit(main())
