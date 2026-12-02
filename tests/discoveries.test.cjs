'use strict';

// Run with Node's built-in test runner: node --test tests/discoveries.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'discoveries.js'), 'utf8');
const PAPERS = ['clear', 'blue', 'lime', 'black', 'heart', 'amber', 'rose', 'pillow', 'mint', 'milk'];

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  };
}

function boot(options = {}, storage = memoryStorage(), suppliedWindow) {
  const sandbox = { window: suppliedWindow || { localStorage: storage } };
  vm.runInNewContext(source, sandbox, { filename: 'discoveries.js' });
  const discoveries = sandbox.window.POPDiscoveries.create(options);
  // Turn VM objects into ordinary records so assertions compare values only.
  const state = () => JSON.parse(JSON.stringify(discoveries.snapshot()));
  return { discoveries, storage, state };
}

function popMany(discoveries, count, gestureId, mode = 'flat') {
  for (let index = 0; index < count; index += 1) discoveries.pop({ gestureId, mode });
}

test('opening a sheet is quiet; the first actual rupture earns the first discovery', () => {
  const notices = [];
  const { discoveries: d, state } = boot({ onUnlock: item => notices.push(item.id) });
  d.sheet('clear');
  assert.deepEqual(state().unlocked, []);
  assert.deepEqual(notices, []);
  d.pop({ gestureId: 'press-1', mode: 'flat' });
  assert.deepEqual(state().unlocked, ['first']);
  assert.deepEqual(notices, ['first']);
});

test('continuous popping reaches its boundary on the tenth rupture, never the ninth', () => {
  const { discoveries: d, state } = boot();
  popMany(d, 9, 'drag-1');
  assert.equal(state().unlocked.includes('flow'), false);
  d.pop({ gestureId: 'drag-1', mode: 'flat' });
  assert.equal(state().unlocked.includes('flow'), true);
});

test('separate physical gestures do not accumulate into a continuous streak', () => {
  const { discoveries: d, state } = boot();
  popMany(d, 5, 'press-a');
  popMany(d, 5, 'press-b');
  // Events with no gesture identity must not accidentally form a streak either.
  for (let index = 0; index < 12; index += 1) d.pop();
  assert.equal(state().unlocked.includes('flow'), false);
});

test('a handful requires eight gather ruptures within one physical squeeze', () => {
  const { discoveries: d, state } = boot();
  popMany(d, 8, 'flat-press', 'flat');
  assert.equal(state().unlocked.includes('handful'), false);
  popMany(d, 4, 'squeeze-a', 'gather');
  popMany(d, 4, 'squeeze-b', 'gather');
  assert.equal(state().unlocked.includes('handful'), false);
  popMany(d, 7, 'squeeze-c', 'gather');
  assert.equal(state().unlocked.includes('handful'), false);
  d.pop({ gestureId: 'squeeze-c', mode: 'gather' });
  assert.equal(state().unlocked.includes('handful'), true);
});

test('gather pops do not award the flat-paper streak or contribute to its threshold', () => {
  const { discoveries: d, state } = boot();
  popMany(d, 20, 'gather-only', 'gather');
  assert.equal(state().unlocked.includes('handful'), true);
  assert.equal(state().unlocked.includes('flow'), false);
  // Even a malformed mixed-mode event sequence must count only flat ruptures.
  popMany(d, 9, 'mixed-input', 'flat');
  popMany(d, 5, 'mixed-input', 'gather');
  assert.equal(state().unlocked.includes('flow'), false);
  d.pop({ gestureId: 'mixed-input', mode: 'flat' });
  assert.equal(state().unlocked.includes('flow'), true);
});

test('the stubborn bubble is discovered on attempt three, not by repeated updates of attempt two', () => {
  const { discoveries: d, state } = boot();
  for (let index = 0; index < 20; index += 1) d.stubborn({ attempts: 2, heldMs: 0 });
  assert.equal(state().unlocked.includes('stubborn'), false);
  d.stubborn({ attempts: 3, heldMs: 0 });
  assert.equal(state().unlocked.includes('stubborn'), true);
});

test('a stubborn hold must reach 1600 ms, and invalid timing data earns nothing', () => {
  const { discoveries: d, state } = boot();
  for (const event of [
    { heldMs: 1599, attempts: 2 },
    { heldMs: Infinity },
    { heldMs: NaN },
    { heldMs: '1600' },
    { attempts: Infinity },
  ]) d.stubborn(event);
  assert.equal(state().unlocked.includes('stubborn'), false);
  d.stubborn({ heldMs: 1600 });
  assert.equal(state().unlocked.includes('stubborn'), true);
});

test('each discovery is notified once even if its qualifying event keeps arriving', () => {
  const notices = [];
  const { discoveries: d } = boot({ onUnlock: item => notices.push(item.id) });
  for (const paper of PAPERS) d.sheet(paper);
  popMany(d, 20, 'large-squeeze', 'gather');
  popMany(d, 10, 'separate-flat-drag', 'flat');
  for (let index = 0; index < 5; index += 1) {
    d.stubborn({ attempts: 3 });
    d.complete();
    d.sheet('clear');
  }
  assert.equal(notices.length, 6);
  assert.equal(new Set(notices).size, 6);
});

test('variety requires all ten known paper types; repeats and unknown types do not substitute', () => {
  const { discoveries: d, state } = boot();
  for (const paper of PAPERS.slice(0, -1)) d.sheet(paper);
  d.sheet('clear');
  d.sheet('unknown-paper');
  assert.equal(state().seenPapers.length, PAPERS.length - 1);
  assert.equal(state().unlocked.includes('variety'), false);
  d.sheet(PAPERS.at(-1));
  assert.deepEqual(state().seenPapers, PAPERS);
  assert.equal(state().unlocked.includes('variety'), true);
});

test('a new sheet keeps discoveries but ends the previous sheet’s gesture streak', () => {
  const { discoveries: d, state } = boot();
  d.sheet('blue');
  popMany(d, 9, 'reused-pointer-id');
  d.sheet('blue');
  d.pop({ gestureId: 'reused-pointer-id', mode: 'flat' });
  assert.equal(state().unlocked.includes('first'), true);
  assert.equal(state().unlocked.includes('flow'), false);
  assert.deepEqual(state().seenPapers, ['blue']);
});

test('a valid reload restores discoveries and paper collection without replaying toasts', () => {
  const storage = memoryStorage();
  const first = boot({}, storage);
  first.discoveries.sheet('clear');
  first.discoveries.sheet('heart');
  popMany(first.discoveries, 10, 'saved-drag');
  const notices = [];
  const second = boot({ onUnlock: item => notices.push(item.id) }, storage);
  assert.deepEqual(second.state(), first.state());
  assert.deepEqual(notices, []);
  popMany(second.discoveries, 10, 'new-drag');
  assert.deepEqual(notices, []);
});

test('malformed, incompatible and unrecognized saved values cannot fabricate discoveries', () => {
  for (const text of [
    '{not valid JSON',
    'null',
    JSON.stringify({ version: 999, unlocked: ['first'], seenPapers: PAPERS }),
    JSON.stringify({ version: 1, unlocked: ['not-real', '__proto__'], seenPapers: ['unknown'] }),
    JSON.stringify({ version: 1, unlocked: 'first', seenPapers: 'clear' }),
  ]) {
    const storage = { getItem: () => text, setItem() {} };
    const { discoveries: d, state } = boot({}, storage);
    assert.deepEqual(state().unlocked, []);
    assert.deepEqual(state().seenPapers, []);
    d.pop();
    assert.deepEqual(state().unlocked, ['first']);
  }
});

test('denied storage access falls back to session progress without interrupting interaction', () => {
  const deniedWindow = {};
  Object.defineProperty(deniedWindow, 'localStorage', {
    get() { throw new Error('SecurityError'); },
  });
  const storage = { getItem() { throw new Error('Read denied'); } };
  for (const instance of [boot({}, null, deniedWindow), boot({}, storage)]) {
    instance.discoveries.stubborn({ heldMs: 1600 });
    assert.equal(instance.state().storageAvailable, false);
    assert.deepEqual(instance.state().unlocked, ['stubborn']);
  }
});

test('quota failure preserves the new discovery and reports session-only storage', () => {
  const changes = [];
  let attempts = 0;
  const storage = {
    getItem() { return null; },
    setItem() { attempts += 1; throw new Error('QuotaExceededError'); },
  };
  const { discoveries: d, state } = boot({ onChange: value => changes.push(value.storageAvailable) }, storage);
  d.pop();
  d.complete();
  assert.deepEqual(state().unlocked, ['first', 'complete']);
  assert.equal(state().storageAvailable, false);
  assert.deepEqual(changes, [false, false]);
  assert.equal(attempts, 1, 'Do not keep retrying unavailable storage on each action');
});
