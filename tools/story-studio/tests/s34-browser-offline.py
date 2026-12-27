"""Optional DOM test: Chromium + Playwright. Uses in-memory API fixture, not real HTTP."""
import json, os, re, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[3]
public=root/'tools/story-studio/public'
bootstrap=json.loads(subprocess.check_output(['node','-e',"const c=require('./tools/story-studio/core');const p=c.published();console.log(JSON.stringify({...p,publishedFingerprint:p.baseFingerprint,characters:c.characterLibrary(),assets:c.assets(),presentations:c.presentationRegistry()}))"],cwd=root,text=True))
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':900}); errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content(re.sub(r'<script\b[^>]*>.*?</script>','',(public/'index.html').read_text(),flags=re.S))
    page.add_style_tag(content=(public/'style.css').read_text())
    page.evaluate('''b=>{window.fixture=b;window.saved=null;window.fetch=async(url,opts)=>{let data=b;if(url.endsWith('/presentations/story/save')){const x=JSON.parse(opts.body);window.saved=x;const r=structuredClone(b.presentations);const c=r.characters.find(c=>c.id===x.id);c.legacyPortraits=x.legacyPortraits;c.slots.story=x.profile;b.presentations=r;data={saved:true,registry:r};}else if(url.endsWith('/presentations/inspect'))data={exists:true,version:'4.1 fixture',motions:['speak'],expressions:[],dependencies:[{type:'Atlas',path:'story/fixture.atlas',exists:false}],warnings:['fixture only']};else if(url.endsWith('/presentations'))data={registry:b.presentations};else if(url.endsWith('/draft'))data={saved:true};return {ok:true,json:async()=>data};};}''',bootstrap)
    for name in ['story-layout.js','battlefield.js','presentation-preview.js','app.js','scenario.js']:
        page.add_script_tag(content=(public/name).read_text())
    page.wait_for_function("document.querySelector('#currentSection').textContent.includes('0-1')")
    page.locator('[data-action="character-library"]').first.click()
    page.locator('[data-action="presentation-library"]').click()
    page.locator('#presentationKind').select_option('spine')
    page.locator('#presentationModel').fill('story/fixture.json')
    page.locator('[data-action="presentation-inspect"]').click()
    page.locator('#presentationReport').get_by_text('缺失 Atlas：story/fixture.atlas').wait_for()
    page.locator('[data-action="presentation-add-map"][data-field="motions"]').click()
    row=page.locator('#presentationMapMotions [data-presentation-row]').last
    row.locator('[data-map-key]').fill('talk');row.locator('[data-map-value]').fill('speak')
    page.locator('[data-action="presentation-sample"]').click()
    assert 'talk → speak' in page.locator('#presentationSampleResult').inner_text()
    assert page.locator('#presentationSampleResult img').count()==1
    page.locator('#presentationSampleDim').check();page.locator('[data-action="presentation-sample"]').click();assert page.locator('#presentationSampleResult img.dimmed').count()==1
    page.once('dialog',lambda d:d.dismiss());page.locator('#presentationCharacter').select_option('elia');assert page.locator('#presentationCharacter').input_value()=='lorn'
    page.locator('[data-action="presentation-save"]').click();page.wait_for_function('window.saved!==null')
    assert page.evaluate('window.saved.profile.motions.talk')=='speak'
    assert page.locator('#presentationSlot').count()==0
    page.locator('[data-action="close-modal"]').last.click()
    page.evaluate('''()=>{const line=currentLines()[0];line.cast=[{characterId:'lorn',expression:'normal',portrait:'ravenholdt/portraits/lorn',position:{x:0,y:0,scale:1},motion:'talk'}];line.speakerCharacterId='lorn';renderAll();}''')
    page.locator('.presentation-preview-details summary').click();assert 'talk → speak' in page.locator('#presentationPreviewSummary').inner_text()
    page.locator('#presentationEnableDynamic').check();assert '无可用适配器' in page.locator('#presentationPlaybackStatus').inner_text()
    page.evaluate('''()=>{window.disposed=0;StoryPresentationPreview.register('spine',{mount(host,req){host.textContent='mock first frame';return {dispose(){window.disposed++}};}});renderStage();}''')
    page.wait_for_function("document.querySelector('#presentationPlaybackStatus').textContent.includes('动态首帧就绪')")
    assert page.locator('.presentation-dynamic-host').count()==1
    page.locator('#presentationEnableDynamic').uncheck();assert page.locator('.presentation-dynamic-host').count()==0;assert page.evaluate('window.disposed')==1
    # Actual joint editor DOM: changing a cast action updates shared script, not the rules.
    page.evaluate('''()=>{const l=structuredClone(currentLines()[0]);currentScript().combatEvents.push({id:'fixture-presentation',when:{kind:'battleStart'},lines:[l]});s32.node=state.selected;s32.source={scenarioId:'story.0-1',map:'fixture.tmx',maxRounds:10,seed:1,fixedUnitIds:[],nonCombatantIds:[],reserve:[],events:[{id:'fixture-rule',when:{kind:'battleStart'},presentationId:'fixture-presentation',actions:[]}],victory:[],defeat:[]};s32.map={objects:[]};s32.candidate='fixture-candidate';s32.openEvent=0;window.rulesBefore=JSON.stringify(s32.source);renderScenario();}''')
    field=page.locator('[data-dialogue-field="motion"][data-actor-index="0"]')
    assert field.input_value()=='talk'
    assert 'talk → speak' in page.locator('.presentation-joint-preview').inner_text()
    field.fill('nod');assert 'nod' in page.locator('.presentation-joint-preview').inner_text()
    assert page.evaluate("currentScript().combatEvents.find(x=>x.id==='fixture-presentation').lines[0].cast[0].motion")=='nod'
    assert page.evaluate('JSON.stringify(s32.source)===window.rulesBefore')
    assert page.evaluate('s32.candidate===null') and page.locator('[data-action="scenario-publish"]').is_disabled()
    assert '有未校验对白修改' in page.locator('#s32Report').inner_text()
    assert not errors,errors
    print('PASS: Chromium offline DOM — visual mappings, model report, static sample, dim, dirty switch, story-only save, stage summary, mock adapter first-frame/cleanup, joint cast fields. No real HTTP or SDK.')
    browser.close()
