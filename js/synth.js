'use strict';
/* =====================================================================
   SYNTH: renders original demo tracks + sampler one-shots offline,
   and analyses audio (3-band waveform, BPM, beat-grid).
   ===================================================================== */
const Synth = (() => {
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const noiseCache = {};
  function noise(sr) {
    if (noiseCache[sr]) return noiseCache[sr];
    const len = sr * 2;
    const b = new AudioBuffer({ length: len, sampleRate: sr, numberOfChannels: 1 });
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (noiseCache[sr] = b);
  }
  function ir(c, sec, decay) {
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }

  /* --------------------------- instruments --------------------------- */
  function kick(c, out, t, v = 1, tone = 52) {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(tone, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(tone * 0.8, t + 0.4);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.06, 0.11);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.6);
  }
  function noiseHit(c, out, t, v, len, off = 0) {
    const s = c.createBufferSource(); s.buffer = noise(c.sampleRate);
    const g = c.createGain();
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    s.connect(g).connect(out); s.start(t, off || Math.random() * Math.max(0.01, 1.95 - len)); s.stop(t + len + 0.01);
  }
  function clap(c, out, t, v = 0.6) {
    for (let k = 0; k < 3; k++) noiseHit(c, out, t + k * 0.011, v * 0.7, 0.03);
    noiseHit(c, out, t + 0.033, v, 0.22);
  }
  function bass(c, out, t, f, dur, v = 0.5, cut = 380, res = 4) {
    const o1 = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
    o1.type = 'sawtooth'; o1.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f / 2;
    lp.type = 'lowpass'; lp.Q.value = res;
    lp.frequency.setValueAtTime(cut * 3.5, t); lp.frequency.exponentialRampToValueAtTime(cut, t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.005);
    g.gain.setTargetAtTime(0, t + dur * 0.7, 0.03);
    o1.connect(lp); o2.connect(g); lp.connect(g); g.connect(out);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.2); o2.stop(t + dur + 0.2);
  }
  function stab(c, out, t, notes, dur, v = 0.12, cut = 2200, type = 'sawtooth') {
    const lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(cut, t); lp.frequency.exponentialRampToValueAtTime(cut * 0.25, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.006);
    g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.25);
    lp.connect(g).connect(out);
    for (const n of notes) for (const det of [-7, 7]) {
      const o = c.createOscillator(); o.type = type; o.frequency.value = mtof(n); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur * 2 + 0.1);
    }
  }
  function pad(c, out, t, notes, dur, v = 0.06) {
    const lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.8;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.3);
    g.gain.setValueAtTime(v, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(out);
    for (const n of notes) for (const det of [-12, 0, 11]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  function pluck(c, out, t, n, dur, v = 0.09, cut = 3000, type = 'square', res = 3) {
    const o = c.createOscillator(), lp = c.createBiquadFilter(), g = c.createGain();
    o.type = type; o.frequency.value = mtof(n);
    lp.type = 'lowpass'; lp.Q.value = res;
    lp.frequency.setValueAtTime(cut, t); lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(lp).connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  function riser(c, out, t, dur, v = 0.25) {
    const s = c.createBufferSource(); s.buffer = noise(c.sampleRate); s.loop = true;
    const bp = c.createBiquadFilter(), g = c.createGain();
    bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(9000, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur);
    s.connect(bp).connect(g).connect(out); s.start(t); s.stop(t + dur);
  }
  function crash(c, out, t, v = 0.25) {
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000; hp.connect(out);
    noiseHit(c, hp, t, v, 1.8);
  }

  /* --------------------------- demo tracks --------------------------- */
  // Original compositions written for this app.
  const TRACKS = [
    {
      id: 'demo1', title: 'Sunrise Groove', artist: 'Demo Deck', bpm: 124, key: '8A', style: 'house', bars: 64,
      prog: [
        { b: 33, n: [57, 60, 64, 67] }, { b: 29, n: [57, 60, 64, 65] },
        { b: 36, n: [55, 60, 64, 67] }, { b: 31, n: [55, 59, 62, 67] },
      ],
      bassPat: [null, null, 0, null, null, null, 0, null, null, null, 0, null, null, 12, 0, null],
      arp: [0, null, 2, 1, null, 3, 2, null, 0, null, 1, 2, null, 3, null, 1],
    },
    {
      id: 'demo2', title: 'Night Drive', artist: 'Demo Deck', bpm: 128, key: '11A', style: 'tech', bars: 64,
      prog: [
        { b: 30, n: [54, 57, 61] }, { b: 30, n: [54, 57, 61] },
        { b: 26, n: [54, 57, 62] }, { b: 28, n: [52, 56, 59, 64] },
      ],
      bassPat: [null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 12, null, 0, 0, 0],
      arp: [0, 0, 12, 0, 1, 0, 13, 1, 0, 0, 12, 0, 2, 1, 14, 2],
    },
    {
      id: 'demo3', title: 'Orange Pads', artist: 'Demo Deck', bpm: 120, key: '7A', style: 'deep', bars: 64,
      prog: [
        { b: 38, n: [53, 57, 60, 64] }, { b: 43, n: [53, 58, 62, 65] },
        { b: 46, n: [53, 57, 62, 65] }, { b: 45, n: [55, 60, 64, 67] },
      ],
      bassPat: [0, null, null, 0, null, null, 0, null, null, 0, null, null, 7, null, 0, null],
      arp: [null, 2, null, 3, null, 1, null, 2, null, 3, null, 2, null, 1, null, 0],
    },
    {
      id: 'demo4', title: 'Disco Lights', artist: 'Demo Deck', bpm: 118, key: '9A', style: 'house', bars: 64,
      prog: [
        { b: 28, n: [52, 55, 59, 62] }, { b: 36, n: [52, 55, 60, 64] },
        { b: 38, n: [54, 57, 62, 66] }, { b: 35, n: [54, 59, 62, 66] },
      ],
      bassPat: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, 7, 12, null],
      arp: [3, null, 2, null, 1, 2, null, 0, 3, null, 2, null, 1, null, 2, 0],
    },
    {
      id: 'demo5', title: 'Warehouse 6AM', artist: 'Demo Deck', bpm: 130, key: '6A', style: 'tech', bars: 64,
      prog: [
        { b: 31, n: [55, 58, 62] }, { b: 31, n: [55, 58, 62] },
        { b: 27, n: [55, 58, 63] }, { b: 29, n: [53, 57, 60] },
      ],
      bassPat: [null, 0, 12, 0, null, 0, 12, 0, null, 0, 12, 0, null, 0, 13, 12],
      arp: [0, 12, 0, 1, 0, 13, 0, 2, 0, 12, 0, 1, 2, 14, 1, 0],
    },
    {
      id: 'demo6', title: 'Lazy Sunday', artist: 'Demo Deck', bpm: 112, key: '5A', style: 'deep', bars: 64,
      prog: [
        { b: 36, n: [51, 55, 58, 62] }, { b: 41, n: [53, 56, 60, 63] },
        { b: 44, n: [51, 56, 60, 63] }, { b: 43, n: [53, 55, 59, 62] },
      ],
      bassPat: [0, null, null, null, null, null, 0, null, null, 7, null, null, 0, null, null, 10],
      arp: [null, 0, null, 2, null, null, 1, null, 3, null, 2, null, null, 1, null, null],
    },
  ];

  // Rendered in 4-bar blocks (in parallel) and overlap-added: a single long
  // offline graph with thousands of pre-scheduled nodes renders quadratically.
  async function renderTrack(def, sr) {
    const spb = 60 / def.bpm, BLK = 4, TAIL = 3;
    const blocks = [];
    for (let b0 = 0; b0 < def.bars; b0 += BLK) blocks.push(renderBlock(def, sr, b0, Math.min(BLK, def.bars - b0), TAIL));
    const parts = await Promise.all(blocks);
    const total = Math.ceil((def.bars * 4 * spb + 1.5) * sr);
    const out = new AudioBuffer({ length: total, sampleRate: sr, numberOfChannels: 2 });
    parts.forEach((buf, i) => {
      const off = Math.round(i * BLK * 4 * spb * sr);
      for (let ch = 0; ch < 2; ch++) {
        const src = buf.getChannelData(ch), dst = out.getChannelData(ch);
        const n = Math.min(src.length, total - off);
        for (let k = 0; k < n; k++) dst[off + k] += src[k];
      }
    });
    return out;
  }

  async function renderBlock(def, sr, b0, nb, tail) {
    const spb = 60 / def.bpm, s16 = spb / 4;
    const dur = nb * 4 * spb + tail;
    const c = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    const master = c.createGain(); master.gain.value = 0.75;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.12;
    master.connect(comp).connect(c.destination);
    const drums = c.createGain(); drums.connect(master);
    const music = c.createGain(); music.connect(master);
    // cheap stereo ambience (feedback delays) - a ConvolverNode is far too slow offline
    const verbSend = c.createGain(); verbSend.gain.value = 0.22;
    const vlp = c.createBiquadFilter(); vlp.type = 'lowpass'; vlp.frequency.value = 3500; verbSend.connect(vlp);
    for (const [dt, pan] of [[0.073, -0.7], [0.111, 0.7], [0.157, -0.2]]) {
      const dl = c.createDelay(1); dl.delayTime.value = dt; const fb = c.createGain(); fb.gain.value = 0.55;
      const p = c.createStereoPanner(); p.pan.value = pan;
      vlp.connect(dl); dl.connect(fb).connect(dl); dl.connect(p).connect(master);
    }
    const hatBus = c.createBiquadFilter(); hatBus.type = 'highpass'; hatBus.frequency.value = 7500; hatBus.connect(drums);
    const ohBus = c.createBiquadFilter(); ohBus.type = 'highpass'; ohBus.frequency.value = 6000; ohBus.connect(drums);
    const clapBus = c.createBiquadFilter(); clapBus.type = 'bandpass'; clapBus.frequency.value = 1400; clapBus.Q.value = 1.2;
    clapBus.connect(drums); clapBus.connect(verbSend);
    const panL = c.createStereoPanner(); panL.pan.value = -0.35; panL.connect(music); panL.connect(verbSend);
    const panR = c.createStereoPanner(); panR.pan.value = 0.35; panR.connect(music); panR.connect(verbSend);
    const bassBus = c.createGain(); bassBus.connect(music);
    const sec = (bar) => (bar < 8 ? 'intro' : bar < 16 ? 'build' : bar < 32 ? 'main' : bar < 40 ? 'break' : bar < 56 ? 'drop' : 'outro');
    const st = def.style;
    for (let bar = b0; bar < b0 + nb; bar++) {
      const s = sec(bar), t0 = (bar - b0) * 4 * spb;
      const ch = def.prog[Math.floor(bar / 2) % def.prog.length];
      const kickOn = s !== 'break';
      const full = s === 'main' || s === 'drop';
      if (bar === 16 || bar === 40) crash(c, drums, t0, 0.22);
      for (let beat = 0; beat < 4; beat++) {
        const tb = t0 + beat * spb;
        if (kickOn) {
          kick(c, drums, tb, st === 'tech' ? 1 : 0.95, st === 'deep' ? 48 : 52);
          music.gain.setValueAtTime(0.32, tb); music.gain.linearRampToValueAtTime(1, tb + spb * 0.55);
        }
        if (s !== 'intro' && s !== 'break' && (beat === 1 || beat === 3)) clap(c, clapBus, tb, st === 'tech' ? 0.45 : 0.6);
        if (s !== 'break' && !(s === 'intro' && bar < 4)) noiseHit(c, ohBus, tb + spb / 2, st === 'deep' ? 0.18 : 0.22, 0.16);
        if (s === 'build' || full || s === 'outro') {
          for (let k = 0; k < 4; k++) if (k !== 2) noiseHit(c, hatBus, tb + k * s16, k === 0 ? 0.08 : 0.14, 0.035);
        }
        if (s === 'break' && bar >= 36) for (let k = 0; k < (bar >= 38 ? 4 : 2); k++) noiseHit(c, clapBus, tb + k * spb / (bar >= 38 ? 4 : 2), 0.12 + (bar - 36) * 0.06, 0.08);
      }
      if (s === 'build' || full) {
        def.bassPat.forEach((step, k) => {
          if (step == null) return;
          const tone = st === 'tech' ? 260 + 200 * Math.sin(bar * 0.4) ** 2 : 380;
          bass(c, bassBus, t0 + k * s16, mtof(ch.b + 12 + step), s16 * (st === 'tech' ? 0.9 : 1.8), st === 'deep' ? 0.5 : 0.42, tone, st === 'tech' ? 9 : 4);
        });
      }
      if (full || s === 'break') {
        if (st === 'house' && s !== 'break') {
          for (const k of [2, 6, 10, 14]) if (k !== 10 || bar % 2) stab(c, panL, t0 + k * s16, ch.n, s16 * 2, 0.07, 2600);
        } else if (st === 'deep' && s !== 'break') {
          for (const k of [0, 3, 6, 10, 13]) stab(c, panR, t0 + k * s16, ch.n, s16 * 2.2, 0.055, 1500, 'square');
        }
        if (bar % 2 === 0 && (s === 'break' || st !== 'house')) pad(c, s === 'break' ? master : panR, t0, ch.n, 8 * spb, st === 'tech' ? 0.035 : 0.045);
      }
      if (s === 'drop' || (s === 'main' && bar >= 24) || (s === 'break' && st === 'deep')) {
        def.arp.forEach((step, k) => {
          if (step == null) return;
          const n = ch.n[step % ch.n.length] + 12 + (step >= 12 ? 12 : 0);
          if (st === 'tech') pluck(c, panL, t0 + k * s16, n - 12, s16 * 1.6, 0.08, 1200 + 2400 * (bar % 8) / 8, 'sawtooth', 12);
          else pluck(c, k % 2 ? panL : panR, t0 + k * s16, n, s16 * 2.5, 0.07, 3200);
        });
      }
      if (bar === 36) riser(c, master, t0, 4 * 4 * spb, 0.2);
    }
    return c.startRendering();
  }

  /* --------------------------- sampler sounds --------------------------- */
  const SAMPLE_DEFS = [
    ['AIR HORN', (c, o) => { for (const [t, l] of [[0, 0.16], [0.2, 0.16], [0.4, 0.7]]) for (const f of [466, 470, 233]) { const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f, t); s.frequency.linearRampToValueAtTime(f * 0.97, t + l); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.01); g.gain.setValueAtTime(0.1, t + l - 0.03); g.gain.linearRampToValueAtTime(0.0001, t + l); s.connect(g).connect(o); s.start(t); s.stop(t + l); } }, 1.3],
    ['SIREN', (c, o) => { const s = c.createOscillator(); s.type = 'square'; const l = c.createOscillator(); l.frequency.value = 3; const lg = c.createGain(); lg.gain.value = 350; l.connect(lg).connect(s.frequency); s.frequency.value = 900; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; const g = c.createGain(); g.gain.setValueAtTime(0.12, 0); g.gain.setValueAtTime(0.12, 1.7); g.gain.linearRampToValueAtTime(0, 2); s.connect(f).connect(g).connect(o); s.start(); l.start(); s.stop(2); l.stop(2); }, 2.1],
    ['LASER', (c, o) => { for (let k = 0; k < 3; k++) { const t = k * 0.14; const s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(3200, t); s.frequency.exponentialRampToValueAtTime(90, t + 0.35); const g = c.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38); s.connect(g).connect(o); s.start(t); s.stop(t + 0.4); } }, 0.8],
    ['RISER', (c, o) => riser(c, o, 0, 3.8, 0.5), 3.9],
    ['KICK', (c, o) => kick(c, o, 0, 1), 0.7],
    ['CLAP', (c, o) => { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 1.2; bp.connect(o); clap(c, bp, 0, 1.6); }, 0.5],
    ['IMPACT', (c, o) => { const s = c.createOscillator(); s.frequency.setValueAtTime(140, 0); s.frequency.exponentialRampToValueAtTime(28, 1.6); const g = c.createGain(); g.gain.setValueAtTime(0.9, 0); g.gain.exponentialRampToValueAtTime(0.001, 2); s.connect(g).connect(o); s.start(); s.stop(2); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.connect(o); noiseHit(c, lp, 0, 0.6, 1.2); }, 2.1],
    ['SNARE ROLL', (c, o) => { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8; bp.connect(o); let t = 0; for (let k = 0; k < 32; k++) { noiseHit(c, bp, t, 0.25 + k * 0.025, 0.08); t += Math.max(0.035, 0.22 - k * 0.008); } }, 3.2],
    ['HEY HORN', (c, o) => { for (const f of [311, 392, 466]) { const s = c.createOscillator(); s.type = 'square'; s.frequency.value = f; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; const g = c.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.linearRampToValueAtTime(0.07, 0.02); g.gain.setTargetAtTime(0, 0.5, 0.12); s.connect(lp).connect(g).connect(o); s.start(); s.stop(1.2); } }, 1.2],
    ['ZAP', (c, o) => { const s = c.createOscillator(); s.type = 'square'; s.frequency.setValueAtTime(60, 0); s.frequency.exponentialRampToValueAtTime(1800, 0.25); const g = c.createGain(); g.gain.setValueAtTime(0.15, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.3); s.connect(g).connect(o); s.start(); s.stop(0.32); }, 0.35],
    ['DOWNLIFTER', (c, o) => { const s = c.createBufferSource(); s.buffer = noise(c.sampleRate); s.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2; bp.frequency.setValueAtTime(8000, 0); bp.frequency.exponentialRampToValueAtTime(200, 2.5); const g = c.createGain(); g.gain.setValueAtTime(0.5, 0); g.gain.exponentialRampToValueAtTime(0.001, 2.6); s.connect(bp).connect(g).connect(o); s.start(); s.stop(2.6); }, 2.7],
    ['SUB DROP', (c, o) => { const s = c.createOscillator(); s.frequency.setValueAtTime(90, 0); s.frequency.exponentialRampToValueAtTime(30, 1.8); const g = c.createGain(); g.gain.setValueAtTime(0.9, 0); g.gain.exponentialRampToValueAtTime(0.001, 2); s.connect(g).connect(o); s.start(); s.stop(2); }, 2.1],
    ['CHORD STAB', (c, o) => stab(c, o, 0, [57, 60, 64, 67], 0.5, 0.18, 3000), 1.2],
    ['HAT', (c, o) => { const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; hp.connect(o); noiseHit(c, hp, 0, 0.6, 0.2); }, 0.3],
    ['SCRATCH', (c, o) => { const s = c.createOscillator(); s.type = 'sawtooth'; const lp = c.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 1200; lp.Q.value = 1; const g = c.createGain(); g.gain.value = 0; let t = 0; for (const [a, b, l] of [[300, 900, 0.09], [900, 200, 0.12], [250, 1100, 0.07], [1100, 300, 0.15]]) { s.frequency.setValueAtTime(a, t); s.frequency.exponentialRampToValueAtTime(b, t + l); g.gain.setValueAtTime(0.2, t); g.gain.setValueAtTime(0.0001, t + l - 0.005); t += l + 0.02; } s.connect(lp).connect(g).connect(o); s.start(); s.stop(t); }, 0.6],
    ['REWIND', (c, o) => { const s = c.createBufferSource(); s.buffer = noise(c.sampleRate); s.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6; const l = c.createOscillator(); l.frequency.setValueAtTime(6, 0); l.frequency.linearRampToValueAtTime(22, 1.4); const lg = c.createGain(); lg.gain.value = 1200; l.connect(lg).connect(bp.frequency); bp.frequency.value = 1800; const g = c.createGain(); g.gain.setValueAtTime(0.6, 0); g.gain.linearRampToValueAtTime(0, 1.5); s.connect(bp).connect(g).connect(o); s.start(); l.start(); s.stop(1.5); l.stop(1.5); }, 1.6],
  ];

  async function renderSamples(sr) {
    const out = [];
    for (const [name, fn, len] of SAMPLE_DEFS) {
      const c = new OfflineAudioContext(2, Math.ceil(len * sr), sr);
      const g = c.createGain(); g.gain.value = 0.9; g.connect(c.destination);
      fn(c, g);
      out.push({ name, buffer: await c.startRendering() });
    }
    return out;
  }

  /* --------------------------- analysis --------------------------- */
  // 3-band peak waveform at 150 bins/sec + BPM & first-beat detection.
  function analyze(buffer, known) {
    const sr = buffer.sampleRate;
    const L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
    const FPS = 150, bin = Math.round(sr / FPS), nb = Math.ceil(L.length / bin);
    const low = new Float32Array(nb), mid = new Float32Array(nb), high = new Float32Array(nb), env = new Float32Array(nb);
    const aL = 1 - Math.exp((-2 * Math.PI * 200) / sr), aH = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
    let lp = 0, lp2 = 0;
    for (let b = 0; b < nb; b++) {
      let ml = 0, mm = 0, mh = 0, e = 0;
      const end = Math.min(L.length, (b + 1) * bin);
      for (let i = b * bin; i < end; i++) {
        const x = (L[i] + R[i]) * 0.5;
        lp += (x - lp) * aL; lp2 += (x - lp2) * aH;
        const h = x - lp2, m = lp2 - lp;
        const al = lp < 0 ? -lp : lp, am = m < 0 ? -m : m, ah = h < 0 ? -h : h;
        if (al > ml) ml = al; if (am > mm) mm = am; if (ah > mh) mh = ah;
        e += lp * lp;
      }
      low[b] = ml; mid[b] = mm; high[b] = mh; env[b] = Math.sqrt(e / bin);
    }
    let peak = 0.0001;
    for (let b = 0; b < nb; b++) peak = Math.max(peak, low[b], mid[b], high[b]);
    let bpm = known?.bpm, grid = known?.grid;
    if (!bpm) {
      const on = new Float32Array(nb);
      for (let b = 1; b < nb; b++) on[b] = Math.max(0, env[b] - env[b - 1]);
      const N = Math.min(nb, FPS * 100), start = Math.min(Math.floor(nb * 0.1), FPS * 20);
      const score = (bp) => {
        const lag = (60 / bp) * FPS; let s = 0;
        for (const mul of [1, 2, 4]) {
          const l = lag * mul, li = Math.floor(l), f = l - li;
          let acc = 0;
          for (let i = start; i < N - li - 1; i++) acc += on[i] * (on[i + li] * (1 - f) + on[i + li + 1] * f);
          s += acc / mul;
        }
        return s;
      };
      let best = 120, bs = -1;
      for (let bp = 80; bp <= 175; bp += 0.5) { const sc = score(bp); if (sc > bs) { bs = sc; best = bp; } }
      for (let bp = best - 0.5; bp <= best + 0.5; bp += 0.02) { const sc = score(bp); if (sc > bs) { bs = sc; best = bp; } }
      bpm = Math.abs(best - Math.round(best)) < 0.12 ? Math.round(best) : Math.round(best * 100) / 100;
      const bf = (60 / bpm) * FPS;
      let bestP = 0, bps = -1;
      for (let p = 0; p < bf; p += 0.5) {
        let s = 0;
        for (let k = 0; p + k * bf < Math.min(nb, FPS * 60); k++) { const i = Math.round(p + k * bf); s += on[i] || 0; }
        if (s > bps) { bps = s; bestP = p; }
      }
      grid = bestP / FPS;
    }
    return { fps: FPS, low, mid, high, peak, bpm, grid };
  }

  return { TRACKS, renderTrack, renderBlock, renderSamples, analyze };
})();
