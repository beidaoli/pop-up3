/* Isolated lifecycle checks; no browser, audio device or extra dependencies.
 * Run: node tests/audio.test.cjs
 * These verify cancellation/scheduling logic, not perceived sound quality.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const results = [];
function pass(label) { results.push(label); console.log(`PASS: ${label}`); }

class Param {
  constructor() { this.value = 0; }
  setValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}

class MockNode {
  constructor(type) {
    this.type = type;
    for (const prop of ['gain', 'frequency', 'Q', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) {
      this[prop] = new Param();
    }
    this.started = false;
    this.stopCalls = 0;
    this.disconnected = false;
  }
  connect(next) { return next; }
  disconnect() { this.disconnected = true; }
  start(time) { this.started = true; this.startTime = time; }
  stop() { this.stopCalls++; }
}

let contextCount = 0;
class MockContext {
  constructor() {
    contextCount++;
    this.state = 'suspended';
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.destination = new MockNode('destination');
  }
  createGain() { return new MockNode('gain'); }
  createDynamicsCompressor() { return new MockNode('compressor'); }
  createBiquadFilter() { return new MockNode('filter'); }
  createBufferSource() { return new MockNode('buffer'); }
  createOscillator() { return new MockNode('oscillator'); }
  createBuffer(channels, samples, rate) {
    return { duration: samples / rate, getChannelData() { return new Float32Array(samples); } };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

const source = fs.readFileSync(path.join(__dirname, '..', 'audio.js'), 'utf8');
const sandbox = { window: { AudioContext: MockContext }, fetch: () => Promise.reject(new Error('Offline')) };
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: 'audio.js' });
const audio = new sandbox.window.POPAudio();
const bubble = { pitch: 1, resistance: 1 };

assert.equal(contextCount, 0);
assert.equal(audio.pop(bubble, 1), false);
assert.equal(audio.snapshot().contextState, 'uninitialized');
pass('lazy audio creation; no sound before first unlock');

audio.unlock();
assert.equal(contextCount, 1);
assert.equal(audio.snapshot().contextState, 'running');
assert.equal(audio.pop(bubble, 1, .07), true);
assert.equal(audio.voices.size, 1);
assert.equal(audio.playedPops, 1);
const initialVoice = [...audio.voices][0];
assert.equal(initialVoice.sources.length, 3);
assert(initialVoice.sources.every(node => node.startTime === .07));
pass('a pop tracks all three scheduled sound layers as one voice');

audio.stopAll();
assert.equal(audio.voices.size, 0);
assert(initialVoice.nodes.every(node => node.disconnected));
// One scheduled end plus one immediate cancellation per source.
assert(initialVoice.sources.every(node => node.stopCalls === 2));
pass('stopAll cancels future scheduled sounds and disconnects every node');

audio.context.state = 'suspended';
const beforeSuspension = audio.playedPops;
assert.equal(audio.pop(bubble, 1), false);
assert.equal(audio.crinkle(), false);
audio.unlock();
assert.equal(audio.voices.size, 0);
assert.equal(audio.playedPops, beforeSuspension);
pass('suspended sounds are discarded; resume never creates a backlog');

audio.pop({ pitch: .8, resistance: 1.2 }, 1.3);
const completedVoice = [...audio.voices][0];
completedVoice.sources[0].onended();
assert.equal(audio.voices.size, 1);
completedVoice.sources[1].onended();
assert.equal(audio.voices.size, 1);
completedVoice.sources[2].onended();
assert.equal(audio.voices.size, 0);
assert(completedVoice.nodes.every(node => node.disconnected));
pass('natural endings clean up only after every layer finishes');

for (let i = 0; i < 40; i++) audio.pop(bubble, 1);
assert.equal(audio.voices.size, 24);
pass('dense bursts remain capped at 24 active sound events');

audio.setEnabled(false);
assert.equal(audio.voices.size, 0);
assert.equal(audio.pop(bubble, 1), false);
assert.equal(audio.crinkle(), false);
audio.setEnabled(true);
assert.equal(audio.pop(bubble, 1), true);
pass('mute clears active sounds; unmute plays fresh events only');

audio.context.state = 'suspended';
audio.context.onstatechange();
assert.equal(audio.voices.size, 0);
pass('a context interruption cancels its active voices');

audio.unlock();
assert.equal(audio.crinkle(), true);
assert.equal(audio.crinkle(), false);
audio.stopAll();
audio.context.currentTime = .2;
assert.equal(audio.crinkle(), true);
audio.stopAll();
pass('plastic rustle is throttled; reset clears timing and voices');

console.log(`ALL ${results.length} AUDIO LIFECYCLE CHECKS PASSED`);
