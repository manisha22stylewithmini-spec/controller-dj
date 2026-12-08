'use strict';
/* =====================================================================
   UI + CONTROLLER LOGIC
   Hardware layout & button semantics modeled on a 2-deck FLX4-style unit.
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const loadJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };

const HOT_COLORS = ['#ff4f7b', '#ff8a1e', '#ffd23f', '#41d67c', '#2fd0ff', '#4f7cff', '#a66bff', '#ff6fd8'];
const PADFX = {
  padfx1: [
    { k: 'roll', b: 1 / 4, l: 'ROLL 1/4' }, { k: 'roll', b: 1 / 2, l: 'ROLL 1/2' }, { k: 'roll', b: 1, l: 'ROLL 1' }, { k: 'roll', b: 2, l: 'ROLL 2' },
    { k: 'echo', b: 1 / 2, l: 'ECHO 1/2' }, { k: 'echo', b: 1, l: 'ECHO 1' }, { k: 'trans', b: 1 / 4, l: 'TRANS 1/4' }, { k: 'brake', l: 'BRAKE' },
  ],
  padfx2: [
    { k: 'roll', b: 1 / 16, l: 'ROLL 1/16' }, { k: 'roll', b: 1 / 8, l: 'ROLL 1/8' }, { k: 'hpf', l: 'HPF SWEEP' }, { k: 'lpf', l: 'LPF SWEEP' },
    { k: 'echo', b: 1 / 4, l: 'ECHO 1/4' }, { k: 'echo', b: 3 / 4, l: 'ECHO 3/4' }, { k: 'trans', b: 1 / 8, l: 'TRANS 1/8' }, { k: 'spin', l: 'BACKSPIN' },
  ],
};
const JUMPS = [-1, 1, -2, 2, -4, 4, -8, 8];
const LOOPS = [1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32];
const KEYS = [0, 2, 3, 5, 7, 8, 10, 12];
const MODE_BTNS = [['hotcue', 'keyboard', 'HOT CUE', 'KEYBOARD'], ['padfx1', 'padfx2', 'PAD FX1', 'PAD FX2'], ['beatjump', 'beatloop', 'BEAT JUMP', 'BEAT LOOP'], ['sampler', 'sampler2', 'SAMPLER', 'SAMPLER 2']];
const MODE_COLOR = { hotcue: null, keyboard: '#a66bff', padfx1: '#ff8a1e', padfx2: '#ff5a3c', beatjump: '#2fd0ff', beatloop: '#41d67c', sampler: '#4f7cff', sampler2: '#7f5cff' };
const SPIN_SEC = 1.8; // one platter revolution at 33 1/3 rpm

/* ============================ TEMPLATES ============================ */
const T = {
  btn(act, d, x, y, w, h, cls = '', inner = '', lbl = '', slbl = '', pos = '') {
    return `<div class="b ${cls}" data-btn="${act}" data-deck="${d ?? ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${inner}${lbl || slbl ? `<span class="lbl ${pos}">${lbl}${slbl ? `<em>${slbl}</em>` : ''}</span>` : ''}</div>`;
  },
  knob(ctl, d, cx, cy, size, lbl, def, opt = '') {
    return `<div class="knob ${opt}" data-knob="${ctl}" data-deck="${d ?? ''}" data-def="${def}" style="left:${cx - size / 2}px;top:${cy - size / 2}px;width:${size}px;height:${size}px"><div class="ring"></div><div class="cap"><i></i></div>${lbl ? `<span class="lbl">${lbl}</span>` : ''}</div>`;
  },
  fader(ctl, d, x, y, w, h, orient, def, cls = '', ticks = 11) {
    let tk = '';
    for (let i = 0; i < ticks; i++) {
      const f = i / (ticks - 1);
      tk += orient === 'v'
        ? `<i class="tick" style="top:${f * 100}%;left:-2px"></i><i class="tick" style="top:${f * 100}%;right:-2px"></i>`
        : `<i class="tick" style="left:${f * 100}%;top:-4px"></i>`;
    }
    return `<div class="fader ${orient} ${cls}" data-fader="${ctl}" data-deck="${d ?? ''}" data-def="${def}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${tk}<div class="slot"></div><div class="capf">${cls.includes('tempo') ? '<span class="center-led"></span>' : ''}</div></div>`;
  },
  txt(x, y, s, cls = '') { return `<span class="txt ${cls}" style="left:${x}px;top:${y}px">${s}</span>`; },

  deck(d) {
    let h = `<section class="deck" data-deck="${d}">`;
    // loop section
    h += T.btn('in', d, 34, 30, 50, 50, 'round orange big', 'IN', '', 'LOOP 1/2X');
    h += T.btn('out', d, 98, 30, 50, 50, 'round orange big', 'OUT', '', 'LOOP 2X');
    h += T.btn('beat4', d, 166, 42, 58, 26, '', '4 BEAT', 'EXIT', 'RELOOP');
    h += T.txt(270, 20, 'CUE/LOOP CALL', 'c');
    h += T.btn('callPrev', d, 240, 40, 30, 30, 'round', '<span class="ic">&#x2039;</span>', '', 'DELETE');
    h += T.btn('callNext', d, 282, 40, 30, 30, 'round', '<span class="ic">&#x203A;</span>', '', 'MEMORY');
    h += T.btn('mt', d, 476, 40, 52, 28, '', 'MASTER<br>TEMPO', '', 'TEMPO RANGE');
    // jog
    h += `<div class="jog" data-jog="${d}" style="left:48px;top:118px;width:404px;height:404px"><canvas width="808" height="808"></canvas></div>`;
    // tempo
    h += T.btn('sync', d, 476, 404, 52, 30, '', 'BEAT<br>SYNC', '', 'MASTER');
    h += T.txt(502, 466, '&minus;', 'c big');
    h += T.fader('tempo', d, 478, 488, 48, 250, 'v', 0.5, 'tempo', 17);
    h += T.txt(502, 742, '+', 'c big');
    h += T.txt(502, 762, 'TEMPO', 'c');
    // shift + transport
    h += T.btn('shift', d, 30, 548, 52, 26, '', 'SHIFT');
    h += T.btn('cue', d, 22, 608, 76, 76, 'round transport', '<span class="ring">CUE</span>', '', '', '');
    h += T.btn('play', d, 22, 700, 76, 76, 'round transport', '<span class="ring">&#x25B6;/&#x2759;&#x2759;</span>');
    // pad mode buttons
    MODE_BTNS.forEach(([m, alt, a, b], i) => {
      h += T.btn('mode:' + m, d, 120 + i * 82, 584, 74, 26, 'mode', `<span style="text-align:center;line-height:1.15">${a}<br><span style="opacity:.6;font-size:6.5px">${b}</span></span>`);
    });
    // pads
    for (let i = 0; i < 8; i++) {
      const r = i < 4 ? 0 : 1, c = i % 4;
      h += `<div class="pad" data-btn="pad${i}" data-deck="${d}" style="left:${120 + c * 82}px;top:${622 + r * 78}px;width:74px;height:70px"></div>`;
    }
    h += `<span class="brand" style="left:440px;top:752px;font-size:9px;color:#b3b3af">DECK ${d + 1}</span>`;
    return h + '</section>';
  },

  mixer() {
    let h = '<section class="mixer">';
    h += T.btn('load', 0, 34, 24, 64, 26, '', 'LOAD', '', 'INST. DOUBLES');
    h += T.btn('load', 1, 322, 24, 64, 26, '', 'LOAD', '', 'INST. DOUBLES');
    h += T.knob('browse', null, 210, 40, 52, '', 0, 'endless');
    h += T.txt(210, 72, 'BROWSE', 'c');
    h += `<span class="brand" style="left:166px;top:88px">FLX&middot;W</span>`;
    // left column
    h += T.knob('mic', null, 48, 128, 36, 'MIC LEVEL', 0);
    h += T.btn('smartcfx', null, 26, 180, 44, 24, '', 'SMART<br>CFX');
    h += T.txt(48, 248, '&#x1F3A7; HEADPHONES', 'c');
    h += T.knob('hpmix', null, 48, 300, 38, 'MIX', 0.5, 'bip');
    h += T.knob('hplevel', null, 48, 378, 38, 'LEVEL', 0.5);
    h += T.btn('smartfader', null, 24, 430, 48, 26, '', 'SMART<br>FADER');
    h += `<span class="jack" style="left:41px;top:500px"></span>`;
    // channel strips
    for (const [d, x] of [[0, 140], [1, 280]]) {
      h += T.knob('trim', d, x, 116, 38, 'TRIM', 0.5);
      h += T.knob('hi', d, x, 180, 42, 'HI', 0.5, 'bip');
      h += T.knob('mid', d, x, 244, 42, 'MID', 0.5, 'bip');
      h += T.knob('low', d, x, 308, 42, 'LOW', 0.5, 'bip');
      h += T.knob('cfx', d, x, 376, 46, 'CFX', 0.5, 'bip');
      h += T.btn('hpcue', d, x - 26, 420, 52, 22, '', '&#x1F3A7; CUE');
      h += T.txt(x, 452, String(d + 1), 'c big');
      h += T.fader('ch', d, x - 24, 474, 48, 170, 'v', 0.8, '', 11);
    }
    // meters
    for (const [d, x] of [[0, 199], [1, 214]]) {
      h += `<div class="meter" data-meter="${d}" style="left:${x}px;top:112px">`;
      for (let i = 0; i < 9; i++) h += `<i class="${i < 6 ? 'g' : i < 8 ? 'o' : 'r'}"></i>`;
      h += '</div>';
    }
    h += T.txt(210, 238, 'LEVEL', 'c');
    // master + beat fx
    h += T.knob('master', null, 372, 124, 40, 'MASTER LEVEL', 0.7);
    h += T.btn('mcue', null, 348, 168, 48, 22, '', '&#x1F3A7; CUE', '', '');
    h += `<div class="grp" style="left:322px;top:212px;width:96px;height:300px"></div>`;
    h += T.txt(370, 220, 'BEAT FX', 'c big');
    h += `<div class="sw3" style="left:330px;top:240px;width:80px"><span data-fx="0">1</span><span data-fx="1">2</span><span data-fx="m">1&amp;2</span></div>`;
    h += T.btn('fxsel', null, 345, 282, 50, 24, '', 'FX SELECT', '', '');
    h += T.btn('beatL', null, 340, 330, 28, 24, '', '&#x25C0;');
    h += T.btn('beatR', null, 374, 330, 28, 24, '', '&#x25B6;');
    h += T.txt(370, 360, 'BEAT', 'c');
    h += T.knob('fxlevel', null, 370, 410, 44, 'LEVEL/DEPTH', 0.5);
    h += T.btn('fxon', null, 345, 450, 50, 50, 'round orange', 'ON/OFF');
    // crossfader
    h += T.fader('xf', null, 120, 700, 180, 50, 'h', 0.5, '', 9);
    h += T.txt(108, 718, '1', 'big');
    h += T.txt(306, 718, '2', 'big');
    h += T.txt(210, 760, 'CROSSFADER', 'c');
    return h + '</section>';
  },
};

/* ============================ UI STATE ============================ */
const UI = {
  settings: Object.assign({ quantize: true, vinyl: true, haptics: true, splitCue: false }, loadJSON('flxw-settings')),
  tracks: [],
  sel: 0,
  knobs: {},
  faders: {},
  els: [{}, {}],
  jogAngle: [0, 0],
  jogTouch: [false, false],
  jogLayers: null,
  ovImg: [null, null],
  bendTimer: [0, 0],
  scale: 1,
  lastFxBpm: 0,

  saveSettings() { try { localStorage.setItem('flxw-settings', JSON.stringify(this.settings)); } catch (e) {} },
  haptic(ms = 10) { if (this.settings.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} } },
  toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), 1600);
  },
  masterDeck() {
    const d = Engine.decks;
    if (C.masterSel != null && d[C.masterSel]?.track) return C.masterSel;
    if (d[0]?.playing && !d[1]?.playing) return 0;
    if (d[1]?.playing && !d[0]?.playing) return 1;
    if (d[0]?.playing && d[1]?.playing) return d[1].k.fader > d[0].k.fader ? 1 : 0;
    return 0;
  },
  nextBeatTime(target) {
    const ctx = Engine.ctx, i = target === 0 || target === 1 ? target : this.masterDeck();
    const D = Engine.decks[i];
    if (!D || !D.track || !D.playing) return ctx.currentTime;
    const bl = 60 / D.bpm();
    return ctx.currentTime + (1 - D.phase(D.pos())) * bl;
  },

  /* ---------------- build ---------------- */
  build() {
    $('#rig').innerHTML = T.deck(0) + T.mixer() + T.deck(1);
    for (let d = 0; d < 2; d++) {
      $$(`[data-deck="${d}"][data-btn]`).forEach((el) => { this.els[d][el.dataset.btn] = el; });
      this.els[d].pads = [...Array(8)].map((_, i) => this.els[d]['pad' + i]);
      this.els[d].meter = $$(`[data-meter="${d}"] i`);
      this.els[d].jog = $(`[data-jog="${d}"] canvas`);
      $('#dp' + d).innerHTML = `
        <div class="dp-top"><span class="dnum">${d + 1}</span><button class="songs" data-songs="${d}" title="Choose a song for channel ${d + 1}">&#9835; SONGS</button><div class="tinfo"><b class="ttl">&mdash;</b><span class="art">Load a track</span></div>
          <div class="bpmbox"><b class="bpm">---.-</b><span class="pit">0.00%</span></div></div>
        <div class="dp-mid"><span class="time">00:00.0</span><span class="remain">-00:00.0</span>
          <span class="badges"><i class="key"></i><i class="rng">&plusmn;8%</i><i class="mt">MT</i><i class="sy">SYNC</i><i class="mst">MASTER</i></span></div>
        <canvas class="ov" data-deck="${d}"></canvas>`;
      const p = $('#dp' + d);
      this.els[d].panel = { ttl: $('.ttl', p), art: $('.art', p), bpm: $('.bpm', p), pit: $('.pit', p), time: $('.time', p), remain: $('.remain', p), key: $('.key', p), rng: $('.rng', p), mt: $('.mt', p), sy: $('.sy', p), mst: $('.mst', p), ov: $('canvas.ov', p) };
    }
    this.g = {};
    $$('[data-btn]').forEach((el) => { if (el.dataset.deck === '') this.g[el.dataset.btn] = el; });
    this.g.fxsw = $$('.sw3 span');
    $$('[data-knob]').forEach((el) => {
      const key = el.dataset.knob + el.dataset.deck;
      this.knobs[key] = { el, ctl: el.dataset.knob, d: el.dataset.deck === '' ? null : +el.dataset.deck, def: +el.dataset.def, v: +el.dataset.def, bip: el.classList.contains('bip'), endless: el.classList.contains('endless'), ang: 0 };
    });
    $$('[data-fader]').forEach((el) => {
      const key = el.dataset.fader + el.dataset.deck;
      this.faders[key] = { el, cap: $('.capf', el), led: $('.center-led', el), ctl: el.dataset.fader, d: el.dataset.deck === '' ? null : +el.dataset.deck, def: +el.dataset.def, v: +el.dataset.def, orient: el.classList.contains('v') ? 'v' : 'h' };
    });
    this.jogLayers = makeJogLayers(808);
    this.bindAll();
    this.renderSettings();
    this.renderLib();
    this.fit();
    window.addEventListener('resize', () => this.fit());
  },

  fit() {
    const st = $('#stage');
    const w = st.clientWidth - 20;
    const top = st.getBoundingClientRect().top + window.scrollY;
    const availH = window.innerHeight - top - 26;
    const sw = w / 1540, sh = availH / 800;
    let s = Math.min(sw, sh);
    if (sh < sw * 0.72) s = Math.min(sw, Math.max(sh, sw * 0.72));
    s = Math.min(s, 1.25);
    this.scale = s;
    const rig = $('#rig');
    rig.style.transform = `scale(${s})`;
    rig.style.marginLeft = Math.max(0, (w - 1540 * s) / 2) + 'px';
    st.style.height = 800 * s + 26 + 'px';
    const dpr = window.devicePixelRatio || 1;
    for (const c of [...$$('#waves canvas'), ...$$('canvas.ov')]) { c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr); }
    this.ovImg = [null, null];
  },

  /* ---------------- knobs & faders ---------------- */
  setKnob(key, v, apply = true) {
    const k = this.knobs[key];
    if (!k) return;
    if (k.endless) return;
    v = clamp(v, 0, 1);
    if (Math.abs(v - 0.5) < 0.012 && k.bip) v = 0.5;
    k.v = v;
    const ang = -135 + v * 270;
    k.el.style.setProperty('--rot', ang + 'deg');
    if (k.bip) {
      k.el.style.setProperty('--lo', Math.min(v * 270, 135) + 'deg');
      k.el.style.setProperty('--hi', Math.max(v * 270, 135) + 'deg');
    } else k.el.style.setProperty('--arc', v * 270 + 'deg');
    if (apply) this.applyKnob(k);
  },
  applyKnob(k) {
    const D = k.d == null ? null : Engine.decks[k.d];
    switch (k.ctl) {
      case 'trim': case 'hi': case 'mid': case 'low': case 'cfx': D.k[k.ctl] = k.v; D.applyMix(); break;
      case 'master': Engine.setMaster(k.v); break;
      case 'hpmix': Engine.setHpMix(k.v); break;
      case 'hplevel': Engine.setHpLevel(k.v); break;
      case 'mic': Engine.setMic(k.v); break;
      case 'fxlevel': Engine.fx.depth = k.v; Engine.updateFx(); break;
    }
  },
  browse(step) {
    const k = this.knobs['browse'];
    k.ang += step * 15; k.el.style.setProperty('--rot', k.ang + 'deg');
    if (!this.tracks.length) return;
    this.sel = clamp(this.sel + step, 0, this.tracks.length - 1);
    this.renderLib(true);
    this.haptic(4);
  },
  setFader(key, v, apply = true) {
    const f = this.faders[key];
    if (!f) return;
    v = clamp(v, 0, 1);
    if (f.ctl === 'tempo' && Math.abs(v - 0.5) < 0.008) v = 0.5;
    f.v = v;
    if (f.orient === 'v') f.cap.style.top = (1 - v) * 100 + '%';
    else f.cap.style.left = v * 100 + '%';
    if (f.led) f.led.classList.toggle('on', v === 0.5);
    if (apply) this.applyFader(f);
  },
  applyFader(f) {
    const D = f.d == null ? null : Engine.decks[f.d];
    if (f.ctl === 'ch') { D.k.fader = f.v; D.applyMix(); }
    else if (f.ctl === 'xf') Engine.applyXfader(f.v);
    else if (f.ctl === 'tempo') {
      D.tempoV = f.v; D.applyRate();
      const o = Engine.decks[1 - f.d];
      if (o.sync && o.track && D.track) { o.matchTempo(D); this.syncFader(o.i); }
      if (Engine.smartFader) Engine.applySmartFader();
    }
  },
  syncFader(d) { this.setFader('tempo' + d, Engine.decks[d].tempoV, false); },

  /* ---------------- binding ---------------- */
  bindAll() {
    const rig = $('#rig');
    // buttons & pads (multi-touch)
    rig.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-btn]');
      if (!b) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch (_) {}
      if (b._held) return;
      b._held = e.pointerId;
      b.classList.add('down');
      this.haptic(b.classList.contains('pad') ? 18 : 10);
      C.press(b.dataset.btn, b.dataset.deck === '' ? null : +b.dataset.deck, true);
    });
    const up = (e) => {
      const b = e.target.closest('[data-btn]');
      if (!b || b._held !== e.pointerId) return;
      b._held = null;
      b.classList.remove('down');
      C.press(b.dataset.btn, b.dataset.deck === '' ? null : +b.dataset.deck, false);
    };
    rig.addEventListener('pointerup', up);
    rig.addEventListener('pointercancel', up);
    rig.addEventListener('contextmenu', (e) => e.preventDefault());

    // beat fx channel switch
    this.g.fxsw.forEach((s) => s.addEventListener('pointerdown', (e) => {
      e.preventDefault(); this.haptic(8);
      const v = s.dataset.fx; Engine.fx.target = v === 'm' ? 'master' : +v; Engine.updateFx();
    }));

    // knobs
    for (const key in this.knobs) {
      const k = this.knobs[key];
      let st = null;
      k.el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); k.el.setPointerCapture(e.pointerId);
        st = { y: e.clientY, x: e.clientX, v: k.v, acc: 0 };
      });
      k.el.addEventListener('pointermove', (e) => {
        if (!st) return;
        const dy = (st.y - e.clientY) + (e.clientX - st.x) * 0.5;
        if (k.endless) {
          st.acc += dy; st.y = e.clientY; st.x = e.clientX;
          while (st.acc > 22) { st.acc -= 22; this.browse(-1); }
          while (st.acc < -22) { st.acc += 22; this.browse(1); }
          return;
        }
        const sens = e.altKey ? 900 : 220;
        const nv = st.v + dy / (sens / this.scale);
        const before = k.v;
        this.setKnob(key, nv);
        if (k.bip && before !== 0.5 && k.v === 0.5) this.haptic(6); // center detent click
      });
      const end = () => { st = null; };
      k.el.addEventListener('pointerup', end); k.el.addEventListener('pointercancel', end);
      k.el.addEventListener('dblclick', () => { if (k.endless) C.smartLoad(); else this.setKnob(key, k.def); });
      k.el.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (k.endless) { this.browse(e.deltaY > 0 ? 1 : -1); return; }
        this.setKnob(key, k.v - Math.sign(e.deltaY) * 0.025);
      }, { passive: false });
    }

    // faders
    for (const key in this.faders) {
      const f = this.faders[key];
      let st = null;
      const valAt = (e) => {
        const r = f.el.getBoundingClientRect();
        return f.orient === 'v' ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      };
      f.el.addEventListener('pointerdown', (e) => {
        // like a real fader: grab it and slide; the cap never jumps to where you clicked
        e.preventDefault(); f.el.setPointerCapture(e.pointerId);
        st = { off: f.v - valAt(e) };
        this.haptic(5);
      });
      f.el.addEventListener('pointermove', (e) => {
        if (!st) return;
        const before = f.v;
        this.setFader(key, valAt(e) + st.off);
        if ((f.ctl === 'tempo' || f.ctl === 'xf') && before !== 0.5 && f.v === 0.5) this.haptic(8);
      });
      const end = () => { st = null; };
      f.el.addEventListener('pointerup', end); f.el.addEventListener('pointercancel', end);
      f.el.addEventListener('dblclick', () => this.setFader(key, f.def));
      f.el.addEventListener('wheel', (e) => { e.preventDefault(); this.setFader(key, f.v - Math.sign(e.deltaY) * (f.ctl === 'tempo' ? 0.004 : 0.03)); }, { passive: false });
    }

    // jogs
    for (let d = 0; d < 2; d++) bindJog($(`[data-jog="${d}"]`), d);

    // waveform scrub + overview seek
    for (let d = 0; d < 2; d++) {
      const wv = $('#wv' + d);
      let st = null;
      wv.addEventListener('pointerdown', (e) => {
        const D = Engine.decks[d]; if (!D?.track) return;
        wv.setPointerCapture(e.pointerId); st = { x: e.clientX };
        D.send({ t: 'scratch', on: true }); this.jogTouch[d] = true;
      });
      wv.addEventListener('pointermove', (e) => {
        if (!st) return;
        const D = Engine.decks[d];
        const pxPerSec = wv.clientWidth / 8;
        D.send({ t: 'scratchMove', d: (-(e.clientX - st.x) / pxPerSec) * D.sr });
        st.x = e.clientX;
      });
      const end = () => { if (!st) return; st = null; Engine.decks[d].send({ t: 'scratch', on: false }); this.jogTouch[d] = false; };
      wv.addEventListener('pointerup', end); wv.addEventListener('pointercancel', end);
      const ov = this.els[d].panel.ov;
      ov.addEventListener('pointerdown', (e) => {
        const D = Engine.decks[d]; if (!D?.track) return;
        const r = ov.getBoundingClientRect();
        const t = ((e.clientX - r.left) / r.width) * D.track.duration;
        if (D.playing && D.k.fader > 0.1 && (d === 0 ? Engine.xfPos < 0.9 : Engine.xfPos > 0.1)) { this.toast('Deck is on air — pause first to needle-drop'); return; }
        D.seek(t);
      });
    }

    // toolbar
    $$('.tbtn.tog').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.set; this.settings[k] = !this.settings[k]; this.saveSettings(); this.renderSettings();
      if (k === 'splitCue') { Engine.setSplitCue(this.settings.splitCue); this.toast(this.settings.splitCue ? 'Split cue: LEFT = master, RIGHT = headphones' : 'Stereo master output'); }
    }));
    $('#file').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
    $('#helpBtn').addEventListener('click', () => { $('#help').hidden = false; });
    $('#helpClose').addEventListener('click', () => { $('#help').hidden = true; });
    $('#help').addEventListener('click', (e) => { if (e.target.id === 'help') $('#help').hidden = true; });

    // drag & drop
    window.addEventListener('dragover', (e) => { e.preventDefault(); const t = e.target.closest?.('[data-drop],#lib,.deck'); $$('.dragover').forEach((x) => x !== t && x.classList.remove('dragover')); t?.classList.add('dragover'); });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $$('.dragover').forEach((x) => x.classList.remove('dragover')); });
    window.addEventListener('drop', (e) => {
      e.preventDefault(); $$('.dragover').forEach((x) => x.classList.remove('dragover'));
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('audio') || /\.(mp3|wav|ogg|m4a|aac|flac|aiff?)$/i.test(f.name));
      if (!files.length) return;
      const tgt = e.target.closest?.('[data-drop],.deck');
      const d = tgt ? +(tgt.dataset.drop ?? tgt.dataset.deck) : null;
      addFiles(files, Number.isInteger(d) ? d : null);
    });

    bindKeyboard();
  },

  renderSettings() {
    $$('.tbtn.tog').forEach((b) => b.classList.toggle('on', !!this.settings[b.dataset.set]));
  },

  renderLib(scroll) {
    const lib = $('#lib');
    if (!this.tracks.length) { lib.innerHTML = '<div class="lrow busy"><span></span><span class="t">Library empty</span></div>'; return; }
    const loaded = Engine.decks.map((D) => D?.track);
    lib.innerHTML = this.tracks.map((t, i) => {
      const on = loaded.map((x, d) => (x === t ? d + 1 : 0)).filter(Boolean).join('·');
      const len = t.duration ? fmt(t.duration, false) : '';
      return `<div class="lrow ${i === this.sel ? 'sel' : ''} ${!['ready', 'idle'].includes(t.status) ? 'busy' : ''}" data-i="${i}">
        <span class="n">${on ? `<span class="ld">${on}</span>` : i + 1}</span>
        <span class="t">${esc(t.title)}<small>${esc(['ready', 'idle'].includes(t.status) ? t.artist : t.status)}</small></span>
        <span class="bp">${t.bpm ? t.bpm.toFixed(t.bpm % 1 ? 2 : 1) : ''}</span><span class="ky">${t.key || ''}</span><span class="ln">${len}</span></div>`;
    }).join('');
    $$('.lrow', lib).forEach((r) => {
      r.addEventListener('click', () => { this.sel = +r.dataset.i; this.renderLib(); });
      r.addEventListener('dblclick', () => { this.sel = +r.dataset.i; C.smartLoad(); });
    });
    if (scroll) $('.lrow.sel', lib)?.scrollIntoView({ block: 'nearest' });
  },

  async loadDeck(d, t) {
    const D = Engine.decks[d];
    if (!t) return false;
    if (t.status !== 'ready' || !t.buffer) this.toast(`Deck ${d + 1}: loading “${t.title}”…`);
    if (!(await Lib.ensureReady(t))) { this.toast(`Could not load “${t.title}”`); return false; }
    const prev = D.track;
    D.load(t);
    if (prev && prev !== t) Lib.release(prev);
    if (C.padMode[d] === 'keyboard') C.setMode(d, 'hotcue');
    this.ovImg[d] = null;
    this.renderLib();
    this.toast(`Deck ${d + 1}: ${t.title}`);
    if (D.sync) { const o = Engine.decks[1 - d]; if (o.track) { D.matchTempo(o); this.syncFader(d); } }
    if (Engine.smartFader) Engine.applySmartFader();
    return true;
  },
};

/* ============================ CONTROLLER LOGIC ============================ */
const C = {
  shiftD: [false, false], kb: false, masterSel: null,
  cueHeld: [false, false], playLatch: [false, false], hotHeld: [null, null], hotPreview: [false, false],
  padHeld: [new Set(), new Set()], lastLoad: [0, 0], slip: [null, null], padMode: ['hotcue', 'hotcue'], bendKey: [0, 0],

  sh(d) { return this.kb || (d == null ? this.shiftD[0] || this.shiftD[1] : this.shiftD[d]); },

  press(act, d, down) {
    if (!Engine.ctx) return;
    const D = d == null ? null : Engine.decks[d];
    if (act === 'shift') { this.shiftD[d] = down; return; }
    const pm = /^pad(\d)$/.exec(act);
    if (pm) return this.pad(d, +pm[1], down);
    if (act.startsWith('mode:')) { if (down) this.setMode(d, this.sh(d) ? MODE_BTNS.find((m) => m[0] === act.slice(5))[1] : act.slice(5)); return; }
    if (!down) { if (act === 'cue') this.cueUp(d); return; }
    const sh = this.sh(d);
    switch (act) {
      case 'play': this.play(d, sh); break;
      case 'cue': this.cueDown(d, sh); break;
      case 'sync':
        if (sh) { this.masterSel = d; UI.toast(`Deck ${d + 1} is tempo MASTER`); break; }
        D.sync = !D.sync;
        if (D.sync) {
          const o = Engine.decks[1 - d];
          if (o.track && D.track) { D.matchTempo(o); if (o.playing && D.playing) D.alignPhase(o); UI.syncFader(d); }
          if (this.masterSel === d) this.masterSel = 1 - d;
        }
        break;
      case 'mt':
        if (sh) {
          const pitch = D.pitch();
          D.range = TEMPO_RANGES[(TEMPO_RANGES.indexOf(D.range) + 1) % TEMPO_RANGES.length];
          D.tempoV = clamp(0.5 - pitch / (2 * D.range), 0, 1);
          D.applyRate(); UI.syncFader(d);
          UI.toast(`Deck ${d + 1} tempo range ${D.range === 100 ? 'WIDE' : '±' + D.range + '%'}`);
        } else { D.mt = !D.mt; D.applyRate(); }
        break;
      case 'in':
        if (!D.track) break;
        if (sh) { D.resizeLoop(0.5); break; }
        if (D.loop.on) D.exitLoop();
        D.loop.in = D.quant(D.pos()); D.loop.pendingIn = true;
        break;
      case 'out':
        if (!D.track) break;
        if (sh) { D.resizeLoop(2); break; }
        if (D.loop.on) D.exitLoop();
        else if (D.loop.pendingIn) { const o = D.quant(D.pos()); if (o > D.loop.in + 0.02) D.setLoop(D.loop.in, o); }
        else if (D.loop.set) D.reloop();
        break;
      case 'beat4':
        if (!D.track) break;
        if (sh) { D.reloop(); break; }
        if (D.loop.on) D.exitLoop(); else D.autoLoop(4);
        break;
      case 'callPrev': case 'callNext': this.call(d, act === 'callNext', sh); break;
      case 'load': {
        const now = performance.now(), dbl = now - (this.lastLoad[d] || 0) < 400;
        this.lastLoad[d] = dbl ? 0 : now;
        this.load(d, sh || dbl);
        break;
      }
      case 'hpcue': D.k.hpcue = !D.k.hpcue; D.applyMix(); if (!Engine.splitCue && D.k.hpcue) UI.toast('Tip: enable SPLIT CUE to hear headphone cue on the right channel'); break;
      case 'mcue': Engine.masterCueOn = !Engine.masterCueOn; Engine.setMasterCue(Engine.masterCueOn); break;
      case 'smartcfx': Engine.smartCfx = !Engine.smartCfx; Engine.decks.forEach((x) => x.applyMix()); UI.toast('SMART CFX ' + (Engine.smartCfx ? 'ON — CFX adds resonance + echo' : 'OFF')); break;
      case 'smartfader': Engine.smartFader = !Engine.smartFader; Engine.applySmartFader(); UI.toast('SMART FADER ' + (Engine.smartFader ? 'ON — crossfader blends BPM + bass swap' : 'OFF')); break;
      case 'fxsel': {
        const f = Engine.fx; f.sel = (f.sel + (sh ? -1 : 1) + FX_LIST.length) % FX_LIST.length;
        f.beatIdx = FX_LIST[f.sel].beat; if (f.on && f.braked.length) { f.on = false; Engine.updateFx(); f.on = true; }
        Engine.updateFx(); break;
      }
      case 'beatL': case 'beatR': { const f = Engine.fx; f.beatIdx = clamp(f.beatIdx + (act === 'beatR' ? 1 : -1), 0, BEATS.length - 1); Engine.updateFx(); break; }
      case 'fxon': Engine.fx.on = !Engine.fx.on; Engine.updateFx(); break;
      case 'browse': this.smartLoad(); break;
    }
  },

  play(d, sh) {
    const D = Engine.decks[d];
    if (!D.track) return;
    if (sh) { D.seek(D.cue); D.play(); return; } // stutter from cue
    if (this.cueHeld[d]) { this.playLatch[d] = true; return; }
    if (this.hotPreview[d]) { this.hotPreview[d] = false; return; }
    if (D.playing) D.pause(); else D.play();
  },
  cueDown(d, sh) {
    const D = Engine.decks[d];
    if (!D.track) return;
    if (sh) { D.pause(true); D.seek(0); return; } // back to track start
    if (D.playing) { D.pause(true); D.seek(D.cue); return; } // back-cue
    const p = D.pos();
    if (Math.abs(p - D.cue) > 0.03) { D.cue = D.quant(p); D.track.cue = D.cue; D.seek(D.cue); return; } // set cue
    this.cueHeld[d] = true; this.playLatch[d] = false; D.play(); // cue preview while held
  },
  cueUp(d) {
    const D = Engine.decks[d];
    if (!this.cueHeld[d]) return;
    this.cueHeld[d] = false;
    if (!this.playLatch[d]) { D.pause(true); D.seek(D.cue); }
    this.playLatch[d] = false;
  },
  call(d, next, sh) {
    const D = Engine.decks[d];
    if (!D.track) return;
    if (D.loop.on && !sh) { D.resizeLoop(next ? 2 : 0.5); return; }
    if (sh) {
      if (next) {
        const p = D.quant(D.pos());
        if (!D.mem.some((x) => Math.abs(x - p) < 0.05)) { D.mem.push(p); D.mem.sort((a, b) => a - b); }
        UI.toast(`Memory cue saved @ ${fmt(p)}`);
      } else {
        const p = D.pos(); let idx = -1, best = 1e9;
        D.mem.forEach((x, i) => { const dd = Math.abs(x - p); if (dd < best) { best = dd; idx = i; } });
        if (idx >= 0 && best < 2) { D.mem.splice(idx, 1); UI.toast('Memory cue deleted'); }
      }
      return;
    }
    const pts = [...new Set([...D.mem, D.cue, ...D.hot.filter((x) => x != null)])].sort((a, b) => a - b);
    const p = D.pos();
    let t = next ? pts.find((x) => x > p + 0.05) : [...pts].reverse().find((x) => x < p - 0.05);
    if (t == null && !next) t = 0;
    if (t == null) return;
    D.cue = t; D.pause(true); D.seek(t);
  },
  async load(d, sh) {
    const D = Engine.decks[d];
    if (sh) { // instant doubles
      const o = Engine.decks[1 - d];
      if (!o.track) return;
      await UI.loadDeck(d, o.track);
      D.tempoV = o.tempoV; D.range = o.range; D.applyRate(); UI.syncFader(d);
      D.seek(o.pos() + (o.playing ? 0.012 * o.rate() : 0));
      if (o.playing) D.play();
      return;
    }
    const t = UI.tracks[UI.sel];
    if (!t || t.status === 'unsupported file') return;
    if (onAir(d) && D.track !== t) { UI.toast(`Deck ${d + 1} is on air — pause it or close its fader first`); return; }
    UI.loadDeck(d, t);
  },
  smartLoad() {
    const [a, b] = Engine.decks;
    const d = !a.track ? 0 : !b.track ? 1 : !a.playing && b.playing ? 0 : !b.playing && a.playing ? 1 : a.k.fader <= b.k.fader ? 0 : 1;
    this.load(d, false);
  },
  setMode(d, m) {
    const D = Engine.decks[d];
    if (this.padMode[d] === 'keyboard' && m !== 'keyboard') D.setKey(0);
    this.padMode[d] = m;
    UI.padLabels(d);
  },

  pad(d, n, down) {
    const D = Engine.decks[d], mode = this.padMode[d], sh = this.sh(d);
    if (down) this.padHeld[d].add(n); else this.padHeld[d].delete(n);
    switch (mode) {
      case 'hotcue':
        if (!D.track) return;
        if (down) {
          if (sh) { D.hot[n] = null; UI.padLabels(d); return; }
          if (D.hot[n] == null) { D.hot[n] = D.quant(D.pos()); UI.padLabels(d); return; }
          if (D.playing) D.jumpTo(D.hot[n]);
          else { D.seek(D.hot[n]); D.play(); this.hotHeld[d] = n; this.hotPreview[d] = true; }
        } else if (this.hotHeld[d] === n) {
          this.hotHeld[d] = null;
          if (this.hotPreview[d]) { this.hotPreview[d] = false; D.pause(true); D.seek(D.hot[n]); }
        }
        break;
      case 'keyboard': {
        if (!D.track || !down) return;
        const base = D.hot[0] != null ? D.hot[0] : D.cue;
        D.setKey(KEYS[n]);
        D.seek(base); if (!D.playing) D.play();
        break;
      }
      case 'padfx1': case 'padfx2': {
        if (!D.track) return;
        const fx = PADFX[mode][n];
        if (down) this.fxStart(d, fx); else this.fxEnd(d, fx);
        break;
      }
      case 'beatjump': if (down) D.beatJump(JUMPS[n]); break;
      case 'beatloop':
        if (!down || !D.track) return;
        if (D.loop.on && D.loop.beats === LOOPS[n]) D.exitLoop(); else D.autoLoop(LOOPS[n]);
        break;
      case 'sampler': case 'sampler2': {
        if (!down) return;
        const i = n + (mode === 'sampler2' ? 8 : 0);
        if (sh) Engine.stopSample(i); else Engine.playSample(i);
        break;
      }
    }
  },

  slipStart(d) {
    const D = Engine.decks[d];
    if (this.slip[d]) return;
    this.slip[d] = { pos: D.pos(), t: Engine.ctx.currentTime, rate: D.rate(), playing: D.playing, loop: { ...D.loop } };
  },
  slipEnd(d) {
    const D = Engine.decks[d], s = this.slip[d];
    if (!s) return;
    this.slip[d] = null;
    let p = s.playing ? s.pos + (Engine.ctx.currentTime - s.t) * s.rate : s.pos;
    if (s.loop.on) {
      const len = s.loop.out - s.loop.in;
      if (p >= s.loop.out) p = s.loop.in + ((p - s.loop.in) % len);
      D.setLoop(s.loop.in, s.loop.out, s.loop.beats);
    } else D.exitLoop();
    D.seek(p);
    if (s.playing) D.play();
  },
  fxStart(d, fx) {
    const D = Engine.decks[d], ctx = Engine.ctx, now = ctx.currentTime;
    const beatSec = 60 / (D.bpm() || 120);
    switch (fx.k) {
      case 'roll': this.slipStart(d); D.autoLoop(fx.b); break;
      case 'echo':
        Engine.set(D.echoDelay.delayTime, beatSec * fx.b, 0.004);
        Engine.set(D.echoFb.gain, 0.62, 0.01);
        Engine.set(D.padEchoSend.gain, 1, 0.004);
        break;
      case 'trans': {
        this.stopTrans(D);
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.value = 1 / (beatSec * fx.b); g.gain.value = 0.5;
        D.trans.gain.cancelScheduledValues(now); D.trans.gain.value = 0.5;
        o.connect(g).connect(D.trans.gain);
        o.start(UI.nextBeatTime(d) - (D.playing ? 0 : 0));
        D.transOsc = { o, g };
        break;
      }
      case 'hpf':
        D.padHP.frequency.cancelScheduledValues(now); D.padHP.frequency.setValueAtTime(120, now);
        D.padHP.frequency.exponentialRampToValueAtTime(6000, now + beatSec * 8); D.padHP.Q.value = 7;
        break;
      case 'lpf':
        D.padLP.frequency.cancelScheduledValues(now); D.padLP.frequency.setValueAtTime(16000, now);
        D.padLP.frequency.exponentialRampToValueAtTime(180, now + beatSec * 8); D.padLP.Q.value = 7;
        break;
      case 'brake': this.slipStart(d); if (D.playing) D.brake(0.00005); break;
      case 'spin': this.slipStart(d); if (D.playing) { D.send({ t: 'impulse', v: -3.2 }); D.brake(0.000035); } break;
    }
  },
  fxEnd(d, fx) {
    const D = Engine.decks[d], now = Engine.ctx.currentTime;
    switch (fx.k) {
      case 'roll': this.slipEnd(d); break;
      case 'echo': Engine.set(D.padEchoSend.gain, 0, 0.008); setTimeout(() => D.applyMix(), 50); break;
      case 'trans': this.stopTrans(D); break;
      case 'hpf': D.padHP.frequency.cancelScheduledValues(now); D.padHP.frequency.setTargetAtTime(10, now, 0.02); D.padHP.Q.value = 0.7; break;
      case 'lpf': D.padLP.frequency.cancelScheduledValues(now); D.padLP.frequency.setTargetAtTime(22000, now, 0.02); D.padLP.Q.value = 0.7; break;
      case 'brake': case 'spin': this.slipEnd(d); break;
    }
  },
  stopTrans(D) {
    if (D.transOsc) { try { D.transOsc.o.stop(); } catch (e) {} D.transOsc.o.disconnect(); D.transOsc = null; }
    D.trans.gain.cancelScheduledValues(0); D.trans.gain.value = 1;
  },
};

/* ============================ JOG WHEEL ============================ */
function makeJogLayers(S) {
  const c = S / 2, R = S / 2 - 6;
  const ring = document.createElement('canvas'); ring.width = ring.height = S;
  let g = ring.getContext('2d');
  // drop shadow
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.arc(c, c + 10, R, 0, 7); g.fill();
  let gr = g.createRadialGradient(c, c * 0.7, R * 0.1, c, c, R);
  gr.addColorStop(0, '#fbfbfb'); gr.addColorStop(0.75, '#e1e1df'); gr.addColorStop(0.95, '#c3c3c0'); gr.addColorStop(1, '#a5a5a2');
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
  if (g.createConicGradient) {
    const cg = g.createConicGradient(0, c, c);
    for (let i = 0; i <= 24; i++) cg.addColorStop(i / 24, i % 2 ? 'rgba(255,255,255,.35)' : 'rgba(120,120,120,.18)');
    g.fillStyle = cg; g.beginPath(); g.arc(c, c, R, 0, 7); g.arc(c, c, R * 0.74, 0, 7, true); g.fill();
  }
  // scalloped holes around the platter edge
  const N = 18;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2, x = c + Math.cos(a) * R * 0.87, y = c + Math.sin(a) * R * 0.87, r = R * 0.083;
    const hg = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
    hg.addColorStop(0, '#8d8d8a'); hg.addColorStop(0.7, '#b8b8b5'); hg.addColorStop(1, '#e8e8e6');
    g.fillStyle = hg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y + 1, r, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
  }
  g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 3; g.beginPath(); g.arc(c, c, R * 0.745, 0, 7); g.stroke();

  const plate = document.createElement('canvas'); plate.width = plate.height = S;
  g = plate.getContext('2d');
  const P = R * 0.72;
  g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 14; g.shadowOffsetY = 4;
  gr = g.createRadialGradient(c - P * 0.2, c - P * 0.35, P * 0.1, c, c, P);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.8, '#f3f3f1'); gr.addColorStop(1, '#dededb');
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, P, 0, 7); g.fill();
  g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(0,0,0,.045)'; g.lineWidth = 1;
  for (let r = P * 0.3; r < P * 0.97; r += 5) { g.beginPath(); g.arc(c, c, r, 0, 7); g.stroke(); }
  g.strokeStyle = '#e4e4e1'; g.lineWidth = 6; g.beginPath(); g.arc(c, c, P * 0.27, 0, 7); g.stroke();
  gr = g.createRadialGradient(c, c - 10, 2, c, c, P * 0.24);
  gr.addColorStop(0, '#fafafa'); gr.addColorStop(1, '#e8e8e5');
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, P * 0.24, 0, 7); g.fill();
  g.strokeStyle = '#d4d4d0'; g.lineWidth = 3;
  g.beginPath(); g.arc(c, c, P * 0.1, -Math.PI * 0.35, Math.PI * 1.35); g.stroke();
  g.beginPath(); g.moveTo(c, c - P * 0.14); g.lineTo(c, c - P * 0.04); g.stroke();
  return { ring, plate, c, R, P };
}

function drawJog(d) {
  const cv = UI.els[d].jog, g = cv.getContext('2d'), L = UI.jogLayers, D = Engine.decks[d];
  const c = L.c;
  g.clearRect(0, 0, cv.width, cv.height);
  g.save(); g.translate(c, c); g.rotate(UI.jogAngle[d]); g.drawImage(L.ring, -c, -c); g.restore();
  g.drawImage(L.plate, 0, 0);
  if (UI.jogTouch[d]) { g.fillStyle = 'rgba(143,168,194,.08)'; g.beginPath(); g.arc(c, c, L.P, 0, 7); g.fill(); }
  if (!D || !D.track) return;
  const pos = D.pos();
  // beat pulse around the centre cap
  if (D.playing) {
    const ph = D.phase(pos);
    g.strokeStyle = `rgba(143,168,194,${(1 - ph) * 0.85})`; g.lineWidth = 8;
    g.beginPath(); g.arc(c, c, L.P * 0.27, 0, 7); g.stroke();
  }
  // position marker (one revolution = 1.8 s)
  const a = (pos / SPIN_SEC) * Math.PI * 2 - Math.PI / 2;
  g.strokeStyle = '#8fa8c2'; g.lineCap = 'round'; g.lineWidth = 12;
  g.beginPath(); g.moveTo(c + Math.cos(a) * L.P * 0.4, c + Math.sin(a) * L.P * 0.4); g.lineTo(c + Math.cos(a) * L.P * 0.9, c + Math.sin(a) * L.P * 0.9); g.stroke();
  // loop / end-of-track warning ring
  const remain = D.track.duration - pos;
  if (D.loop.on || (remain < 30 && D.playing && Math.floor(remain * 2) % 2 === 0)) {
    g.strokeStyle = D.loop.on ? 'rgba(143,168,194,.55)' : 'rgba(255,60,48,.6)'; g.lineWidth = 6;
    g.beginPath(); g.arc(c, c, L.P - 4, 0, 7); g.stroke();
  }
}

// shared by mouse/touch and MIDI jog wheels
function jogApply(d, mode, da, dt) {
  const D = Engine.decks[d];
  if (!D || !D.track) return;
  const samples = (da / (2 * Math.PI)) * SPIN_SEC * D.sr;
  if (mode === 'scratch') D.send({ t: 'scratchMove', d: samples });
  else if (mode === 'search') { D.send({ t: 'nudgePos', d: samples * 16 }); D.posS += samples * 16; }
  else if (D.playing) {
    D.send({ t: 'bend', v: clamp((da / dt) * 14, -0.5, 0.5) });
    clearTimeout(UI.bendTimer[d]); UI.bendTimer[d] = setTimeout(() => D.send({ t: 'bend', v: 0 }), 70);
  } else { D.send({ t: 'nudgePos', d: samples * 0.5 }); D.posS += samples * 0.5; }
}
function jogTouchSet(d, on) {
  const D = Engine.decks[d];
  if (!D || !UI.settings.vinyl) return;
  if (on === UI.jogTouch[d]) return;
  UI.jogTouch[d] = on;
  D.send({ t: 'scratch', on });
  if (on) UI.haptic(6);
}

function bindJog(el, d) {
  let st = null, coast = 0;
  const stopCoast = () => { if (coast) { cancelAnimationFrame(coast); coast = 0; const D = Engine.decks[d]; if (D) D.send({ t: 'bend', v: 0 }); } };
  // a real jog wheel keeps turning for a moment after you flick it
  const startCoast = (mode, vel) => {
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(40, now - last); last = now;
      vel *= Math.pow(0.9, dt / 16.7); // friction
      if (Math.abs(vel) < 0.0006) { coast = 0; const D = Engine.decks[d]; if (D && mode === 'bend') D.send({ t: 'bend', v: 0 }); return; }
      const da = vel * dt;
      UI.jogAngle[d] += da;
      jogApply(d, mode, da, dt);
      coast = requestAnimationFrame(step);
    };
    coast = requestAnimationFrame(step);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stopCoast();
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const rad = Math.hypot(e.clientX - cx, e.clientY - cy) / (r.width / 2);
    const D = Engine.decks[d];
    st = { id: e.pointerId, cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), t: performance.now(), acc: 0, vel: 0 };
    if (C.sh(d)) st.mode = 'search';
    else if (rad < 0.74 && UI.settings.vinyl) { st.mode = 'scratch'; if (D) D.send({ t: 'scratch', on: true }); UI.jogTouch[d] = true; el.classList.add('touch'); UI.haptic(6); }
    else st.mode = 'bend';
  });
  el.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return;
    const a = Math.atan2(e.clientY - st.cy, e.clientX - st.cx);
    let da = a - st.a;
    if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    st.a = a;
    const now = performance.now(), dt = Math.max(4, now - st.t); st.t = now;
    st.vel = st.vel * 0.6 + (da / dt) * 0.4; // rad per ms, smoothed
    UI.jogAngle[d] += da;
    st.acc += Math.abs(da);
    if (st.acc > Math.PI / 12) { st.acc = 0; UI.haptic(3); }
    jogApply(d, st.mode, da, dt);
  });
  const end = (e) => {
    if (!st || e.pointerId !== st.id) return;
    const D = Engine.decks[d];
    if (st.mode === 'scratch' && D) D.send({ t: 'scratch', on: false });
    // released while still moving (and the hand left the top plate) → wheel coasts
    const moving = performance.now() - st.t < 60 && Math.abs(st.vel) > 0.004;
    if (st.mode === 'bend' && D && !moving) D.send({ t: 'bend', v: 0 });
    UI.jogTouch[d] = false; el.classList.remove('touch');
    if (moving && st.mode !== 'scratch' && e.type === 'pointerup') startCoast(st.mode, st.vel);
    st = null;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const D = Engine.decks[d];
    if (!D || !D.track) return;
    UI.jogAngle[d] += e.deltaY * 0.004;
    if (D.playing) {
      D.send({ t: 'bend', v: clamp(-e.deltaY * 0.0015, -0.3, 0.3) });
      clearTimeout(UI.bendTimer[d]); UI.bendTimer[d] = setTimeout(() => D.send({ t: 'bend', v: 0 }), 90);
    } else D.send({ t: 'nudgePos', d: -e.deltaY * 0.0015 * D.sr });
  }, { passive: false });
}

/* ============================ WAVEFORMS ============================ */
function drawWave(d) {
  const cv = $('#wv' + d), g = cv.getContext('2d'), W = cv.width, H = cv.height, D = Engine.decks[d];
  g.fillStyle = '#08090b'; g.fillRect(0, 0, W, H);
  if (!D || !D.track) {
    g.fillStyle = '#2a2d33'; g.font = `${12 * (devicePixelRatio || 1)}px sans-serif`; g.fillText(`DECK ${d + 1} — drop a track or press LOAD`, 12, H / 2 + 4);
    return;
  }
  const a = D.track.an, pos = D.pos(), span = 8, pps = W / span;
  const t0 = pos - span / 2, mid = H / 2, step = Math.max(1, Math.round((devicePixelRatio || 1)));
  const inv = 1 / a.peak;
  // loop region
  if (D.loop.on || D.loop.set) {
    g.fillStyle = D.loop.on ? 'rgba(143,168,194,.22)' : 'rgba(150,150,150,.12)';
    g.fillRect((D.loop.in - t0) * pps, 0, (D.loop.out - D.loop.in) * pps, H);
  } else if (D.loop.pendingIn) {
    g.fillStyle = 'rgba(143,168,194,.15)'; const x = (D.loop.in - t0) * pps; g.fillRect(x, 0, W / 2 - x, H);
  }
  const bands = [[a.low, '#2c6dff', 0.95], [a.mid, '#9fb4cc', 0.8], [a.high, '#ffffff', 0.55]];
  for (const [arr, col, sc] of bands) {
    g.fillStyle = col; g.beginPath();
    for (let x = 0; x < W; x += step) {
      const bi = Math.floor((t0 + x / pps) * a.fps);
      if (bi < 0 || bi >= arr.length) continue;
      const h = Math.min(1, arr[bi] * inv * 1.15) * H * sc;
      g.rect(x, mid - h / 2, step, h);
    }
    g.fill();
  }
  // beat grid
  const bl = D.beatLen(), gr = D.track.grid;
  for (let k = Math.ceil((t0 - gr) / bl); gr + k * bl < t0 + span; k++) {
    const x = (gr + k * bl - t0) * pps;
    const bar = ((k % 4) + 4) % 4 === 0, phrase = ((k % 32) + 32) % 32 === 0;
    g.fillStyle = phrase ? 'rgba(255,60,60,.9)' : bar ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.16)';
    g.fillRect(x, 0, phrase ? 2 : 1, bar ? H : H * 0.18);
  }
  const s = devicePixelRatio || 1;
  const mark = (t, col, top, label) => {
    const x = (t - t0) * pps;
    if (x < -20 || x > W + 20) return;
    g.fillStyle = col; g.beginPath();
    if (top) { g.moveTo(x - 6 * s, 0); g.lineTo(x + 6 * s, 0); g.lineTo(x, 8 * s); }
    else { g.moveTo(x - 6 * s, H); g.lineTo(x + 6 * s, H); g.lineTo(x, H - 8 * s); }
    g.fill(); g.fillRect(x, 0, 1, H);
    if (label) { g.font = `bold ${9 * s}px sans-serif`; g.fillText(label, x + 6 * s, 10 * s); }
  };
  D.mem.forEach((t) => mark(t, '#ff3b30', false));
  mark(D.cue, '#b4c7db', false);
  D.hot.forEach((t, i) => t != null && mark(t, HOT_COLORS[i], true, 'ABCDEFGH'[i]));
  g.fillStyle = '#ff3b30'; g.fillRect(W / 2 - s, 0, 2 * s, H);
}

function buildOverview(d) {
  const D = Engine.decks[d], cv = UI.els[d].panel.ov;
  const W = cv.width, H = cv.height, a = D.track.an;
  const img = document.createElement('canvas'); img.width = W; img.height = H;
  const g = img.getContext('2d');
  const n = a.low.length, per = n / W, inv = 1 / a.peak;
  for (const [arr, col, sc] of [[a.low, '#2c6dff', 1], [a.mid, '#9fb4cc', 0.8], [a.high, '#ffffff', 0.5]]) {
    g.fillStyle = col; g.beginPath();
    for (let x = 0; x < W; x++) {
      let m = 0; const e = Math.min(n, Math.floor((x + 1) * per));
      for (let i = Math.floor(x * per); i < e; i++) if (arr[i] > m) m = arr[i];
      const h = Math.min(1, m * inv) * H * sc;
      g.rect(x, H - h, 1, h);
    }
    g.fill();
  }
  UI.ovImg[d] = img;
}

function drawOverview(d) {
  const D = Engine.decks[d], cv = UI.els[d].panel.ov, g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.fillStyle = '#08090b'; g.fillRect(0, 0, W, H);
  if (!D || !D.track || !W) return;
  if (!UI.ovImg[d]) buildOverview(d);
  g.drawImage(UI.ovImg[d], 0, 0);
  const dur = D.track.duration, x = (D.pos() / dur) * W;
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, 0, x, H);
  if (D.loop.set) { g.fillStyle = 'rgba(143,168,194,.5)'; g.fillRect((D.loop.in / dur) * W, 0, Math.max(2, ((D.loop.out - D.loop.in) / dur) * W), H); }
  D.hot.forEach((t, i) => { if (t != null) { g.fillStyle = HOT_COLORS[i]; g.fillRect((t / dur) * W - 1, 0, 3, H * 0.4); } });
  D.mem.forEach((t) => { g.fillStyle = '#ff3b30'; g.fillRect((t / dur) * W - 1, H * 0.6, 3, H * 0.4); });
  g.fillStyle = '#b4c7db'; g.fillRect((D.cue / dur) * W - 1, H * 0.7, 3, H * 0.3);
  g.fillStyle = '#ff3b30'; g.fillRect(x - 1, 0, 2, H);
}

/* ============================ FRAME LOOP ============================ */
function led(el, s) {
  if (!el || el._s === s) return;
  el._s = s;
  el.classList.toggle('on', s === 1);
  el.classList.toggle('blink', s === 2);
}
function setText(el, s) { if (el && el._t !== s) { el._t = s; el.textContent = s; } }
function fmt(sec, tenths = true) {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return String(m).padStart(2, '0') + ':' + (tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0'));
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

UI.padLabels = function (d) {
  const mode = C.padMode[d], D = Engine.decks[d];
  this.els[d].pads.forEach((p, i) => {
    let s = '';
    switch (mode) {
      case 'hotcue': s = D?.hot[i] != null ? 'ABCDEFGH'[i] : ''; break;
      case 'keyboard': s = (KEYS[i] ? '+' : '') + KEYS[i]; break;
      case 'padfx1': case 'padfx2': s = PADFX[mode][i].l; break;
      case 'beatjump': s = (JUMPS[i] < 0 ? '◀ ' : '▶ ') + Math.abs(JUMPS[i]); break;
      case 'beatloop': s = beatLabel(LOOPS[i]); break;
      case 'sampler': case 'sampler2': s = Engine.samples[i + (mode === 'sampler2' ? 8 : 0)]?.name || ''; break;
    }
    setText(p, s);
  });
};

function updateDeck(d) {
  const D = Engine.decks[d], E = UI.els[d], P = E.panel;
  const loaded = !!D.track, pos = D.pos();
  const blinkOn = (performance.now() % 1000) < 500;
  // transport
  led(E.play, D.playing ? 1 : loaded ? 2 : 0);
  const atCue = loaded && Math.abs(pos - D.cue) < 0.05;
  led(E.cue, !loaded ? 0 : D.playing || C.cueHeld[d] ? 1 : atCue ? 1 : 2);
  led(E.sync, D.sync ? 1 : 0);
  led(E.mt, D.mt ? 1 : 0);
  led(E.shift, C.shiftD[d] || C.kb ? 1 : 0);
  led(E.in, D.loop.on ? 1 : D.loop.pendingIn ? 2 : 0);
  led(E.out, D.loop.on ? 1 : D.loop.pendingIn ? 2 : 0);
  led(E.beat4, D.loop.on ? 1 : 0);
  led(E.load, 0);
  led(E.hpcue, D.k.hpcue ? 1 : 0);
  const mode = C.padMode[d];
  for (const [m, alt] of MODE_BTNS) led(E['mode:' + m], mode === m ? 1 : mode === alt ? 2 : 0);
  // pads
  E.pads.forEach((p, i) => {
    let col = MODE_COLOR[mode], s = 'dim';
    switch (mode) {
      case 'hotcue': col = HOT_COLORS[i]; s = D.hot[i] != null ? 'on' : 'off'; break;
      case 'padfx1': case 'padfx2': case 'keyboard': case 'beatjump': s = C.padHeld[d].has(i) ? 'on' : 'dim'; break;
      case 'beatloop': s = D.loop.on && D.loop.beats === LOOPS[i] ? 'on' : 'dim'; break;
      case 'sampler': case 'sampler2': { const k = i + (mode === 'sampler2' ? 8 : 0); s = Engine.sampleVoices[k] ? 'on' : Engine.samples[k] ? 'dim' : 'off'; break; }
    }
    const key = col + s;
    if (p._k !== key) {
      p._k = key;
      p.style.setProperty('--c', col);
      p.classList.toggle('on', s === 'on');
      p.classList.toggle('dim', s === 'dim');
    }
  });
  // screen
  if (loaded) {
    setText(P.ttl, D.track.title); setText(P.art, D.track.artist);
    setText(P.bpm, D.bpm().toFixed(1));
    const pt = (D.rate() - 1) * 100;
    setText(P.pit, (pt >= 0 ? '+' : '') + pt.toFixed(2) + '%' + (D.keySemi ? `  KEY ${D.keySemi > 0 ? '+' : ''}${D.keySemi}` : ''));
    setText(P.time, fmt(pos));
    setText(P.remain, '-' + fmt(D.track.duration - pos));
    P.remain.style.visibility = D.track.duration - pos < 30 && D.playing && !blinkOn ? 'hidden' : 'visible';
    setText(P.key, D.track.key || '—');
  }
  setText(P.rng, D.range === 100 ? 'WIDE' : '±' + D.range + '%');
  P.mt.classList.toggle('on', D.mt);
  P.sy.classList.toggle('on', D.sync);
  P.mst.classList.toggle('on', loaded && UI.masterDeck() === d && (D.playing || C.masterSel === d));
  // meter (pre-fader channel level)
  const lv = D.level();
  const db = 20 * Math.log10(lv + 1e-9);
  const thresholds = [-36, -30, -24, -18, -12, -8, -5, -2, 0];
  E.meter.forEach((m, i) => { const on = db > thresholds[i]; if (m._on !== on) { m._on = on; m.classList.toggle('on', on); } });
  // tempo center led handled by fader
}

function updateGlobal() {
  const f = Engine.fx, g = UI.g;
  led(g.fxon, f.on ? (FX_LIST[f.sel].id === 'brake' ? 1 : 2) : 0);
  led(g.mcue, Engine.masterCueOn ? 1 : 0);
  led(g.smartcfx, Engine.smartCfx ? 1 : 0);
  led(g.smartfader, Engine.smartFader ? 1 : 0);
  g.fxsw.forEach((s) => { const on = (s.dataset.fx === 'm' ? 'master' : +s.dataset.fx) === f.target; if (s._on !== on) { s._on = on; s.classList.toggle('on', on); } });
  const disp = $('#fxdisp');
  setText($('.fxn', disp), FX_LIST[f.sel].name);
  setText($('.fxb', disp), beatLabel(BEATS[f.beatIdx]) + (FX_LIST[f.sel].id === 'reverb' || FX_LIST[f.sel].id === 'brake' ? '' : ' BEAT'));
  setText($('.fxc', disp), f.target === 'master' ? 'CH 1&2' : 'CH ' + (f.target + 1));
  const o = $('.fxo', disp); setText(o, f.on ? 'ON' : 'OFF'); o.classList.toggle('on', f.on);
  // keep tempo-synced FX locked to the BPM
  const bpm = Engine.fxBpm();
  if (Math.abs(bpm - UI.lastFxBpm) > 0.05) { UI.lastFxBpm = bpm; Engine.updateFx(); }
}

function frame() {
  requestAnimationFrame(frame);
  if (!Engine.ctx) return;
  for (let d = 0; d < 2; d++) {
    drawJog(d); drawWave(d); drawOverview(d); updateDeck(d);
  }
  updateGlobal();
  if (window.MIDI) MIDI.updateLeds();
}

/* ============================ KEYBOARD ============================ */
function bindKeyboard() {
  const MAP = {
    KeyX: ['play', 0], KeyZ: ['cue', 0], KeyC: ['sync', 0], KeyV: ['beat4', 0],
    Comma: ['play', 1], KeyM: ['cue', 1], Period: ['sync', 1], Slash: ['beat4', 1],
    KeyQ: ['pad0', 0], KeyW: ['pad1', 0], KeyE: ['pad2', 0], KeyR: ['pad3', 0], KeyA: ['pad4', 0], KeyS: ['pad5', 0], KeyD: ['pad6', 0], KeyF: ['pad7', 0],
    KeyU: ['pad0', 1], KeyI: ['pad1', 1], KeyO: ['pad2', 1], KeyP: ['pad3', 1], KeyJ: ['pad4', 1], KeyK: ['pad5', 1], KeyL: ['pad6', 1], Semicolon: ['pad7', 1],
    BracketLeft: ['load', 0], BracketRight: ['load', 1], Space: ['fxon', null],
  };
  const BEND = { Digit1: [0, -1], Digit2: [0, 1], Digit9: [1, -1], Digit0: [1, 1] };
  const elFor = (act, d) => (d == null ? UI.g[act] : UI.els[d][act]);
  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea') || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Shift') { C.kb = true; return; }
    if (e.key === 'Escape') { $('#help').hidden = true; return; }
    if (!Engine.ctx) return;
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { e.preventDefault(); UI.browse(e.code === 'ArrowUp' ? -1 : 1); return; }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); UI.setFader('xf', UI.faders.xf.v + (e.code === 'ArrowLeft' ? -0.05 : 0.05)); return; }
    if (e.code === 'Enter') { C.smartLoad(); return; }
    const b = BEND[e.code];
    if (b) { const D = Engine.decks[b[0]]; if (D.playing) D.send({ t: 'bend', v: b[1] * 0.04 }); else D.send({ t: 'nudgePos', d: b[1] * 0.01 * D.sr }); return; }
    const m = MAP[e.code];
    if (!m) return;
    e.preventDefault();
    if (e.repeat) return;
    elFor(m[0], m[1])?.classList.add('down');
    UI.haptic(10);
    C.press(m[0], m[1], true);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') { C.kb = false; return; }
    if (!Engine.ctx) return;
    const b = BEND[e.code];
    if (b) { Engine.decks[b[0]].send({ t: 'bend', v: 0 }); return; }
    const m = MAP[e.code];
    if (!m) return;
    elFor(m[0], m[1])?.classList.remove('down');
    C.press(m[0], m[1], false);
  });
  window.addEventListener('blur', () => { C.kb = false; });
}

/* ============================ BOOT ============================ */
UI.build();
$('#powerBtn').addEventListener('click', async () => {
  const btn = $('#powerBtn');
  btn.disabled = true; btn.lastChild.textContent = ' STARTING…';
  try {
    await Engine.init();
  } catch (e) {
    console.error(e);
    btn.lastChild.textContent = ' AUDIO UNAVAILABLE';
    UI.toast('This browser does not support AudioWorklet. Use a recent Chrome, Edge, Firefox or Safari.');
    return;
  }
  Engine.setSplitCue(UI.settings.splitCue);
  for (const key in UI.knobs) UI.setKnob(key, UI.knobs[key].v);
  for (const key in UI.faders) UI.setFader(key, UI.faders[key].v);
  Engine.updateFx();
  $('#power').remove();
  UI.padLabels(0); UI.padLabels(1);
  requestAnimationFrame(frame);
  renderDemos();
});
// initial visual state before power-on
for (const key in UI.knobs) UI.setKnob(key, UI.knobs[key].v, false);
for (const key in UI.faders) UI.setFader(key, UI.faders[key].v, false);
