"""Actual Chromium interaction checks. Requires Playwright + Chromium for testing only."""
import os, math, json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1];HTML=(ROOT/'POP-P3.html').read_text();OUT=ROOT/'previews';OUT.mkdir(exist_ok=True)
checks=[]
def check(label,result):
    assert result,label
    checks.append(label);print('PASS:',label,flush=True)
def snap(p):return p.evaluate('POP.snapshot()')
def normal(s,f=lambda x:True):return next((b for b in s['bubbles'] if not b['popped'] and not b['special'] and b['link'] is None and f(b)),None)
def state(p,b):return snap(p)['bubbles'][b['i']]
def pos(p,b):
    box=p.locator('#sheet').bounding_box();s=snap(p)['size'];return box['x']+b['x']*box['width']/s['width'],box['y']+b['y']*box['height']/s['height']
def press(p,b,ms):
    p.mouse.move(*pos(p,b));p.mouse.down();p.wait_for_timeout(ms);p.mouse.up();p.wait_for_timeout(160)
def next_sheet(p):p.locator('#reset').click();p.wait_for_timeout(100)
def find(p,pred):
    for i in range(30):
        s=snap(p)
        if pred(s):return s
        next_sheet(p)
    raise AssertionError('No matching paper in sample')
def init(p,seed):
    p.evaluate('''seed=>{Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);window.__peak=0;const C=window.AudioContext||window.webkitAudioContext;if(C){const orig=C.prototype.createDynamicsCompressor;C.prototype.createDynamicsCompressor=function(...args){const compressor=orig.apply(this,args),a=this.createAnalyser();a.fftSize=2048;const g=this.createGain();g.gain.value=0;compressor.connect(a).connect(g).connect(this.destination);const arr=new Float32Array(2048);setInterval(()=>{a.getFloatTimeDomainData(arr);for(const v of arr)window.__peak=Math.max(window.__peak,Math.abs(v));},9);return compressor;};}}''',seed)
    # Sandbox blocks file:// and HTTP navigation; load the exact standalone bytes instead.
    p.set_content(HTML);p.wait_for_function("window.POP && document.querySelector('#sheet').dataset.total");p.wait_for_timeout(150)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('POP_BROWSER_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);p=browser.new_page(viewport={'width':1280,'height':960});errors=[];p.on('pageerror',lambda e:errors.append(str(e)));init(p,20261201)
    check('P3 renders; paper number removed',snap(p)['version']=='P3' and p.locator('#paper-series').count()==0)
    samples=[]
    for i in range(13):
        s=snap(p);record=(s['paper'],s['surface'],s['arrangement'],len(s['bubbles']),sum(x['special'] for x in s['bubbles']));
        if samples:assert all(a!=b for a,b in zip(record[:3],samples[-1][:3]))
        samples.append(record)
        if i<6:p.screenshot(path=str(OUT/f'{i+1:02d}-{s["paper"]}-{s["surface"]}-{s["arrangement"]}.png'))
        if i<12:next_sheet(p)
    check('all 10 materials, 12 surfaces, 5 layouts, no repeats',len({x[0] for x in samples})==10 and len({x[1] for x in samples})==12 and len({x[2] for x in samples})==5)
    check('0, 1, multiple stubborn counts sampled',{0,1}.issubset({x[4] for x in samples}) and any(x[4]>=2 for x in samples))
    s=find(p,lambda s:normal(s,lambda x:x['resistance']<.8 and x['sound']=='crisp') and normal(s,lambda x:x['resistance']>2.7));soft=normal(s,lambda x:x['resistance']<.8 and x['sound']=='crisp');hard=normal(s,lambda x:x['resistance']>2.7)
    p.locator('#sound').click();p.locator('#sound').click();p.wait_for_timeout(150);press(p,soft,35);check('real mouse tap pops soft bubble',state(p,soft)['popped']);check('nonzero Web Audio output',p.evaluate('window.__peak')>.0005 and snap(p)['audio']['contextState']=='running')
    press(p,hard,35);check('hard bubble survives tap',not state(p,hard)['popped']);press(p,hard,math.ceil((hard['resistance']-.4)/2.65*1000)+280);check('hard bubble pops after hold',state(p,hard)['popped'])
    s=find(p,lambda s:any(x['donor'] and not x['popped'] for x in s['bubbles']));a=next(x for x in s['bubbles'] if x['donor'] and not x['popped']);z=s['bubbles'][a['link']];air=a['air']+z['air'];old=s['audio']['playedPops'];press(p,a,1000);p.wait_for_timeout(600);d,e=state(p,a),state(p,z)
    check('air moves, no rupture, air conserved',not d['popped'] and not e['popped'] and d['air']<.24 and e['air']>z['air'] and abs(d['air']+e['air']-air)<1e-8 and snap(p)['audio']['playedPops']==old);p.screenshot(path=str(OUT/'air-transfer.png'))
    press(p,a,450);check('drained donor cannot pop alone',not state(p,a)['popped']);press(p,z,2300);check('receiver vents both pockets',state(p,a)['vented'] and state(p,a)['popped'] and state(p,z)['popped'])
    for kind in ['silent','thud','hiss','double']:
        s=find(p,lambda s:normal(s,lambda x:x['sound']==kind));cell=normal(s,lambda x:x['sound']==kind);old=s['audio']['playedPops'];count=s['audio']['soundCounts'][kind];p.wait_for_timeout(350);p.evaluate('window.__peak=0');press(p,cell,math.ceil(max(.12,(cell['resistance']-.4)/2.65)*1000)+180);p.wait_for_timeout(350)
        result=snap(p);check('sound class '+kind,state(p,cell)['popped'] and result['audio']['soundCounts'][kind]==count+1 and result['audio']['playedPops']==old+(kind!='silent'));peak=p.evaluate('window.__peak');check('audio output '+kind,peak<.0005 if kind=='silent' else peak>.0005)
    s=find(p,lambda s:sum(x['special'] for x in s['bubbles'])>=2);special=[x for x in s['bubbles'] if x['special']][:2]
    for x in special:press(p,x,1850)
    check('two stubborn bubbles remain intact and revealed',all(state(p,x)['revealed'] and not state(p,x)['popped'] for x in special) and 'company' in snap(p)['discoveries']['unlocked'])
    p.locator('#gather').click();p.wait_for_timeout(450);box=p.locator('#sheet').bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2;p.mouse.move(x,y);p.mouse.down();p.wait_for_timeout(800);p.mouse.move(x+30,y-20,steps=4);p.wait_for_timeout(1300);p.screenshot(path=str(OUT/'gather.png'));p.mouse.up();p.wait_for_timeout(220);s=snap(p);popped=[x['i'] for x in s['bubbles'] if x['popped']]
    check('gather and twist bursts multiple pockets',len(popped)>=5 and all(not s['bubbles'][x['i']]['popped'] for x in special));p.locator('#flat').click();p.wait_for_timeout(800);check('unfold retains popped states',popped==[x['i'] for x in snap(p)['bubbles'] if x['popped']]);p.screenshot(path=str(OUT/'unfold.png'))
    p.locator('#discoveries-open').click();check('12 discovery entries shown',p.locator('#discoveries-dialog').is_visible() and p.locator('#achievement-grid article').count()==12);p.locator('#discoveries-close').click();p.locator('#sound').click();check('mute stops sound',not snap(p)['audio']['enabled'] and snap(p)['audio']['activeVoices']==0);p.locator('#sound').click();next_sheet(p);check('reset fresh state',all(not x['popped'] for x in snap(p)['bubbles']) and snap(p)['fold']==0)
    def chain(s):
        for start in s['bubbles']:
            row=sorted([x for x in s['bubbles'] if abs(x['y']-start['y'])<start['radius']*.33 and not x['special'] and x['link'] is None and x['resistance']<1.08],key=lambda x:x['x'])
            if len(row)>=4:return row
    s=find(p,chain);row=chain(s);p.mouse.move(*pos(p,row[0]));p.mouse.down();p.mouse.move(*pos(p,row[-1]),steps=3);p.mouse.up();p.wait_for_timeout(260);check('real drag crosses multiple bubbles',sum(state(p,x)['popped'] for x in row)>=3)
    for width in [320,390]:
        m=browser.new_page(viewport={'width':width,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1);m.on('pageerror',lambda e:errors.append(str(e)));init(m,width+91);check(f'mobile {width}px no horizontal overflow',m.evaluate('document.documentElement.scrollWidth<=innerWidth'));s=find(m,lambda s:normal(s,lambda x:x['resistance']<.8));cell=normal(s,lambda x:x['resistance']<.8);m.touchscreen.tap(*pos(m,cell));m.wait_for_timeout(230);check(f'mobile {width}px touch tap',state(m,cell)['popped']);m.screenshot(path=str(OUT/f'mobile-{width}.png'));m.close()
    check('no JavaScript exceptions',not errors);print('SAMPLE:',json.dumps(samples,ensure_ascii=False),flush=True);print(f'ALL {len(checks)} BROWSER CHECKS PASSED',flush=True);browser.close()
