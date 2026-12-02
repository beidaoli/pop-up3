'use strict';

// State integration tests, not a substitute for the browser visual/touch checks.
// Real app modules are driven through their registered DOM event handlers.
// Geometry is an identity projection, so these tests isolate gesture/state rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');

function harness(initialSeed=987654321) {
  let now = 100, serial = 0, seed = initialSeed;
  const frames = new Map(), timers = new Map(), elements = new Map();
  const storage = new Map();
  const setTimeout = (callback, delay = 0) => {
    const id = ++serial; timers.set(id, { callback, at: now + Math.max(0, delay) }); return id;
  };
  function target() {
    const listeners = new Map();
    return {
      addEventListener(type, callback) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(callback);
      },
      emit(type, detail = {}) {
        const event = { target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...detail };
        for (const callback of listeners.get(type) || []) callback(event);
        return event;
      },
    };
  }
  function element() {
    const classes = new Set(), capture = new Set(), attributes = new Map();
    return Object.assign(target(), {
      style: { setProperty() {} }, dataset: {}, textContent: '', children: [], open: false,
      classList: {
        add(name) { classes.add(name); }, remove(name) { classes.delete(name); },
        toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
      },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute(key, value) { attributes.set(key, value); },
      getAttribute(key) { return attributes.get(key); },
      getBoundingClientRect() { return { left: 0, top: 0, right: 760, bottom: 550, width: 760, height: 550 }; },
      getContext() { return { setTransform() {} }; },
      setPointerCapture(id) { capture.add(id); },
      hasPointerCapture(id) { return capture.has(id); },
      releasePointerCapture(id) { capture.delete(id); },
      showModal() { this.open = true; }, close() { this.open = false; },
    });
  }
  const byId = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const document = Object.assign(target(), {
    hidden: false, documentElement: element(),
    getElementById: byId, createDocumentFragment: element, createElement: element,
  });
  function param() {
    return {
      value: 0,
      setValueAtTime(value) { this.value = value; },
      exponentialRampToValueAtTime(value) { this.value = value; },
      setTargetAtTime(value) { this.value = value; }, cancelScheduledValues() {},
    };
  }
  function audioNode() {
    const node = {
      gain: param(), frequency: param(), playbackRate: param(), Q: param(),
      threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
      connect(destination) { return destination; }, disconnect() {}, start() {},
      stop(at) { setTimeout(() => node.onended?.(), Math.max(0, (at ?? now / 1000) * 1000 - now)); },
      onended: null,
    };
    return node;
  }
  class AudioContext {
    constructor() { this.state = 'running'; this.sampleRate = 8000; this.destination = audioNode(); }
    get currentTime() { return now / 1000; }
    createGain() { return audioNode(); }
    createDynamicsCompressor() { return audioNode(); }
    createBiquadFilter() { return audioNode(); }
    createBufferSource() { return audioNode(); }
    createOscillator() { return audioNode(); }
    createBuffer(channels, length, rate) { const samples = new Float32Array(length); return { duration: length / rate, getChannelData: () => samples }; }
    resume() { this.state = 'running'; return Promise.resolve(); }
  }
  const math = Object.create(Math);
  math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const sandbox = Object.assign(target(), {
    document, innerWidth: 1200, devicePixelRatio: 1, Math: math, console, AudioContext,
    performance: { now: () => now }, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setTimeout, clearTimeout: id => timers.delete(id),
    requestAnimationFrame: callback => { const id = ++serial; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    POPDraw: {
      geometry(scene, bubble) { return { x: bubble.x, y: bubble.y, z: 0, a: 1, b: 0, c: 0, d: 1 }; },
      draw() {},
    },
  });
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const name of ['discoveries.js', 'audio.js', 'script.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, name), 'utf8'), sandbox, { filename: name });
  }
  function advance(milliseconds) {
    const end = now + milliseconds;
    while (now < end) {
      now = Math.min(end, now + 16);
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
      const callbacks = [...frames.values()]; frames.clear();
      for (const callback of callbacks) callback(now);
    }
  }
  const snapshot = () => JSON.parse(JSON.stringify(sandbox.POP.snapshot()));
  const point = index => snapshot().bubbles[index];
  function pointer(type, p, pointerId = 1) {
    byId('sheet').emit(type, {
      pointerId, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1,
      clientX: p.x, clientY: p.y, pressure: .5,
    });
  }
  function press(index, milliseconds = 0) {
    const p = point(index); pointer('pointerdown', p); advance(milliseconds); pointer('pointerup', p); advance(80);
  }
  advance(50);
  return { snapshot, point, pointer, press, advance, click: id => byId(id).emit('click'), window: sandbox, element: byId };
}

// Deterministic sampling checks the generator, but the browser smoke test uses real canvas and pointers.
function findSheet(h, predicate, max=80){for(let i=0;i<max;i++){const s=h.snapshot();if(predicate(s))return s;h.click('reset');h.advance(32);}throw Error('sample not found');}
function normal(s,predicate=()=>true){return s.bubbles.find(b=>!b.special&&b.link===null&&predicate(b));}
test('independent shuffle bags: ten materials, twelve backgrounds, five layouts, no immediate repeats',()=>{
  const h=harness(),p=new Set(),bg=new Set(),layout=new Set();let prev=null;
  for(let i=0;i<24;i++){const s=h.snapshot();p.add(s.paper);bg.add(s.surface);layout.add(s.arrangement);if(prev){assert.notEqual(s.paper,prev.paper);assert.notEqual(s.surface,prev.surface);assert.notEqual(s.arrangement,prev.arrangement);}prev=s;h.click('reset');h.advance(32);}
  assert.equal(p.size,10);assert.equal(bg.size,12);assert.equal(layout.size,5);
});
test('sheets can contain zero, one or multiple stubborn bubbles; links are disjoint and adjacent',()=>{
 const h=harness(9),counts=new Set();let pairs=0;
 for(let i=0;i<80;i++){const s=h.snapshot();counts.add(s.bubbles.filter(b=>b.special).length);for(const b of s.bubbles){if(b.link===null)continue;const n=s.bubbles[b.link];assert.equal(n.link,b.i);assert.equal(Math.abs(n.i-b.i),1);assert(!b.special&&!n.special);assert.notEqual(n.donor,b.donor);pairs++;}h.click('reset');h.advance(16);}
 assert(counts.has(0)&&counts.has(1)&&[...counts].some(n=>n>=2));assert(pairs>0);
});
test('soft bubble bursts on a tap, harder one survives and can eventually pop',()=>{
 const h=harness(),s=findSheet(h,s=>normal(s,b=>b.resistance<=.8)&&normal(s,b=>b.resistance>2.8));const soft=normal(s,b=>b.resistance<=.8),hard=normal(s,b=>b.resistance>2.8);
 h.press(soft.i);assert(h.point(soft.i).popped);h.press(hard.i);assert(!h.point(hard.i).popped);h.press(hard.i,2600);assert(h.point(hard.i).popped);assert(h.snapshot().discoveries.unlocked.includes('patience'));
});
test('stubborn bubble never pops after several attempts, long press or gathering',()=>{
 const h=harness(),s=findSheet(h,s=>s.bubbles.some(b=>b.special)),b=s.bubbles.find(b=>b.special);h.press(b.i,2500);assert(!h.point(b.i).popped);assert(h.point(b.i).revealed);h.click('gather');h.advance(500);const p={x:380,y:275};h.pointer('pointerdown',p);h.advance(4300);h.pointer('pointerup',p);h.advance(200);assert(!h.point(b.i).popped);assert(h.snapshot().bubbles.some(x=>x.popped));
});
test('air transfer conserves air, no rupture, receiver later vents both pockets',()=>{
 const h=harness(),s=findSheet(h,s=>s.bubbles.some(b=>b.donor)),b=s.bubbles.find(b=>b.donor),n=s.bubbles[b.link],total=b.air+n.air;
 h.press(b.i,2000);const a=h.point(b.i),z=h.point(n.i);assert(!a.popped&&!z.popped);assert(a.air<.24);assert(z.air>n.air);assert(Math.abs(a.air+z.air-total)<1e-9);assert(a.transferUsed);assert(h.snapshot().discoveries.unlocked.includes('transfer'));
 h.press(b.i,2200);assert(!h.point(b.i).popped);h.press(n.i,2800);assert(h.point(b.i).popped&&h.point(n.i).popped);assert(h.point(b.i).vented);assert.equal(h.point(b.i).air+h.point(n.i).air,0);
});
test('receiver pressed first: both pockets deflate exactly once, no stranded donor',()=>{
 const h=harness(),s=findSheet(h,s=>s.bubbles.some(b=>b.donor)),b=s.bubbles.find(b=>b.donor),n=s.bubbles[b.link];h.press(n.i,3000);assert(h.point(n.i).popped&&h.point(b.i).popped);assert(h.point(b.i).vented);const count=h.snapshot().audio.playedPops;h.press(b.i,1200);assert.equal(h.snapshot().audio.playedPops,count);
});
test('five sound classes each have independent behavior; silent pop has no played sound',()=>{
 const h=harness(123);for(const sound of ['silent','crisp','thud','hiss','double']){const s=findSheet(h,s=>normal(s,b=>b.sound===sound));const b=normal(s,b=>b.sound===sound),before=h.snapshot().audio.playedPops,prior=h.snapshot().audio.soundCounts[sound];h.press(b.i,3000);const after=h.snapshot();assert(h.point(b.i).popped);assert.equal(after.audio.soundCounts[sound],prior+1);assert.equal(after.audio.playedPops-before,sound==='silent'?0:1);h.click('reset');h.advance(32);}
});
test('gather then unfold preserves collapse and links; reset cancels active gesture',()=>{
 const h=harness(),s=h.snapshot();h.click('gather');h.advance(500);assert(h.snapshot().fold>.6);const p={x:380,y:275};h.pointer('pointerdown',p);h.advance(3200);h.pointer('pointerup',p);h.advance(300);const popped=h.snapshot().bubbles.filter(b=>b.popped).map(b=>b.i);assert(popped.length>0);h.click('flat');h.advance(800);assert.equal(h.snapshot().fold,0);assert.deepEqual(h.snapshot().bubbles.filter(b=>b.popped).map(b=>b.i),popped);h.pointer('pointerdown',h.point(0));h.click('reset');h.advance(400);assert.equal(h.snapshot().activePointers,0);assert(h.snapshot().bubbles.every(b=>!b.popped));
});
test('completing a sheet excludes stubborn pockets but counts both sides of vented links',()=>{
 const h=harness(),s=findSheet(h,s=>s.bubbles.length<50);for(const b of s.bubbles){const q=h.point(b.i);if(q.popped||q.special)continue;h.press(b.i,3200);if(q.donor&&!h.point(q.link).popped)h.press(q.link,3200);}const end=h.snapshot();assert(end.bubbles.every(b=>b.popped||b.special));assert(end.discoveries.unlocked.includes('complete'));
});
test('multi-stubborn discovery after individually revealing two stubborn bubbles',()=>{
 const h=harness(42),s=findSheet(h,s=>s.bubbles.filter(b=>b.special).length>=2);for(const b of s.bubbles.filter(b=>b.special).slice(0,2))h.press(b.i,1900);assert(h.snapshot().discoveries.unlocked.includes('company'));
});
test('pointer cancellation clears pending and pressure without popping',()=>{
 const h=harness(),s=findSheet(h,s=>normal(s,b=>b.resistance>2));const b=normal(s,b=>b.resistance>2);h.pointer('pointerdown',h.point(b.i));h.advance(60);h.pointer('pointercancel',h.point(b.i));h.advance(1200);assert(!h.point(b.i).popped&&!h.point(b.i).pending);assert.equal(h.snapshot().activePointers,0);assert.equal(h.point(b.i).squash,0);
});
