"""Actual Chromium UI with a live localhost HTTP bridge in restricted CI."""
import hashlib,json,os,pathlib,re,subprocess,tempfile,urllib.request,urllib.error
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[3]
source=ROOT/'assets/resources/v11packs/story-dev113-approved.json';before=hashlib.sha256(source.read_bytes()).hexdigest()
with tempfile.TemporaryDirectory(prefix='rh123-browser-') as state:
    js="const core=require('./tools/story-studio/core');const s=require('./tools/story-studio/server').createServer({...core,STATE:process.argv[1],loadDraft:()=>null});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"
    server=subprocess.Popen(['node','-e',js,state],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        url='http://127.0.0.1:'+server.stdout.readline().strip();public=ROOT/'tools/story-studio/public'
        def request(route,options):
            req=urllib.request.Request(url+route,data=options.get('body','').encode() if options.get('method')=='POST' else None,headers=options.get('headers',{}),method=options.get('method','GET'))
            try:
                with urllib.request.urlopen(req,timeout=60) as r:return {'status':r.status,'body':json.loads(r.read())}
            except urllib.error.HTTPError as e:return {'status':e.code,'body':json.loads(e.read())}
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);page=browser.new_page(viewport={'width':1440,'height':1000});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.expose_function('httpBridge',request);page.set_content(re.sub(r'<script\b[^>]*>.*?</script>','',(public/'joint-release.html').read_text(),flags=re.S));page.add_style_tag(content=(public/'skill-library.css').read_text());page.evaluate("()=>{window.fetch=async(path,opts={})=>{const r=await window.httpBridge(path,opts);return {ok:r.status>=200&&r.status<300,status:r.status,json:async()=>r.body};};}");page.add_script_tag(content=(public/'joint-release-ui.js').read_text());page.wait_for_function("document.querySelector('#status').textContent.includes('已读取本地版本')")
            page.locator('#compile-joint').click();page.wait_for_function("document.querySelector('#status').textContent.includes('联合校验通过')",timeout=60000);assert page.locator('#publish-joint').is_disabled();candidate=json.loads(page.locator('#candidate').inner_text());assert candidate['skillCount']==16 and candidate['stateCount']==4
            if os.getenv('RH123_SCREENSHOT'):page.screenshot(path=os.environ['RH123_SCREENSHOT'],full_page=True)
            page.locator('#confirm-publish').check();page.locator('#publish-joint').click();page.wait_for_function("document.querySelector('#status').textContent.includes('本地版本发布成功')",timeout=60000);assert candidate['candidate'] in page.locator('#active').inner_text()
            page.locator('#commands').fill(json.dumps({'commands':[{'type':'act','unitId':'story.0-1.lorn','kind':'cast','options':{'skillId':'rh.lorn.bash','target':{'kind':'unit','unitId':'bandit.leader.1'},'autoApproach':True}}]}));page.locator('#replay-joint').click();page.wait_for_function("document.querySelector('#status').textContent.includes('权威重放及存档恢复一致')",timeout=60000);trace=json.loads(page.locator('#trace').inner_text());assert trace['restored'] and any(e['type']=='damage.applied' for e in trace['state']['battle']['events'])
            page.once('dialog',lambda d:d.accept());page.locator('#restore-joint').click();page.wait_for_function("document.querySelector('#status').textContent.includes('已恢复选中本地版本')",timeout=60000);assert not errors,errors;browser.close()
        assert hashlib.sha256(source.read_bytes()).hexdigest()==before;assert json.loads((pathlib.Path(state)/'joint-releases/active.json').read_text())['id']==candidate['candidate'];print('DEV123_BROWSER_PASS: Chromium joint compile, explicit publication, actual tactical replay, restore, approved source unchanged')
        if os.getenv('RH123_TRACE'):pathlib.Path(os.environ['RH123_TRACE']).write_text(json.dumps({'candidate':candidate,'replay':trace},ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    finally:server.terminate();server.wait(timeout=5)
