"""Actual Chromium UI smoke test. Requires Python playwright and Chromium."""
import hashlib, json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error, re
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[3]
source=ROOT/'assets/resources/v11packs/story-dev113-approved.json'
before=hashlib.sha256(source.read_bytes()).hexdigest()
with tempfile.TemporaryDirectory(prefix='rh121-browser-') as state:
    js="const core=require('./tools/story-studio/core');const s=require('./tools/story-studio/server').createServer({...core,STATE:process.argv[1]});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"
    server=subprocess.Popen(['node','-e',js,state],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    try:
        port=int(server.stdout.readline().strip());url=f'http://127.0.0.1:{port}'
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':1440,'height':1000},accept_downloads=True)
            # Restricted CI Chromium blocks loopback navigation. Render the actual assets,
            # forwarding browser fetch calls to the live HTTP server via Python.
            public=ROOT/'tools/story-studio/public'
            def request(route,options):
                req=urllib.request.Request(url+route, data=options.get('body','').encode() if options.get('method')=='POST' else None, headers=options.get('headers',{}),method=options.get('method','GET'))
                try:
                    with urllib.request.urlopen(req,timeout=10) as r:return {'status':r.status,'body':json.loads(r.read())}
                except urllib.error.HTTPError as e:return {'status':e.code,'body':json.loads(e.read())}
            def open_page():
                pg=ctx.new_page();pg.expose_function('httpBridge',request)
                pg.set_content(re.sub(r'<script\b[^>]*>.*?</script>','',(public/'skill-library.html').read_text(),flags=re.S))
                pg.add_style_tag(content=(public/'skill-library.css').read_text());pg.evaluate("()=>{window.fetch=async(path,opts={})=>{const r=await window.httpBridge(path,opts);return {ok:r.status>=200&&r.status<300,status:r.status,json:async()=>r.body};};}");pg.add_script_tag(content=(public/'skill-library-ui.js').read_text());return pg
            page=open_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.wait_for_function("document.querySelectorAll('#list button').length===16")
            assert page.locator('#list button').count()==16
            page.locator('#state-tab').click();assert page.locator('#list button').count()==4
            page.locator('#list button').filter(has_text='移动力降低').click();assert '断路重斩' in page.locator('#refs').inner_text() and '截路箭' in page.locator('#refs').inner_text()
            page.once('dialog',lambda d:d.accept('rh.draft.effect.browser_slow'));page.locator('#copy').click();page.get_by_label('名称',exact=True).fill('浏览器减速副本');page.get_by_label('修正值',exact=True).fill('-2');assert page.locator('#list button').count()==5
            page.locator('#skill-tab').click();page.locator('#list button').filter(has_text='断路重斩').click();page.once('dialog',lambda d:d.accept('rh.draft.skill.browser_attack'));page.locator('#copy').click();page.get_by_label('名称',exact=True).fill('浏览器重斩副本');page.get_by_label('从状态库选择').select_option('rh.draft.effect.browser_slow');assert page.get_by_label('攻击类型（新建默认继承）').input_value()=='CASTER_ATTACK_KIND'
            page.locator('#save').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 1 · 已保存')");assert 'added' in page.locator('#diff').inner_text()
            page.locator('#state-tab').click();page.locator('#list button').filter(has_text='浏览器减速副本').click();assert '浏览器重斩副本' in page.locator('#refs').inner_text();page.locator('#delete').click();assert '仍被引用' in page.locator('#messages').inner_text()
            stale=open_page();stale.wait_for_function("document.querySelector('#revision').textContent.includes('修订 1')")
            page.get_by_label('修正值',exact=True).fill('-3');page.locator('#save').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 2 · 已保存')")
            stale.get_by_label('名称',exact=True).fill('旧窗口改名');stale.locator('#save').click();stale.wait_for_function("document.querySelector('#messages').textContent.includes('DRAFT_CONFLICT_RELOAD')")
            with page.expect_download() as download:page.locator('#export').click()
            exported=download.value.path();draft=json.loads(pathlib.Path(exported).read_text());assert len(draft['skills'])==17 and len(draft['states'])==5
            # Restore rev 1, then import exported rev 2 as a new draft; ensure not automatically persisted.
            page.locator('#history').select_option('1');page.once('dialog',lambda d:d.accept());page.locator('#restore').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 3 · 已保存')");assert page.get_by_label('修正值',exact=True).input_value()=='-2'
            page.once('dialog',lambda d:d.accept());page.locator('#import').set_input_files(str(exported));page.wait_for_function("document.querySelector('#revision').textContent.includes('未保存')");page.locator('#list button').filter(has_text='浏览器减速副本').click();assert page.get_by_label('修正值',exact=True).input_value()=='-3'
            page.locator('#save').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 4 · 已保存')")
            # Actual blank state and skill creation, including default attack mode.
            page.once('dialog',lambda d:d.accept('rh.draft.effect.new'));page.locator('#new').click();page.get_by_label('名称',exact=True).fill('新建状态测试');page.locator('#skill-tab').click();page.once('dialog',lambda d:d.accept('rh.draft.skill.new'));page.locator('#new').click();page.get_by_label('名称',exact=True).fill('新建技能测试');page.get_by_role('button',name='添加已有状态步骤').click();page.get_by_label('从状态库选择').select_option('rh.draft.effect.new');page.locator('#save').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 5 · 已保存')")
            assert not errors,errors
            if os.getenv('RH121_SCREENSHOT'):page.screenshot(path=os.environ['RH121_SCREENSHOT'],full_page=True)
            browser.close()
        saved=json.loads((pathlib.Path(state)/'skill-library/draft-history.json').read_text());assert saved['revision']==5;assert len(saved['current']['skills'])==18;assert len(saved['current']['states'])==6;assert not (pathlib.Path(state)/'draft.json').exists()
        assert hashlib.sha256(source.read_bytes()).hexdigest()==before
        print('DEV121_BROWSER_PASS: Chromium actual DOM + live HTTP bridge; load, copy, reference, delete block, save, conflict, export/import, restore, new objects, source unchanged')
    finally:
        server.terminate();server.wait(timeout=5)
