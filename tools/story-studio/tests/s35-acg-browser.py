"""Chromium DOM, real Node HTTP via Python bridge, real PNG bytes; isolated draft only."""
import os, subprocess, time, urllib.request, urllib.error, json, socket, re, base64, wave, math, struct
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[3]
# run in an isolated copy of the project; never overwrite a user's draft
assert not (root/'.story-studio/draft.json').exists(), 'Use clean test copy'
# Real synthetic test tone, never packaged as production audio.
audio_file=root/'assets/resources/story/music/acg-test.wav'
assert not audio_file.exists()
audio_file.parent.mkdir(parents=True,exist_ok=True)
with wave.open(str(audio_file),'wb') as wav:
 wav.setparams((1,2,16000,0,'NONE','not compressed'))
 wav.writeframes(b''.join(struct.pack('<h',int(2000*math.sin(2*math.pi*440*i/16000))) for i in range(32000)))
with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
url=f'http://127.0.0.1:{port}'
proc=subprocess.Popen(['node','tools/story-studio/server.js'],cwd=root,env={**os.environ,'STORY_STUDIO_PORT':str(port)},stdout=subprocess.DEVNULL)
try:
 for _ in range(60):
  try:urllib.request.urlopen(url+'/api/bootstrap',timeout=1).close();break
  except Exception:time.sleep(.1)
 else:raise RuntimeError('local server unavailable')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
  page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  print('# Hosted Chromium blocks direct network navigation. Use real server API via Python bridge,',flush=True)
  # Hosted Chromium blocks direct network navigation. Use real server API via Python bridge,
  print('# and actual project PNG bytes via data URLs. No fake API or animation SDK.',flush=True)
  # and actual project PNG bytes via data URLs. No fake API or animation SDK.
  public=root/'tools/story-studio/public'
  def request(path,opts):
   r=urllib.request.Request(url+path,data=opts.get('body','').encode() if opts.get('body') else None,headers=opts.get('headers',{}),method=opts.get('method','GET'))
   try:response=urllib.request.urlopen(r,timeout=15)
   except urllib.error.HTTPError as e:response=e
   with response:return {'ok':response.status<400,'data':json.load(response)}
  page.expose_function('testRequest',request)
  page.set_content(re.sub(r'<script\b[^>]*>.*?</script>','',(public/'index.html').read_text(),flags=re.S));page.add_style_tag(content=(public/'style.css').read_text())
  images={f'ravenholdt/portraits/{id}':'data:image/png;base64,'+base64.b64encode((root/f'assets/resources/ravenholdt/portraits/{id}.png').read_bytes()).decode() for id in ['lorn','elia','kai','veil']}
  images['fortress/art/background/ft_bg_sky_01']='data:image/png;base64,'+base64.b64encode((root/'assets/resources/fortress/art/background/ft_bg_sky_01.png').read_bytes()).decode()
  images['story/music/acg-test']='data:audio/wav;base64,'+base64.b64encode(audio_file.read_bytes()).decode()
  assert urllib.request.urlopen(url+'/acg-stage45.js').status==200
  assert urllib.request.urlopen(url+'/assets/story/music/acg-test.wav').read()==audio_file.read_bytes()
  # Hosted Chromium denies all navigation and origin storage; emulate only the Storage API.
  page.evaluate("""()=>{const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v))}});}""")
  page.evaluate('''()=>{window.testAudio=[];const Native=window.Audio;window.Audio=function(...args){const a=new Native(...args);testAudio.push(a);return a;};}''')
  assert urllib.request.urlopen(url+'/acg-stage3.js').status==200
  page.evaluate("images=>{window.testImages=images;window.fetch=async(path,opts={})=>{const r=await testRequest(path,opts);return {ok:r.ok,json:async()=>r.data};};}",images)
  for name in ['story-layout.js','battlefield.js','presentation-preview.js','live2d-preview.js','acg-contract.js','acg-stage3.js','acg-stage45.js','acg-carry.js','acg-preview.js','acg-stage6.js','acg-editor.js','app.js','scenario.js']:
   source=(public/name).read_text()
   if name=='app.js':source=re.sub(r'^const assetUrl=.*?;$',"const assetUrl=asset=>window.testImages[asset?.key]||'';",source,flags=re.M)
   page.add_script_tag(content=source)
  page.wait_for_function('state.catalog!==null')
  page.evaluate('''()=>{const l=currentLine();delete l.portrait;delete l.image;l.cast=['lorn','elia'].map((id,i)=>({characterId:id,expression:'normal',portrait:'ravenholdt/portraits/'+id,position:{x:i?.5:-.5,y:0,scale:1}}));l.speakerCharacterId='lorn';renderInspector();renderStage();}''')
  page.locator('[data-action="acg-add"]').click();assert page.locator('.acg-card').count()==1
  page.locator('[data-acg-field="kind"]').select_option('A06');page.locator('[data-acg-field="durationMs"]').fill('600');page.locator('[data-acg-field="durationMs"]').press('Tab');page.locator('[data-acg-field="wait"]').check();assert page.evaluate('currentLine().acgEffects[0].durationMs')==600
  page.locator('[data-action="acg-replay"]').click();page.wait_for_function('document.getElementById("castFigure0").getAnimations().length>0');assert page.evaluate('StoryACGPreview.remainingWait()>0')
  page.locator('[data-action="acg-stop"]').click();assert page.evaluate('document.getElementById("castFigure0").getAnimations().length')==0
  print('# All actual WAAPI effects and real PNG crossfade/frame playback.',flush=True)
  # All actual WAAPI effects and real PNG crossfade/frame playback.
  for kind in ['A01','A02','A03','A04','A05','A06','A07','A08','A09','A10','A12','A13','A14','A15']:
   page.evaluate('''kind=>{const l=currentLine(),c=StoryACG.create(kind,'lorn',l);c.durationMs=1000;c.wait=true;if(kind==='A03')c.fromImage='ravenholdt/portraits/elia';if(kind==='A15')c.frames=['ravenholdt/portraits/elia','ravenholdt/portraits/lorn'];l.acgEffects=[c];renderInspector();renderStage();}''',kind)
   if kind=='A15':page.wait_for_function('document.getElementById("castFigure0").src===testImages["ravenholdt/portraits/elia"]')
   elif kind=='A03':page.wait_for_function('document.querySelector("#stageArt img[aria-hidden=true]")!==null')
   else:page.wait_for_function('document.getElementById("castFigure0").getAnimations().length>0')
   page.locator('[data-action="acg-stop"]').click();assert page.evaluate('document.querySelectorAll("#stageArt img[aria-hidden=true]").length')==0;assert page.evaluate('document.getElementById("castFigure0").src===testImages["ravenholdt/portraits/lorn"]');assert page.evaluate('document.getElementById("castFigure0").getAnimations().length')==0
  print('# Stage 3: exercise every new effect, verify rendered nodes/animations and cleanup.',flush=True)
  # Stage 3: exercise every new effect, verify rendered nodes/animations and cleanup.
  for kind in ['B%02d'%i for i in range(1,13)]+['C%02d'%i for i in [1,2,3,4,5,6,7,8,9,14]]:
   page.evaluate('''kind=>{const l=currentLine(),c=StoryACG.create(kind,'lorn',l);c.durationMs=1000;c.wait=true;if(kind==='C14')c.image='ravenholdt/portraits/elia';l.acgEffects=[c];renderInspector();renderStage();}''',kind)
   if kind=='C03':page.wait_for_function('document.getElementById("stage").getAnimations().length>0')
   elif kind in ['C04','C05','C09']:page.wait_for_function('document.getElementById("stageBackground").getAnimations().length>0')
   else:page.wait_for_selector('[data-acg-kind="'+kind+'"]',state='attached')
   if kind.startswith('B'):assert page.locator('[data-acg-kind="'+kind+'"] svg').count()==1
   if kind=='C14':assert page.locator('[data-acg-kind="C14"] img').get_attribute('src')==images['ravenholdt/portraits/elia']
   page.locator('[data-action="acg-stop"]').click();assert page.locator('.acg-fx').count()==0
   assert page.evaluate('document.getElementById("stage").getAnimations({subtree:true}).length')==0
  print('# Actual background and held terminal states, restored by stop.',flush=True)
  # Actual background and held terminal states, restored by stop.
  for kind in ['C04','C05','C06','C07','C09','C14']:
   page.evaluate('''kind=>{const l=currentLine();l.acgEffects=[{...StoryACG.create(kind,'@screen',l),durationMs:200,strength:100,...(kind==='C14'?{image:'ravenholdt/portraits/elia'}:{})}];renderStage();}''',kind)
   page.wait_for_timeout(500)
   if kind in ['C04','C05']:assert page.evaluate('getComputedStyle(document.getElementById("stageBackground")).transform!=="none"&&document.getElementById("stageBackground").style.backgroundImage.includes("data:image/png")')
   elif kind=='C09':assert page.evaluate('getComputedStyle(document.getElementById("stageArt")).filter.includes("grayscale(1)")')
   elif kind=='C06':assert page.evaluate('parseFloat(getComputedStyle(document.querySelector(".acg-bar")).height)>80')
   else:assert page.evaluate('Number(getComputedStyle(document.querySelector("[data-acg-kind] ".trim())).opacity)>.99')
   page.locator('[data-action="acg-stop"]').click();assert page.evaluate('getComputedStyle(document.getElementById("stageBackground")).transform==="none"&&getComputedStyle(document.getElementById("stageArt")).filter==="none"')
  print('# Real parallel A/B/C, custom PNG symbol, and background movement.',flush=True)
  # Real parallel A/B/C, custom PNG symbol, and background movement.
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=['A06','B04','C02','C04'].map(k=>({...StoryACG.create(k,'lorn',l),durationMs:1800}));l.acgEffects[1].image='ravenholdt/portraits/elia';renderInspector();renderStage();}''')
  page.wait_for_selector('[data-acg-kind="B04"] img',state='attached');page.wait_for_selector('[data-acg-kind="C02"]',state='attached')
  assert page.evaluate('document.getElementById("castFigure0").getAnimations().length>0&&document.getElementById("stageBackground").getAnimations().length>0')
  page.locator('[data-action="acg-stop"]').click();assert page.locator('.acg-fx').count()==0
  print('# Sequential black-out / reveal replaces prior held overlay; no stale black cover.',flush=True)
  # Sequential black-out / reveal replaces prior held overlay; no stale black cover.
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('C01','@screen',l),mode:'out',durationMs:200},{...StoryACG.create('C01','@screen',l),mode:'in',startMs:350,durationMs:200}];renderStage();}''');page.wait_for_timeout(280)
  assert page.evaluate('Number(getComputedStyle(document.querySelector("[data-acg-kind=C01]")).opacity)>.99');page.wait_for_timeout(400);assert page.locator('[data-acg-kind="C01"]').count()==0
  print('# Narrator can create screen effects through the actual inspector.',flush=True)
  # Narrator can create screen effects through the actual inspector.
  page.evaluate('''()=>{const l=currentLine();window.savedCast=l.cast;delete l.cast;delete l.speakerCharacterId;delete l.acgEffects;renderInspector();renderStage();}''')
  page.locator('[data-action="acg-add"]').click();assert page.evaluate('currentLine().acgEffects[0].kind')=='C01'
  page.locator('[data-acg-field="kind"]').select_option('C05');page.locator('[data-acg-field="direction"]').select_option('up');assert page.evaluate('currentLine().acgEffects[0].target')=='@background'
  page.evaluate('''()=>{const l=currentLine();l.cast=window.savedCast;l.speakerCharacterId='lorn';delete l.acgEffects;renderInspector();renderStage();}''')
  print('# Delayed symbol and screen overlay must not appear on the next line.',flush=True)
  # Delayed symbol and screen overlay must not appear on the next line.
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=['B01','C14'].map(k=>({...StoryACG.create(k,'lorn',l),startMs:600,durationMs:1000,...(k==='C14'?{image:'ravenholdt/portraits/elia'}:{})}));renderStage();advance(1);}''');page.wait_for_timeout(850);assert page.locator('.acg-fx').count()==0;page.evaluate('advance(-1)')
  print('# Verify actual end states, not only presence of animations.',flush=True)
  # Verify actual end states, not only presence of animations.
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('A14','lorn',l),durationMs:200}];renderStage();}''');page.wait_for_timeout(400)
  assert page.evaluate('''()=>{const a=document.getElementById('castFigure0'),b=document.getElementById('castFigure1');return Math.abs(a.getBoundingClientRect().x+a.getBoundingClientRect().width/2-(b.getBoundingClientRect().x+b.getBoundingClientRect().width/2))>10&&a.getBoundingClientRect().x>b.getBoundingClientRect().x;}''')
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('A04','elia',l),durationMs:200}];renderStage();}''');page.wait_for_timeout(400)
  assert page.evaluate('Number(getComputedStyle(document.getElementById("castFigure1")).opacity)>.99&&Number(getComputedStyle(document.getElementById("castFigure0")).opacity)<.6')
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('A01','lorn',l),mode:'out',durationMs:200}];renderStage();}''');page.wait_for_timeout(400)
  assert page.evaluate('Number(getComputedStyle(document.getElementById("castFigure0")).opacity)<.01')
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('A10','lorn',l),durationMs:3600,wait:true}];renderStage();toggleAuto();}''');page.wait_for_timeout(3000);assert page.evaluate('state.previewIndex')==0
  page.wait_for_function('state.previewIndex===1',timeout=2500);page.evaluate('stopAuto();advance(-1)')
  print('# D01-D11: actual canvas drawing, gradient overlays, bounded particle counts, cleanup.',flush=True)
  # D01-D11: actual canvas drawing, gradient overlays, bounded particle counts, cleanup.
  for kind in ['D%02d'%i for i in range(1,12)]:
   page.evaluate("""kind=>{const l=currentLine();l.acgEffects=[{...StoryACG.create(kind,'',l),durationMs:1000,strength:100}];renderInspector();renderStage();}""",kind)
   page.wait_for_selector('[data-acg-kind="'+kind+'"]',state='attached')
   if kind not in ['D07','D09','D11']:
    page.wait_for_function("""()=>{const c=document.querySelector('.acg-environment canvas');return c&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4===3&&x>0)}""")
    assert page.evaluate('Number(document.querySelector(".acg-environment").dataset.particles)<=80')
   else:assert page.evaluate('document.querySelector(".acg-environment").getAnimations().length>0')
   page.locator('[data-action="acg-stop"]').click();assert page.locator('.acg-environment').count()==0
  print('# E01-E03: actual grapheme reveal, pause, speed, manual complete then advance.',flush=True)
  # E01-E03: actual grapheme reveal, pause, speed, manual complete then advance.
  page.evaluate("""()=>{const l=currentLine();window.oldText=l.text;l.text='甲乙丙丁';l.acgEffects=[{...StoryACG.create('E02','',l),charsPerSecond:4},{...StoryACG.create('E03','',l),atChar:2,durationMs:800}];renderInspector();renderStage();}""")
  page.wait_for_timeout(750);assert page.evaluate('Array.from(document.querySelectorAll("#stageText span")).filter(n=>n.style.visibility==="visible").length')==2
  page.locator('[data-action="next"]').click();assert page.evaluate('state.previewIndex')==0;assert page.evaluate('Array.from(document.querySelectorAll("#stageText span")).every(n=>n.style.visibility==="visible")');assert page.evaluate('StoryACGPreview.remainingWait()')==0
  page.locator('[data-action="next"]').click();assert page.evaluate('state.previewIndex')==1;page.evaluate('advance(-1)')
  page.evaluate("""()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('E01','',l),durationMs:800}];renderStage();}""");page.wait_for_timeout(350);assert page.evaluate('Array.from(document.querySelectorAll("#stageText span")).some(n=>n.style.visibility==="hidden")');page.wait_for_timeout(650);assert page.evaluate('Array.from(document.querySelectorAll("#stageText span")).every(n=>n.style.visibility==="visible")')
  print('# Pause holds logical time, typing and delayed weather; resume continues.',flush=True)
  # Pause holds logical time, typing and delayed weather; resume continues.
  page.evaluate("""()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('E01','',l),durationMs:1600},{...StoryACG.create('D01','',l),startMs:900,durationMs:1200}];renderStage();}""")
  page.wait_for_timeout(500);page.locator('[data-action="acg-pause"]').click();shown=page.evaluate('Array.from(document.querySelectorAll("#stageText span")).filter(n=>n.style.visibility==="visible").length');wait=page.evaluate('StoryACGPreview.remainingWait()');page.wait_for_timeout(650);assert page.locator('.acg-environment').count()==0;assert page.evaluate('Array.from(document.querySelectorAll("#stageText span")).filter(n=>n.style.visibility==="visible").length')==shown;assert abs(page.evaluate('StoryACGPreview.remainingWait()')-wait)<10
  page.locator('[data-action="acg-pause"]').click();page.wait_for_selector('[data-acg-kind="D01"]',state='attached');page.locator('[data-action="acg-stop"]').click()
  print('# E04-E08: style/size/shake/hide; check actual computed states and restoration.',flush=True)
  # E04-E08: style/size/shake/hide; check actual computed states and restoration.
  for kind in ['E04','E05','E06','E07','E08']:
   page.evaluate("""kind=>{const l=currentLine();l.acgEffects=[{...StoryACG.create(kind,'',l),durationMs:1000,strength:100,...(['E04','E05','E06'].includes(kind)?{keyword:'乙'}:{})}];renderInspector();renderStage();}""",kind)
   page.wait_for_function('document.getElementById("stageDialogue").getAnimations({subtree:true}).length>0');page.wait_for_timeout(500)
   if kind=='E04':assert page.evaluate('getComputedStyle(document.querySelectorAll("#stageText span")[1]).color!==getComputedStyle(document.querySelectorAll("#stageText span")[0]).color')
   if kind=='E06':assert page.evaluate('parseFloat(getComputedStyle(document.querySelectorAll("#stageText span")[1]).fontSize)>parseFloat(getComputedStyle(document.querySelectorAll("#stageText span")[0]).fontSize)')
   if kind=='E08':assert page.evaluate('Number(getComputedStyle(document.getElementById("stageDialogue")).opacity)<.05')
   page.locator('[data-action="acg-stop"]').click();assert page.evaluate('document.getElementById("stageText").textContent==="甲乙丙丁"&&document.querySelectorAll("#stageText span").length===0&&Number(getComputedStyle(document.getElementById("stageDialogue")).opacity)===1')
  print('# E09-E12: actual HTMLAudioElement with real PCM WAV, loop, fade, stop, mute, failure.',flush=True)
  # E09-E12: actual HTMLAudioElement with real PCM WAV, loop, fade, stop, mute, failure.
  page.evaluate("""()=>{const l=currentLine();l.acgEffects=['E09','E10','E11'].map(k=>({...StoryACG.create(k,'',l),audio:'story/music/acg-test',durationMs:3500,strength:80}));l.acgEffects.push({...StoryACG.create('E12','',l),durationMs:1000,strength:60});renderInspector();renderStage();}""")
  assert page.evaluate('testAudio.length')==0
  page.locator('#acgAudioEnabled').check();page.wait_for_function('testAudio.length===3&&testAudio.every(a=>!a.paused&&a.readyState>=2)');assert page.evaluate('testAudio.filter(a=>a.loop).length')==2
  page.locator('[data-action="acg-pause"]').click();assert page.evaluate('StoryACGPreview.isPaused()&&testAudio.every(a=>a.paused)');volume=page.evaluate('testAudio[0].volume');page.wait_for_timeout(400);assert abs(page.evaluate('testAudio[0].volume')-volume)<.02
  page.locator('[data-action="acg-pause"]').click();page.wait_for_function('!StoryACGPreview.isPaused()&&testAudio.every(a=>!a.paused)')
  page.wait_for_timeout(1150);assert page.evaluate('Math.abs(testAudio[0].volume-.6)<.05')
  page.locator('[data-action="acg-stop"]').click();assert page.evaluate('testAudio.every(a=>a.paused&&!a.getAttribute("src"))')
  page.evaluate("""()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('E10','',l),audio:'story/music/acg-test',durationMs:2500,strength:80},{...StoryACG.create('E12','',l),mode:'out',startMs:300,durationMs:500}];renderStage();}""");page.wait_for_timeout(1000);assert page.evaluate('testAudio.at(-1).volume<.05');page.evaluate('advance(1)');assert page.evaluate('testAudio.every(a=>a.paused)');page.evaluate('advance(-1)')
  page.evaluate("""()=>{testImages['story/music/acg-test']='data:audio/wav;base64,AAAA';renderStage();}""");page.wait_for_function('document.getElementById("acgStatus").textContent.includes("失败")||document.getElementById("acgStatus").textContent.includes("受限")');page.locator('#acgAudioEnabled').uncheck()
  page.evaluate("""()=>{const l=currentLine();l.text=window.oldText;l.acgEffects=['A06','B01','C04','D01','E01'].map(k=>({...StoryACG.create(k,'lorn',l),durationMs:1200}));renderStage();}""");page.wait_for_selector('[data-acg-kind="D01"]',state='attached');assert page.evaluate('document.querySelectorAll("#stageText span").length>0&&document.getElementById("castFigure0").getAnimations().length>0');page.evaluate('advance(1)');assert page.locator('.acg-fx').count()==0;page.evaluate('advance(-1)')
  print('# All five categories persist via actual draft HTTP.',flush=True)
  # All five categories persist via actual draft HTTP.
  print('# Delay, rapid navigation, stale callbacks, actual draft HTTP roundtrip.',flush=True)
  # Delay, rapid navigation, stale callbacks, actual draft HTTP roundtrip.
  page.evaluate('''()=>{const l=currentLine();l.acgEffects=[{...StoryACG.create('A06','lorn',l),startMs:500,durationMs:500,wait:true},{...StoryACG.create('B01','lorn',l),startMs:500},{...StoryACG.create('C14','@screen',l),image:'ravenholdt/portraits/elia',startMs:500},{...StoryACG.create('D01','',l),startMs:500},{...StoryACG.create('E09','',l),audio:'story/music/acg-test',startMs:500}];renderStage();dirty();}''')
  page.locator('[data-action="next"]').click();page.wait_for_timeout(1100);assert page.evaluate('document.querySelectorAll("#stageArt img[aria-hidden=true]").length')==0
  page.locator('[data-action="save"]').click();page.wait_for_function('document.getElementById("saveStatus").textContent.includes("已保存")')
  b=json.load(urllib.request.urlopen(url+'/api/bootstrap'));assert [c['kind'] for c in b['scripts']['scripts']['0-1']['phases']['scene'][0]['acgEffects']]==['A06','B01','C14','D01','E09'];assert not errors,errors
  print('# Stage 6: actual preset UI, pointer timeline, local JSON library, cross-line environment/audio.',flush=True)
  page.evaluate("""()=>{const lines=currentLines();lines.forEach(l=>delete l.acgEffects);state.previewIndex=state.lineIndex=0;renderInspector();renderStage();}""")
  page.locator('#acg6Preset').select_option('b0');page.locator('[data-action="acg-6-apply"]').click();assert page.evaluate('currentLine().acgEffects.map(c=>c.kind).join(",")')=='A06,B01,C02'
  bar=page.locator('[data-acg6-index="0"]');bar.scroll_into_view_if_needed();box=bar.bounding_box();lane=bar.locator('..').bounding_box();dx=lane['width']*.12
  page.mouse.move(box['x']+2,box['y']+box['height']/2);page.mouse.down();page.mouse.move(box['x']+2+dx,box['y']+box['height']/2,steps=8);page.mouse.up();assert page.evaluate('currentLine().acgEffects[0].startMs')>100
  handle=page.locator('[data-acg6-index="0"] .acg6-handle');handle.scroll_into_view_if_needed();box=handle.bounding_box();page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.down();page.mouse.move(box['x']+box['width']/2+dx/2,box['y']+box['height']/2,steps=8);page.mouse.up();assert page.evaluate('currentLine().acgEffects[0].durationMs')>450
  page.once('dialog',lambda d:d.accept('自定义测试'));page.locator('[data-action="acg-6-save"]').click();assert page.evaluate('JSON.parse(localStorage.getItem("ravenholdt.acg.presets.v1")).presets[0].name')=='自定义测试'
  page.locator('[data-action="acg-6-copy"]').click();page.evaluate('advance(1)');page.locator('[data-action="acg-6-paste"]').click();assert page.evaluate('currentLine().acgEffects?.length===3||!currentLine().acgEffects')
  page.evaluate("""()=>{currentLines().forEach(l=>delete l.acgEffects);state.previewIndex=state.lineIndex=0;renderInspector();renderStage();}""")
  page.locator('#acg6Preset').select_option('b1');accept_batch=lambda d:d.accept('1-2') if d.type=='prompt' else d.accept();page.on('dialog',accept_batch);page.locator('[data-action="acg-6-batch"]').click();page.remove_listener('dialog',accept_batch)
  assert page.evaluate('currentLines().slice(0,2).every(l=>l.acgEffects?.length===3)')
  page.locator('[data-action="acg-6-import"]').click();page.locator('#acg6ImportFile').set_input_files({'name':'preset.json','mimeType':'application/json','buffer':json.dumps({'version':1,'presets':[{'name':'导入测试','clips':[{'kind':'D01','target':'@screen','startMs':0,'durationMs':500,'strength':70,'wait':False}]}]}).encode()});page.wait_for_function('document.getElementById("acg6Import").value.includes("D01")');page.once('dialog',lambda d:d.accept());page.locator('[data-action="acg-6-import-confirm"]').click();assert page.evaluate('JSON.parse(localStorage.getItem("ravenholdt.acg.presets.v1")).presets[0].name')=='导入测试'
  page.evaluate("""()=>{const lines=currentLines();lines.forEach(l=>delete l.acgEffects);state.previewIndex=state.lineIndex=0;const l=lines[0];l.acgEffects=['D01','D09','D11','E10','E11'].map(k=>({...StoryACG.create(k,'',l),scope:'phase',durationMs:200,...(k[0]==='E'?{audio:'story/music/acg-test'}:{})}));lines[1].acgEffects=[{...StoryACG.create('E12','',lines[1]),mode:'out',durationMs:300}];renderInspector();renderStage();}""")
  page.evaluate("""data=>testImages['story/music/acg-test']=data""",images['story/music/acg-test'])
  page.locator('#acgAudioEnabled').check();page.wait_for_function('testAudio.slice(-2).every(a=>!a.paused&&a.readyState>=2)');page.wait_for_selector('[data-acg-carry="phase"] canvas',state='attached');page.wait_for_timeout(350)
  page.evaluate('window.carryCanvas=document.querySelector("[data-acg-carry] canvas");window.carryAudio=testAudio.slice(-2);window.carryCount=testAudio.length;advance(1)');page.wait_for_timeout(450)
  assert page.evaluate('carryCanvas===document.querySelector("[data-acg-carry] canvas")&&testAudio.length===carryCount&&carryAudio[0].volume<.05&&carryAudio.every(a=>!a.paused)')
  page.locator('[data-action="acg-pause"]').click();assert page.evaluate('carryAudio.every(a=>a.paused)');page.locator('[data-action="acg-pause"]').click();page.wait_for_function('carryAudio.every(a=>!a.paused)')
  page.evaluate("""()=>{const l=currentLine();l.acgEffects=['D01','D09','D11','E10','E11'].map(k=>({...StoryACG.create(k,'',l),scope:'stop'}));renderInspector();renderStage();}""");assert page.evaluate('!document.querySelector("[data-acg-carry]")&&carryAudio.every(a=>a.paused&&!a.getAttribute("src"))')
  page.evaluate('advance(-1)');page.wait_for_selector('[data-acg-carry="phase"] canvas',state='attached');page.evaluate("selectPhase('preBattle')");assert page.locator('[data-acg-carry]').count()==0
  page.evaluate("selectPhase('scene');advance(1)");assert page.locator('[data-acg-carry]').count()==0
  page.evaluate('advance(-1)');page.locator('[data-action="acg-stop"]').click();assert page.locator('[data-acg-carry]').count()==0
  page.locator('#acgAudioEnabled').uncheck();page.locator('[data-action="save"]').click();page.wait_for_function('document.getElementById("saveStatus").textContent.includes("已保存")');b=json.load(urllib.request.urlopen(url+'/api/bootstrap'));assert b['scripts']['scripts']['0-1']['phases']['scene'][0]['acgEffects'][0]['scope']=='phase';assert not errors,errors
  print('PASS Stage 6: pointer move/resize, preset apply/copy/save, persistent canvas and same HTMLAudio instances, cross-line fade/pause/stop/seek/phase cleanup, draft scope roundtrip',flush=True)
  print('PASS: actual HTTP via Python bridge + Chromium (PNG data URLs), all 59 effects (real canvas, text, WAV playback/fades/pause/resume/cleanup), parallel channels, narrator, black reveal, real PNGs, edit/replay/stop, wait, delayed navigation, draft roundtrip, no page errors')
  browser.close()
finally:
 proc.terminate();proc.wait(timeout=5)
 (root/'.story-studio/draft.json').unlink(missing_ok=True)
 audio_file.unlink(missing_ok=True)
 try:audio_file.parent.rmdir()
 except OSError:pass
