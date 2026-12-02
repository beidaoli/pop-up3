/* POP! / 声音引擎
 * 无素材时合成爆裂声；sampleUrls 可接入自行录制的 WAV/MP3/OGG。
 * 录音通过 fetch 解码，建议用静态 HTTP 服务；加载失败时继续使用合成声。
 * 不在暂停的 AudioContext 中排队，避免稍后突然补播一串旧声音。
 */
(() => {
  'use strict';
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const value = (n, fallback) => Number.isFinite(n) ? n : fallback;
  const random = (lo, hi) => lo + Math.random() * (hi - lo);
  const MAX_VOICES = 24;

  window.POPAudio = class POPAudio {
    constructor(options = {}) {
      this.enabled = true;
      this.volume = clamp(value(options.volume, .5), 0, 1);
      this.sampleUrls = Array.isArray(options.sampleUrls) ? options.sampleUrls.filter(url => typeof url === 'string') : [];
      this.context = null;
      this.master = null;
      this.noise = null;
      this.samples = [];
      this.voices = new Set();
      this.playedPops = 0;
      this.soundCounts = {crisp:0,thud:0,hiss:0,silent:0,double:0};
      this.lastCrinkle = -Infinity;
    }

    // 只能由用户点击/触摸时调用；构造函数本身不创建音频上下文。
    unlock() {
      if (!this.enabled) return;
      try {
        if (!this.context || this.context.state === 'closed') {
          const AudioContext = window.AudioContext || window.webkitAudioContext;
          if (!AudioContext) return;
          const c = new AudioContext();
          const master = c.createGain();
          master.gain.value = this.volume;
          const compressor = c.createDynamicsCompressor();
          compressor.threshold.value = -18;
          compressor.knee.value = 12;
          compressor.ratio.value = 8;
          compressor.attack.value = .002;
          compressor.release.value = .09;
          master.connect(compressor).connect(c.destination);
          const noise = c.createBuffer(1, Math.ceil(c.sampleRate * .5), c.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
          this.context = c;
          this.master = master;
          this.noise = noise;
          this.samples = [];
          this.lastCrinkle = -Infinity;
          c.onstatechange = () => { if (c.state !== 'running') this.stopAll(); };
          this.loadSamples(c);
        }
        if (this.context.state !== 'running' && this.context.state !== 'closed') {
          this.context.resume().catch(() => {});
        }
      } catch (_) {
        // 声音不可用时，仍可正常操作泡泡纸。
      }
    }

    async loadSamples(context) {
      await Promise.all(this.sampleUrls.map(async url => {
        try {
          const response = await fetch(url);
          if (!response.ok) return;
          const buffer = await context.decodeAudioData(await response.arrayBuffer());
          if (this.context === context && buffer.duration > 0) this.samples.push(buffer);
        } catch (_) { /* 留在合成音效，无需等待加载。 */ }
      }));
    }

    setEnabled(enabled) {
      this.enabled = Boolean(enabled);
      if (!this.enabled) this.stopAll();
      else this.unlock();
      if (!this.master || !this.context) return;
      try {
        const now = this.context.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, now, .008);
      } catch (_) {}
    }

    ready() {
      return this.enabled && this.context && this.context.state === 'running' && this.master && this.noise;
    }

    // 一个 voice 是一声爆裂（可能由三个声源叠加），结束时整组断开。
    newVoice(kind) {
      if (!this.ready()) return null;
      if (this.voices.size >= MAX_VOICES) {
        const rustle = [...this.voices].find(voice => voice.kind === 'crinkle');
        if (kind === 'pop' && rustle) this.disposeVoice(rustle, true);
        else return null;
      }
      const voice = { kind, nodes: [], sources: [], pending: 0, disposed: false };
      this.voices.add(voice);
      return voice;
    }

    source(voice, source) {
      voice.nodes.push(source);
      voice.sources.push(source);
      voice.pending++;
      source.onended = () => {
        if (voice.disposed) return;
        voice.pending--;
        if (voice.pending <= 0) this.disposeVoice(voice, false);
      };
      return source;
    }

    node(voice, node) { voice.nodes.push(node); return node; }

    disposeVoice(voice, stop) {
      if (!voice || voice.disposed) return;
      voice.disposed = true;
      for (const source of voice.sources) {
        source.onended = null;
        if (stop) { try { source.stop(); } catch (_) {} }
      }
      for (const node of voice.nodes) { try { node.disconnect(); } catch (_) {} }
      this.voices.delete(voice);
    }

    stopAll() {
      for (const voice of [...this.voices]) this.disposeVoice(voice, true);
      this.lastCrinkle = -Infinity;
    }

    pop(bubble, force = 1, delay = 0) {
      const kind=bubble?.sound||'crisp';
      if(kind==='silent'){this.soundCounts.silent++;return false;}
      if(kind==='hiss'){const ok=this.hiss(clamp(bubble?.air||1,.2,1.8),delay);if(ok){this.soundCounts.hiss++;this.playedPops++;}return ok;}
      const dull=kind==='thud', double=kind==='double';
      const air=clamp(value(bubble?.air,1),.15,2.15);
      const film=clamp(value(bubble?.membrane,1),.75,1.3);
      const voice = this.newVoice('pop');
      if (!voice) return false;
      try {
        const c = this.context;
        const t = c.currentTime + clamp(value(delay, 0), 0, .12);
        const pitch = clamp(value(bubble && bubble.pitch, 1)*Math.sqrt(air)*(dull?1.27:.83)*film, .48, 2.1);
        const hardness = clamp((value(bubble && bubble.resistance, 1) - .66) / 3.2, 0, 1);
        const strength = clamp((.42+value(force,1)*.15)*Math.sqrt(air)*film,.28,1.2);
        const duration = clamp((dull?.064:.022) + hardness*(dull?.042:.015)+air*(dull?.017:.009),.023,.15);

        if (this.samples.length) {
          const source = this.source(voice, c.createBufferSource());
          const gain = this.node(voice, c.createGain());
          source.buffer = this.samples[Math.floor(Math.random() * this.samples.length)];
          source.playbackRate.value = clamp(1 / pitch + random(-.045, .045), .65, 1.6);
          gain.gain.value = strength * random(.62, .82);
          source.connect(gain).connect(this.master);
          source.start(t);
          // 一次爆裂最多播放 0.8 秒，防止误放入的长录音占满声部。
          source.stop(t + Math.min(.8, source.buffer.duration / source.playbackRate.value + .01));
        } else {
          const noise = this.source(voice, c.createBufferSource());
          const band = this.node(voice, c.createBiquadFilter());
          const envelope = this.node(voice, c.createGain());
          noise.buffer = this.noise;
          noise.playbackRate.value = random(.88, 1.16) / pitch;
          band.type = 'bandpass';
          band.frequency.value = (dull?1250+hardness*450:4200+hardness*1300) / pitch;
          band.Q.value = dull?.55:random(.85,1.3);
          envelope.gain.setValueAtTime(.0001, t);
          envelope.gain.exponentialRampToValueAtTime((dull?.48:.74) * strength, t + .0012);
          envelope.gain.exponentialRampToValueAtTime(.0001, t + duration);
          noise.connect(band).connect(envelope).connect(this.master);

          const snap = this.source(voice, c.createBufferSource());
          const high = this.node(voice, c.createBiquadFilter());
          const snapGain = this.node(voice, c.createGain());
          snap.buffer = this.noise;
          high.type = 'highpass';
          high.frequency.value = clamp((4400 + hardness * 1500) / pitch, 2000, c.sampleRate * .45);
          snapGain.gain.setValueAtTime(.0001, t);
          snapGain.gain.exponentialRampToValueAtTime((dull?.05:.38) * strength, t + .0008);
          snapGain.gain.exponentialRampToValueAtTime(.0001, t + Math.min(.024,.009*pitch));
          snap.connect(high).connect(snapGain).connect(this.master);

          const body = this.source(voice, c.createOscillator());
          const bodyGain = this.node(voice, c.createGain());
          body.type = 'sine';
          body.frequency.setValueAtTime((dull?178+hardness*36:340+hardness*100) / pitch, t);
          body.frequency.exponentialRampToValueAtTime(85 / pitch, t + duration * .7);
          bodyGain.gain.setValueAtTime(.0001, t);
          bodyGain.gain.exponentialRampToValueAtTime((dull?.42:.12) * strength, t + .0018);
          bodyGain.gain.exponentialRampToValueAtTime(.0001, t + duration * .76);
          body.connect(bodyGain).connect(this.master);

          noise.start(t, random(0, .23)); noise.stop(t + duration + .008);
          snap.start(t, random(0, .23)); snap.stop(t + .028);
          body.start(t); body.stop(t + duration);
        }
        if(double){
          const second=this.source(voice,c.createBufferSource()),filter=this.node(voice,c.createBiquadFilter()),gain=this.node(voice,c.createGain()),t2=t+random(.035,.060);
          second.buffer=this.noise;filter.type='highpass';filter.frequency.value=3400/pitch;
          gain.gain.setValueAtTime(.0001,t2);gain.gain.exponentialRampToValueAtTime(.35*strength,t2+.001);gain.gain.exponentialRampToValueAtTime(.0001,t2+.022);
          second.connect(filter).connect(gain).connect(this.master);second.start(t2,random(0,.22));second.stop(t2+.028);
        }
        this.playedPops++;
        this.soundCounts[double?'double':dull?'thud':'crisp']++;
        return true;
      } catch (_) {
        this.disposeVoice(voice, true);
        return false;
      }
    }

    // 缓慢漏气：窄频嘶声，没有爆裂瞬态；气体转移也使用更轻的版本。
    hiss(intensity=.6,delay=0){
      const voice=this.newVoice('pop');if(!voice)return false;
      try{
        const c=this.context,t=c.currentTime+clamp(value(delay,0),0,.12),duration=.13+clamp(intensity,0,2)*.095;
        const source=this.source(voice,c.createBufferSource()),filter=this.node(voice,c.createBiquadFilter()),gain=this.node(voice,c.createGain());
        source.buffer=this.noise;filter.type='bandpass';filter.frequency.value=random(1700,2900);filter.Q.value=.68;
        gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(.11*clamp(intensity,.12,1.5),t+.022);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
        source.connect(filter).connect(gain).connect(this.master);source.start(t,random(0,.06));source.stop(t+duration+.008);return true;
      }catch(_){this.disposeVoice(voice,true);return false;}
    }

    crinkle(intensity = .6) {
      if (!this.ready()) return false;
      const c = this.context, t = c.currentTime;
      if (t - this.lastCrinkle < .065) return false;
      const voice = this.newVoice('crinkle');
      if (!voice) return false;
      try {
        const source = this.source(voice, c.createBufferSource());
        const filter = this.node(voice, c.createBiquadFilter());
        const gain = this.node(voice, c.createGain());
        source.buffer = this.noise;
        source.playbackRate.value = random(.66, 1.28);
        filter.type = 'bandpass'; filter.frequency.value = random(1200, 3100); filter.Q.value = .8;
        const duration = random(.065, .125);
        gain.gain.setValueAtTime(.0001, t);
        gain.gain.exponentialRampToValueAtTime(.083 * clamp(value(intensity, .6), .15, 1), t + .010);
        gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
        source.connect(filter).connect(gain).connect(this.master);
        source.start(t, random(0, .23)); source.stop(t + duration + .008);
        this.lastCrinkle = t;
        return true;
      } catch (_) {
        this.disposeVoice(voice, true);
        return false;
      }
    }

    snapshot() {
      return {
        enabled: this.enabled,
        contextState: this.context ? this.context.state : 'uninitialized',
        activeVoices: this.voices.size,
        playedPops: this.playedPops,
        soundCounts:{...this.soundCounts},
      };
    }
  };
})();
