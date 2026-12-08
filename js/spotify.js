/* ============================================================
   Spotify playlist import
   - Signs in with Spotify (OAuth PKCE, in a popup) using the
     user's own Spotify developer app Client ID.
   - Lists the user's playlists and Liked Songs.
   - Matches each song to files in My Music. Matched songs load
     onto a deck; missing ones can be looked up in a store.
   Spotify audio itself is DRM-protected and can't be played
   through the decks, so only song names are imported.
   ============================================================ */
const Spotify = {
  KEY_CLIENT: 'flxw-spotify-client',
  KEY_TOKEN: 'flxw-spotify-token',
  SCOPES: 'playlist-read-private playlist-read-collaborative user-library-read',
  view: 'playlists', playlists: null, pl: null, items: null, busy: '', err: '',

  get clientId() { try { return localStorage.getItem(this.KEY_CLIENT) || ''; } catch { return ''; } },
  set clientId(v) { try { v ? localStorage.setItem(this.KEY_CLIENT, v) : localStorage.removeItem(this.KEY_CLIENT); } catch {} },
  get token() { try { return JSON.parse(localStorage.getItem(this.KEY_TOKEN) || 'null'); } catch { return null; } },
  set token(v) { try { v ? localStorage.setItem(this.KEY_TOKEN, JSON.stringify(v)) : localStorage.removeItem(this.KEY_TOKEN); } catch {} },

  redirectUri() {
    let origin = location.origin;
    if (location.hostname === 'localhost') origin = origin.replace('localhost', '127.0.0.1');
    return origin + location.pathname.replace(/index\.html$/, '');
  },

  init() {
    // popup finished: the page loaded in the popup posts the code back here
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'spotify-auth') return;
      this.finishAuth(e.data.query);
    });
    // fallback: sign-in happened in this window (popup was blocked)
    const q = new URLSearchParams(location.search);
    if (q.has('code') || q.has('error')) {
      const query = location.search;
      history.replaceState(null, '', location.pathname);
      this.finishAuth(query);
    }
    $('#pkList').addEventListener('click', (e) => this.onClick(e));
    $('#pkList').addEventListener('submit', (e) => this.onClick(e));
  },

  /* ---------- OAuth PKCE ---------- */
  async connect() {
    const id = this.clientId;
    if (!id) return;
    const verifier = rand64(64);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const state = rand64(16);
    sessionStorage.setItem('flxw-sp-pkce', JSON.stringify({ verifier, state }));
    try { localStorage.setItem('flxw-sp-pkce', JSON.stringify({ verifier, state })); } catch {}
    const url = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
      client_id: id, response_type: 'code', redirect_uri: this.redirectUri(), scope: this.SCOPES,
      code_challenge_method: 'S256', code_challenge: challenge, state,
    });
    const w = 480, h = 720;
    const pop = window.open(url, 'spotify-auth', `width=${w},height=${h},left=${(screen.width - w) / 2},top=${(screen.height - h) / 2}`);
    if (!pop) location.href = url; // popup blocked → full-page sign-in
    this.busy = 'Waiting for Spotify sign-in…'; this.render();
  },

  async finishAuth(query) {
    const q = new URLSearchParams(query);
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('flxw-sp-pkce') || localStorage.getItem('flxw-sp-pkce') || 'null'); } catch {}
    try { localStorage.removeItem('flxw-sp-pkce'); } catch {}
    sessionStorage.removeItem('flxw-sp-pkce');
    this.busy = '';
    if (q.get('error')) { this.err = q.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Spotify said: ' + q.get('error'); this.render(); return; }
    if (!saved || saved.state !== q.get('state')) { this.err = 'Sign-in could not be verified. Try again.'; this.render(); return; }
    try {
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: this.clientId, grant_type: 'authorization_code', code: q.get('code'),
          redirect_uri: this.redirectUri(), code_verifier: saved.verifier }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error_description || j.error || r.status);
      this.saveToken(j);
      this.err = ''; this.view = 'playlists'; this.playlists = null;
      UI.toast('Spotify connected');
      this.render();
    } catch (e) { this.err = 'Sign-in failed: ' + e.message; this.render(); }
  },

  saveToken(j) {
    const old = this.token || {};
    this.token = { access: j.access_token, refresh: j.refresh_token || old.refresh, exp: Date.now() + (j.expires_in - 60) * 1000 };
  },

  async accessToken() {
    const t = this.token;
    if (!t) return null;
    if (Date.now() < t.exp) return t.access;
    if (!t.refresh) { this.token = null; return null; }
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: this.clientId }),
    });
    if (!r.ok) { this.token = null; return null; }
    this.saveToken(await r.json());
    return this.token.access;
  },

  async api(path) {
    const tok = await this.accessToken();
    if (!tok) { this.render(); throw new Error('Not signed in'); }
    const r = await fetch(path.startsWith('http') ? path : 'https://api.spotify.com/v1' + path, { headers: { Authorization: 'Bearer ' + tok } });
    if (r.status === 401) { this.token = null; this.render(); throw new Error('Spotify session ended. Connect again.'); }
    if (!r.ok) { const e = new Error((await r.json().catch(() => ({}))).error?.message || 'HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  },

  async allPages(path, max = 2000) {
    const out = [];
    let next = path;
    while (next && out.length < max) {
      const j = await this.api(next);
      out.push(...(j.items || []));
      next = j.next;
    }
    return out;
  },

  disconnect() { this.token = null; this.playlists = null; this.pl = null; this.items = null; this.view = 'playlists'; this.render(); },

  /* ---------- data ---------- */
  async loadPlaylists() {
    this.busy = 'Loading your playlists…'; this.err = ''; this.render();
    try {
      const pls = await this.allPages('/me/playlists?limit=50');
      this.playlists = [{ id: 'liked', name: 'Liked Songs', owner: 'You', total: null }]
        .concat(pls.filter(Boolean).map((p) => ({ id: p.id, name: p.name, owner: p.owner?.display_name || '', total: (p.items || p.tracks)?.total ?? null })));
    } catch (e) { this.err = e.message; }
    this.busy = ''; this.render();
  },

  async openPlaylist(id) {
    this.pl = this.playlists.find((p) => p.id === id);
    this.view = 'tracks'; this.items = null; this.busy = `Loading “${this.pl.name}”…`; this.err = ''; this.render();
    try {
      let raw;
      if (id === 'liked') raw = await this.allPages('/me/tracks?limit=50');
      else {
        try { raw = await this.allPages(`/playlists/${id}/items?limit=50`); }
        catch (e) { if (e.status === 404 || e.status === 400) raw = await this.allPages(`/playlists/${id}/tracks?limit=50`); else throw e; }
      }
      this.items = raw.map((it) => it.item || it.track).filter((t) => t && t.type !== 'episode' && t.name)
        .map((t) => ({ title: t.name, artists: (t.artists || []).map((a) => a.name), ms: t.duration_ms }));
    } catch (e) { this.err = e.status === 403 ? 'Spotify only lets this app read playlists you own or follow. ' + e.message : e.message; this.view = 'playlists'; }
    this.busy = ''; this.render();
  },

  match(s) {
    const files = UI.tracks.filter((t) => t.kind === 'file');
    const st = norm(s.title), sa = s.artists.map(norm).filter(Boolean);
    let best = null, bestScore = 0;
    for (const f of files) {
      const ft = norm(f.title), hay = norm(f.title + ' ' + f.artist + ' ' + (f.fname || ''));
      let sc = 0;
      if (ft === st) sc += 3; else if (st.length > 2 && (hay.includes(st) || (ft.length > 3 && st.includes(ft)))) sc += 2;
      if (!sc) continue;
      if (sa.some((a) => hay.includes(a))) sc += 2;
      if (s.ms && f.duration && Math.abs(f.duration - s.ms / 1000) < 4) sc += 1;
      if (sc > bestScore) { bestScore = sc; best = f; }
    }
    return bestScore >= 3 ? best : null;
  },

  /* ---------- UI ---------- */
  render() {
    if (Picker.filter !== 'spotify' || $('#picker').hidden) return;
    const list = $('#pkList');
    const q = Picker.q;
    const msg = (html) => `<div class="pk-empty">${html}</div>`;
    const err = this.err ? `<div class="sp-err">${esc(this.err)}</div>` : '';

    if (!this.clientId) {
      list.innerHTML = err + `<form class="sp-setup" data-sp="save">
        <b>Connect your Spotify account</b>
        <ol>
          <li>Open <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> and click <b>Create app</b>.</li>
          <li>Add this Redirect URI: <code>${esc(this.redirectUri())}</code> <button type="button" class="sp-mini" data-sp="copyuri">Copy</button></li>
          <li>Tick <b>Web API</b>, save, then paste the app's <b>Client ID</b> here:</li>
        </ol>
        <div class="sp-line"><input id="spClient" placeholder="Client ID" autocomplete="off" spellcheck="false"><button class="tbtn sp-go" type="submit">SAVE</button></div>
        <small>Spotify audio is copy-protected, so this imports song names only. Songs you have as files in My Music become loadable; the rest are listed so you can get them.</small>
      </form>`;
      return;
    }
    if (!this.token) {
      list.innerHTML = err + msg(this.busy ? esc(this.busy) :
        `<button class="tbtn sp-go" data-sp="connect">&#9679; CONNECT SPOTIFY</button><br><small>Opens Spotify sign-in in a small window.</small><br>
         <button class="sp-mini" data-sp="reset">Change Client ID</button>`);
      return;
    }
    if (this.busy) { list.innerHTML = err + msg(esc(this.busy)); return; }

    if (this.view === 'playlists') {
      if (!this.playlists) { this.loadPlaylists(); return; }
      const rows = this.playlists.filter((p) => !q || p.name.toLowerCase().includes(q));
      list.innerHTML = err + `<div class="sp-bar"><b>Your Spotify playlists</b><button class="sp-mini" data-sp="refresh">Refresh</button><button class="sp-mini" data-sp="logout">Disconnect</button></div>` +
        (rows.length ? rows.map((p) => `<div class="pk-row sp-pl" data-pl="${esc(p.id)}"><span class="pk-ic sp-ic">&#9835;</span>
          <span class="pk-t"><b>${esc(p.name)}</b><small>${esc(p.owner)}</small></span><span></span>
          <span class="pk-len">${p.total != null ? p.total : ''}</span><span></span><span></span><span class="sp-arrow">&rsaquo;</span></div>`).join('')
          : msg('No playlists found.'));
      return;
    }

    // tracks of one playlist
    const items = (this.items || []).map((s) => ({ s, m: this.match(s) }));
    const have = items.filter((x) => x.m).length;
    const rows = items.filter(({ s }) => !q || (s.title + ' ' + s.artists.join(' ')).toLowerCase().includes(q));
    list.innerHTML = err + `<div class="sp-bar"><button class="sp-mini" data-sp="back">&lsaquo; Playlists</button><b>${esc(this.pl.name)}</b>
        <span class="sp-stat">${have} of ${items.length} in My Music</span>
        ${have < items.length ? '<button class="sp-mini" data-sp="copymissing">Copy missing</button>' : ''}</div>` +
      (rows.length ? rows.map(({ s, m }) => {
        const who = s.artists.join(', ');
        const qs = encodeURIComponent(who.split(',')[0] + ' ' + s.title);
        const on = m ? Engine.decks.map((D, d) => (D.track === m ? `<i class="pk-on d${d}">${d + 1}</i>` : '')).join('') : '';
        return m
          ? `<div class="pk-row sp-have" data-id="${m.id}" title="Load your file: ${esc(m.fname || m.title)}"><span class="pk-ic sp-ok">&#10003;</span>
              <span class="pk-t"><b>${esc(s.title)}</b><small>${esc(who)}</small></span><span class="pk-tags">${on}</span>
              <span class="pk-bpm">${m.bpm ? m.bpm.toFixed(m.bpm % 1 ? 2 : 0) : '—'}</span><span class="pk-key">${m.key || ''}</span>
              <span class="pk-len">${(s.ms ? fmt(s.ms / 1000, false) : '')}</span><span></span></div>`
          : `<div class="pk-row sp-miss"><span class="pk-ic">&#9675;</span>
              <span class="pk-t"><b>${esc(s.title)}</b><small>${esc(who)} · not in My Music</small></span>
              <span class="sp-find"><a href="https://www.beatport.com/search?q=${qs}" target="_blank" rel="noopener">Beatport</a><a href="https://bandcamp.com/search?q=${qs}" target="_blank" rel="noopener">Bandcamp</a></span>
              <span></span><span></span><span class="pk-len">${(s.ms ? fmt(s.ms / 1000, false) : '')}</span><span></span></div>`;
      }).join('') : msg(items.length ? 'No songs match.' : 'This playlist is empty.'));
  },

  onClick(e) {
    const b = e.target.closest('[data-sp],[data-pl]');
    if (!b) return;
    if (e.type === 'submit') e.preventDefault();
    if (b.dataset.pl) { this.openPlaylist(b.dataset.pl); return; }
    const act = b.dataset.sp;
    if (e.type === 'click' && act === 'save') return; // handled by submit
    switch (act) {
      case 'save': {
        const v = $('#spClient').value.trim();
        if (!/^[0-9a-f]{32}$/i.test(v)) { this.err = 'That does not look like a Client ID (32 letters and digits).'; this.render(); return; }
        this.clientId = v; this.err = ''; this.render(); break;
      }
      case 'copyuri': navigator.clipboard?.writeText(this.redirectUri()); UI.toast('Redirect URI copied'); break;
      case 'connect': this.err = ''; this.connect(); break;
      case 'reset': this.clientId = ''; this.token = null; this.render(); break;
      case 'logout': this.disconnect(); break;
      case 'refresh': this.playlists = null; this.render(); break;
      case 'back': this.view = 'playlists'; this.items = null; this.render(); break;
      case 'copymissing': {
        const miss = this.items.filter((s) => !this.match(s)).map((s) => `${s.artists.join(', ')} - ${s.title}`);
        navigator.clipboard?.writeText(miss.join('\n'));
        UI.toast(`Copied ${miss.length} missing songs`);
        break;
      }
    }
  },
};

function rand64(n) { const a = crypto.getRandomValues(new Uint8Array(n)); return b64url(a.buffer).slice(0, n); }
function b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function norm(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s*[\(\[][^\)\]]*(feat|ft\.|with|remaster|version|edit|mix)[^\)\]]*[\)\]]/g, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix).*$/g, '')
    .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
}
