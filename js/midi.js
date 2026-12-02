'use strict';
/* =====================================================================
   WEB MIDI
   - Default map follows the Pioneer DDJ-FLX4 / DDJ-400 MIDI layout
     (deck 1 = ch 1, deck 2 = ch 2, pads ch 8-11, Beat FX ch 5, global ch 7).
   - MIDI LEARN: click any on-screen control, then move/press the hardware
     control to (re)bind it. Mappings persist in localStorage.
   - LED feedback: lit buttons/pads are echoed back as note-on messages.
   ===================================================================== */

const MIDI_MAP_KEY = 'flxw-midi-map';
const JOG_TICKS_PER_REV = 720;

function buildDefaultMidiMap() {
  const m = {};
  const N = (ch, n, b) => { m[`n:${ch}:${n}`] = b; };
  const CC = (ch, n, b) => { m[`c:${ch}:${n}`] = b; };
  const btn = (act, d) => ({ t: 'btn', act, d });
  for (const d of [0, 1]) {
    const ch = d;
    // transport (shifted variants map to the same action; SHIFT state is tracked)
    N(ch, 0x0B, btn('play', d)); N(ch, 0x47, btn('play', d));
    N(ch, 0x0C, btn('cue', d)); N(ch, 0x48, btn('cue', d));
    N(ch, 0x58, btn('sync', d)); N(ch, 0x5C, btn('sync', d));
    N(ch, 0x3F, btn('shift', d));
    N(ch, 0x54, btn('hpcue', d));
    // loop section
    N(ch, 0x10, btn('in', d)); N(ch, 0x11, btn('out', d));
    N(ch, 0x4D, btn('beat4', d)); N(ch, 0x50, btn('beat4', d));
    N(ch, 0x51, btn('callPrev', d)); N(ch, 0x53, btn('callNext', d));
    // pad mode buttons (+ shifted)
    [[0x1B, 0x69, 'hotcue'], [0x1E, 0x6B, 'padfx1'], [0x20, 0x6D, 'beatjump'], [0x22, 0x6F, 'sampler']].forEach(([a, b, mode]) => {
      N(ch, a, btn('mode:' + mode, d)); N(ch, b, btn('mode:' + mode, d));
    });
    // jog
    N(ch, 0x36, { t: 'jogtouch', d }); N(ch, 0x67, { t: 'jogtouch', d });
    CC(ch, 0x22, { t: 'jog', d, mode: 'scratch' });
    CC(ch, 0x21, { t: 'jog', d, mode: 'bend' });
    CC(ch, 0x23, { t: 'jog', d, mode: 'bend' });
    CC(ch, 0x29, { t: 'jog', d, mode: 'search' });
    CC(ch, 0x26, { t: 'jog', d, mode: 'search' });
    // continuous (MSB; LSB at +0x20 is merged automatically)
    CC(ch, 0x00, { t: 'fader', key: 'tempo' + d, inv: true });
    CC(ch, 0x04, { t: 'knob', key: 'trim' + d });
    CC(ch, 0x07, { t: 'knob', key: 'hi' + d });
    CC(ch, 0x0B, { t: 'knob', key: 'mid' + d });
    CC(ch, 0x0F, { t: 'knob', key: 'low' + d });
    CC(ch, 0x13, { t: 'fader', key: 'ch' + d });
    // pads: every pad-mode note bank (and its SHIFT channel) maps to pad n;
    // the app decides what the pad does from its own current pad mode.
    for (const pch of d === 0 ? [7, 8] : [9, 10]) {
      for (let bank = 0; bank < 8; bank++) for (let i = 0; i < 8; i++) N(pch, bank * 0x10 + i, btn('pad' + i, d));
    }
  }
  // global (ch 7)
  CC(6, 0x17, { t: 'knob', key: 'cfx0' });
  CC(6, 0x18, { t: 'knob', key: 'cfx1' });
  CC(6, 0x1F, { t: 'fader', key: 'xf' });
  CC(6, 0x40, { t: 'browse' });
  N(6, 0x41, btn('browse', null));
  N(6, 0x46, btn('load', 0)); N(6, 0x47, btn('load', 1));
  N(6, 0x63, btn('mcue', null));
  // Beat FX (ch 5)
  N(4, 0x63, btn('fxsel', null)); N(4, 0x64, btn('fxsel', null));
  N(4, 0x4A, btn('beatL', null)); N(4, 0x4B, btn('beatR', null));
  N(4, 0x47, btn('fxon', null));
  CC(4, 0x02, { t: 'knob', key: 'fxlevel' });
  N(4, 0x10, { t: 'fxch', v: 0 }); N(4, 0x11, { t: 'fxch', v: 1 }); N(4, 0x14, { t: 'fxch', v: 'm' });
  return m;
}

const MIDI = {
  access: null,
  enabled: false,
  map: null,
  learning: false,
  armed: null, // { el, kind, ... }
  msb: {},
  log: [],
  ledState: {},
  lastLed: 0,

  init() {
    const saved = loadJSON(MIDI_MAP_KEY);
    this.map = Object.keys(saved).length ? saved : buildDefaultMidiMap();
    this.bindPanel();
    this.renderPanel();
  },
  saveMap() { try { localStorage.setItem(MIDI_MAP_KEY, JSON.stringify(this.map)); } catch (e) {} },

  async enable() {
    if (!navigator.requestMIDIAccess) { UI.toast('Web MIDI is not supported here — use Chrome, Edge or Opera'); return; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (e) { UI.toast('MIDI access was blocked'); return; }
    this.enabled = true;
    this.access.onstatechange = () => { this.attach(); this.renderPanel(); };
    this.attach();
    this.renderPanel();
  },
  attach() {
    for (const inp of this.access.inputs.values()) inp.onmidimessage = (e) => this.onMessage(e.data, inp.name);
    this.ledState = {};
  },
  inputs() { return this.access ? [...this.access.inputs.values()].filter((i) => i.state === 'connected') : []; },
  outputs() { return this.access ? [...this.access.outputs.values()].filter((o) => o.state === 'connected') : []; },

  /* ---------------- incoming ---------------- */
  onMessage(data, src = '') {
    if (!data || data.length < 2) return;
    const st = data[0] & 0xf0, ch = data[0] & 0x0f, d1 = data[1], d2 = data.length > 2 ? data[2] : 0;
    if (st !== 0x80 && st !== 0x90 && st !== 0xb0) return;
    const isNote = st !== 0xb0;
    const down = st === 0x90 && d2 > 0;
    // 14-bit LSB merge
    if (!isNote && d1 >= 0x20 && d1 < 0x40 && this.msb[ch + ':' + (d1 - 0x20)] != null) {
      const msbKey = `c:${ch}:${d1 - 0x20}`;
      const b = this.map[msbKey];
      if (!this.learning && b && (b.t === 'knob' || b.t === 'fader')) this.applyValue(b, (this.msb[ch + ':' + (d1 - 0x20)] * 128 + d2) / 16383);
      return;
    }
    if (!isNote && d1 < 0x20) this.msb[ch + ':' + d1] = d2;
    const key = `${isNote ? 'n' : 'c'}:${ch}:${d1}`;
    if (this.learning && this.armed) { if (isNote ? down : true) this.learn(key, isNote, d2); return; }
    const b = this.map[key];
    this.pushLog(data, b);
    if (!b || !Engine.ctx) return;
    switch (b.t) {
      case 'btn': {
        const on = isNote ? down : d2 > 63;
        const el = b.d == null ? UI.g[b.act] : UI.els[b.d][b.act];
        el?.classList.toggle('down', on);
        if (on) UI.haptic(b.act.startsWith('pad') ? 18 : 10);
        C.press(b.act, b.d, on);
        break;
      }
      case 'knob': case 'fader': this.applyValue(b, d2 / 127); break;
      case 'browse': { const v = d2 > 63 ? d2 - 128 : d2; if (v) UI.browse(v > 0 ? 1 : -1); break; }
      case 'jogtouch': jogTouchSet(b.d, isNote ? down : d2 > 63); break;
      case 'jog': {
        const delta = d2 - 64;
        if (!delta) break;
        const da = (delta / JOG_TICKS_PER_REV) * Math.PI * 2;
        UI.jogAngle[b.d] += da;
        let mode = b.mode;
        if (mode === 'scratch' && !UI.jogTouch[b.d]) mode = 'bend';
        if (C.sh(b.d)) mode = 'search';
        const now = performance.now(), dt = Math.max(4, now - (this['jt' + b.d] || 0)); this['jt' + b.d] = now;
        jogApply(b.d, mode, da, Math.min(dt, 40));
        break;
      }
      case 'fxch': if (isNote ? down : d2 > 63) { Engine.fx.target = b.v === 'm' ? 'master' : b.v; Engine.updateFx(); } break;
    }
  },
  applyValue(b, v) {
    if (b.inv) v = 1 - v;
    if (b.t === 'knob') UI.setKnob(b.key, v); else UI.setFader(b.key, v);
  },

  /* ---------------- learn ---------------- */
  toggleLearn(on = !this.learning) {
    this.learning = on;
    this.disarm();
    document.body.classList.toggle('midi-learn', on);
    if (on && !this.enabled) this.enable();
    this.renderPanel();
  },
  arm(target) {
    this.disarm();
    this.armed = target;
    target.el.classList.add('midi-armed');
    this.renderPanel();
  },
  disarm() { if (this.armed) this.armed.el.classList.remove('midi-armed'); this.armed = null; },
  armFromEvent(e) {
    const el = e.target.closest('[data-btn],[data-knob],[data-fader],[data-jog],.sw3 span');
    if (!el) return false;
    const d = el.dataset.deck === '' || el.dataset.deck == null ? null : +el.dataset.deck;
    let t;
    if (el.dataset.btn) t = { kind: 'btn', act: el.dataset.btn, d, name: `${el.dataset.btn}${d != null ? ' (deck ' + (d + 1) + ')' : ''}` };
    else if (el.dataset.knob) t = el.dataset.knob === 'browse' ? { kind: 'browse', name: 'browse' } : { kind: 'knob', key: el.dataset.knob + el.dataset.deck, name: el.dataset.knob + (d != null ? ' (deck ' + (d + 1) + ')' : '') };
    else if (el.dataset.fader) t = { kind: 'fader', key: el.dataset.fader + el.dataset.deck, name: el.dataset.fader + (d != null ? ' (deck ' + (d + 1) + ')' : '') };
    else if (el.dataset.jog != null) {
      const r = el.getBoundingClientRect();
      const rad = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / (r.width / 2);
      const jd = +el.dataset.jog;
      t = { kind: 'jog', d: jd, mode: rad < 0.74 ? 'scratch' : 'bend', name: `jog ${rad < 0.74 ? 'top' : 'ring'} (deck ${jd + 1}) — press = touch, turn = rotation` };
    } else t = { kind: 'fxch', v: el.dataset.fx === 'm' ? 'm' : +el.dataset.fx, name: 'Beat FX channel ' + el.textContent };
    t.el = el;
    this.arm(t);
    return true;
  },
  learn(key, isNote, val) {
    const a = this.armed;
    let b;
    switch (a.kind) {
      case 'btn': b = { t: 'btn', act: a.act, d: a.d }; break;
      case 'knob': b = { t: 'knob', key: a.key }; break;
      case 'fader': b = { t: 'fader', key: a.key, inv: a.key.startsWith('tempo') }; break;
      case 'browse': b = isNote ? { t: 'btn', act: 'browse', d: null } : { t: 'browse' }; break;
      case 'jog': b = isNote ? { t: 'jogtouch', d: a.d } : { t: 'jog', d: a.d, mode: a.mode }; break;
      case 'fxch': b = { t: 'fxch', v: a.v }; break;
    }
    // a control can only have one binding per message; remove older bindings of the same target for non-jog kinds
    if (a.kind !== 'jog') for (const k in this.map) if (JSON.stringify(this.map[k]) === JSON.stringify(b)) delete this.map[k];
    this.map[key] = b;
    this.saveMap();
    UI.toast(`Mapped ${a.name} → ${key.replace(/^n/, 'NOTE').replace(/^c/, 'CC')}`);
    if (a.kind === 'jog' && !isNote) { this.renderPanel(); return; } // keep armed so touch can be learned too
    this.disarm();
    this.renderPanel();
  },
  clearArmed() {
    const a = this.armed; if (!a) return;
    let n = 0;
    for (const k in this.map) {
      const b = this.map[k];
      const hit = (a.kind === 'btn' && b.t === 'btn' && b.act === a.act && b.d === a.d) ||
        ((a.kind === 'knob' || a.kind === 'fader') && b.key === a.key) ||
        (a.kind === 'browse' && (b.t === 'browse' || (b.t === 'btn' && b.act === 'browse'))) ||
        (a.kind === 'jog' && (b.t === 'jog' || b.t === 'jogtouch') && b.d === a.d) ||
        (a.kind === 'fxch' && b.t === 'fxch' && b.v === a.v);
      if (hit) { delete this.map[k]; n++; }
    }
    this.saveMap(); UI.toast(`Removed ${n} binding${n === 1 ? '' : 's'}`); this.disarm(); this.renderPanel();
  },

  /* ---------------- LED feedback ---------------- */
  updateLeds() {
    if (!this.enabled || !this.outputs().length) return;
    const now = performance.now();
    if (now - this.lastLed < 60) return;
    this.lastLed = now;
    const blink = now % 1000 < 500;
    const outs = this.outputs();
    const inNames = this.inputs().map((i) => i.name);
    const targets = outs.filter((o) => inNames.includes(o.name));
    const send = targets.length ? targets : outs;
    for (const key in this.map) {
      if (key[0] !== 'n') continue;
      const b = this.map[key];
      if (b.t !== 'btn') continue;
      const el = b.d == null ? UI.g[b.act] : UI.els[b.d]?.[b.act];
      if (!el) continue;
      const lit = el.classList.contains('on') || (el.classList.contains('blink') && blink) || (el.classList.contains('pad') && el.classList.contains('dim'));
      const v = lit ? 0x7f : 0x00;
      if (this.ledState[key] === v) continue;
      this.ledState[key] = v;
      const [, ch, n] = key.split(':');
      for (const o of send) { try { o.send([0x90 | +ch, +n, v]); } catch (e) {} }
    }
  },

  /* ---------------- panel ---------------- */
  pushLog(data, b) {
    const hex = [...data].slice(0, 3).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const what = !b ? '—' : b.t === 'btn' ? b.act + (b.d != null ? ' ' + (b.d + 1) : '') : b.t === 'jog' ? `jog ${b.d + 1} ${b.mode}` : b.t === 'jogtouch' ? `jog ${b.d + 1} touch` : b.key || b.t;
    this.log.unshift(`${hex}  ${what}`);
    if (this.log.length > 8) this.log.length = 8;
    clearTimeout(this._lt); this._lt = setTimeout(() => this.renderLog(), 30);
  },
  renderLog() { const l = $('#midiLog'); if (l) l.textContent = this.log.join('\n') || 'No MIDI messages yet'; },
  bindPanel() {
    $('#midiBtn').addEventListener('click', () => { $('#midiPanel').hidden = !$('#midiPanel').hidden; if (!$('#midiPanel').hidden && !this.enabled) this.enable(); });
    $('#midiClose').addEventListener('click', () => { $('#midiPanel').hidden = true; this.toggleLearn(false); });
    $('#midiEnable').addEventListener('click', () => this.enable());
    $('#midiLearn').addEventListener('click', () => this.toggleLearn());
    $('#midiClear').addEventListener('click', () => this.clearArmed());
    $('#midiReset').addEventListener('click', () => { this.map = buildDefaultMidiMap(); this.saveMap(); this.ledState = {}; UI.toast('MIDI map reset to DDJ-FLX4 defaults'); });
    $('#midiExport').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(this.map, null, 1)], { type: 'application/json' }));
      a.download = 'flxw-midi-map.json'; a.click();
    });
    $('#midiImportFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try { const m = JSON.parse(await f.text()); if (typeof m !== 'object') throw 0; this.map = m; this.saveMap(); this.ledState = {}; UI.toast('MIDI map imported'); }
      catch (err) { UI.toast('That file is not a MIDI map'); }
    });
    // learn mode: clicking a control arms it instead of operating it
    document.addEventListener('pointerdown', (e) => {
      if (!this.learning || !e.target.closest('#rig')) return;
      if (this.armFromEvent(e)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    for (const t of ['pointerup', 'dblclick', 'wheel']) document.addEventListener(t, (e) => { if (this.learning && e.target.closest?.('#rig')) e.stopPropagation(); }, { capture: true, passive: true });
  },
  renderPanel() {
    const ins = this.inputs();
    const dot = $('#midiBtn');
    dot.classList.toggle('on', ins.length > 0);
    setText(dot, ins.length ? `MIDI ●` : 'MIDI');
    const s = $('#midiStatus');
    if (!s) return;
    s.textContent = !navigator.requestMIDIAccess ? 'Web MIDI not supported in this browser (use Chrome / Edge).'
      : !this.enabled ? 'MIDI is off.'
        : ins.length ? 'Connected: ' + ins.map((i) => i.name).join(', ') : 'No MIDI devices found — plug in your controller.';
    $('#midiEnable').hidden = this.enabled;
    $('#midiLearn').classList.toggle('on', this.learning);
    $('#midiLearn').textContent = this.learning ? 'LEARN: ON' : 'LEARN';
    $('#midiArmed').textContent = this.learning
      ? (this.armed ? `Waiting for MIDI for: ${this.armed.name}` : 'Click a control on the controller, then move the hardware control.')
      : '';
    $('#midiClear').hidden = !this.armed;
    this.renderLog();
  },
};
