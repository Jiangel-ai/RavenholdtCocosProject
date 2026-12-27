/* Stage 2+3: built-in vector emotion library and screen effects. All resources
 * are owned by the caller's per-line lifecycle; no SDK, no battle camera. */
(function(root){
 const gold='#e5c98d',blue='#91c7e0',red='#db7778',pale='#d6dce5';
 const text=(s,size=52)=>`<text x="48" y="62" text-anchor="middle" font-family="sans-serif" font-size="${size}" font-weight="bold" fill="${gold}" stroke="#25202a" stroke-width="2" paint-order="stroke">${s}</text>`;
 const drop=(x,y,s)=>`<path transform="translate(${x} ${y}) scale(${s})" d="M0 -24 Q-20 0 -16 12 Q0 30 16 12 Q20 0 0 -24Z" fill="${blue}" stroke="#293a4d" stroke-width="3"/><path transform="translate(${x} ${y}) scale(${s})" d="M-7 1 Q-10 8 -5 12" fill="none" stroke="#e6f5ff" stroke-width="3" stroke-linecap="round"/>`;
 const star=(x,y,s)=>`<path transform="translate(${x} ${y}) scale(${s})" d="M0 -24 Q4 -4 24 0 Q4 4 0 24 Q-4 4 -24 0 Q-4 -4 0 -24Z" fill="${gold}" stroke="#59452e" stroke-width="2"/>`;
 const symbols=Object.freeze({B01:text('!'),B02:text('?'),B03:[25,48,71].map(x=>`<circle cx="${x}" cy="48" r="6" fill="${gold}" stroke="#302b27" stroke-width="2"/>`).join(''),B04:drop(48,44,1.1),B05:`<path d="M18 23 Q39 35 38 14 M78 23 Q57 35 58 14 M18 70 Q39 58 38 81 M78 70 Q57 58 58 81" fill="none" stroke="${red}" stroke-width="8" stroke-linecap="round"/>`,B06:drop(33,45,.85)+drop(66,26,.62)+drop(69,70,.55),B07:star(38,46,1.2)+star(73,22,.55)+star(70,70,.65),B08:`<path d="M48 77 C38 66 9 48 12 30 C15 9 39 10 48 28 C57 10 81 9 84 30 C87 48 58 66 48 77Z" fill="${red}" stroke="#5b293b" stroke-width="3"/>`,B09:[23,40,57,74].map((x,i)=>`<path d="M${x} 14v${48+i*5}" stroke="#8a91b3" stroke-width="8" stroke-linecap="round"/>`).join(''),B10:`<ellipse cx="52" cy="35" rx="37" ry="24" fill="${pale}" stroke="#4b5263" stroke-width="3"/><circle cx="24" cy="66" r="8" fill="${pale}"/><circle cx="12" cy="81" r="4" fill="${pale}"/><path d="M35 35h34" stroke="#59616e" stroke-width="5" stroke-dasharray="3 8" stroke-linecap="round"/>`,B11:`<g font-family="sans-serif" font-weight="bold" fill="${blue}" stroke="#334358" stroke-width="1.5" paint-order="stroke"><text x="13" y="79" font-size="23">Z</text><text x="34" y="56" font-size="32">Z</text><text x="59" y="34" font-size="38">Z</text></g>`,B12:`<path d="M48 6L54 31 78 18 65 42 91 48 65 54 78 78 54 65 48 90 42 65 18 78 31 54 5 48 31 42 18 18 42 31Z" fill="${gold}" stroke="#59452e" stroke-width="3"/><circle cx="48" cy="48" r="8" fill="#fff2c7"/>`});
 function run(c,ctx){const {figureFor,animate,later,overlays,restores,preloads,urlFor}=ctx;const stage=document.getElementById('stage'),bg=document.getElementById('stageBackground'),art=document.getElementById('stageArt');if(!stage||!bg||!art)return;const k=c.strength/100,d=c.durationMs;if(k===0)return;
  const node=(z,cls)=>{const n=document.createElement('div');n.className='acg-fx '+cls;n.dataset.acgKind=c.kind;n.setAttribute('aria-hidden','true');n.style.zIndex=z;stage.append(n);overlays.push(n);return n;};
  const imageReady=key=>{const img=preloads.get(urlFor(key));return img?.complete&&img.naturalWidth;};
  const fade=(n,hold=false)=>{animate(n,hold?[{opacity:0},{opacity:k}]:[{opacity:0},{opacity:k,offset:.18},{opacity:k,offset:.75},{opacity:0}],d,hold);if(!hold)later(()=>n.remove(),d+20);};
  if(c.kind[0]==='B'){
   const actor=figureFor(c.target);if(!actor?.isConnected)return;const anchor=node(2,'acg-emotion');const icon=document.createElement('div');icon.className='acg-emotion-icon';anchor.append(icon);
   if(c.image&&imageReady(c.image)){const img=document.createElement('img');img.src=urlFor(c.image);icon.append(img);}else icon.innerHTML=`<svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">${symbols[c.kind]}</svg>`;
   let raf=0,done=false;const follow=()=>{if(done||!anchor.isConnected||!actor.isConnected)return;const a=actor.getBoundingClientRect(),s=stage.getBoundingClientRect(),scale=s.width/stage.clientWidth||1;const size=82+24*k;anchor.style.width=anchor.style.height=size+'px';anchor.style.left=Math.max(4,Math.min(stage.clientWidth-size-4,(a.right-s.left)/scale-size*.62))+'px';anchor.style.top=Math.max(4,Math.min(stage.clientHeight-size-4,(a.top-s.top)/scale-size*.35))+'px';raf=requestAnimationFrame(follow);};
   const stop=()=>{done=true;cancelAnimationFrame(raf);anchor.remove();};restores.push(stop);follow();const lift=['B06','B07','B08','B11'].includes(c.kind)?-22:-8;animate(icon,[{opacity:0,transform:'scale(.55) translateY(8px)'},{opacity:k,transform:'scale(1.12)',offset:.18},{opacity:k,transform:'scale(1) translateY(0)',offset:.62},{opacity:0,transform:`translateY(${lift}px) scale(.95)`}],d,true);later(stop,d+20);return;
  }
  // Replace prior held overlays in the same screen channel; a new black fade can reveal the scene.
  const channel=root.StoryACG.channels(null,c)[0];
  for(const old of overlays)if(old.dataset?.acgChannel===channel)old.remove();
  const screenNode=(z,cls)=>{const n=node(z,cls);n.dataset.acgChannel=channel;return n;};
  switch(c.kind){
   case 'C01':{const n=screenNode(5,'acg-cover');n.style.background='#000';animate(n,c.mode==='in'?[{opacity:k},{opacity:0}]:[{opacity:0},{opacity:k}],d,true);if(c.mode==='in')later(()=>n.remove(),d+20);break;}
   case 'C02':case 'C08':{const n=screenNode(5,'acg-cover');n.style.background=c.kind==='C02'?'#fff':'#b3212d';animate(n,[{opacity:0},{opacity:k,offset:.16},{opacity:0}],d,true);later(()=>n.remove(),d+20);break;}
   case 'C03':{const scale=stage.getBoundingClientRect().width/stage.clientWidth||1;animate(stage,[0,-16,14,-11,8,-4,0].map((x,i)=>({translate:`${x*k*scale}px ${((i%2)*5)*k*scale}px`})),d);break;}
   case 'C04':{const from=getComputedStyle(bg).transform;animate(bg,[{transform:from},{transform:`scale(${1+.32*k})`}],d,true);break;}
   case 'C05':{const from=getComputedStyle(bg).transform,dx=(c.direction==='left'?-1:c.direction==='right'?1:0)*stage.clientWidth*.10*k,dy=(c.direction==='up'?-1:c.direction==='down'?1:0)*stage.clientHeight*.10*k;animate(bg,[{transform:from},{transform:`translate(${dx}px,${dy}px) scale(${1+.24*k})`}],d,true);break;}
   case 'C06':{const n=screenNode(2,'acg-bars');for(const edge of ['top','bottom']){const bar=document.createElement('div');bar.className='acg-bar';bar.style[edge]='0';n.append(bar);animate(bar,[{height:'0%'},{height:`${12*k}%`}],d,true);}break;}
   case 'C07':{const n=screenNode(2,'acg-cover');n.style.background='radial-gradient(ellipse at center, transparent 32%, rgba(0,0,0,.96) 100%)';fade(n,true);break;}
   case 'C09':{for(const el of [bg,art]){const from=getComputedStyle(el).filter,base=from==='none'?'':from+' ';animate(el,[{filter:base+'grayscale(0)'},{filter:base+`grayscale(${k})`}],d,true);}break;}
   case 'C14':{if(!imageReady(c.image))return;const n=screenNode(1,'acg-cg');const img=document.createElement('img');img.src=urlFor(c.image);img.style.objectFit=c.fit;n.append(img);fade(n,true);break;}
  }
 }
 root.StoryACGStage3=Object.freeze({run,symbols});
})(globalThis);
