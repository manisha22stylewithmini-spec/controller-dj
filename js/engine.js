'use strict';
/* =====================================================================
   AUDIO ENGINE
   - One AudioWorklet "turntable" per deck: variable-speed playback,
     vinyl scratching, slew-limited start/stop, loops, and a granular
     key-lock (MASTER TEMPO) time-stretcher.
   - Mixer chain modeled on a 2ch DJ mixer: TRIM -> 3-band EQ (-26..+6 dB)
     -> CFX filter -> pad FX -> channel fader -> crossfader -> master.
   - BEAT FX unit with tempo-synced effects.
   ===================================================================== */

const WORKLET_SRC = `
class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = null; this.R = null; this.len = 0;
    this.pos = 0; this.rate = 1; this.cur = 0; this.playing = false; this.slew = 0.0045;
    this.scratch = false; this.target = 0; this.bend = 0;
    this.loopOn = false; this.li = 0; this.lo = 0;
    this.kl = false; this.pitch = 1; this.G = 2048; this.gp = [0, 1024]; this.gs = [0, 0]; this.gActive = false;
    this.n = 0;
    this.port.onmessage = (e) => this.msg(e.data);
  }
  msg(m) {
    switch (m.t) {
      case 'load': this.L = m.L; this.R = m.R; this.len = m.L.length; this.pos = 0; this.cur = 0;
        this.playing = false; this.loopOn = false; this.gActive = false; break;
      case 'unload': this.L = null; this.R = null; this.len = 0; this.playing = false; break;
      case 'play': this.playing = true; this.slew = m.slew || 0.0045; break;
      case 'pause': this.playing = false; this.slew = m.slew || 0.0045; if (m.hard) this.cur = 0; break;
      case 'seek': this.pos = Math.max(0, Math.min(this.len - 2, m.pos)); this.target = this.pos; this.gActive = false; break;
      case 'nudgePos': this.pos = Math.max(0, Math.min(this.len - 2, this.pos + m.d)); this.target = this.pos; this.gActive = false; break;
      case 'rate': this.rate = m.v; break;
      case 'bend': this.bend = m.v; break;
      case 'keylock': this.kl = m.on; break;
      case 'pitch': this.pitch = m.v; this.gActive = false; break;
      case 'impulse': this.cur = m.v; break;
      case 'scratch': this.scratch = m.on; this.target = this.pos; break;
      case 'scratchMove': this.target += m.d; break;
      case 'loop': this.loopOn = m.on; if (m.in != null) this.li = m.in; if (m.out != null) this.lo = m.out; break;
    }
  }
  rd(A, p) {
    if (p < 0 || p >= this.len - 1) return 0;
    const i = p | 0, f = p - i;
    return A[i] + (A[i + 1] - A[i]) * f;
  }
  process(_in, outs) {
    const o = outs[0], oL = o[0], oR = o[1] || o[0], n = oL.length;
    if (!this.L) { oL.fill(0); if (o[1]) oR.fill(0); return true; }
    const L = this.L, R = this.R, G = this.G;
    for (let i = 0; i < n; i++) {
      if (this.scratch) {
        // platter chases the hand: velocity proportional to distance (smooth, vinyl-like)
        let w = (this.target - this.pos) / 700;
        if (w > 8) w = 8; else if (w < -8) w = -8;
        this.cur += (w - this.cur) * 0.03;
      } else {
        const w = this.playing ? this.rate * (1 + this.bend) : 0;
        this.cur += (w - this.cur) * this.slew;
        if (Math.abs(w - this.cur) < 1e-6) this.cur = w;
      }
      let p = this.pos + this.cur;
      if (this.loopOn && this.cur > 0 && this.lo > this.li && p >= this.lo) {
        p = this.li + ((p - this.li) % (this.lo - this.li));
        this.gActive = false;
      }
      if (p < 0) { p = 0; if (!this.scratch) this.cur = 0; }
      if (p >= this.len - 2) {
        p = this.len - 2; this.cur = 0;
        if (this.playing) { this.playing = false; this.port.postMessage({ t: 'end' }); }
      }
      this.pos = p;
      // grain read speed: 1x with key lock (MASTER TEMPO), else follows tempo; KEYBOARD
      // mode multiplies it so the key changes while the tempo stays the same
      const rs = (this.kl ? 1 : this.cur) * this.pitch;
      const useKL = !this.scratch && this.playing && this.cur > 0.25 && Math.abs(rs - this.cur) > 0.002;
      if (useKL) {
        // two overlapping Hann grains read at 'rs' while the timeline moves at 'cur'
        if (!this.gActive) { this.gActive = true; this.gp[0] = 0; this.gs[0] = p; this.gp[1] = G / 2; this.gs[1] = p - (G / 2) * rs; }
        let a = 0, b = 0;
        for (let h = 0; h < 2; h++) {
          const ph = this.gp[h];
          const w = Math.sin(Math.PI * ph / G), ww = w * w;
          const q = this.gs[h] + ph * rs;
          a += this.rd(L, q) * ww; b += this.rd(R, q) * ww;
          if (++this.gp[h] >= G) { this.gp[h] = 0; this.gs[h] = p; }
        }
        oL[i] = a; oR[i] = b;
      } else {
        this.gActive = false;
        oL[i] = this.rd(L, p); oR[i] = this.rd(R, p);
      }
    }
    if ((++this.n & 3) === 0) this.port.postMessage({ t: 'pos', pos: this.pos, rate: this.cur, time: currentTime });
    return true;
  }
}
registerProcessor('deck-processor', DeckProcessor);
`;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const BEATS = [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 2, 4, 8, 16, 32];
const beatLabel = (b) => (b === 0.75 ? '3/4' : b < 1 ? '1/' + Math.round(1 / b) : String(b));
const FX_LIST = [
  { id: 'delay', name: 'DELAY', beat: 4 },
  { id: 'echo', name: 'ECHO', beat: 2 },
  { id: 'pingpong', name: 'PING PONG', beat: 2 },
  { id: 'spiral', name: 'SPIRAL', beat: 1 },
  { id: 'reverb', name: 'REVERB', beat: 4 },
  { id: 'trans', name: 'TRANS', beat: 1 },
  { id: 'flanger', name: 'FLANGER', beat: 8 },
  { id: 'phaser', name: 'PHASER', beat: 8 },
  { id: 'filter', name: 'FILTER', beat: 7 },
  { id: 'brake', name: 'VINYL BRAKE', beat: 4 },
];
const TEMPO_RANGES = [6, 10, 16, 100];

// Knob -> dB curves (FLX4 spec: EQ -26..+6 dB, TRIM -inf..+9 dB)
const eqDb = (v) => (v >= 0.5 ? ((v - 0.5) / 0.5) * 6 : -26 * ((0.5 - v) / 0.5));
const trimGain = (v) => (v >= 0.5 ? Math.pow(10, (((v - 0.5) / 0.5) * 9) / 20) : Math.pow(v / 0.5, 2));

function makeIR(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return b;
}

const Engine = {
  ctx: null,
  decks: [],
  master: {},
  fx: { sel: 1, beatIdx: 5, depth: 0.5, on: false, target: 'master', braked: [] },
  smartCfx: false,
  smartFader: false,
  mic: { gain: null, src: null, asked: false },
  samples: [],
  sampleVoices: {},

  async init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    const m = this.master;
    const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    m.in = G(1);
    m.vol = G(1);
    m.lim = ctx.createDynamicsCompressor();
    m.lim.threshold.value = -1.5; m.lim.knee.value = 0; m.lim.ratio.value = 20;
    m.lim.attack.value = 0.002; m.lim.release.value = 0.12;
    m.out = G(1);
    m.analyser = ctx.createAnalyser(); m.analyser.fftSize = 1024;
    m.in.connect(m.vol).connect(m.lim).connect(m.out);
    m.out.connect(m.analyser);
    // headphone (cue) section
    m.cueBus = G(1);
    m.masterCue = G(0);
    m.out.connect(m.masterCue).connect(m.cueBus);
    m.hpCue = G(0.5); m.hpMst = G(0.5); m.hpLevel = G(0.5); m.hpOut = G(1);
    m.cueBus.connect(m.hpCue).connect(m.hpLevel);
    m.out.connect(m.hpMst).connect(m.hpLevel);
    m.hpLevel.connect(m.hpOut);
    // split-cue output (L = master mono, R = headphones mono)
    m.merger = ctx.createChannelMerger(2);
    m.monoM = G(1); m.monoM.channelCount = 1; m.monoM.channelCountMode = 'explicit';
    m.monoC = G(1); m.monoC.channelCount = 1; m.monoC.channelCountMode = 'explicit';
    m.monoM.connect(m.merger, 0, 0); m.monoC.connect(m.merger, 0, 1);
    m.samplerBus = G(0.85);
    this.mic.gain = G(0);
    this.mic.gain.connect(m.in);
    this.buildFx();
    this.decks = [new Deck(0), new Deck(1)];
    m.samplerBus.connect(m.in);
    this.setSplitCue(false);
  },

  setSplitCue(on) {
    const m = this.master;
    this.splitCue = on;
    try { m.out.disconnect(this.ctx.destination); } catch (e) {}
    try { m.out.disconnect(m.monoM); } catch (e) {}
    try { m.hpOut.disconnect(m.monoC); } catch (e) {}
    try { m.merger.disconnect(); } catch (e) {}
    if (on) {
      m.out.connect(m.monoM); m.hpOut.connect(m.monoC); m.merger.connect(this.ctx.destination);
    } else {
      m.out.connect(this.ctx.destination);
    }
  },

  set(p, v, tc = 0.012) { p.setTargetAtTime(v, this.ctx.currentTime, tc); },

  /* ------------------------------ BEAT FX ------------------------------ */
  buildFx() {
    const ctx = this.ctx, fx = this.fx;
    const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const F = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; return b; };
    const LFO = (type = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = 0.5; o.start(); return o; };
    fx.in = G(1); fx.dry = G(1); fx.wet = G(0); fx.out = G(1);
    fx.in.connect(fx.dry).connect(fx.out);
    fx.wet.connect(fx.out);
    fx.out.connect(this.master.in);
    const U = (fx.units = {});
    const mk = (id) => { const u = { send: G(0), in: G(1), out: G(1) }; fx.in.connect(u.send).connect(u.in); u.out.connect(fx.wet); U[id] = u; return u; };

    // DELAY: clean repeats
    let u = mk('delay');
    u.d = ctx.createDelay(10); u.fb = G(0.45); u.hp = F('highpass', 120);
    u.in.connect(u.d); u.d.connect(u.fb).connect(u.d); u.d.connect(u.hp).connect(u.out);
    // ECHO: repeats darken & fade
    u = mk('echo');
    u.d = ctx.createDelay(10); u.lp = F('lowpass', 2600, 0.5); u.hp = F('highpass', 180); u.fb = G(0.62);
    u.in.connect(u.d); u.d.connect(u.lp).connect(u.hp).connect(u.fb).connect(u.d); u.d.connect(u.out);
    // PING PONG
    u = mk('pingpong');
    u.dl = ctx.createDelay(10); u.dr = ctx.createDelay(10); u.fbl = G(0.6); u.fbr = G(0.6);
    u.pl = ctx.createStereoPanner(); u.pl.pan.value = -1; u.pr = ctx.createStereoPanner(); u.pr.pan.value = 1;
    u.in.connect(u.dl); u.dl.connect(u.pl).connect(u.out); u.dl.connect(u.fbr).connect(u.dr);
    u.dr.connect(u.pr).connect(u.out); u.dr.connect(u.fbl).connect(u.dl);
    // SPIRAL: echo with high feedback + rising filter for a swirling tail
    u = mk('spiral');
    u.d = ctx.createDelay(10); u.bp = F('bandpass', 1200, 0.9); u.fb = G(0.82);
    u.lfo = LFO(); u.lfoG = G(900); u.lfo.connect(u.lfoG).connect(u.bp.frequency);
    u.in.connect(u.d); u.d.connect(u.bp).connect(u.fb).connect(u.d); u.d.connect(u.out);
    // REVERB
    u = mk('reverb');
    u.conv = ctx.createConvolver(); u.conv.buffer = makeIR(ctx, 3.2, 2.6); u.hp = F('highpass', 250);
    u.in.connect(u.hp).connect(u.conv).connect(u.out);
    // TRANS (gate) - square LFO on gain
    u = mk('trans');
    u.g = G(1); u.lfo = null; u.depthG = G(0);
    u.in.connect(u.g).connect(u.out);
    // FLANGER
    u = mk('flanger');
    u.d = ctx.createDelay(0.05); u.d.delayTime.value = 0.004; u.fb = G(0.72);
    u.lfo = LFO(); u.lfoG = G(0.0032); u.lfo.connect(u.lfoG).connect(u.d.delayTime);
    u.in.connect(u.d); u.d.connect(u.fb).connect(u.d); u.d.connect(u.out);
    // PHASER (6 all-pass stages)
    u = mk('phaser');
    u.lfo = LFO(); u.lfoG = G(700);
    let prev = u.in;
    u.aps = [];
    for (let i = 0; i < 6; i++) { const ap = F('allpass', 900, 0.6); u.lfo.connect(u.lfoG); u.lfoG.connect(ap.frequency); prev.connect(ap); prev = ap; u.aps.push(ap); }
    u.fbd = ctx.createDelay(0.01); u.fbd.delayTime.value = 0.0005; u.fb = G(0.45);
    prev.connect(u.fbd).connect(u.fb).connect(u.aps[0]); prev.connect(u.out);
    // FILTER (LFO-swept resonant LPF)
    u = mk('filter');
    u.f = F('lowpass', 1500, 6); u.lfo = LFO(); u.lfoG = G(1300);
    u.lfo.connect(u.lfoG).connect(u.f.frequency);
    u.in.connect(u.f).connect(u.out);
    // VINYL BRAKE: acts on the decks (no audio node)
    u = mk('brake');
  },

  fxBpm() {
    const t = this.fx.target, d = this.decks;
    if (t === 0 || t === 1) return d[t].bpm() || 120;
    const m = d[UI.masterDeck()];
    return (m && m.bpm()) || d[0].bpm() || d[1].bpm() || 120;
  },

  updateFx() {
    const fx = this.fx, ctx = this.ctx;
    const def = FX_LIST[fx.sel];
    const beatSec = 60 / this.fxBpm();
    const b = BEATS[fx.beatIdx];
    const T = beatSec * b;
    const dep = fx.depth;
    const s = (p, v, tc) => this.set(p, v, tc);
    for (const id in fx.units) s(fx.units[id].send.gain, fx.on && id === def.id ? 1 : 0, 0.005);
    const U = fx.units;
    s(U.delay.d.delayTime, clamp(T, 0.01, 9.9), 0.05);
    s(U.echo.d.delayTime, clamp(T, 0.01, 9.9), 0.05);
    s(U.pingpong.dl.delayTime, clamp(T, 0.01, 9.9), 0.05);
    s(U.pingpong.dr.delayTime, clamp(T, 0.01, 9.9), 0.05);
    s(U.spiral.d.delayTime, clamp(T, 0.01, 9.9), 0.05);
    U.spiral.lfo.frequency.value = 1 / (beatSec * 8);
    U.flanger.lfo.frequency.value = 1 / Math.max(T, 0.05);
    U.phaser.lfo.frequency.value = 1 / Math.max(T, 0.05);
    U.filter.lfo.frequency.value = 1 / Math.max(T, 0.05);
    const tailFx = ['delay', 'echo', 'pingpong', 'spiral', 'reverb'].includes(def.id);
    let dry = 1, wet = 0;
    if (fx.on) {
      switch (def.id) {
        case 'delay': case 'echo': case 'pingpong': case 'spiral': wet = dep * 0.9; break;
        case 'reverb': wet = dep * 1.3; dry = 1 - dep * 0.25; break;
        case 'flanger': case 'phaser': dry = 1 - dep * 0.4; wet = dep * 0.9; break;
        case 'filter': dry = 1 - dep; wet = dep * 1.1; break;
        case 'trans': dry = 0; wet = 1; break;
        case 'brake': dry = 1; wet = 0; break;
      }
    } else if (tailFx) {
      // keep wet open so echo/reverb trails ring out naturally after OFF
      wet = dep * (def.id === 'reverb' ? 1.3 : 0.9);
    }
    s(fx.dry.gain, dry, 0.006);
    s(fx.wet.gain, wet, 0.006);
    // trans gate
    const tu = U.trans;
    if (fx.on && def.id === 'trans') {
      const freq = 1 / Math.max(T, 0.03);
      if (!tu.lfo) {
        tu.lfo = ctx.createOscillator(); tu.lfo.type = 'square';
        tu.lfo.connect(tu.depthG).connect(tu.g.gain);
        tu.lfo.frequency.value = freq;
        tu.lfo.start(UI.nextBeatTime(this.fx.target));
      }
      tu.lfo.frequency.value = freq;
      tu.g.gain.value = 1 - dep / 2; tu.depthG.gain.value = dep / 2;
    } else if (tu.lfo) {
      try { tu.lfo.stop(); } catch (e) {}
      tu.lfo.disconnect(); tu.lfo = null; tu.g.gain.value = 1; tu.depthG.gain.value = 0;
    }
    // routing of channels into the FX unit
    for (const d of this.decks) {
      const route = fx.on && (fx.target === 'master' || fx.target === d.i);
      s(d.direct.gain, route ? 0 : 1, 0.004);
      s(d.toFx.gain, route ? 1 : 0, 0.004);
    }
    const sRoute = fx.on && fx.target === 'master';
    if (!this._sRoute !== !sRoute) {
      this._sRoute = sRoute;
      try { this.master.samplerBus.disconnect(); } catch (e) {}
      this.master.samplerBus.connect(sRoute ? fx.in : this.master.in);
    }
    // vinyl brake
    if (fx.on && def.id === 'brake') {
      if (!fx.braked.length) {
        for (const d of this.decks) {
          if ((fx.target === 'master' || fx.target === d.i) && d.playing) {
            fx.braked.push(d.i);
            d.brake(0.00002 + (1 - dep) * 0.0002);
          }
        }
      }
    } else if (fx.braked.length) {
      for (const i of fx.braked) this.decks[i].play();
      fx.braked = [];
    }
  },

  /* ------------------------------ MIXER ------------------------------ */
  applyXfader(x) {
    const a = x <= 0.5 ? 1 : Math.cos((x - 0.5) * Math.PI);
    const b = x >= 0.5 ? 1 : Math.cos((0.5 - x) * Math.PI);
    this.set(this.decks[0].xf.gain, a, 0.005);
    this.set(this.decks[1].xf.gain, b, 0.005);
    this.xfPos = x;
    this.applySmartFader();
  },

  applySmartFader() {
    const [A, B] = this.decks, x = this.xfPos == null ? 0.5 : this.xfPos;
    if (this.smartFader && A.track && B.track) {
      A.smartLowDb = x > 0.5 ? -26 * (x - 0.5) * 2 : 0;
      B.smartLowDb = x < 0.5 ? -26 * (0.5 - x) * 2 : 0;
      if (A.playing && B.playing) {
        const ba = A.track.bpm * A.baseRate(), bb = B.track.bpm * B.baseRate();
        const tgt = ba + (bb - ba) * x;
        A.smartMul = tgt / ba; B.smartMul = tgt / bb;
      } else { A.smartMul = 1; B.smartMul = 1; }
    } else {
      A.smartLowDb = B.smartLowDb = 0; A.smartMul = B.smartMul = 1;
    }
    A.applyRate(); B.applyRate(); A.applyMix(); B.applyMix();
  },

  setMaster(v) { this.set(this.master.vol.gain, Math.pow(v / 0.7, 2)); },
  setHpMix(v) { this.set(this.master.hpCue.gain, Math.cos(v * Math.PI / 2)); this.set(this.master.hpMst.gain, Math.sin(v * Math.PI / 2)); },
  setHpLevel(v) { this.set(this.master.hpLevel.gain, v * v * 1.6); },
  setMasterCue(on) { this.set(this.master.masterCue.gain, on ? 1 : 0); },

  async setMic(v) {
    if (v > 0.01 && !this.mic.src && !this.mic.asked) {
      this.mic.asked = true;
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        this.mic.src = this.ctx.createMediaStreamSource(st);
        this.mic.src.connect(this.mic.gain);
      } catch (e) { UI.toast('Microphone not available'); }
    }
    this.set(this.mic.gain.gain, v * v * 2);
  },

  /* ------------------------------ SAMPLER ------------------------------ */
  playSample(i) {
    const buf = this.samples[i]?.buffer;
    if (!buf) return;
    this.stopSample(i, 0.005);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = 1;
    src.connect(g).connect(this.master.samplerBus);
    src.onended = () => { if (this.sampleVoices[i] && this.sampleVoices[i].src === src) delete this.sampleVoices[i]; };
    src.start();
    this.sampleVoices[i] = { src, g };
  },
  stopSample(i, t = 0.03) {
    const v = this.sampleVoices[i];
    if (!v) return;
    v.g.gain.setTargetAtTime(0, this.ctx.currentTime, t / 3);
    try { v.src.stop(this.ctx.currentTime + t); } catch (e) {}
    delete this.sampleVoices[i];
  },
};

/* =============================== DECK =============================== */
class Deck {
  constructor(i) {
    const ctx = Engine.ctx;
    this.i = i;
    const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const F = (type, f, q, gain) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; if (gain != null) b.gain.value = gain; return b; };
    this.node = new AudioWorkletNode(ctx, 'deck-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.node.port.onmessage = (e) => this.onMsg(e.data);
    this.trim = G(1);
    this.eqLow = F('lowshelf', 230, null, 0);
    this.eqMid = F('peaking', 1000, 0.75, 0);
    this.eqHi = F('highshelf', 4800, null, 0);
    this.cfxLP = F('lowpass', 22000, 0.7);
    this.cfxHP = F('highpass', 10, 0.7);
    this.padHP = F('highpass', 10, 0.7);
    this.padLP = F('lowpass', 22000, 0.7);
    this.trans = G(1);
    this.post = G(1);
    this.fader = G(0);
    this.xf = G(1);
    this.direct = G(1);
    this.toFx = G(0);
    this.cueSend = G(0);
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024; this.meterBuf = new Float32Array(1024);
    // per-channel echo (used by SMART CFX and PAD FX echo)
    this.echoIn = G(1); this.echoDelay = ctx.createDelay(6); this.echoFb = G(0.55);
    this.echoLP = F('lowpass', 3200, 0.5); this.echoOut = G(0.8);
    this.cfxEchoSend = G(0); this.padEchoSend = G(0);

    this.node.connect(this.trim).connect(this.eqLow).connect(this.eqMid).connect(this.eqHi)
      .connect(this.cfxLP).connect(this.cfxHP).connect(this.padHP).connect(this.padLP)
      .connect(this.trans).connect(this.post);
    this.cfxHP.connect(this.cfxEchoSend).connect(this.echoIn);
    this.trans.connect(this.padEchoSend).connect(this.echoIn);
    this.echoIn.connect(this.echoDelay);
    this.echoDelay.connect(this.echoLP).connect(this.echoFb).connect(this.echoDelay);
    this.echoDelay.connect(this.echoOut).connect(this.post);
    this.post.connect(this.meter);
    this.post.connect(this.cueSend).connect(Engine.master.cueBus);
    this.post.connect(this.fader).connect(this.xf);
    this.xf.connect(this.direct).connect(Engine.master.in);
    this.xf.connect(this.toFx).connect(Engine.fx.in);

    this.track = null; this.playing = false;
    this.posS = 0; this.repTime = 0; this.curRate = 0;
    this.cue = 0; this.hot = new Array(8).fill(null); this.mem = [];
    this.loop = { in: 0, out: 0, on: false, set: false, beats: 0, pendingIn: false };
    this.tempoV = 0.5; this.range = 8; this.mt = false; this.sync = false;
    this.pitchMul = 1; this.smartMul = 1; this.smartLowDb = 0;
    this.k = { trim: 0.5, hi: 0.5, mid: 0.5, low: 0.5, cfx: 0.5, fader: 0, hpcue: false };
    this.transOsc = null;
  }

  get sr() { return Engine.ctx.sampleRate; }
  send(m, tr) { this.node.port.postMessage(m, tr || []); }

  onMsg(m) {
    if (m.t === 'pos') { this.posS = m.pos; this.repTime = m.time; this.curRate = m.rate; }
    else if (m.t === 'end') { this.playing = false; }
  }

  pos() {
    if (!this.track) return 0;
    const dt = Math.min(0.05, Math.max(0, Engine.ctx.currentTime - this.repTime));
    return clamp((this.posS + dt * this.sr * this.curRate) / this.sr, 0, this.track.duration);
  }

  load(track) {
    this.send({ t: 'pause', hard: true });
    this.playing = false;
    this.track = track;
    const b = track.buffer;
    const L = b.getChannelData(0).slice();
    const R = (b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)).slice();
    this.send({ t: 'load', L, R }, [L.buffer, R.buffer]);
    this.posS = 0; this.repTime = Engine.ctx.currentTime; this.curRate = 0;
    this.hot = track.hot || (track.hot = new Array(8).fill(null));
    this.mem = track.mem || (track.mem = []);
    this.cue = track.cue != null ? track.cue : track.grid || 0;
    this.loop = { in: 0, out: 0, on: false, set: false, beats: 0, pendingIn: false };
    this.send({ t: 'loop', on: false });
    this.pitchMul = 1;
    this.setKey(0);
    this.applyRate();
    this.seek(this.cue);
  }

  pitch() { return (0.5 - this.tempoV) * 2 * this.range; }
  baseRate() { return 1 + this.pitch() / 100; }
  rate() { return this.baseRate() * this.pitchMul * this.smartMul; }
  bpm() { return this.track ? this.track.bpm * this.rate() : 0; }
  setKey(semi) { this.keySemi = semi; this.send({ t: 'pitch', v: Math.pow(2, semi / 12) }); }
  applyRate() { this.send({ t: 'rate', v: this.rate() }); this.send({ t: 'keylock', on: this.mt }); }

  play() {
    if (!this.track) return;
    const o = Engine.decks[1 - this.i];
    if (this.sync && o.track && o.playing) { this.matchTempo(o); this.alignPhase(o); }
    this.playing = true; this.send({ t: 'play' });
  }
  pause(hard) { this.playing = false; this.send({ t: 'pause', hard: !!hard }); }
  brake(slew = 0.00006) { this.playing = false; this.send({ t: 'pause', slew }); }

  seek(sec) {
    if (!this.track) return;
    sec = clamp(sec, 0, this.track.duration - 0.02);
    const s = sec * this.sr;
    this.send({ t: 'seek', pos: s });
    this.posS = s; this.repTime = Engine.ctx.currentTime;
  }

  beatLen() { return 60 / this.track.bpm; }
  nearestBeat(sec) { const bl = this.beatLen(), g = this.track.grid; return g + Math.round((sec - g) / bl) * bl; }
  floorBeat(sec, unit = 1) { const bl = this.beatLen() * unit, g = this.track.grid; return g + Math.floor((sec - g) / bl + 1e-6) * bl; }
  quant(sec) { return UI.settings.quantize && this.track ? this.nearestBeat(sec) : sec; }
  phase(sec) { const bl = this.beatLen(); let p = ((sec - this.track.grid) / bl) % 1; if (p < 0) p += 1; return p; }

  // jump that keeps the current beat phase when quantize is on (so the mix stays in time)
  jumpTo(sec) {
    if (UI.settings.quantize && this.playing && this.track) {
      let d = this.phase(this.pos()) - this.phase(sec);
      if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
      sec += d * this.beatLen();
    }
    this.seek(sec);
  }

  setLoop(a, b, beats = 0) {
    if (b <= a) return;
    this.loop = { in: a, out: b, on: true, set: true, beats, pendingIn: false };
    this.send({ t: 'loop', on: true, in: a * this.sr, out: b * this.sr });
    const p = this.pos();
    if (p >= b) this.seek(a + ((p - a) % (b - a)));
  }
  exitLoop() { this.loop.on = false; this.loop.beats = 0; this.send({ t: 'loop', on: false }); }
  reloop() { if (this.loop.set) { this.setLoop(this.loop.in, this.loop.out, this.loop.beats); this.seek(this.loop.in); } }
  autoLoop(beats) {
    if (!this.track) return;
    const p = this.pos(), bl = this.beatLen();
    const a = UI.settings.quantize ? this.floorBeat(p, Math.min(1, beats)) : p;
    this.setLoop(a, a + beats * bl, beats);
  }
  resizeLoop(f) {
    if (!this.loop.on) return;
    const len = (this.loop.out - this.loop.in) * f;
    if (len < 0.01 || len > 120) return;
    this.setLoop(this.loop.in, this.loop.in + len, this.loop.beats ? this.loop.beats * f : 0);
  }
  beatJump(beats) {
    if (!this.track) return;
    const d = beats * this.beatLen();
    if (this.loop.on) {
      this.loop.in += d; this.loop.out += d;
      this.send({ t: 'loop', on: true, in: this.loop.in * this.sr, out: this.loop.out * this.sr });
    }
    this.seek(this.pos() + d);
  }

  matchTempo(o) {
    const target = o.bpm();
    const r = target / (this.track.bpm * this.pitchMul * this.smartMul);
    const pct = (r - 1) * 100;
    if (Math.abs(pct) > this.range) this.range = TEMPO_RANGES.find((x) => x >= Math.abs(pct)) || 100;
    this.tempoV = clamp(0.5 - pct / (2 * this.range), 0, 1);
    this.applyRate();
  }
  alignPhase(o) {
    let d = o.phase(o.pos()) - this.phase(this.pos());
    if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
    const s = d * this.beatLen() * this.sr;
    this.send({ t: 'nudgePos', d: s });
    this.posS += s;
  }

  applyMix() {
    const k = this.k, s = (p, v, tc) => Engine.set(p, v, tc);
    s(this.trim.gain, trimGain(k.trim));
    s(this.eqHi.gain, eqDb(k.hi));
    s(this.eqMid.gain, eqDb(k.mid));
    s(this.eqLow.gain, Math.max(-40, eqDb(k.low) + this.smartLowDb));
    const c = k.cfx - 0.5, dz = 0.025;
    let lp = 22000, hp = 10, q = 0.7;
    if (c < -dz) { const t = (-c - dz) / (0.5 - dz); lp = 20000 * Math.pow(90 / 20000, t); q = 0.8 + t * (Engine.smartCfx ? 6 : 3.5); }
    else if (c > dz) { const t = (c - dz) / (0.5 - dz); hp = 20 * Math.pow(9000 / 20, t); q = 0.8 + t * (Engine.smartCfx ? 6 : 3.5); }
    s(this.cfxLP.frequency, lp, 0.02); s(this.cfxHP.frequency, hp, 0.02);
    s(this.cfxLP.Q, c < -dz ? q : 0.7, 0.02); s(this.cfxHP.Q, c > dz ? q : 0.7, 0.02);
    const send = Engine.smartCfx ? Math.max(0, Math.abs(c) - dz) * 1.6 : 0;
    s(this.cfxEchoSend.gain, send, 0.03);
    if (send > 0 && this.track) { s(this.echoDelay.delayTime, (60 / this.bpm()) * 0.75, 0.05); s(this.echoFb.gain, 0.6, 0.05); }
    s(this.fader.gain, Math.pow(k.fader, 2));
    s(this.cueSend.gain, k.hpcue ? 1 : 0);
  }

  level() {
    this.meter.getFloatTimeDomainData(this.meterBuf);
    let p = 0;
    for (let i = 0; i < this.meterBuf.length; i++) { const a = Math.abs(this.meterBuf[i]); if (a > p) p = a; }
    return p;
  }
}
