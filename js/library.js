'use strict';
/* =====================================================================
   MUSIC LIBRARY
   - Built-in original demo songs (rendered on demand)
   - "My Music": imported audio files, saved in IndexedDB so they are
     still there next time (with BPM, beat grid, hot cues & memory cues)
   - Per-channel SONG PICKER: search, filter, load straight to a deck,
     open a file or a whole folder for that deck
   ===================================================================== */
const AUDIO_RE = /\.(mp3|wav|ogg|oga|m4a|aac|flac|aif|aiff|opus|webm)$/i;
const idle = () => new Promise((r) => setTimeout(r, 0));

const Lib = {
  db: null,

  async init() {
    this.db = await new Promise((res) => {
      if (!window.indexedDB) return res(null);
      try {
        const r = indexedDB.open('flxw', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    try { navigator.storage?.persist?.(); } catch (e) {}
    setInterval(() => this.saveCues(), 4000);
  },
  getAll() {
    return new Promise((res) => {
      if (!this.db) return res([]);
      try {
        const r = this.db.transaction('songs').objectStore('songs').getAll();
        r.onsuccess = () => res(r.result || []); r.onerror = () => res([]);
      } catch (e) { res([]); }
    });
  },
  write(fn) {
    return new Promise((res) => {
      if (!this.db) return res(false);
      try {
        const tx = this.db.transaction('songs', 'readwrite');
        fn(tx.objectStore('songs'));
        tx.oncomplete = () => res(true); tx.onerror = () => res(false); tx.onabort = () => res(false);
      } catch (e) { res(false); }
    });
  },
  record(t) {
    return { id: t.id, title: t.title, artist: t.artist, bpm: t.bpm, grid: t.grid, duration: t.duration, key: t.key || '',
      hot: t.hot || null, mem: t.mem || null, cue: t.cue ?? null, size: t.size, added: t.added, blob: t.blob };
  },
  save(t) { return t.kind === 'file' ? this.write((s) => s.put(this.record(t))) : Promise.resolve(false); },
  saveCues() {
    for (const D of Engine.decks || []) {
      const t = D?.track;
      if (!t || t.kind !== 'file') continue;
      const sig = JSON.stringify([t.hot, t.mem, t.cue]);
      if (sig !== t._sig) { t._sig = sig; this.save(t); }
    }
  },
  onDeck(t) { return (Engine.decks || []).some((D) => D?.track === t); },

  // decode / render a song so it can go on a deck
  ensureReady(t) {
    if (t.status === 'ready' && t.buffer) return Promise.resolve(true);
    if (t._p) return t._p;
    t._p = (async () => {
      try {
        const sr = Engine.ctx.sampleRate;
        if (t.kind === 'demo') {
          t.status = 'rendering…'; refreshLists();
          const buf = await Synth.renderTrack(t.def, sr);
          Object.assign(t, { buffer: buf, an: Synth.analyze(buf, { bpm: t.def.bpm, grid: 0 }), grid: 0, duration: buf.duration });
        } else {
          t.status = t.bpm ? 'loading…' : 'analysing…'; refreshLists();
          const buf = await Engine.ctx.decodeAudioData(await t.blob.arrayBuffer());
          await idle();
          const an = Synth.analyze(buf, t.bpm ? { bpm: t.bpm, grid: t.grid } : null);
          Object.assign(t, { buffer: buf, an, bpm: an.bpm, grid: an.grid, duration: buf.duration });
        }
        t.status = 'ready';
        return true;
      } catch (e) {
        console.warn('Could not load', t.title, e);
        t.status = 'unsupported file';
        return false;
      } finally { t._p = null; refreshLists(); }
    })();
    return t._p;
  },
  // free decoded audio of imported songs that are not on a deck (they can be 100 MB+ each)
  release(t) {
    if (!t || t.kind !== 'file' || this.onDeck(t) || t._p) return;
    t.buffer = null; t.an = null;
    if (t.status === 'ready') t.status = 'idle';
  },

  async remove(t) {
    if (this.onDeck(t)) { UI.toast('Eject it from the deck first (load another song)'); return; }
    UI.tracks.splice(UI.tracks.indexOf(t), 1);
    UI.sel = clamp(UI.sel, 0, Math.max(0, UI.tracks.length - 1));
    await this.write((s) => s.delete(t.id));
    refreshLists();
  },
};

function parseName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: 'My Music', title: base };
}

function refreshLists() {
  clearTimeout(refreshLists._t);
  refreshLists._t = setTimeout(() => { UI.renderLib(); Picker.render(); }, 16);
}

/* ---------------- importing ---------------- */
async function addFiles(files, deck = null) {
  if (!Engine.ctx) return;
  files = [...files].filter((f) => (f.type || '').startsWith('audio') || AUDIO_RE.test(f.name));
  if (!files.length) { UI.toast('No audio files found'); return; }
  const added = [];
  for (const f of files) {
    const dup = UI.tracks.find((t) => t.kind === 'file' && t.size === f.size && t.fname === f.name);
    if (dup) { added.push(dup); continue; }
    const { title, artist } = parseName(f.name);
    const t = { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), kind: 'file', blob: f, fname: f.name, size: f.size,
      title, artist, bpm: 0, status: 'queued', added: Date.now() };
    UI.tracks.push(t); added.push(t);
  }
  UI.sel = UI.tracks.indexOf(added[0]);
  refreshLists();
  UI.toast(files.length === 1 ? `Added “${added[0].title}”` : `Adding ${files.length} songs…`);
  let first = true;
  for (const t of added) {
    if (t.status === 'queued' || t.status === 'idle' && !t.bpm) {
      const ok = await Lib.ensureReady(t);
      if (ok) await Lib.save(t);
    }
    if (first && deck != null && t.status !== 'unsupported file') {
      const D = Engine.decks[deck];
      if (onAir(deck)) UI.toast(`Deck ${deck + 1} is on air — song added to the library`);
      else await UI.loadDeck(deck, t);
    }
    first = false;
    Lib.release(t);
  }
}

function onAir(d) {
  const D = Engine.decks[d];
  const xf = Engine.xfPos ?? 0.5;
  return D.playing && D.k.fader > 0.05 && (d === 0 ? xf < 0.95 : xf > 0.05);
}

async function renderDemos() {
  const demos = Synth.TRACKS.map((def) => ({ id: def.id, kind: 'demo', def, title: def.title, artist: def.artist, key: def.key, bpm: def.bpm, grid: 0,
    duration: (def.bars * 4 * 60) / def.bpm + 1.5, status: 'idle' }));
  UI.tracks.unshift(...demos);
  await Lib.init();
  const saved = (await Lib.getAll()).sort((a, b) => (a.added || 0) - (b.added || 0));
  for (const r of saved) {
    if (!r.blob) continue;
    UI.tracks.push({ ...r, kind: 'file', fname: r.blob.name, status: 'idle', _sig: JSON.stringify([r.hot, r.mem, r.cue]) });
  }
  refreshLists();
  Engine.samples = await Synth.renderSamples(Engine.ctx.sampleRate);
  UI.padLabels(0); UI.padLabels(1);
  if (!Engine.decks[0].track) await UI.loadDeck(0, demos[0]);
  if (!Engine.decks[1].track) await UI.loadDeck(1, demos[1]);
}

/* ---------------- per-channel song picker ---------------- */
const Picker = {
  deck: null, q: '', filter: 'all', sel: 0, rows: [],

  init() {
    const el = $('#picker');
    $('#pkClose').addEventListener('click', () => this.close());
    $('#pkSearch').addEventListener('input', (e) => { this.q = e.target.value.toLowerCase(); this.sel = 0; this.render(); });
    $('#pkSearch').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.sel = clamp(this.sel + (e.key === 'ArrowDown' ? 1 : -1), 0, this.rows.length - 1); this.render(true); }
      else if (e.key === 'Enter') { e.preventDefault(); const t = this.rows[this.sel]; if (t) this.pick(t); }
      else if (e.key === 'Escape') this.close();
      e.stopPropagation();
    });
    $$('#pkTabs button').forEach((b) => b.addEventListener('click', () => { this.filter = b.dataset.f; this.sel = 0; this.render(); }));
    $('#pkFile').addEventListener('change', (e) => { const d = this.deck; addFiles([...e.target.files], d); e.target.value = ''; this.close(); });
    $('#pkSpotify').addEventListener('click', () => { this.filter = 'spotify'; this.render(); });
    $('#pkFolder').addEventListener('change', (e) => { addFiles([...e.target.files], null); e.target.value = ''; this.filter = 'mine'; this.render(); });
    $('#pkList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const t = UI.tracks.find((x) => x.id === row.dataset.id);
      if (!t) return;
      if (e.target.closest('.pk-del')) { Lib.remove(t); return; }
      this.pick(t);
    });
    $$('[data-songs]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); const d = +b.dataset.songs; this.deck === d && !el.hidden ? this.close() : this.open(d); }));
    $$('.dpanel .tinfo').forEach((ti, d) => { ti.style.cursor = 'pointer'; ti.title = 'Choose a song for this channel'; ti.addEventListener('click', () => this.open(d)); });
    document.addEventListener('pointerdown', (e) => {
      if (!el.hidden && !e.target.closest('#picker,[data-songs],.dpanel .tinfo')) this.close();
    });
    window.addEventListener('resize', () => { if (!el.hidden) this.place(); });
  },
  open(d) {
    if (!Engine.ctx) { UI.toast('Press POWER ON first'); return; }
    this.deck = d; this.sel = 0;
    const el = $('#picker');
    el.hidden = false;
    $('#pkDeck').textContent = d + 1;
    $('#pkDeck').parentElement.className = 'pk-title d' + d;
    this.place();
    this.render();
    $('#pkSearch').focus({ preventScroll: true });
    $('#pkSearch').select();
  },
  close() { $('#picker').hidden = true; this.deck = null; },
  place() {
    const el = $('#picker'), p = $('#dp' + this.deck).getBoundingClientRect();
    const w = Math.min(460, window.innerWidth - 16);
    el.style.width = w + 'px';
    el.style.top = Math.round(p.bottom + 6) + 'px';
    el.style.left = Math.round(clamp(this.deck === 0 ? p.left : p.right - w, 8, window.innerWidth - w - 8)) + 'px';
  },
  pick(t) {
    const d = this.deck;
    if (d == null) return;
    if (t.status === 'unsupported file') { UI.toast('This file cannot be played by your browser'); return; }
    if (onAir(d) && Engine.decks[d].track !== t) { UI.toast(`Deck ${d + 1} is on air — pause it or close its fader first`); return; }
    UI.sel = UI.tracks.indexOf(t);
    this.close();
    UI.loadDeck(d, t);
  },
  render(scroll) {
    const el = $('#picker');
    if (!el || el.hidden) return;
    $$('#pkTabs button').forEach((b) => b.classList.toggle('on', b.dataset.f === this.filter));
    $('#pkSearch').placeholder = this.filter === 'spotify' ? 'Search Spotify playlists or songs…' : 'Search title, artist, BPM or key…';
    if (this.filter === 'spotify') { this.rows = []; Spotify.render(); return; }
    const q = this.q;
    this.rows = UI.tracks.filter((t) =>
      (this.filter === 'all' || (this.filter === 'demo' ? t.kind === 'demo' : t.kind === 'file')) &&
      (!q || (t.title + ' ' + t.artist + ' ' + (t.key || '') + ' ' + (t.bpm ? Math.round(t.bpm) : '')).toLowerCase().includes(q)));
    this.sel = clamp(this.sel, 0, Math.max(0, this.rows.length - 1));
    const mine = UI.tracks.filter((t) => t.kind === 'file').length;
    $('#pkCount').textContent = `${UI.tracks.length} songs · ${mine} in My Music`;
    const list = $('#pkList');
    if (!this.rows.length) {
      list.innerHTML = `<div class="pk-empty">${this.filter === 'mine' && !mine ? 'No songs yet — use <b>Open file</b> or <b>Add folder</b> below, or drop audio files anywhere on the page.' : 'No songs match.'}</div>`;
      return;
    }
    list.innerHTML = this.rows.map((t, i) => {
      const on = Engine.decks.map((D, d) => (D.track === t ? `<i class="pk-on d${d}">${d + 1}</i>` : '')).join('');
      const busy = !['ready', 'idle'].includes(t.status);
      const sub = busy ? t.status : t.artist;
      return `<div class="pk-row ${i === this.sel ? 'sel' : ''} ${busy ? 'busy' : ''}" data-id="${t.id}">
        <span class="pk-ic">${t.kind === 'demo' ? '&#9835;' : '&#9834;'}</span>
        <span class="pk-t"><b>${esc(t.title)}</b><small>${esc(sub)}</small></span>
        <span class="pk-tags">${on}</span>
        <span class="pk-bpm">${t.bpm ? t.bpm.toFixed(t.bpm % 1 ? 2 : 0) : '—'}</span>
        <span class="pk-key">${t.key || ''}</span>
        <span class="pk-len">${t.duration ? fmt(t.duration, false) : ''}</span>
        ${t.kind === 'file' ? '<button class="pk-del" title="Remove from My Music">&times;</button>' : '<span></span>'}
      </div>`;
    }).join('');
    if (scroll) $('.pk-row.sel', list)?.scrollIntoView({ block: 'nearest' });
  },
};
