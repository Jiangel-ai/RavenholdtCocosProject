/* S3-5 ACG v4 (Stage 6): shared browser/Node contract. Only implemented effects are accepted. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.StoryACG=api;})(globalThis,()=>{
 const definitions=Object.freeze(Object.fromEntries([
 ['A01','淡入淡出',400],['A02','滑动出入场',450],['A03','平滑表情切换',450],['A04','说话高亮',300],['A05','人物前移',400],['A06','人物震动',450],['A07','人物弹跳',400],['A08','人物后退',400],['A09','人物下沉',600],['A10','呼吸浮动',2400],['A12','剪影表现',400],['A13','局部特写',600],['A14','位置交换',600],['A15','静态序列帧',800],
 ['B01','感叹号',800],['B02','问号',900],['B03','省略号',1200],['B04','汗滴',900],['B05','愤怒符号',800],['B06','慌张汗滴',800],['B07','闪亮星星',1000],['B08','爱心',1000],['B09','消沉黑线',1200],['B10','思考气泡',1200],['B11','睡眠符号',1400],['B12','警觉闪光',650],
 ['C01','黑屏转场',700],['C02','白屏闪光',250],['C03','全屏震动',450],['C04','镜头推进',800],['C05','镜头平移',800],['C06','电影黑边',500],['C07','暗角聚焦',500],['C08','红色闪光',350],['C09','黑白回忆',600],['C14','CG插画',800],
 ['D01','下雨',3000],['D02','飘雪',3000],['D03','火星余烬',3000],['D04','流动雾气',3000],['D05','落叶',3000],['D06','圣光',3000],['D07','雷电',350],['D08','风沙',3000],['D09','火把光照',3000],['D10','黑暗魔力',3000],['D11','昼夜色调',1000],
 ['E01','打字机',1600],['E02','文字速度',10000],['E03','文字停顿',500],['E04','关键词变色',300],['E05','文字震动',500],['E06','文字大小',300],['E07','对话框震动',500],['E08','隐藏对话框',1000],['E09','剧情音效',1500],['E10','背景音乐',5000],['E11','环境音效',5000],['E12','音乐渐变',1000]
 ].map(([id,name,duration])=>[id,Object.freeze({id,name,duration})])));
 const targets=line=>Array.isArray(line?.cast)&&line.cast.length?line.cast.filter(a=>a&&typeof a.characterId==='string').map(a=>a.characterId):line?.portrait?['@portrait']:[];
 const category=kind=>kind?.[0];
 const audioKinds=['E09','E10','E11'];
 const textKinds=['E01','E02','E03','E04','E05','E06'];
 const effectTargets=(kind,line)=>category(kind)==='C'?(['C04','C05'].includes(kind)?['@background']:['@screen']):category(kind)==='D'?['@screen']:category(kind)==='E'?[textKinds.includes(kind)?'@text':['E07','E08'].includes(kind)?'@dialogue':kind==='E09'?'@sfx':kind==='E11'?'@ambient':'@music']:targets(line);
 const carryKinds=Object.freeze(['D01','D02','D03','D04','D05','D06','D08','D09','D10','D11','E10','E11']);
 const audioKeys=c=>audioKinds.includes(c?.kind)&&c.scope!=='stop'&&c.audio?[c.audio]:[];
 // Deterministic phase-local state: authored terminal state, not wall-clock history.
 const carryStart=(line,prior={})=>{const next={...prior};for(const c of (Array.isArray(line?.acgEffects)?line.acgEffects:[])){if(!c||!carryKinds.includes(c.kind))continue;if(c.scope==='stop')delete next[c.kind];else if(c.scope==='phase')next[c.kind]={clip:c,volume:c.strength/100};}return next;};
 const carryEnd=(line,prior={})=>{const next=carryStart(line,prior);if(next.E10){for(const f of (Array.isArray(line?.acgEffects)?line.acgEffects:[]).filter(c=>c?.kind==='E12').sort((a,b)=>a.startMs-b.startMs)){next.E10={...next.E10,volume:f.mode==='out'?0:f.strength/100};}}return next;};
 const carryBefore=(lines,index,imageExists=()=>true,audioExists=()=>true)=>{let prior={};for(let i=0;i<Math.min(index,lines.length);i++)if(!validate(lines[i],imageExists,audioExists,prior).length)prior=carryEnd(lines[i],prior);return prior;};
 const chars=text=>typeof Intl.Segmenter==='function'?Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(String(text??'')),x=>x.segment):Array.from(String(text??''));
 const typingPlan=line=>{const list=Array.isArray(line?.acgEffects)?line.acgEffects:[],c=list.find(x=>['E01','E02'].includes(x?.kind));if(!c||!Number.isFinite(c.startMs)||!Number.isFinite(c.durationMs)||c.kind==='E02'&&(!Number.isFinite(c.charsPerSecond)||c.charsPerSecond<=0))return null;const letters=chars(line.text),n=letters.length,base=c.kind==='E02'?Math.min(c.durationMs,Math.ceil(n*1000/c.charsPerSecond)):c.durationMs;const pauses=list.filter(x=>x?.kind==='E03'&&x.startMs===c.startMs&&Number.isFinite(x.durationMs));let extra=0;const pauseStarts=new Map();const times=letters.map((_,i)=>{const t=c.startMs+base*(i+1)/Math.max(1,n)+extra;let at=t;for(const p of pauses.filter(p=>p.atChar===i+1)){pauseStarts.set(p,at);at+=p.durationMs;extra+=p.durationMs;}return t;});return {clip:c,letters,times,pauseStarts,end:c.startMs+base+extra};};
 const imageKeys=c=>c?.kind==='A03'?[c.fromImage]:c?.kind==='A15'&&Array.isArray(c.frames)?c.frames:((category(c?.kind)==='B'||c?.kind==='C14')&&c.image?[c.image]:[]);
 const actors=(line,c)=>c.kind==='A04'?targets(line):c.kind==='A14'?[c.target,c.otherTarget]:[c.target];
 const channels=(line,c)=>category(c.kind)==='A'?actors(line,c).map(a=>'actor:'+a):category(c.kind)==='B'?['emotion:'+c.target]:category(c.kind)==='D'?[c.kind==='D07'?'screen:flash':'environment:'+c.kind]:category(c.kind)==='E'?['E01','E02'].includes(c.kind)?['text:typing']:c.kind==='E03'?['text:pause:'+c.atChar]:['effect:'+c.kind]:['screen:'+(['C01','C02','C08'].includes(c.kind)?'flash':['C04','C05'].includes(c.kind)?'camera':c.kind)];
 function create(kind,target,line){const d=definitions[kind];if(!d)throw Error('未实现的演出指令');target=effectTargets(kind,line).includes(target)?target:effectTargets(kind,line)[0]||'';return {kind,target,startMs:0,durationMs:d.duration,strength:['A01','A02','A03','A04','A12','A14','A15','C01','C09','C14','E08'].includes(kind)?100:70,wait:false,...(['A01','A02','C01'].includes(kind)?{mode:'in'}:{}),...(['A02','C05'].includes(kind)?{direction:'left'}:{}),...(kind==='A03'?{fromImage:''}:{}),...(kind==='A14'?{otherTarget:targets(line).find(x=>x!==target)||''}:{}),...(kind==='A15'?{frames:[]}: {}),...(kind==='C14'?{image:'',fit:'contain'}:{}),...(kind==='D11'?{tone:'night'}:{}),...(kind==='E02'?{charsPerSecond:18}:{}),...(kind==='E03'?{atChar:1}:{}),...(['E04','E05','E06'].includes(kind)?{keyword:''}:{}),...(kind==='E04'?{color:'#e5c98d'}:{}),...(kind==='E06'?{sizePercent:125}:{}),...(audioKinds.includes(kind)?{audio:''}:{}),...(kind==='E12'?{mode:'in'}:{})};}
 function validate(line,imageExists=()=>true,audioExists=()=>true,prior={}){const errors=[];const add=(index,field,message)=>errors.push({index,field,message});const list=line?.acgEffects;if(list===undefined)return errors;if(!Array.isArray(list)||list.length>24){add(-1,'','演出指令必须为数组，每句最多24条');return errors;}
 const ts=targets(line),intervals=[],images=new Set(),carry=carryStart(line,prior);const range=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
 for(const [i,c] of list.entries()){
  if(!c||typeof c!=='object'||Array.isArray(c)||!Object.hasOwn(definitions,c.kind)){add(i,'kind','未知或尚未实现的演出指令');continue;}
  const fields=['kind','target','startMs','durationMs','strength','wait',...(carryKinds.includes(c.kind)?['scope']:[]),...(['A01','A02','C01'].includes(c.kind)?['mode']:[]),...(['A02','C05'].includes(c.kind)?['direction']:[]),...(c.kind==='A03'?['fromImage']:[]),...(c.kind==='A14'?['otherTarget']:[]),...(c.kind==='A15'?['frames']:[]),...(category(c.kind)==='B'?['image']:[]),...(c.kind==='C14'?['image','fit']:[]),...(c.kind==='D11'?['tone']:[]),...(c.kind==='E02'?['charsPerSecond']:[]),...(c.kind==='E03'?['atChar']:[]),...(['E04','E05','E06'].includes(c.kind)?['keyword']:[]),...(c.kind==='E04'?['color']:[]),...(c.kind==='E06'?['sizePercent']:[]),...(audioKinds.includes(c.kind)?['audio']:[]),...(c.kind==='E12'?['mode']:[])];
  if(Object.keys(c).some(k=>!fields.includes(k)))add(i,'','存在未知参数');
  if(c.scope!==undefined){if(!carryKinds.includes(c.kind)||!['phase','stop'].includes(c.scope))add(i,'scope','仅持续环境与循环音频支持跨句/停止');if(c.startMs!==0)add(i,'startMs','跨句开始/停止须在本句0ms');if(c.scope==='stop'&&c.wait)add(i,'wait','停止持续效果不能等待');if(list.filter(x=>x?.kind===c.kind).length!==1)add(i,'scope','同句同类持续指令不可重复或混用');}
  else if(carryKinds.includes(c.kind)&&carry[c.kind])add(i,'scope','已有跨句效果，请先在前一句停止，或使用跨句替换');
  if(!effectTargets(c.kind,line).includes(c.target))add(i,'target','目标与效果类型不匹配');
  if(!range(c.startMs,0,30000))add(i,'startMs','延迟须为0～30000整数毫秒');
  if(!range(c.durationMs,100,10000))add(i,'durationMs','时长须为100～10000整数毫秒');
  if(!range(c.strength,0,100))add(i,'strength','强度须为0～100整数');
  if(typeof c.wait!=='boolean')add(i,'wait','等待须为布尔值');
  if(['A01','A02','C01'].includes(c.kind)&&!['in','out'].includes(c.mode))add(i,'mode','请选择入场或退场');
  if(c.kind==='A02'&&!['left','right'].includes(c.direction))add(i,'direction','请选择左侧或右侧');
  if(c.kind==='C05'&&!['left','right','up','down'].includes(c.direction))add(i,'direction','请选择镜头平移方向');
  if((category(c.kind)==='B'&&c.image!==undefined||c.kind==='C14')&&(typeof c.image!=='string'||!c.image||!imageExists(c.image)))add(i,'image','请选择有效图片');
  if(c.kind==='C14'&&!['contain','cover'].includes(c.fit))add(i,'fit','请选择完整显示或填满画面');
  if(c.kind==='A03'&&(typeof c.fromImage!=='string'||!c.fromImage||!imageExists(c.fromImage)))add(i,'fromImage','请选择有效的旧表情图片');
  if(c.kind==='A14'&&(!ts.includes(c.otherTarget)||c.otherTarget===c.target))add(i,'otherTarget','交换需要两个不同的同屏人物');
  if(c.kind==='A15'&&(!Array.isArray(c.frames)||c.frames.length<2||c.frames.length>16||c.frames.some(f=>typeof f!=='string'||!f||!imageExists(f))))add(i,'frames','请选择2～16张有效序列图片');
  if(c.kind==='D11'&&!['day','dusk','night','dawn'].includes(c.tone))add(i,'tone','请选择昼夜色调');
  if(c.kind==='E02'&&!range(c.charsPerSecond,1,120))add(i,'charsPerSecond','速度须为1～120字/秒');
  if(c.kind==='E03'&&!range(c.atChar,1,chars(line.text).length-1))add(i,'atChar','停顿位置须在首字之后、末字之前');
  if(['E04','E05','E06'].includes(c.kind)&&(typeof c.keyword!=='string'||c.keyword.length>200||(c.keyword&&!String(line.text??'').includes(c.keyword))))add(i,'keyword','关键词必须出现在本句，留空表示全文');
  if(c.kind==='E04'&&(typeof c.color!=='string'||!/^#[0-9a-f]{6}$/i.test(c.color)))add(i,'color','颜色须为六位十六进制值');
  if(c.kind==='E06'&&!range(c.sizePercent,75,150))add(i,'sizePercent','字号比例须为75～150%');
  if(audioKinds.includes(c.kind)&&c.scope!=='stop'&&(typeof c.audio!=='string'||!c.audio||!audioExists(c.audio)))add(i,'audio','请选择有效音频');
  if(c.kind==='E12'&&!['in','out'].includes(c.mode))add(i,'mode','请选择淡入或淡出');
  for(const f of imageKeys(c))if(typeof f==='string')images.add(f);
  if(range(c.startMs,0,30000)&&range(c.durationMs,100,10000)){
   const affected=channels(line,c);for(const old of intervals)if(old.end>c.startMs&&old.start<c.startMs+c.durationMs&&old.affected.some(a=>affected.includes(a)))add(i,'startMs','与第'+(old.index+1)+'条指令的目标及时间重叠，请错开');
   intervals.push({index:i,start:c.startMs,end:c.startMs+c.durationMs,affected});
  }
 }
 const typing=list.filter(c=>['E01','E02'].includes(c?.kind));if(typing.length>1)add(-1,'','每句仅允许一条打字机或速度指令');
 for(const [i,c] of list.entries()){if(c?.kind==='E03'&&(typing.length!==1||c.startMs!==typing[0].startMs))add(i,'startMs','文字停顿需搭配E01或E02，延迟与其一致');if(c?.kind==='E12'&&!carry.E10&&!list.some(m=>m?.kind==='E10'&&!m.scope&&m.startMs<=c.startMs&&m.startMs+m.durationMs>=c.startMs+c.durationMs))add(i,'startMs','音乐渐变须位于本句E10区间内，或存在跨句背景音乐');}
 if(typing.length===1&&(typingPlan(line)?.end||0)>40000)add(-1,'','含停顿的打字机结束时间不得超过40000ms');
 if(images.size>64)add(-1,'','单句演出额外图片最多64张');return errors;}
 const waitMs=(line,skipTyping=false)=>Array.isArray(line?.acgEffects)?Math.max(0,...line.acgEffects.filter(c=>c?.wait===true&&!['E01','E02','E03'].includes(c.kind)&&Number.isFinite(c.startMs)&&Number.isFinite(c.durationMs)).map(c=>Math.min(40000,c.startMs+c.durationMs)),skipTyping?0:Math.min(40000,typingPlan(line)?.end||0)):0;
 return Object.freeze({definitions,targets,effectTargets,category,imageKeys,audioKeys,chars,typingPlan,channels,create,validate,waitMs,carryKinds,carryStart,carryEnd,carryBefore});
});
