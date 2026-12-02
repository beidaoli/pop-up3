/* POP! P3 — 纸张数据、交互与界面。无需构建、框架或网络请求。 */
(() => {
  'use strict';
  const CONFIG = {
    tapForce: 0.81,
    holdForcePerSecond: 2.65,
    minimumPressMs: 52,
    dragStep: 7,
    stubbornHoldMs: 1600,
    stubbornWeights: [0.47, 0.34, 0.13, 0.05, 0.01], // 0–4 颗，按纸张抽样
    linkChance: .72, // 可能出现漏气串通的两颗泡泡
    quietChance: .095,
    hissChance: .08,
    doubleChance: .07,
    soundVolume: 0.5,
    sampleUrls: [], // 例如 ['assets/audio/pop-01.wav', 'assets/audio/pop-02.wav']
  };
  const PAPERS = [
    {id:'blue',name:'冰蓝气泡',note:'轻一点，再轻一点。',shape:'round',count:48,columns:8,mobileColumns:6,tone:[195,226,240],table:[120,171,194],haze:.14,shine:.85,pitch:1,resistance:1,swatch:'#acd2e4'},
    {id:'clear',name:'原味透明',note:'拆快递时，舍不得扔的那张。',shape:'round',count:48,columns:8,mobileColumns:6,tone:[237,241,234],table:[166,175,164],haze:.08,shine:.93,pitch:1.05,resistance:1.05,swatch:'#c6cec0'},
    {id:'lime',name:'青柠细泡',note:'小小颗，噼里啪啦。',shape:'round',count:108,columns:12,mobileColumns:9,tone:[228,239,182],table:[157,180,99],haze:.13,shine:.84,pitch:.78,resistance:.78,swatch:'#bccf7a'},
    {id:'black',name:'午夜脆泡',note:'声音藏在夜色里。',shape:'round',count:80,columns:10,mobileColumns:8,tone:[212,224,225],table:[25,32,36],haze:.035,shine:1,pitch:.88,resistance:.92,swatch:'#384348'},
    {id:'heart',name:'紫色心事',note:'每一颗心，都有一点脾气。',shape:'heart',count:35,columns:7,mobileColumns:5,tone:[227,215,245],table:[160,141,189],haze:.18,shine:.88,pitch:1.19,resistance:1.12,swatch:'#b6a2d1'},
    {id:'amber',name:'蜂蜜薄膜',note:'暖黄色的一小片，像下午的光。',shape:'round',count:42,columns:7,mobileColumns:5,tone:[248,220,162],haze:.17,shine:.94,pitch:1.18,resistance:1.18,swatch:'#e5c078'},
    {id:'rose',name:'桃子气泡',note:'软软的，也可能很难捏。',shape:'oval',count:54,columns:9,mobileColumns:6,tone:[250,193,201],haze:.13,shine:.91,pitch:1.05,resistance:1.08,swatch:'#e6a2ac'},
    {id:'pillow',name:'空气枕',note:'鼓鼓的一大颗。',shape:'pillow',count:24,columns:6,mobileColumns:4,tone:[228,233,246],haze:.10,shine:.96,pitch:1.45,resistance:1.4,swatch:'#b4c3e2'},
    {id:'mint',name:'雾薄荷',note:'淡淡的绿，细碎的声音。',shape:'round',count:72,columns:9,mobileColumns:7,tone:[194,238,219],haze:.24,shine:.73,pitch:.90,resistance:.88,swatch:'#a6d2bc'},
    {id:'milk',name:'乳白软膜',note:'很软的一张，偶尔却不讲道理。',shape:'round',count:35,columns:7,mobileColumns:5,tone:[255,250,231],haze:.34,shine:.69,pitch:1.30,resistance:1.07,swatch:'#e2dfc6'},
  ];
  // 台面独立抽取，与膜材质、形状、排布交叉组合。
  const SURFACES = [
    {id:'ice',name:'冰蓝桌面',rgb:[126,172,194],end:[181,218,228],pattern:'plain'},
    {id:'chalk',name:'白色绘图纸',rgb:[211,213,202],end:[239,235,218],pattern:'grid'},
    {id:'ink',name:'深灰工作台',rgb:[24,32,40],end:[53,66,77],pattern:'plain'},
    {id:'lilac',name:'紫罗兰渐变',rgb:[145,128,184],end:[211,182,205],pattern:'glow'},
    {id:'kraft',name:'牛皮纸',rgb:[181,143,100],end:[216,190,147],pattern:'fiber'},
    {id:'linen',name:'亚麻布',rgb:[155,163,145],end:[202,203,175],pattern:'woven'},
    {id:'sky',name:'蓝白细条纹',rgb:[136,170,184],end:[193,213,211],pattern:'stripe'},
    {id:'peach',name:'桃色日光',rgb:[207,142,137],end:[248,214,174],pattern:'glow'},
    {id:'terrazzo',name:'碎石桌面',rgb:[189,187,182],end:[224,220,208],pattern:'speckle'},
    {id:'forest',name:'深绿桌面',rgb:[36,75,66],end:[86,117,93],pattern:'fiber'},
    {id:'lemon',name:'柠檬黄',rgb:[185,188,100],end:[239,227,165],pattern:'plain'},
    {id:'slate',name:'蓝灰格纹',rgb:[83,106,129],end:[142,158,174],pattern:'grid'},
  ];
  const LAYOUTS = [
    {id:'grid',name:'整齐方阵',stagger:0,row:1,jitter:.008,spread:.95},
    {id:'hex',name:'密排错位',stagger:.5,row:.88,jitter:.006,spread:.98},
    {id:'loose',name:'疏松排列',stagger:.22,row:1.10,jitter:.043,spread:.80},
    {id:'ribbon',name:'细长条',stagger:.42,row:.93,jitter:.017,spread:.94},
    {id:'mixed',name:'大小不一',stagger:.36,row:1.02,jitter:.028,spread:.90},
  ];
  const $ = id => document.getElementById(id);
  const canvas = $('sheet'), ctx = canvas.getContext('2d'), stage = $('stage');
  const clamp = (n,a,b) => Math.min(b,Math.max(a,n));
  const mix = (a,b,t) => a+(b-a)*t;
  const random = (a,b) => a+Math.random()*(b-a);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = {width:760,height:550,bounds:{l:40,r:720,t:30,b:520},bubbles:[],paper:PAPERS[0],fold:0,twist:0,time:0};
  const audio = new POPAudio({volume:CONFIG.soundVolume,sampleUrls:CONFIG.sampleUrls});
  const pointers = new Map();
  let mode='flat', targetFold=0, targetTwist=0, frameId=0, lastFrame=0;
  let serial=0, sheetSerial=0, columns=8, selected=0, keyboardActive=false;
  let bag=[], surfaceBag=[], layoutBag=[], lastCrinkle=0, completed=false, toastTimer=0, toastQueue=[], toastActive=false;
  const discoveries = POPDiscoveries.create({
    paperIds:PAPERS.map(p=>p.id),
    onUnlock: entry => queueToast(entry),
    onChange: () => refreshAlbum(),
  });

  // 01 / 纸张。独立洗牌袋保证每类基础选项都能遇见，且相邻两张不会相同。
  function shuffled(items) {
    const out=items.slice();
    for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
    return out;
  }
  function nextFrom(items, pool, previous) {
    if(!pool.length){pool.push(...shuffled(items));if(pool[0].id===previous)[pool[0],pool[1]]=[pool[1],pool[0]];}
    return pool.shift();
  }
  function createBubble(i) {
    const roll=Math.random();
    const resistance=(roll<.31?random(.57,.80):roll<.70?random(.86,1.37):roll<.94?random(1.42,2.75):random(3.05,4.35))*scene.paper.resistance;
    // 音色既受阻力/气量影响，也有独立的随机膜厚与缺陷。
    const audioRoll=Math.random();
    const sound=audioRoll<CONFIG.quietChance?'silent':audioRoll<CONFIG.quietChance+CONFIG.hissChance?'hiss':audioRoll<CONFIG.quietChance+CONFIG.hissChance+CONFIG.doubleChance?'double':Math.random() < (resistance>1.7?.63:.24)?'thud':'crisp';
    const air=random(.83,1.10);
    return {i,x:0,y:0,radius:30,angle:random(-.16,.16)*(scene.paper.shape==='heart'?.34:1),seed:Math.random(),size:random(.94,1.035),
      rim:Array.from({length:24},()=>random(.971,1.03)),facets:Array.from({length:14},()=>Math.random()),
      resistance,pitch:random(.82,1.20)*scene.paper.pitch,contact:random(.88,1.11),sound,air,visualAir:air,link:null,transferUsed:false,vented:false,transferGlow:0,membrane:random(.8,1.22),
      popped:false,popAge:1000,stress:0,squash:0,fatigue:0,pending:null,
      special:false,revealed:false,highlight:false,attempts:0};
  }
  function layout() {
    const mobile=window.innerWidth<=540,L=scene.arrangement;
    scene.width=mobile?560:760;scene.height=mobile?700:550;
    const base=mobile?scene.paper.mobileColumns:scene.paper.columns;
    columns=scene.layoutColumns || (scene.layoutColumns=clamp(base+scene.columnDelta+(L.id==='ribbon'?(mobile?-1:3):0),3,15));
    const rows=Math.ceil(scene.bubbles.length/columns),stagger=scene.paper.shape==='heart'?L.stagger*.65:L.stagger;
    const step=Math.min((scene.width-86)/(columns+stagger),(scene.height-78)/(1+(rows-1)*L.row))*scene.sheetScale;
    const x0=(scene.width-(columns-1+stagger)*step)/2+scene.offsetX*(mobile?.5:1);
    const y0=(scene.height-(rows-1)*step*L.row)/2+scene.offsetY;
    for(const b of scene.bubbles){const row=Math.floor(b.i/columns),column=b.i%columns;
      b.x=x0+column*step+(row%2)*step*stagger+Math.sin(b.seed*33)*step*L.jitter;
      b.y=y0+row*step*L.row+Math.cos(b.seed*45)*step*L.jitter;
      b.radius=step*.455*L.spread*b.size*(L.id==='mixed'?.68+b.seed*.37:1);
    }
    const pad=step*.60;
    scene.bounds={l:x0-pad,r:x0+(columns-1+stagger)*step+pad,t:y0-pad,b:y0+(rows-1)*step*L.row+pad};
    canvas.style.aspectRatio=`${scene.width} / ${scene.height}`;
    resizeCanvas();
  }
  function chooseDefects(){
    // 独立抽样：一张可能没有倔强泡泡，也可能有好几颗。
    const candidates=shuffled(scene.bubbles);let draw=Math.random(),n=0;
    while(n<CONFIG.stubbornWeights.length-1&&draw>=CONFIG.stubbornWeights[n]){draw-=CONFIG.stubbornWeights[n];n++;}
    for(const b of candidates.slice(0,n)){b.special=true;b.resistance=random(1.12,2.4);}
    // 缺陷气路只在邻近、非倔强泡泡之间建立；一颗只参与一对。
    if(Math.random()<CONFIG.linkChance){
      const pairs=Math.random()<.20?3:Math.random()<.45?2:1;
      let made=0;
      for(const b of candidates){if(made>=pairs)break;if(b.special||b.link!==null)continue;
        // 同行直接邻居，避免窗口变化时气路跨到另一行。
        const other=scene.bubbles.find(v=>!v.special&&v.link===null&&v.i!==b.i&&Math.floor(v.i/columns)===Math.floor(b.i/columns)&&Math.abs(v.i-b.i)===1);
        if(!other)continue;
        b.link=other.i;other.link=b.i;b.donor=true;other.donor=false;b.resistance=Math.min(b.resistance,random(.9,1.65));made++;
      }
    }
  }
  function resizeCanvas() {
    const rect=canvas.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.max(1,Math.round(rect.width*dpr));canvas.height=Math.max(1,Math.round(rect.height*dpr));
    requestFrame();
  }
  function newSheet(first=false) {
    cancelAll();audio.stopAll();
    const base=nextFrom(PAPERS,bag,scene.paper.id), surface=nextFrom(SURFACES,surfaceBag,scene.surface?.id), arrangement=nextFrom(LAYOUTS,layoutBag,scene.arrangement?.id);
    scene.surface=surface;scene.arrangement=arrangement;
    scene.paper={...base,table:surface.rgb,haze:clamp(base.haze+random(-.045,.055),.025,.42),shine:clamp(base.shine+random(-.05,.06),.64,1)};
    scene.layoutColumns=0;scene.columnDelta=Math.floor(random(-1,2));scene.sheetScale=random(.87,1);scene.rotation=random(-.058,.058);scene.offsetX=random(-16,16);scene.offsetY=random(-10,10);
    scene.edgeWiggle=random(2,7);scene.cut= Math.random()<.42?'torn':'straight';
    scene.fold=targetFold=scene.twist=targetTwist=0;
    const count=clamp(base.count+Math.round(random(-.16,.16)*base.count),18,124);
    scene.bubbles=Array.from({length:count},(_,i)=>createBubble(i));
    sheetSerial++;completed=false;selected=0;keyboardActive=false;setMode('flat',false);
    layout();chooseDefects();
    $('paper-name').textContent=scene.paper.name;$('paper-note').textContent=scene.paper.note;
    document.documentElement.style.setProperty('--tint',scene.paper.swatch);
    stage.dataset.dark=String(surface.rgb[0]*.21+surface.rgb[1]*.72+surface.rgb[2]*.07<95);
    discoveries.sheet(scene.paper.id);refreshAlbum();syncDOM();
    $('a11y-status').textContent=`换成${scene.paper.name}，${scene.bubbles.length}颗泡泡。`;
  }

  // 02 / 发现册与提示。只记录发现，不保存捏泡泡的临时状态。
  function queueToast(entry) {toastQueue.push(entry);showNextToast();}
  function showNextToast() {
    if(toastActive||!toastQueue.length)return;
    toastActive=true;const entry=toastQueue.shift();
    $('toast-mark').textContent=entry.mark||'✳';$('toast-title').textContent=entry.title;
    $('toast-description').textContent=entry.description||'';$('toast').classList.add('visible');
    toastTimer=window.setTimeout(()=>{$('toast').classList.remove('visible');toastTimer=window.setTimeout(()=>{toastActive=false;showNextToast();},220);},3400);
  }
  function refreshAlbum() {
    const state=discoveries.snapshot(),unlocked=new Set(state.unlocked),seen=new Set(state.seenPapers);
    $('discover-count').textContent=`${unlocked.size}`;
    const cards=document.createDocumentFragment();
    for(const def of discoveries.definitions){
      const open=unlocked.has(def.id),card=document.createElement('article');card.className=`achievement${open?'':' locked'}`;
      const mark=document.createElement('span');mark.className='achievement-mark';mark.setAttribute('aria-hidden','true');mark.textContent=open?def.mark:'·';
      const body=document.createElement('div'),title=document.createElement('h3'),desc=document.createElement('p');
      const secret=['stubborn','transfer','silence','sigh','patience','company','echo'].includes(def.id);
      title.textContent=secret&&!open?'还没有遇见':def.title;
      desc.textContent=secret&&!open?'随手捏捏，某个瞬间会明白。':def.description;
      card.setAttribute('aria-label',`${open?'已发现':'未发现'}：${title.textContent}`);body.append(title,desc);card.append(mark,body);cards.append(card);
    }
    $('achievement-grid').replaceChildren(cards);
    const stamps=document.createDocumentFragment();
    for(const paper of PAPERS){const item=document.createElement('div');item.className=`paper-stamp${seen.has(paper.id)?'':' unseen'}`;
      const color=document.createElement('span'),name=document.createElement('span');color.className='stamp-color';color.style.setProperty('--stamp',paper.swatch);color.setAttribute('aria-hidden','true');color.textContent=seen.has(paper.id)?(paper.shape==='heart'?'♡':'✓'):'?';name.textContent=paper.name;item.append(color,name);stamps.append(item);}
    $('paper-stamps').replaceChildren(stamps);
    $('save-note').textContent=state.storageAvailable?'发现会留在当前浏览器里。':'当前浏览器暂时无法保存，发现会保留到这次体验结束。';
  }
  function revealStubborn(b,heldMs=0) {
    if(!b.special)return;
    if(b.attempts>=3||heldMs>=CONFIG.stubbornHoldMs){
      if(!b.revealed){b.revealed=true;$('instructions').textContent='这颗真的捏不爆。它赢了，给它留个位置吧。';$('a11y-status').textContent='发现了一颗捏不破的泡泡。';}
      discoveries.stubborn({attempts:b.attempts,heldMs});
      if(scene.bubbles.filter(v=>v.special&&v.revealed).length>=2)discoveries.event('company');
    }
  }
  function recordAttempt(p,b) {
    if(!b?.special||p.mode!=='flat'||p.attempts.has(b.i))return;
    p.attempts.add(b.i);b.attempts++;revealStubborn(b);
  }

  // 03 / 唯一的破裂入口：任何输入方式都不能绕过特殊泡泡的保护。
  function checkComplete(){
    if(!completed&&scene.bubbles.every(item=>item.popped||item.special)){
      completed=true;discoveries.complete();$('instructions').textContent=scene.bubbles.some(item=>item.special)?'能捏的都捏完了。倔的那些，就留着吧。':'这一张，已经心满意足了。';
    }
  }
  function collapse(b,vented=false){b.popped=true;b.vented=vented;b.slowLeak=vented||b.sound==='hiss';b.air=0;b.popAge=0;b.stress=0;b.pending=null;}
  function popBubble(b,force,gesture) {
    if(b.popped||b.special)return false;
    const other=b.link===null?null:scene.bubbles[b.link];
    // 熔接不严的一对：第一次挤压气体移到邻居，守恒，不算爆裂。
    if(b.donor&&!b.transferUsed&&other&&!other.popped){
      const moved=Math.max(0,Math.min(b.air-.10,2.15-other.air));
      if(moved>.25){
        b.air-=moved;other.air+=moved;b.transferUsed=true;b.pending=null;b.stress=0;
        b.transferGlow=other.transferGlow=1;other.resistance*=.85;
        audio.hiss(.23);discoveries.event('transfer');
        $('instructions').textContent='没破？空气好像跑到旁边去了。';return false;
      }
    }
    // 空的连通泡不能独立发声；有气的邻居破裂后，另一侧一起泄气。
    if(b.air<.24&&other&&!other.popped){b.pending=null;b.stress=0;return false;}
    const air=b.air, sound=b.sound, resistance=b.resistance;
    collapse(b);
    if(other&&!other.popped){collapse(other,true);}
    audio.pop({...b,air},force,gesture.mode==='gather'?Math.random()*.028:0);
    discoveries.pop({gestureId:gesture.id,mode:gesture.mode,paperId:scene.paper.id});
    if(sound==='silent')discoveries.event('silence');
    if(sound==='hiss')discoveries.event('sigh');
    if(sound==='double')discoveries.event('echo');
    if(resistance>=2.7&&gesture.mode==='flat'&&gesture.heldMs>=650)discoveries.event('patience');
    checkComplete();syncDOM();return true;
  }
  function applyForce(b,force,p,now=performance.now()) {
    if(!b||b.popped)return;
    if(b.air<.24&&b.link!==null&&!scene.bubbles[b.link].popped)return;
    b.stress=Math.max(b.stress,force);
    if(b.special){
      if(p.mode==='flat'&&force>.55){if(!p.specialSince.has(b.i))p.specialSince.set(b.i,now);revealStubborn(b,now-p.specialSince.get(b.i));}
      return;
    }
    if(force+b.fatigue>=b.resistance&&!b.pending){
      const age=now-p.entered;
      b.pending={at:now+Math.max(0,CONFIG.minimumPressMs-age),force,gesture:{id:p.id,mode:p.mode,heldMs:Math.max(0,now-p.entered)}};
    }
  }
  function releaseTarget(p,cancel=false) {
    const b=p.current;
    if(b&&!b.popped){
      if(!cancel){recordAttempt(p,b);b.fatigue=Math.min(.23,b.fatigue+Math.min(b.stress,1)*.055);}
      if(!b.pending)b.stress=0;
    }
    p.current=null;
  }
  function setTarget(p,b,now) {
    if(p.current===b)return;
    releaseTarget(p);p.current=b;p.entered=now;
    if(b&&!b.popped){b.stress=Math.max(b.stress,.4);if(b.special)p.specialSince.set(b.i,now);}
  }
  function pointFromEvent(e) {
    const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*scene.width/r.width,y:(e.clientY-r.top)*scene.height/r.height};
  }
  function hit(point) {
    let best=null,distance=Infinity;
    for(const b of scene.bubbles){
      const g=POPDraw.geometry(scene,b),det=g.a*g.d-g.b*g.c;
      if(Math.abs(det)<.01)continue;
      const dx=point.x-g.x,dy=point.y-g.y;
      const x=(g.d*dx-g.c*dy)/det,y=(-g.b*dx+g.a*dy)/det;
      const d=Math.hypot(x,y)/b.radius;
      if(d<1.09&&d<distance){best=b;distance=d;}
    }
    return best;
  }
  function inside(point) {
    const {l,r,t,b}=scene.bounds;
    if(mode==='flat')return !!hit(point)||(point.x>=l-5&&point.x<=r+5&&point.y>=t-5&&point.y<=b+5);
    return Math.hypot(point.x-scene.width/2,point.y-scene.height/2)<Math.min(scene.width,scene.height)*.4;
  }
  function devicePressure(e) {
    // 普通鼠标常报告固定的 0.5，不能当成真实压力。
    return e.pointerType==='pen'||(e.pointerType==='touch'&&e.pressure!==.5)?clamp(e.pressure||0,0,1):0;
  }
  function newGesture(point,e={}) {
    const now=performance.now();return {...point,id:`${sheetSerial}:${++serial}`,mode,start:now,entered:now,last:now,current:null,pressure:devicePressure(e),motion:0,attempts:new Set(),specialSince:new Map()};
  }
  function pointerDown(e) {
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if($('discoveries-dialog').open)return;
    const point=pointFromEvent(e);if(!inside(point))return;
    e.preventDefault();audio.unlock();keyboardActive=false;
    const p=newGesture(point,e);pointers.set(e.pointerId,p);
    try{canvas.setPointerCapture(e.pointerId);}catch(_){}
    if(mode==='flat')setTarget(p,hit(point),p.start);else{targetFold=.97;audio.crinkle(.75);}
    requestFrame();
  }
  function trace(p,point,now) {
    const dx=point.x-p.x,dy=point.y-p.y,distance=Math.hypot(dx,dy),dt=Math.max(12,now-p.last);
    if(mode==='flat'){
      const steps=Math.min(220,Math.max(1,Math.ceil(distance/CONFIG.dragStep))),visited=new Set();
      const impulse=.94+Math.min(.32,distance/dt*.055)+Math.max(0,p.pressure-.55)*.65;
      for(let i=1;i<=steps;i++){
        const b=hit({x:mix(p.x,point.x,i/steps),y:mix(p.y,point.y,i/steps)});
        setTarget(p,b,now);
        if(b&&distance>4&&!visited.has(b.i)){visited.add(b.i);applyForce(b,impulse,p,now);}
      }
    }else{
      targetTwist=clamp(targetTwist+(dx+dy*.6)/160,-2.8,2.8);
      p.motion=clamp(p.motion+distance/160,0,1);targetFold=.97;
      if(distance>4)audio.crinkle(clamp(distance/28,.25,1));
    }
    p.x=point.x;p.y=point.y;p.last=now;
  }
  function pointerMove(e) {
    const p=pointers.get(e.pointerId);if(!p)return;
    if(e.pointerType==='mouse'&&!(e.buttons&1)){endPointer(e,true);return;}
    e.preventDefault();p.pressure=devicePressure(e);
    const samples=typeof e.getCoalescedEvents==='function'?e.getCoalescedEvents():[];
    for(const sample of samples)trace(p,pointFromEvent(sample),performance.now());
    trace(p,pointFromEvent(e),performance.now());requestFrame();
  }
  function endPointer(e,cancel=false) {
    const p=pointers.get(e.pointerId);if(!p)return;
    if(!cancel){audio.unlock();trace(p,pointFromEvent(e),performance.now());
      if(p.mode==='flat'&&p.current)applyForce(p.current,Math.max(CONFIG.tapForce,.4+(performance.now()-p.entered)/1000*CONFIG.holdForcePerSecond),p);
      if(p.mode==='gather')for(const index of p.specialSince.keys())recordAttempt(p,scene.bubbles[index]);
    }else for(const b of scene.bubbles){if(b.pending?.gesture.id===p.id){b.pending=null;b.stress=0;}}
    releaseTarget(p,cancel);pointers.delete(e.pointerId);
    try{if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);}catch(_){}
    if(mode==='gather'&&!pointers.size)targetFold=.69;
    requestFrame();
  }
  function cancelAll() {
    for(const [id,p] of pointers){releaseTarget(p,true);pointers.delete(id);if(typeof id==='number')try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);}catch(_){} }
    for(const b of scene.bubbles){b.stress=0;b.pending=null;}
    if(mode==='gather')targetFold=.69;
  }
  function setMode(next,play=true) {
    cancelAll();mode=next;targetFold=mode==='gather'?.69:0;targetTwist=mode==='gather'?.22:0;
    for(const id of ['flat','gather']){const button=$(id),active=id===mode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
    stage.dataset.mode=mode;$('instructions').textContent=mode==='flat'?'轻按或按住滑过，难捏的那颗多按一会儿。':'按住挤压，再拖动拧一拧。松手，它会稍稍舒展开。';
    if(play){audio.unlock();audio.crinkle(.7);}requestFrame();
  }

  // 04 / 逐帧更新模拟压力；静止时停止刷新，节省手机电量。
  function update(now,dt) {
    const rate=reducedMotion?1:1-Math.exp(-dt*12);
    scene.fold=mix(scene.fold,targetFold,rate);scene.twist=mix(scene.twist,targetTwist,rate);scene.time=now;
    if(Math.abs(scene.fold-targetFold)<.001)scene.fold=targetFold;
    if(Math.abs(scene.twist-targetTwist)<.001)scene.twist=targetTwist;
    let active=scene.fold!==targetFold||scene.twist!==targetTwist||pointers.size>0;
    for(const b of scene.bubbles)if(!b.pending)b.stress=0;
    if(mode==='flat'){
      for(const p of pointers.values())if(p.current)applyForce(p.current,.4+(now-p.entered)/1000*CONFIG.holdForcePerSecond+Math.max(0,p.pressure-.55)*1.1,p,now);
    }else if(pointers.size){
      for(const p of pointers.values()){
        p.motion=Math.max(0,p.motion-dt*.8);
        const power=.56+Math.min(4,(now-p.start)/1000*1.65)+p.motion*.64+Math.max(0,p.pressure-.55)*.8;
        for(const b of scene.bubbles){if(b.popped)continue;const g=POPDraw.geometry(scene,b),d=Math.hypot(g.x-p.x,g.y-p.y);
          const contact=clamp(1.3-d/(Math.min(scene.width,scene.height)*.46),.32,1)*b.contact;
          applyForce(b,power*contact,p,now);
        }
      }
      if(now-lastCrinkle>135){audio.crinkle(.4);lastCrinkle=now;}
    }
    for(const b of scene.bubbles){
      const delta=b.air-b.visualAir;
      if(Math.abs(delta)>.002){b.visualAir=mix(b.visualAir,b.air,reducedMotion?1:1-Math.exp(-dt*(b.slowLeak?6:13)));active=true;}else b.visualAir=b.air;
      if(b.transferGlow>0){b.transferGlow=Math.max(0,b.transferGlow-dt*1.65);active=true;}
      b.highlight=keyboardActive&&b.i===selected;
      if(b.pending){active=true;if(now>=b.pending.at){const pending=b.pending;popBubble(b,pending.force,pending.gesture);}}
      if(b.popped){if(b.popAge<220){b.popAge+=dt*1000;active=true;}continue;}
      const target=clamp(b.stress/b.resistance,0,b.special?.92:1),ease=reducedMotion?1:1-Math.exp(-dt*(target>b.squash?25:14));
      b.squash=mix(b.squash,target,ease);
      if(Math.abs(b.squash-target)<.003)b.squash=target;else active=true;
    }
    return active;
  }
  function render() {
    ctx.setTransform(canvas.width/scene.width,0,0,canvas.height/scene.height,0,0);
    POPDraw.draw(ctx,scene);
  }
  function frame(now) {
    frameId=0;const dt=lastFrame?clamp((now-lastFrame)/1000,.001,.05):.016;lastFrame=now;
    const again=update(now,dt);render();syncDOM();
    if(again)requestFrame();else lastFrame=0;
  }
  function requestFrame(){if(!frameId&&!document.hidden)frameId=requestAnimationFrame(frame);}
  function syncDOM() {
    canvas.dataset.paper=scene.paper.id;canvas.dataset.mode=mode;
    canvas.dataset.total=String(scene.bubbles.length);canvas.dataset.popped=String(scene.bubbles.filter(b=>b.popped).length);
    canvas.dataset.discovered=String(scene.bubbles.filter(b=>b.revealed).length);
    canvas.dataset.active=String(pointers.size);canvas.dataset.fold=scene.fold.toFixed(3);
    const soundState=audio.snapshot();
    canvas.dataset.audio=soundState.contextState;canvas.dataset.playedPops=String(soundState.playedPops);
  }

  // 05 / 键盘等价操作，同样遵守阻力和特殊泡泡规则。
  canvas.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();if(pointers.has('keyboard'))return;
      const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[e.key];
      selected=clamp(selected+offset,0,scene.bubbles.length-1);keyboardActive=true;
      $('a11y-status').textContent=`泡泡${selected+1}，${scene.bubbles[selected].popped?'已瘪':scene.bubbles[selected].air<.24?'已挤扁但未破裂':'未破裂'}`;requestFrame();
    }
    if(e.code==='Space'||e.code==='Enter'){e.preventDefault();if(e.repeat||pointers.has('keyboard'))return;audio.unlock();keyboardActive=true;
      const b=scene.bubbles[selected],g=POPDraw.geometry(scene,b),p=newGesture({x:g.x,y:g.y});pointers.set('keyboard',p);
      if(mode==='flat')setTarget(p,b,p.start);else{p.x=scene.width/2;p.y=scene.height/2;targetFold=.97;}requestFrame();
    }
  });
  canvas.addEventListener('keyup',e=>{if(e.code!=='Space'&&e.code!=='Enter')return;
    e.preventDefault();const p=pointers.get('keyboard');if(!p)return;
    if(mode==='flat'&&p.current)applyForce(p.current,Math.max(CONFIG.tapForce,.4+(performance.now()-p.entered)/1000*CONFIG.holdForcePerSecond),p);
    else for(const i of p.specialSince.keys())recordAttempt(p,scene.bubbles[i]);
    releaseTarget(p);pointers.delete('keyboard');if(mode==='gather')targetFold=.69;requestFrame();
  });
  canvas.addEventListener('blur',()=>{keyboardActive=false;if(pointers.has('keyboard'))cancelAll();requestFrame();});
  canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);
  canvas.addEventListener('pointerup',e=>endPointer(e));canvas.addEventListener('pointercancel',e=>endPointer(e,true));
  canvas.addEventListener('lostpointercapture',e=>endPointer(e,true));canvas.addEventListener('contextmenu',e=>e.preventDefault());
  $('flat').addEventListener('click',()=>setMode('flat'));$('gather').addEventListener('click',()=>setMode('gather'));
  $('reset').addEventListener('click',()=>newSheet());
  $('sound').addEventListener('click',()=>{audio.setEnabled(!audio.snapshot().enabled);const enabled=audio.snapshot().enabled;
    $('sound').setAttribute('aria-pressed',String(enabled));$('sound').setAttribute('aria-label',`声音：${enabled?'开启':'关闭'}`);$('sound-label').textContent=enabled?'声音开着':'安静一会儿';});
  const dialog=$('discoveries-dialog');
  $('discoveries-open').addEventListener('click',()=>{cancelAll();audio.stopAll();refreshAlbum();dialog.showModal();requestFrame();});
  $('discoveries-close').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  function pause(){cancelAll();audio.stopAll();lastFrame=0;requestFrame();}
  window.addEventListener('blur',pause);document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();if(frameId)cancelAnimationFrame(frameId);frameId=0;}else requestFrame();});
  window.addEventListener('resize',()=>{cancelAll();layout();});
  newSheet(true);
  // 仅返回副本，方便学习和自动化检查；没有调试按钮或改状态的捷径。
  window.POP=Object.freeze({snapshot:()=>({version:'P3',surface:scene.surface.id,arrangement:scene.arrangement.id,cut:scene.cut,rotation:scene.rotation,bounds:{...scene.bounds},mode,paper:scene.paper.id,size:{width:scene.width,height:scene.height},fold:scene.fold,twist:scene.twist,activePointers:pointers.size,
    discoveries:discoveries.snapshot(),audio:audio.snapshot(),bubbles:scene.bubbles.map(b=>{const g=POPDraw.geometry(scene,b);return {i:b.i,x:g.x,y:g.y,radius:b.radius,resistance:b.resistance,popped:b.popped,special:b.special,air:b.air,visualAir:b.visualAir,link:b.link,donor:!!b.donor,transferUsed:b.transferUsed,vented:b.vented,sound:b.sound,revealed:b.revealed,squash:b.squash,attempts:b.attempts,pending:!!b.pending};})})});
})();
