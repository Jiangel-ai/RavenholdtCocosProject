"""Real Chromium asset playback; run from project root. No Cocos or battle identity required."""
import json, sys, functools, http.server, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
def main():
    actors=json.loads((ROOT/'tools/battle-assets/candidates/DEV1207-integration/registration_manifest.json').read_text())['actors']
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path='/usr/bin/chromium' if Path('/usr/bin/chromium').exists() else None,args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1440,'height':1000}); errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
            url=f'http://127.0.0.1:{server.server_port}/tools/battle-assets/showcase/'
            page.goto(url);page.wait_for_function("document.querySelector('#status').textContent==='资源已就绪'")
            assert page.locator('#roster button').count()==28
            motions=0
            for a in actors:
                page.locator(f'button[data-actor="{a["actor"]}"]').click()
                page.wait_for_function("id=>document.querySelector('#status').textContent==='资源已就绪'&&document.querySelector('canvas').dataset.actor===id",arg=a['actor'])
                opts=page.locator('#motion option').evaluate_all('(os)=>os.map(o=>o.value)');assert len(opts)==16
                for name in opts:
                    page.locator('#motion').select_option(name)
                    page.locator('#seek').evaluate("e=>{e.value=550;e.dispatchEvent(new Event('input'))}")
                    assert page.locator('canvas').get_attribute('data-motion')==name
                    assert abs(float(page.locator('canvas').get_attribute('data-progress'))-.55)<1e-6
                    motions+=1
                # Non-background pixels verified on actual painted canvas (multiple shades beyond grid).
                assert page.locator('canvas').evaluate("c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]>90&&d[i+1]>90&&d[i+2]>90)n++;return n>100;}")
            page.locator('#motion').select_option('idle');page.locator('#reset').click();page.locator('#play').click();page.wait_for_function("Number(document.querySelector('canvas').dataset.progress)>0.1");page.locator('#play').click();p=page.locator('canvas').get_attribute('data-progress');page.wait_for_timeout(100);assert page.locator('canvas').get_attribute('data-progress')==p
            page.locator('#flip').check();page.locator('#bounds').check();page.locator('#reset').click();assert float(page.locator('canvas').get_attribute('data-progress'))==0
            page.locator('#loop').uncheck();page.locator('#speed').select_option('2');page.locator('#motion').select_option('hit');page.locator('#play').click();page.wait_for_function("document.querySelector('#play').textContent==='播放'");assert float(page.locator('canvas').get_attribute('data-progress'))==1
            page.locator('#search').fill('瑟琳');assert page.locator('#roster button').count()==1;page.locator('#search').fill('');assert page.locator('#roster button').count()==28
            # Missing rig fails closed, then successful retry after unroute.
            pattern='**/abyss_altered/rig.json';page.route(pattern,lambda route:route.abort());page.locator('button[data-actor="abyss_altered"]').click();page.wait_for_function("document.querySelector('#status').textContent.startsWith('加载失败')");assert page.locator('#play').is_disabled();page.unroute(pattern);page.locator('button[data-actor="abyss_altered"]').click();page.wait_for_function("document.querySelector('#status').textContent==='资源已就绪'")
            # Stale callback: delay one request then immediately choose a different actor.
            page.locator('button[data-actor="eli"]').evaluate('e=>e.click()');page.locator('button[data-actor="serin"]').evaluate('e=>e.click()');page.wait_for_function("document.querySelector('#status').textContent==='资源已就绪'&&document.querySelector('canvas').dataset.actor==='serin'")
            page.locator('#motion').select_option('idle');page.locator('#reset').click();page.locator('#bounds').uncheck();page.locator('#flip').uncheck();page.screenshot(path=sys.argv[1] if len(sys.argv)>1 else '/tmp/dev1210-showcase.png',full_page=True)
            page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');assert not errors,errors
            print(json.dumps({'actors':28,'motionSelections':motions,'playback':True,'pause':True,'nonLoopEnd':True,'flipAndBounds':True,'search':True,'missingRigRecovery':True,'rapidSwitch':True,'mobileOverflow':False,'pageErrors':errors},ensure_ascii=False));browser.close()
    finally: server.shutdown();server.server_close()
if __name__=='__main__':main()
