"""DEV122 actual Chromium rule editing and authority preview. Requires Python playwright and Chromium."""
import hashlib, json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error, re
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[3]
source=ROOT/'assets/resources/v11packs/story-dev113-approved.json'
before=hashlib.sha256(source.read_bytes()).hexdigest()
with tempfile.TemporaryDirectory(prefix='rh122-browser-') as state:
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
            page.locator('#state-tab').click();page.locator('#list button').filter(has_text='移动力降低').click()
            page.once('dialog',lambda d:d.accept('rh.draft.effect.studio_slow'));page.locator('#copy').click();page.get_by_label('名称',exact=True).fill('工坊减速');page.get_by_label('修正值',exact=True).fill('-2')
            page.locator('#skill-tab').click();page.once('dialog',lambda d:d.accept('rh.draft.skill.studio_attack'));page.locator('#new').click();page.get_by_label('名称',exact=True).fill('工坊试验攻击');page.get_by_label('目标类型').select_option('unit')
            assert page.get_by_label('攻击类型（新建默认继承）').input_value()=='CASTER_ATTACK_KIND'
            page.get_by_role('button',name='添加效果步骤',exact=True).click();page.get_by_label('对战关系').select_option('NON_DUEL');page.get_by_label('结算目标').first.select_option('query')
            page.get_by_label('添加算子').select_option('effect.apply');page.get_by_role('button',name='添加效果步骤',exact=True).click();page.get_by_label('结算目标').nth(1).select_option('query');page.get_by_label('从状态库选择').select_option('rh.draft.effect.studio_slow')
            page.get_by_role('button',name='上移',exact=True).nth(1).click();assert page.get_by_label('从状态库选择').input_value()=='rh.draft.effect.studio_slow';page.get_by_role('button',name='下移',exact=True).first.click()
            page.locator('#compile').click();page.wait_for_function("document.querySelector('#messages').textContent.includes('权威编译通过')")
            # New skills are unbound by design. Preserve the ownership guard, then bind
            # through the existing draft-only UI before exercising the real preview.
            page.get_by_role('button',name='执行权威预演',exact=True).click();page.wait_for_function("document.querySelector('#messages').textContent.includes('active skill not owned by caster')")
            page.locator('#list details select:not([multiple])').select_option('HERO:lorn')
            binding=page.locator('#list details select[multiple]')
            original_ids=binding.evaluate("el=>Array.from(el.selectedOptions,o=>o.value)")
            binding.select_option(original_ids+['rh.draft.skill.studio_attack'])
            page.locator('#list button').filter(has_text='工坊试验攻击').click()
            page.get_by_role('button',name='执行权威预演',exact=True).click();page.wait_for_function("document.querySelector('#messages').textContent.includes('两次独立执行一致')")
            assert '200 → 160' in page.locator('.trace-table').inner_text(),page.locator('.trace-table').inner_text();assert '工坊减速' in page.locator('.trace-table').inner_text()
            # Preview without saving: no draft storage exists, and original resources unchanged.
            assert not (pathlib.Path(state)/'skill-library/draft-history.json').exists()
            if os.getenv('RH122_SCREENSHOT'):
                page.locator('.trace-table').scroll_into_view_if_needed();page.screenshot(path=os.environ['RH122_SCREENSHOT'])
            page.locator('#save').click();page.wait_for_function("document.querySelector('#revision').textContent.includes('修订 1 · 已保存')")
            assert not errors,errors;browser.close()
        saved=json.loads((pathlib.Path(state)/'skill-library/draft-history.json').read_text());assert saved['revision']==1;assert len(saved['current']['skills'])==17;assert len(saved['current']['states'])==5;assert not (pathlib.Path(state)/'draft.json').exists()
        assert hashlib.sha256(source.read_bytes()).hexdigest()==before
        print('DEV122_BROWSER_PASS: actual Chromium rule composition, reorder, state reference, authority compile/preview, HP and status trace, draft persistence; approved source unchanged')
    finally:
        server.terminate();server.wait(timeout=5)
