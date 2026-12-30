/* Kill Chain Sandbox (formerly FiST Trainer; storage keys and the scenario format keep "fist") — instructor view: terrain, OPs and viewshed, fires, OPFOR editor, banner and panels.
   The Fires Lab, Catherine Lake Creations LLC. Data comes from data/ through load(). */
(async function () {
  // BOOT: completion comes from the builders, never a deadline. Keep the
  // welcome menu usable during loading, but lock the exercise underneath.
  const BOOT = (() => {
    const box = document.getElementById('loading'), log = document.getElementById('bt-log');
    const status = document.getElementById('bt-status'), retry = document.getElementById('bt-retry');
    const welcome = document.getElementById('welcome');
    const steps = { terrain: 'Terrain', imagery: 'Imagery', city: 'City and sight lines',
      roads: 'Street network', friendly: 'Friendly positions', warm: 'First frames' };
    const rows = {}, times = {}, after = [];
    // Defer large model downloads with stand-ins. Aircraft without placeholders
    // still load immediately; large models wait until the ground composite finishes.
    let startModels, settleGround, groundTimer = 0, paintDeadline = 0;
    const mapReady = new Promise(resolve => { startModels = resolve; });
    const groundSettled = new Promise(resolve => { settleGround = resolve; });
    const modelsReady = mapReady.then(() => groundSettled);
    function groundDone() {
      clearTimeout(groundTimer);
      if (!('ground' in times)) times.ground = Math.round(performance.now());
      settleGround();
    }
    let finished = false, failed = false, slow = false, frames = 0, smooth = 0;
    const locked = [...document.body.children].filter(el =>
      el !== box && el !== welcome && el.tagName !== 'SCRIPT' && !el.inert);
    for (const el of locked) el.inert = true;
    // Let form controls receive keys, then stop the window shortcuts below.
    const blockShortcut = e => e.stopImmediatePropagation();
    addEventListener('keydown', blockShortcut);
    retry.addEventListener('click', () => location.reload());
    log.replaceChildren();
    for (const [key, label] of Object.entries(steps)) {
      const row = document.createElement('div'), state = document.createElement('b');
      row.append('> ' + label.toUpperCase(), state); log.append(row); rows[key] = state;
    }
    function progress() {
      const waiting = Object.keys(steps).filter(k => !(k in times));
      for (const k of waiting) {
        const next = k === waiting[0];
        rows[k].className = next ? 'bt-cur' : '';
        rows[k].textContent = next ? '' : '—';
      }
      if (!waiting.length) { status.textContent = '> READY'; return; }
      const pending = steps[waiting[0]].toLowerCase();
      status.textContent = slow ? `Still waiting for ${pending}. You can keep waiting or retry if your connection dropped.`
        : `Preparing ${pending}…`;
    }
    progress();
    const notice = setTimeout(() => {
      slow = true; progress(); retry.hidden = false;
    }, 15000);
    function mark(k) {
      if (finished || failed || k in times) return;
      times[k] = Math.round(performance.now());
      rows[k].className = 'ok'; rows[k].textContent = 'OK'; progress();
      if ((k === 'city' && 'roads' in times) || (k === 'roads' && 'city' in times)) {
        startModels();
        if (!('ground' in times)) groundTimer = setTimeout(groundDone, 2500);
      }
    }
    function fail(message, key) {
      if (finished || failed) return;
      failed = true; clearTimeout(notice);
      for (const row of Object.values(rows)) if (row.classList.contains('bt-cur')) {
        row.className = ''; row.textContent = '—';
      }
      if (key) { rows[key].className = 'failed'; rows[key].textContent = 'FAILED'; }
      box.classList.add('failed'); welcome.inert = true;
      status.textContent = message;
      retry.hidden = false; retry.focus();
    }
    return {
      done: mark, times, mapReady, modelsReady, groundDone,
      // Only cover an in-progress local decode, never wait for the optional
      // download. The cap can skip paint, never the map or first renders.
      decodingGround(active) { paintDeadline = active ? performance.now() + 1500 : 0; },
      after(f) { if (finished) f(); else after.push(f); },
      frame(ms) {
        if (finished || failed || document.hidden || !('city' in times) || !('roads' in times) || !('friendly' in times)) return;
        if (renderer.getContext().isContextLost()) return fail('Graphics were interrupted during startup. Retry loading.', 'warm');
        if (performance.now() < paintDeadline) { smooth = frames = 0; return; }
        // Prefer four stable frames, but don't strand a slow GPU forever.
        // Even the fallback requires twelve real renders after setup.
        smooth = ms < 70 ? smooth + 1 : 0;
        if (++frames < 12 && smooth < 4) return;
        mark('warm'); finished = true; clearTimeout(notice);
        times.shown = Math.round(performance.now()); retry.hidden = true;
        removeEventListener('keydown', blockShortcut);
        for (const el of locked) el.inert = false;
        box.classList.add('out'); setTimeout(() => { box.hidden = true; }, 600);
        for (const f of after) f();
      },
      fail,
      error(key, err) {
        console.error('Startup failed:', key, err);
        fail(`${steps[key]} could not load. Check your connection and retry.`, key);
      }
    };
  })();
  window.__boot = BOOT;
  // ---- data: every file the page needs comes through load(), so the loading method can change in one place
  //      (fetch today; script-wrapped files if the page must run from file:// or a USB stick later)
  const DATA_DIR = 'data/';
  async function load(name, as) {
    // no-cache: always ask the server whether the file changed (a 304 if not), so a rebuilt city.json or ops.json is never
    // stuck behind an old cached copy. A hard refresh does not reach these, because they are fetched after the page loads
    // (2026-11-16: a stale pre-simplification city.json put the Beach camera on the ground).
    const r = await fetch(DATA_DIR + name, { cache: 'no-cache' });
    if (!r.ok) throw new Error(name + ' (' + r.status + ')');
    return as === 'json' ? r.json() : as === 'blob' ? r.blob() : r.arrayBuffer();
  }
  let [demJ, SKETCH, PHOTO] = await Promise.all([
    load('dem.json', 'json').catch(e => { BOOT.error('terrain', e); throw e; }),
    load('ops.json', 'json').catch(e => { BOOT.error('friendly', e); throw e; }),
    load('photo.jpg', 'blob').catch(e => { BOOT.error('imagery', e); throw e; })
  ]);
  // Friendly positions ride with the scenario (Lee, 2026-11-15): the working scenario's list when it has one, else
  // data/ops.json. Each: { name, note, e, n, h, kind, look } — kind 'camera' is a fixed pan/zoom camera instead of an
  // observer; look (optional) is the direction the view starts in, mils grid (else the centre of the battlespace).
  const OPS_KEY = 'fist-trainer-ops-v1';
  const STORE = { opfor: 'fist-trainer-opfor-v2', units: 'fist-trainer-units-v1', lps: 'fist-trainer-lps-v1', name: 'fist-trainer-scenario-name-v1' };
  const validOps = a => Array.isArray(a) && a.every(o => o && typeof o.name === 'string' && isFinite(o.e) && isFinite(o.n));
  const validLP = l => l && typeof l.fam === 'string' && Number.isFinite(l.e) && Number.isFinite(l.n)
    && (l.name == null || typeof l.name === 'string');
  const validLPs = a => Array.isArray(a) && a.every(validLP);
  let setOps = () => {};                // replaced once the OP list and viewshed menu exist
  // A browser with nothing saved yet starts on Amphibious Assault, 10 Nov. A saved scenario stays: it lives in
  // localStorage and is restored on later visits. Joining never writes localStorage.
  const DEFAULT_SCENARIO = 'scenarios/amphibious-assault-10-nov.json';
  {
    const q = new URLSearchParams(location.search);
    const joining = q.get('role') === 'student' || q.has('join');
    let saved = false;
    try { saved = !!localStorage.getItem(STORE.opfor); } catch (e) {}
    if (!joining && !saved) {
      try {
        const s = await load(DEFAULT_SCENARIO, 'json');
        if (s && s.format === 'fist-scenario' && s.opfor && Array.isArray(s.opfor.groups) && Array.isArray(s.units) && validLPs(s.lps)) {
          localStorage.setItem(STORE.opfor, JSON.stringify(s.opfor));
          localStorage.setItem(STORE.units, JSON.stringify(s.units));
          localStorage.setItem(STORE.lps, JSON.stringify(s.lps));
          localStorage.setItem(STORE.name, s.name || 'Amphibious Assault');
          if (validOps(s.ops)) localStorage.setItem(OPS_KEY, JSON.stringify(s.ops));
          else localStorage.removeItem(OPS_KEY);
        }
      } catch (e) {}
    }
  }
  // a student waits for the instructor's list
  if (!(q => q.get('role') === 'student' || q.has('join'))(new URLSearchParams(location.search))) try { const s = JSON.parse(localStorage.getItem(OPS_KEY)); if (validOps(s)) SKETCH.ops = s; } catch (e) {}
  if (!validOps(SKETCH.ops)) return BOOT.error('friendly', new Error('Invalid observer list'));
  let demGz = Uint8Array.from(atob(demJ.data), c => c.charCodeAt(0)).buffer;
  demJ = null;
  const OCEAN = 'rgb(19,71,106)';     // the photo's deep-water colour, for sea beyond the data
  // ---- terrain: NX x NY heights in decimetres, row 0 = north, -1 = no data (sea)
  const NX = 1200, NY = 1000, CELL = 10, W = 615000, NTOP = 2360000;
  const CE = W + NX * CELL / 2, CN = NTOP - NY * CELL / 2;   // local origin at the centre
  const HW = NX * CELL / 2, HH = NY * CELL / 2;
  // PLAY: the area you can click, route and fire into (Lee, 2026-11-10: room for maritime targets). The elevation grid
  // plus open sea: SEA_PAD m to the west, south and east, none north (land). Outside the grid everything is sea level water.
  const SEA_PAD = 8000, PLAY = { x0: -HW - SEA_PAD, x1: HW + SEA_PAD, z0: -HH, z1: HH + SEA_PAD };
  const inPlay = (x, z) => x >= PLAY.x0 && x <= PLAY.x1 && z >= PLAY.z0 && z <= PLAY.z1;
  // some servers unzip a .gz on the way out and some don't: unpack only if the bytes are still gzip (1f 8b)
  const gz = new Uint8Array(demGz, 0, 2), packed = gz[0] === 0x1f && gz[1] === 0x8b;
  const buf = packed ? await new Response(new Blob([demGz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : demGz;
  demGz = null;
  const dm = new Int16Array(buf);
  if (dm.length !== NX * NY) return BOOT.error('terrain', new Error('Incorrect terrain grid size'));
  BOOT.done('terrain');
  const H = new Float32Array(NX * NY);
  for (let i = 0; i < NX * NY; i++) H[i] = dm[i] < 0 ? 0 : dm[i] / 10;
  // Clip the terrain to the NAIP imagery footprint (outside it the photo is only a painted relief fill, and the
  // seam looked unprofessional). Polygon in photo pixels (4096 x 3412, top = north), traced from the photo's edges.
  const IMG = [[1457, 0], [2531, 0], [4095, 679], [4095, 2300], [3392, 3411], [3030, 3411], [0, 1692], [0, 1668]];
  { const cu = IMG.reduce((t, p) => t + p[0], 0) / IMG.length, cv = IMG.reduce((t, p) => t + p[1], 0) / IMG.length;   // pull in ~10 px so no fill shows at the seam
    for (const p of IMG) { p[0] = cu + (p[0] - cu) * 0.995; p[1] = cv + (p[1] - cv) * 0.995; } }
  const imgPoly = IMG.map(([u, v]) => ({ x: (u / 4096 - 0.5) * (NX - 1) * CELL, z: (v / 3412 - 0.5) * (NY - 1) * CELL }));
  function inImagery(x, z) {
    let inside = false;
    for (let i = 0, j = imgPoly.length - 1; i < imgPoly.length; j = i++) {
      const a = imgPoly[i], b = imgPoly[j];
      if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }
  // ---- TRIM (Lee, 2026-11-10): the map's outer edge. Outside the photo (the NW corner, the far E and SE) the land is bare
  //      relief. It stays land (sinking it into the sea drew a false coast and made Oahu look like a small island), but past
  //      a ragged line just inside the photo's edge it is 'false land': darkened as if under cloud shadow (SHADE_*) with a
  //      haze over the line (HAZE_*). Only the last ~1.5 km at the grid's own border slopes down to sea level, display only (BORDER), so
  //      no cut wall stands at the rectangle's edge, and the shadow there deepens to the sea's colour.
  //      EDGE: 1 = in play, 0 = deep in the false land. TRIM_IN: how far inside the photo's edge the line sits on average (m);
  //      TRIM_BAND: width of the change; TRIM_NOISE: how ragged the line is (+- m).
  const TRIM_IN = 120, TRIM_BAND = 650, TRIM_NOISE = 320, BORDER_BAND = 1200;
  let trimNoise = null;               // the trim's ragged-edge noise, reused by the haze
  const EDGE = new Float32Array(NX * NY).fill(1), HG = new Float32Array(NX * NY);
  let LAND0 = new Uint8Array(NX * NY), BORDER = new Float32Array(NX * NY).fill(1);   // LAND0: land cells (released after hazeTex)
  {
    const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
    const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
      const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };
    const noise = (x, z) => (vn(x / 2600, z / 2600) - 0.5) * 1.3 + (vn(x / 900 + 17, z / 900 + 31) - 0.5) * 0.55 + (vn(x / 320 + 5, z / 320 + 9) - 0.5) * 0.2;
    trimNoise = (x, z) => vn(x / 1400 + 41, z / 1400 + 7) * 0.65 + vn(x / 500 + 3, z / 500 + 77) * 0.35;   // 0..1, patchy
    const segs = imgPoly.map((a, k) => { const b = imgPoly[(k + 1) % imgPoly.length]; return [a.x, a.z, b.x - a.x, b.z - a.z, (b.x - a.x) ** 2 + (b.z - a.z) ** 2]; });
    const reach = TRIM_IN + TRIM_BAND + TRIM_NOISE;
    for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
      const i = r * NX + c, x = c * CELL - (NX - 1) * CELL / 2, z = r * CELL - (NY - 1) * CELL / 2;
      let d = Math.min(HW - Math.abs(x), HH - Math.abs(z));
      for (const [ax, az, dx, dz, L2] of segs) { const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
      if (!inImagery(x, z)) d = -d;
      if (d < reach) {
        const e = Math.max(0, Math.min(1, (d - TRIM_IN + noise(x, z) * TRIM_NOISE) / TRIM_BAND));
        EDGE[i] = e * e * (3 - 2 * e);
      }
      const bd = Math.min(HW - Math.abs(x), HH - Math.abs(z)) + noise(x * 0.7 + 900, z * 0.7 - 400) * 450, t = Math.max(0, Math.min(1, (bd - 100) / BORDER_BAND));   // ragged, so the rectangle doesn't show
      BORDER[i] = t * t * (3 - 2 * t);
      if (dm[i] < 0) continue;
      LAND0[i] = 1;
      HG[i] = H[i] * BORDER[i];                 // display only: H (rules, water mask) keeps the real height, or flat land there reads as water
    }
  }
  const edgeAt = (x, z) => { const c = Math.round((x + HW) / CELL - 0.5), r = Math.round((z + HH) / CELL - 0.5); return c < 0 || r < 0 || c >= NX || r >= NY ? 0 : EDGE[r * NX + c]; };
  const toLocal = (e, n) => ({ x: e - CE, z: CN - n });

  function heightAt(x, z) {             // bilinear, local metres (x east, z south)
    const c = (x + HW) / CELL - 0.5, r = (z + HH) / CELL - 0.5;
    if (c < 0 || r < 0 || c > NX - 1 || r > NY - 1) return 0;
    const c0 = Math.floor(c), r0 = Math.floor(r), c1 = Math.min(c0 + 1, NX - 1), r1 = Math.min(r0 + 1, NY - 1);
    const fc = c - c0, fr = r - r0;
    const a = H[r0 * NX + c0], b = H[r0 * NX + c1], d = H[r1 * NX + c0], e = H[r1 * NX + c1];
    return (a * (1 - fc) + b * fc) * (1 - fr) + (d * (1 - fc) + e * fc) * fr;
  }

  // ---- scene
  const canvas = document.getElementById('view');
  // ---- LITE (demo) mode for phones and tablets (Lee, 2026-11-03): phone browsers kill tabs that use too much memory.
  //      Lite = 1x resolution, no anti-aliasing, civilians Sparse with untextured car silhouettes, trees simplified at half the distance.
  //      ?lite=1 / ?lite=0 in the address forces it on or off (testing on a laptop, or a capable tablet).
  const LITE = (() => { const q = new URLSearchParams(location.search).get('lite'); if (q === '1') return true; if (q === '0') return false;
    return /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); })();
  window.__lite = LITE;
  document.body.classList.toggle('lite', LITE);
  // ---- role (multiplayer plan, Trainer/notes/trainer-multiplayer.md, Lee 2026-11-11). ?role=student shows the student screen
  //      (until rooms exist this is the only way in): the 2D map, OPs, UAS, Display basics, Rules, clock. No god's-eye 3D view,
  //      no Play/Pause or speed, no Scenario, Fires or OPFOR panels, and nothing on the map that gives the enemy away
  //      (enemy, enemy routes, civilians, bursts, smoke). Students see the battlefield only through an OP or a UAS feed.
  //      Elements marked class="instr-only" in index.html are hidden for students by trainer.css.
  const STUDENT = (q0 => q0.get('role') === 'student' || q0.has('join'))(new URLSearchParams(location.search));   // ?join=CODE is a student link
  document.body.classList.toggle('role-student', STUDENT);
  window.__role = STUDENT ? 'student' : 'instructor';
  // ---- live session (multiplayer). ?room=CODE: an instructor hosts it (runs the whole sim); ?join=CODE&cs=CALLSIGN joins it
  //      as a student. The link is the Cloudflare relay (ROOM, near the end of the file). NET.emit is filled in by ROOM while
  //      hosting; otherwise (students and solo) it does nothing. A student in a session never writes the saved scenario.
  //      2026-11-13 welcome screen: the student link is ?join=CODE (the welcome screen asks for a callsign if &cs= is missing;
  //      ?role=student&room=CODE still works), and an instructor can start hosting at any time (hostSession, near ROOM), so
  //      NET.room / NET.host / NET.cs can change after load. NET.client (and so NOSAVE) is fixed at load.
  const NET = (() => {
    const q = new URLSearchParams(location.search), room = NET_CODE(q.get('room') || q.get('join'));
    let cs = NET_CS(q.get('cs'));
    if (!cs && room && !STUDENT) cs = 'INSTRUCTOR';
    return { room, host: !!room && !STUDENT, client: STUDENT && !!room, cs, emit() {} };
  })();
  function NET_CODE(s) { return (s || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16) || null; }
  function NET_CS(s) { return (s || '').trim().toUpperCase().replace(/\s+/g, ' ').slice(0, 20); }
  // ---- welcome screen (2026-11-13). A plain /trainer/ opens it: Start Sandbox (solo, as before), Host Live Session (solo
  //      plus a session code: SESSION.hostSession near the end) or Join Live Session (code + callsign, then the page reloads as
  //      ?join=CODE&cs=CALLSIGN). A student link ?join=CODE without &cs asks only for the callsign. It shows at once, before
  //      the terrain loads; a choice that needs the trainer (host, join) waits in `act` until SESSION calls ready().
  //      The callsign is remembered in localStorage ('fist-callsign'): the one thing a student writes, a preference only.
  const WELCOME = (() => {
    const $ = id => document.getElementById(id), wl = $('welcome'), form = $('wl-form');
    const setQuery = p => { const u = new URL(location.href); for (const [k, v] of Object.entries(p)) { if (v == null) u.searchParams.delete(k); else u.searchParams.set(k, v); } history.replaceState(null, '', u); };
    const base = () => location.origin + location.pathname;
    const relayQ = (r => r ? '&relay=' + encodeURIComponent(r) : '')(new URLSearchParams(location.search).get('relay'));   // links carry &relay= on
    let act = null, run = null;
    const want = a => { if (run) run(a); else act = a; };
    let lastCs = ''; try { lastCs = localStorage.getItem('fist-callsign') || ''; } catch {}
    function show(mode) {
      wl.hidden = false;
      const joinOnly = mode === 'callsign';
      $('wl-main').hidden = mode !== 'main'; form.hidden = mode === 'main';
      $('wl-code-l').hidden = joinOnly;
      $('wl-form-t').textContent = joinOnly ? 'Join Multiplayer Session ' + NET.room : 'Join Multiplayer Session';
      $('wl-msg').textContent = '';
      $('wl-cs').value = $('wl-cs').value || lastCs;
      if (mode === 'main') $('wl-start').focus();
      else (joinOnly || $('wl-code').value ? $('wl-cs') : $('wl-code')).focus();
    }
    const close = () => { wl.hidden = true; };
    $('wl-start').addEventListener('click', close);
    $('wl-host').addEventListener('click', () => { close(); want('host'); });
    $('wl-join').addEventListener('click', () => show('join'));
    $('wl-back').addEventListener('click', () => { if (STUDENT) location.href = base() + (relayQ ? '?' + relayQ.slice(1) : ''); else show('main'); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const cs = NET_CS($('wl-cs').value), code = STUDENT ? NET.room : NET_CODE($('wl-code').value);
      if (!code) { $('wl-msg').textContent = 'Enter the session code your instructor gave you.'; $('wl-code').focus(); return; }
      if (!cs) { $('wl-msg').textContent = 'Enter a callsign, so others know who you are.'; $('wl-cs').focus(); return; }
      try { localStorage.setItem('fist-callsign', cs); } catch {}
      if (!STUDENT) { location.href = base() + '?join=' + encodeURIComponent(code) + '&cs=' + encodeURIComponent(cs) + relayQ; return; }   // the student screen needs a fresh load
      NET.cs = cs; setQuery({ cs }); close(); want('join');
    });
    if (STUDENT && NET.room && !NET.cs) show('callsign');
    else if (!STUDENT && !NET.room) show('main');
    return { setQuery, base, relayQ, show, ready(f) { run = f; if (act) { const a = act; act = null; f(a); } } };
  })();
  const NOSAVE = NET.client;
  window.__net = NET;
  // ---- edge smoothing (2026-11-04, under comparison): 'msaa' is the browser's 4x (default), 'fxaa' a cheaper pass over the
  //      finished picture, 'off' none. ?aa=msaa / ?aa=fxaa / ?aa=off in the address. It must be chosen before the page's GPU
  //      context exists, so changing it means a reload. Lite stays 'off' unless the address says otherwise.
  const AA = (() => { const q = new URLSearchParams(location.search).get('aa'); return ['msaa', 'fxaa', 'off'].includes(q) ? q : LITE ? 'off' : 'msaa'; })();
  window.__aa = AA;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: AA === 'msaa' });
  renderer.setPixelRatio(LITE ? 1 : Math.min(devicePixelRatio, 2));
  const PR_U = { value: renderer.getPixelRatio() };   // shared uniform for shaders sized in screen pixels; RES (by the render loop) changes it
  // Instanced meshes are sized for the most they may ever hold, but most frames fill a fraction. Without a range,
  // needsUpdate re-sends the whole buffer: the tree LOD sent ~15 MB on each camera move, the traffic more every frame
  // (2026-11-17, spike log). Send only the slots in use; nothing at all when empty (a zero range means "all" in WebGL2).
  const sendUsed = (a, n) => { if (!a || n <= 0) return; a.updateRange.offset = 0; a.updateRange.count = n * a.itemSize; a.needsUpdate = true; };
  const sendInst = (m, n = m.count) => { sendUsed(m.instanceMatrix, n); sendUsed(m.instanceColor, n); };
  // FXAA: the main view is drawn into a texture, already sRGB-encoded, and this pass smooths its edges onto the canvas.
  // UAS feeds render straight to the canvas as before, so they are unsmoothed in this mode.
  const FXAA = AA !== 'fxaa' ? null : (() => {
    const rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false, encoding: THREE.sRGBEncoding });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { t: { value: rt.texture }, px: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
uniform sampler2D t; uniform vec2 px; varying vec2 vUv;
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
void main(){
  vec3 M = texture2D(t, vUv).rgb;
  float nw = lum(texture2D(t, vUv + vec2(-1.0, -1.0) * px).rgb), ne = lum(texture2D(t, vUv + vec2(1.0, -1.0) * px).rgb);
  float sw = lum(texture2D(t, vUv + vec2(-1.0, 1.0) * px).rgb), se = lum(texture2D(t, vUv + vec2(1.0, 1.0) * px).rgb), m = lum(M);
  float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.0312, hi * 0.125)) { gl_FragColor = vec4(M, 1.0); return; }   // no edge here: most pixels stop at 5 reads
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * px;
  vec3 a = 0.5 * (texture2D(t, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(t, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(t, vUv - dir * 0.5).rgb + texture2D(t, vUv + dir * 0.5).rgb);
  float l = lum(b);
  gl_FragColor = vec4(l < lo || l > hi ? a : b, 1.0);
}`
    });
    const tri = new THREE.Mesh(g, mat); tri.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(tri);
    const cam = new THREE.Camera(), size = new THREE.Vector2();
    return {
      resize() { renderer.getDrawingBufferSize(size); rt.setSize(size.x, size.y); mat.uniforms.px.value.set(1 / size.x, 1 / size.y); },
      render(scene, camera) { renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.render(sc, cam); }
    };
  })();
  let glLost = false, glNotice = null;
  function hideGlNotice() { if (glNotice) { glNotice.remove(); glNotice = null; } }
  function showGlNotice() {
    if (glNotice) return;
    const n = document.createElement('div'); n.id = 'gl-lost'; n.setAttribute('role', 'alert'); n.setAttribute('aria-live', 'assertive');
    const b = document.createElement('b'); b.textContent = '3D graphics paused (WebGL context lost).';
    const p = document.createElement('p'); p.textContent = 'The browser released the 3D view. Waiting for graphics to restore — your session is still open. You can wait or reload manually.';
    const row = document.createElement('div'); row.className = 'gl-act';
    const rel = document.createElement('button'); rel.type = 'button'; rel.textContent = 'Reload Sandbox'; rel.addEventListener('click', () => location.reload());
    const dis = document.createElement('button'); dis.type = 'button'; dis.textContent = 'Dismiss'; dis.addEventListener('click', hideGlNotice);
    row.append(rel, dis); n.append(b, p, row); document.body.appendChild(n); glNotice = n;
  }
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault(); glLost = true; console.warn('WebGL context lost');
    if (!BOOT.times.shown) BOOT.fail('Graphics were interrupted during startup. Retry loading.', 'warm');
    else showGlNotice();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    glLost = false; console.info('WebGL context restored');
    hideGlNotice();
    if (FXAA) FXAA.resize();
  });
  function liteNote() {                      // shown once the scene is up (a slow phone could otherwise miss it during loading)
    if (!LITE) return;
    const n = document.createElement('div'); n.id = 'lite-note'; n.setAttribute('role', 'status');
    n.innerHTML = '<b>Mobile device detected — demo mode.</b><br>Graphics are simplified for mobile viewing. For full detail and the instructor tools, open the trainer on a laptop or desktop.<span class="x">Tap to close</span>';
    n.addEventListener('click', () => n.remove()); document.body.appendChild(n); setTimeout(() => n.remove(), 15000);
  }
  const scene = new THREE.Scene();
  // sky: a gradient dome that follows the camera; fog fades everything to the horizon colour, so land and sea
  // melt into the sky instead of ending at an edge (both the map view and standing at an OP)
  // Daylight palette in display space. Water and edge haze mix in linear space before encoding.
  const HORIZON = 0xc4d6df, ZENITH = 0x467eb2;
  const SUN_POSITION = new THREE.Vector3(-6000, 7000, -4000);
  const waterPreview = new URLSearchParams(location.search).get('water') ?? 'swell';
  const hasSun = mode => ['sun', 'surf', 'swell'].includes(mode);
  const hasFoam = mode => ['foam', 'surf', 'swell'].includes(mode);
  const sunPreview = hasSun(waterPreview), foamPreview = hasFoam(waterPreview);
  const swellDetail = { value: 1 };
  scene.background = new THREE.Color(HORIZON);
  scene.fog = new THREE.Fog(HORIZON, 12000, 55000);
  const skyFragment = sunPreview => `uniform vec3 hz, zn, sunDir; varying vec3 vP;
      void main() {
        vec3 dir = normalize(vP);
        vec3 color = mix(hz, zn, pow(max(dir.y, 0.0), 0.62));
        ${sunPreview ? `
        float alignment = dot(dir, sunDir);
        float glow = smoothstep(0.94, 1.0, alignment);
        color = mix(color, vec3(1.0, 0.93, 0.80), 0.64 * glow * glow * glow);
        float disk = smoothstep(0.999941, 0.999981, alignment);
        color = mix(color, vec3(1.0, 0.985, 0.93), disk);` : ''}
        gl_FragColor = vec4(color, 1.0);
      }`;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(70000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { hz: { value: new THREE.Color(HORIZON) }, zn: { value: new THREE.Color(ZENITH) }, sunDir: { value: SUN_POSITION.clone().normalize() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: skyFragment(sunPreview)
  }));
  // Draw order (2026-11-04, perf): the renderer draws solid things nearest-first only within one material, so give the costly
  // full-screen surfaces a late turn and let them skip whatever is already in front: everything else, ground 1, sea 2, sky 3.
  sky.renderOrder = 3; sky.frustumCulled = false;
  const camera = new THREE.PerspectiveCamera(45, 1, 10, 80000);

  const geo = new THREE.PlaneGeometry((NX - 1) * CELL, (NY - 1) * CELL, NX - 1, NY - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(NX * NY * 3);
  const ramp = [[0, [0.27, 0.36, 0.25]], [40, [0.36, 0.43, 0.28]], [150, [0.47, 0.47, 0.31]],
                [350, [0.55, 0.47, 0.35]], [550, [0.62, 0.58, 0.50]], [750, [0.80, 0.78, 0.72]]];
  function tint(h) {
    for (let k = 1; k < ramp.length; k++) if (h <= ramp[k][0]) {
      const [h0, c0] = ramp[k - 1], [h1, c1] = ramp[k], t = (h - h0) / (h1 - h0);
      return c0.map((v, j) => v + (c1[j] - v) * t);
    }
    return ramp[ramp.length - 1][1];
  }
  const SEA = new THREE.Color(OCEAN).convertSRGBToLinear();
  for (let i = 0; i < NX * NY; i++) {
    const c = dm[i] < 0 ? [SEA.r, SEA.g, SEA.b] : tint(H[i]);
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const reliefMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  let tex;
  const photoURL = URL.createObjectURL(PHOTO);
  try { tex = await new THREE.TextureLoader().loadAsync(photoURL); }
  catch (e) { return BOOT.error('imagery', e); }
  finally { URL.revokeObjectURL(photoURL); PHOTO = null; }
  BOOT.done('imagery');
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.encoding = THREE.sRGBEncoding;
  const photoMat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  // ---- WATER: one shader function used by the ground (where the elevation data says sea, harbour or canal) and the
  //      open-sea plane: moving ripples, sun glint, sky reflection that grows at low angles, the photo's frozen boats
  //      and whitecaps toned down, and a slow foam line along the shore. Real time, not sim time (cosmetic).
  const WATER = {
    time: { value: 0 },
    sunDir: { value: SUN_POSITION.clone().normalize() },
    hz: { value: new THREE.Color(HORIZON).convertSRGBToLinear() },
    zn: { value: new THREE.Color(ZENITH).convertSRGBToLinear() }
  };
  // One 256 px tile, baked once. Integer cycles keep it seamless; two scrolled samples hide the repeat.
  const waveTex = (() => {
    // U is the travel axis. Crests sit across it, with a modest trade-wind spread.
    const N = 256, h = new Float32Array(N * N), waves = [[4, 0, 0.26, 0.0], [5, 1, 0.20, 1.7], [5, -1, 0.20, 3.1], [3, 2, 0.16, 0.8], [4, -2, 0.14, 2.4], [2, 3, 0.12, 4.2], [6, 2, 0.10, 5.1], [1, -4, 0.08, 0.4]];
    const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N; let z = 0;
      for (const [kx, ky, a, p] of waves) z += a * Math.cos(6.2832 * (kx * u + ky * v) + p);
      z += (hash(x, y) - 0.5) * 0.14;
      h[y * N + x] = z;
    }
    const data = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dz = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
      const nx = -dx * 1.8, nz = -dz * 1.8, ny = 1, inv = 1 / Math.hypot(nx, ny, nz);
      data[i * 4] = Math.round((nx * inv * 0.5 + 0.5) * 255); data[i * 4 + 1] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      data[i * 4 + 2] = Math.round((ny * inv * 0.5 + 0.5) * 255); data[i * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  })();
  function waterFragment(waterPreview) {
    const sunPreview = hasSun(waterPreview), foamPreview = hasFoam(waterPreview);
    return `
${waterPreview === 'lighting' || waterPreview === 'ripples' || sunPreview || foamPreview ? '#define WATER_LIGHTING_PREVIEW' : ''}
${waterPreview === 'ripples' ? '#define WATER_RIPPLE_PREVIEW' : ''}
uniform float uTime; uniform vec3 uSun; uniform vec3 uHz; uniform vec3 uZn;
uniform sampler2D uWaveMap;
${waterPreview === 'swell' ? 'uniform float swellDetail;' : ''}
// hash without sin (2026-11-16): sin of a large argument is coarse on Direct3D and drew the sea in blocks; cheaper too
float wh21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh21(i), wh21(i + vec2(1, 0)), f.x), mix(wh21(i + vec2(0, 1)), wh21(i + vec2(1, 1)), f.x), f.y); }
// surface normal from two scrolled samples of a baked trade-wind tile; fades out once a pixel covers ~24 m of water
vec3 waveNormal(vec2 q, float px){
  float t = uTime;
  // Travel is north-east (+x east, -z north), onto the beaches. UV scroll is opposite the travel.
  float n1 = wnoise(q * 0.012), n2 = wnoise(q * 0.05);
  vec2 qw = q + vec2(n1 - 0.5, n2 - 0.5) * 26.0 + vec2(n2 - 0.5, 0.5 - n1) * 11.0;
  vec2 ne = vec2(0.7071, -0.7071), cr = vec2(0.7071, 0.7071);
#ifdef WATER_RIPPLE_PREVIEW
  // Smaller wind chop crosses the broader waves; shore patches vary their relative strength.
  vec2 ne2 = vec2(0.9986, -0.0523), cr2 = vec2(0.0523, 0.9986);
  vec2 uv1 = vec2(dot(qw, ne), dot(qw, cr)) / 84.0 - vec2(0.035, 0.0) * t;
  vec2 uv2 = vec2(dot(q, ne2), dot(q, cr2)) / 19.0 - vec2(0.069, 0.008) * t;
#else
  vec2 ne2 = vec2(0.7880, -0.6157), cr2 = vec2(0.6157, 0.7880);
  vec2 uv1 = vec2(dot(qw, ne), dot(qw, cr)) / 112.0 - vec2(0.034, 0.0) * t;
  vec2 uv2 = vec2(dot(qw, ne2), dot(qw, cr2)) / 47.0 - vec2(0.041, 0.006) * t;
#endif
  vec2 a = texture2D(uWaveMap, uv1).rg * 2.0 - 1.0, b = texture2D(uWaveMap, uv2).rg * 2.0 - 1.0;
  float fade = 1.0 - smoothstep(8.0, 24.0, px);
#ifdef WATER_RIPPLE_PREVIEW
  float chop = smoothstep(0.15, 0.85, n1);
  vec2 g = (ne * a.x + cr * a.y) * mix(0.68, 0.35, chop) * fade
         + (ne2 * b.x + cr2 * b.y) * mix(0.38, 0.85, chop) * (1.0 - smoothstep(0.8, 4.0, px));
#else
  vec2 g = ((ne * a.x + cr * a.y) * 0.55 + (ne2 * b.x + cr2 * b.y) * 0.42) * fade;
#endif
  return normalize(vec3(-g.x, 1.0, -g.y));
}
float wPx;   // metres of water per screen pixel; set first thing in main, outside the land/water branch
vec3 waterShade(vec3 base, vec3 P, float foam){
  vec3 toCam = cameraPosition - P; float dist = length(toCam); vec3 V = toCam / dist;
  vec2 q = P.xz;
  vec3 n = wPx > 24.0 ? vec3(0.0, 1.0, 0.0) : waveNormal(q, wPx);       // from 24 m a pixel every wave has faded to zero: skip them
  ${waterPreview === 'swell' ? `
  // A short section of Waikiki beach. Cross-shore distance increases toward the sand.
  vec2 local = q - vec2(540.0, 1845.0);
  vec2 inward = vec2(0.3714, -0.9285);
  float across = dot(local, inward), along = dot(local, vec2(-inward.y, inward.x));
  float reach = swellDetail * (1.0 - smoothstep(220.0, 350.0, abs(along)))
              * smoothstep(-135.0, -75.0, across) * (1.0 - smoothstep(20.0, 65.0, across))
              * (1.0 - smoothstep(1.0, 4.0, wPx));
  float age = 0.0;
  if (reach > 0.001) {
    float bend = 0.12 * sin(along * 0.027) + 0.07 * sin(along * 0.064 - uTime * 0.12);
    float cycle = across / 27.0 - uTime / 7.4 + bend;
    age = fract(-cycle);
    float angle = 6.283185 * cycle;
    float slope = -sin(angle) * (1.0 + 0.62 * cos(angle));
    n = normalize(n + vec3(-inward.x, 0.0, -inward.y) * (0.24 * reach * slope));
  }` : ''}
  float l = dot(base, vec3(0.2126, 0.7152, 0.0722));
  base *= mix(1.0, 0.3 / max(l, 1e-3), smoothstep(0.3, 0.55, l));    // tone down only bright specks: frozen boats, whitecaps
  vec3 r = reflect(-V, n);
  vec3 sky = mix(uHz, uZn, pow(clamp(r.y, 0.0, 1.0), 0.25));
  vec3 ns = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.6));               // smoother normal for the reflection strength
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(ns, V), 0.0), 5.0);
  base *= 1.0 + 1.05 * (dot(n, uSun) - uSun.y);
  float sp = max(dot(r, uSun), 0.0);
#ifdef WATER_LIGHTING_PREVIEW
  // Preserve the overhead photo contribution. Let shallow viewing angles pick up more sky.
  float skyWeight = 0.0042 + 0.46 * (F - 0.02);
  vec3 c = mix(base, sky, skyWeight);
  // Transfer the highlight from the narrow lobe to the broad lobe as ripples shrink on screen.
  float unresolved = smoothstep(0.5, 16.0, wPx);
  float glitter = mix(0.42 * pow(sp, 224.0), 0.09 * pow(sp, 36.0), unresolved);
  c += vec3(1.0, 0.96, 0.88) * glitter;
  ${sunPreview ? `
  float halo = smoothstep(0.94, 1.0, sp);
  c += vec3(0.34, 0.24, 0.13) * halo * halo * skyWeight;
  float litSlope = max(dot(n, uSun) - uSun.y, 0.0);
  c += vec3(0.28, 0.21, 0.12) * litSlope * max(dot(-V.xz, uSun.xz), 0.0);` : ''}
#else
  vec3 c = mix(base, sky, clamp(F, 0.0, 1.0) * 0.21);
  // A broad, faint glint reads as light on the sea rather than alternating white stripes.
  c += vec3(1.0, 0.96, 0.88) * (pow(sp, 160.0) * 0.32 + pow(sp, 32.0) * 0.055);
#endif
  if (foam < 0.004) return c;                                           // away from the shore: no foam, so no noise to work out
  ${foamPreview ? `
  // Shore proximity rises toward land. Advancing phase carries broken crests up the beach.
  float breakup = wnoise(q * 0.058);
  float lace = wnoise(q * 0.32 + vec2(0.09, -0.06) * uTime);
  float phase = foam * 1.65 - uTime * 0.16 + breakup * 0.55;
  float crest = 1.0 - smoothstep(0.04, 0.23, abs(fract(phase) - 0.5));
  float edge = smoothstep(0.0, 0.28, foam);
  float detail = 1.0 - smoothstep(1.0, 5.0, wPx);
  float cover = mix(0.14, (0.14 + crest * 0.86) * smoothstep(0.13, 0.74, lace + 0.16 * breakup), detail);
  ${waterPreview === 'swell' ? `
  // age is zero at the passing crest. Foam forms there, then thins into patches behind it.
  float front = 1.0 - smoothstep(0.025, 0.11, min(age, 1.0 - age));
  float wash = (1.0 - smoothstep(0.07, 0.52, age)) * smoothstep(0.22, 0.82, lace);
  float breaker = (front + (1.0 - front) * wash) * smoothstep(0.1, 0.62, breakup + 0.26 * lace);
  cover = mix(cover, breaker, reach);` : ''}
  return mix(c, vec3(0.87, 0.94, 0.94), edge * cover * 0.86);` : `
  float fb = foam * (0.55 + 0.45 * sin(uTime * 0.9 + wnoise(q * 0.05) * 9.0)) * (0.6 + 0.4 * wnoise(q * 0.3 + uTime * 0.2));
  return mix(c, vec3(0.78, 0.87, 0.89), clamp(fb, 0.0, 1.0) * 0.38);`}
}
`;
  }
  const WATER_GLSL = waterFragment(waterPreview);
  const WATER_MAIN = 'void main() {\n  wPx = max(length(fwidth(vWW.xz)), 0.01);';
  // water mask on the terrain grid: R = water, slightly softened; G = a shore band for the foam (water within ~25 m
  // of land). Water = sea no-data, or ground under 0.4 m (harbour, canal) where the photo also looks like water
  // (blue or turquoise, not the grey/white of piers, car parks and boats) - the marina flooded without that check.
  function makeWaterMask(foamPreview) {
    const c = document.createElement('canvas'); c.width = NX; c.height = NY; const g = c.getContext('2d');
    g.drawImage(tex.image, 0, 0, NX, NY); const ph = g.getImageData(0, 0, NX, NY).data;
    const img = g.createImageData(NX, NY), d = img.data;
    for (let i = 0; i < NX * NY; i++) {
      const R = ph[i * 4], G = ph[i * 4 + 1], B = ph[i * 4 + 2];
      const wet = B > R + 12 && G > R && R + G + B < 560;
      const w = dm[i] < 0 || (H[i] < 0.4 && wet);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = w ? 255 : 0; d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const a = document.createElement('canvas'); a.width = NX; a.height = NY; const ag = a.getContext('2d');
    ag.filter = 'blur(1px)'; ag.drawImage(c, 0, 0);
    const b = document.createElement('canvas'); b.width = NX; b.height = NY; const bg = b.getContext('2d');
    bg.filter = 'blur(2.5px)'; bg.drawImage(c, 0, 0);
    const A = ag.getImageData(0, 0, NX, NY).data, Bd = bg.getImageData(0, 0, NX, NY).data, out = g.createImageData(NX, NY), o = out.data;
    a.width = a.height = 0; b.width = b.height = 0;
    for (let i = 0; i < NX * NY; i++) {
      const w = A[i * 4], wb = Bd[i * 4] / 255;
      o[i * 4] = w; o[i * 4 + 1] = d[i * 4] ? Math.round(255 * Math.max(0, 1 - Math.abs(wb - 0.62) / 0.3)) : 0; o[i * 4 + 2] = 0; o[i * 4 + 3] = 255;
      if (foamPreview && d[i * 4]) o[i * 4 + 1] = Math.round(255 * Math.min(1, (1 - wb) / 0.56));
    }
    g.putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; return t;
  }
  const waterTex = makeWaterMask(foamPreview);
  // ---- SHADOW + HAZE (Lee, 2026-11-10): how the false land looks. hazeTex R = haze, a soft patchy veil in the horizon
  //      colour over the line where play ends (spreads onto the water beside it, thins inland, gone before the grid's edge);
  //      G = shadow: land past the line darkened and greyed, and near the grid's border (land or water) the same open sea
  //      as beyond it, so the rectangle never shows; B = land flag (only land is darkened). Display only.
  const SHADE_CUT = 0.72, SHADE_BORDER = 0.96;   // shadow strength past the line, and at the grid's border (where it meets the sea)
  const HAZE_MAX = 0.55, HAZE_SEA = 26, HAZE_LAND = 0.35;   // HAZE_SEA: spread off the cut, px of 10 m (blur); HAZE_LAND: how far it reaches inland (EDGE)
  const hazeTex = (() => {
    const c = document.createElement('canvas'); c.width = NX; c.height = NY; const g = c.getContext('2d');
    const img = g.createImageData(NX, NY), d = img.data;
    // seed: the line where play ends, not the false land beyond it
    for (let i = 0; i < NX * NY; i++) { const v = LAND0[i] && EDGE[i] > 0.2 && EDGE[i] < 0.6 ? 255 : 0; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    const b = document.createElement('canvas'); b.width = NX; b.height = NY; const bg = b.getContext('2d');
    bg.fillStyle = '#000'; bg.fillRect(0, 0, NX, NY); bg.filter = 'blur(' + HAZE_SEA + 'px)'; bg.drawImage(c, 0, 0);
    c.width = c.height = 0;
    const B = bg.getImageData(0, 0, NX, NY), bd = B.data;
    for (let r = 0; r < NY; r++) for (let col = 0; col < NX; col++) {
      const i = r * NX + col, x = col * CELL - (NX - 1) * CELL / 2, z = r * CELL - (NY - 1) * CELL / 2;
      const spread = Math.min(1, bd[i * 4] / 255 * 2.6), sea = spread * spread * (3 - 2 * spread);      // soft fall-off over the water
      const t = Math.max(0, Math.min(1, (EDGE[i] - (1 - HAZE_LAND)) / HAZE_LAND)), land = 1 - t * t * (3 - 2 * t);   // thins out inland
      const rim = Math.max(0, Math.min(1, (Math.min(HW - Math.abs(x), HH - Math.abs(z)) - 150) / 1100));   // gone before the grid's own edge
      let v = sea * land * rim * rim * (3 - 2 * rim);
      if (v > 0.003) v *= 0.55 + 0.75 * trimNoise(x, z);                                                // patchy, not a painted band
      v = Math.min(1, v);
      const sh = Math.max(LAND0[i] ? SHADE_CUT * (1 - EDGE[i]) : 0, SHADE_BORDER * (1 - BORDER[i]));   // shadow over the false land; open sea at the border (land or water)
      bd[i * 4] = Math.round(255 * v); bd[i * 4 + 1] = Math.round(255 * sh); bd[i * 4 + 2] = LAND0[i] ? 255 : 0;   // B: land, so only land is darkened bd[i * 4 + 3] = 255;
    }
    bg.putImageData(B, 0, 0);
    const t = new THREE.CanvasTexture(b); t.minFilter = THREE.LinearFilter; return t;
  })();
  LAND0 = BORDER = trimNoise = null;
  const HAZE = { map: { value: hazeTex }, col: { value: new THREE.Color(HORIZON).convertSRGBToLinear().multiplyScalar(0.92) }, shade: { value: new THREE.Color(OCEAN).convertSRGBToLinear().multiplyScalar(1.05) } };   // shade: the open sea's lit base colour window.__haze = HAZE;
  const HAZE_GLSL = `
uniform sampler2D hazeMap; uniform vec3 uHazeCol; uniform vec3 uShadeCol;
vec2 hazeUv(vec3 P){ return vec2(P.x / ${(NX - 1) * CELL}.0 + 0.5, 0.5 - P.z / ${(NY - 1) * CELL}.0); }
vec3 shadeOver(vec3 c, vec3 P){      // the false land: land in deep shadow; at the grid's border it becomes the same open sea as beyond
  vec4 m = texture2D(hazeMap, hazeUv(P)); float k = m.g;
  vec3 dim = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), 0.6) * 0.42;
  c = mix(c, dim, min(1.0, k / ${SHADE_CUT}) * m.b);
  float kb = smoothstep(${SHADE_CUT}, ${SHADE_BORDER}, k);
  return kb > 0.001 ? mix(c, waterShade(uShadeCol, P, 0.0), kb) : c;
}
vec3 hazeOver(vec3 c, vec3 P){       // world position -> haze grid; past the grid's edge it carries on and dies away over ~500 m
  vec2 h = vec2(${(NX - 1) * CELL / 2}.0, ${(NY - 1) * CELL / 2}.0);
  float k = texture2D(hazeMap, hazeUv(P)).r;
  k *= exp(-length(max(abs(P.xz) - h, 0.0)) / 500.0);
  return mix(c, uHazeCol, k * ${HAZE_MAX});
}
`;
  function waterUniforms(sh) { sh.uniforms.swellDetail = swellDetail; sh.uniforms.uTime = WATER.time; sh.uniforms.uSun = WATER.sunDir; sh.uniforms.uHz = WATER.hz; sh.uniforms.uZn = WATER.zn; sh.uniforms.hazeMap = HAZE.map; sh.uniforms.uHazeCol = HAZE.col; sh.uniforms.uShadeCol = HAZE.shade; sh.uniforms.uWaveMap = { value: waveTex }; }

  // Colour grade for the photo ground: the photo already carries real sunlight and shadow, so show it at its own
  // brightness, keep only half of the 3D terrain shading (enough to read slopes, not the plastic sheen), then a
  // gentle contrast and saturation lift (linear space). FLAT = the lights' strength on level ground.
  const GRADE_GLSL = `
vec3 gradeGround(vec3 base, vec3 lit){
  const float FLAT = 1.07;
  vec3 shade = lit / max(base, vec3(1e-4)) / FLAT;
  vec3 c = base * mix(vec3(1.0), shade, 0.5) * 0.97;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.11);
  return max(pow(max(c, 0.0), vec3(1.1)) * 1.06, 0.0);
}
`;
  renderer.outputEncoding = THREE.sRGBEncoding;
  const clipTex = (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 853; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.beginPath();
    IMG.forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](u / 4096 * c.width, v / 3412 * c.height)); g.closePath(); g.fill();
    return new THREE.CanvasTexture(c);
  })();
  // Soft edge instead of a hard clip: outside the photo the ground shows its relief/sea colour, and the photo fades
  // into it over ~700 m (a blurred copy of the footprint mask), so there is no seam and the sea runs to the horizon.
  const fadeTex = (() => {
    // mask = real photo pixels (not the deep-water fill the photo carries outside its data) inside the traced footprint
    const w = 1024, h = 853, a = document.createElement('canvas'); a.width = w; a.height = h; const g = a.getContext('2d');
    g.drawImage(tex.image, 0, 0, w, h); const px = g.getImageData(0, 0, w, h);
    const fp = document.createElement('canvas'); fp.width = w; fp.height = h; const f = fp.getContext('2d');
    f.fillStyle = '#000'; f.fillRect(0, 0, w, h); f.fillStyle = '#fff'; f.beginPath();
    IMG.forEach(([u, v], i) => f[i ? 'lineTo' : 'moveTo'](u / 4096 * w, v / 3412 * h)); f.closePath(); f.fill();
    const inFp = f.getImageData(0, 0, w, h).data, d = px.data;
    fp.width = fp.height = 0;
    for (let i = 0; i < d.length; i += 4) {
      const fill = Math.abs(d[i] - 19) + Math.abs(d[i + 1] - 71) + Math.abs(d[i + 2] - 106) < 24;
      const v = !fill && inFp[i] > 127 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    g.putImageData(px, 0, 0);
    // shrink, then blur: the fade runs ~300 m and ends inside the real photo
    const c = document.createElement('canvas'); c.width = w; c.height = h; const k = c.getContext('2d');
    k.fillStyle = '#000'; k.fillRect(0, 0, w, h); k.filter = 'blur(12px)'; k.drawImage(a, 0, 0);   // ~300 m since the TRIM: the land now ends near the photo's edge
    a.width = a.height = 0;
    const b = k.getImageData(0, 0, w, h), bd = b.data;   // keep only the inner part of the blurred edge
    for (let i = 0; i < bd.length; i += 4) { const v = Math.max(0, Math.min(255, (bd[i] - 128) * 2)); bd[i] = bd[i + 1] = bd[i + 2] = v; }
    k.putImageData(b, 0, 0);
    return new THREE.CanvasTexture(c);
  })();
  photoMat.extensions = { derivatives: true };
  // Hybrid uses the same terrain and map slot as Photo. The quarter-size
  // mask retains the old pavement mix as a fallback while paint loads.
  const URBAN = { map: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, on: { value: 1 },
    pavement: { value: 1 }, shade: { value: new THREE.Vector2(0.72, 0.32) } };
  URBAN.map.value.needsUpdate = true;
  const groundShader = (WATER_GLSL, mask) => sh => {
    sh.uniforms.fadeMap = { value: fadeTex }; sh.uniforms.waterMap = { value: mask }; waterUniforms(sh);
    sh.uniforms.urbanMap = URBAN.map; sh.uniforms.urbanOn = URBAN.on; sh.uniforms.shadeStrength = URBAN.shade;
    sh.uniforms.pavementMix = URBAN.pavement;
    sh.vertexShader = 'varying vec3 vWW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform sampler2D fadeMap;\nuniform sampler2D waterMap;\nuniform sampler2D urbanMap;\nuniform float urbanOn, pavementMix;\nuniform vec2 shadeStrength;\nvarying vec3 vWW;\n' + GRADE_GLSL + WATER_GLSL + HAZE_GLSL + sh.fragmentShader.replace('void main() {', WATER_MAIN).replace('#include <color_fragment>',
      '#ifdef USE_COLOR\n  diffuseColor.rgb = mix(vColor, diffuseColor.rgb, texture2D(fadeMap, vUv).r);\n#endif\n' +
      `  {
        vec3 urban = texture2D(urbanMap, vUv).rgb * urbanOn;
        if (pavementMix > 0.0) {
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 pavement = mix(vec3(0.265, 0.255, 0.232), vec3(lum), 0.27);
          diffuseColor.rgb = mix(diffuseColor.rgb, pavement, urban.r * 0.86);
        }
        diffuseColor.rgb *= 1.0 - vec3(1.0, 0.94, 0.83) * min(0.66, dot(urban.gb, shadeStrength));
      }`)
      .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', 'outgoingLight = gradeGround(diffuseColor.rgb, outgoingLight);\n  { vec4 wm = texture2D(waterMap, vUv); if (wm.r > 0.004) outgoingLight = mix(outgoingLight, waterShade(outgoingLight, vWW, wm.g), wm.r); }\n  outgoingLight = hazeOver(shadeOver(outgoingLight, vWW), vWW);\n  gl_FragColor = vec4( outgoingLight, diffuseColor.a );');   // r128 has no output_fragment chunk
  };
  photoMat.onBeforeCompile = groundShader(WATER_GLSL, waterTex);
  // Terrain in tiles (perf, 2026-11-03): the same one grid and the same shared vertex data, split into ~1.5 km tiles so
  // the renderer skips tiles outside the view. Nothing changes on screen. Each tile's bounds are set by hand
  // (three's own bounds would cover the whole grid) and refreshed when the exaggeration changes.
  const TILE = 150;                                         // quads per tile side (10 m cells)
  const ground = new THREE.Group(); ground.name = 'ground'; ground.material = photoMat; scene.add(ground);
  const tiles = [];
  for (let ty = 0; ty < NY - 1; ty += TILE) for (let tx = 0; tx < NX - 1; tx += TILE) {
    const x1 = Math.min(NX - 1, tx + TILE), y1 = Math.min(NY - 1, ty + TILE);
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.attributes[name]);
    g.boundingSphere = new THREE.Sphere();
    const m = new THREE.Mesh(g, photoMat); m.userData.tile = { tx, ty, x1, y1 }; m.renderOrder = 1; ground.add(m); tiles.push(m);
  }
  // ---- ground detail by distance (2026-11-04, perf): at map range a 10 m cell is about a pixel, so past GROUND_MID a tile
  //      uses every 2nd grid point and past GROUND_FAR every 4th. Display only: heights, sight lines and clicks still use the
  //      10 m grid. Distances are 'effective', like the trees': they shrink with zoom and grow with screen height, so a change
  //      happens at the same size on screen. Vertices are shared, so a level costs only its index list, made on first use.
  //      Where a tile meets a coarser neighbour its outer ring is rebuilt to the neighbour's points, so no crack opens.
  const GROUND = (() => {
    const Q = LITE ? 0.5 : 1, GROUND_MID = 3500 * Q, GROUND_FAR = 8500 * Q, BAND = 1.1, T45 = Math.tan(Math.PI / 8);
    const COLS = Math.ceil((NX - 1) / TILE), wanted = d => d < GROUND_MID ? 1 : d < GROUND_FAR ? 2 : 4;
    const stops = (a, b, s) => { const o = []; for (let v = a; v < b; v += s) o.push(v); o.push(b); return o; };
    function level(m, s) {                     // index list for stride s: the inner cells, then room for the outer ring
      const L = m.userData.levels || (m.userData.levels = {}); if (L[s]) return L[s];
      const { tx, ty, x1, y1 } = m.userData.tile, xs = stops(tx, x1, s), ys = stops(ty, y1, s), idx = new Uint32Array((xs.length - 1) * (ys.length - 1) * 6);
      let k = 0;
      for (let j = 1; j < ys.length - 2; j++) for (let i = 1; i < xs.length - 2; i++) {
        const a = ys[j] * NX + xs[i], b = ys[j + 1] * NX + xs[i], c = ys[j + 1] * NX + xs[i + 1], d = ys[j] * NX + xs[i + 1];
        idx[k++] = a; idx[k++] = b; idx[k++] = d; idx[k++] = b; idx[k++] = c; idx[k++] = d;   // PlaneGeometry's own winding
      }
      return L[s] = { attr: new THREE.BufferAttribute(idx, 1), ring: k, xs, ys, used: k };
    }
    function setLevel(m, s, N, E, S, W) {      // N, E, S, W: the stride each outer edge must use (this tile's, or a coarser neighbour's)
      const Lv = level(m, s), { xs, ys, ring } = Lv, idx = Lv.attr.array, { tx, ty, x1, y1 } = m.userData.tile;
      const nx = xs.length - 1, ny = ys.length - 1; let k = ring;
      const tri = (ax, ay, bx, by, cx, cy) => {   // always the same facing as PlaneGeometry's triangles
        const flip = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0;
        idx[k++] = ay * NX + ax; idx[k++] = (flip ? cy : by) * NX + (flip ? cx : bx); idx[k++] = (flip ? by : cy) * NX + (flip ? bx : cx);
      };
      // one side of the ring: the outer edge's points against the first inner row's, always advancing the one that lags
      const side = (outer, inner, outerAt, innerAt) => {
        let i = 0, j = 0;
        while (i < outer.length - 1 || j < inner.length - 1) {
          const [ax, ay] = outerAt(outer[i]), [cx, cy] = innerAt(inner[j]);
          if (j === inner.length - 1 || (i < outer.length - 1 && outer[i + 1] <= inner[j + 1])) { const [bx, by] = outerAt(outer[++i]); tri(ax, ay, bx, by, cx, cy); }
          else { const [dx, dy] = innerAt(inner[++j]); tri(ax, ay, cx, cy, dx, dy); }
        }
      };
      const ix = xs.slice(1, nx), iy = ys.slice(1, ny);
      side(stops(tx, x1, N), ix, x => [x, ty], x => [x, ys[1]]);
      side(stops(tx, x1, S), ix, x => [x, y1], x => [x, ys[ny - 1]]);
      side(stops(ty, y1, W), iy, y => [tx, y], y => [xs[1], y]);
      side(stops(ty, y1, E), iy, y => [x1, y], y => [xs[nx - 1], y]);
      Lv.attr.updateRange.offset = ring; Lv.attr.updateRange.count = Math.max(k, Lv.used) - ring; Lv.attr.needsUpdate = true; Lv.used = k;
      m.geometry.setIndex(Lv.attr); m.geometry.setDrawRange(0, k);
    }
    const near = (m, c) => Math.max(0, c.position.distanceTo(m.geometry.boundingSphere.center) - m.geometry.boundingSphere.radius);
    const key = new Array(tiles.length).fill(''), now = new Array(tiles.length).fill(1);
    function fit() {                           // apply the strides in 'now', with each edge matched to its neighbour
      tiles.forEach((m, n) => {
        const s = now[n], at = (dc, dr) => { const c = n % COLS + dc, q = n + dc + dr * COLS; return c < 0 || c >= COLS || q < 0 || q >= tiles.length ? s : Math.max(s, now[q]); };
        const N = at(0, -1), E = at(1, 0), S = at(0, 1), W = at(-1, 0), k = s + ',' + N + ',' + E + ',' + S + ',' + W;
        if (k !== key[n]) { key[n] = k; setLevel(m, s, N, E, S, W); }
      });
    }
    fit();
    function update(cams) {
      const px = 800 / Math.max(400, renderer.domElement.height), vs = vsMesh.visible && VS.op ? toLocal(VS.op.e, VS.op.n) : null;
      tiles.forEach((m, n) => {
        let d = Infinity; for (const c of cams) d = Math.min(d, near(m, c) * Math.tan(c.fov * Math.PI / 360) / T45 * px);
        // the viewshed overlay is drawn on the full 10 m grid, so the ground under it has to match or the overlay breaks up
        if (vs) { const b = m.geometry.boundingSphere; if (Math.hypot(b.center.x - vs.x, b.center.z - vs.z) - b.radius < VS.range) { now[n] = 1; return; } }
        const hi = wanted(d), lo = wanted(d / BAND);     // inside the band around a change, stay put so the level doesn't flicker
        if (now[n] < lo || now[n] > hi) now[n] = hi;
      });
      fit();
    }
    return { update, debug: { now, wanted } };
  })();
  window.__ground = GROUND;
  function tileBounds() {
    const P = geo.attributes.position;
    for (const m of tiles) {
      const { tx, ty, x1, y1 } = m.userData.tile; let lo = Infinity, hi = -Infinity;
      for (let iy = ty; iy <= y1; iy += 2) for (let ix = tx; ix <= x1; ix += 2) { const y = P.getY(iy * NX + ix); if (y < lo) lo = y; if (y > hi) hi = y; }
      const a = iy0 => iy0 * NX, p0 = new THREE.Vector3(P.getX(a(ty) + tx), lo, P.getZ(a(ty) + tx)), p1 = new THREE.Vector3(P.getX(a(y1) + x1), hi, P.getZ(a(y1) + x1));
      m.geometry.boundingSphere.center.copy(p0).add(p1).multiplyScalar(0.5); m.geometry.boundingSphere.radius = p0.distanceTo(p1) / 2 + 30;
    }
  }
  Object.defineProperty(ground, 'material', { get() { return tiles[0].material; }, set(v) { for (const m of tiles) m.material = v; } });
  // open ocean beyond the data, in the photo's deep-water colour, so the horizon is sea rather than void
  sky.name = 'sky'; scene.add(sky);
  const seaMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(OCEAN).convertSRGBToLinear() });
  seaMat.extensions = { derivatives: true };
  const seaShader = WATER_GLSL => sh => {
    waterUniforms(sh);
    sh.vertexShader = 'varying vec3 vWW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWW;\n' + WATER_GLSL + HAZE_GLSL + sh.fragmentShader.replace('void main() {', WATER_MAIN).replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
      'outgoingLight = hazeOver(waterShade(outgoingLight, vWW, 0.0), vWW);\n  gl_FragColor = vec4( outgoingLight, diffuseColor.a );');
  };
  // The swell strip is inside the terrain mesh. The offshore plane uses the existing surf shader.
  seaMat.onBeforeCompile = seaShader(waterPreview === 'swell' ? waterFragment('surf') : WATER_GLSL);
  // A hole where the terrain grid is (Lee, 2026-11-15: the reef flashed green/blue while the camera moved). The plane sits
  // 2 m under the sea-level ground, which at map range is inside the depth buffer's precision, so it poked through in
  // patches; deep water hid it, the bright reef did not. The ground covers the grid itself, so the plane is only needed
  // outside it. The hole stops 5 m inside the ground's edge, so no seam.
  const seaGeo = (() => {
    const S = 80000, hx = (NX - 1) * CELL / 2 - 5, hz = (NY - 1) * CELL / 2 - 5, sh = new THREE.Shape();
    sh.moveTo(-S, -S); sh.lineTo(S, -S); sh.lineTo(S, S); sh.lineTo(-S, S); sh.closePath();
    const hole = new THREE.Path(); hole.moveTo(-hx, -hz); hole.lineTo(-hx, hz); hole.lineTo(hx, hz); hole.lineTo(hx, -hz); hole.closePath();
    sh.holes.push(hole); return new THREE.ShapeGeometry(sh);
  })();
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -2; sea.renderOrder = 2; sea.name = 'open sea'; scene.add(sea);
  // Cool sky fill balances warm sun, keeping level ground near gradeGround's FLAT reference.
  scene.add(new THREE.HemisphereLight(0xd4e5f7, 0x302d27, 0.55));
  const sun = new THREE.DirectionalLight(0xfff7ea, 0.9);
  sun.position.copy(SUN_POSITION);
  scene.add(sun);

  // ---- overlays, rebuilt when exaggeration changes
  let mapView = false;                 // 2D Map view (set by the Fires module's setMap): grid margin labels show
  let ex = 1, onExCity = null;          // onExCity: the CITY module's exaggeration hook (set once it exists)
  const groups = { grid: new THREE.Group(), sketch: new THREE.Group() };
  groups.grid.name = '1 km grid'; groups.sketch.name = 'friendly/OP marks'; scene.add(groups.grid, groups.sketch);
  function drape(pts, lift, step) {      // densify a polyline (local x/z) and lay it on the ground
    const out = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / step));
      for (let j = 0; j < n; j++) {
        const t = j / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        out.push(new THREE.Vector3(x, heightAt(x, z) * ex + lift, z));
      }
    }
    const l = pts[pts.length - 1]; out.push(new THREE.Vector3(l.x, heightAt(l.x, l.z) * ex + lift, l.z));
    return out;
  }
  function clear(g) { while (g.children.length) { const o = g.children.pop(); o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); } }

  function buildGrid() {                 // 1 km lines over the play area: land, sea and the open sea beyond the grid
    clear(groups.grid);
    const pts = [], sea = [], keep = (x, z) => edgeAt(x, z) > 0.75 || heightAt(x, z) <= 0;   // not over the hazy edge band
    const E0 = CE + PLAY.x0, E1 = CE + PLAY.x1, N0 = CN - PLAY.z1, N1 = CN - PLAY.z0;
    // perf (2026-11-16): draped every 10 m the grid was ~280k segments and cost ~6 ms of GPU a frame, mostly over flat sea.
    // Each run is simplified so a line bends only where the ground does: a point is dropped while the straight line from
    // the last kept point stays within GRID_TOL m of it (slope window, one pass). The lines ride 4 m up, so they stay clear.
    const GRID_TOL = 1.5;
    const simplify = r => {
      const out = [r[0]]; let a = 0, lo = -Infinity, hi = Infinity;
      for (let j = a + 1; j < r.length; j++) {
        const d = j - a, s = (r[j].y - r[a].y) / d;
        if (s < lo || s > hi) { out.push(r[j - 1]); a = j - 1; lo = -Infinity; hi = Infinity; j--; continue; }   // j-1 becomes the anchor; recheck j
        lo = Math.max(lo, (r[j].y - GRID_TOL - r[a].y) / d); hi = Math.min(hi, (r[j].y + GRID_TOL - r[a].y) / d);
      }
      if (out[out.length - 1] !== r[r.length - 1]) out.push(r[r.length - 1]);
      return out;
    };
    const add = v => {
      let run = [], cls = null;
      const flush = () => { if (run.length > 1) { const s = simplify(run); for (let k = 0; k < s.length - 1; k++) (cls ? pts : sea).push(s[k], s[k + 1]); } run = []; };
      for (let k = 0; k < v.length - 1; k++) {
        const x = (v[k].x + v[k + 1].x) / 2, z = (v[k].z + v[k + 1].z) / 2;
        if (!keep(x, z)) { flush(); continue; }
        const c = heightAt(x, z) > 0;
        if (run.length && c !== cls) flush();
        if (!run.length) run.push(v[k]);
        run.push(v[k + 1]); cls = c;
      }
      flush();
    };
    for (let e = Math.ceil(E0 / 1000) * 1000; e <= E1; e += 1000) add(drape([toLocal(e, N1 - 5), toLocal(e, N0 + 5)], 4, CELL));
    for (let n = Math.ceil(N0 / 1000) * 1000; n <= N1; n += 1000) add(drape([toLocal(E0 + 5, n), toLocal(E1 - 5, n)], 4, CELL));
    groups.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xd6b25a, transparent: true, opacity: 0.45 })));
    groups.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sea),      // fainter over water
      new THREE.LineBasicMaterial({ color: 0xd6b25a, transparent: true, opacity: 0.2 })));
  }

  // map symbols share one look (Lee, 2026-11-02): friendly blue fill, dark outline; labels uppercase condensed in the
  // side's colour with a dark halo, no box — the same as the HTML .tag labels. SYM_K = sprite scale per canvas pixel.
  const SYM_K = 0.085 / 256, FRIEND = '#6fb4ff', SYM_FILL = 'rgba(111,180,255,0.92)', SYM_EDGE = '#0b1a2a';
  // Names under friendly unit and UAS symbols (Lee, 2026-11-15): HTML .tag labels like the OP names, not text painted
  // into the sprite, so every friendly label is the same size and face whatever the window height. Each follows its
  // sprite: shown only while the sprite and all its parents are visible; dropped once the sprite leaves the scene.
  const symTagBox = document.createElement('div'); symTagBox.id = 'symlabels'; document.body.insertBefore(symTagBox, document.getElementById('labels'));
  const symTags = new Map();             // sprite -> div
  function symTag(s, text) { const d = document.createElement('div'); d.className = 'tag symtag'; d.textContent = text; symTagBox.appendChild(d); symTags.set(s, d); }
  const symTagV = new THREE.Vector3();
  // Only names already approved for this view enter the layout. Measure asynchronously (no layout
  // reads in the projection loop), and reuse offsets until a symbol moves a pixel or a name changes.
  const tagInfo = new WeakMap(), pins = [], MAX_FIT_TAGS = 96;
  let pinCount = 0, layoutDirty = true;
  const tagSizes = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      const p = tagInfo.get(target);
      if (contentRect.width) { p.w = contentRect.width; p.h = contentRect.height; layoutDirty = true; }
    }
  });
  addEventListener('resize', () => { layoutDirty = true; });
  function pinTag(el, x, y) {
    let p = tagInfo.get(el);
    if (!p) {
      p = { el, w: 0, h: 16, below: el.classList.contains('symtag'), hold: el.classList.contains('holdtag') };
      tagInfo.set(el, p); tagSizes.observe(el);
    }
    if (pins[pinCount] !== p || Math.abs(x - p.lastX) >= 1 || Math.abs(y - p.lastY) >= 1) layoutDirty = true;
    p.x = x; p.y = y; pins[pinCount++] = p;
  }
  function fitTag(p, i, width) {
    p.lastX = p.x; p.lastY = p.y;
    const half = p.w / 2, gap = p.h / 2 + 14, first = p.below ? gap : -gap;
    const centre = p.x >= 0 && p.x <= width ? Math.max(half + 3, Math.min(width - half - 3, p.x)) : p.x;
    // Offset text only. Prefer its usual side, then the opposite side or beside the symbol.
    // Bound the work even on a crowded instructor map; never drop a name to make room.
    function place(x, dy) {
      const y = p.y + dy;
      for (let j = 0; j < Math.min(MAX_FIT_TAGS, pins.length); j++) {
        const q = pins[j];
        if (j < i && Math.abs(x - q.cx) < half + q.w / 2 + 4 && Math.abs(y - q.cy) < (p.h + q.h) / 2 + 3) return false;
        if (j !== i && Math.abs(x - q.x) < half + 11 && Math.abs(y - q.y) < p.h / 2 + 11) return false;
      }
      p.cx = x; p.cy = y; return true;
    }
    p.cx = p.hold ? p.x + half + 16 : centre; p.cy = p.y + (p.hold ? 0 : first);
    if (i >= MAX_FIT_TAGS) return;
    // For close pairs abreast, try the empty side first. Otherwise the first name can
    // take the only usable space above its neighbour, especially against a screen edge.
    for (let j = i + 1; j < Math.min(MAX_FIT_TAGS, pins.length); j++) {
      const q = pins[j], dx = q.x - p.x;
      if (Math.abs(p.y - q.y) >= p.h || Math.abs(dx) >= half + q.w / 2) continue;
      const side = p.x + (dx < 0 ? 1 : -1) * (half + 16);
      if (side - half >= 0 && side + half <= width && place(side, 0)) return;
      break;
    }
    if (place(p.cx, p.cy - p.y) || place(centre, -first)) return;
    if (p.x + p.w + 16 <= width && (place(p.x + half + 16, 0) || place(p.x + half, first) || place(p.x + half, -first))) return;
    if (p.x - p.w - 16 >= 0 && (place(p.x - half - 16, 0) || place(p.x - half, first) || place(p.x - half, -first))) return;
    const outer = first + Math.sign(first) * (p.h + 4);
    if (!place(centre, outer)) place(centre, -outer);
  }
  function finishTags() {
    if (pins.length !== pinCount) { pins.length = pinCount; layoutDirty = true; }
    for (let i = 0; i < pinCount; i++) {
      const p = pins[i];
      if (layoutDirty) fitTag(p, i, innerWidth);
      // Retain fractional motion between layouts so labels don't shimmer during a pan.
      const x = p.cx + (p.x - p.lastX), y = p.cy + (p.y - p.lastY);
      if (x === p.drawX && y === p.drawY) continue;
      p.drawX = x; p.drawY = y;
      p.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%, -50%)';
    }
    pinCount = 0; layoutDirty = false;
  }
  function symTagTick(cam, w, h) {
    symTagBox.hidden = !showLabels;
    if (!showLabels) return;
    const ppy = cam.projectionMatrix.elements[5] * h / 2;
    for (const [s, d] of symTags) {
      let o = s, vis = true; for (; o.parent; o = o.parent) if (!o.visible) vis = false;
      if (o.type !== 'Scene') { d.remove(); symTags.delete(s); continue; }
      if (vis) { s.getWorldPosition(symTagV).project(cam); vis = symTagV.z < 1 && Math.abs(symTagV.x) < 1.1 && Math.abs(symTagV.y) < 1.1; }
      d.style.display = vis ? '' : 'none';
      // The symbol is painted in the upper half of the sprite; fit around its centre.
      if (vis) pinTag(d, (symTagV.x + 1) / 2 * w, (1 - symTagV.y) / 2 * h - s.scale.y * ppy * 0.25);
    }
  }
  const opTex = (() => {                // observation post: filled triangle with a dark centre dot
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.lineJoin = 'round'; g.beginPath(); g.moveTo(64, 16); g.lineTo(114, 104); g.lineTo(14, 104); g.closePath();
    g.fillStyle = SYM_FILL; g.fill(); g.lineWidth = 7; g.strokeStyle = SYM_EDGE; g.stroke();
    g.beginPath(); g.arc(64, 74, 10, 0, Math.PI * 2); g.fillStyle = SYM_EDGE; g.fill();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  })();
  const tags = [];
  const labelBox = document.getElementById('labels');
  function tag(text, cls, v) { const d = document.createElement('div'); d.className = 'tag ' + cls; d.textContent = text; labelBox.appendChild(d); tags.push({ d, v }); }
  function buildSketch() {
    clear(groups.sketch); labelBox.textContent = ''; tags.length = 0;
    // Lee's KML routes and border are retired (2026-10-31); only the friendly positions are drawn
    // friendly positions: the observation-post symbol (triangle with a centre dot), screen-sized
    for (const o of SKETCH.ops) {
      const p = toLocal(o.e, o.n), g = heightAt(p.x, p.z) * ex;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: opTex, depthTest: false, transparent: true, sizeAttenuation: false }));
      s.scale.set(0.028, 0.028, 1); s.center.set(0.5, 0.15); s.renderOrder = 12; s.position.set(p.x, g + 2, p.z); groups.sketch.add(s);
      tag(o.name, 'op', new THREE.Vector3(p.x, g + 2, p.z));
    }
    labelBox.hidden = !(showLabels && groups.sketch.visible);
  }
  let showLabels = true;
  function rebuild() {
    if (window.__firesHook) window.__firesHook();
    for (let i = 0; i < NX * NY; i++) pos.setY(i, HG[i] * ex);
    pos.needsUpdate = true; geo.computeVertexNormals(); tileBounds();
    buildGrid(); buildSketch();
    if (onExCity) onExCity();
  }
  rebuild();

  // ---- camera
  const controls = new THREE.OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 150; controls.maxDistance = 40000;
  controls.enableDamping = false;       // no inertia: the view stops when the mouse or key stops (Google Earth feel)
  controls.screenSpacePanning = false;  // 3D view: pan across the ground, not up into the sky (map mode turns it on)
  // Google Earth mouse layout (Lee, 2026-11-02): left-drag moves the terrain, Shift+left-drag (or right-drag) orbits and
  // tilts; one finger pans, two fingers pinch-zoom and rotate. OrbitControls turns PAN into ROTATE when Shift/Ctrl is held.
  function setButtons(map) {
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = map ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.PAN;
    controls.touches.TWO = map ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE;
  }
  setButtons(false);
  function home() { camera.position.set(1200, 8200, 10200); controls.target.set(-2200, 0, 600); }
  home();

  // keyboard navigation in the god's-eye view: arrows / WASD pan, Shift+←/→ or Q/E orbit, Shift+↑/↓ tilt,
  // PageUp/PageDown or +/− zoom. Held keys move smoothly, scaled to distance so it feels the same at any zoom.
  const navKeys = new Set(); let navShift = false;
  const NAV_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
    'PageUp', 'PageDown', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract']);
  const navTyping = () => { const a = document.activeElement; return !!a && /INPUT|SELECT|TEXTAREA/.test(a.tagName); };
  addEventListener('keydown', e => {
    navShift = e.shiftKey;
    if (obs || navTyping() || e.ctrlKey || e.metaKey || e.altKey || !NAV_CODES.has(e.code)) return;
    navKeys.add(e.code); e.preventDefault();
  });
  addEventListener('keyup', e => { navShift = e.shiftKey; navKeys.delete(e.code); });
  addEventListener('blur', () => { navKeys.clear(); navShift = false; });
  const navOff = new THREE.Vector3(), navSph = new THREE.Spherical(), NAV_Y = new THREE.Vector3(0, 1, 0);
  // pivot reticle (Google Earth style): marks the ground point the view turns around. Shown while Shift is held (the
  // rotate modifier), while a rotate drag is moving (Shift+left or right button), and while Q/E or Shift+arrows turn the
  // view; hidden otherwise. Styled inline so it never depends on a cached trainer.css.
  const pivotRet = document.createElement('div'); pivotRet.id = 'pivot-reticle'; pivotRet.setAttribute('aria-hidden', 'true');
  const RET_PATH = '<circle r="9"/><path d="M0-15v5M0 10v5M-15 0h5M10 0h5"/>';
  pivotRet.innerHTML = '<svg viewBox="-16 -16 32 32" width="32" height="32">' +
    '<g fill="none" stroke="rgba(0,0,0,.55)" stroke-width="3.5">' + RET_PATH + '</g>' +
    '<g fill="none" stroke="#fff" stroke-width="1.6">' + RET_PATH + '</g>' +
    '<circle r="1.8" fill="#fff" stroke="rgba(0,0,0,.55)" stroke-width="1"/></svg>';
  Object.assign(pivotRet.style, { position: 'fixed', left: '0', top: '0', width: '32px', height: '32px', margin: '-16px 0 0 -16px',
    pointerEvents: 'none', zIndex: '5', opacity: '0', visibility: 'hidden', transition: 'opacity .12s' });
  document.body.appendChild(pivotRet);
  let rotDrag = null, keyTurn = false, retOn = false;   // rotDrag: { x, y, moved } while a rotate drag is held
  const retPos = new THREE.Vector3();
  canvas.addEventListener('pointerdown', e => {
    rotDrag = null;
    if (obs || !controls.enabled || !controls.enableRotate) return;
    let rot;
    if (e.pointerType === 'touch') rot = e.isPrimary && controls.touches.ONE === THREE.TOUCH.ROTATE;
    else {                              // OrbitControls swaps rotate and pan when Ctrl, Shift or Cmd is held
      const act = [controls.mouseButtons.LEFT, controls.mouseButtons.MIDDLE, controls.mouseButtons.RIGHT][e.button];
      const mod = e.ctrlKey || e.metaKey || e.shiftKey;
      rot = (act === THREE.MOUSE.ROTATE && !mod) || (act === THREE.MOUSE.PAN && mod);
    }
    if (rot) rotDrag = { x: e.clientX, y: e.clientY, moved: false };
  });
  addEventListener('pointermove', e => {
    if (!rotDrag) return;
    if (e.pointerType === 'touch' && !e.isPrimary) { rotDrag = null; return; }   // second finger: pinch/pan, not orbit
    if (!rotDrag.moved && Math.hypot(e.clientX - rotDrag.x, e.clientY - rotDrag.y) > 3) rotDrag.moved = true;
  });
  addEventListener('pointerup', () => { rotDrag = null; });
  addEventListener('pointercancel', () => { rotDrag = null; });
  function reticleTick() {
    const on = !obs && controls.enabled && controls.enableRotate && ((navShift && !navTyping()) || (rotDrag && rotDrag.moved) || keyTurn);
    if (on) {
      camera.updateMatrixWorld(); retPos.copy(controls.target).project(camera);   // this frame's camera, not last frame's
      const x = (retPos.x + 1) / 2 * canvas.clientWidth, y = (1 - retPos.y) / 2 * canvas.clientHeight;
      pivotRet.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
    if (on !== retOn) { retOn = on; pivotRet.style.opacity = on ? '1' : '0'; pivotRet.style.visibility = on ? 'visible' : 'hidden'; }
  }

  function navTick(dt) {
    const t = controls.target; keyTurn = false;
    if (navKeys.size && controls.enabled) {
      const k = c => (navKeys.has(c) ? 1 : 0);
      const up = k('ArrowUp') | k('KeyW'), dn = k('ArrowDown') | k('KeyS'), lf = k('ArrowLeft') | k('KeyA'), rt = k('ArrowRight') | k('KeyD');
      let fwd = 0, side = 0, tilt = 0, spin = k('KeyE') - k('KeyQ');
      if (navShift) { spin += rt - lf; tilt = up - dn; } else { fwd = up - dn; side = rt - lf; }
      keyTurn = !!(spin || tilt) && controls.enableRotate;
      const zoom = (k('PageDown') | k('Minus') | k('NumpadSubtract')) - (k('PageUp') | k('Equal') | k('NumpadAdd'));
      navOff.subVectors(camera.position, t);
      const dist = navOff.length();
      if (fwd || side) {                // along the ground, in the direction the camera faces (north-up in map mode)
        let fx = -navOff.x, fz = -navOff.z; const L = Math.hypot(fx, fz) || 1; fx /= L; fz /= L;
        const s = 0.5 * dist * dt;
        const dx = (fx * fwd - fz * side) * s, dz = (fz * fwd + fx * side) * s;
        t.x += dx; t.z += dz; camera.position.x += dx; camera.position.z += dz;
        navOff.subVectors(camera.position, t);
      }
      if (spin) navOff.applyAxisAngle(NAV_Y, spin * 1.2 * dt);   // map mode: update() clamps the azimuth back to north-up
      if (tilt || zoom) {
        navSph.setFromVector3(navOff);
        navSph.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, navSph.phi + tilt * 0.8 * dt));
        navSph.radius = Math.max(controls.minDistance, Math.min(controls.maxDistance, navSph.radius * Math.exp(zoom * 1.2 * dt)));
        navSph.makeSafe(); navOff.setFromSpherical(navSph);
      }
      camera.position.copy(t).add(navOff);
    }
    // the pivot stays on the ground (mouse or key pans used to leave it floating in the air or buried); the camera
    // keeps its height, so panning over a ridge does not bob the view. Never let the camera sink into the terrain.
    const g = heightAt(t.x, t.z) * ex;
    if (isFinite(g) && t.y !== g) t.y = g;
    const cg = heightAt(camera.position.x, camera.position.z) * ex + 30;
    if (camera.position.y < cg) camera.position.y = cg;
  }
  function lookAt(o) {                  // stand off the position, looking at it and past it toward the area centre
    const p = toLocal(o.e, o.n), g = heightAt(p.x, p.z) * ex;
    const away = new THREE.Vector3(p.x, 0, p.z).normalize();
    if (!isFinite(away.x)) away.set(0, 0, 1);
    controls.target.set(p.x, g, p.z);
    camera.position.set(p.x + away.x * 1300, g + 700, p.z + away.z * 1300);
  }
  const list = document.getElementById('oplist');
  function fillOpList() {
    list.textContent = '';
    SKETCH.ops.forEach((o, i) => {
      const row = document.createElement('div'); row.className = 'oprow';
      const b = document.createElement('button'); b.id = 'op' + i;
      const n = document.createElement('span'); n.textContent = o.name;
      // the height the observer stands at (roof or ground, m above sea level); o.h is only the ground under a roof post
      let ht = o.h; try { const p = toLocal(o.e, o.n), r = CITY.ready ? CITY.roofAt(p.x, p.z, true) : null; ht = r !== null && r > heightAt(p.x, p.z) ? r : (o.h ?? heightAt(p.x, p.z)); } catch (e) { /* buildings not set up yet: refilled when they load */ }
      const h = document.createElement('span'); h.textContent = ht == null ? '' : Math.round(ht) + ' m'; h.title = 'Standing height above sea level';
      b.append(n, h); b.title = o.note || ''; b.addEventListener('click', () => { if (obs) leaveObserver(); lookAt(o); });
      const cam = o.kind === 'camera';
      const s = document.createElement('button'); s.id = 'stand' + i; s.className = 'stand'; s.textContent = cam ? 'View' : 'Stand';
      s.title = cam ? 'Watch ' + o.name + ' (pan and zoom camera)' : 'Stand at ' + o.name + ' at eye height'; s.addEventListener('click', () => enterObserver(o));
      row.append(b, s); list.appendChild(row);
    });
  }
  fillOpList();
  document.getElementById('home').addEventListener('click', () => { if (obs) leaveObserver(); home(); });

  // thick screen-space lines (vendor/fatlines.js): plain WebGL lines are always 1 px, too faint on the imagery
  const fatMats = new Set();
  function fatMat(color, width, o) {
    const m = new THREE.LineMaterial(Object.assign({ color, linewidth: width, transparent: true, depthTest: false }, o || {}));
    if (o && o.dashed) { m.defines.USE_DASH = ''; m.needsUpdate = true; }   // r128 needs the define set by hand
    m.resolution.set(innerWidth, innerHeight); fatMats.add(m); return m;
  }
  function fatLine(pts, mat, loop) {
    const a = []; for (const p of loop ? [...pts, pts[0]] : pts) a.push(p.x, p.y, p.z);
    const g = new THREE.LineGeometry(); g.setPositions(a);
    const l = new THREE.Line2(g, mat); l.computeLineDistances(); return l;
  }
  function dropFat(o) { if (!o) return; o.parent && o.parent.remove(o); o.geometry && o.geometry.dispose(); if (o.material) { fatMats.delete(o.material); o.material.dispose(); } }
  let fitCoveringFeed = () => {};
  const renderSize = new THREE.Vector2();
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.getSize(renderSize);
    if (renderSize.x !== w || renderSize.y !== h) renderer.setSize(w, h, false);
    if (FXAA) FXAA.resize();
    camera.aspect = w / h; camera.updateProjectionMatrix();
    for (const m of fatMats) m.resolution.set(w, h);
    fitCoveringFeed();
  }
  addEventListener('resize', resize); resize();



  // ---- viewshed: radial sweep over the height grid, with earth curvature and standard refraction
  const VS = { op: null, eye: 1.8, tgt: 2.5, range: 10000 };
  const vis = new Uint8Array(NX * NY);            // 0 beyond range, 1 hidden, 2 visible
  const vsCanvas = document.createElement('canvas'); vsCanvas.width = NX; vsCanvas.height = NY;
  const vsCtx = vsCanvas.getContext('2d'), vsImg = vsCtx.createImageData(NX, NY);
  const vsTex = new THREE.CanvasTexture(vsCanvas); vsTex.magFilter = THREE.NearestFilter;
  const vsMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: vsTex, alphaMap: clipTex, alphaTest: 0.5, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  vsMesh.visible = false; vsMesh.name = 'viewshed'; scene.add(vsMesh);
  const R_EARTH = 6371000, K_REFR = 0.13, NEAR = 60;
  // HB = what blocks sight: the ground, raised to building roofs and tree tops where those layers are on (CITY sets it)
  const HB = new Float32Array(H);
  let standAt = (x, z) => heightAt(x, z);      // ground or roof under a position (CITY replaces it)
  function viewshed(ox, oz, eye, tgt, range) {
    // Pass 1: march rays outward and record the steepest ground slope seen so far along each ray.
    // Pass 2: judge every cell against the one ray that points straight at it, so a cell is never
    // called visible because a neighbouring ray happened to graze it.
    vis.fill(0);
    const h0 = standAt(ox, oz) + eye;
    const nRays = Math.ceil(2 * Math.PI * range / CELL * 1.25), SUB = 2, steps = Math.ceil(range / CELL) * SUB;
    const c0 = (ox + HW) / CELL - 0.5, r0 = (oz + HH) / CELL - 0.5, oc = Math.round(c0), orr = Math.round(r0);
    if (!viewshed.buf || viewshed.buf.length < nRays * (steps + 1)) viewshed.buf = new Float32Array(nRays * (steps + 1));
    const M = viewshed.buf, curv = (1 - K_REFR) / (2 * R_EARTH);
    for (let k = 0; k < nRays; k++) {
      const a = 2 * Math.PI * k / nRays, dc = Math.cos(a) / SUB, dr = Math.sin(a) / SUB, base = k * (steps + 1);
      let maxS = -Infinity; M[base] = maxS;
      for (let s = 1; s <= steps; s++) {
        const c = Math.round(c0 + dc * s), r = Math.round(r0 + dr * s);
        if (c < 0 || r < 0 || c >= NX || r >= NY) { for (let q = s; q <= steps; q++) M[base + q] = maxS; break; }
        const d = s * CELL / SUB, g = (c === oc && r === orr ? H : HB)[r * NX + c] - d * d * curv;   // the observer's own cell never blocks
        M[base + s] = maxS;                      // what blocks the view of anything at step s (cells before it)
        const sG = (g - h0) / d; if (sG > maxS) maxS = sG;
      }
    }
    const rc = Math.ceil(range / CELL);
    for (let r = Math.max(0, Math.floor(r0 - rc)); r <= Math.min(NY - 1, Math.ceil(r0 + rc)); r++) {
      for (let c = Math.max(0, Math.floor(c0 - rc)); c <= Math.min(NX - 1, Math.ceil(c0 + rc)); c++) {
        const dcl = c - c0, drl = r - r0, dCells = Math.hypot(dcl, drl);
        if (dCells < 0.5 || dCells * CELL > range) continue;
        let a = Math.atan2(drl, dcl); if (a < 0) a += 2 * Math.PI;
        const k = Math.round(a / (2 * Math.PI) * nRays) % nRays, s = Math.min(steps, Math.max(1, Math.round(dCells * SUB)));
        const d = dCells * CELL, i = r * NX + c, sT = (H[i] + tgt - d * d * curv - h0) / d;
        let blocked = sT < M[k * (steps + 1) + s];
        // near field: walk the exact line through the first 60 m, where ground right beside the observer decides most
        if (!blocked) {
          const nearCells = Math.min(dCells - 0.75, NEAR / CELL);
          for (let q = 0.1; q <= nearCells; q += 0.1) {
            const t2 = q / dCells, cc = Math.round(c0 + dcl * t2), rr = Math.round(r0 + drl * t2);
            if (cc === c && rr === r) break;
            const dd = q * CELL; if (dd < CELL) continue;
            if (!(cc === oc && rr === orr) && (HB[rr * NX + cc] - h0) / dd > sT) { blocked = true; break; }
          }
        }
        vis[i] = blocked ? 1 : 2;
      }
    }
    const px = vsImg.data;
    for (let i = 0; i < NX * NY; i++) {
      const v = vis[i], o = i * 4;
      if (v === 2) { px[o + 3] = 0; }
      else if (v === 1) { px[o] = 200; px[o + 1] = 64; px[o + 2] = 44; px[o + 3] = 120; }
      else { px[o] = 27; px[o + 1] = 31; px[o + 2] = 26; px[o + 3] = 150; }
    }
    vsCtx.putImageData(vsImg, 0, 0); vsTex.needsUpdate = true;
  }
  function visAt(x, z) {
    const c = Math.round((x + HW) / CELL - 0.5), r = Math.round((z + HH) / CELL - 0.5);
    return (c < 0 || r < 0 || c >= NX || r >= NY) ? 0 : vis[r * NX + c];
  }
  const covEl = document.getElementById('cov');
  function coverage() {
    covEl.textContent = '';
    if (!VS.op) return;
    const enemy = (window.__opfor ? window.__opfor.groups : []).map(g => ({ name: g.name, pts: window.__opfor.pathEN(g).map(q => [q.e, q.n]) })).filter(r => r.pts.length >= 2);
    if (!enemy.length) { const p0 = document.createElement('p'); p0.className = 'hint'; p0.textContent = 'No enemy routes yet: draw OPFOR groups to see how much of each route ' + VS.op.name + ' can see.'; covEl.appendChild(p0); return; }
    for (const rt of enemy) {
      let seen = 0, total = 0;
      const p = rt.pts.map(q => toLocal(q[0], q[1]));
      for (let k = 0; k < p.length - 1; k++) {
        const L = Math.hypot(p[k + 1].x - p[k].x, p[k + 1].z - p[k].z), n = Math.max(1, Math.ceil(L / 10));
        for (let j = 0; j < n; j++) {
          const x = p[k].x + (p[k + 1].x - p[k].x) * j / n, z = p[k].z + (p[k + 1].z - p[k].z) * j / n, v = visAt(x, z);
          if (v) { total++; if (v === 2) seen++; }
        }
      }
      const pc = total ? Math.round(100 * seen / total) : 0;
      const row = document.createElement('div');
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = rt.name;
      const bar = document.createElement('span'); bar.className = 'bar'; const fill = document.createElement('i'); fill.style.width = pc + '%'; bar.appendChild(fill);
      const pcs = document.createElement('span'); pcs.className = 'pc'; pcs.textContent = total ? pc + '%' : 'out';
      row.title = total ? rt.name + ': ' + pc + '% of the route in range is visible' : rt.name + ': beyond range';
      row.append(nm, bar, pcs); covEl.appendChild(row);
    }
    const cap = document.createElement('p'); cap.className = 'hint'; cap.style.margin = '2px 0 0';
    cap.textContent = 'Share of each OPFOR route, within range, where a vehicle is visible from ' + VS.op.name + '.';
    covEl.appendChild(cap);
  }
  function runViewshed() {
    if (!VS.op) { vsMesh.visible = false; covEl.textContent = ''; viewshed.buf = null; return; }
    const p = toLocal(VS.op.e, VS.op.n), t0 = performance.now();
    viewshed(p.x, p.z, VS.eye, VS.tgt, VS.range);
    window.__vsMs = performance.now() - t0;
    vsMesh.visible = true; coverage();
  }
  const vsSel = document.getElementById('vs-op');
  function fillVsSel() {
    for (const o of [...vsSel.options]) if (o.value !== '') o.remove();
    SKETCH.ops.forEach((o, i) => { const opt = document.createElement('option'); opt.value = String(i); opt.textContent = o.name; vsSel.appendChild(opt); });
  }
  fillVsSel();
  vsSel.addEventListener('change', () => { VS.op = vsSel.value === '' ? null : SKETCH.ops[+vsSel.value]; runViewshed(); });
  // a new list of friendly positions (a room's student gets the instructor's): redraw the symbols, the OP list and the viewshed menu
  setOps = a => {
    if (!validOps(a) || JSON.stringify(a) === JSON.stringify(SKETCH.ops)) return;
    if (obs) leaveObserver();
    SKETCH.ops = a; buildSketch(); fillOpList(); fillVsSel(); vsSel.value = ''; VS.op = null; runViewshed();
  };
  function pair(a, b, onA, onB) {
    const A = document.getElementById(a), B = document.getElementById(b);
    A.addEventListener('click', () => { A.setAttribute('aria-pressed', 'true'); B.setAttribute('aria-pressed', 'false'); onA(); runViewshed(); });
    B.addEventListener('click', () => { B.setAttribute('aria-pressed', 'true'); A.setAttribute('aria-pressed', 'false'); onB(); runViewshed(); });
  }
  pair('vs-stand', 'vs-prone', () => { VS.eye = 1.8; }, () => { VS.eye = 0.5; });
  pair('vs-veh', 'vs-gnd', () => { VS.tgt = 2.5; }, () => { VS.tgt = 0; });
  pair('vs-5', 'vs-10', () => { VS.range = 5000; }, () => { VS.range = 10000; });

  // Optional, static paint only. Never gate either terrain or routing on this file.
  const streetPaint = load('streets.json', 'json').then(data => {
    const coord = n => Number.isInteger(n) && Math.abs(n) < 100000;
    const valid = (list, size, check) => Array.isArray(list) && list.every(r =>
      Array.isArray(r) && r.length === size && coord(r[0]) && coord(r[1]) && check(r));
    if (!valid(data.crossings, 2, () => true) ||
        !valid(data.facades, 4, r => coord(r[2]) && (r[3] === 'deck' || r[3] === 'shed')) ||
        !valid(data.rows, 5, ([x, z, a, b, n]) => coord(a) && coord(b) && Number.isInteger(n) &&
          Math.abs(n) >= 3 && Math.abs(n) <= 500 && Math.abs(Math.hypot(a - x, b - z) - 27 * Math.abs(n)) < 2)) {
      throw new Error('Unexpected street paint format');
    }
    if (!valid(data.landmarks, 4, r => coord(r[2]) && ['iolani', 'hale', 'royal', 'convention'].includes(r[3]))) {
      data.landmarks = []; // older exports still have usable crossings and parking
    }
    return data;
  }).catch(e => { console.warn('Using unmarked streets:', e.message); return null; });
  const paintWithinBudget = () => Promise.race([streetPaint, new Promise(resolve => setTimeout(resolve, 200, null))]);

  // ---- CITY: lidar buildings and trees (data/city.json, built by Trainer\pipeline\build_city.py, pack_city.py, then
  //      simplify_city.py, which joins each building's height bands into one block: 40% fewer triangles, 2026-11-14).
  //      Loads after the terrain is up. Buildings: one mesh per 1 km square, light baked into vertex colours.
  //      Trees: one instanced crown each. Both feed the viewshed through HB when their layer is on.
  const CITY = (() => {
    const grp = new THREE.Group(); grp.name = 'city'; grp.visible = false; scene.add(grp);
    const bGrp = new THREE.Group(), tGrp = new THREE.Group(); bGrp.name = 'buildings'; tGrp.name = 'trees'; grp.add(bGrp, tGrp);
    const st = { buildings: true, trees: true, ready: false, parts: 0, trees_n: 0, ms: 0 };
    let roofStyle = 'plain';   // Display > Roofs: Plain (default) or Photo
    let OB = null, OT = null;                       // 10 m blocking grids, metres (0 = nothing)
    const idx = new Map(); const IDX = 50;          // 50 m buckets of building parts, for roofAt()
    let P = [];                                     // parts: { r: rings (dm), top (m), x0, z0, x1, z1 }
    onExCity = () => { grp.scale.y = ex; };
    const lin = v => Math.round(255 * Math.pow(v / 255, 2.2));   // sRGB byte -> linear byte (MeshBasic colours are linear)
    const L = SUN_POSITION.clone().normalize();
    async function grid(b64) {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const raw = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if (raw.byteLength !== NX * NY * 2) throw new Error('Incorrect visibility grid size');
      const a = new Int16Array(raw), out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = a[i] / 10;
      return out;
    }
    function inRing(r, x, z) {          // x, z in dm
      let inside = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    }
    function roofAt(x, z, any) {        // highest building roof over a point (local metres), or null; any = even if Buildings are switched off
      if (!st.ready || (!st.buildings && !any)) return null;
      const list = idx.get(Math.floor(x / IDX) + ',' + Math.floor(z / IDX)); if (!list) return null;
      const X = x * 10, Z = z * 10; let best = null;
      for (const k of list) {
        const p = P[k]; if (X < p.x0 || X > p.x1 || Z < p.z0 || Z > p.z1) continue;
        if (!inRing(p.r[0], X, Z)) continue;
        let hole = false; for (let h = 1; h < p.r.length; h++) if (inRing(p.r[h], X, Z)) { hole = true; break; }
        if (!hole && (best === null || p.top > best)) best = p.top;
      }
      return best;
    }
    standAt = (x, z) => { const g = heightAt(x, z), r = roofAt(x, z); return r !== null && r > g ? r : g; };
    function blockers() {
      HB.set(H);
      if (st.ready) for (let i = 0; i < HB.length; i++) {
        if (st.buildings && OB[i] > HB[i]) HB[i] = OB[i];
        if (st.trees && OT[i] > HB[i]) HB[i] = OT[i];
      }
    }
    function area(r) { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; }
    function oriented(r, wantNeg) {     // outer rings: area < 0 so walls face out; holes: area > 0
      if ((area(r) < 0) === wantNeg) return r;
      const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o;
    }
    // Visual families only. All positions/heights are local metres. Use the centres of the
    // lidar parts rather than array indices so a re-export can reorder the city.
    const RENDER = 0, LANAI = 1, GLASS = 2, SHED = 3, CAPITOL = 4, BANK = 5, RAINBOW = 6, GARAGE = 7;
    function facade(x, z, h, span) {
      if (Math.abs(x + 2481) < 10 && Math.abs(z + 1593) < 11 && h > 22 && h < 40) return CAPITOL;
      if (Math.abs(x + 2921) < 18 && Math.abs(z + 1651) < 19 && h > 115) return BANK;
      if (Math.abs(x + 488) < 31 && Math.abs(z - 1177) < 19 && h > 80) return RAINBOW;
      if (h < 16 && span > 36 && x < -2600 && z < -400) return SHED;
      if (h > 22 && x > -1750 && z > 400) return LANAI; // Waikiki and Ala Moana
      if (h > 27 && x < -2140 && z < -900) return GLASS;
      return h > 34 ? LANAI : RENDER;
    }
    function buildBuildings(B, paint) {
      const mapped = new Map((paint?.facades || []).map(([x, z, h, type]) => [x + ',' + z + ',' + h, type === 'deck' ? GARAGE : SHED]));
      // Fit existing facade and roof profiles to named lidar parts at load
      // time. Bay spacing and apparent floor heights affect only wall UVs.
      const schemes = {
        iolani: { wall: [244, 222, 186], roof: [94, 103, 105], style: LANAI, spacing: 43, storey: 61, finish: 3 },
        hale: { wall: [239, 211, 171], roof: [153, 97, 73], style: RENDER, spacing: 39, storey: 47, finish: 3 },
        royal: { wall: [252, 179, 173], roof: [173, 117, 103], style: RENDER, spacing: 32, storey: 36, finish: 3 },
        convention: { wall: [178, 203, 201], roof: [189, 201, 196], style: BANK, spacing: 49, storey: 58, finish: 2 },
      };
      const named = new Map((paint?.landmarks || []).map(([x, z, h, name]) => [x + ',' + z + ',' + h, schemes[name]]));
      // bucket parts by 1 km square (of the first vertex) -> one mesh each
      const sq = new Map();
      for (const b of B) {
        const rings = [oriented(b[3], true)]; for (let h = 4; h < b.length; h++) rings.push(oriented(b[h], false));
        const o = rings[0]; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, gMin = Infinity;
        for (let i = 0; i < o.length; i += 2) {
          x0 = Math.min(x0, o[i]); x1 = Math.max(x1, o[i]); z0 = Math.min(z0, o[i + 1]); z1 = Math.max(z1, o[i + 1]);
          gMin = Math.min(gMin, heightAt(o[i] / 10, o[i + 1] / 10));
        }
        // base: down to the lower of the lidar ground and the 10 m terrain, so nothing floats.
        // Bridge decks (flag bit 24, from OSM): a 1.5 m slab in asphalt grey with open space under it.
        const deck = (b[2] >> 24) & 1;
        const base = deck ? b[1] / 10 - 1.5 : Math.min(b[0] / 10, gMin) - 1, top = deck ? b[1] / 10 : Math.max(b[1] / 10, base + 2.5);
        const key = Math.floor(o[0] / 10000) + ',' + Math.floor(o[1] / 10000);
        if (!sq.has(key)) sq.set(key, []);
        if (deck) { st.decks = (st.decks || 0) + 1; sq.get(key).push({ rings, base, top, rgb: 0x5c5c5a, style: RENDER }); continue; }
        const k = P.length; P.push({ r: rings, top, x0, z0, x1, z1 });
        for (let bx = Math.floor(x0 / 10 / IDX); bx <= Math.floor(x1 / 10 / IDX); bx++)
          for (let bz = Math.floor(z0 / 10 / IDX); bz <= Math.floor(z1 / 10 / IDX); bz++) {
            const key = bx + ',' + bz; if (!idx.has(key)) idx.set(key, []); idx.get(key).push(k);
          }
        const span = Math.max(x1 - x0, z1 - z0) / 10, height = (b[1] - b[0]) / 10;
        const anchor = b[3][0] + ',' + b[3][1] + ',' + b[1];
        const scheme = named.get(anchor);
        const style = scheme ? scheme.style : mapped.get(anchor) || facade((x0 + x1) / 20, (z0 + z1) / 20, height, span);
        const home = !scheme && style === RENDER && height < 10 && span < 27 && span > 6;
        const part = { rings, base, top, rgb: b[2] & 0xffffff, style, home, footprint: P[k] };
        if (scheme) part.scheme = scheme;
        // Blaisdell Arena: the lidar resolves the lower arcade, upper drum
        // and centre cap as separate parts. Reuse them, including their holes.
        if (Math.abs((x0 + x1) / 20 + 1857) < 3 && Math.abs((z0 + z1) / 20 + 667) < 3) {
          if (span > 100 && span < 110) part.arena = 'arcade';
          else if (span > 80 && span < 90) part.arena = 'drum';
          else if (span > 14 && span < 18 && height > 25) part.arena = 'cap';
        }
        sq.get(key).push(part);
      }
      // The upper 3 bits of the positive Int16 height carry style (409.5 m available).
      // Roofs up to 40 m: the NAIP photo draped on top (lit like the ground, so they match it);
      // taller roofs keep a flat colour because tall towers lean in the photo and their roof image is offset
      const wallMat = new THREE.MeshBasicMaterial({ vertexColors: true });
      wallMat.extensions = { derivatives: true };
      wallMat.onBeforeCompile = sh => {
        sh.vertexShader = 'attribute vec3 fac;\nvarying vec3 vFac;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFac = vec3(fac.xy * 0.1, fac.z);');
        sh.fragmentShader = 'varying vec3 vFac;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float kind = floor((vFac.z + 0.5) / 4096.0);
    float h = (vFac.z - kind * 4096.0) * 0.1;
    float y = vFac.y;
    vec2 pixel = fwidth(vFac.xy);
    vec3 wall = diffuseColor.rgb;
    if (h > 5.5 && y > 1.2 && y < h - 0.65) {
      bool hotel = kind == 1.0 || kind == 6.0;
      bool tower = kind == 2.0 || kind == 5.0;
      vec3 glass = wall * vec3(0.18, 0.28, 0.36) + vec3(0.009, 0.023, 0.039);
      float coverage = tower ? 0.68 : hotel ? 0.48 : kind == 4.0 ? 0.56 : kind == 7.0 ? 0.43 : 0.22;
      float detail = 1.0 - smoothstep(0.34, 1.35, max(pixel.x, pixel.y));
      vec3 distant = mix(wall, glass, coverage);
      diffuseColor.rgb = distant;
      if (detail > 0.0) {
        float bay = hotel ? 4.2 : kind == 4.0 ? 6.4 : tower ? 3.5 : 2.9;
        float x = abs(fract(vFac.x / bay) - 0.5);
        float t = fract((h - y) / (tower ? 3.85 : 3.15));
        float width = clamp(pixel.x / bay, 0.025, 0.2);
        float pane = 1.0 - smoothstep(0.42 - width, 0.42 + width, x);
        vec3 face;
        if (hotel) {
          // Recessed doors, shaded soffit and a continuous pale balcony edge.
          float slab = smoothstep(0.68, 0.82, t);
          face = mix(wall, glass, pane) * (0.64 + 0.57 * t);
          face = mix(face, wall * 1.18, slab);
          ${LITE ? '' : 'face = mix(face, wall, 0.56 * (1.0 - smoothstep(0.018, 0.053, abs(t - 0.62))));'}
        } else if (tower || kind == 4.0) {
          // Continuous fins at the bank, deep colonnade around the Capitol courtyard.
          float pier = kind == 4.0 ? 0.29 : kind == 5.0 ? 0.34 : 0.44;
          float window = 1.0 - smoothstep(pier - width, pier + width, x);
          face = mix(wall, glass * (0.72 + 0.58 * t), window);
        } else if (kind == 7.0) {
          // Opaque painted recesses; none of these openings change visibility.
          float opening = 1.0 - smoothstep(0.22, 0.30, abs(t - 0.41));
          float post = 1.0 - smoothstep(0.40, 0.47, abs(fract(vFac.x / 7.8) - 0.5));
          face = mix(wall, wall * 0.23, opening * post);
        } else if (kind == 3.0) {
          float clerestory = 1.0 - smoothstep(0.54, 0.84, abs(h - y - 1.6));
          float door = (1.0 - smoothstep(0.29, 0.34, abs(fract(vFac.x / 9.6) - 0.5))) * (1.0 - smoothstep(4.5, 4.8, y));
          face = mix(wall * (0.92 + 0.16 * x), glass, max(pane * clerestory, door * 0.68));
        } else if (h < 11.0) {
          float sill = 1.0 - smoothstep(0.16, 0.23, abs(t - 0.50));
          float trim = 1.0 - smoothstep(0.03, 0.085, abs(t - 0.27));
          face = mix(wall * (1.0 - 0.22 * trim), glass, pane * sill);
        } else {
          float window = (1.0 - smoothstep(0.22, 0.32, abs(t - 0.43))) * (1.0 - smoothstep(0.27, 0.38, x));
          face = mix(wall, glass, window * 0.83);
        }
        diffuseColor.rgb = mix(distant, face, detail);
      }
    }
    diffuseColor.rgb *= mix(0.61, 1.0, smoothstep(0.0, 6.0, y));
  }`);
      };
      const roofMat = new THREE.MeshLambertMaterial({ map: tex, color: new THREE.Color(1.08, 1.08, 1.06) });   // Photo roofs: a touch brighter than the ground
      // Photo mode uses the original world-to-NAIP projection, freeing the existing UV
      // buffer for plain-roof metres along/across each building's longest edge.
      const WP = (NX - 1) * CELL, HP = (NY - 1) * CELL, TALL = 40;
      roofMat.onBeforeCompile = sh => {
        sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>',
          `vUv = vec2(0.5) + (modelMatrix * vec4(position, 1.0)).xz / vec2(${WP.toFixed(1)}, -${HP.toFixed(1)});`);
      };
      // Plain roofs: weathered membrane sheets. Resolve seams only at rooftop scale;
      // use one broad noise octave instead of two, with no roof texture or extra mesh.
      const plainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      plainMat.extensions = { derivatives: true };
      plainMat.onBeforeCompile = sh => {
        sh.vertexShader = 'varying vec2 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vW = uv;');
        sh.fragmentShader = `varying vec2 vW;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec2 px = fwidth(vW);
    float footprint = max(px.x, px.y);
    if (footprint < 5.0) {
      float type = floor(vW.x / 4096.0 + 0.5);
      vec2 local = vec2(vW.x - type * 4096.0, vW.y);
      float wear = vnoise(local * 0.16) - 0.5;
      diffuseColor.rgb *= 1.0 + 0.24 * wear * (1.0 - smoothstep(1.0, 5.0, footprint));
      if (type == 1.0 && footprint < 0.8) {
        // Double-loaded rows with an unpainted drive aisle between them.
        vec2 lot = abs(fract(local / vec2(2.7, 16.0) + 0.5) - 0.5) * vec2(2.7, 16.0);
        float stripe = min(lot.x, lot.y);
        float mark = (1.0 - smoothstep(0.035, 0.09 + footprint * 0.5, stripe)) * step(lot.y, 5.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.73, 0.62), mark * (1.0 - smoothstep(0.16, 0.8, footprint)));
      } else if (type == 2.0 || type == 3.0) {
        // Standing seams on small homes, translucent roof lights on long sheds.
        float rib = abs(fract(local.x / 1.1) - 0.5);
        diffuseColor.rgb *= 1.0 - 0.17 * (1.0 - smoothstep(0.01, 0.09, rib)) * (1.0 - smoothstep(0.08, 0.35, footprint));
        if (type == 2.0) {
          vec2 cell = abs(fract(local / vec2(14.0, 11.0)) - 0.5);
          float strip = (1.0 - smoothstep(0.27, 0.31, cell.x)) * (1.0 - smoothstep(0.05, 0.09, cell.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.32, 0.34), strip * (1.0 - smoothstep(0.45, 1.5, footprint)));
        }
      } else if (footprint < 0.65) {
        vec2 sheet = local / vec2(2.4, 8.0);
        sheet.y += 0.5 * mod(floor(sheet.x), 2.0);
        vec2 edge = (0.5 - abs(fract(sheet) - 0.5)) * vec2(2.4, 8.0);
        float seam = 1.0 - smoothstep(0.01, 0.055 + footprint, min(edge.x, edge.y));
        float panelTone = h21(floor(sheet)) - 0.5;
        diffuseColor.rgb *= 1.0 + (0.105 * panelTone - 0.18 * seam) * (1.0 - smoothstep(0.04, 0.65, footprint));
        ${LITE ? '' : `
        if (type == 4.0) {
          // Flat service cabinet and paired fan grilles; never a physical obstacle.
          vec2 p = abs(local);
          float casing = max(p.x - 2.35, p.y - 1.14);
          float vent = length(vec2(p.x - 1.12, p.y));
          vec3 metal = mix(vec3(0.38, 0.41, 0.40), vec3(0.09, 0.12, 0.13), 1.0 - smoothstep(0.70, 0.83, vent));
          float edge = 1.0 - smoothstep(0.02, 0.14, abs(casing));
          diffuseColor.rgb = mix(diffuseColor.rgb, metal * (1.0 - edge * 0.6),
            (1.0 - smoothstep(0.04, 0.19, casing)) * (1.0 - smoothstep(0.35, 0.65, footprint)));
        }`}
      }
    }
  }`);
      };
      const rimMat = new THREE.LineBasicMaterial({ color: 0x8c8880, transparent: true, opacity: 0.45, depthWrite: false });   // faint roof edge, so a roof reads against the ground behind it
      const HOMES = [[205, 219, 199], [236, 218, 181], [207, 222, 226], [237, 204, 189], [223, 216, 196]];
      const FAC_LOW = [[226, 222, 212], [214, 204, 186], [196, 182, 158], [172, 168, 160], [190, 186, 176], [205, 196, 182], [160, 150, 136]];
      const FAC_TALL = [[238, 233, 218], [225, 229, 226], [223, 204, 183], [206, 215, 220], [230, 218, 203]];
      const OFFICE = [[170, 192, 199], [150, 175, 186], [211, 212, 206], [185, 200, 203]];
      const bayWidths = [34, 39, 46, 54];   // decimetres, ordinary lanai blocks
      const arenaWall = { arcade: [233, 219, 189], drum: [125, 147, 147], cap: [140, 148, 143] };
      const arenaRoof = { arcade: [165, 160, 143], drum: [203, 201, 188], cap: [156, 156, 146] };
      const signature = { [CAPITOL]: [237, 220, 190], [BANK]: [226, 211, 182], [RAINBOW]: [248, 244, 229] };
      const fit = (a, n) => a.length === n ? a : a.slice(0, n);
      for (const [key, list] of sq) {
        const [kx, kz] = key.split(',').map(Number), ox = kx * 10000, oz = kz * 10000;   // mesh origin, dm
        let nw = 0, nwi = 0, nrr = 0, nrri = 0, nrt = 0, nrti = 0, ne = 0;
        for (const b of list) {
          const tall = b.top - b.base > TALL;
          for (const r of b.rings) {
            const n = r.length / 2; nw += n * 4; nwi += n * 6; ne += n * 2;
            if (tall) { nrt += n; nrti += (n + 2) * 3; } else { nrr += n; nrri += (n + 2) * 3; }
          }
        }
        const pos = new Int16Array(nw * 3), colr = new Uint8Array(nw * 3), fac = new Int16Array(nw * 3), ind = new Uint32Array(nwi);
        // roofs: two sets, RR (normal: Plain or Photo) and RT (over 40 m: always Plain, towers lean in the photo)
        const mkR = (nv, ni) => ({ pos: new Int16Array(nv * 3), uv: new Float32Array(nv * 2), col: new Uint8Array(nv * 3), ind: new Uint32Array(ni), v: 0, q: 0 });
        const RR = mkR(nrr, nrri), RT = mkR(nrt, nrti);
        let v = 0, q = 0;
        const epos = new Int16Array(ne * 3); let e = 0;
        for (const b of list) {
          const R = b.rgb >> 16 & 255, G = b.rgb >> 8 & 255, Bl = b.rgb & 255;
          const yb = Math.round(b.base * 10), yt = Math.round(b.top * 10), hh = yt - yb;
          // walls: a facade colour per building (white render, tan, stone, concrete, blue-grey glass; towers lean to
          // white and glass), with a quarter of the roof colour mixed in so neighbours differ
          const wh = Math.imul((b.rgb ^ (yb * 31) ^ (yt * 7919) ^ (b.rings[0].length * 104729)) >>> 0, 2246822519) >>> 0;
          const lanai = b.style === LANAI, bayWidth = bayWidths[wh >>> 30];
          const FAC = b.home ? HOMES : b.style === GLASS ? OFFICE : hh > 300 ? FAC_TALL : FAC_LOW;
          const scheme = b.scheme;
          const fc = scheme?.wall || arenaWall[b.arena] || signature[b.style] || FAC[wh % FAC.length];
          const fl = 0.92 + ((wh >> 10) & 63) / 63 * 0.16, tint = scheme ? 0.08 : 0.25;
          const wr = (fc[0] * (1-tint) + R * tint) * fl, wg = (fc[1] * (1-tint) + G * tint) * fl, wb = (fc[2] * (1-tint) + Bl * tint) * fl;
          const facadeH = scheme ? 13 + Math.round(Math.max(1, Math.round(hh / scheme.storey)) * (b.style === BANK ? 38.5 : 31.5)) : hh;
          let longest = 0, east = 1, south = 0;
          for (const r of b.rings) {
            const n = r.length / 2; let u = 0;
            for (let i = 0; i < n; i++) {           // walls: 4 vertices per edge, flat shade from the sun
              const j = (i + 1) % n, ax = r[2 * i] - ox, az = r[2 * i + 1] - oz, bx = r[2 * j] - ox, bz = r[2 * j + 1] - oz;
              const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
              if (r === b.rings[0] && len > longest) { longest = len; east = dx / len; south = dz / len; }
              // Bake cool sky fill and warm direct light once per wall, in the existing colour bytes.
              const sunward = Math.max(0, (-dz / len) * L.x + (dx / len) * L.z);
              const c = [lin(wr * (0.455 + 0.65 * sunward)), lin(wg * (0.48 + 0.60 * sunward)), lin(wb * (0.52 + 0.52 * sunward))];
              // Warm end panels on the hotel slab, not on its long balcony elevations.
              if (b.style === RAINBOW && Math.abs(dz) > Math.abs(dx)) { c[1] *= 0.59; c[2] *= 0.38; }
              let u0 = u % 30000, u1 = u0 + Math.round(len), profile = b.style * 4096 + hh;
              u += Math.round(len);
              // Fit whole bays between corners. Short returns become solid
              // piers or punched windows instead of sliced balcony grids.
              if (scheme) {
                const bay = lanai ? 42 : b.style === BANK ? 35 : 29;
                profile = len < 20 ? 0 : b.style * 4096 + facadeH;
                u0 = 0; u1 = bay * Math.max(1, Math.round(len / scheme.spacing));
              } else if (b.arena) {
                // Use the existing colonnade and glass profiles with whole
                // structural bays on each facet, not rows of hotel windows.
                const lower = b.arena === 'arcade';
                profile = b.arena === 'cap' ? 0 : (lower ? CAPITOL : BANK) * 4096 + hh;
                const bay = lower ? 64 : 35;
                u0 = 0; u1 = bay * Math.max(1, Math.round(len / (lower ? 52 : 30)));
              } else if (lanai || b.style === RAINBOW) {
                const end = b.style === RAINBOW ? Math.abs(dz) > Math.abs(dx)
                  : len < Math.min(210, Math.max(b.footprint.x1 - b.footprint.x0, b.footprint.z1 - b.footprint.z0) * 0.46);
                if (end || len < 32) {
                  profile = len < 54 || b.style === RAINBOW || (wh & 8) ? 0 : hh;
                  if (lanai) { c[0] *= 0.88; c[1] *= 0.85; c[2] *= 0.81; }
                } else {
                  u0 = 0; u1 = 42 * Math.max(1, Math.round(len / (lanai ? bayWidth : 42)));
                }
              }
              for (const [x, y, z, uu, hy] of [[ax, yb, az, u0, 0], [bx, yb, bz, u1, 0], [bx, yt, bz, u1, facadeH], [ax, yt, az, u0, facadeH]]) {
                pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; colr.set(c, v * 3);
                fac[v * 3] = uu; fac[v * 3 + 1] = hy; fac[v * 3 + 2] = profile; v++;
              }
              const a = v - 4; ind.set([a, a + 1, a + 2, a, a + 2, a + 3], q); q += 6;
              epos.set([ax, yt + 2, az, bx, yt + 2, bz], e * 3); e += 2;   // roof rim, 0.2 m up
            }
          }
          // roof: earcut over the outer ring with its holes
          const outer = [], holes = [], all = [];
          const toV = r => { const a = []; for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i], r[i + 1])); return a; };
          b.rings.forEach((r, h) => { const pts = toV(r); (h ? holes.push(pts) : outer.push(...pts)); all.push(...pts); });
          const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
          // plain tone: the photo colour, a third of the way to grey, lifted, then varied per building
          const hsh = Math.imul((b.rgb ^ (yt * 7919) ^ (all.length * 104729)) >>> 0, 2654435761) >>> 0;
          const gr = (R + G + Bl) / 3, vb = 0.86 + (hsh & 255) / 255 * 0.3, warm = ((hsh >> 8) & 255) / 255 - 0.5;
          // Roll off the bright end so sunlit concrete keeps its variation instead of clipping to white.
          const tone = c => {
            const v = ((c * 0.65 + gr * 0.35) * 1.12 + 10) * vb;
            return Math.max(0, Math.min(232, v > 178 ? 178 + (v - 178) * 0.46 : v));
          };
          const rc = scheme ? scheme.roof.map(v => lin(v * (.76 + vb * .24))) :
            b.style === GARAGE ? [49, 49, 46] : [lin(tone(R + warm * 14)), lin(tone(G)), lin(tone(Bl - warm * 14))];
          const box = b.footprint;
          const cx = box ? (box.x0 + box.x1) / 2 : ox, cz = box ? (box.z0 + box.z1) / 2 : oz;
          // Each 4096 m UV band is one roof finish. Keep equipment away from edges,
          // holes, low roofs and special landmarks. Bridge decks have no footprint.
          let finish = scheme ? scheme.finish : b.style === GARAGE ? 1 : b.style === SHED ? 2 : b.home ? 3 : 0;
          if (!LITE && box && !finish && b.style <= GLASS && hh > 125 && b.rings.length === 1 &&
              longest > 160 && inRing(b.rings[0], cx, cz) && !(wh & 1)) {
            const clear = all.every((p, i) => {
              const q = all[(i + 1) % all.length], dx = q.x - p.x, dz = q.y - p.y;
              const t = THREE.MathUtils.clamp(((cx - p.x) * dx + (cz - p.y) * dz) / (dx * dx + dz * dz || 1), 0, 1);
              return Math.hypot(p.x + t * dx - cx, p.y + t * dz - cz) > 30;
            });
            if (clear) finish = 4;
          }
          const A = b.top - b.base > TALL ? RT : RR, s0 = A.v;
          for (const p of all) {
            A.pos[A.v * 3] = p.x - ox; A.pos[A.v * 3 + 1] = yt; A.pos[A.v * 3 + 2] = p.y - oz;
            const dx = (p.x - cx) / 10, dz = (p.y - cz) / 10;
            A.uv[A.v * 2] = finish * 4096 + dx * east + dz * south;
            A.uv[A.v * 2 + 1] = dz * east - dx * south;
            if (b.arena) {
              // Bake a soft directional roll across the annular roof using
              // its existing inner and outer vertices. Preserve Photo UVs.
              const roll = b.arena === 'drum'
                ? 1.06 - Math.hypot(dx, dz) * 0.002 - (dx * .86 + dz * .51) * 0.0024 : 1;
              A.col.set(arenaRoof[b.arena].map(v => lin(v * roll)), A.v * 3);
            } else A.col.set(rc, A.v * 3);
            A.v++;
          }
          for (const t of tris) { A.ind.set([s0 + t[0], s0 + t[2], s0 + t[1]], A.q); A.q += 3; }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(fit(pos, v * 3), 3));
        g.setAttribute('color', new THREE.BufferAttribute(fit(colr, v * 3), 3, true));
        g.setAttribute('fac', new THREE.BufferAttribute(fit(fac, v * 3), 3));
        g.setIndex(new THREE.BufferAttribute(fit(ind, q), 1));
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, wallMat); m.scale.setScalar(0.1); m.position.set(ox / 10, 0, oz / 10);
        bGrp.add(m);
        for (const [A, tall] of [[RR, false], [RT, true]]) {
          if (!A.v) continue;
          const rg = new THREE.BufferGeometry();
          rg.setAttribute('position', new THREE.BufferAttribute(fit(A.pos, A.v * 3), 3));
          rg.setAttribute('uv', new THREE.BufferAttribute(fit(A.uv, A.v * 2), 2));
          rg.setAttribute('color', new THREE.BufferAttribute(fit(A.col, A.v * 3), 3, true));
          const nrm = new Int8Array(A.v * 3); for (let k = 0; k < A.v; k++) nrm[k * 3 + 1] = 127;
          rg.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
          rg.setIndex(new THREE.BufferAttribute(fit(A.ind, A.q), 1));
          rg.computeBoundingSphere();
          const rm = new THREE.Mesh(rg, tall || roofStyle === 'plain' ? plainMat : roofMat); rm.scale.setScalar(0.1); rm.position.set(ox / 10, 0, oz / 10);
          if (!tall) rm.userData = { roofStyle: true, plain: plainMat, photo: roofMat };
          bGrp.add(rm);
        }
        if (e) {
          const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(fit(epos, e * 3), 3));
          eg.computeBoundingSphere();
          const em = new THREE.LineSegments(eg, rimMat); em.scale.setScalar(0.1); em.position.set(ox / 10, 0, oz / 10); bGrp.add(em);
        }
      }
    }
    let groundTex = null, trimTimer;
    async function loadBake(name, w, h, deferDecode = false) {
      let url;
      try {
        const bytes = await load(name, 'blob');
        // Keep only compressed bytes during the city build. The full-size
        // WebP expands to 53 MiB and isn't needed to colour the trees.
        if (deferDecode) { await BOOT.mapReady; BOOT.decodingGround(true); }
        url = URL.createObjectURL(bytes);
        const img = new Image(); img.src = url; await img.decode();
        if (img.width !== w || img.height !== h) throw new Error('Unexpected dimensions');
        return img;
      } catch (e) { console.warn('Optional ' + name + ' unavailable:', e.message); return null; }
      finally {
        if (url) URL.revokeObjectURL(url);
        if (deferDecode) BOOT.decodingGround(false);
      }
    }
    // Each full-size texture can occupy ~71 MiB with mipmaps. Keep the
    // source images for re-upload but don't pin both GPU copies on phones.
    function trimGround() {
      if (photoMat.map !== tex && roofStyle === 'plain') tex.dispose();
      if (groundTex && photoMat.map !== groundTex) groundTex.dispose();
    }
    function selectGround() {
      const generated = groundTex && st.buildings && URBAN.on.value;
      photoMat.map = generated ? groundTex : tex;
      URBAN.pavement.value = generated ? 0 : 1;
      // The generated image already carries the sharp part of the cast.
      URBAN.shade.value.set(st.buildings ? (generated ? 0.19 : 0.72) : 0, st.trees ? 0.32 : 0);
      if (LITE && groundTex) {
        // Let rapid comparisons finish before evicting either map.
        clearTimeout(trimTimer); trimTimer = setTimeout(trimGround, 4000);
      }
    }
    function installMask(bake) {
      if (!bake) return;
      const start = performance.now(), sw = bake.width, shh = bake.height;
      const mask = document.createElement('canvas'); mask.width = sw; mask.height = shh;
      const ctx = mask.getContext('2d');
      ctx.drawImage(bake, 0, 0);
      bake.removeAttribute('src');
      const pixels = ctx.getImageData(0, 0, sw, shh), data = pixels.data;
      const WP = (NX - 1) * CELL, HP = (NY - 1) * CELL;
      for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        if (!(data[i] | data[i + 1] | data[i + 2])) continue;
        const edge = edgeAt(((x + 0.5) / sw - 0.5) * WP, ((y + 0.5) / shh - 0.5) * HP);
        if (edge >= 0.98) continue;
        const k = THREE.MathUtils.smoothstep(edge, 0.75, 0.98);
        data[i] *= k; data[i + 1] *= k; data[i + 2] *= k;
      }
      ctx.putImageData(pixels, 0, 0);
      URBAN.map.value.dispose();
      URBAN.map.value = new THREE.CanvasTexture(mask);
      URBAN.map.value.minFilter = THREE.LinearFilter;
      URBAN.map.value.generateMipmaps = false;
      st.groundMs[0] = Math.round(performance.now() - start);
    }
    // Composite once into the old cleaned-photo slot. The transparent
    // source is decoded on the CPU, never bound as another WebGL map.
    function installGround(paint) {
      if (!paint) return;
      const start = performance.now(), canvas = document.createElement('canvas');
      canvas.width = paint.width; canvas.height = paint.height;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.drawImage(tex.image, 0, 0);
      ctx.drawImage(paint, 0, 0);
      paint.removeAttribute('src');
      groundTex = new THREE.CanvasTexture(canvas);
      groundTex.encoding = tex.encoding; groundTex.anisotropy = tex.anisotropy;
      selectGround();
      trimGround();
      st.groundMs[1] = Math.round(performance.now() - start);
      st.generated = true;
    }
    // ---- tree culling (perf, 2026-11-03): trees are drawn only in 250 m cells some camera (main view or an open UAS feed)
    //      can see, in three levels of detail by distance (all devices): full trees close in; past TREE_NEAR a 20-triangle
    //      crown, a 20-triangle palm and no trunk (a trunk is under a pixel wide there); past TREE_MID an 8-triangle crown;
    //      past TREE_FAR nothing. Distances are 'effective': they shrink with zoom and grow with screen height in pixels,
    //      so a swap happens at the same size on screen (~10 px crown at TREE_NEAR on a 800 px view). Lite halves them.
    const TREE_CELL = 250, TREE_Q = LITE ? 0.5 : 1, TREE_NEAR = 600 * TREE_Q, TREE_MID = 2000 * TREE_Q, TREE_FAR = 20000 * TREE_Q;
    let treeLOD = null;
    function makeTreeLOD(cats) {
      const NCX = Math.ceil(2 * HW / TREE_CELL), NCZ = Math.ceil(2 * HH / TREE_CELL), cellOf = (x, z) => Math.min(NCX - 1, Math.max(0, Math.floor((x + HW) / TREE_CELL))) + NCX * Math.min(NCZ - 1, Math.max(0, Math.floor((z + HH) / TREE_CELL)));
      const cellTop = new Float32Array(NCX * NCZ).fill(-1e9);
      for (const c of cats) {                        // master copy, grouped by cell
        const m = c.src, n = m.count, M = m.instanceMatrix.array, C = m.instanceColor ? m.instanceColor.array : null, cell = new Int32Array(n), ord = [];
        for (let i = 0; i < n; i++) { const x = M[i * 16 + 12], y = M[i * 16 + 13], z = M[i * 16 + 14]; cell[i] = cellOf(x, z); cellTop[cell[i]] = Math.max(cellTop[cell[i]], y + 40); ord.push(i); }
        ord.sort((a, b) => cell[a] - cell[b]);
        c.M = new Float32Array(n * 16); c.C = C ? new Float32Array(n * 3) : null; c.start = new Int32Array(NCX * NCZ + 1);
        ord.forEach((i, j) => { c.M.set(M.subarray(i * 16, i * 16 + 16), j * 16); if (C) c.C.set(C.subarray(i * 3, i * 3 + 3), j * 3); c.start[cell[i] + 1]++; });
        for (let k = 0; k < NCX * NCZ; k++) c.start[k + 1] += c.start[k];
      }
      const cells = []; for (let k = 0; k < NCX * NCZ; k++) if (cellTop[k] > -1e9) cells.push(k);
      const sph = new THREE.Sphere(), fr = new THREE.Frustum(), pm = new THREE.Matrix4(), last = { key: '' };
      function update(cams, force) {
        const key = cams.map(c => [c.position.x, c.position.y, c.position.z].map(v => Math.round(v / 20)).join(',') + ':' + c.quaternion.toArray().map(v => v.toFixed(2)).join(',') + ':' + Math.round(c.fov)).join('|');
        if (!force && key === last.key) return; last.key = key;
        const px = 800 / Math.max(400, renderer.domElement.height), T45 = Math.tan(Math.PI / 8);
        const frs = cams.map(c => { c.updateMatrixWorld(); const f = new THREE.Frustum(); f.setFromProjectionMatrix(pm.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)); return { c, f, k: Math.tan(c.fov * Math.PI / 360) / T45 * px }; });
        for (const c of cats) for (const t of c.tiers) if (t.mesh) t.mesh._n = 0;
        for (const k of cells) {
          const cx = (k % NCX + 0.5) * TREE_CELL - HW, cz = (Math.floor(k / NCX) + 0.5) * TREE_CELL - HH;
          sph.center.set(cx, cellTop[k] * ex * 0.5, cz); sph.radius = TREE_CELL * 0.75 + Math.max(0, cellTop[k]) * ex * 0.5;
          let d = Infinity;
          for (const q of frs) if (q.f.intersectsSphere(sph)) d = Math.min(d, Math.max(0, q.c.position.distanceTo(sph.center) - sph.radius) * q.k);
          if (d === Infinity) continue;
          for (const c of cats) {
            const a = c.start[k], b = c.start[k + 1]; if (a === b) continue;
            const t = c.tiers.find(t => d < t.to), dst = t && t.mesh; if (!dst) continue;
            dst.instanceMatrix.array.set(c.M.subarray(a * 16, b * 16), dst._n * 16); if (c.C) dst.instanceColor.array.set(c.C.subarray(a * 3, b * 3), dst._n * 3);
            dst._n += b - a;
          }
        }
        for (const c of cats) for (const { mesh: m } of c.tiers) if (m) {
          m.count = m._n; sendInst(m);
        }
      }
      return { update, cells: cells.length };
    }
    function buildTrees(T) {
      // Lumpy crowns (4 shapes, darker underneath) on trunks, coloured from the photo under each tree;
      // tall narrow trees (palms, mostly) get a thin leaning trunk and a star of drooping fronds.
      const pw = 2048, ph = 1706, pc = document.createElement('canvas'); pc.width = pw; pc.height = ph;
      const pg = pc.getContext('2d'); pg.drawImage(tex.image, 0, 0, pw, ph);
      const PX = pg.getImageData(0, 0, pw, ph).data;
      pc.width = pc.height = 0; // release the ~13 MiB backing store; PX is an independent copy
      const WP = (NX - 1) * CELL, HP = (NY - 1) * CELL;
      function photoAt(x, z) {                // average 2 x 2 photo pixels (~6 m) under a point, sRGB 0-255
        const c = Math.floor((x + WP / 2) / WP * pw), r = Math.floor((z + HP / 2) / HP * ph);
        let R = 0, G = 0, B = 0, k = 0;
        for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) {
          const cc = Math.min(pw - 1, Math.max(0, c + dc)), rr = Math.min(ph - 1, Math.max(0, r + dr)), o = (rr * pw + cc) * 4;
          R += PX[o]; G += PX[o + 1]; B += PX[o + 2]; k++;
        }
        return [R / k, G / k, B / k];
      }
      function leafColour(x, z, out, palm, seed) {
        // Keep local photo variation, with a little warm/cool variation shared by all tiers of this tree.
        let [R, G, B] = photoAt(x, z);
        // Grey paving and bright concrete beneath isolated street trees shouldn't
        // bleach their crowns. Give leafy parks more of the local photo palette.
        const green = THREE.MathUtils.clamp((G - Math.max(R, B)) / 28, 0, 1);
        const w = 0.2 + 0.22 * green, warm = ((seed >>> 16) & 255) / 255 - 0.5;
        R = R * w + ((palm ? 85 : 72) + 34 * warm) * (1 - w);
        G = G * w + (palm ? 119 : 107) * (1 - w);
        B = B * w + (58 + 10 * green - 21 * warm) * (1 - w);
        const lum = 0.3 * R + 0.59 * G + 0.11 * B, k = Math.min(1.24, Math.max(0.75, (98 + 10 * warm) / Math.max(1, lum)));
        return out.setRGB(Math.min(1, R * k / 255), Math.min(1, G * k / 255), Math.min(1, B * k / 255)).convertSRGBToLinear();
      }
      function crownGeo(seed, detail = 1) {     // detail 1: 80 triangles, 0: 20, -1: an 8-triangle octahedron
        const g = detail < 0 ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, c = new Float32Array(p.count * 3);
        const a = 3.1 + seed, b = 2.7 + seed * 0.7, d = 3.3 + seed * 1.3;
        for (let i = 0; i < p.count; i++) {
          let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const k = 1 + 0.24 * Math.sin(a * x + seed) * Math.sin(b * y + 2 * seed) * Math.sin(d * z + 3 * seed) + 0.08 * Math.sin(7 * x + 5 * z + seed);
          x *= k; y *= k; z *= k;
          if (y < -0.5) y = -0.5 + (y + 0.5) * 0.4;                    // flatter underneath
          p.setXYZ(i, x, y, z);
          // Same three LOD silhouettes. Cooler undersides and uneven sunlit
          // clusters use the existing colour bytes, not another leaf layer.
          const top = THREE.MathUtils.clamp((y + 0.6) / 1.5, 0, 1);
          const sh = 0.54 + 0.52 * top + 0.075 * Math.sin(a * x + b * z + seed);
          c[i * 3] = sh * (0.88 + 0.24 * top); c[i * 3 + 1] = sh; c[i * 3 + 2] = sh * (1.14 - 0.25 * top);
        }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return g;
      }
      function palmGeo(F = 9, S = 4) {          // F fronds of S segments: 9 x 4 = 72 triangles, 5 x 2 = 20
        const P = [], C = [];
        for (let f = 0; f < F; f++) {
          const ang = f / F * Math.PI * 2 + (f % 2) * 0.2, ca = Math.cos(ang), sa = Math.sin(ang), up = f % 3 === 0 ? 0.25 : 0;
          for (let s2 = 0; s2 < S; s2++) {
            const t0 = s2 / S, t1 = (s2 + 1) / S;
            const pt = (t, side) => { const w = 0.16 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * side, yy = up * t - 0.6 * t * t;
              return [ca * t - sa * w, yy, sa * t + ca * w]; };
            const q = [pt(t0, -1), pt(t1, -1), pt(t1, 1), pt(t0, 1)];
            const tone = 0.96 + 0.13 * Math.cos(f * 2.4);
            for (const k of [0, 1, 2, 0, 2, 3]) {
              P.push(...q[k]);
              const t = k === 0 || k === 3 ? t0 : t1, sh = (1 - 0.4 * t) * tone;
              C.push(sh * (1.12 - t * 0.18), sh, sh * (0.84 + t * 0.22));
            }
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
        g.computeVertexNormals(); return g;
      }
      const isPalm = i => { const h = T[4 * i + 2] / 10, r = T[4 * i + 3] / 10; return h >= 9 && r <= 3.2 && h >= 3.2 * r; };
      const VAR = 4, counts = new Array(VAR).fill(0); let nPalm = 0;
      const hash = i => (Math.imul(i + 1, 2654435761) >>> 0);
      // Taper only the rendered canopy. Low ground keeps its street and park trees.
      const visible = [];
      for (let i = 0; i < T.length / 4; i++) {
        const x = T[4 * i] / 10, z = T[4 * i + 1] / 10;
        const riseX = heightAt(x + 20, z) - heightAt(x - 20, z);
        const riseZ = heightAt(x, z + 20) - heightAt(x, z - 20);
        const grade = Math.hypot(riseX, riseZ) / 40;
        const height = heightAt(x, z);
        const foothill = THREE.MathUtils.smoothstep(height, 45, 130)
          * THREE.MathUtils.smoothstep(grade, 0.15, 0.45);
        const upland = THREE.MathUtils.smoothstep(height, 130, 260);
        const edge = THREE.MathUtils.smoothstep(edgeAt(x, z), 0.75, 0.98);
        const density = (1 - Math.max(foothill, upland)) * edge;
        if (hash(i) / 4294967296 >= density) continue;
        visible.push(i);
        if (isPalm(i)) nPalm++; else counts[hash(i) % VAR]++;
      }
      const leafMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const lod = (geo, mat, c) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, c)); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, c) * 3), 3); m.count = 0; return m; };
      const crowns = counts.map((c, k) => new THREE.InstancedMesh(crownGeo(k * 1.7 + 0.4), leafMat, Math.max(1, c)));
      const crownsMid = counts.map((c, k) => lod(crownGeo(k * 1.7 + 0.4, 0), leafMat, c)), crownsFar = counts.map((c, k) => lod(crownGeo(k * 1.7 + 0.4, -1), leafMat, c));
      const palmMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const palms = new THREE.InstancedMesh(palmGeo(), palmMat, Math.max(1, nPalm)), palmsFar = lod(palmGeo(5, 2), palmMat, nPalm);
      const tg = new THREE.CylinderGeometry(0.5, 0.75, 1, 6, 1, true); tg.translate(0, 0.5, 0);
      const trunks = new THREE.InstancedMesh(tg, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, visible.length));
      const mtx = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      const e = new THREE.Euler(), up = new THREE.Vector3();
      const BARK = new THREE.Color(0x4a3b2c).convertSRGBToLinear(), PALMBARK = new THREE.Color(0x8a7c66).convertSRGBToLinear();
      const used = new Array(VAR).fill(0); let pi = 0, ti = 0;
      for (const i of visible) {
        const x = T[4 * i] / 10, z = T[4 * i + 1] / 10, h = T[4 * i + 2] / 10, r = T[4 * i + 3] / 10, g0 = heightAt(x, z), hs = hash(i);
        if (isPalm(i)) {
          // leaning trunk, fronds at the top
          e.set(((hs & 255) / 255 - 0.5) * 0.18, 0, (((hs >> 8) & 255) / 255 - 0.5) * 0.18); q.setFromEuler(e);
          const L = h - 0.4; up.set(0, L, 0).applyQuaternion(q);
          p.set(x, g0, z); sc.set(0.32, L, 0.32); mtx.compose(p, q, sc); trunks.setMatrixAt(ti, mtx); trunks.setColorAt(ti++, PALMBARK);
          e.set(0, (hs % 628) / 100, 0); q.setFromEuler(e);
          const fr = Math.max(2.5, r * 1.15);
          p.set(x + up.x, g0 + up.y + 0.4, z + up.z); sc.set(fr, fr, fr); mtx.compose(p, q, sc);
          palms.setMatrixAt(pi, mtx); palms.setColorAt(pi++, leafColour(x, z, col, true, hs));
          continue;
        }
        const v = hs % VAR, cv = Math.max(1, Math.min(r * 1.15, h * 0.5)), yc = g0 + h - cv;   // crown about the top 60 % of the tree
        e.set(0, (hs % 628) / 100, 0); q.setFromEuler(e);
        const sq2 = 0.9 + ((hs >> 12) & 255) / 255 * 0.25;
        p.set(x, yc, z); sc.set(r * sq2, cv, r / sq2); mtx.compose(p, q, sc);
        crowns[v].setMatrixAt(used[v], mtx); crowns[v].setColorAt(used[v]++, leafColour(x, z, col, false, hs));
        const th = yc - g0;
        if (th > 0.8) {
          const tr = Math.min(0.6, Math.max(0.14, r * 0.07));
          p.set(x, g0, z); sc.set(tr, th, tr); mtx.compose(p, q, sc); trunks.setMatrixAt(ti, mtx); trunks.setColorAt(ti++, BARK);
        }
      }
      trunks.count = ti; palms.count = pi; crowns.forEach((m, k) => { m.count = used[k]; });
      for (const m of [...crowns, ...crownsMid, ...crownsFar, palms, palmsFar, trunks]) { m.frustumCulled = false; tGrp.add(m); }
      // ---- tree culling (2026-11-03, perf): the instance lists above become the master copy, sorted by 250 m cell.
      //      Each update copies only the cells some camera can see into the live list of the level of detail that
      //      cell's distance calls for (see TREE_NEAR / TREE_MID / TREE_FAR).
      treeLOD = makeTreeLOD([
        ...crowns.map((m, k) => ({ src: m, tiers: [{ mesh: m, to: TREE_NEAR }, { mesh: crownsMid[k], to: TREE_MID }, { mesh: crownsFar[k], to: TREE_FAR }] })),
        { src: palms, tiers: [{ mesh: palms, to: TREE_NEAR }, { mesh: palmsFar, to: TREE_FAR }] },
        { src: trunks, tiers: [{ mesh: trunks, to: TREE_NEAR }] }
      ]);
      st.palms = pi;
    }
    const metaEl = document.getElementById('city-meta');
    async function init() {
      // Start the city first. Neither optional image gates its visibility
      // grids; if the city fails, don't display shadows of absent buildings.
      st.groundMs = [0, 0];
      const city = load('city.json', 'json');
      const mask = loadBake('urban.png', 1024, 853);
      const surface = loadBake('ground.webp', tex.image.width, tex.image.height, true);
      const d = await city;
      if (!Array.isArray(d.b) || !d.b.length || !Array.isArray(d.t) || d.t.length % 4) throw new Error('Invalid city data');
      mask.then(installMask).catch(e => console.warn('Mask unavailable', e));
      surface.then(installGround).catch(e => console.warn('Ground paint unavailable', e)).finally(() => BOOT.groundDone());
      const t0 = performance.now();
      [OB, OT] = await Promise.all([grid(d.ob), grid(d.ot)]);
      d.ob = d.ot = '';
      // A slow optional asset must not hold up the city or observer visibility.
      const paint = await paintWithinBudget();
      { // trimmed edge (TRIM): drop buildings and trees out in the false land, where they would stand bright in the shadow
        d.b = d.b.filter(b => edgeAt(b[3][0] / 10, b[3][1] / 10) > 0.75);
        const t = []; for (let i = 0; i < d.t.length; i += 4) if (edgeAt(d.t[i] / 10, d.t[i + 1] / 10) > 0.75) t.push(d.t[i], d.t[i + 1], d.t[i + 2], d.t[i + 3]); d.t = t; }
      { // OP clearing (Lee, 2026-11-14): a tree whose crown comes within OP_CLEAR m of an OP is cut, so it does not fill
        //   the OP's view (one tree, 8.8 m in front of OP Volcano). Its cells in the tree sight grid (OT) go with it.
        const OP_CLEAR = 6, ops = SKETCH.ops.map(o => toLocal(o.e, o.n)), t = [];
        for (let i = 0; i < d.t.length; i += 4) {
          const x = d.t[i] / 10, z = d.t[i + 1] / 10, r = d.t[i + 3] / 10;
          if (!ops.some(p => Math.hypot(x - p.x, z - p.z) - r < OP_CLEAR)) { t.push(d.t[i], d.t[i + 1], d.t[i + 2], d.t[i + 3]); continue; }
          const c0 = Math.round((x + HW) / CELL - 0.5), r0 = Math.round((z + HH) / CELL - 0.5), n = Math.ceil(r / CELL);
          for (let rr = r0 - n; rr <= r0 + n; rr++) for (let cc = c0 - n; cc <= c0 + n; cc++)
            if (rr >= 0 && cc >= 0 && rr < NY && cc < NX && Math.hypot((cc + 0.5) * CELL - HW - x, (rr + 0.5) * CELL - HH - z) <= r + CELL / 2) OT[rr * NX + cc] = 0;
        }
        d.t = t; }
      buildBuildings(d.b, paint); buildTrees(d.t);
      st.parts = d.b.length; st.trees_n = d.t.length / 4; st.ms = Math.round(performance.now() - t0);
      grp.scale.y = ex; grp.visible = true; bGrp.visible = st.buildings; tGrp.visible = st.trees;
      st.ready = true; blockers(); if (VS.op) runViewshed(); if (onCityReady) onCityReady(); fillOpList(); BOOT.done('city');
      if (metaEl) metaEl.textContent = 'Buildings and trees: lidar 2020 (NOAA, ~15 pts/m²), roof colour from NAIP; roads and bridges © OpenStreetMap contributors (ODbL). Sight is blocked on a 10 m grid.';
    }
    function setRoofs(style) {
      roofStyle = style;
      for (const m of bGrp.children) if (m.userData.roofStyle) m.material = style === 'plain' ? m.userData.plain : m.userData.photo;
      selectGround();
    }
    function set(which, on) {
      st[which] = on; (which === 'buildings' ? bGrp : tGrp).visible = on;
      selectGround();
      blockers(); if (VS.op) runViewshed();
    }
    init().catch(e => BOOT.error('city', e));
    return { set, setRoofs, selectGround, roofAt, treeTick: (cams, force) => { if (treeLOD) treeLOD.update(cams, force); }, solidAt: (x, z) => roofAt(x, z, true) !== null, get ready() { return st.ready; }, debug: { st, P, roofAt, idx, get HB() { return HB; }, bGrp, tGrp } };
  })();
  window.__city = CITY.debug; window.__trees = CITY.treeTick;

  // ---- ROADS: OpenStreetMap roads (data/roads.json, pack_roads.py) as flat ribbons draped on the terrain - shapes,
  //      not pixels, so they stay crisp at any zoom with no texture. Asphalt with light kerb strips on streets and
  //      arterials; service lanes plain. Shown with Ground: Hybrid.
  // ---- ROADNET: the OSM roads as a graph, for road-snapped enemy routes (Lee, 2026-11-02: snapping is the default).
  //      Nodes = road vertices (shared vertices join roads at junctions). Edge cost = length × class weight, so columns
  //      prefer bigger roads a little. No one-way streets (OSM direction not kept) — military traffic, accepted.
  let ROADNET = null, onRoadNet = null, onCityReady = null;
  const ROAD_W = [1.0, 1.1, 1.3];       // cost per metre by road class (0 major, 1 mid, 2 minor) — placeholder
  const ROAD_LIFT = [0.42, 0.36, 0.3];  // m the drawn road surface sits above the terrain, by class; vehicles on a road ride on it (Lee, 2026-11-16)
  const ROAD_REACH = 300;               // a clicked point snaps to a road only if one is within this many metres
  function buildRoadNet(R) {
    const key = new Map(), X = [], Z = [], E = [], WD = [];  // E: [a, b, cls]; WD: road width m per edge
    const node = (x, z) => { const k = x * 262144 + z; let i = key.get(k); if (i === undefined) { i = X.length; key.set(k, i); X.push(x / 10); Z.push(z / 10); } return i; };
    for (const [wd, cls, f] of R) { let p = node(f[0], f[1]); for (let i = 2; i < f.length; i += 2) { const q = node(f[i], f[i + 1]); if (q !== p) { E.push(p, q, cls); WD.push(wd / 10); } p = q; } }
    const n = X.length, deg = new Int32Array(n + 1);
    for (let e = 0; e < E.length; e += 3) { deg[E[e] + 1]++; deg[E[e + 1] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const to = new Int32Array(deg[n]), w = new Float32Array(deg[n]), eid = new Int32Array(deg[n]), fill = deg.slice(0, n);
    const SEG = 100, seg = new Map();                          // 100 m buckets of edge ids
    for (let e = 0; e < E.length; e += 3) {
      const a = E[e], b = E[e + 1], c = ROAD_W[E[e + 2]] * Math.hypot(X[b] - X[a], Z[b] - Z[a]);
      eid[fill[a]] = e / 3; eid[fill[b]] = e / 3; to[fill[a]] = b; w[fill[a]++] = c; to[fill[b]] = a; w[fill[b]++] = c;
      const x0 = Math.floor(Math.min(X[a], X[b]) / SEG), x1 = Math.floor(Math.max(X[a], X[b]) / SEG), z0 = Math.floor(Math.min(Z[a], Z[b]) / SEG), z1 = Math.floor(Math.max(Z[a], Z[b]) / SEG);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i + ',' + j; let l = seg.get(k); if (!l) seg.set(k, l = []); l.push(e / 3); }
    }
    function nearest(x, z) {                                    // closest point on any road within ROAD_REACH
      const ci = Math.floor(x / SEG), cj = Math.floor(z / SEG), r = Math.ceil(ROAD_REACH / SEG); let best = null;
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        const l = seg.get(i + ',' + j); if (!l) continue;
        for (const s of l) {
          const a = E[s * 3], b = E[s * 3 + 1], dx = X[b] - X[a], dz = Z[b] - Z[a], L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - X[a]) * dx + (z - Z[a]) * dz) / L2)), px = X[a] + dx * t, pz = Z[a] + dz * t, d = Math.hypot(x - px, z - pz);
          if (d <= ROAD_REACH && (!best || d < best.d)) best = { s, a, b, t, x: px, z: pz, d, cls: E[s * 3 + 2] };
        }
      }
      return best;
    }
    function liftAt(x, z) {                                     // the drawn road's height above the terrain here (0 off the road)
      const i0 = Math.floor((x - 8) / SEG), i1 = Math.floor((x + 8) / SEG), j0 = Math.floor((z - 8) / SEG), j1 = Math.floor((z + 8) / SEG);   // a wide road reaches into the next bucket
      let up = 0;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const s of seg.get(i + ',' + j) || []) {
        const a = E[s * 3], b = E[s * 3 + 1], dx = X[b] - X[a], dz = Z[b] - Z[a], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - X[a]) * dx + (z - Z[a]) * dz) / L2)), d = Math.hypot(x - X[a] - dx * t, z - Z[a] - dz * t);
        if (d <= WD[s] / 2 + 0.5) up = Math.max(up, ROAD_LIFT[E[s * 3 + 2]]);
      }
      return up;
    }
    // shortest road path between two points; null if either is more than ROAD_REACH from a road or no road path joins them.
    // pen (optional): nodes a sibling already used; each is 50 % dearer, so a line spreads over parallel streets but never
    // takes a detour much over 1.5x the direct way (it would race to keep up). The result carries .nodes, the junctions it passes.
    function path(ax, az, bx, bz, pen) {
      const A = nearest(ax, az), B = nearest(bx, bz); if (!A || !B) return null;
      const P = [{ x: ax, z: az }, { x: A.x, z: A.z }];
      if (A.s === B.s) { P.push({ x: B.x, z: B.z }, { x: bx, z: bz }); P.nodes = []; return P; }
      const segLen = s => Math.hypot(X[E[s * 3 + 1]] - X[E[s * 3]], Z[E[s * 3 + 1]] - Z[E[s * 3]]) * ROAD_W[E[s * 3 + 2]];
      const g = new Map(), prev = new Map(), heap = [];
      const push = (i, c, p) => { if (g.has(i) && g.get(i) <= c) return; g.set(i, c); prev.set(i, p);
        heap.push([c + Math.hypot(X[i] - B.x, Z[i] - B.z), i]); let k = heap.length - 1;
        while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0;
        for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
      const la = segLen(A.s);
      push(A.a, la * A.t, -1); push(A.b, la * (1 - A.t), -1);
      const lb = segLen(B.s), endCost = i => i === B.a ? lb * B.t : i === B.b ? lb * (1 - B.t) : null;
      let best = Infinity, bestEnd = -1, done = new Set();
      while (heap.length) {
        const [f, i] = pop(); if (f >= best) break; if (done.has(i)) continue; done.add(i);
        const gi = g.get(i), ec = endCost(i); if (ec !== null && gi + ec < best) { best = gi + ec; bestEnd = i; }
        for (let k = deg[i]; k < deg[i + 1]; k++) push(to[k], gi + w[k] * (pen && pen.has(to[k]) ? 1.5 : 1), i);
        if (done.size > 60000) break;
      }
      if (bestEnd < 0) return null;
      const mid = [], ids = []; for (let i = bestEnd; i !== -1; i = prev.get(i)) { mid.push({ x: X[i], z: Z[i] }); ids.push(i); }
      P.push(...mid.reverse(), { x: B.x, z: B.z }, { x: bx, z: bz });
      const out = P.filter((p, k) => !k || Math.hypot(p.x - P[k - 1].x, p.z - P[k - 1].z) > 0.5); out.nodes = ids; return out;
    }
    return { path, nearest, liftAt, nodes: n, edges: E.length / 3, X, Z, E, WD, deg, to, eid };
  }

  const ROADS = (() => {
    const grp = new THREE.Group(); grp.name = 'roads'; scene.add(grp); window.__roads = grp;
    const prevEx = onExCity; onExCity = () => { if (prevEx) prevEx(); grp.scale.y = ex; };
    const lin = v => Math.pow(v / 255, 2.2);
    const ASPH = [[86, 88, 92], [98, 99, 102], [116, 116, 114]].map(c => c.map(lin)), KERB = [184, 182, 174].map(lin);
    (async () => {
      const d = await load('roads.json', 'json');
      if (!Array.isArray(d.r) || !d.r.length) throw new Error('Invalid road network');
      // trimmed edge (TRIM): cut each road where the false land begins, keeping the pieces in play
      d.r = d.r.flatMap(([wd, cls, f]) => {
        const out = []; let run = [];
        for (let i = 0; i < f.length; i += 2) {
          if (edgeAt(f[i] / 10, f[i + 1] / 10) > 0.75) { run.push(f[i], f[i + 1]); continue; }
          if (run.length >= 4) out.push([wd, cls, run]); run = [];
        }
        if (run.length >= 4) out.push([wd, cls, run]);
        return out;
      });
      const paint = await paintWithinBudget();
      const key = (x, z) => x * 1000000 + z; // exact integer pairs, in dm
      const crossings = new Set((paint?.crossings || []).map(([x, z]) => key(x, z)));
      const P = [], C = [], I = [], RA = [];   // RA: across (-1..1 asphalt, +-1.5 kerb), along (m), half-width (m)
      let v = 0;
      // Share the road triangles, changing only the asphalt UVs either side of a crossing.
      // Negative width means distance to the marked node, not distance along the whole road.
      const markedEnd = (src, distance, other = src) => {
        const first = v;
        for (let i = src * 3; i < src * 3 + 6; i += 3) {
          const j = i + (other - src) * 3;
          P.push((P[i] + P[j]) / 2, (P[i + 1] + P[j + 1]) / 2, (P[i + 2] + P[j + 2]) / 2);
          C.push(C[i], C[i + 1], C[i + 2]);
          RA.push(RA[i], distance, -RA[i + 2]); v++;
        }
        return first;
      };
      for (const [wd, cls, f] of d.r) {
        const hw = wd / 20, kerb = cls < 2 ? Math.min(0.45, hw * 0.12) : 0, lift = ROAD_LIFT[cls];
        // densify to <= 10 m so the ribbon follows the 10 m terrain
        const pts = [];
        for (let i = 0; i < f.length - 2; i += 2) {
          const ax = f[i] / 10, az = f[i + 1] / 10, bx = f[i + 2] / 10, bz = f[i + 3] / 10, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 10));
          for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n,
            k === 0 && kerb && crossings.has(key(f[i], f[i + 1]))]);
        }
        pts.push([f[f.length - 2] / 10, f[f.length - 1] / 10, kerb && crossings.has(key(f[f.length - 2], f[f.length - 1]))]);
        if (pts.length < 2) continue;
        // Kaka'ako's parallel freight lanes are mapped as 4 m service
        // roads ~3 m apart. Paint the ribbons themselves, not below them.
        const freight = cls === 2 && wd === 40 && f.length === 4 &&
          pts.every(([x, z]) => x > -3610 && x < -3270 && z > -795 && z < -428) &&
          Math.hypot(f[2] - f[0], f[3] - f[1]) > 420;
        let last = v, along = 0;
        for (let k = 0; k < pts.length; k++) {
          if (k) along += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
          const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
          let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
          const px = dz, pz = -dx, [x, z] = pts[k], y = heightAt(x, z);
          const ai = hw - kerb;
          const across = kerb ? [[hw, KERB, -0.04, 1.5], [ai, KERB, -0.04, 1.5], [ai, ASPH[cls], 0, 1], [-ai, ASPH[cls], 0, -1], [-ai, KERB, -0.04, -1.5], [-hw, KERB, -0.04, -1.5]]
                              : [[hw, ASPH[cls], 0, 1], [-hw, ASPH[cls], 0, -1]];
          const here = v;
          for (const [o, c, dy, a] of across) {
            P.push(x + px * o, y + lift + dy, z + pz * o); C.push(c[0], c[1], c[2]);
            if (freight) RA.push(a + 0.86, along / 12, 0);
            else RA.push(a, along, ai);
            v++;
          }
          if (k) {
            for (const j of kerb ? [0, 2, 4] : [0]) {
              let s = last + j, t = here + j;
              if (j === 2 && (pts[k - 1][2] || pts[k][2])) {
                const len = along - RA[last * 3 + 1];
                s = markedEnd(s, pts[k - 1][2] ? 0 : len);
                // A short block with two crossings needs a nonzero distance in the middle.
                if (pts[k - 1][2] && pts[k][2]) {
                  const mid = markedEnd(last + j, len / 2, t);
                  I.push(s, s + 1, mid, s + 1, mid + 1, mid);
                  s = mid;
                }
                t = markedEnd(t, pts[k][2] ? 0 : len);
              }
              I.push(s, s + 1, t, s + 1, t + 1, t);
            }
          }
          last = here;
        }
      }
      // Two edges per row, not a mesh per space. Width zero reserves local bay UVs.
      // Keep these strips below service roads and out of the network built from d.r.
      const lots = [[119, 119, 116], [128, 127, 122], [112, 114, 115]].map(c => c.map(lin));
      let bays = 0;
      for (const [ax, az, bx, bz, count] of paint?.rows || []) {
        const n = Math.abs(count), steps = Math.ceil(n / 3);
        if (edgeAt(ax / 10, az / 10) <= 0.75 || edgeAt(bx / 10, bz / 10) <= 0.75) continue;
        const dx = (bx - ax) / 10, dz = (bz - az) / 10, k = 2.4 / Math.hypot(dx, dz);
        const c = lots[Math.abs(ax + bz) % lots.length];
        bays += n;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          for (const side of [-1, 1]) {
            const x = ax / 10 + dx * u - dz * k * side, z = az / 10 + dz * u + dx * k * side;
            P.push(x, heightAt(x, z) + 0.14, z); C.push(c[0], c[1], c[2]);
            RA.push(side * Math.sign(count), u * n, 0); v++;
          }
          if (i) I.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('ra', new THREE.Float32BufferAttribute(RA, 3));
      const nrm = new Int8Array(v * 3); for (let k = 0; k < v; k++) nrm[k * 3 + 1] = 127;
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
      g.setIndex(I); g.computeBoundingSphere();
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      // worn asphalt, all procedural: grain, patch repairs, wheel paths, grime at the edges, worn dashed centre line on
      // two-lane roads; concrete grain on the kerbs. Fine detail fades out by screen-pixel size so nothing shimmers.
      mat.extensions = { derivatives: true };
      mat.onBeforeCompile = sh => {
        sh.vertexShader = 'attribute vec3 ra;\nvarying vec3 vRA;\nvarying vec2 vRW;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n  vRA = ra; vRW = (modelMatrix * vec4(transformed, 1.0)).xz;');
        sh.fragmentShader = `varying vec3 vRA; varying vec2 vRW;
float rh21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rh21(i), rh21(i + vec2(1, 0)), f.x), mix(rh21(i + vec2(0, 1)), rh21(i + vec2(1, 1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float px = max(length(fwidth(vRW)), 0.01), a = abs(vRA.x), hw = max(abs(vRA.z), 0.5);
    vec2 bayPx = fwidth(vRA.xy) * vec2(2.4, 2.7);
    float fine = 1.0 - smoothstep(0.15, 0.6, px), mid = 1.0 - smoothstep(0.8, 3.0, px);
    // Skip all noise when the road is subpixel.
    float grain = 0.5;
    if (fine > 0.0) grain = mix(0.5, rnoise(vRW * 2.2), fine);
    if (vRA.z == 0.0) {
      float divider = abs(fract(vRA.y + 0.5) - 0.5) * 2.7;
      // Filter across each stripe, not along its length at a grazing angle.
      vec2 stripe = vec2(abs(vRA.x - 0.86) * 2.4, divider);
      vec2 ink = (1.0 - smoothstep(vec2(0.03), 0.085 + bayPx * 0.55, stripe))
        * (1.0 - smoothstep(vec2(0.16), vec2(1.12), bayPx)) / (1.0 + 2.4 * bayPx);
      float paint = max(ink.x, ink.y);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.90 + grain * 0.20), vec3(0.62, 0.60, 0.51), paint * 0.76);
    } else if (a > 1.01) {                                 // jointed concrete kerb
      float joint = 1.0 - smoothstep(0.01, 0.045 + px, abs(fract(vRA.y / 2.4) - 0.5) * 2.4);
      diffuseColor.rgb *= 0.86 + 0.24 * grain - 0.21 * joint * fine;
    } else if (mid == 0.0) {
      diffuseColor.rgb *= 0.87;
    } else {
      float patchN = rnoise(vRW * 0.09 + 3.7), patch2 = rnoise(vRW * 0.33 + 9.1);
      float shade = 0.9 + 0.2 * grain * fine + 0.1 * (1.0 - fine);
      shade *= 0.9 + 0.2 * smoothstep(0.35, 0.8, patchN) * mid - 0.06 * smoothstep(0.6, 0.85, patch2) * mid;
      float wheel = smoothstep(0.18, 0.3, a) * (1.0 - smoothstep(0.42, 0.56, a)) * step(3.0, hw);
      shade *= 1.0 - 0.07 * wheel * mid;                                    // wheel paths
      shade *= 1.0 - 0.16 * smoothstep(0.78, 0.98, a);                     // grime by the kerb
      diffuseColor.rgb *= mix(0.87, shade, min(1.0, mid * 4.0));
      if (vRA.z < 0.0) {
        float stripe = abs(fract(a * hw / 1.05 + 0.5) - 0.5);
        float bars = (1.0 - smoothstep(0.18, 0.32, stripe)) * (1.0 - smoothstep(1.4, 1.55, vRA.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.65, 0.64, 0.57), bars * fine * (0.50 + 0.35 * grain));
      } else {
        float lw = 0.08 / hw, dash = step(fract(vRA.y / 9.0), 0.5);
        float line = (1.0 - smoothstep(lw * 0.6, lw, a)) * dash * step(2.8, hw) * mid * (0.55 + 0.45 * grain);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.51, 0.36), line * 0.75);
      }
    }
  }`);
      };
      const mesh = new THREE.Mesh(g, mat); grp.add(mesh); grp.scale.y = ex;
      grp.visible = URBAN.on.value === 1;
      window.__roadsStat = { roads: d.r.length, verts: v, tris: I.length / 3, bays };
      ROADNET = buildRoadNet(d.r);
      if (onRoadNet) onRoadNet(); BOOT.done('roads');
      addSurfacePaint().catch(err => console.warn('Optional surface paint unavailable', err));
    })().catch(e => BOOT.error('roads', e));
    // One indexed, non-pickable layer under Hybrid. Never part of the road
    // network, depth buffer, visibility calculations or boot dependencies.
    async function addSurfacePaint() {
      const bytes = await load('surfaces.bin');
      const raw = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const [n, count] = new Uint32Array(raw, 0, 2);
      const xz = new Int16Array(raw, 8, n * 4), packed = new Uint16Array(raw, 8, n * 4);
      const indices = new Uint16Array(raw, 8 + n * 8, count);
      const pos = new Float32Array(n * 3), uv = new Uint16Array(n * 2);
      for (let i = 0; i < n; i++) {
        const x = xz[i * 4] / 5, z = xz[i * 4 + 1] / 5;
        // Match PlaneGeometry's diagonal exactly, including on sloping fields.
        const u = (x + HW) / CELL - 0.5, v = (z + HH) / CELL - 0.5;
        const c = Math.floor(u), r = Math.floor(v), a = r * NX + c, s = u - c, t = v - r;
        const y = s + t <= 1 ? HG[a] * (1 - s - t) + HG[a + 1] * s + HG[a + NX] * t
          : HG[a + NX + 1] * (s + t - 1) + HG[a + 1] * (1 - t) + HG[a + NX] * (1 - s);
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
        uv[i * 2] = packed[i * 4 + 2]; uv[i * 2 + 1] = packed[i * 4 + 3];
      }
      const url = URL.createObjectURL(new Blob([raw.slice(8 + n * 8 + count * 2)], { type: 'image/png' }));
      let map;
      try { map = await new THREE.TextureLoader().loadAsync(url); } finally { URL.revokeObjectURL(url); }
      map.flipY = false; map.encoding = THREE.sRGBEncoding;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
      g.setIndex(new THREE.BufferAttribute(indices.slice(), 1));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      mesh.name = 'surface paint'; mesh.renderOrder = 2; mesh.raycast = () => {};
      grp.add(mesh); window.__roadsStat.paintTris = count / 3;
    }
    return { grp };
  })();
  { const tb = document.getElementById('tg-bldg'), tt = document.getElementById('tg-trees');
    if (tb) toggle('tg-bldg', on => CITY.set('buildings', on));
    if (tt) toggle('tg-trees', on => CITY.set('trees', on));
    const rp = document.getElementById('rf-plain'), rh = document.getElementById('rf-photo');
    if (rp && rh) {
      rp.addEventListener('click', () => { rp.setAttribute('aria-pressed', 'true'); rh.setAttribute('aria-pressed', 'false'); CITY.setRoofs('plain'); });
      rh.addEventListener('click', () => { rh.setAttribute('aria-pressed', 'true'); rp.setAttribute('aria-pressed', 'false'); CITY.setRoofs('photo'); });
    } }

  // ---- observer mode: stand at a position at eye height, look around, raise the binoculars
  // Mils: 6400 to the circle. Binocular true field 7.5 deg is an assumed value for an 8x30 (not from the M30r spec).
  // No rangefinder (Lee, 2026-11-15): the observer gets no range, grid or height under the cursor, only the direction the
  // view faces (a compass). Locating a target is terrain association; a laser (PLDR, CLRF) comes later as a tool to use.
  // Walking (Lee, 2026-11-15): arrow keys walk at an OP (Shift+arrows turn), within WALK_MAX of the post and, when the post
  // is on a roof, on that roof only, so an observer can step to the edge or round a parapet.
  // Cameras (kind 'camera' in the OP list): a fixed mount that pans and zooms (wheel, +/−), with TV and white-hot IR.
  const MIL = 2 * Math.PI / 6400, EYE = 1.8, NAKED_FOV = 55, BINO_FIELD_DEG = 7.5;
  const WALK_MAX = 40, WALK_SPEED = 1.4, ROOF_STEP = 1.5, CAM_FOV_MAX = 50, CAM_FOV_MIN = 1.5;
  let obs = null, yaw = 0, pitch = 0, binos = false, camOP = false, camFov = CAM_FOV_MAX, camIR = false;
  const walk = { x: 0, z: 0, x0: 0, z0: 0, roof0: null, keys: new Set() };
  const obsbar = document.getElementById('obsbar'), reticle = document.getElementById('reticle'), rctx = reticle.getContext('2d');
  const binoBtn = document.getElementById('bino'), camCtl = document.getElementById('camctl'), obsHint = document.getElementById('obshint');
  const camTv = document.getElementById('cam-tv'), camIr = document.getElementById('cam-ir'), camFovEl = document.getElementById('cam-fov');
  const mapReadout = [...document.querySelectorAll('.readout .map-only')], dirEl = document.getElementById('dir');
  function setEx1() { if (ex !== 1) { ex = 1; exBtns.forEach((o, j) => o.setAttribute('aria-pressed', String(j === 0))); rebuild(); } }
  function applyLook() {
    const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(camera.position.clone().add(d));
    let az = yaw % (2 * Math.PI); if (az < 0) az += 2 * Math.PI;      // the compass: where the view faces, never where the cursor is
    dirEl.textContent = String(Math.round(az / MIL) % 6400).padStart(4, '0') + ' mils grid';
  }
  function setFov() {
    // binoculars: the circular field fills 92% of the screen height
    camera.fov = quad ? quad.fov : camOP ? camFov : binos ? BINO_FIELD_DEG / 0.92 : NAKED_FOV;
    camera.near = 0.5; camera.updateProjectionMatrix();
    reticle.hidden = !binos; binoBtn.setAttribute('aria-pressed', String(binos));
    labelBox.hidden = binos || camOP || !!quad || !(showLabels && groups.sketch.visible);
    if (camOP) camFovEl.textContent = camFov.toFixed(1) + '°';
    drawReticle();
  }
  function setIR(on) {
    camIR = on; camTv.setAttribute('aria-pressed', String(!on)); camIr.setAttribute('aria-pressed', String(on));
    canvas.style.filter = on ? 'grayscale(1) contrast(1.2)' : '';      // the dimming and the white-hot pass happen in the render loop
  }
  // the roof under an observer counts even with Display → Buildings off (the post is on the building, seen or not)
  function standH(x, z) { const g = heightAt(x, z), r = CITY.roofAt(x, z, true); return r !== null && r > g ? r : g; }
  function placeObserver() { camera.position.set(walk.x, standH(walk.x, walk.z) + EYE, walk.z); applyLook(); }
  function enterObserver(o) {
    setEx1();
    const p = toLocal(o.e, o.n);
    obs = o; controls.enabled = false; camOP = o.kind === 'camera'; binos = false; camFov = CAM_FOV_MAX; setIR(false);
    Object.assign(walk, { x: p.x, z: p.z, x0: p.x, z0: p.z, roof0: CITY.roofAt(p.x, p.z, true), city: CITY.ready }); walk.keys.clear();
    // face the centre of the battlespace to start, level
    const c = SKETCH.border.reduce((a, q) => [a[0] + q[0] / SKETCH.border.length, a[1] + q[1] / SKETCH.border.length], [0, 0]);
    const cl = toLocal(c[0], c[1]);
    yaw = isFinite(o.look) ? o.look * MIL : Math.atan2(cl.x - p.x, -(cl.z - p.z)); pitch = -0.02;   // look: the post's own start direction, mils grid
    placeObserver(); setFov();          // on the roof when the position is in a building
    document.getElementById('obswhere').textContent = o.name;
    camCtl.hidden = !camOP; quadUI();      // the bino and sUAS buttons and the hint
    obsbar.hidden = false; document.getElementById('dirbox').hidden = false; for (const s of mapReadout) s.hidden = true;
    // daylight sky and haze while standing; the map panel and the sketch step aside
    scene.fog.near = 3000; scene.fog.far = 28000;
    if (window.__wins) window.__wins.observer(true); groups.sketch.visible = false; groups.grid.visible = false;
    if (window.__fires) window.__fires.unitGroup.visible = false;     // firing units are part of the friendly overlay
    labelBox.hidden = true;
  }
  function leaveObserver() {
    if (quad) quadEnd();                 // leaving while it flies brings it home (no airframe is ever lost)
    obs = null; binos = false; camOP = false; setIR(false); walk.keys.clear(); controls.enabled = true; quadUI();
    scene.fog.near = 12000; scene.fog.far = 55000;
    if (window.__wins) window.__wins.observer(false);
    groups.sketch.visible = document.getElementById('tg-sketch').getAttribute('aria-pressed') === 'true';
    groups.grid.visible = document.getElementById('tg-grid').getAttribute('aria-pressed') === 'true';
    if (window.__fires) window.__fires.unitGroup.visible = friendlyOn;
    camera.fov = 45; camera.near = 10; camera.updateProjectionMatrix();
    reticle.hidden = true; obsbar.hidden = true; labelBox.hidden = !(showLabels && groups.sketch.visible);
    document.getElementById('dirbox').hidden = true; for (const s of mapReadout) s.hidden = false;
    home();
  }
  // where an observer may stand: near the post, and on the post's own roof (or on the ground, if the post is on the ground)
  function canStand(x, z) {
    if (Math.hypot(x - walk.x0, z - walk.z0) > WALK_MAX) return false;
    const r = CITY.roofAt(x, z, true);
    if (walk.roof0 !== null) return r !== null && Math.abs(r - walk.roof0) < ROOF_STEP;
    return r === null || r <= heightAt(x, z) + 0.5;
  }
  function obsTick(dt) {                // from the render loop: held arrow keys walk, sliding along an edge rather than stopping
    if (obs && !walk.city && CITY.ready) {      // stood at the post before the buildings loaded: step up onto the roof now
      walk.city = true; walk.roof0 = CITY.roofAt(walk.x0, walk.z0, true); walk.x = walk.x0; walk.z = walk.z0; placeObserver();
    }
    if (quad) { quadTick(dt); return; }
    if (!obs || camOP) return;
    const K = walk.keys, cl = v => Math.max(-1, Math.min(1, v));      // arrow keys plus the touch walk stick (qSt), part push = part speed
    const f = cl((K.has('ArrowUp') ? 1 : 0) - (K.has('ArrowDown') ? 1 : 0) + qSt.f), s = cl((K.has('ArrowRight') ? 1 : 0) - (K.has('ArrowLeft') ? 1 : 0) + qSt.s);
    if (!f && !s) return;
    const L = Math.hypot(f, s), step = WALK_SPEED * dt * Math.min(1, L) / L;
    const dx = (Math.sin(yaw) * f + Math.cos(yaw) * s) * step, dz = (-Math.cos(yaw) * f + Math.sin(yaw) * s) * step;
    if (canStand(walk.x + dx, walk.z + dz)) { walk.x += dx; walk.z += dz; }
    else if (dx && canStand(walk.x + dx, walk.z)) walk.x += dx;
    else if (dz && canStand(walk.x, walk.z + dz)) walk.z += dz;
    else return;
    placeObserver();
  }
  function camZoom(f) { if (!obs || !camOP) return; camFov = Math.max(CAM_FOV_MIN, Math.min(CAM_FOV_MAX, camFov * f)); setFov(); }
  binoBtn.addEventListener('click', () => { if (obs && !camOP) { binos = !binos; setFov(); } });
  camTv.addEventListener('click', () => setIR(false));
  camIr.addEventListener('click', () => setIR(true));
  document.getElementById('cam-zin').addEventListener('click', () => camZoom(1 / 1.5));
  document.getElementById('cam-zout').addEventListener('click', () => camZoom(1.5));
  canvas.addEventListener('wheel', e => { if (quad) { e.preventDefault(); quadZoom(e.deltaY > 0 ? 1.15 : 1 / 1.15); return; } if (!obs || !camOP) return; e.preventDefault(); camZoom(e.deltaY > 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  // no friendly overlay at an OP or camera (Lee, 2026-11-16): OP symbols, labels and firing units stay hidden there
  document.getElementById('obsexit').addEventListener('click', leaveObserver);

  // ---- sUAS (Lee, 2026-11-16): a small quadcopter launched from a (walking) OP, not from a fixed camera. Its feed takes
  //      over the main view, as standing at the OP does, so the scene is still drawn once a frame: no extra draw like the
  //      pop-out UAS feeds. QFX hazes it, and breaks it up like weak-link video with slant range from the
  //      controller (the OP post): clean out to Q_CLEAR, breaking up to Q_LOST, no video beyond. Telemetry (grid, distance,
  //      battery) stays readable past Q_LOST so it can be flown home. Battery Q_ENDUR seconds of sim time. Recover works from
  //      any distance (Lee, 2026-11-16). The battery running out ends the flight: landed within Q_REC_R of the post, crashed
  //      beyond it. Unlimited airframes for now: Launch is always available again. Zoom Q_FOV to Q_FOV_MIN. No camera footprint or IR; can't
  //      sink into roofs or ground.
  //      Local to this viewer: not sent to the room, not drawn on the map. Speeds and limits are training choices.
  const Q_SPEED = 15, Q_CLIMB = 5, Q_TURN = 1.0, Q_LAUNCH_AGL = 60, Q_LAUNCH_RATE = 15, Q_MAX_AGL = 300, Q_MIN_AGL = 2, Q_FOV = 70, Q_FOV_MIN = 8;
  const Q_CLEAR = 2000, Q_LOST = 5000, Q_ENDUR = 20 * 60, Q_WARN = 3 * 60, Q_REC_R = 50;
  const Q_KEYS = { arrowup: 'F', w: 'F', arrowdown: 'B', s: 'B', arrowleft: 'L', a: 'L', arrowright: 'R', d: 'R',
    r: 'U', pageup: 'U', f: 'D', pagedown: 'D', q: 'TL', e: 'TR' };
  const quadGo = document.getElementById('quad-go'), quadRec = document.getElementById('quad-rec'), obsExit = document.getElementById('obsexit');
  const quadHud = document.getElementById('quadhud'), qhMsg = document.getElementById('qh-msg');
  const quadZoomEl = document.getElementById('quadzoom'), qhZoom = document.getElementById('qh-zoom');
  const qhGps = document.getElementById('qh-gps'), qhDist = document.getElementById('qh-dist'), qhBatt = document.getElementById('qh-batt');
  const qKeys = new Set();
  // touch flight (2026-11-18): two thumbsticks, shown only on touch screens while flying. Left: up/down climbs, left/right
  // turns. Right: forward/back and sideways. Analog, added to the keys (qSt, -1..1), so a half push flies at half speed.
  const TOUCH_UI = matchMedia('(pointer: coarse)').matches;
  const qSt = { f: 0, s: 0, u: 0, t: 0 };
  const qSticks = document.createElement('div'); qSticks.id = 'qsticks'; qSticks.hidden = true;
  qSticks.innerHTML = '<div class="qstick" data-x="t" data-y="u" aria-label="Climb and turn"><span>CLIMB · TURN</span><i></i></div>' +
    '<div class="qstick" data-x="s" data-y="f" aria-label="Fly forward, back and sideways"><span>MOVE</span><i></i></div>';
  document.body.appendChild(qSticks);
  for (const pad of qSticks.querySelectorAll('.qstick')) {
    const nub = pad.querySelector('i'), kx = pad.dataset.x, ky = pad.dataset.y, dz = v => (Math.abs(v) < 0.12 ? 0 : v);
    let id = null;
    const set = e => {
      const r = pad.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      qSt[kx] = dz(x); qSt[ky] = dz(-y); nub.style.transform = 'translate(' + (x * R * 0.55).toFixed(1) + 'px,' + (y * R * 0.55).toFixed(1) + 'px)';
    };
    const end = e => { if (e.pointerId !== id) return; id = null; qSt[kx] = qSt[ky] = 0; nub.style.transform = ''; };
    pad.addEventListener('pointerdown', e => { if (id !== null) return; id = e.pointerId; try { pad.setPointerCapture(id); } catch (err) {} set(e); e.preventDefault(); });
    pad.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  }
  const qStop = () => { qKeys.clear(); qSt.f = qSt.s = qSt.u = qSt.t = 0; for (const n of qSticks.querySelectorAll('i')) n.style.transform = ''; };
  let quad = null;                      // { x, y, z, g0, used, last, phase: 'launch' | 'fly' | 'down', k, dist, ... }
  const simNow = () => (window.__fires ? window.__fires.simT : 0);
  const ctlY = () => standH(walk.x0, walk.z0) + EYE;      // the controller, standing at the post
  function quadUI() {
    const f = !!quad;
    quadHud.hidden = !f; quadRec.hidden = !f; quadZoomEl.hidden = !f; binoBtn.hidden = f || camOP; quadGo.hidden = f || camOP;
    // touch: both sticks while flying; standing at a walking OP, the right stick alone walks
    qStop(); qSticks.hidden = !(TOUCH_UI && obs && (f || !camOP)); qSticks.classList.toggle('walk', !f);
    qSticks.querySelector('[data-y="f"] span').textContent = f ? 'MOVE' : 'WALK';
    obsExit.textContent = f || TOUCH_UI ? 'Back to map' : 'Back to map (Esc)';
    quadRec.textContent = TOUCH_UI ? 'Recover' : 'Recover (Esc)';
    binoBtn.textContent = TOUCH_UI ? 'Binoculars' : 'Binoculars (B)';
    obsHint.textContent = TOUCH_UI ? (f ? 'Sticks: fly · Drag: look, tilt camera · Pinch: zoom' : camOP ? 'Drag: pan · Pinch: zoom' : 'Stick: walk · Drag: look around')
      : f ? 'WASD or arrows: fly · Q/E: turn · R/F: climb/descend · Wheel or +/−: zoom · Drag: turn, tilt camera'
      : camOP ? 'Drag or arrows: pan · Wheel or +/−: zoom' : 'Arrows: walk · Shift+arrows or drag: turn';
    qhMsg.hidden = true;
  }
  function quadNote(text, sec) { if (quad) { quad.note = text; quad.noteUntil = performance.now() + sec * 1000; quad.hudN = 0; } }
  function quadLaunch() {
    if (!obs || camOP || quad) return;
    quad = { x: walk.x, z: walk.z, y: camera.position.y, g0: standH(walk.x, walk.z), used: 0, last: simNow(), phase: 'launch',
      k: 0, dist: 0, fov: Q_FOV, opYaw: yaw, opPitch: pitch, hudN: 0, warned: false, note: '', noteUntil: 0 };
    binos = false; pitch = -0.2; walk.keys.clear(); qStop();
    quadUI(); setFov(); quadTick(0);
  }
  function quadEnd() {
    if (!quad) return;
    yaw = quad.opYaw; pitch = quad.opPitch; quad = null; qStop();
    if (obs) { placeObserver(); setFov(); }
    quadUI();
  }
  function quadRecover() {
    if (!quad || quad.phase === 'down') return;
    quadEnd();
  }
  quadGo.addEventListener('click', quadLaunch);
  quadRec.addEventListener('click', quadRecover);
  function quadTick(dt) {
    const q = quad, now = simNow(), ds = now - q.last; q.last = now;
    if (ds > 0 && ds < 600) q.used += ds;                      // sim time; a clock reset never refunds the battery
    if (q.phase === 'down') { if (performance.now() > q.downT) quadEnd(); return; }
    if (q.used >= Q_ENDUR) {             // out of battery: home if it made it back to the post, a crash anywhere else
      const home = Math.hypot(q.x - walk.x0, q.z - walk.z0) <= Q_REC_R;
      q.phase = 'down'; q.downT = performance.now() + 3500; qStop(); quadNote(home ? 'BATTERY DEPLETED · LANDED' : 'BATTERY DEPLETED · sUAS CRASHED', 3.5);
    }
    else if (!q.warned && Q_ENDUR - q.used <= Q_WARN) { q.warned = true; quadNote('LOW BATTERY', 3); }
    if (q.phase === 'launch') { q.y += Q_LAUNCH_RATE * dt; if (q.y >= q.g0 + Q_LAUNCH_AGL) { q.y = q.g0 + Q_LAUNCH_AGL; q.phase = 'fly'; } }
    else if (q.phase === 'fly') {
      const K = qKeys, h = c => (K.has(c) ? 1 : 0), cl = v => Math.max(-1, Math.min(1, v));   // keys plus the touch sticks (qSt)
      const f = cl(h('F') - h('B') + qSt.f), s = cl(h('R') - h('L') + qSt.s), u = cl(h('U') - h('D') + qSt.u), t = cl(h('TR') - h('TL') + qSt.t);
      if (t) yaw += t * Q_TURN * dt * Math.min(1, q.fov / Q_FOV);     // slower turns when zoomed in
      if (f || s) {                      // along the ground where the camera faces; slide along a wall taller than the aircraft
        const L = Math.hypot(f, s), st = Q_SPEED * dt * Math.min(1, L) / L, ok = (x, z) => standH(x, z) + Q_MIN_AGL <= q.y;   // a part push: part speed
        const dx = (Math.sin(yaw) * f + Math.cos(yaw) * s) * st, dz = (-Math.cos(yaw) * f + Math.sin(yaw) * s) * st;
        if (ok(q.x + dx, q.z + dz)) { q.x += dx; q.z += dz; } else if (dx && ok(q.x + dx, q.z)) q.x += dx; else if (dz && ok(q.x, q.z + dz)) q.z += dz;
      }
      if (u) q.y += u * Q_CLIMB * dt;
    }
    q.y = Math.max(standH(q.x, q.z) + Q_MIN_AGL, Math.min(heightAt(q.x, q.z) + Q_MAX_AGL, q.y));
    camera.position.set(q.x, q.y, q.z); applyLook();
    q.dist = Math.hypot(q.x - walk.x0, q.y - ctlY(), q.z - walk.z0);
    q.k = Math.max(0, Math.min(1, (q.dist - Q_CLEAR) / (Q_LOST - Q_CLEAR)));
    if (q.hudN-- > 0) return;            // the readout, about 10 times a second
    q.hudN = 6;
    const F = window.__fires, g = F && F.toGrid(CE + q.x, CN - q.z), left = Math.max(0, Q_ENDUR - q.used);
    qhGps.textContent = g || '—';
    qhZoom.textContent = (Math.tan(THREE.MathUtils.degToRad(Q_FOV / 2)) / Math.tan(THREE.MathUtils.degToRad(q.fov / 2))).toFixed(1) + '×';
    qhDist.textContent = q.dist < 1000 ? Math.round(q.dist) + ' m' : (q.dist / 1000).toFixed(2) + ' km';
    qhBatt.textContent = Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0'); qhBatt.classList.toggle('low', left <= Q_WARN);
    const msg = performance.now() < q.noteUntil ? q.note : q.phase === 'fly' && q.k >= 1 ? 'NO VIDEO LINK' : '';
    qhMsg.hidden = !msg; if (msg && qhMsg.textContent !== msg) qhMsg.textContent = msg;
    quadHud.classList.toggle('nolink', q.phase === 'down' || q.k >= 1);
  }
  // The feed picture (reworked 2026-11-16, Lee: the old low-res grain read as bad graphics, not bad video).
  //  - Haze, always: the feed's fog closes in (Q_HAZE_NEAR..Q_HAZE_FAR), so distant things lose contrast and detail first,
  //    as through a small camera in humid air. Swapped in for the main draw only; free.
  //  - Inside Q_CLEAR: clean. Drawn straight to the screen at full resolution, like the OP view: no extra pass.
  //  - Q_CLEAR to Q_LOST, a weak link: the scene is drawn once into a target at one CSS pixel per pixel (so never more
  //    pixels than the screen) and one full-screen pass breaks it up like starved video: compression blocks that keep the
  //    big shapes and lose fine detail and colour, some blocks worse than others; slices that miss an update and keep the
  //    old picture (a scissored draw, so cheaper, not dearer); whole frames dropped; torn lines near the edge of range.
  //  - No video, or down on a dead battery: snow only, and the scene is not drawn at all.
  const Q_HAZE_NEAR = 250, Q_HAZE_FAR = 11000;
  const QFX = (() => {
    const rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false, encoding: THREE.sRGBEncoding });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const U = { t: { value: rt.texture }, k: { value: 0 }, seed: { value: 0 }, key: { value: 0 }, snow: { value: 0 }, pr: { value: 1 }, res: { value: new THREE.Vector2(1, 1) } };
    const mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, uniforms: U,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
uniform sampler2D t; uniform float k, seed, key, snow, pr; uniform vec2 res; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
const vec3 LUM = vec3(0.299, 0.587, 0.114);
void main(){
  vec2 uv = vUv;
  float row = floor(uv.y * 120.0);                                        // torn lines, only near the edge of range
  float kt = max(0.0, k - 0.5) * 2.0;
  uv.x += step(1.0 - 0.1 * kt, h(vec2(row, seed))) * (h(vec2(seed, row)) - 0.5) * 0.06 * kt;
  vec3 full = texture2D(t, uv).rgb;
  float B = k > 0.85 ? 16.0 : 8.0;                                        // compression blocks, in feed pixels
  vec2 blk = floor(uv * res / B), o = B / res;
  vec3 mean = 0.25 * (texture2D(t, (blk + vec2(0.25, 0.25)) * o).rgb + texture2D(t, (blk + vec2(0.75, 0.25)) * o).rgb
                    + texture2D(t, (blk + vec2(0.25, 0.75)) * o).rgb + texture2D(t, (blk + vec2(0.75, 0.75)) * o).rgb);
  float q = clamp(0.1 + 0.8 * k + (h(blk + key) - 0.5) * 1.0 * k, 0.0, 1.0);   // how starved this block is
  vec3 c = mix(full, mean, q);                                             // fine detail goes first, the big shapes stay
  float y = dot(c, LUM);
  c = vec3(y) + (mean - dot(mean, LUM)) * (1.0 - 0.5 * k);                 // colour only per block, and fading
  float lv = mix(48.0, 7.0, k * k);                                        // banding when it is starved
  c = floor(c * lv + 0.5) / lv;
  c += (h(floor(gl_FragCoord.xy / pr) + seed) - 0.5) * (0.03 + 0.08 * k);    // sensor noise, fine
  vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.5;
  c = mix(c, vec3(0.08 + 0.5 * h(floor(gl_FragCoord.xy / (pr * 2.0)) + seed * 1.7)), snow);   // snow, dim enough to read the telemetry over
  gl_FragColor = vec4(c, 1.0);
}`
    });
    const tri = new THREE.Mesh(g, mat); tri.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(tri);
    const oc = new THREE.Camera(), size = new THREE.Vector2();
    let fresh = true, hold = 0, keyN = 0;
    function draw(scene, cam, target) {
      const f = scene.fog, n = f.near, fa = f.far;
      f.near = Q_HAZE_NEAR; f.far = Q_HAZE_FAR; UAS.feedHide(true);
      renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(null);
      UAS.feedHide(false); f.near = n; f.far = fa;
    }
    return {
      render(scene, cam, k, snow) {
        if (!snow && k <= 0) { draw(scene, cam, null); fresh = true; return; }     // clean: straight to the screen
        const pr = renderer.getPixelRatio(); renderer.getDrawingBufferSize(size);
        const w = Math.max(64, Math.round(size.x / pr)), h = Math.max(48, Math.round(size.y / pr));
        if (rt.width !== w || rt.height !== h) { rt.setSize(w, h); fresh = true; }
        if (!snow) {
          if (hold > 0) hold--;                                   // a frozen picture, held a few frames
          else if (!fresh && Math.random() < 0.25 * k * k) hold = 1 + Math.floor(Math.random() * 6 * k);
          else {
            const cut = !fresh && Math.random() < 0.3 * k;          // a slice missed: only the part above the cut updates
            if (cut) { const y = Math.round(h * (0.2 + 0.6 * Math.random())); rt.scissor.set(0, y, w, h - y); rt.scissorTest = true; }
            draw(scene, cam, rt); rt.scissorTest = false; fresh = false;
          }
        }
        if (++keyN >= 8) { keyN = 0; U.key.value = Math.random() * 100; }     // which blocks are worst changes a few times a second
        U.k.value = k; U.seed.value = Math.random() * 100; U.snow.value = snow; U.pr.value = pr; U.res.value.set(w, h);
        renderer.render(sc, oc);
      },
      debug: { rt, U }
    };
  })();
  function quadRender() {                // from the render loop: true when it drew the frame
    if (!quad) return false;
    QFX.render(scene, camera, quad.k, quad.phase === 'down' || quad.k >= 1 ? 1 : 0);
    return true;
  }
  function quadZoom(f) {                 // the sUAS camera's zoom: Q_FOV wide to Q_FOV_MIN
    if (!quad) return;
    quad.fov = Math.max(Q_FOV_MIN, Math.min(Q_FOV, quad.fov * f)); setFov(); quad.hudN = 0;
  }
  document.getElementById('quad-zin').addEventListener('click', () => quadZoom(1 / 1.5));
  document.getElementById('quad-zout').addEventListener('click', () => quadZoom(1.5));
  window.__quad = { get q() { return quad; }, launch: quadLaunch, recover: quadRecover, end: quadEnd, QFX };
  const typingNow = () => { const a = document.activeElement; return !!a && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
  addEventListener('keydown', e => {
    if (!obs || typingNow()) return;
    if (quad) {                         // flying: the sUAS keys, held (quadTick); Esc recovers
      if (e.key === 'Escape') quadRecover();
      else if (e.key === '+' || e.key === '=') quadZoom(1 / 1.25);
      else if (e.key === '-') quadZoom(1.25);
      else { const m = Q_KEYS[e.key.toLowerCase()]; if (!m || e.ctrlKey || e.metaKey || e.altKey) return; qKeys.add(m); }
      e.preventDefault(); return;
    }
    const step = camOP ? THREE.MathUtils.degToRad(camFov) * 0.05 : binos ? 0.004 : 0.04;
    const arrow = /^Arrow(Up|Down|Left|Right)$/.test(e.key);
    if ((e.key === 'b' || e.key === 'B') && !camOP) { binos = !binos; setFov(); }
    else if (e.key === 'Escape') leaveObserver();
    else if (camOP && (e.key === '+' || e.key === '=')) camZoom(1 / 1.25);
    else if (camOP && e.key === '-') camZoom(1.25);
    else if (arrow && !camOP && !e.shiftKey) walk.keys.add(e.key);       // walk while held (obsTick)
    else if (e.key === 'ArrowLeft') { yaw -= step; applyLook(); }
    else if (e.key === 'ArrowRight') { yaw += step; applyLook(); }
    else if (e.key === 'ArrowUp') { pitch = Math.min(1.3, pitch + step); applyLook(); }
    else if (e.key === 'ArrowDown') { pitch = Math.max(-1.3, pitch - step); applyLook(); }
    else return;
    e.preventDefault();
  });
  addEventListener('keyup', e => { walk.keys.delete(e.key); qKeys.delete(Q_KEYS[e.key.toLowerCase()]); });
  addEventListener('blur', () => { walk.keys.clear(); qKeys.clear(); });
  let drag = null, pinch = 0;                // pinch (2026-11-18): two fingers zoom the sUAS or a camera OP
  const touches = new Map(), spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  canvas.addEventListener('pointerdown', e => {
    if (!obs) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    if (touches.size === 2) { pinch = spread(); drag = null; } else if (touches.size === 1) drag = { x: e.clientX, y: e.clientY };
  });
  const lift = e => { touches.delete(e.pointerId); pinch = 0; drag = null; };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointermove', e => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (obs && touches.size >= 2) { if (pinch) { const s = spread(), f = pinch / s; if (quad) quadZoom(f); else if (camOP) camZoom(f); pinch = s; } return; }
    if (!obs || !drag) return;
    // one screen height of drag turns the view by one field of view, so binoculars pan finely
    const k = THREE.MathUtils.degToRad(camera.fov) / canvas.clientHeight;
    yaw -= (e.clientX - drag.x) * k; pitch = Math.max(quad ? -1.5 : -1.3, Math.min(quad ? 0.35 : 1.3, pitch + (e.clientY - drag.y) * k));   // sUAS gimbal: near straight down to a little above level
    drag = { x: e.clientX, y: e.clientY }; applyLook();
  });
  function drawReticle() {
    if (reticle.hidden) return;
    const dpr = Math.min(devicePixelRatio, 2), w = reticle.clientWidth, h = reticle.clientHeight;
    reticle.width = w * dpr; reticle.height = h * dpr; rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = w / 2, cy = h / 2, f = (h / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const px = m => f * Math.tan(m * MIL);                 // mils off the centre -> pixels, true angular scale
    const R = f * Math.tan(THREE.MathUtils.degToRad(BINO_FIELD_DEG) / 2);
    // black outside the circular field
    rctx.fillStyle = '#000'; rctx.beginPath(); rctx.rect(0, 0, w, h); rctx.arc(cx, cy, R, 0, Math.PI * 2, true); rctx.fill('evenodd');
    rctx.strokeStyle = '#000'; rctx.lineWidth = 3; rctx.beginPath(); rctx.arc(cx, cy, R, 0, Math.PI * 2); rctx.stroke();
    // the Steiner M30r scale: horizontal +/-50, vertical +70/-50, labels every 10, ticks every 5
    rctx.strokeStyle = 'rgba(10,10,10,.9)'; rctx.fillStyle = 'rgba(10,10,10,.95)'; rctx.lineWidth = 1.6;
    rctx.font = '600 12px "IBM Plex Mono", monospace'; rctx.textAlign = 'center'; rctx.textBaseline = 'middle';
    const L = 7, S = 4;
    rctx.beginPath(); rctx.moveTo(cx - px(50), cy); rctx.lineTo(cx + px(50), cy); rctx.moveTo(cx, cy - px(70)); rctx.lineTo(cx, cy + px(50)); rctx.stroke();
    for (let m = -50; m <= 50; m += 5) {
      if (m === 0) continue;
      const x = cx + px(m), big = m % 10 === 0;
      rctx.beginPath(); rctx.moveTo(x, cy - (big ? L : S)); rctx.lineTo(x, cy + (big ? L : S)); rctx.stroke();
      if (big) rctx.fillText(String(Math.abs(m)), x, cy + 18);
    }
    for (let m = -50; m <= 70; m += 5) {
      if (m === 0) continue;
      const y = cy - px(m), big = m % 10 === 0;
      rctx.beginPath(); rctx.moveTo(cx - (big ? L : S), y); rctx.lineTo(cx + (big ? L : S), y); rctx.stroke();
      if (big) rctx.fillText(String(Math.abs(m)), cx - 22, y);
    }
  }
  addEventListener('resize', drawReticle);

  // ---- hover readout: march the mouse ray against the height grid
  const gEl = document.getElementById('g'), hEl = document.getElementById('h');
  const ray = new THREE.Raycaster(), m = new THREE.Vector2();
  function pick(px, py) {
    const r = canvas.getBoundingClientRect();
    m.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(m, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    // the click lands on what you see: a roof or wall if buildings are shown, else the ground
    const surf = (x, z) => { const g = heightAt(x, z), r = typeof CITY !== 'undefined' ? CITY.roofAt(x, z) : null; return (r !== null && r > g ? r : g) * ex; };
    let prev = 0;
    for (let t = 0; t < 70000; t += 8) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (!inPlay(x, z)) { prev = t; continue; }
      if (y <= surf(x, z)) {
        let lo = prev, hi = t;
        for (let k = 0; k < 20; k++) { const mid = (lo + hi) / 2; if (o.y + d.y * mid <= surf(o.x + d.x * mid, o.z + d.z * mid)) hi = mid; else lo = mid; }
        return { x: o.x + d.x * hi, z: o.z + d.z * hi };
      }
      prev = t;
    }
    return null;
  }
  const pad = v => String(Math.round(v)).padStart(5, '0');
  canvas.addEventListener('pointermove', e => {
    if (obs) return;                    // no grid or height under the cursor at an OP: that would be a free rangefinder
    const p = pick(e.clientX, e.clientY);
    if (!p) { gEl.textContent = '—'; hEl.textContent = '—'; return; }
    const E = CE + p.x, N = CN - p.z;
    gEl.textContent = '4Q FJ ' + pad(E - 600000) + ' ' + pad(N - 2300000);
    const c = Math.max(0, Math.min(NX - 1, Math.round((p.x + HW) / CELL - 0.5))), rr = Math.max(0, Math.min(NY - 1, Math.round((p.z + HH) / CELL - 0.5)));
    hEl.textContent = Math.abs(p.x) > HW || Math.abs(p.z) > HH ? 'open sea' : dm[rr * NX + c] < 0 ? 'sea (no data)' : heightAt(p.x, p.z).toFixed(0) + ' m';
  });

  // ---- controls
  const exBtns = [1, 2, 3].map(n => document.getElementById('ex' + n));
  exBtns.forEach((b, k) => b.addEventListener('click', () => { ex = k + 1; exBtns.forEach((o, j) => o.setAttribute('aria-pressed', String(j === k))); rebuild(); }));
  function toggle(id, fn) { const b = document.getElementById(id); b.addEventListener('click', () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); fn(on); }); }
  const gh = document.getElementById('gr-hybrid'), gp = document.getElementById('gr-photo'), gr = document.getElementById('gr-relief');
  function groundMode(m) {
    ground.material = m === 'relief' ? reliefMat : photoMat; URBAN.on.value = m === 'hybrid' ? 1 : 0;
    CITY.selectGround();
    if (window.__roads) window.__roads.visible = m === 'hybrid';
    for (const [b, k] of [[gh, 'hybrid'], [gp, 'photo'], [gr, 'relief']]) if (b) b.setAttribute('aria-pressed', String(k === m));
  }
  if (gh) gh.addEventListener('click', () => groundMode('hybrid'));
  gp.addEventListener('click', () => groundMode('photo'));
  gr.addEventListener('click', () => groundMode('relief'));
  toggle('tg-grid', on => { groups.grid.visible = on; });
  toggle('tg-enemy', on => { if (window.__opfor) window.__opfor.showEnemy = on; });
  toggle('tg-esym', on => { if (window.__opfor) window.__opfor.showSyms = on; });   // vehicles stay; diamonds, pips and names go
  toggle('tg-eroutes', on => { if (window.__opfor) window.__opfor.showRoutes = on; });
  let friendlyOn = true;                // Display → Friendly: every friendly position — OPs, cameras, firing units, UAS launch points
  toggle('tg-sketch', on => { friendlyOn = on; groups.sketch.visible = on; labelBox.hidden = !(on && showLabels); if (window.__fires) window.__fires.unitGroup.visible = on; });
  toggle('tg-labels', on => { showLabels = on; labelBox.hidden = !(on && groups.sketch.visible); symTagBox.hidden = !on; });

  // ---- FIRES: instructor firing units, point-and-shoot, bursts and arcs, on one sim clock.
  // Everything that decides an outcome reads sim time and a per-mission seed, so a run can be replayed.
  // The working scenario in this browser (STORE, beside OPS_KEY). A scenario file is these saved together;
  // loading one writes them and reloads the page.

  const FIRES = (() => {
    // Placeholder figures, all in one place. Replace with real values when supplied.
    const TYPES = {
      m777: { label: 'M777 155 mm battery', short: 'M777', tubes: 6, min: 2500, max: 22000, angle: 'low',
              interval: 15, sheaf: 100, sR: R => 10 + 0.0035 * R, sD: R => 5 + 0.0015 * R, burst: 1.0 },
      m119: { label: 'M119 105 mm battery', short: 'M119', tubes: 6, min: 1500, max: 11500, angle: 'low',
              interval: 10, sheaf: 80, sR: R => 8 + 0.004 * R, sD: R => 4 + 0.002 * R, burst: 0.75 },
      m120: { label: '120 mm mortar section', short: '120mm', tubes: 4, min: 200, max: 7200, angle: 'high',
              interval: 8, sheaf: 60, sR: R => 10 + 0.008 * R, sD: R => 6 + 0.004 * R, burst: 0.8 },
      m252: { label: '81 mm mortar section', short: '81mm', tubes: 4, min: 80, max: 5600, angle: 'high',
              interval: 5, sheaf: 40, sR: R => 8 + 0.01 * R, sD: R => 5 + 0.005 * R, burst: 0.55 }
    };
    let simT = 0, speed = 1, nextId = 1, mapMode = false, arcsOn = true;
    const units = [], missions = [], fx = [], impactFns = [];   // impactFns: damage listens here (registered by DAMAGE)
    const $ = id => document.getElementById(id);
    const fmt = t => { const s = Math.max(0, Math.floor(t)); return 'T+' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    const gridTxt = (e, n) => { const g = toGrid(e, n); return g ? g : Math.round(e) + 'E ' + Math.round(n) + 'N'; };

    // ---- grids: MGRS in zone 4Q (this battlespace). Squares follow the zone-4 lettering.
    const COLS = 'ABCDEFGH', ROWS = 'ABCDEFGHJKLMNPQRSTUV';
    function toGrid(e, n) {
      const ci = Math.floor(e / 100000) - 1, ri = (Math.floor((n % 2000000) / 100000) + 5) % 20;
      if (ci < 0 || ci > 7) return null;
      return '4Q ' + COLS[ci] + ROWS[ri] + ' ' + String(Math.floor(e % 100000)).padStart(5, '0') + ' ' + String(Math.floor(n % 100000)).padStart(5, '0');
    }
    function parseGrid(str) {
      let s = String(str || '').toUpperCase().replace(/\s+/g, '');
      s = s.replace(/^0?4Q/, '');
      let sq = 'FJ';
      const m = s.match(/^([A-H])([A-HJ-NP-V])(\d+)$/);
      if (m) { sq = m[1] + m[2]; s = m[3]; }
      if (!/^\d+$/.test(s) || s.length % 2 || s.length < 6 || s.length > 10) return { err: 'Grid needs 6, 8 or 10 digits, e.g. 4Q FJ 21500 55200.' };
      const k = s.length / 2, mul = Math.pow(10, 5 - k);
      const e0 = (COLS.indexOf(sq[0]) + 1) * 100000, n0 = 2000000 + ((ROWS.indexOf(sq[1]) - 5 + 20) % 20) * 100000;
      // centre of the grid square named by the precision given
      return { e: e0 + Number(s.slice(0, k)) * mul + mul / 2 * (k < 5 ? 1 : 0), n: n0 + Number(s.slice(k)) * mul + mul / 2 * (k < 5 ? 1 : 0) };
    }
    const onMap = (e, n) => { const p = toLocal(e, n); return Math.abs(p.x) <= HW && Math.abs(p.z) <= HH; };
    const groundAt = (e, n) => { const p = toLocal(e, n); return heightAt(p.x, p.z); };
    const CFF_SHELL = 'HE/PD';                 // Call for fire is HE, fuze PD. Quick fire keeps its own munition list.
    function altAt(e, n) { return Math.round(groundAt(e, n)); }
    function syncAlt() {
      const el = $('fm-alt'); if (!el) return;
      const g = parseGrid($('fm-grid').value);
      if (g.err) { el.textContent = 'ALT —'; return; }
      el.textContent = 'ALT ' + altAt(g.e, g.n) + ' m';
    }

    // ---- deterministic randomness per mission
    function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

    // ---- unit symbols: friendly frame with a filled dot (artillery) or a dot under a chevron (mortar). Not checked against APP-6.
    const unitSymTex = {};
    function symbolTexture(t) {
      const k = t.angle === 'high' ? 'high' : 'low';
      if (unitSymTex[k]) return unitSymTex[k];
      const c = document.createElement('canvas'); c.width = 384; c.height = 128; const g = c.getContext('2d');   // frame ~25 px on screen
      g.fillStyle = SYM_FILL; g.strokeStyle = SYM_EDGE; g.lineWidth = 5;
      g.fillRect(155, 10, 74, 50); g.strokeRect(155, 10, 74, 50);
      g.fillStyle = SYM_EDGE; g.beginPath(); g.arc(192, 37, 8, 0, Math.PI * 2); g.fill();
      if (t.angle === 'high') { g.lineWidth = 4; g.beginPath(); g.moveTo(192, 16); g.lineTo(192, 29); g.stroke(); g.beginPath(); g.moveTo(184, 23); g.lineTo(192, 15); g.lineTo(200, 23); g.stroke(); }
      const tx = new THREE.CanvasTexture(c); tx.encoding = THREE.sRGBEncoding; return unitSymTex[k] = tx;
    }
    const unitGroup = new THREE.Group(), fxGroup = new THREE.Group(), arcGroup = new THREE.Group();
    unitGroup.name = 'fires: units'; fxGroup.name = 'fires: bursts'; arcGroup.name = 'fires: trajectories'; scene.add(unitGroup, fxGroup, arcGroup);
    function placeSprite(u) {
      const onm = onMap(u.e, u.n);
      let p = toLocal(u.e, u.n), y = (onm ? heightAt(p.x, p.z) * ex : 0) + 60;
      if (!onm) { const k = Math.min(HW / Math.abs(p.x || 1e-9), HH / Math.abs(p.z || 1e-9)) * 0.985; p = { x: p.x * k, z: p.z * k }; }
      u.sprite.position.set(p.x, y, p.z);
    }
    // name on the map: callsign then type ("Steel Rain M777"); no callsign keeps the old "M777 A"
    function addUnit(type, e, n, alt, cs) {
      const t = TYPES[type], count = units.filter(u => u.type === type).length + 1;
      cs = String(cs || '').trim();
      const name = cs ? cs + ' ' + t.short : t.short + ' ' + 'ABCDEFGHJKLMNPQRSTUVWXYZ'[(count - 1) % 24];
      const u = { id: nextId++, type, name, cs, e, n, alt: onMap(e, n) ? null : (alt || 0) };
      u.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: symbolTexture(t, name), depthTest: false, transparent: true }));
      u.sprite.scale.set(384 * SYM_K, 128 * SYM_K, 1); u.sprite.material.sizeAttenuation = false; u.sprite.renderOrder = 10;
      unitGroup.add(u.sprite); symTag(u.sprite, name); placeSprite(u); units.push(u);
      log('Placed ' + name + ' at ' + gridTxt(e, n) + (onMap(e, n) ? '' : ' (off map)'));
      drawUnits(); return u;
    }
    function gunPos(u) {                     // world position of the guns, used for arcs and range
      const p = toLocal(u.e, u.n); const g = onMap(u.e, u.n) ? heightAt(p.x, p.z) : (u.alt || 0);
      return new THREE.Vector3(p.x, g * ex + 3, p.z);
    }

    // ---- UI: units
    let placing = null, moving = null, picking = false;
    const placeMsg = $('place-msg'), fmMsg = $('fm-msg');
    function msg(el, text, cls) { el.textContent = text; el.className = 'msg' + (cls ? ' ' + cls : ''); }
    // FDC radio traffic (ATP 3-09.30 ch. 4): the observer hears these words, not charge and QE.
    const radioLines = [];
    function radio(line, cls) {
      radioLines.push(line); if (radioLines.length > 10) radioLines.shift();
      msg(fmMsg, radioLines.join('\n'), cls); log(line);
    }
    function radioClear() { radioLines.length = 0; }
    function unable(why) { radioClear(); radio('UNABLE, ' + why + ', OVER.', 'bad'); }
    // Position firing units (Lee, 2026-11-11): one dropdown, cannon artillery or a tactical UAS launch point.
    // A UAS choice places a launch point in the UAS module (launched from the UAS panel). Values: gun type key, or 'uas:<family>'.
    const OWA = { altius: 'Altius launch point', switchblade: 'Switchblade launch point', lucas: 'LUCAS launch point' };
    const UAS_SHORT = { altius: 'Altius', switchblade: 'Switchblade', lucas: 'LUCAS' };
    { const s = $('place-type'), grp = (label, items) => { const og = document.createElement('optgroup'); og.label = label;
        for (const [v, t] of items) { const o = document.createElement('option'); o.value = v; o.textContent = t; og.appendChild(o); } s.appendChild(og); };
      grp('Cannon artillery', Object.entries(TYPES).map(([k, t]) => [k, t.label]));
      grp('Tactical UAS', Object.entries(OWA).map(([k, t]) => ['uas:' + k, t])); }
    function placeAt(kind, e, n, alt) {      // returns an error string, or '' when placed
      const cs = $('place-cs').value.trim();
      if (kind.startsWith('uas:')) {
        const fam = kind.slice(4), p = toLocal(e, n);
        if (!onMap(e, n) && fam !== 'lucas') return 'Altius and Switchblade launch points must be on the map.';
        const lp = UAS.debug.addLP(fam, p.x, p.z, cs ? cs + ' ' + UAS_SHORT[fam] : undefined);
        msg(placeMsg, 'Placed ' + lp.name + '. Launch it from the UAS panel.'); return '';
      }
      const u = addUnit(kind, e, n, alt, cs); msg(placeMsg, 'Placed ' + u.name + '.'); return '';
    }
    function armPlace() {
      const k = $('place-type').value, label = k.startsWith('uas:') ? OWA[k.slice(4)] : TYPES[k].label;
      placing = k; moving = null; picking = false; msg(placeMsg, 'Click the map to place the ' + label + '. Esc cancels.', 'arm');
    }
    $('place-click').addEventListener('click', armPlace);
    $('place-go').addEventListener('click', () => {
      const g = parseGrid($('place-grid').value); if (g.err) return msg(placeMsg, g.err, 'bad');
      if (moving) { moveUnit(moving, g.e, g.n, Number($('place-alt').value) || 0); return; }
      placing = null; const err = placeAt($('place-type').value, g.e, g.n, Number($('place-alt').value) || 0); if (err) msg(placeMsg, err, 'bad');
    });
    let UL = null;                           // the UAS module's launch points, linked once UAS starts (it is built after FIRES)
    function moveUnit(u, e, n, alt) {
      if (u.lp) { const p = toLocal(e, n), err = UL.moveLP(u.lp, p.x, p.z); moving = null; return msg(placeMsg, err || 'Moved ' + u.lp.name + '.', err ? 'bad' : ''); }
      u.e = e; u.n = n; u.alt = onMap(e, n) ? null : (alt || 0); placeSprite(u); moving = null;
      log('Moved ' + u.name + ' to ' + gridTxt(e, n) + (onMap(e, n) ? '' : ' (off map)')); msg(placeMsg, 'Moved.'); drawUnits();
    }
    const unitList = () => units.map(u => ({ type: u.type, cs: u.cs || undefined, e: Math.round(u.e), n: Math.round(u.n), alt: u.alt }));
    function dropUnitSprite(u) { if (!u || !u.sprite) return; unitGroup.remove(u.sprite); u.sprite.material.dispose(); }
    // room: a student's firing units follow the host's list (friendly positions on the map)
    function setUnits(list) {
      for (const u of units) dropUnitSprite(u); units.length = 0;
      for (const u of list || []) if (TYPES[u.type]) addUnit(u.type, u.e, u.n, u.alt, u.cs);
    }
    function drawUnits() {
      if (!NOSAVE) try { localStorage.setItem(STORE.units, JSON.stringify(unitList())); } catch (e) {}
      const L = $('ulist'); L.textContent = '';
      for (const u of units) {
        const row = document.createElement('div'); row.className = 'urow';
        const nm = document.createElement('span'); nm.className = 'un'; nm.textContent = u.name;
        const gr = document.createElement('span'); gr.className = 'ug'; gr.textContent = gridTxt(u.e, u.n) + (onMap(u.e, u.n) ? '' : '  off map'); nm.appendChild(gr);
        const mv = document.createElement('button'); mv.textContent = 'Move'; mv.addEventListener('click', () => { moving = u; placing = null; msg(placeMsg, 'Click the map, or type a grid and press Place, to move ' + u.name + '.', 'arm'); });
        const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.addEventListener('click', () => { dropUnitSprite(u); units.splice(units.indexOf(u), 1); log('Removed ' + u.name); drawUnits(); });
        row.append(nm, mv, rm); L.appendChild(row);
      }
      if (UL) for (const lp of UL.lps) {          // UAS launch points: same list, moved and removed through the UAS module
        const row = document.createElement('div'); row.className = 'urow';
        const nm = document.createElement('span'); nm.className = 'un'; nm.textContent = lp.name;
        const gr = document.createElement('span'); gr.className = 'ug'; const E = CE + lp.x, N = CN - lp.z;
        gr.textContent = 'Launch point · ' + gridTxt(E, N) + (onMap(E, N) ? '' : '  off map'); nm.appendChild(gr);
        const mv = document.createElement('button'); mv.textContent = 'Move'; mv.addEventListener('click', () => { moving = { lp }; placing = null; picking = false; msg(placeMsg, 'Click the map, or type a grid and press Place, to move ' + lp.name + '.', 'arm'); });
        row.append(nm, mv, UL.lpRemoveBtn(lp, (t, c) => msg(placeMsg, t, c))); L.appendChild(row);
      }
      const sel = $('fm-unit'), keep = sel.value; sel.textContent = '';
      if (!units.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Place a unit first'; sel.appendChild(o); }
      for (const u of units) { const o = document.createElement('option'); o.value = String(u.id); o.textContent = u.name; sel.appendChild(o); }
      if (units.some(u => String(u.id) === keep)) sel.value = keep;
      if (typeof syncAngle === 'function') syncAngle();
      if (typeof syncCff === 'function') syncCff();
    }

    // ---- BALLISTICS (Lee, 2026-11-02): a point-mass shell with gravity and quadratic drag (a = −k|v|v), constant air
    //      density, stepped at 0.05 s. Notional, not firing tables: top muzzle velocity per weapon is a public round figure,
    //      charges are fractions of it, and k was fitted (once, offline) so the top charge's maximum range = the unit's
    //      max range. Every value here is a placeholder. The path drives the drawn arc, the shells, time of flight and masking.
    const BAL = (() => {
      const G = 9.81, DT = 0.05, MIL = 6400 / (2 * Math.PI);
      const W = {                      // v: top muzzle velocity m/s; ch: charges as fractions of v; k: fitted drag constant
        m777: { v: 827, ch: [0.35, 0.5, 0.65, 0.8, 1],        k: 5.362e-5 },
        m119: { v: 494, ch: [0.35, 0.5, 0.65, 0.8, 1],        k: 7.284e-5 },
        m120: { v: 318, ch: [0.2, 0.35, 0.5, 0.7, 0.85, 1],   k: 5.849e-5 },
        m252: { v: 264, ch: [0.15, 0.3, 0.45, 0.6, 0.8, 1],   k: 5.117e-5 }
      };
      const LOW_MAX = 600, HIGH_BEST = 1150, HIGH_MIN = 800, HIGH_MAX = 1350;   // charge choice, mils
      function fly(v, th, k, dh, keep) {   // until the shell comes down through height dh (target minus gun); x along the line, y up, t s
        let x = 0, y = 0, vx = v * Math.cos(th), vy = v * Math.sin(th), t = 0; const pts = keep ? [{ x: 0, y: 0, t: 0 }] : null;
        for (let i = 0; i < 20000; i++) {
          const s = Math.hypot(vx, vy), nvx = vx - k * s * vx * DT, nvy = vy + (-G - k * s * vy) * DT;
          const nx = x + (vx + nvx) / 2 * DT, ny = y + (vy + nvy) / 2 * DT;
          if (nvy < 0 && ny <= dh) { const f = (y - dh) / ((y - ny) || 1); x += (nx - x) * f; t += DT * f; if (keep) pts.push({ x, y: dh, t }); return { R: x, tof: t, pts }; }
          x = nx; y = ny; vx = nvx; vy = nvy; t += DT; if (keep) pts.push({ x, y, t });
        }
        return { R: x, tof: t, pts };
      }
      const maxCache = new Map();
      function maxR(v, k, dh) {
        const key = v + '|' + Math.round(dh / 20); if (maxCache.has(key)) return maxCache.get(key);
        let a = 0.2, b = 1.2; for (let i = 0; i < 30; i++) { const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3; if (fly(v, m1, k, dh).R < fly(v, m2, k, dh).R) a = m1; else b = m2; }
        const th = (a + b) / 2, r = { th, R: fly(v, th, k, dh).R }; maxCache.set(key, r); return r;
      }
      function solveCharge(v, k, R, dh, high) {
        const m = maxR(v, k, dh); if (m.R < R) return null;
        let a = high ? m.th : 0.005, b = high ? 1.48 : m.th;
        if (high && fly(v, b, k, dh).R > R) return null;          // too close for this charge at high angle
        for (let i = 0; i < 36; i++) { const c = (a + b) / 2, r = fly(v, c, k, dh).R; if ((r < R) !== high) a = c; else b = c; }
        const th = (a + b) / 2; return { th, qe: th * MIL, ...fly(v, th, k, dh, true) };
      }
      // the FDC's pick: low angle = lowest charge that reaches below LOW_MAX mils (else the lowest that reaches);
      // high angle = the charge whose QE is closest to HIGH_BEST within HIGH_MIN..HIGH_MAX (else any high-angle solution)
      function solve(type, R, dh, high) {
        const w = W[type], sols = w.ch.map((c, i) => { const s = solveCharge(w.v * c, w.k, R, dh, high); return s && Object.assign(s, { ch: i + 1, v: w.v * c }); }).filter(Boolean);
        if (!sols.length) return { err: high ? 'No charge reaches at high angle' : 'No charge reaches' };
        let s;
        if (!high) s = sols.find(o => o.qe <= LOW_MAX) || sols[0];
        else { const band = sols.filter(o => o.qe >= HIGH_MIN && o.qe <= HIGH_MAX); s = (band.length ? band : sols).reduce((a, o) => Math.abs(o.qe - HIGH_BEST) < Math.abs(a.qe - HIGH_BEST) ? o : a); }
        s.high = high; return s;
      }
      return { solve, W, MIL, LOW_MAX, HIGH_BEST, HIGH_MIN, HIGH_MAX, fly };
    })();
    // walk one round's path (the mission path stretched to the round's own range and bearing): the first building or
    // terrain crest below it is where it bursts. Off-map stretches are not checked; the first 30 m from the guns are skipped.
    const MASK_TOP = 1200;             // only test where the shell is below this height (m) — buildings and hills are lower
    function maskRound(sol, G, gH, ux, uz, Rr) {
      const P = sol.pts, sc = Rr / (sol.R || 1);
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i]; if (Math.min(a.y, b.y) + gH > MASK_TOP) continue;
        const L = (b.x - a.x) * sc, n = Math.max(1, Math.ceil(L / 5));
        for (let j = 1; j <= n; j++) {
          const f = j / n, x = (a.x + (b.x - a.x) * f) * sc; if (x < 30 || x > Rr - 1) continue;
          const px = G.x + ux * x, pz = G.z + uz * x; if (Math.abs(px) > HW || Math.abs(pz) > HH) continue;
          const h = gH + a.y + (b.y - a.y) * f, gr = heightAt(px, pz), roof = CITY.roofAt(px, pz, true);
          if (roof !== null && h < roof) { const y = h > roof - 6 ? roof : h; return { x: px, z: pz, y, t: a.t + (b.t - a.t) * f, what: 'building', above: y - gr }; }   // through the roof: burst on it
          if (h < gr - 0.5) return { x: px, z: pz, y: gr, t: a.t + (b.t - a.t) * f, what: 'terrain', above: 0 };
        }
      }
      return null;
    }
    // ---- CALL FOR FIRE (Lee, 2026-11-11): the Fire Mission Sim's call for fire (js/sim-missions.js).
    //      TYPE OF MISSION sets how many tubes fire, how many rounds each and how far apart: the sim's table, sized to the
    //      unit ('all' = every tube, 'half' = half rounded up, the sim's 3 of 6). Fire for effect keeps the rounds-per-tube
    //      choice (no ammunition limit, Lee 2026-11-02). iv null = the unit's own interval.
    //      METHOD OF CONTROL says only WHEN the guns fire; the flight is the same once they do. When ready: on Send.
    //      At my command: laid and held until the instructor presses FIRE. Time on target: fired at TOT − time of flight,
    //      so the first rounds land at the TOT (sim clock); a TOT inside the time of flight is refused, with the earliest.
    //      A held mission is solved again when it fires, so a unit moved meanwhile shoots from where it is now, and one
    //      removed or out of range cancels with a log line. No acknowledgement delay: the instructor is the FDC.
    //      After Send the panel shows the FDC radio reply (ATP 3-09.30): Message to Observer, then READY / SHOT /
    //      SPLASH / ROUNDS COMPLETE. Charge and QE stay in the Logbook.
    const MTYPES = {
      ffe:  { label: 'Fire for effect',       tubes: 'all',  per: null, iv: null },
      isup: { label: 'Immediate suppression', tubes: 'all',  per: 1,    iv: null },
      adj:  { label: 'Adjust fire',           tubes: 'half', per: 1,    iv: null },
      sup:  { label: 'Suppression',           tubes: 1,      per: 18,   iv: 7 }
    };
    const CTL = { ready: 'when ready', amc: 'at my command', tot: 'time on target' };
    for (const [k, v] of Object.entries(MTYPES)) { const o = document.createElement('option'); o.value = k; o.textContent = v.label; $('fm-type').appendChild(o); }
    function shapeOf(t, mt, rds) {
      const M = MTYPES[mt] || MTYPES.ffe;
      return { n: M.tubes === 'all' ? t.tubes : M.tubes === 'half' ? Math.ceil(t.tubes / 2) : M.tubes, per: M.per || rds, iv: M.iv || t.interval };
    }
    const held = [];                        // laid missions waiting: { id, spec, ctl, tot, fireAt (null = at my command) }
    let nextMid = 1, nextTgt = 1001;        // AA1001… target numbers assigned in the MTO
    const unitCall = u => String((u && (u.cs || u.name)) || 'GUNS').toUpperCase();
    const roundsWord = n => n === 1 ? '1 ROUND' : n + ' ROUNDS';
    function mtoLine(u, p, tn, ctl, tot) {
      const bits = ['MESSAGE TO OBSERVER', unitCall(u), roundsWord(p.sh.per), 'TARGET ' + tn];
      if (p.high) bits.push('TIME OF FLIGHT ' + Math.round(p.tof) + ' SECONDS');   // ATP 3-09.30 para 4-78
      if (ctl === 'tot' && tot !== null) bits.push('TIME ON TARGET ' + fmt(tot));
      return bits.join(', ') + ', OVER.';
    }
    function plan(s) {                      // s: { uid, e, n, mt, rds, angle } → the solved mission, or { err }
      const u = units.find(x => x.id === s.uid); if (!u) return { err: 'Firing unit removed' };
      const g = { e: s.e, n: s.n }, t = TYPES[u.type], R = Math.hypot(g.e - u.e, g.n - u.n);
      if (R > t.max) return { err: `Out of range: ${(R / 1000).toFixed(1)} km, ${t.short} max ${(t.max / 1000).toFixed(1)} km.` };
      if (R < t.min) return { err: `Inside minimum range: ${Math.round(R)} m, ${t.short} min ${t.min} m.` };
      const high = t.angle === 'high' || s.angle === 'high';
      const G = toLocal(u.e, u.n), gH = onMap(u.e, u.n) ? heightAt(G.x, G.z) : (u.alt || 0), tl = toLocal(g.e, g.n), tH = heightAt(tl.x, tl.z);
      const sol = BAL.solve(u.type, R, tH - gH, high);
      if (sol.err) return { err: `${sol.err}: ${(R / 1000).toFixed(1)} km${high && t.angle !== 'high' ? '. Try Low.' : '.'}` };
      return { u, t, g, R, high, G, gH, sol, tof: sol.tof, sh: shapeOf(t, s.mt, s.rds), mt: s.mt };
    }
    function launch(id, p, t0, meta) {            // the guns fire at t0
      const { u, t, g, R, G, gH, sol, tof, sh, high } = p, r = rng(id * 2654435761 + u.id * 97);
      const ux = (g.e - u.e) / R, uy = (g.n - u.n) / R;       // gun-target line, east/north components
      const impacts = [], volEnd = [];
      for (let k = 0; k < sh.per; k++) for (let j = 0; j < sh.n; j++) {
        const lat = sh.n > 1 ? (j / (sh.n - 1) - 0.5) * t.sheaf * (sh.n - 1) / (t.tubes - 1) : 0;  // parallel sheaf across the gun-target line
        const dr = gauss(r) * t.sR(R), dd = gauss(r) * t.sD(R) + lat;
        const e = g.e + ux * dr - uy * dd, n = g.n + uy * dr + ux * dd, fired = t0 + k * sh.iv + r() * 1.5;
        const Rr = Math.hypot(e - u.e, n - u.n), hit = maskRound(sol, G, gH, (e - u.e) / Rr, -(n - u.n) / Rr, Rr);
        const imp = hit ? { t: fired + hit.t, e: CE + hit.x, n: CN - hit.z, y: hit.y, what: hit.what, above: hit.above, done: false }
                        : { t: fired + tof, e, n, done: false };
        impacts.push(imp); volEnd[k] = Math.max(volEnd[k] || 0, imp.t);
      }
      const tn = meta && meta.tn, mt = (meta && meta.mt) || p.mt, alt = meta && meta.alt;
      const m = { id, u, t, g, R, tof, per: sh.per, iv: sh.iv, t0, impacts, splash: false, endT: Math.max(...impacts.map(i => i.t)), arc: null, shells: [], sol, G, gH, volEnd, tn, mt, high, roundsComplete: false, alt, shell: CFF_SHELL };
      missions.push(m); buildArc(m);
      NET.emit('shot', shotOut(m));                // a room's students draw the shells in flight (bursts come separately)
      const masked = impacts.filter(i => i.what).length;
      log(`M${id} ${u.name} → ${gridTxt(g.e, g.n)}, ${sh.per} rd × ${sh.n}, range ${(R / 1000).toFixed(1)} km, ${high ? 'HIGH' : 'LOW'} ch ${sol.ch} QE ${Math.round(sol.qe)} mils, ToF ${Math.round(tof)} s — SHOT` + (masked ? `, ${masked} masked` : ''), { k: 'shot', at: t0, end: m.endT });
      if (tn) radio('SHOT, OVER.');               // ATP 3-09.30 para 4-91: after the initial round
    }
    function parseTot(v) {                  // "T+05:30" or "5:30" (sim clock, minutes may pass 59) → seconds, or null
      const m = /^\s*(?:T\s*\+\s*)?(\d{1,4}):([0-5]\d)\s*$/i.exec(v || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    }
    $('fm-pick').addEventListener('click', () => { picking = true; placing = null; moving = null; msg(fmMsg, 'Click the target on the map. Esc cancels.', 'arm'); });
    $('fm-fire').addEventListener('click', send);
    function send() {
      const u = units.find(x => String(x.id) === $('fm-unit').value);
      if (!u) return unable('NO FIRING UNIT');
      const g = parseGrid($('fm-grid').value); if (g.err) return unable(g.err.replace(/\.$/, '').toUpperCase());
      { const q = toLocal(g.e, g.n); if (!inPlay(q.x, q.z)) return unable('TARGET OFF MAP'); }
      const spec = { uid: u.id, e: g.e, n: g.n, mt: $('fm-type').value, rds: Number($('fm-rds').value), angle };
      const p = plan(spec);
      if (p.err) return unable(p.err.replace(/\.$/, '').toUpperCase());
      const ctl = $('fm-control').value; let tot = null;
      if (ctl === 'tot') {
        tot = parseTot($('fm-tot').value);
        if (tot === null) return unable('TIME ON TARGET NEEDS A SIM CLOCK TIME');
        if (tot - p.tof < simT) return unable('TIME ON TARGET INSIDE TIME OF FLIGHT, EARLIEST ' + fmt(Math.ceil(simT + p.tof + 1)));
      }
      const id = nextMid++, tn = 'AA' + String(nextTgt++).padStart(4, '0'), alt = altAt(g.e, g.n);
      syncAlt();
      log(`M${id} CFF ${u.name}: ${MTYPES[spec.mt].label.toLowerCase()}, grid ${gridTxt(g.e, g.n)}, alt ${alt} m, ${CFF_SHELL}, ${p.sh.per} rd × ${p.sh.n}, ${CTL[ctl]}${tot !== null ? ' ' + fmt(tot) : ''}, target ${tn}`, { k: 'cff' });
      radioClear();
      // Immediate suppression is one transmission and a read-back; ATP table 4-5 shows no MTO.
      if (spec.mt === 'isup') radio('IMMEDIATE SUPPRESSION, GRID ' + gridTxt(g.e, g.n).toUpperCase() + ', ALTITUDE ' + alt + ', OUT.');
      else radio(mtoLine(u, p, tn, ctl, tot));
      if (ctl === 'ready') return launch(id, p, simT, { tn, mt: spec.mt, alt });
      held.push({ id, spec, ctl, tot, fireAt: tot !== null ? tot - p.tof : null, name: u.name, label: MTYPES[spec.mt].label, tn, alt });
      if (ctl === 'amc') radio(unitCall(u) + ' IS READY, OVER.');   // ATP 3-09.30 para 4-50
      drawHeld();
    }
    function fireHeld(h, t0) {
      held.splice(held.indexOf(h), 1);
      const p = plan(h.spec);
      if (p.err) { log(`M${h.id} cancelled: ${p.err}`); unable(p.err.replace(/\.$/, '').toUpperCase()); }
      else { if (h.ctl === 'amc') log(`M${h.id} FIRE`); launch(h.id, p, t0, { tn: h.tn, mt: h.spec.mt, alt: h.alt }); }
      drawHeld();
    }
    function drawHeld() {
      const L = $('fm-held'); L.textContent = '';
      for (const h of held) {
        const row = document.createElement('div'); row.className = 'urow';
        const nm = document.createElement('span'); nm.className = 'un'; nm.textContent = `${h.tn || ('M' + h.id)} ${h.name} · ${h.label}`;
        const gr = document.createElement('span'); gr.className = 'ug';
        gr.textContent = h.ctl === 'tot' ? `TOT ${fmt(h.tot)} · fires ${fmt(h.fireAt)}` : 'At my command · ready'; nm.appendChild(gr); row.appendChild(nm);
        if (h.ctl === 'amc') { const f = document.createElement('button'); f.className = 'fire-btn'; f.textContent = 'FIRE'; f.addEventListener('click', () => fireHeld(h, simT)); row.appendChild(f); }
        const c = document.createElement('button'); c.textContent = 'Cancel';
        c.addEventListener('click', () => { held.splice(held.indexOf(h), 1); log(`M${h.id} cancelled`); msg(fmMsg, radioLines.concat('Mission cancelled.').join('\n')); drawHeld(); });
        row.appendChild(c); L.appendChild(row);
      }
    }
    function tickHeld() {                   // a time on target fires on its own, at the exact moment
      for (const h of held.slice()) if (h.fireAt !== null && simT >= h.fireAt) fireHeld(h, h.fireAt);
    }
    // the form follows the choices: rounds per tube only for fire for effect (the other types fix it), TOT field only for TOT
    function syncCff() {
      const mt = $('fm-type').value, u = units.find(x => String(x.id) === $('fm-unit').value), ffe = mt === 'ffe';
      $('fm-rds').hidden = !ffe; const sh = $('fm-shape'); sh.hidden = ffe;
      if (!ffe) { const s = shapeOf(u ? TYPES[u.type] : { tubes: 6, interval: 15 }, mt, 1);
        sh.textContent = `${s.n} tube${s.n === 1 ? '' : 's'} × ${s.per} rd${s.per === 1 ? '' : 's'}` + (s.per > 1 ? `, ${s.iv} s apart` : ''); }
      const tot = $('fm-control').value === 'tot', ti = $('fm-tot'); ti.hidden = !tot;
      if (tot && !ti.value) ti.value = fmt(Math.ceil((simT + 180) / 60) * 60);   // a suggestion: the next whole minute, 3 or more out
    }
    $('fm-type').addEventListener('change', syncCff); $('fm-control').addEventListener('change', syncCff); $('fm-unit').addEventListener('change', syncCff);
    $('fm-grid').addEventListener('input', syncAlt); $('fm-grid').addEventListener('change', syncAlt);
    // Low / High angle (Lee, 2026-11-02: High is the default — most of this terrain needs it). Mortars are always high.
    let angle = 'high';
    function syncAngle() {
      const u = units.find(x => String(x.id) === $('fm-unit').value), mortar = !!u && TYPES[u.type].angle === 'high';
      $('fm-low').disabled = mortar; $('fm-low').title = mortar ? 'Mortars fire high angle only' : 'Low angle: flatter, faster, masked by buildings';
      const a = mortar ? 'high' : angle; $('fm-high').setAttribute('aria-pressed', String(a === 'high')); $('fm-low').setAttribute('aria-pressed', String(a === 'low'));
    }
    $('fm-high').addEventListener('click', () => { angle = 'high'; syncAngle(); });
    $('fm-low').addEventListener('click', () => { angle = 'low'; syncAngle(); });
    $('fm-unit').addEventListener('change', syncAngle);

    // ---- QUICK FIRE (Lee, 2026-11-11): the instructor paints effects on a point. No firing unit, no flight: rounds land
    //      now, scattered round the aim point (gaussian, sd m 1σ each axis), one every gap s. Damage rolls as for any burst,
    //      with the radii in DAMAGE.R under the same key. All figures placeholders (Claude's proposal, unsourced).
    //      n: default count · sd: default spread · gap: s between impacts · burst: visual size (155 = 1)
    const QF = {
      m777:    { cat: 'Artillery', label: '155 mm',            n: 6,  ns: [1, 6, 12, 18, 36], sd: 35, gap: 0.6, burst: 1.0 },
      m119:    { cat: 'Artillery', label: '105 mm',            n: 6,  ns: [1, 6, 12, 18, 36], sd: 30, gap: 0.6, burst: 0.75 },
      m120:    { cat: 'Artillery', label: '120 mm mortar',     n: 4,  ns: [1, 4, 8, 16],      sd: 30, gap: 0.6, burst: 0.8 },
      m252:    { cat: 'Artillery', label: '81 mm mortar',      n: 4,  ns: [1, 4, 8, 16],      sd: 25, gap: 0.6, burst: 0.55 },
      gmlrs:   { cat: 'Rocket artillery', label: 'GMLRS (unitary)', n: 1, ns: [1, 2, 4, 6, 12], sd: 4,  gap: 4,   burst: 1.4 },
      rt_mk15: { cat: 'Rocket artillery', label: 'RT-2000 Mk15 117 mm', n: 45, ns: [1, 15, 45, 90], sd: 90, gap: 0.25, burst: 0.7 },
      rt_mk30: { cat: 'Rocket artillery', label: 'RT-2000 Mk30 180 mm', n: 27, ns: [1, 9, 27, 54], sd: 120, gap: 0.35, burst: 0.9 },
      rt_mk45: { cat: 'Rocket artillery', label: 'RT-2000 Mk45 227 mm', n: 12, ns: [1, 6, 12, 24], sd: 150, gap: 0.5, burst: 1.1 },
      atacms:  { cat: 'Rocket artillery', label: 'ATACMS (unitary)', n: 1, ns: [1, 2],            sd: 6,  gap: 0,   burst: 2.0 },
      mk81:    { cat: 'AirDrop', label: '250 lb',                n: 1,  ns: [1, 2, 4, 8],       sd: 5,  gap: 0.15, burst: 1.6 },
      mk82:    { cat: 'AirDrop', label: '500 lb',                n: 1,  ns: [1, 2, 4, 8],       sd: 5,  gap: 0.15, burst: 2.0 },
      mk83:    { cat: 'AirDrop', label: '1,000 lb',              n: 1,  ns: [1, 2, 4],          sd: 5,  gap: 0.15, burst: 2.6 },
      mk84:    { cat: 'AirDrop', label: '2,000 lb',              n: 1,  ns: [1, 2, 4],          sd: 5,  gap: 0.15, burst: 3.3 }
    };
    const quicks = []; let painting = false, qfId = 0;
    const qfMsg = $('qf-msg'), qfMun = $('qf-mun'), qfN = $('qf-n');
    { let og = null; for (const [k, q] of Object.entries(QF)) {
        if (!og || og.label !== q.cat) { og = document.createElement('optgroup'); og.label = q.cat; qfMun.appendChild(og); }
        const o = document.createElement('option'); o.value = k; o.textContent = q.label; og.appendChild(o); } }
    function qfCounts() {
      const q = QF[qfMun.value]; qfN.textContent = '';
      for (const n of q.ns) { const o = document.createElement('option'); o.value = String(n); o.textContent = n + (q.cat === 'AirDrop' ? (n > 1 ? ' airdrops' : ' airdrop') : q.cat === 'Artillery' ? ' rds' : n > 1 ? ' rockets' : ' rocket'); qfN.appendChild(o); }
      qfN.value = String(q.n);
    }
    qfMun.addEventListener('change', qfCounts); qfCounts();
    function quickFire(e, n) {
      const k = qfMun.value, q = QF[k];
      { const p = toLocal(e, n); if (!inPlay(p.x, p.z)) return msg(qfMsg, 'That point is off the map.', 'bad'); }
      const cnt = Number(qfN.value) || q.n, sd = Number($('qf-sd').value) || q.sd, id = ++qfId, r = rng(id * 40503 + 7), impacts = [];
      for (let j = 0; j < cnt; j++) {
        const ie = e + (cnt > 1 || sd > 1 ? gauss(r) * sd : 0), inn = n + (cnt > 1 || sd > 1 ? gauss(r) * sd : 0), pl = toLocal(ie, inn);
        if (!inPlay(pl.x, pl.z)) continue;
        const roof = CITY.ready ? CITY.roofAt(pl.x, pl.z, true) : null, t = simT + j * q.gap + (q.gap ? r() * q.gap * 0.5 : 0);
        impacts.push(roof !== null ? { t, e: ie, n: inn, y: roof, what: 'building', above: roof - heightAt(pl.x, pl.z), done: false } : { t, e: ie, n: inn, done: false });
      }
      const m = { tag: 'Q' + id, mun: k, t: { burst: q.burst }, impacts, endT: Math.max(simT, ...impacts.map(i => i.t)), logged: false };
      quicks.push(m);
      log(`Q${id} quick fire ${cnt} × ${q.label} → ${gridTxt(e, n)}, spread ${sd} m`, { k: 'shot', end: m.endT });
      msg(qfMsg, `Q${id}: ${cnt} × ${q.label} on ${gridTxt(e, n)}.` + (painting ? ' Click again to fire more; Esc stops.' : ''));
    }
    $('qf-fire').addEventListener('click', () => { const g = parseGrid($('qf-grid').value); if (g.err) return msg(qfMsg, g.err, 'bad'); quickFire(g.e, g.n); });
    function setPaint(on) {
      painting = on; $('qf-paint').setAttribute('aria-pressed', String(on));
      document.body.classList.toggle('qf-armed', on); $('qf-armed').hidden = !on; armedText();
      if (on) { placing = moving = null; picking = false; msg(qfMsg, 'Click the map to fire there. Esc stops.', 'arm'); } else msg(qfMsg, 'Stopped.');
    }
    $('qf-paint').addEventListener('click', () => setPaint(!painting));
    $('qf-stop').addEventListener('click', () => setPaint(false));
    // another map-click task (place, move, pick a target) disarms quick fire, so the reticle never lies about what a click does
    document.addEventListener('click', () => { if (painting && (placing || moving || picking)) setPaint(false); });
    function armedText() { const q = QF[qfMun.value]; $('qf-armed-t').textContent = 'Fire on click: ' + (Number(qfN.value) || q.n) + ' × ' + q.label; }
    qfMun.addEventListener('change', armedText); qfN.addEventListener('change', armedText);
    function tickQuick() {
      for (const m of quicks) {
        if (m.logged) continue;
        m.impacts.forEach((i, k) => { if (!i.done && simT >= i.t) { i.done = true; burst(i, m); for (const f of impactFns) f(i, m, k); } });
        if (simT > m.endT + 1) { m.logged = true; log(`${m.tag} complete, ${m.impacts.length} burst${m.impacts.length === 1 ? '' : 's'}, ${m.struck || 0} struck` + (m.civ ? ` (${m.civ} civilian)` : '')); }
      }
    }

    // ---- arcs: the mission's computed trajectory (true heights × terrain exaggeration), gun to aim point
    function arcPoint(m, f, out) {
      const P = m.sol.pts, T = f * m.tof; let lo = 0, hi = P.length - 1;
      while (hi - lo > 1) { const c = (lo + hi) >> 1; if (P[c].t <= T) lo = c; else hi = c; }
      const a = P[lo], b = P[hi], k = Math.max(0, Math.min(1, (T - a.t) / ((b.t - a.t) || 1))), x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
      const tp = toLocal(m.g.e, m.g.n), L = Math.hypot(tp.x - m.G.x, tp.z - m.G.z) || 1, s = x / (m.sol.R || 1) * L;
      return out.set(m.G.x + (tp.x - m.G.x) / L * s, (m.gH + y) * ex + 3, m.G.z + (tp.z - m.G.z) / L * s);
    }
    // ---- room (step 4, 2026-11-14): a mission's flight as plain data. The path is thinned to about 64 points;
    //      impacts are not sent (each burst arrives on its own), so a student's copy never logs. The arc and the
    //      shell markers are the instructor's god's-eye view only: a student's arc group stays hidden.
    const r2 = v => Math.round(v * 100) / 100;
    function shotOut(m) {
      const P = m.sol.pts, step = Math.max(1, Math.ceil(P.length / 64)), pts = [];
      for (let i = 0; i < P.length; i += step) pts.push([r2(P[i].t), r2(P[i].x), r2(P[i].y)]);
      const L = P[P.length - 1]; if (pts[pts.length - 1][0] !== r2(L.t)) pts.push([r2(L.t), r2(L.x), r2(L.y)]);
      return { id: m.id, t0: m.t0, tof: m.tof, per: m.per, iv: m.iv, volEnd: m.volEnd, g: m.g, G: { x: r2(m.G.x), z: r2(m.G.z) }, gH: m.gH, R: m.sol.R, pts };
    }
    function netShot(o) {
      if (missions.some(m => m.id === o.id)) return;
      const m = { id: o.id, net: true, tof: o.tof, per: o.per, iv: o.iv, t0: o.t0, g: o.g, G: o.G, gH: o.gH, volEnd: o.volEnd,
        sol: { R: o.R, pts: o.pts.map(([t, x, y]) => ({ t, x, y })) }, impacts: [], splash: true, endT: Math.max(o.t0, ...o.volEnd), arc: null, shells: [] };
      missions.push(m); buildArc(m);
    }
    const shellGeo = new THREE.SphereGeometry(1, 8, 6), shellMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8, depthTest: false });
    function buildArc(m) {
      const pts = []; const tmp = new THREE.Vector3();
      for (let i = 0; i <= 128; i++) pts.push(arcPoint(m, i / 128, tmp).clone());
      m.arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.7, depthTest: false }));
      m.arc.renderOrder = 9; m.arc.visible = arcsOn; arcGroup.add(m.arc);
      for (let k = 0; k < m.per; k++) {
        const s = new THREE.Mesh(shellGeo, shellMat);
        s.renderOrder = 11; s.visible = false; arcGroup.add(s); m.shells.push(s);
      }
    }
    function dropMissionGfx(m) {
      if (m.arc) { arcGroup.remove(m.arc); m.arc.geometry.dispose(); m.arc.material.dispose(); m.arc = null; }
      for (const s of m.shells) arcGroup.remove(s);
      m.shells.length = 0;
    }

    // ---- bursts (rebuilt 2026-11-14): pooled particles animated on the GPU from sim time. Each particle is written once, when
    //      it is born (start, velocity, life, size and colour curves); the vertex shader works out where it is at simT. So a
    //      burst costs nothing per frame on the CPU, pause and scrubbing just work, and a 90-rocket ripple makes no new
    //      materials. Three pools, three draw calls: smoke/dust/debris, glow (flash, fireball, sparks), ground scorch.
    //      The look differs by munition family (BFX). Every figure here is by eye, not data.
    const FX_GLSL_V = `
      attribute vec4 a0; attribute vec4 a1; attribute vec4 a2; attribute vec4 a3; attribute vec4 a4; attribute vec4 a5; attribute vec4 a6;
      // a0 x y z t0 · a1 vx vy vz life · a2 size0 size1 sizePow drag · a3 grav rise windK floorY · a4 rgb0 rgb1 alpha colPow
      // a5 fadeIn fadePow cell(+4 = flat on the ground) rot · a6 spin aspect minPx lift (× size: sits on the ground, not in it)
      uniform float uT; uniform vec3 uWind; uniform float uPx;
      varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vCell; varying float vShade;
      vec3 unpack(float c) { return pow(vec3(floor(c / 65536.0), mod(floor(c / 256.0), 256.0), mod(c, 256.0)) / 255.0, vec3(2.2)); }
      #include <fog_pars_vertex>
      void main() {
        float a = uT - a0.w, life = a1.w;
        vUv = position.xy + 0.5; vA = 0.0; vCell = 0.0; vShade = 1.0; vCol = vec3(0.0);
        if (a < 0.0 || a > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float k = a2.w, g = a3.x, ae = a;
        if (g > 0.0 && k == 0.0) { float tl = (a1.y + sqrt(max(0.0, a1.y * a1.y + 2.0 * g * (a0.y - a3.w)))) / g; ae = min(a, tl); }   // debris lands and stays
        float D = k > 0.0 ? (1.0 - exp(-k * ae)) / k : ae;
        vec3 p = a0.xyz + a1.xyz * D + uWind * (a3.z * a) + vec3(0.0, a3.y * a - 0.5 * g * ae * ae, 0.0);
        p.y = max(p.y, a3.w);
        float u = a / life;
        float sz = mix(a2.x, a2.y, pow(u, a2.z));
        p.y += sz * a6.w;
        vA = a4.z * smoothstep(0.0, max(a5.x, 0.001), a) * pow(1.0 - u, a5.y);
        vCol = mix(unpack(a4.x), unpack(a4.y), pow(u, a4.w));
        float fl = step(3.5, a5.z); vCell = a5.z - 4.0 * fl;
        float rot = a5.w + a6.x * ae; vec2 cs = vec2(cos(rot), sin(rot));
        vec2 q = vec2(position.x, position.y * a6.y);
        q = vec2(q.x * cs.x - q.y * cs.y, q.x * cs.y + q.y * cs.x);
        vShade = clamp(q.y + 0.5, 0.0, 1.0);
        vec4 mvPosition;
        if (fl > 0.5) mvPosition = viewMatrix * vec4(p + vec3(q.x, 0.0, q.y) * sz, 1.0);
        else { mvPosition = viewMatrix * vec4(p, 1.0); mvPosition.xy += q * max(sz, a6.z * -mvPosition.z / uPx); }   // never under minPx pixels
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`;
    const FX_GLSL_F = `
      uniform sampler2D uMap; uniform float uAdd;
      varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vCell; varying float vShade;
      #include <fog_pars_fragment>
      void main() {
        float cx = mod(vCell, 2.0), cy = floor(vCell / 2.0);
        float t = texture2D(uMap, vec2((cx + vUv.x) * 0.5, 0.5 - cy * 0.5 + vUv.y * 0.5)).a;
        float al = t * vA; if (al < 0.004) discard;
        gl_FragColor = vec4(vCol * (uAdd > 0.5 ? 1.0 : mix(0.7, 1.1, vShade)), al);   // smoke: lit from above
        #include <fog_fragment>
        #include <encodings_fragment>
      }`;
    // atlas, 2 × 2: 0 soft round · 1 lumpy billow · 2 hard chunk · 3 ring
    const fxAtlas = (() => {
      const N = 256, h = N / 2, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), r = rng(9173);
      const blob = (x, y, rad, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.6, `rgba(255,255,255,${a * 0.45})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.2832); g.fill(); };
      blob(h / 2, h / 2, h * 0.47, 1);
      for (let k = 0; k < 18; k++) { const a = r() * 6.2832, d = r() * h * 0.2; blob(h * 1.5 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, h * (0.14 + r() * 0.13), 0.7); }
      g.fillStyle = '#fff'; g.beginPath(); for (let k = 0; k < 7; k++) { const a = k / 7 * 6.2832, d = h * (0.24 + r() * 0.2); g[k ? 'lineTo' : 'moveTo'](h / 2 + Math.cos(a) * d, h * 1.5 + Math.sin(a) * d); } g.fill();
      const gr = g.createRadialGradient(h * 1.5, h * 1.5, h * 0.28, h * 1.5, h * 1.5, h * 0.47); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(h * 1.5, h * 1.5, h * 0.47, 0, 6.2832); g.fill();
      return new THREE.CanvasTexture(c); })();
    const fxVp = new THREE.Vector4();
    function fxPool(cap, add, order, extra) {
      const geo = new THREE.InstancedBufferGeometry(), at = [];
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
      for (let k = 0; k < 7; k++) { const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('a' + k, b); at.push(b); }
      geo.instanceCount = 0;
      const mat = new THREE.ShaderMaterial(Object.assign({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uWind: { value: new THREE.Vector3() }, uPx: { value: 800 }, uMap: { value: null }, uAdd: { value: add ? 1 : 0 } }]),
        vertexShader: FX_GLSL_V, fragmentShader: FX_GLSL_F, transparent: true, depthWrite: false, fog: !add, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }, extra || {}));
      mat.uniforms.uMap.value = fxAtlas;
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = order;
      mesh.onBeforeRender = (r, s, cam) => {     // pixels per unit at 1 m, for minPx: per camera, since the UAS feeds draw with their own
        r.getCurrentViewport(fxVp); mat.uniforms.uPx.value = fxVp.w / r.getPixelRatio() / (2 * Math.tan((cam.fov || 50) * Math.PI / 360)); mat.uniformsNeedUpdate = true; };
      fxGroup.add(mesh);
      return { mesh, mat, geo, at, cap, head: 0, lo: Infinity, hi: -1 };
    }
    const COARSE = matchMedia('(pointer: coarse)').matches, FXQ = COARSE ? 0.6 : 1;   // phones and tablets: fewer particles
    const PS = fxPool(COARSE ? 10000 : 16384, false, 5), PG = fxPool(COARSE ? 5000 : 8192, true, 7), PM = fxPool(2048, false, 1, { polygonOffset: true, polygonOffsetFactor: -4 });
    const FX_WIND_FROM = 70, FX_WIND = 2.5;   // m/s, from about 070 like the wreck smoke (placeholder trade wind)
    for (const P of [PS, PG, PM]) P.mat.uniforms.uWind.value.set(-Math.sin(FX_WIND_FROM * Math.PI / 180) * FX_WIND, 0, Math.cos(FX_WIND_FROM * Math.PI / 180) * FX_WIND);
    const D0 = { vx: 0, vy: 0, vz: 0, life: 1, s0: 1, s1: 1, sp: 1, k: 0, g: 0, rise: 0, wk: 0, fl: -1e5, c0: 0xffffff, c1: 0xffffff, a: 1, cp: 1, fin: 0, fp: 1, cell: 0, flat: 0, rot: 0, spin: 0, asp: 1, px: 0, lift: 0 };
    function emit(P, x, y, z, t0, o) {                // writes straight into the pool's arrays: no per-particle objects or closures
      const i = P.head, A = P.at, j = i * 4, d = D0, f = k => (o[k] !== undefined ? o[k] : d[k]);
      let v = A[0].array; v[j] = x; v[j + 1] = y; v[j + 2] = z; v[j + 3] = t0;
      v = A[1].array; v[j] = f('vx'); v[j + 1] = f('vy'); v[j + 2] = f('vz'); v[j + 3] = f('life');
      v = A[2].array; v[j] = f('s0'); v[j + 1] = f('s1'); v[j + 2] = f('sp'); v[j + 3] = f('k');
      v = A[3].array; v[j] = f('g'); v[j + 1] = f('rise'); v[j + 2] = f('wk'); v[j + 3] = f('fl');
      v = A[4].array; v[j] = f('c0'); v[j + 1] = f('c1'); v[j + 2] = f('a'); v[j + 3] = f('cp');
      v = A[5].array; v[j] = f('fin'); v[j + 1] = f('fp'); v[j + 2] = f('cell') + (o.flat ? 4 : 0); v[j + 3] = f('rot');
      v = A[6].array; v[j] = f('spin'); v[j + 1] = f('asp'); v[j + 2] = f('px'); v[j + 3] = f('lift');
      P.lo = Math.min(P.lo, i); P.hi = Math.max(P.hi, i);
      P.head = (i + 1) % P.cap; P.geo.instanceCount = Math.max(P.geo.instanceCount, i + 1);
    }
    function fxFlush() {
      for (const P of [PS, PG, PM]) { if (P.hi < 0) continue;
        for (const b of P.at) { b.updateRange.offset = P.lo * 4; b.updateRange.count = (P.hi - P.lo + 1) * 4; b.needsUpdate = true; }
        P.lo = Infinity; P.hi = -1; }
    }
    const wetAt = (x, z) => { const c = Math.round((x + HW) / CELL - 0.5), r = Math.round((z + HH) / CELL - 0.5);
      return c < 0 || r < 0 || c >= NX || r >= NY || dm[r * NX + c] < 0 || H[r * NX + c] < 0.3; };
    const floorY = (x, z) => Math.max(heightAt(x, z) * ex, wetAt(x, z) ? (Math.abs(x) > HW || Math.abs(z) > HH ? sea.position.y : 0) : -1e5);
    // Families. Sizes are metres at visual size s = 1 (the 155 mm); the burst value in TYPES / QF / the UAS types scales them.
    //   flash: flash width · ball: fireball puffs, ballK their size · col: smoke column puffs, colH how high (m) · smoke: column
    //   colours young → old · dust: ground skirt puffs · deb: thrown chunks · ten: dirt jets (6 puffs each) · ring: shockwave
    //   · spark: hot fragments · life: how long the smoke hangs (s)
    const BFX = {
      mortar: { flash: 26, ball: 2, ballK: 0.6, col: 4, colH: 30, smoke: [0x4f4b47, 0x9d988f], dust: 6, dustC: 0x857c6e, deb: 14, ten: 0, ring: 0, spark: 8, life: 30 },
      arty:   { flash: 34, ball: 3, ballK: 0.8, col: 7, colH: 45, smoke: [0x4b3f33, 0x9a8f80], dust: 10, dustC: 0x8f7e66, deb: 24, ten: 4, ring: 0, spark: 12, life: 55 },
      rocket: { flash: 44, ball: 4, ballK: 0.9, col: 8, colH: 55, smoke: [0x2c2926, 0x86817a], dust: 8, dustC: 0x958672, deb: 22, ten: 3, ring: 0.35, spark: 20, life: 50 },
      airdrop: { flash: 60, ball: 9, ballK: 1.25, col: 14, colH: 50, smoke: [0x302923, 0x8e8475], dust: 16, dustC: 0x9a8a74, deb: 46, ten: 8, ring: 1, spark: 26, life: 110 },
      uas:    { flash: 18, ball: 3, ballK: 0.9, col: 3, colH: 28, smoke: [0x1d1b19, 0x6e6a66], dust: 3, dustC: 0x8c7d68, deb: 6, ten: 0, ring: 0, spark: 12, life: 40 }
    };
    const FAMILY = { m777: 'arty', m119: 'arty', m120: 'mortar', m252: 'mortar', gmlrs: 'rocket', atacms: 'rocket', rt_mk15: 'rocket', rt_mk30: 'rocket', rt_mk45: 'rocket', mk81: 'airdrop', mk82: 'airdrop', mk83: 'airdrop', mk84: 'airdrop' };
    function bfx(kind, x, y, z, t0, s, onBld) {
      const F = BFX[FAMILY[kind] || (BFX[kind] ? kind : 'uas')], r = rng(((Math.round(x * 7) * 73856093) ^ (Math.round(z * 7) * 19349663) ^ Math.round(t0 * 1000)) >>> 0);
      const wet = !onBld && wetAt(x, z), rs = Math.sqrt(s), sm = rs,   // sm: smoke and dust scale, compressed so small rounds still read
        n = c => Math.max(c ? 1 : 0, Math.round(c * FXQ * (0.6 + 0.4 * rs)));
      const R = (a, b) => a + (b - a) * r(), ang = () => r() * 6.2832, sg = () => (r() < 0.5 ? -1 : 1);
      const gy = onBld ? y : floorY(x, z);                       // the surface the skirt and splash sit on
      const dustC = wet ? 0xe9eef0 : onBld ? 0x8e8a83 : F.dustC, debC = wet ? 0xdfe8ec : onBld ? 0x5f5c58 : 0x2b241c;
      // flash and glow
      emit(PG, x, y + 3 * s, z, t0, { life: 0.14 + 0.05 * s, s0: F.flash * s * 0.5, s1: F.flash * s, c0: 0xffffff, c1: 0xffe2a0, fp: 1.5, px: 7 });
      emit(PG, x, y + 4 * s, z, t0, { life: 0.7 + 0.2 * s, s0: F.flash * s * 1.1, s1: F.flash * s * 1.6, c0: 0xffb860, c1: 0x7a2a08, a: 0.35, fp: 2, px: 4 });
      // fireball: hot billows that cool from white to deep red as they swell and lift
      for (let k = 0, m = wet ? Math.ceil(F.ball / 2) : F.ball; k < m; k++) { const a = ang(), d = R(0, 4) * s;
        emit(PG, x + Math.cos(a) * d, y + R(1, 5) * s, z + Math.sin(a) * d, t0 + R(0, 0.08), { vx: Math.cos(a) * R(2, 8) * rs, vy: R(4, 12) * rs, vz: Math.sin(a) * R(2, 8) * rs, k: 2.5,
          life: R(0.6, 1.1) * Math.sqrt(rs) * (F === BFX.airdrop ? 1.5 : 1), s0: 4 * s * F.ballK, s1: R(10, 16) * s * F.ballK, sp: 0.4, c0: 0xfff2c8, c1: 0x9a2e06, cp: 0.55, fp: 1.3, cell: 1, rot: ang(), spin: R(0.5, 1.5) * sg(), px: 2 }); }
      // sparks: hot fragments on ballistic arcs
      for (let k = 0, m = n(F.spark); k < m; k++) { const a = ang(), el = R(0.25, 1.35), v = R(28, 70) * rs;
        emit(PG, x, y + 1.5, z, t0, { vx: Math.cos(a) * Math.cos(el) * v, vy: Math.sin(el) * v, vz: Math.sin(a) * Math.cos(el) * v, g: 9.8, fl: gy, life: R(0.5, 1.1),
          s0: 2.2, s1: 1.2, c0: 0xffe7a8, c1: 0xff4a10, cp: 0.7, fp: 1.5, px: 1.6 }); }
      // shockwave: a quick bright shell, then a dust ring racing out along the ground (unitary rockets, airdrops)
      if (F.ring) {
        emit(PG, x, y + 6 * s, z, t0, { life: 0.35, s0: 10 * s, s1: 110 * s * F.ring, sp: 0.6, c0: 0xfff4dc, c1: 0xffd9a0, a: 0.45, fp: 1.2, cell: 3, px: 3 });
        emit(PS, x, gy + 1.5, z, t0, { life: 1.1, s0: 8 * s, s1: 190 * rs * F.ring, sp: 0.5, c0: wet ? 0xf4f8fa : 0xe8dcc4, c1: dustC, a: 0.6, fp: 1.4, cell: 3, flat: 1 });
      }
      // thrown chunks (white spray over water): land, lie there, fade
      for (let k = 0, m = n(F.deb * (onBld ? 1.3 : 1)); k < m; k++) { const a = ang(), el = R(0.55, 1.4), v = R(14, 40) * Math.pow(s, 0.25), vx = Math.cos(a) * Math.cos(el) * v, vz = Math.sin(a) * Math.cos(el) * v, vy = Math.sin(el) * v, tl = 2 * vy / 9.8;
        const lx = x + vx * tl, lz = z + vz * tl;
        emit(PS, x, y + 1, z, t0, { vx, vy, vz, g: 9.8, fl: onBld ? Math.min(y, floorY(lx, lz)) : floorY(lx, lz), life: wet ? R(2, 4) : R(7, 12), s0: R(0.9, 2.2) * Math.pow(s, 0.3), s1: wet ? 0.3 : 1.6, sp: 3,
          c0: debC, c1: debC, fp: wet ? 1 : 4, cell: wet ? 0 : 2, rot: ang(), spin: R(3, 10) * sg(), px: 1.7 }); }
      // blast cloud: a dome of dust (or spray) punched out in every direction, braking hard; the body of the burst
      for (let k = 0, m = Math.max(4, Math.round(9 * FXQ * (0.7 + 0.3 * rs))); k < m; k++) { const a = ang(), el = R(0.15, 1.45), v = R(18, 34) * rs;
        emit(PS, x, y + 2 * sm, z, t0 + R(0, 0.06), { vx: Math.cos(a) * Math.cos(el) * v, vy: Math.sin(el) * v, vz: Math.sin(a) * Math.cos(el) * v, k: 2.4, fl: gy + 3 * sm, rise: 0.5, wk: 0.8,
          life: R(12, 20) * (F === BFX.airdrop ? 1.5 : 1), s0: 10 * sm, s1: R(32, 46) * sm, sp: 0.22, c0: wet ? 0xf2f6f8 : onBld ? 0x77736d : F.smoke[0], c1: dustC, cp: 0.35,
          a: 1, fin: 0.04, fp: 1.3, cell: 1, rot: ang(), spin: R(0.05, 0.25) * sg(), lift: 0.3 }); }
      // dirt jets / water column: each jet is 6 puffs on one path, born a beat apart, so they read as a trailing plume
      const jets = wet ? n(5) + 2 : n(F.ten);
      for (let k = 0; k < jets; k++) { const a = ang(), el = wet ? R(1.3, 1.52) : R(0.8, 1.3), v = (wet ? R(26, 44) : R(24, 40)) * rs;
        for (let q = 0; q < 6; q++) emit(PS, x, y + 1, z, t0 + q * 0.07, { vx: Math.cos(a) * Math.cos(el) * v, vy: Math.sin(el) * v, vz: Math.sin(a) * Math.cos(el) * v, g: 9.8, k: 0.55, fl: gy + 2 * s, wk: 1,
          life: wet ? R(5, 8) : R(9, 15), s0: 2.5 * sm, s1: R(9, 14) * sm, sp: 0.5, c0: wet ? 0xf6fafb : dustC, c1: wet ? 0xdfe6ea : dustC, a: 0.8 - q * 0.08, fin: 0.1, fp: 1.4, cell: 1, rot: ang(), spin: R(0.1, 0.4) * sg(), lift: 0.2 }); }
      // smoke column: puffs flung up with drag, so they stop at different heights; then rise and drift on the wind
      for (let k = 0, m = n(wet ? F.col / 2 : F.col); k < m; k++) { const a = ang(), d = R(0, 6) * s, hgt = R(0.15, 1) * F.colH * s, kk = 0.45;
        emit(PS, x + Math.cos(a) * d, y + 3 * s, z + Math.sin(a) * d, t0 + R(0.05, 0.35), { vx: Math.cos(a) * R(1, 4), vy: hgt * kk, vz: Math.sin(a) * R(1, 4), k: kk, rise: R(0.8, 1.5), wk: 1,
          life: F.life * R(0.6, 1), s0: 10 * sm, s1: R(28, 42) * sm, sp: 0.3, c0: wet ? 0xb9b6b0 : onBld ? 0x5d5a55 : F.smoke[0], c1: wet ? 0xd8d6d2 : F.smoke[1], cp: 0.6,
          a: 1, fin: 0.25, fp: 1.2, cell: 1, rot: ang(), spin: R(0.02, 0.12) * sg(), lift: 0.25 }); }
      emit(PS, x, y + 8 * s, z, t0 + 0.4, { vy: 4, k: 0.3, rise: 0.5, wk: 1, life: F.life * 1.4, s0: 20 * sm, s1: 62 * sm, sp: 0.5, c0: F.smoke[1], c1: 0xbdb8b0, a: 0.28, fin: 2, fp: 1.2, cell: 1, rot: ang() });   // the haze it leaves
      // ground skirt: low dust (or foam) rolling out and settling
      for (let k = 0, m = n(F.dust); k < m; k++) { const a = ang(), v = R(14, 30) * rs;
        emit(PS, x, gy + 2 * s, z, t0 + R(0, 0.15), { vx: Math.cos(a) * v, vy: R(0.5, 2.5), vz: Math.sin(a) * v, k: 1.3, fl: gy + 1.5 * s, wk: 0.7, life: R(16, 28) * (F === BFX.airdrop ? 1.4 : 1),
          s0: 6 * sm, s1: R(18, 28) * sm, sp: 0.35, c0: dustC, c1: dustC, a: wet ? 0.55 : 0.75, fin: 0.15, fp: 1.6, cell: 1, rot: ang(), spin: R(0.05, 0.2) * sg(), lift: 0.3 }); }
      if (wet) emit(PS, x, gy + 0.6, z, t0, { life: 14, s0: 6 * s, s1: 34 * s, sp: 0.5, c0: 0xf4f8fa, c1: 0xdde6ea, a: 0.55, fp: 1.2, cell: 3, flat: 1, rot: ang() });   // foam ring
      // scorch: ten minutes on the ground, not on roofs or water
      if (!onBld && !wet) { emit(PM, x, gy + 0.5, z, t0, { life: 600, s0: 15 * s * R(0.85, 1.15), s1: 15 * s, c0: 0x000000, c1: 0x000000, a: 0.6, cell: 1, flat: 1, rot: ang() });
        emit(PM, x, gy + 0.55, z, t0, { life: 600, s0: 7 * s, s1: 7 * s, c0: 0x0b0806, c1: 0x0b0806, a: 0.55, flat: 1 }); }
    }
    function burst(i, m) {
      const kind = m.kind || (m.u && m.u.type) || m.mun || 'm777';
      NET.emit('burst', { e: i.e, n: i.n, y: i.y, s: m.t.burst, k: kind });   // a room's students see every burst too
      const p = toLocal(i.e, i.n), g0 = floorY(p.x, p.z);
      const y = i.y !== undefined ? Math.max(i.y * ex, g0) : g0, onBld = i.what === 'building' && y > g0 + 1;   // a roof under the slope's ground (seen on hillsides): burst on the ground
      bfx(kind, p.x, y, p.z, i.t, m.t.burst, onBld);
      fx.push({ t0: i.t, x: p.x, z: p.z, kind }); if (fx.length > 600) fx.shift();
    }
    function animateFx() { for (const P of [PS, PG, PM]) P.mat.uniforms.uT.value = simT; fxFlush(); }

    // ---- the clock step
    const tmpV = new THREE.Vector3();
    function tick(dt) {
      simT += dt * speed; $('clock').textContent = fmt(simT);
      tickHeld();
      for (const m of missions) {
        if (m.done) continue;
        if (!m.splash && simT >= m.t0 + m.tof - 5) {
          m.splash = true; log(`M${m.id} SPLASH`, { k: 'splash' });
          if (m.tn && m.high) radio('SPLASH, OVER.');   // ATP 3-09.30 para 4-92: high angle, aerial observer, or when requested
        }
        if (m.tn && !m.roundsComplete && m.mt !== 'adj' && simT >= m.t0 + (m.per - 1) * m.iv) {
          m.roundsComplete = true; radio('ROUNDS COMPLETE, OVER.');   // ATP 3-09.30 para 4-93
        }
        m.impacts.forEach((i, k) => { if (!i.done && simT >= i.t) { i.done = true; burst(i, m); for (const f of impactFns) f(i, m, k); } });
        for (let k = 0; k < m.shells.length; k++) {
          const f = (simT - (m.t0 + k * m.iv)) / m.tof, s = m.shells[k];
          s.visible = arcsOn && f > 0 && f < 1 && simT < m.volEnd[k];
          if (s.visible) { arcPoint(m, f, tmpV); s.position.copy(tmpV); const d = camera.position.distanceTo(tmpV) * 0.004; s.scale.setScalar(Math.max(2, d)); }
        }
        if (simT > m.endT + 20) {
          dropMissionGfx(m); m.done = true;
          if (m.net) continue;   // a student's copy: no log
          const nb = m.impacts.filter(i => i.what === 'building').length, nt = m.impacts.filter(i => i.what === 'terrain').length;
          log(`M${m.id} rounds complete, ${m.impacts.length} rds, ${m.struck || 0} struck` + (m.civ ? ` (${m.civ} civilian)` : '') + (nb ? `, ${nb} hit buildings` : '') + (nt ? `, ${nt} hit terrain` : ''));
        }
      }
      tickQuick();
      animateFx();
    }

    // ---- log
    // The Logbook (Lee, 2026-11-15): every entry is kept; the modal draws them only while it is open,
    // and adds one row per new entry while it stays open (no rebuild on each log line).
    const entries = [], LOGBOOK = { open: false, ver: 0 };
    const logRow = e => { const d = document.createElement('div'); const a = document.createElement('span'); a.className = 't'; a.textContent = fmt(e.t); const b = document.createElement('span'); b.textContent = e.text; d.append(a, b); return d; };
    function drawLog() {
      const L = $('flog'); L.textContent = '';
      if (!entries.length) { L.appendChild(logRow({ t: 0, text: 'No entries yet.' })).firstChild.textContent = '—'; return; }
      const fr = document.createDocumentFragment(); for (const e of entries) fr.appendChild(logRow(e)); L.appendChild(fr);
    }
    // ev (optional) puts the entry on the timeline bar: { k: 'mark' | 'cff' | 'shot' | 'launch' | 'splash' | 'struck',
    //   at: time if not now, end: rounds landed (draws time of flight), civ / hit: strike dot colour }
    function log(text, ev) {
      const e = { t: simT, text, ev: ev || null }; entries.unshift(e); LOGBOOK.ver++;
      if (!LOGBOOK.open) return;
      const L = $('flog'); if (entries.length === 1) L.textContent = ''; L.prepend(logRow(e));
    }
    (function logbook() {
      const btn = $('log-btn'), dlg = $('logbook');
      // floating, not modal: opening it leaves focus and the map alone; Esc closes it only while focus is inside it
      function open(on) { LOGBOOK.open = on; if (on) drawLog(); dlg.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) $('flog').scrollTop = 0; else if (dlg.contains(document.activeElement)) btn.focus(); }
      btn.addEventListener('click', () => open(dlg.hidden));
      $('logbook-x').addEventListener('click', () => open(false));
      addEventListener('keydown', e => { if (e.key === 'Escape' && !dlg.hidden && dlg.contains(document.activeElement)) { e.stopPropagation(); open(false); } }, true);
      // drag by the header; kept on screen, and re-clamped when the window shrinks
      const head = $('logbook-h'); let drag = null;
      const clamp = (x, y) => [Math.max(0, Math.min(innerWidth - dlg.offsetWidth, x)), Math.max(0, Math.min(innerHeight - 40, y))];
      const place = (x, y) => { [x, y] = clamp(x, y); Object.assign(dlg.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' }); };
      head.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const r = dlg.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top }; head.setPointerCapture(e.pointerId); e.preventDefault(); });
      head.addEventListener('pointermove', e => { if (drag) place(e.clientX - drag.dx, e.clientY - drag.dy); });
      head.addEventListener('pointerup', () => { drag = null; });
      head.addEventListener('pointercancel', () => { drag = null; });
      addEventListener('resize', () => { if (dlg.style.left) { const r = dlg.getBoundingClientRect(); place(r.left, r.top); } });
      // jump to one entry (a click on a timeline marker): open, scroll to it, flash it
      function show(e) {
        if (dlg.hidden) open(true);
        const row = $('flog').children[entries.indexOf(e)]; if (!row) return;
        row.scrollIntoView({ block: 'center' }); row.classList.remove('hl'); void row.offsetWidth; row.classList.add('hl');
      }
      window.__logbook = { open, show, entries, get ver() { return LOGBOOK.ver; } };
    })();

    // ---- clock and view controls
    // Play/Pause is separate from the rate, so pausing keeps the chosen 1x/5x/10x
    let rate = 1, playing = true;
    const ck = { 'ck-1': 1, 'ck-5': 5, 'ck-10': 10 };
    function applyClock() { speed = playing ? rate : 0; const p = $('ck-play');
      p.textContent = playing ? 'Pause' : 'Play'; p.setAttribute('aria-pressed', String(playing)); p.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
    $('ck-play').addEventListener('click', () => { playing = !playing; applyClock(); });
    for (const id of Object.keys(ck)) $(id).addEventListener('click', () => { rate = ck[id]; for (const o of Object.keys(ck)) $(o).setAttribute('aria-pressed', String(o === id)); applyClock(); });
    addEventListener('keydown', e => { if (e.code === 'Space' && !obs && !STUDENT && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); playing = !playing; applyClock(); } });
    function setMap(on) {
      mapMode = mapView = on; $('vw-map').setAttribute('aria-pressed', String(on)); $('vw-3d').setAttribute('aria-pressed', String(!on));
      if (on) {
        const t = controls.target.clone(), h = Math.max(1500, camera.position.distanceTo(t));
        controls.minPolarAngle = controls.maxPolarAngle = 0.0001; controls.minAzimuthAngle = controls.maxAzimuthAngle = 0;
        controls.enableRotate = false; setButtons(true); controls.screenSpacePanning = true;
        camera.position.set(t.x, h, t.z + 0.01);
      } else {
        controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI * 0.49; controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity;
        controls.enableRotate = true; setButtons(false); controls.screenSpacePanning = false;
        const t = controls.target; camera.position.set(t.x + 2500, 4200, t.z + 5200);
      }
      controls.update();
    }
    $('vw-map').addEventListener('click', () => setMap(true));
    $('vw-3d').addEventListener('click', () => setMap(false));
    $('tg-arcs').addEventListener('click', () => { arcsOn = !arcsOn; $('tg-arcs').setAttribute('aria-pressed', String(arcsOn)); for (const m of missions) if (m.arc) m.arc.visible = arcsOn; });

    // ---- clicks on the map: place, move or pick a target (a click, not the end of a drag)
    let down = null;
    canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', e => {
      if (!down || obs) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
      if (moved > 5 || !(placing || moving || picking || painting)) return;
      const p = pick(e.clientX, e.clientY); if (!p) return;
      const E = CE + p.x, N = CN - p.z;
      if (painting && !(placing || moving || picking)) { $('qf-grid').value = toGrid(E, N) || ''; quickFire(E, N); }
      else if (placing) { const err = placeAt(placing, E, N, 0); if (err) msg(placeMsg, err, 'bad'); placing = null; }
      else if (moving) moveUnit(moving, E, N, 0);
      else if (picking) { $('fm-grid').value = toGrid(E, N); picking = false; syncAlt(); msg(fmMsg, 'Target set. Press Send.'); }
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && painting) setPaint(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && (placing || moving || picking)) { placing = moving = null; picking = false; msg(placeMsg, 'Cancelled.'); msg(fmMsg, ''); } });
    let savedUnits = null; try { savedUnits = JSON.parse(localStorage.getItem(STORE.units)); } catch (e) {}
    if (Array.isArray(savedUnits) && !NET.client) for (const u of savedUnits) if (TYPES[u.type]) addUnit(u.type, u.e, u.n, u.alt, u.cs);
    drawUnits();
    return { tick, linkUAS(api) { UL = api; }, lpsChanged: drawUnits, onImpact: f => impactFns.push(f), onExaggeration() { for (const u of units) placeSprite(u); }, blast(e, n, size, y, kind) { burst({ e, n, y, t: simT }, { t: { burst: size }, kind }); }, netShot, log, setUnits, debug: { QF, quicks, quickFire, tick, unitList, units, get speed() { return speed; }, set speed(v) { speed = Math.max(0, +v || 0); }, missions, fx, parseGrid, toGrid, addUnit, TYPES, BAL, maskRound, syncAngle, unitGroup, arcGroup, fxGroup, get simT() { return simT; }, set simT(v) { simT = Math.max(0, +v || 0); } } };
  })();
  window.__fires = FIRES.debug; window.__view = { camera, controls, toLocal, heightAt, renderer, scene }; window.__firesHook = () => { FIRES.onExaggeration(); if (typeof OPFOR !== 'undefined') OPFOR.onExaggeration(); };
  // Optional instructor free-camera bookmarks. Never move an observer or feed.
  if (!STUDENT) {
    const tour = new URLSearchParams(location.search).get('tour');
    const view = new Map([
      ['1', [-1480, 377, -185, -1615, 6, -520]],
      ['civic', [-2655, 405, -1000, -2580, 5, -1620]],
      ['royal', [470, 105, 1914, 470, 15, 1720]],
      ['water', [400, 65, 2350, -450, 2, 2380]],
      ['surf', [630, 45, 1920, 460, 0, 1830]],
      ['convention', [-154, 161, 534, -294, 25, 318]],
      ['park', [-1010, 300, 1001, -1570, 4, 355]],
    ]).get(tour);
    if (view) document.getElementById('wl-start').addEventListener('click', () => {
      camera.position.set(view[0], view[1], view[2]); controls.target.set(view[3], view[4], view[5]);
    }, { once: true });
    if (tour === 'sun') document.getElementById('wl-start').addEventListener('click', () => {
      const mount = SKETCH.ops.find(o => o.kind === 'camera');
      if (!mount) return;
      enterObserver(mount);
      yaw = Math.atan2(SUN_POSITION.x, -SUN_POSITION.z);
      pitch = Math.atan2(SUN_POSITION.y, Math.hypot(SUN_POSITION.x, SUN_POSITION.z));
      applyLook();
    }, { once: true });
  }


  // ---- OPFOR: enemy groups (convoys), drawn routes, ships that carry cargo groups.
  //      Everything a vehicle does is a pure function of the sim clock, so pause, 5x/10x and
  //      editing at T+0 all just work. Damage comes later. Vehicle figures are placeholders.
  const OPFOR = (function () {
    const $ = id => document.getElementById(id);
    // L x W x H metres, approximate public figures; speeds km/h; all placeholders to tune
    const VT = {
      zbd:  { name: 'ZBD',         L: 9.5, W: 3.4, H: 2.6, amph: true,  land: 40, water: 20, gap: 50, dismount: true },   // a squad gets out when it comes ashore
      ztd:  { name: 'ZTD',         L: 9.5, W: 3.4, H: 2.8, amph: true,  land: 40, water: 20, gap: 50 },
      eng:  { name: 'Engineering', L: 8.0, W: 3.2, H: 3.2, amph: false, land: 30, water: 0,  gap: 50 },
      fuel: { name: 'Fuel Truck',  L: 9.0, W: 2.5, H: 3.3, amph: false, land: 40, water: 0,  gap: 50 },
      plz:  { name: 'PLZ-05 SPH',  L: 10.6, W: 3.3, H: 3.3, amph: false, land: 40, water: 0,  gap: 50 },   // 155 mm SP howitzer; model has 'turret' and 'gun' nodes for aiming
      ztz96: { name: 'ZTZ-96 MBT', L: 10.2, W: 3.5, H: 2.6, amph: false, land: 40, water: 0,  gap: 50 },   // main battle tank; L with the gun forward
      hq17: { name: 'HQ-17 SAM',   L: 8.0, W: 3.1, H: 5.1, amph: false, land: 40, water: 0,  gap: 50 },   // tracked air defence, Tor-M1 family; H with the search radar up
      inf:  { name: 'Infantry',    L: 0.9, W: 0.9, H: 1.8, amph: false, land: 5,  water: 0,  gap: 5, foot: true, squad: 12 },   // count = soldiers; all drawn by one instanced mesh
      lcu:{ name: 'LCU',         L: 41,  W: 9,   H: 5,   ship: true,  land: 0,  water: 18, gap: 150, draft: 1.5, unload: 120 },
      roro: { name: 'RoRo',        L: 150, W: 25,  H: 22,  ship: true,  land: 0,  water: 25, gap: 500, draft: 6,   unload: 600 },
      // PLAN ships (2026-11-14). draft = the model's keel depth below its painted waterline, so each floats on its own boot-topping.
      type075:  { name: 'Type 075 LHD',       L: 237, W: 43, H: 30, ship: true, land: 0, water: 30, gap: 800, draft: 8,   unload: 300 },   // Yushen; model is a stretched Wasp
      type071:  { name: 'Type 071 LPD',       L: 210, W: 28, H: 25, ship: true, land: 0, water: 30, gap: 800, draft: 6.5, unload: 300 },   // Yuzhao
      type055:  { name: 'Type 055 destroyer', L: 180, W: 20, H: 22, ship: true, land: 0, water: 33, gap: 600, draft: 5.8, combat: true },   // Renhai; combat: a warship, carries no cargo
      type052d: { name: 'Type 052D destroyer', L: 157, W: 18, H: 25, ship: true, land: 0, water: 33, gap: 600, draft: 10.8, combat: true }, // Luyang III; model is a Burke. 9.6 to its painted waterline showed the screws (Lee, 2026-11-14): +1.2
      type054a: { name: 'Type 054A frigate',  L: 134, W: 16, H: 17, ship: true, land: 0, water: 33, gap: 600, draft: 5.4, combat: true }    // Jiangkai II; 3.9 to the file's waterline showed the screws and boot-topping (Lee, 2026-11-14): +1.5
    };
    const LAND = ['zbd', 'ztd', 'ztz96', 'eng', 'fuel', 'plz', 'hq17', 'inf'], SHIPS = ['lcu', 'roro', 'type075', 'type071', 'type055', 'type052d', 'type054a'];
    const KEY = STORE.opfor;                               // v1 (straight-line test routes) dropped 2026-11-02
    try { localStorage.removeItem('fist-trainer-opfor-v1'); } catch (e) {}
    let groups = [], sel = null, editing = false, nextId = 1, selPt = -1, showEnemy = true, showRoutes = false, showSyms = true;   // showRoutes off at start (Lee, 2026-12-29): the default scenario's lines hide the landing. Edit route turns them back on. showSyms: Display → Enemy symbols (Lee, 2026-11-15)
    const simT = () => FIRES.debug.simT;
    const fmt = s => { s = Math.max(0, Math.round(s)); return 'T+' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    const parseT = v => { const m = String(v).trim().replace(/^T\+/i, '').match(/^(\d+)(?::(\d{1,2}))?$/); return m ? (+m[1]) * 60 + (m[2] !== undefined ? +m[2] : 0) : null; };
    function waterAt(x, z) {
      const c = Math.round((x + HW) / CELL - 0.5), r = Math.round((z + HH) / CELL - 0.5);
      if (c < 0 || r < 0 || c >= NX || r >= NY) return true;
      return dm[r * NX + c] < 0 || H[r * NX + c] < 0.3;
    }
    // water surface height: 0 on the map, the open-ocean plane (2 m down, under the map's own water) off it (2026-11-14)
    const waterY = (x, z) => Math.abs(x) > HW || Math.abs(z) > HH ? sea.position.y : 0;
    const isShip = g => g.units.length > 0 && !!VT[g.units[0].type].ship;
    const carries = g => g.units.some(u => !VT[u.type].combat);   // a group of warships only has no cargo or offload
    const carrierOf = g => g.carrier ? groups.find(o => o.id === g.carrier) : null;

    // ---- persistence (this browser; the Scenario panel writes the same data to a file)
    const snapshot = () => ({ nextId, groups: groups.map(g => ({ id: g.id, name: g.name, folder: g.folder || undefined, units: g.units, route: g.route, start: g.start, land: g.land, water: g.water, gap: g.gap, carrier: g.carrier, offShip: g.offShip, unload: g.unload, offload: g.offload, q: g.q, parent: g.parent || null, splitAt: g.splitAt, join: g.join || null, roads: g.roads !== false, loose: g.loose })) });
    function save() { if (NOSAVE) return; try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (e) {} }
    function load() { if (NET.client) return; try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && Array.isArray(o.groups)) { groups = o.groups; nextId = o.nextId || groups.length + 1; } } catch (e) {} }

    // ---- motion profile: arc length vs time along the route, speed by land or water
    function fullRoute(g, d = 0) {             // own points, then (if rejoined) the rest of the route it joins
      if (!g.join || d > 6) return g.route;
      const tg = groups.find(o => o.id === g.join.group); if (!tg) return g.route;
      return g.route.concat(fullRoute(tg, d + 1).slice(g.join.at + 1));
    }
    // ---- road snapping (Lee, 2026-11-02): land groups follow the roads between clicked points by default.
    //      A leg stays a straight line when the group is a ship, the group has Follow roads off, either end is in the
    //      water (beach landings, swims), or no road lies within ROAD_REACH of an end. Land legs off the roads steer around
    //      buildings (below); whatever still crosses one, and the short links from a clicked point to its road, is warned.
    //
    // ---- building detours (Lee, 2026-11-04): off-road land paths go around building footprints, so a line can spread
    //      across a built-up area. Worked out once on edit and stored as ordinary path points: no cost per frame.
    //      A grid search over passable ground, then the path is pulled tight so it reads as straight runs with a jog.
    //      lanes: ground a sibling in the line already took, made dearer so the line stays spread out instead of funnelling.
    const D_CELL = 6, D_NX = Math.ceil(2 * HW / D_CELL), D_NY = Math.ceil(2 * HH / D_CELL), D_MAX = 100000, D_ROOM = 2.5, D_POCKET = 3000;
    let dOcc = null;                           // per cell: 0 not looked at yet, 1 passable, 2 building or too close to one
    const dIdx = (x, z) => { const c = Math.floor((x + HW) / D_CELL), r = Math.floor((z + HH) / D_CELL); return c < 0 || r < 0 || c >= D_NX || r >= D_NY ? -1 : r * D_NX + c; };
    const dMid = i => ({ x: (i % D_NX + 0.5) * D_CELL - HW, z: (Math.floor(i / D_NX) + 0.5) * D_CELL - HH });
    function dSolid(i) {
      if (i < 0) return true;
      if (!dOcc) dOcc = new Uint8Array(D_NX * D_NY);
      if (!dOcc[i]) { const m = dMid(i), s = CITY.solidAt, R = D_ROOM;
        dOcc[i] = s(m.x, m.z) || s(m.x - R, m.z - R) || s(m.x + R, m.z - R) || s(m.x - R, m.z + R) || s(m.x + R, m.z + R) ||
          s(m.x - R, m.z) || s(m.x + R, m.z) || s(m.x, m.z - R) || s(m.x, m.z + R) ? 2 : 1; }
      return dOcc[i] === 2;
    }
    function dOpen(i0) {                       // false for a courtyard or block sealed off by buildings, which is then treated as solid for good
      if (dOcc[i0] === 3) return true;         // 3: passable and known to connect to the wider ground
      const seen = new Set([i0]), todo = [i0];
      while (todo.length && seen.size < D_POCKET) {
        const i = todo.pop(), c = i % D_NX;
        for (const n of [c > 0 ? i - 1 : -1, c < D_NX - 1 ? i + 1 : -1, i - D_NX, i + D_NX]) if (n >= 0 && n < D_NX * D_NY && !seen.has(n) && !dSolid(n)) { seen.add(n); todo.push(n); }
      }
      const open = seen.size >= D_POCKET;
      for (const i of seen) dOcc[i] = open ? 3 : 2;
      return open;
    }
    function dClear(a, b) {
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
      for (let s = 0; s <= n; s++) if (dSolid(dIdx(a.x + (b.x - a.x) * s / (n || 1), a.z + (b.z - a.z) * s / (n || 1)))) return false;
      return true;
    }
    function dFree(p) {                        // p itself if passable, else the nearest passable ground within about 70 m
      const i0 = dIdx(p.x, p.z); if (i0 < 0) return null;
      if (!dSolid(i0) && dOpen(i0)) return p;
      const c0 = i0 % D_NX, r0 = (i0 - c0) / D_NX;
      for (let R = 1; R <= 12; R++) {
        let best = null, bd = Infinity;
        for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== R) continue;
          const c = c0 + dc, r = r0 + dr; if (c < 0 || r < 0 || c >= D_NX || r >= D_NY) continue;
          const i = r * D_NX + c; if (dSolid(i) || !dOpen(i)) continue;
          const m = dMid(i), d = Math.hypot(m.x - p.x, m.z - p.z); if (d < bd) { bd = d; best = m; }
        }
        if (best) return best;
      }
      return null;
    }
    let dG = new Float32Array(0), dPrev = new Int32Array(0);
    function dSearch(a, b, lanes) {            // cells from a to b around buildings, staying within about 900 m of the leg's box; null if none
      const s = dIdx(a.x, a.z), t = dIdx(b.x, b.z); if (s === t) return [];
      const tc = t % D_NX, tr = (t - tc) / D_NX, sc = s % D_NX, sr = (s - sc) / D_NX, PAD = 150;
      const c0 = Math.max(0, Math.min(sc, tc) - PAD), c1 = Math.min(D_NX - 1, Math.max(sc, tc) + PAD), r0 = Math.max(0, Math.min(sr, tr) - PAD), r1 = Math.min(D_NY - 1, Math.max(sr, tr) + PAD);
      const w = c1 - c0 + 1, size = w * (r1 - r0 + 1);
      if (dG.length < size) { dG = new Float32Array(size); dPrev = new Int32Array(size); }
      dG.fill(Infinity, 0, size);
      const loc = (c, r) => (r - r0) * w + c - c0;
      const h = i => { const c = i % D_NX, dc = Math.abs(c - tc), dr = Math.abs((i - c) / D_NX - tr); return 2 * (Math.max(dc, dr) + 0.414 * Math.min(dc, dr)); };   // 2: heads for the goal, far fewer cells searched; the pull below tidies the path
      dG[loc(sc, sr)] = 0; const F = [h(s)], I = [s];
      const push = (f, i) => { let k = F.length; F.push(f); I.push(i);
        while (k) { const q = (k - 1) >> 1; if (F[q] <= f) break; F[k] = F[q]; I[k] = I[q]; k = q; } F[k] = f; I[k] = i; };
      const pop = () => { const top = I[0], f = F.pop(), i = I.pop(), n = F.length;
        if (n) { let k = 0; for (;;) { let m = 2 * k + 1; if (m >= n) break; if (m + 1 < n && F[m + 1] < F[m]) m++; if (F[m] >= f) break; F[k] = F[m]; I[k] = I[m]; k = m; } F[k] = f; I[k] = i; }
        return top; };
      for (let seen = 0; I.length && seen < D_MAX; seen++) {
        const i = pop();
        if (i === t) { const out = []; for (let k = t; k !== s; k = dPrev[loc(k % D_NX, (k - k % D_NX) / D_NX)]) out.push(k); return out.reverse(); }
        const c = i % D_NX, r = (i - c) / D_NX, gi = dG[loc(c, r)];
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc, nr = r + dr; if (nc < c0 || nr < r0 || nc > c1 || nr > r1) continue;
          const n = nr * D_NX + nc; if (dSolid(n)) continue;
          if (dr && dc && (dSolid(r * D_NX + nc) || dSolid(nr * D_NX + c))) continue;   // no cutting a corner
          const g2 = gi + (dr && dc ? 1.414 : 1) * (lanes && lanes.has(n) ? 1.5 : 1), ln = loc(nc, nr);
          if (g2 < dG[ln]) { dG[ln] = g2; dPrev[ln] = i; push(g2 + h(n), n); }
        }
      }
      return null;
    }
    function detour(a, b, lanes) {             // [a ... b] around buildings, or null: city not loaded, off the map, or no way round
      if (!CITY.ready) return null;
      if (dClear(a, b)) return [a, b];
      const a1 = dFree(a), b1 = dFree(b); if (!a1 || !b1) return null;
      const cells = dSearch(a1, b1, lanes); if (!cells) return null;
      const core = [a1, ...cells.slice(0, -1).map(dMid), b1], out = [a1];
      for (let i = 0; i < core.length - 1;) {
        let j = i + 1; while (j < core.length - 1 && dClear(core[i], core[j + 1])) j++;
        while (j > i + 1 && crossings({ pts: [core[i], core[j]], road: false }).length) j--;   // no nicking a corner the grid missed
        out.push(core[j]); i = j;
      }
      if (a1 !== a) out.unshift(a);            // a point inside a building still has to be reached; crossings() flags it
      if (b1 !== b) out.push(b);
      return out;
    }
    function dLane(pts) {                      // the cells a path runs over, a cell either side: about 18 m wide
      const out = new Set();
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (D_CELL / 2));
        for (let s = 0; s <= n; s++) { const i = dIdx(a.x + (b.x - a.x) * s / (n || 1), a.z + (b.z - a.z) * s / (n || 1)); if (i < 0) continue;
          const c = i % D_NX; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (c + dc >= 0 && c + dc < D_NX) out.add(i + dr * D_NX + dc); }
      }
      return out;
    }
    const legCache = new Map(), LEG_CACHE_MAX = 2000;
    const snapOn = g => !isShip(g) && g.roads !== false;
    function leg(g, a, b, straight) {          // a, b local points -> { pts: [a ... b], road, why }; straight: this leg ignores roads
      const on = snapOn(g) && !straight, ship = isShip(g), k = (ship ? 's' : on ? 1 : 0) + '|' + Math.round(a.x) + ',' + Math.round(a.z) + '|' + Math.round(b.x) + ',' + Math.round(b.z);
      let r = legCache.get(k); if (r) return r;
      let why = !on ? '' : waterAt(a.x, a.z) || waterAt(b.x, b.z) ? 'water' : !ROADNET ? 'loading' : '';
      let pts = null;
      if (on && !why) { pts = ROADNET.path(a.x, a.z, b.x, b.z); if (!pts) why = 'noroad'; }
      const dragging = drag !== null;          // straight while a point is being dragged; the search runs when it is let go
      const off = !pts && !ship && !dragging && why !== 'loading' ? detour({ x: a.x, z: a.z }, { x: b.x, z: b.z }) : null;
      r = { pts: pts || off || [{ x: a.x, z: a.z }, { x: b.x, z: b.z }], road: !!pts, why };
      r.cross = crossings(r);
      if (!dragging && why !== 'loading' && (CITY.ready || !r.cross.length)) {
        if (legCache.size >= LEG_CACHE_MAX) legCache.delete(legCache.keys().next().value);
        legCache.set(k, r);
      }
      return r;
    }
    function crossings(r) {                    // straight pieces that pass through a building: [{x0,z0,x1,z1}]
      if (!CITY.ready) return [];
      const out = [], P = r.pts, pieces = r.road ? [[0, 1], [P.length - 2, P.length - 1]] : P.slice(1).map((_, i) => [i, i + 1]);
      for (const [i, j] of pieces) {
        const a = P[i], b = P[j], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 4);
        let hit = false; for (let s = 1; s < n && !hit; s++) hit = CITY.solidAt(a.x + (b.x - a.x) * s / n, a.z + (b.z - a.z) * s / n);
        if (hit) out.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z });
      }
      return out;
    }
    function routePath(g, R) {                 // the driven path for a list of route points, plus where each point falls in it
      const pts = R.map(p => toLocal(p.e, p.n)), out = pts.length ? [pts[0]] : [], at = [0], legs = [];
      for (let k = 1; k < pts.length; k++) { const l = leg(g, pts[k - 1], pts[k], R[k - 1].straight); legs.push(l); out.push(...l.pts.slice(1)); at.push(out.length - 1); }
      return { pts: out, at, legs };
    }
    onRoadNet = () => { legCache.clear(); refresh(); };
    onCityReady = () => { legCache.clear(); refresh(); };

    function profile(g, quick) {               // quick: while dragging, line paths go straight (no road search)
      const R = fullRoute(g), rp = routePath(g, R), pts = rp.pts;
      const S = [0], T = [0], X = [], Z = [];
      if (R.length < 2) { g.prof = null; return; }
      const ship = isShip(g), step = 5, stops = [];
      let s = 0, t = 0;
      X.push(pts[0].x); Z.push(pts[0].z);
      const hold = k => {                      // scripted wait at route point k: time passes, distance does not
        const w = +R[k].hold || 0; if (w <= 0 || k === R.length - 1) return;
        stops.push({ k, s, t0: t, t1: t + w }); t += w; S.push(s); T.push(t); X.push(X[X.length - 1]); Z.push(Z[Z.length - 1]);
      };
      const wpS = [0];
      hold(0);
      for (let k = 1, wp = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / step));
        for (let j = 1; j <= n; j++) {
          const x = a.x + (b.x - a.x) * j / n, z = a.z + (b.z - a.z) * j / n, ds = L / n;
          const wet = waterAt(x, z), ov = +R[Math.min(wp, R.length - 1) - 1].kmh || 0;   // a route point can set the speed to the next one
          const kmh = ov > 0 ? ov : ship ? g.water : (wet ? (g.water || g.land) : g.land);
          s += ds; t += ds / Math.max(0.5, kmh / 3.6);
          S.push(s); T.push(t); X.push(x); Z.push(z);
        }
        while (wp < rp.at.length && rp.at[wp] === k) { wpS[wp] = s; hold(wp); wp++; }   // a clicked route point: holds and split points key on these
      }
      g.prof = { S, T, X, Z, len: s, dur: t, stops, wpS, legs: rp.legs };
      const up = g._rides ? parentOf(g) : null;  // the loose drift carries on through a split without a jump
      g.prof.ph = up && up.prof && up.prof.wpS[g.splitAt] !== undefined ? up.prof.ph + up.prof.wpS[g.splitAt] : 0;
      g.prof.lags = colLags(g, famSize(g)); g.prof.line = lineFor(g, R, wpS, quick);
      g.prof.delay = offDelays(g);
    }
    // ---- offloading (Lee, 2026-11-11): one vehicle at a time down each ship's ramp, every `offload` seconds (30 by default).
    //      Cargo groups off the same ramp queue in the order dragged in the list (q); a group's Wait holds the queue behind it.
    //      _qoff (set in syncBranches): seconds after the ship arrives that the group's first vehicle is off. Vehicle i then
    //      runs on its group's clock delayed by prof.delay[i], so it rolls off i × offload after the first and follows the same path.
    const offloadOf = c => c.offload === undefined ? 30 : Math.max(0, +c.offload || 0);
    const rampOf = g => { const c = carrierOf(g), n = c ? shipsSpread(c) : 0; return n ? g.offShip % n : 0; };
    function offDelays(g) {
      const c = carrierOf(g); if (!c) return null;
      const P = g.prof, off = offloadOf(c), out = []; let any = false;
      for (let i = 0; i < ownCount(g); i++) { const e = timeAtS(P, P.lags[i]), d = Math.max(0, i * off - (e === null ? 0 : e)); out.push(d); if (d) any = true; }
      return any ? out : null;                 // less the time its column place takes anyway, so the gap is exactly one offload
    }
    function queueRamps() {
      const ramps = new Map(), rank = g => g.q === undefined ? 1e9 : g.q;
      for (const g of groups) if (g.carrier && carrierOf(g)) { const k = g.carrier + ':' + rampOf(g); (ramps.get(k) || ramps.set(k, []).get(k)).push(g); }
      for (const q of ramps.values()) {
        q.sort((a, b) => rank(a) - rank(b) || groups.indexOf(a) - groups.indexOf(b));
        const off = offloadOf(carrierOf(q[0])); let cur = 0;
        q.forEach((g, k) => { g.q = k; cur += g.start || 0; g._qoff = cur + off; cur += ownCount(g) * off; });
      }
    }
    const vehS = (g, i, t, s0) => { const d = g.prof && g.prof.delay && g.prof.delay[i]; return d ? sAt(g, t - d) : s0; };

    // ---- formations (Lee, 2026-11-03). A route point can switch the group to Line or back to Column.
    //      Line: from that point each vehicle drives its OWN path, to its slot on the front at each later point (the
    //      front is a bar square to the route, frontage set on the point, ends draggable). On land the paths take
    //      roads, with junctions a sibling already used made dearer, so a line flows down parallel streets; vehicles
    //      that still share a street drive one behind the other. A Column point regroups them: every path ends on that
    //      point and the rear falls back into column, centre first. Line, then Column at the next point = a swarm.
    //      All of it is worked out on edit (cached); a frame is still one lookup per vehicle.
    const FRONT_SPACING = 30;                  // metres between vehicles in a new line
    const SEP_MIN = 0.5;                       // metres clear between any two vehicles (placeAll)
    const SEP_BUBBLE = 6;                      // metres clear between hulls of vehicles in different groups
    const SEP_PASS = 1.5;                      // metres clear when a mover passes a stopped vehicle
    const hash01 = k => { let h = k | 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    const rnd = (g, i, k) => hash01(g.id * 7919 + i * 131 + k * 17);
    const loose = g => !isShip(g) && g.loose !== false;
    function colLags(g, n) {                   // how far behind the lead each vehicle drives in column; Loose: ±25 % of a gap, not cumulative
      // never closer than nose to tail plus SEP_MIN, allowing for the Loose breathing (vehAt) on both: a small Spacing can't stack a column
      const len = Math.max(1, ...g.units.map(u => VT[u.type].L)), need = len + SEP_MIN + (loose(g) ? 2 * Math.min(8, 0.15 * g.gap) : 0);
      const L = []; for (let i = 0; i < n; i++) L.push(Math.max(i ? L[i - 1] + need : 0, i * g.gap + (loose(g) && i > 0 ? (rnd(g, i, 1) - 0.5) * 0.5 * g.gap : 0))); return L;
    }
    function formAt(R, k) { for (let j = k; j >= 0; j--) if (R[j] && R[j].form) return R[j].form; return 'column'; }
    function frontDir(R, P, k) {               // unit vector along the front at point k: square to the route unless the bar was dragged
      const a = P[Math.max(0, k - 1)], c = P[Math.min(P.length - 1, k + 1)];
      let hx = c.x - a.x, hz = c.z - a.z; const L = Math.hypot(hx, hz) || 1; hx /= L; hz /= L;
      const d = { x: hz, z: -hx };
      if (R[k].ang === undefined) return d;
      const e = { x: Math.sin(R[k].ang), z: Math.cos(R[k].ang) };
      return e.x * d.x + e.z * d.z < 0 ? { x: -e.x, z: -e.z } : e;     // keep each vehicle on its own side of the route
    }
    function slotsFor(n) {                     // place across the front by place in the column: lead in the centre, then alternate sides
      const u = []; for (let j = 0; j < n; j++) u.push(n > 1 ? -1 + 2 * j / (n - 1) : 0);
      return u.sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
    }
    function lineRuns(g, R) {                  // [a, b]: legs a .. b-1 are in line; b is the Column point or the route's end
      const out = [];
      for (let k = 0; k < R.length - 1; k++) {
        if (formAt(R, k) !== 'line') continue;
        let b = k + 1; while (b < R.length - 1 && formAt(R, b) === 'line') b++;
        out.push([k, b]); k = b - 1;
      }
      return out;
    }
    function poly(pts) { const S = [0]; for (let k = 1; k < pts.length; k++) S.push(S[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z)); return { pts, S, len: S[S.length - 1] }; }
    function along(pl, f) {                    // point and heading at fraction f of a polyline (f < 0 runs back off the start)
      const P = pl.pts, S = pl.S, s = f * pl.len;
      if (P.length < 2) return { x: P[0].x, z: P[0].z, hd: 0 };
      let lo = 0, hi = P.length - 1;
      if (s <= 0) hi = 1; else if (s >= pl.len) lo = hi - 1; else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
      const t = (s - S[lo]) / (S[hi] - S[lo] || 1), dx = P[hi].x - P[lo].x, dz = P[hi].z - P[lo].z;
      return { x: P[lo].x + dx * t, z: P[lo].z + dz * t, hd: Math.atan2(dx, dz) };
    }
    // ---- splitting a line (Lee, 2026-11-04): a branch split from a front stays in its parent's line until that front, then
    //      forms its own line from where its vehicles stand. Until then the parent's line holds the whole family: its own
    //      vehicles at places 0 .. own-1, then each rider's (g._fam, set in syncBranches). Riders take the side of the front
    //      their route heads for, so the two lines peel apart without crossing.
    const famSize = g => g._fam ? g._fam.length : ownCount(g);
    const leavesAt = (g, i) => g._fam && g._fam[i] ? g._fam[i].k : Infinity;
    function buildFam(g, d = 0) {
      const own = ownCount(g), fam = []; for (let i = 0; i < own; i++) fam.push({ g, i, k: Infinity });
      g._riders = d > 6 ? [] : branchesOf(g).filter(b => b._rides).sort((x, y) => y.splitAt - x.splitAt || x.id - y.id);
      for (const r of g._riders) { r._fi = fam.length; for (const f of buildFam(r, d + 1)) fam.push({ g: f.g, i: f.i, k: r.splitAt }); }
      return g._fam = fam;
    }
    const onFront = (g, k) => (g._fam || []).reduce((a, f) => a + (f.k >= k ? 1 : 0), 0) || ownCount(g);
    const lineGap = g => { if (!g._rides) return isShip(g) ? g.gap : FRONT_SPACING; const p = parentOf(g), n = onFront(p, g.splitAt); return n > 1 ? frontage(p, p.route, g.splitAt) / (n - 1) : FRONT_SPACING; };
    function frontage(g, R, k) {               // a frontage carried on from an earlier point narrows with the vehicles that have left
      const n = onFront(g, k);
      for (let j = k; j >= 0; j--) if (R[j] && +R[j].w > 0) { const m = onFront(g, j); return n > 1 && m > 1 ? +R[j].w * (n - 1) / (m - 1) : +R[j].w; }
      return lineGap(g) * Math.max(1, n - 1);
    }
    function famOrder(g, R, P, d = 0) {        // the family across the front, one side to the other, as places in g's line
      const own = ownCount(g), U = slotsFor(own), mine = U.map((_, i) => i).sort((x, y) => U[x] - U[y]), one = [], other = [];
      const unit = (a, b) => { const x = b.x - a.x, z = b.z - a.z, L = Math.hypot(x, z) || 1; return { x: x / L, z: z / L }; };
      for (const r of (d > 6 || !g._riders ? [] : g._riders)) {
        const k = r.splitAt, f = frontDir(R, P, k), me = k < P.length - 1 ? unit(P[k], P[k + 1]) : { x: 0, z: 0 };
        const to = r.route[1] ? unit(P[k], toLocal(r.route[1].e, r.route[1].n)) : null;
        const side = to ? (to.x - me.x) * f.x + (to.z - me.z) * f.z : 1e-3, Rr = fullRoute(r);
        (side < 0 ? one : other).push({ side, list: famOrder(r, Rr, Rr.map(p => toLocal(p.e, p.n)), d + 1).map(i => i + r._fi) });
      }
      const by = (x, y) => x.side - y.side;
      return [...one.sort(by).flatMap(o => o.list), ...mine, ...other.sort(by).flatMap(o => o.list)];
    }
    function leaveLine(g) {                    // where a rider's vehicles stand on the parent's front when they leave, and their lag there
      const p = g._rides ? parentOf(g) : null, run = p && p.prof && p.prof.line && p.prof.line.find(r => r.a < g.splitAt && g.splitAt <= r.b); if (!run) return null;
      const out = [];
      for (let i = 0; i < famSize(g); i++) { const vp = run.paths[g._fi + i], pl = vp && vp[vp.length - 1]; if (!pl) return null;
        const V = run.kv[g._fi + i]; out.push({ x: pl.pts[pl.pts.length - 1].x, z: pl.pts[pl.pts.length - 1].z, lag: V[V.length - 1] }); }
      return out;
    }
    const startsAbreast = g => !g.parent && !g.carrier;   // Line on the first point: already on a front at the start. Cargo and branches come out of one spot, so they fan out
    // cargo off its own ship (Lee, 2026-11-04): each cargo group leaves from one ship's place on the landing front. offShip counts across
    // the front from the left end, looking along the route. A landing in column, or by one ship, is one spot: the route's last point.
    const shipsSpread = c => { const R = fullRoute(c), k = R.length - 1; return k > 0 && isShip(c) && ownCount(c) > 1 && formAt(R, k - 1) === 'line' ? ownCount(c) : 0; };
    function offPoint(g, c) {
      const R = fullRoute(c), k = R.length - 1, n = shipsSpread(c); if (!n) return { e: R[k].e, n: R[k].n };
      const d = frontDir(R, R.map(p => toLocal(p.e, p.n)), k), h = frontage(c, R, k) / 2 * (1 - 2 * (g.offShip % n) / (n - 1));
      return { e: Math.round(R[k].e + d.x * h), n: Math.round(R[k].n - d.z * h) };
    }
    function lineFor(g, R, wpS, quick) {
      if (!R.some(p => p.form === 'line')) return [];
      const from = leaveLine(g);
      if (quick) return buildLine(g, R, wpS, true, from);
      const key = JSON.stringify([startsAbreast(g), famOrder(g, R, R.map(p => toLocal(p.e, p.n))),(g._fam || []).map(f => f.k === Infinity ? 0 : f.k), lineGap(g), from && from.map(f => [Math.round(f.x), Math.round(f.z), Math.round(f.lag)]), g.gap, loose(g), snapOn(g), !!ROADNET, !!CITY.ready, R.map(p => [p.e, p.n, p.form || 0, +p.w || 0, p.ang === undefined ? 0 : +p.ang.toFixed(3), p.straight ? 1 : 0])]);
      if (g._lk !== key || !g._line) { g._lk = key; g._line = buildLine(g, R, wpS, false, from); }
      return g._line;
    }
    function buildLine(g, R, wpS, quick, from) {
      const n = famSize(g), runs = lineRuns(g, R), out = [], ship = isShip(g); if (!n) return out;   // ships in line (Lee, 2026-11-04): straight, each to its place on the front; no roads or buildings
      const P = R.map(p => toLocal(p.e, p.n)), cl = colLags(g, n), order = famOrder(g, R, P), places = {};
      const placeAt = (k, i) => {              // -1 .. 1 across the front at point k, among the vehicles still on it
        if (!places[k]) { const on = order.filter(v => leavesAt(g, v) >= k), u = places[k] = []; on.forEach((v, r) => { u[v] = on.length > 1 ? -1 + 2 * r / (on.length - 1) : 0; }); }
        return places[k][i];
      };
      const giveUp = performance.now() + 2000; // a huge line in dense city must not stall the editor: the rest stay straight and amber
      for (const [a, b] of runs) {
        const last = b === R.length - 1, start = a === 0 ? from : null, abreast = a === 0 && startsAbreast(g);
        const slot = (k, i) => { if (k === a && !abreast) return start ? start[i] : P[k];
          if (k === b && !last) return P[k];
          const d = frontDir(R, P, k), h = frontage(g, R, k) / 2 * placeAt(k, i), q = { x: P[k].x + d.x * h, z: P[k].z + d.z * h };
          return !ship && !quick && CITY.ready && dFree(q) || q; };   // a place on the front that lands in a building moves to open ground beside it
        const paths = [], LL = [];             // paths[i][j - a]: vehicle i's own polyline for leg j; LL[j - a][i]: its lag on that leg
        for (let i = 0; i < n; i++) paths.push([]);
        for (let j = a; j < b; j++) {
          const pen = new Map(), nodes = [], lanes = new Set();
          for (let i = 0; i < n; i++) {
            if (leavesAt(g, i) <= j) { nodes.push(null); continue; }   // already gone down its own route
            const A = slot(j, i), B = slot(j + 1, i);
            const straight = quick || !snapOn(g) || R[j].straight || !ROADNET || waterAt(A.x, A.z) || waterAt(B.x, B.z);
            const road = !straight && ROADNET.path(A.x, A.z, B.x, B.z, pen);
            let pts = road, around = null;
            if (!road) {
              const off = ship || quick || performance.now() > giveUp ? null : detour(A, B, lanes);
              pts = off || [A, B];
              if (!ship && !quick && CITY.ready) { const lane = dLane(pts); for (const c of lane) lanes.add(c); if (pts.length > 2) around = lane; }
            }
            const pl = poly(pts); if (!ship && !road && !quick && crossings({ pts, road: false }).length) pl.blocked = true;
            paths[i].push(pl);
            // vehicles squeezed along the same way round a building file through, like those sharing a street
            nodes.push(pts.nodes ? new Set(pts.nodes) : around); if (pts.nodes) for (const v of pts.nodes) pen.set(v, 1);
          }
          // a vehicle sharing most of a leg's streets with one ahead drives a gap behind it, not on top of it. Each moves along
          // its own path by fraction, so the lag has to allow for path lengths: checked half way and at the leg's end.
          const L = wpS[j + 1] - wpS[j], lam = [], len = i => paths[i][j - a].len || 1;
          for (let i = 0; i < n; i++) {
            let v = 0; const si = nodes[i];
            if (si && si.size && L > 0) for (let k = 0; k < i; k++) { const sk = nodes[k]; if (!sk) continue; let c = 0; for (const x of si) if (sk.has(x)) c++;
              if (c > 0.4 * si.size) v = Math.max(v, lam[k] + g.gap, (g.gap * L + lam[k] * len(k)) / len(i), lam[k] + L * (0.5 * len(k) + g.gap) / len(i) - L / 2); }
            lam.push(v);
          }
          LL.push(lam);
        }
        // lag against the lead's arc length, piecewise linear: column lag -> leg a's over E after the line starts; at each later
        // point, a change of lag over the first stretch of the new leg (so a line is abreast AT each front, then files into a
        // shared street); back to column lag over X before a Column point. Falling back stays under 1 m per m, so nobody reverses.
        const S = wpS.slice(a, b + 1), legLen = j => S[j + 1] - S[j], ks = [], kv = [], nl = b - a;
        for (let i = 0; i < n; i++) {           // knots per vehicle, each ramp as short as its own change allows
          const ln = Math.min(nl, leavesAt(g, i) - a), stays = ln === nl;   // ln: the legs of this run it drives; a rider stops being on the line at its split
          if (ln <= 0) { ks.push(null); kv.push(null); continue; }
          const K = [], V = [], knot = (s, v) => { if (K.length && s < K[K.length - 1]) s = K[K.length - 1]; K.push(s); V.push(v); };
          const ramp = (from, to, room, catchUp) => Math.min(room, Math.max(catchUp ? room * 0.75 : 1, Math.abs(to - from) * (to > from ? 1.25 : 1.5)));   // catch-up: the wedge opens before they come level
          const v0 = start ? start[i].lag : abreast ? LL[0][i] : cl[i];
          knot(S[0], v0); knot(S[0] + ramp(v0, LL[0][i], legLen(0) * (ln > 1 || last || !stays ? 0.8 : 0.45), true), LL[0][i]);
          for (let j = 1; j < ln; j++) { knot(S[j], LL[j - 1][i]); knot(S[j] + ramp(LL[j - 1][i], LL[j][i], legLen(j) * (j === nl - 1 && !last && stays ? 0.45 : 0.8)), LL[j][i]); }
          if (!last && stays) { const v = LL[nl - 1][i]; knot(S[nl] - ramp(v, cl[i], legLen(nl - 1) * 0.5), v); knot(S[nl], cl[i]); }
          ks.push(K); kv.push(V);
        }
        const fronts = [];
        for (let k = abreast ? a : a + 1; k <= (last ? b : b - 1); k++) fronts.push({ k, c: P[k], d: frontDir(R, P, k), h: frontage(g, R, k) / 2 });
        out.push({ a, b, SA: S[0], SB: S[b - a], ks, kv, paths, S, fronts, abreast });
      }
      return out;
    }
    function linePt(run, i, q) {
      const S = run.S, vp = run.paths[i]; let j = 0; while (j < S.length - 2 && q >= S[j + 1]) j++;
      if (j >= vp.length) j = vp.length - 1;   // a rider, at the end of its time on the line
      const L = S[j + 1] - S[j];
      return along(vp[j], L > 0 ? Math.min(1, (q - S[j]) / L) : 1);
    }
    function spot(g, i, q) {                   // vehicle i's own line path where one covers q, else the group's route
      const W = g._rides && q < 0 ? splitArc(g) : undefined;
      if (W !== undefined) return spot(parentOf(g), g._fi + i, q + W);   // not yet at the split: still in the parent's line
      const P = g.prof, end = g._fam && g._fam[i] && g._fam[i].k !== Infinity && P ? P.wpS[g._fam[i].k] : undefined;
      if (end !== undefined && q > end) q = end;
      if (P && q > P.len) q = P.len;           // the drift can carry a vehicle just past the end of its route: it stays on its own path
      const run = !P || !P.line || !P.line.length ? null : q >= 0 ? P.line.find(r => q >= r.SA && q <= r.SB) : P.line[0].abreast ? P.line[0] : null;   // behind an abreast start: back along its own path
      if (run && run.paths[i] && run.paths[i].length) { const p = linePt(run, i, q); p.own = true; return p; }
      const r = resolve(g, q); if (!r || !r.g.prof) return null;
      return posAt(r.g, r.s);
    }
    const splitArc = b => { const p = parentOf(b); return p && p.prof ? p.prof.wpS[b.splitAt] : undefined; };
    // where vehicle i of g stands when its lead is at arc length s0: column spacing, its line path if a line is active,
    // and (Loose) a little breathing in spacing and drift in lane. null if it has no route to stand on.
    function vehAt(g, i, s0) {
      if (g._rides && (s0 < 0 || !g.prof)) {   // not yet at the split (or no route of its own yet): a place in the parent's line
        const W = splitArc(g); return W === undefined ? null : vehAt(parentOf(g), g._fi + i, Math.min(s0, 0) + W);
      }
      const P = g.prof, lz = loose(g), base = P && P.lags[i] !== undefined ? P.lags[i] : i * g.gap;
      const who = g._fam && g._fam[i] || { g, i }, ph = s0 + (P ? P.ph : 0);   // who: a rider keeps its own drift, in the parent's line and after
      const lr = P && P.line && P.line.length ? P.line.find(r => s0 >= r.SA && s0 <= r.SB) : null;
      let lag = base;
      if (lr && lr.ks[i]) { const K = lr.ks[i], V = lr.kv[i]; let k = 0; while (k < K.length - 1 && s0 > K[k + 1]) k++;
        if (k >= K.length - 1) lag = V[K.length - 1];
        else { const f = K[k + 1] > K[k] ? Math.min(1, Math.max(0, (s0 - K[k]) / (K[k + 1] - K[k]))) : 1; lag = V[k] + (V[k + 1] - V[k]) * f; } }
      if (lz && (who.i > 0 || who.g._rides)) lag += Math.min(8, 0.15 * g.gap) * Math.sin(ph / 80 + rnd(who.g, who.i, 2) * 6.283);
      const q = s0 - lag, a = spot(g, i, q); if (!a) return null;
      const b = spot(g, i, q + 1.5), dx = b ? b.x - a.x : 0, dz = b ? b.z - a.z : 0, hd = dx * dx + dz * dz > 0.04 ? Math.atan2(dx, dz) : a.hd;
      if (!lz) return { x: a.x, z: a.z, hd };
      const wv = (a.own ? 2.5 : 1) * Math.sin(ph / 45 + rnd(who.g, who.i, 3) * 6.283);   // metres sideways
      return { x: a.x + Math.cos(hd) * wv, z: a.z - Math.sin(hd) * wv, hd };
    }
    // ---- branches: a group that rides at the rear of its parent's column and peels off at a split point
    const parentOf = g => g.parent ? groups.find(o => o.id === g.parent) : null;
    const branchesOf = g => groups.filter(o => o.parent === g.id);
    const ownCount = g => g.units.reduce((a, u) => a + u.n, 0);
    const total = (g, d = 0) => ownCount(g) + (d > 6 ? 0 : branchesOf(g).reduce((a, b) => a + total(b, d + 1), 0));
    function offsetOf(b) {                     // how many vehicles of the parent's column are ahead of this branch
      const p = parentOf(b); let o = ownCount(p);
      for (const s of branchesOf(p)) if (s !== b && (s.splitAt > b.splitAt || (s.splitAt === b.splitAt && s.id < b.id))) o += total(s);
      return o;
    }
    function timeAtS(P, A) {                   // movement time at which the lead first reaches arc length A
      if (A <= 0) return 0; if (A > P.len + 1e-6) return null;
      let lo = 0, hi = P.S.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.S[m] < A) lo = m; else hi = m; }
      const f = (A - P.S[lo]) / (P.S[hi] - P.S[lo] || 1);
      return P.T[lo] + (P.T[hi] - P.T[lo]) * f;
    }
    const trail = b => b._rides ? 0 : offsetOf(b) * parentOf(b).gap;   // how far the parent's lead is past the split when this branch's lead gets there
    const splitNeed = b => { const p = parentOf(b); return p && p.prof && p.prof.wpS[b.splitAt] !== undefined ? p.prof.wpS[b.splitAt] + trail(b) : null; };
    function resolve(g, s) {                   // a point behind a branch's start lies on its parent's route
      let d = 0;
      while (s < 0 && g.parent && d++ < 8) { const p = parentOf(g); if (!p || !p.prof || p.prof.wpS[g.splitAt] === undefined) return null; s = p.prof.wpS[g.splitAt] + s; g = p; }
      if (s < 0 && g.carrier) return null;     // still aboard a ship
      return { g, s };
    }
    // when the group's lead starts moving (cargo: after its carrier arrives and unloads; branch: when its lead reaches the split)
    function startOf(g, depth = 0) {
      if (g.parent && depth <= 6) {
        const p = parentOf(g), A = splitNeed(g); if (!p || A === null) return null;
        const e = timeAtS(p.prof, A); if (e === null) return null;
        return realTimeAt(p, e, depth + 1);
      }
      const c = carrierOf(g);
      if (!c || depth > 5) return g.start;
      if (!c.prof) return null;
      const arr = realTimeAt(c, c.prof.dur, depth + 1);
      return arr === null ? null : arr + (g._qoff !== undefined ? g._qoff : (c.unload || 0) + g.start);
    }
    // instructor Halt / Resume: live actions, not part of the saved plan
    const halts = g => g.halts || (g.halts = []);
    const isHalted = g => { const h = halts(g); return h.length > 0 && h[h.length - 1].to === null; };
    function halt(g) { if (!isHalted(g)) halts(g).push({ from: simT(), to: null }); }
    function resume(g) { if (isHalted(g)) { const h = halts(g); h[h.length - 1].to = Math.max(h[h.length - 1].from, simT()); } }
    function moveTime(g, t) {                  // seconds of movement the lead has had by time t (<= 0 before start)
      const st = startOf(g); if (st === null) return null;
      let e = t - st; if (e <= 0) return e;
      for (const h of halts(g)) { const a = Math.max(h.from, st), b = Math.min(h.to === null ? t : h.to, t); if (b > a) e -= b - a; }
      return e;
    }
    function realTimeAt(g, E, depth = 0) {     // the clock time at which the lead has had E seconds of movement
      const st = startOf(g, depth); if (st === null) return null;
      let t = st, rem = E;
      const hs = halts(g).map(h => ({ a: Math.max(h.from, st), b: h.to === null ? Infinity : h.to })).filter(h => h.b > h.a).sort((x, y) => x.a - y.a);
      for (const h of hs) {
        if (h.a >= t + rem) break;
        if (h.a > t) { rem -= h.a - t; t = h.a; }
        if (h.b === Infinity) return Infinity;
        t = Math.max(t, h.b);
      }
      return t + rem;
    }
    function sAt(g, t) {                       // lead's arc length at time t (may be < 0 before start)
      if (g.parent) {
        const st = startOf(g);
        if (st === null || t < st) { const p = parentOf(g); if (!p || !p.prof || p.prof.wpS[g.splitAt] === undefined) return null;
          const sp = sAt(p, t); return sp === null ? null : Math.min(0, sp - trail(g) - p.prof.wpS[g.splitAt]); }
      }
      if (!g.prof) return g._rides ? 0 : null; // split from a line with no route drawn yet: waits on the front
      const dt = moveTime(g, t), P = g.prof; if (dt === null) return null;
      if (dt <= 0) return dt * 0;              // waiting at the start point
      if (dt >= P.dur) return P.len;
      let lo = 0, hi = P.T.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.T[m] <= dt) lo = m; else hi = m; }
      const f = (dt - P.T[lo]) / (P.T[hi] - P.T[lo] || 1);
      return P.S[lo] + (P.S[hi] - P.S[lo]) * f;
    }
    function posAt(g, s) {                     // point and heading at arc length s; behind the start, extend backwards
      const P = g.prof;
      if (s <= 0) {
        const dx = P.X[1] - P.X[0], dz = P.Z[1] - P.Z[0], L = Math.hypot(dx, dz) || 1;
        return { x: P.X[0] + dx / L * s, z: P.Z[0] + dz / L * s, hd: Math.atan2(dx, dz) };
      }
      let lo = 0, hi = P.S.length - 1;
      if (s >= P.len) lo = hi - 1;
      else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.S[m] <= s) lo = m; else hi = m; }
      const f = Math.min(1, (s - P.S[lo]) / (P.S[hi] - P.S[lo] || 1));
      const dx = P.X[hi] - P.X[lo], dz = P.Z[hi] - P.Z[lo];
      return { x: P.X[lo] + dx * f, z: P.Z[lo] + dz * f, hd: Math.atan2(dx, dz) };
    }
    function vehicles(g) { const out = []; for (const u of g.units) for (let i = 0; i < u.n; i++) out.push(u.type); return out; }

    // ---- 3D: one model (or placeholder box) per vehicle, a hostile diamond and label per group, draped route lines
    const root = new THREE.Group(); root.name = 'enemy'; scene.add(root);
    // ---- wakes: each moving ship leaves a foam trail (widening, fading over a minute) and two Kelvin arms (~19 deg).
    //      Worked out from where the ship was over the last minute, so pause, 10x, halts and scrubbing just work.
    //      A swimming vehicle gets only a V (Lee, 2026-11-04): two fading wedges fixed to it, 6 vertices and no history, so
    //      every swimmer has one and a big wave costs almost nothing. Ships go first, up to WAKE_SHIPS; the rest is for the Vs.
    const WAKE_SHIPS = 9000, WAKE_MAX = 12000, WAKE_AGE = 60, WAKE_STEP = 3;
    const wakeGeo = new THREE.BufferGeometry(), wakePos = new Float32Array(WAKE_MAX * 3), wakeA = new Float32Array(WAKE_MAX);
    wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3).setUsage(THREE.DynamicDrawUsage));
    wakeGeo.setAttribute('a', new THREE.BufferAttribute(wakeA, 1).setUsage(THREE.DynamicDrawUsage));
    const wakeMesh = new THREE.Mesh(wakeGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute float a; varying float va; void main(){ va = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float va; void main(){ gl_FragColor = vec4(0.9, 0.94, 0.95, va); }'
    }));
    wakeMesh.frustumCulled = false; wakeMesh.renderOrder = 2; root.add(wakeMesh);
    function updateWakes(t) {
      let n = 0;
      const quad = (ax, az, bx, bz, cx, cz, dx, dz, a0, a1) => {      // a-b at one age, d-c at the next
        if (n + 6 > WAKE_SHIPS) return;
        for (const [x, z, a] of [[ax, az, a0], [bx, bz, a0], [cx, cz, a1], [ax, az, a0], [cx, cz, a1], [dx, dz, a1]]) {
          wakePos[n * 3] = x; wakePos[n * 3 + 1] = waterY(x, z) + 0.3; wakePos[n * 3 + 2] = z; wakeA[n] = a; n++;
        }
      };
      for (const g of groups) {
        if (!g.prof || !isShip(g)) continue;
        const v = view.g.get(g.id); if (!v) continue;
        v.meshes.forEach((m, i) => {
          if (!m.visible || struckAt(g, i, t)) return;                     // a struck vehicle has stopped: no wake
          const T = VT[m.userData.t], pts = [];
          for (let k = 0; k * WAKE_STEP <= WAKE_AGE; k++) {
            const tk = t - k * WAKE_STEP, sk = sAt(g, tk - yldDelay(skey(g, i), tk)); if (sk === null) break;   // running late if it gave way
            const p = vehAt(g, i, sk); if (!p) break;
            const fx = Math.sin(p.hd), fz = Math.cos(p.hd);
            pts.push({ x: p.x - fx * T.L / 2, z: p.z - fz * T.L / 2, px: fz, pz: -fx });   // stern, and the sideways direction
          }
          if (pts.length < 3 || Math.hypot(pts[0].x - pts[2].x, pts[0].z - pts[2].z) < 4) return;   // not moving
          let d = 0;
          for (let k = 0; k < pts.length - 1; k++) {
            const A = pts[k], B = pts[k + 1], age0 = k * WAKE_STEP, age1 = age0 + WAKE_STEP;
            const d1 = d + Math.hypot(B.x - A.x, B.z - A.z);
            const f0 = 1 - age0 / WAKE_AGE, f1 = 1 - age1 / WAKE_AGE;
            const h0 = T.W * 0.5 + age0 * 0.22, h1 = T.W * 0.5 + age1 * 0.22;          // turbulent centre trail
            quad(A.x + A.px * h0, A.z + A.pz * h0, A.x - A.px * h0, A.z - A.pz * h0, B.x - B.px * h1, B.z - B.pz * h1, B.x + B.px * h1, B.z + B.pz * h1, 0.85 * f0, 0.85 * f1);
            for (const side of [1, -1]) {                                              // Kelvin arms
              const l0 = T.W * 0.5 + d * 0.34, l1 = T.W * 0.5 + d1 * 0.34, w0 = T.W * 0.2 + age0 * 0.08, w1 = T.W * 0.2 + age1 * 0.08;
              const ax = A.x + A.px * l0 * side, az = A.z + A.pz * l0 * side, bx = B.x + B.px * l1 * side, bz = B.z + B.pz * l1 * side;
              quad(ax + A.px * w0, az + A.pz * w0, ax - A.px * w0, az - A.pz * w0, bx - B.px * w1, bz - B.pz * w1, bx + B.px * w1, bz + B.pz * w1, 0.6 * f0, 0.6 * f1);
            }
            d = d1;
          }
        });
      }
      const vert = (x, z, a) => { wakePos[n * 3] = x; wakePos[n * 3 + 1] = waterY(x, z) + 0.3; wakePos[n * 3 + 2] = z; wakeA[n] = a; n++; };
      for (const g of groups) {                // swimming vehicles: a V from the bow
        if (isShip(g)) continue;
        const v = view.g.get(g.id); if (!v) continue;
        let moving = null;                     // the same for the whole group; only asked once one of them is in the water
        v.meshes.forEach((m, i) => {
          const T = VT[m.userData.t];
          if (!T.amph || !m.visible || n + 6 > WAKE_MAX || !m.userData.wet) return;
          if (moving === null) { const a = sAt(g, t), b = sAt(g, t - 2); moving = a !== null && b !== null && Math.abs(a - b) > 1; }
          if (!moving || struckAt(g, i, t)) return;
          const fx = Math.sin(m.rotation.y), fz = Math.cos(m.rotation.y), len = T.L * 4, ax = m.position.x + fx * T.L / 2, az = m.position.z + fz * T.L / 2;
          for (const side of [1, -1]) {        // each arm a wedge: a point at the bow, opening and fading to nothing behind it
            const h = len * 0.34 * side, w = len * 0.05, tx = ax - fx * len + fz * h, tz = az - fz * len - fx * h;
            vert(ax, az, 0.65); vert(tx + fz * w, tz - fx * w, 0); vert(tx - fz * w, tz + fx * w, 0);
          }
        });
      }
      wakeGeo.setDrawRange(0, n); sendUsed(wakeGeo.attributes.position, n); sendUsed(wakeGeo.attributes.a, n);   // the used part only: the full buffer is 144 kB, every frame
    }
    const lines = new THREE.Group(); lines.name = 'enemy routes'; scene.add(lines);
    const handles = new THREE.Group(); handles.name = 'route handles'; scene.add(handles);
    const boxGeo = {}, boxMat = {};
    for (const k of Object.keys(VT)) {
      boxGeo[k] = new THREE.BoxGeometry(VT[k].W, VT[k].H, VT[k].L);
      boxMat[k] = new THREE.MeshLambertMaterial({ color: VT[k].ship ? 0x7a2a22 : 0xc8402c });
    }
    // Real models replace a type's boxes once loaded; until then (or if loading fails) the box stays.
    // Files are glTF binaries (pivot at bottom centre, metres, nose toward +Z) under neutral names:
    // purchased models are licensed for use inside the trainer only and must not be offered as downloads.
    const MODELS = { zbd: { url: 'data/m01.bin', yaw: -Math.PI / 2 }, fuel: { url: 'data/m02.bin', yaw: 0 }, lcu: { url: 'data/m03.bin', yaw: Math.PI }, roro: { url: 'data/m04.bin', yaw: 0 }, type055: { url: 'data/m15.bin', yaw: Math.PI }, type052d: { url: 'data/m16.bin', yaw: 0 }, type054a: { url: 'data/m17.bin', yaw: Math.PI }, type075: { url: 'data/m18.bin', yaw: Math.PI }, type071: { url: 'data/m19.bin', yaw: Math.PI }, eng: { url: 'data/m05.bin', yaw: -Math.PI / 2 }, plz: { url: 'data/m06.bin', yaw: 0 }, ztd: { url: 'data/m07.bin', yaw: 0 }, hq17: { url: 'data/m12.bin', yaw: 0 }, ztz96: { url: 'data/m14.bin', yaw: 0 }, inf: { url: 'data/m13.bin', yaw: 0 } }, tmpl = {};   // yaw turns the model's nose onto +Z
    function makeBody(t) {
      if (VT[t].foot) return new THREE.Object3D();     // soldiers are drawn by footMesh; this is only their place in the column
      if (!tmpl[t]) return new THREE.Mesh(boxGeo[t], boxMat[t]);
      const o = tmpl[t].clone(); o.position.y = -VT[t].H / 2; o.rotation.y = MODELS[t].yaw || 0; return o;   // container sits at H/2; model pivot on the ground
    }
    function makeVeh(t) { const c = new THREE.Group(); c.userData.t = t; c.add(makeBody(t)); return c; }
    // ---- far vehicles (2026-11-04, perf): a model costs 21-26k triangles and a draw per part even when it is under a pixel.
    //      Once a vehicle is under FAR_IN pixels long in every camera it becomes one box of its model's average colour, all in
    //      one instanced mesh. Its group stays visible and placed as usual, so strikes, UAS and wakes see no difference.
    const FAR_IN = 3, FAR_OUT = 3.6, farCol = {}, farC = new THREE.Color(), farD = new THREE.Object3D();
    let farCap = 256, farMesh = null;
    function farMake() {
      const old = farMesh;
      farMesh = new THREE.InstancedMesh(old ? old.geometry : new THREE.BoxGeometry(1, 1, 1), old ? old.material : new THREE.MeshLambertMaterial({ color: 0xffffff }), farCap);
      farMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(farCap * 3).fill(1), 3);
      if (old) { farMesh.instanceMatrix.array.set(old.instanceMatrix.array); farMesh.instanceColor.array.set(old.instanceColor.array); root.remove(old); old.dispose(); }
      farMesh.frustumCulled = false; farMesh.count = 0; root.add(farMesh);
    }
    function averageColour(o) {                // triangle-weighted average of a model's colours and textures, linear
      const out = new THREE.Color(0, 0, 0), c2 = document.createElement('canvas'); c2.width = c2.height = 8;
      const g = c2.getContext('2d', { willReadFrequently: true }), one = new THREE.Color(); let W = 0;
      o.traverse(m => { if (!m.isMesh) return;
        const mats = [].concat(m.material), n = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
        for (const x of mats) {
          one.setRGB(1, 1, 1); if (x.color) one.copy(x.color);
          if (x.map && x.map.image) { try { g.drawImage(x.map.image, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gr = 0, b = 0; for (let i = 0; i < 256; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
            const tx = new THREE.Color(r / 64 / 255, gr / 64 / 255, b / 64 / 255).convertSRGBToLinear(); one.multiply(tx); } catch (e) { /* unreadable texture: the material colour alone is fine */ } }
          out.r += one.r * n / mats.length; out.g += one.g * n / mats.length; out.b += one.b * n / mats.length; W += n / mats.length;
        } });
      return W ? out.multiplyScalar(1 / W) : null;
    }
    function farColour(t) {
      if (tmpl[t] && !farCol[t]) farCol[t] = averageColour(tmpl[t]) || boxMat[t].color;
      return farCol[t] || boxMat[t].color;
    }
    function farTick(cams) {
      if (!farMesh) farMake();
      const hpx = renderer.domElement.height, ks = cams.map(c => hpx / (2 * Math.tan(c.fov * Math.PI / 360)));
      let n = 0;
      for (const [, v] of view.g) for (const m of v.meshes) {
        const body = m.children[0], T = VT[m.userData.t]; if (!m.visible || !body || T.foot) continue;
        let px = 0; const L = Math.max(T.L, T.W);
        cams.forEach((c, i) => { px = Math.max(px, L * ks[i] / Math.max(1, c.position.distanceTo(m.position))); });
        const far = px < (m.userData.far ? FAR_OUT : FAR_IN); m.userData.far = far; body.visible = !far;
        if (!far) continue;
        if (n === farCap) { farCap *= 2; farMake(); }
        farD.position.copy(m.position); farD.rotation.set(0, m.rotation.y, 0); farD.scale.set(T.W, T.H, T.L); farD.updateMatrix(); farMesh.setMatrixAt(n, farD.matrix);
        farC.copy(farColour(m.userData.t)); if (m.userData.charred) farC.multiplyScalar(0.18); farMesh.setColorAt(n, farC); n++;
      }
      farMesh.count = n; sendInst(farMesh);
    }
    // models load on first use (perf/memory, 2026-11-03): a type's file is fetched when a group first contains it
    const asked = new Set(), modelQueue = [], MODEL_CONCURRENCY = 2;
    let modelActive = 0;
    // Only these types have smaller embedded textures (tools/bake_lite_models.py).
    // Keep a missing variant's retry inside the same two-slot queue.
    const liteModels = new Set(['zbd', 'fuel', 'lcu', 'roro', 'eng', 'plz', 'hq17', 'ztz96',
      'type055', 'type052d', 'type054a', 'type071']);
    async function loadModel(t) {
      const url = MODELS[t].url, loader = new THREE.GLTFLoader();
      if (LITE && liteModels.has(t)) {
        try { return await loader.loadAsync(url.replace('data/', 'data/lite/')); }
        catch (e) { console.warn('LITE model unavailable; trying original:', t, e); }
      }
      return loader.loadAsync(url);
    }
    function pumpModels() {
      while (modelActive < MODEL_CONCURRENCY && modelQueue.length) {
        const t = modelQueue.shift();
        modelActive++;
        loadModel(t)
          .then(gl => {
            if (VT[t].foot) { gl.scene.traverse(o => { if (o.isMesh) foot.setModel(o.geometry); }); return; }
            tmpl[t] = gl.scene;
            for (const [, v] of view.g) for (const c of v.meshes) if (c.userData.t === t) { charred(c, false); c.clear(); c.add(makeBody(t)); }
          })
          .catch(e => console.warn('Vehicle model failed to load; keeping boxes:', t, e))
          .finally(() => { modelActive--; pumpModels(); });
      }
    }
    async function needModel(t) {
      if (asked.has(t) || !MODELS[t] || !THREE.GLTFLoader) return; asked.add(t);
      await BOOT.modelsReady;
      modelQueue.push(t);
      pumpModels();
    }
    // ---- soldiers (Lee, 2026-11-04): one instanced mesh for all of them, so hundreds cost one draw call. Rebuilt each tick.
    const foot = (() => {
      const box = boxGeo.inf.clone().translate(0, VT.inf.H / 2, 0), dummy = new THREE.Object3D();
      let geo = box, mat = boxMat.inf, cap = 256, n = 0, mesh = null;
      function make() {
        const old = mesh; mesh = new THREE.InstancedMesh(geo, mat, cap); mesh.frustumCulled = false; mesh.count = n;
        if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, n * 16)); root.remove(old); old.dispose(); }
        root.add(mesh);
      }
      make();
      return {
        setModel(g) { geo = g; mat = new THREE.MeshLambertMaterial({ vertexColors: true }); make(); },
        begin() { n = 0; },
        add(x, y, z, hd, down) {               // down: struck, lying where he fell
          if (n === cap) { cap *= 2; make(); }
          dummy.position.set(x, y, z); dummy.rotation.set(down ? -Math.PI / 2 : 0, hd, 0, 'YXZ'); dummy.updateMatrix(); mesh.setMatrixAt(n++, dummy.matrix);
        },
        end() { mesh.count = n; sendInst(mesh); }
      };
    })();
    // ---- pips (Lee, 2026-11-04): a small screen-sized diamond on every enemy vehicle and soldier, so the instructor sees the
    //      whole spread, not just one symbol per group. One Points object, one draw call, no texture; the positions are the
    //      ones tick works out anyway. Size in CSS pixels: negative means struck (grey). They fade out close up, where the
    //      model itself is plain to see. Same colours as the group diamond, which draws on top.
    const PIP_VEH = 9, PIP_FOOT = 5;
    const pips = (() => {
      let cap = 1024, n = 0, pos, size;
      const geo = new THREE.BufferGeometry();
      const obj = new THREE.Points(geo, new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, transparent: true,
        uniforms: { uPR: PR_U },
        vertexShader: `attribute float aS; uniform float uPR; varying float vDead, vFade, vPx;
          void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
            vDead = aS < 0.0 ? 1.0 : 0.0; vFade = clamp((-mv.z - 250.0) / 250.0, 0.0, 1.0); vPx = abs(aS) * uPR; gl_PointSize = vPx; }`,
        fragmentShader: `varying float vDead, vFade, vPx;
          void main() { vec2 q = abs(gl_PointCoord - 0.5); float d = (q.x + q.y) * vPx, r = vPx * 0.5;   // d, r: pixels from the centre
            float a = clamp(r - d, 0.0, 1.0) * vFade; if (a <= 0.0) discard;
            vec3 fill = mix(vec3(1.0, 0.416, 0.333), vec3(0.62, 0.62, 0.60), vDead);
            gl_FragColor = vec4(mix(vec3(0.165, 0.043, 0.027), fill, clamp(r - 1.2 - d, 0.0, 1.0)), a);
            #include <encodings_fragment>
          }`
      }));
      function alloc() {
        pos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
        size = new THREE.BufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
        geo.dispose(); geo.setAttribute('position', pos); geo.setAttribute('aS', size);
      }
      alloc(); obj.frustumCulled = false; obj.renderOrder = 19; root.add(obj);
      return { obj,
        begin() { n = 0; },
        add(x, y, z, px) {
          if (n === cap) { const p = pos.array, s = size.array; cap *= 2; alloc(); pos.array.set(p); size.array.set(s); }
          const a = pos.array, i = n * 3; a[i] = x; a[i + 1] = y; a[i + 2] = z; size.array[n++] = px;
        },
        end(show) {
          obj.visible = show && n > 0; if (!obj.visible) return;
          geo.setDrawRange(0, n); pos.updateRange.count = n * 3; size.updateRange.count = n; pos.needsUpdate = size.needsUpdate = true;
        }
      };
    })();
    const diamondTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
      x.translate(32, 32); x.rotate(Math.PI / 4); x.fillStyle = 'rgba(255,106,85,.9)'; x.strokeStyle = '#2a0b07'; x.lineWidth = 4;
      x.fillRect(-17, -17, 34, 34); x.strokeRect(-17, -17, 34, 34); return new THREE.CanvasTexture(c); })();
    const handleTex = (fill) => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
      x.fillStyle = fill; x.strokeStyle = '#11140f'; x.lineWidth = 4; x.fillRect(5, 5, 22, 22); x.strokeRect(5, 5, 22, 22); return new THREE.CanvasTexture(c); };
    const hTexPt = handleTex('#d6b25a'), hTexSel = handleTex('#ffffff'), hTexMid = handleTex('rgba(214,178,90,.35)');
    const hTexFam = handleTex('rgba(255,106,85,.6)'), hTexJoin = handleTex('#6fb4ff');
    const labelLayer = document.createElement('div'); labelLayer.id = 'oplabels'; document.body.insertBefore(labelLayer, document.getElementById('labels'));
    const view = { g: new Map() };            // group id -> { meshes, sym, label }

    // ---- struck vehicles (Lee, 2026-11-02): one outcome — struck or not struck. A struck vehicle stops where it was
    //      hit, for good, and burns: model charred, fire on it, a smoke column drifting downwind. The rest of its column
    //      drives on past it (the Fire Mission Sim's rule: wrecks block nobody) until bypass logic arrives with
    //      buildings-as-solid. State is keyed group id : slot in the column, and lives outside the meshes, so route
    //      edits and model loads don't lose it. Everything animates on sim time (pause freezes the fire too).
    const struck = new Map();                  // 'gid:i' -> { t, x, z, hd, cause, fx }
    const skey = (g, i) => g.id + ':' + i;
    const struckAt = (g, i, t) => { const w = struck.get(skey(g, i)); return w && t >= w.t ? w : null; };
    // ---- dismounts (Lee, 2026-11-04): each ZBD lets out a squad as it comes ashore, without stopping. They walk its route
    //      and stay on the beach side of any later water. Like vehicles, a soldier is a pure function of the clock. Each has
    //      his own slot number after the group's vehicles, so struck soldiers use the same state as struck vehicles.
    const SQUAD = VT.inf.squad, EXIT_STEP = 3, SPREAD = 9;     // metres between exits along the route; metres out to each side
    const dmSlot = (g, i) => { const V = vehicles(g), k = i - V.length, v = Math.floor(k / SQUAD); return k >= 0 && VT[V[v]] && VT[V[v]].dismount ? { v, j: k % SQUAD } : null; };
    const slotType = (g, i) => { const V = vehicles(g); return i < V.length ? V[i] : dmSlot(g, i) ? 'inf' : undefined; };
    const vName = (g, i) => { const d = i >= vehicles(g).length && dmSlot(g, i); return d ? 'Soldier ' + (d.j + 1) + ' of ' + VT[vehicles(g)[d.v]].name + ' ' + (d.v + 1) + ', ' + g.name : VT[vehicles(g)[i]].name + ' ' + (i + 1) + ' of ' + g.name; };
    function ashore(g) {                       // per vehicle: { S, end } lead arc length where it comes ashore and where the dry ground ends; worked out once per route edit
      const P = g.prof; if (!P) return []; if (P.ashore) return P.ashore;
      const out = P.ashore = [], V = vehicles(g), p = parentOf(g);
      if (!V.some(t => VT[t].dismount)) return out;
      const from = p && p.prof && p.prof.wpS[g.splitAt] !== undefined ? -(p.prof.wpS[g.splitAt] + trail(g)) : 0;
      V.forEach((t, i) => {
        if (!VT[t].dismount) return;
        const wetAt = s => { const q = vehAt(g, i, s); return !q || waterAt(q.x, q.z); };
        let wet = !!g.carrier, S = null;       // off a ship counts as coming ashore
        for (let s = from; s <= P.len && S === null; s += 10) {
          if (wet && !wetAt(s) && !wetAt(s + 15) && !wetAt(s + 30)) S = s; else if (vehAt(g, i, s)) wet = wetAt(s);   // 30 m of land: a sandbar is not the beach
        }
        if (S === null) return;
        let end = P.len; for (let s = S; s <= P.len; s += 10) if (wetAt(s) && wetAt(s + 30) && wetAt(s + 60)) { end = s; break; }   // 60 m of it: a low patch is not the next water
        out[i] = { S: Math.min(S + 30, end), end };
      });
      return out;
    }
    function clockAtS(g, s, d = 0) {           // the clock time when the lead reaches arc length s (behind a branch's start: on its parent)
      if (s < 0 && g.parent && d < 8) { const p = parentOf(g); return p && p.prof && p.prof.wpS[g.splitAt] !== undefined ? clockAtS(p, s + p.prof.wpS[g.splitAt] + trail(g), d + 1) : null; }
      const e = g.prof ? timeAtS(g.prof, s) : null; return e === null ? null : realTimeAt(g, e);
    }
    function holdsFor(g) {                     // every scripted hold on the way, in this group's arc lengths: its own, and its parent's before the split
      const P = g.prof; if (P.dHolds) return P.dHolds;
      const out = P.stops.map(o => ({ s: o.s, g, t1: o.t1 })), p = parentOf(g);
      if (p && p.prof && p.prof.wpS[g.splitAt] !== undefined) { const back = p.prof.wpS[g.splitAt] + trail(g);
        for (const o of holdsFor(p)) if (o.s < back) out.push({ s: o.s - back, g: o.g, t1: o.t1 }); }
      return P.dHolds = out.sort((x, y) => x.s - y.s);
    }
    // a soldier walks on at his own pace. He stops at a hold only if his vehicle is still there when he arrives, and walks on
    // when it leaves; if it has already gone, he walks straight through. Still a pure function of the clock.
    function soldierS(s0, w, t, tj, holds, rel, j) {
      let at = s0, clock = tj;
      for (let k = 0; k < holds.length; k++) {
        if (holds[k].s < s0 - j * EXIT_STEP || rel[k] === null) continue;      // behind where this vehicle landed
        const tgt = Math.max(at, holds[k].s - (SQUAD - 1 - j) * EXIT_STEP), arrive = clock + (tgt - at) / w;
        if (arrive >= rel[k]) continue;
        if (t <= arrive) break;
        if (t < rel[k]) return tgt;
        at = tgt; clock = rel[k];
      }
      return at + w * (t - clock);
    }
    function eachDismount(g, t, fn) {          // fn(slot, x, z, hd, struck) for every soldier out of his vehicle at time t
      const A = ashore(g), first = vehicles(g).length, ride = Math.max(1, g.land) / 3.6, walk = VT.inf.land / 3.6;
      if (!A.length) return;
      const holds = holdsFor(g), rel = holds.map(o => realTimeAt(o.g, o.t1));
      const dl = g.prof.delay;
      A.forEach((a, i) => {
        const d = dl && dl[i] || 0, tc0 = clockAtS(g, a.S), tc = tc0 === null ? null : tc0 + d; if (tc === null || t < tc) return;
        const relI = d ? rel.map(x => x === null ? null : x + d) : rel;             // this vehicle runs on a delayed clock
        const hit = struckAt(g, i, t); if (hit && hit.t < tc) return;          // burnt out before it landed: nobody gets out
        for (let j = 0; j < SQUAD; j++) {
          const slot = first + i * SQUAD + j, w = struckAt(g, slot, t);
          if (w) { fn(slot, w.x, w.z, w.hd, true); continue; }
          const tj = tc + j * EXIT_STEP / ride; if (t < tj) break;             // he gets out where the vehicle is, as it passes
          const id = i * SQUAD + j, s = Math.min(soldierS(a.S + j * EXIT_STEP, walk * (0.9 + 0.2 * rnd(g, id, 4)), t, tj, holds, relI, j), Math.max(a.end, a.S + SQUAD * EXIT_STEP) - (SQUAD - 1 - j) * EXIT_STEP);
          const q = vehAt(g, i, s); if (!q) continue;
          const side = (rnd(g, id, 5) - 0.5) * 2 * SPREAD * Math.min(1, (t - tj) / 5), x = q.x + Math.cos(q.hd) * side, z = q.z - Math.sin(q.hd) * side;
          if (waterAt(x, z)) fn(slot, q.x, q.z, q.hd, false); else fn(slot, x, z, q.hd, false);
        }
      });
    }
    // ---- spacing (Lee, 2026-11-11; bubble and pass-around 2026-12-30): no vehicle drives into or through another.
    //      Paths are worked out per group. Vehicles in different groups keep a SEP_BUBBLE gap; a mover whose path meets a
    //      stopped vehicle steers around it and the stopped vehicle stays put. separate() only clears a leftover hull overlap.
    //      Everything varies smoothly with the clock, so nothing jumps. Stateless: same time, same places.
    //      Wrecks and stopped vehicles don't move; a push into a building goes to the other vehicle.
    //      Soldiers are left out (cheap to overlap, many of them); ships only space against ships, so cargo can leave its ship.
    const SEP_PASSES = 4, SEP_CELL = 24, SEP_TURN = 1;   // SEP_MIN sits with FRONT_SPACING; SEP_TURN: leftover overlap correction
    let placedT = null, placedN = -1, placedList = null, placedMap = null;
    function sepAxes(A, B, gap) {              // A's and B's axes: per axis the centre offset c and the room D it needs; null if already clear
      const clear = gap === undefined ? SEP_MIN : gap;
      const ax = [];
      for (const P of [A, B]) for (let k = 0; k < 2; k++) {
        const nx = k ? Math.cos(P.hd) : Math.sin(P.hd), nz = k ? -Math.sin(P.hd) : Math.cos(P.hd);
        const r = Q => Q.L / 2 * Math.abs(Math.sin(Q.hd) * nx + Math.cos(Q.hd) * nz) + Q.W / 2 * Math.abs(Math.cos(Q.hd) * nx - Math.sin(Q.hd) * nz);
        const c = (B.x - A.x) * nx + (B.z - A.z) * nz, D = r(A) + r(B) + clear;
        if (Math.abs(c) >= D) return null;     // a separating axis with room to spare
        ax.push({ nx, nz, c, D });
      }
      return ax;
    }
    const groupGap = (A, B) => !A.ship && !B.ship && A.gid !== B.gid ? SEP_BUBBLE : SEP_MIN;
    function sepPush(ax, u) {                  // how far B must move along u to clear A on some axis
      let best = Infinity;
      for (const n of ax) { const k = u.x * n.nx + u.z * n.nz; if (Math.abs(k) < 1e-3) continue;
        best = Math.min(best, k > 0 ? (n.D - n.c) / k : (n.D + n.c) / -k); }
      return best;
    }
    function separate(V) {
      const live = V.filter(v => !v.foot), C = live.reduce((m, v) => Math.max(m, 2 * v.R + SEP_MIN), SEP_CELL);   // cells at least one pair wide (a RoRo is 150 m)
      for (let pass = 0; pass < SEP_PASSES; pass++) {
        const cells = new Map(), key = (c, r) => c * 100003 + r;
        for (const v of live) { const k = key(Math.floor(v.x / C), Math.floor(v.z / C)); const a = cells.get(k); if (a) a.push(v); else cells.set(k, [v]); }
        let moved = false;
        for (const [k, A0] of cells) {
          const c = Math.round(k / 100003), r = k - c * 100003;
          for (let dc = 0; dc <= 1; dc++) for (let dr = dc ? -1 : 0; dr <= 1; dr++) {   // each neighbouring pair of cells once
            const B0 = dc || dr ? cells.get(key(c + dc, r + dr)) : A0; if (!B0) continue;
            for (let a = 0; a < A0.length; a++) for (let b = B0 === A0 ? a + 1 : 0; b < B0.length; b++) {
              let A = A0[a], B = B0[b];
              if (A.ship !== B.ship || (A.struck && B.struck)) continue;
              const reach = A.R + B.R + SEP_MIN; if (Math.abs(B.x - A.x) > reach || Math.abs(B.z - A.z) > reach) continue;
              if (A.key > B.key) { const q = A; A = B; B = q; }   // fixed roles, whatever cells they fall in
              const ax = sepAxes(A, B); if (!ax) continue;
              // direction for B (A takes the opposite): A to B, plus a turn to B's own right that grows with the depth
              let deep = Infinity; for (const n of ax) deep = Math.min(deep, n.D - Math.abs(n.c));
              // (B's right by its own heading, so an overtake or a head-on pass goes round on a fixed side, never flipping as their centres pass)
              // (the A-to-B part fades as their centres meet, so it can't flip there either)
              const dx = B.x - A.x, dz = B.z - A.z, dL = Math.max(Math.hypot(dx, dz), (A.L + B.L) / 4), w = SEP_TURN * Math.min(1, deep / ((A.W + B.W) / 2));
              let mx = dx / dL + Math.cos(B.hd) * w, mz = dz / dL - Math.sin(B.hd) * w, mL = Math.hypot(mx, mz);
              if (mL < 1e-3) { mx = Math.cos(B.hd); mz = -Math.sin(B.hd); mL = 1; }
              const m = { x: mx / mL, z: mz / mL }, d = sepPush(ax, m);
              const s = { d: (isFinite(d) ? d : deep) + 0.05, nx: m.x, nz: m.z };   // a hair over, so a later push in the same pass rarely leaves it short
              let wa = A.fix > B.fix ? 0 : B.fix > A.fix ? 1 : A.fix && B.fix ? 0 : 0.5;   // a stopped vehicle stays put; if both are stopped, the higher key takes the correction
              if (wa > 0 && wa < 1 && !A.ship && CITY.ready) {   // don't shove one into a building: the other takes the push
                const inA = CITY.solidAt(A.x - s.nx * s.d / 2, A.z - s.nz * s.d / 2), inB = CITY.solidAt(B.x + s.nx * s.d / 2, B.z + s.nz * s.d / 2);
                if (inA && !inB) wa = 0; else if (inB && !inA) wa = 1;
              }
              A.x -= s.nx * s.d * wa; A.z -= s.nz * s.d * wa; B.x += s.nx * s.d * (1 - wa); B.z += s.nz * s.d * (1 - wa); moved = true;
            }
          }
        }
        if (!moved) break;
      }
    }
    // ---- yielding (Lee, 2026-11-11; bubble 2026-12-30): a vehicle whose next step would enter another moving vehicle's
    //      gap waits instead, and its own plan runs late by that much. Different groups use SEP_BUBBLE; one group keeps
    //      SEP_MIN, since its own column spacing is already wider. A stopped vehicle is not waited for: the mover steers
    //      around it in placeAll. Worked out by stepping the whole scenario on a fixed YLD_DT grid from T+0, one step at a
    //      time, kept as a per-vehicle table of how late it is (yld.D). A frame reads the table: the clock still decides
    //      everything (pause, 10x, scrubbing back), and the steps are only computed as the clock first reaches them, so
    //      normally a fraction of a step per frame. Route edits start the table again; a halt, resume or strike only
    //      throws away the steps after it. The one moving in is the one that waits; two waiting on each other: the higher
    //      key goes and the push below (separate) lets it squeeze by. After YLD_GIVEUP seconds behind something else that
    //      doesn't clear, it squeezes by the same way. Wrecks block nobody.
    const YLD_DT = 0.25, YLD_MUTUAL = 2, YLD_GIVEUP = 30;
    const yld = { k: 0, list: null, D: new Map(), W: new Map(), B: new Map(), posK: -1, pos: null, profs: [], halts: [], struck: new Map() };
    function rawPos(g, i, t) {                 // where vehicle i of g stands at time t by its own plan; null off the ground
      const st0 = startOf(g); if (g.carrier && (st0 === null || t < st0)) return null;
      const s0 = sAt(g, t); if (s0 === null) return null;
      return vehAt(g, i, vehS(g, i, t, s0));
    }
    const parked = (g, t) => { const s = sAt(g, t); return !!g.prof && s !== null && s >= g.prof.len; };   // its group has finished its route
    const ovl = (A, B, gap) => { const ax = sepAxes(A, B, gap); if (!ax) return 0; let d = Infinity; for (const n of ax) d = Math.min(d, n.D - Math.abs(n.c)); return d; };
    const poseAt = (g, i, t) => { const tv = t - yldDelay(skey(g, i), t); return rawPos(g, i, tv); };
    function yldCheck() {                      // what changed since the table was worked out, and from when it is now wrong
      let reset = groups.length !== yld.profs.length;
      for (let k = 0; k < groups.length && !reset; k++) if (groups[k].prof !== yld.profs[k]) reset = true;
      for (const [k, w] of yld.struck) if (struck.get(k) !== w) reset = true;   // a wreck cleared
      if (reset) {
        yld.profs = groups.map(g => g.prof); yld.k = 0; yld.list = null; yld.D.clear(); yld.W.clear(); yld.B.clear(); yld.posK = -1;
        yld.halts = groups.map(g => JSON.stringify(halts(g))); yld.struck = new Map(struck); return;
      }
      let from = Infinity;
      groups.forEach((g, k) => { const h = JSON.stringify(halts(g)); if (h !== yld.halts[k]) { yld.halts[k] = h; from = Math.min(from, simT()); } });
      for (const [k, w] of struck) if (!yld.struck.has(k)) { yld.struck.set(k, w); from = Math.min(from, w.t); }
      if (from < Infinity) { yld.k = Math.min(yld.k, Math.max(0, Math.floor(from / YLD_DT) - 1)); yld.posK = -1; }
    }
    function yldStep() {                       // step k -> k + 1
      const k = yld.k, t0 = k * YLD_DT, t1 = t0 + YLD_DT;
      if (!yld.list) {
        yld.list = [];
        for (const g of groups) vehicles(g).forEach((type, i) => { const T = VT[type]; if (T.foot) return;
          const key = skey(g, i); yld.list.push({ g, i, key, L: T.L, W: T.W, R: Math.hypot(T.L, T.W) / 2, ship: !!T.ship });
          yld.D.set(key, [0]); yld.W.set(key, [0]); yld.B.set(key, ['']); });
      }
      const L = yld.list, C = L.reduce((m, v) => Math.max(m, 2 * v.R + SEP_BUBBLE + 8), SEP_CELL), cell = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
      if (yld.posK !== k) {                    // where everyone stands at step k
        yld.pos = new Map();
        for (const v of L) { if (struckAt(v.g, v.i, t0)) continue; const tv = t0 - yld.D.get(v.key)[k], p = rawPos(v.g, v.i, tv);
          if (!p) continue;
          const n = rawPos(v.g, v.i, tv + YLD_DT), stopped = !n || Math.hypot(n.x - p.x, n.z - p.z) < 0.15;
          yld.pos.set(v.key, { x: p.x, z: p.z, hd: p.hd, L: v.L, W: v.W, R: v.R, ship: v.ship, key: v.key, gid: v.g.id, stopped }); }
      }
      const cells = new Map();
      for (const b of yld.pos.values()) { const c = cell(b.x, b.z), a = cells.get(c); if (a) a.push(b); else cells.set(c, [b]); }
      const next = new Map(), blockerNow = new Map();
      for (const v of L) {
        const D = yld.D.get(v.key), W = yld.W.get(v.key), Bk = yld.B.get(v.key), d = D[k], w = W[k], p = yld.pos.get(v.key);
        if (struckAt(v.g, v.i, t1)) { D[k + 1] = d; W[k + 1] = 0; Bk[k + 1] = ''; if (p) p.gone = true; continue; }   // a wreck: blocks nobody
        const q = rawPos(v.g, v.i, t1 - d);
        if (!q) { D[k + 1] = d; W[k + 1] = 0; Bk[k + 1] = ''; if (p) p.gone = true; continue; }
        const n1 = rawPos(v.g, v.i, t1 - d + YLD_DT), stopped = !n1 || Math.hypot(n1.x - q.x, n1.z - q.z) < 0.15;
        const cand = { x: q.x, z: q.z, hd: q.hd, L: v.L, W: v.W, R: v.R, ship: v.ship, key: v.key, gid: v.g.id, stopped };
        let by = '';
        if (p && !stopped) {
          const c0 = Math.floor(cand.x / C), r0 = Math.floor(cand.z / C);
          search: for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) for (const o of cells.get((c0 + dc) * 100003 + r0 + dr) || []) {
            if (o.key === v.key || o.gone || o.stopped || o.ship !== v.ship) continue;
            const gap = groupGap(cand, o), reach = o.R + v.R + gap; if (Math.abs(o.x - cand.x) > reach || Math.abs(o.z - cand.z) > reach) continue;
            const d0 = ovl(p, o, gap), dn = ovl(cand, o, gap);
            if (dn > 0 && dn + 1e-3 >= d0) { by = o.key; break search; }   // wait while the next step stays inside the gap, unless this step opens it
          }
        }
        let go = !by;
        if (by) {
          const theirs = blockerNow.has(by) ? blockerNow.get(by) : yld.B.get(by)[k];
          go = theirs === v.key ? v.key > by && w >= YLD_MUTUAL : w >= YLD_GIVEUP;
        }
        D[k + 1] = go ? d : d + YLD_DT; W[k + 1] = by ? w + YLD_DT : 0; Bk[k + 1] = go ? '' : by; blockerNow.set(v.key, Bk[k + 1]);
        const b = go ? cand : p; next.set(v.key, b);
        if (p && b !== p) { p.x = b.x; p.z = b.z; p.hd = b.hd; p.stopped = b.stopped; }   // moved: others this step see where it went (same cell or the next)
        else if (!p) { const c = cell(b.x, b.z), a = cells.get(c); if (a) a.push(b); else cells.set(c, [b]); }
      }
      for (const b of next.values()) delete b.gone;
      yld.pos = next; yld.posK = k + 1; yld.k = k + 1;
    }
    // Catching up a long way (a route edited late in a run, the clock jumped forward) is spread over frames, YLD_BUDGET ms
    // each; until it is done, vehicles past the worked-out steps keep the lateness they had there.
    const YLD_BUDGET = 6;
    let yldFrame = -1, yldUntil = 0;
    function yldCatchUp(K, all) {
      const now = performance.now();
      if (yldFrame !== tickN) { yldFrame = tickN; yldCheck(); yldUntil = now + YLD_BUDGET; }
      while (yld.k < K && (all || yld.k === 0 || performance.now() < yldUntil)) yldStep();
    }
    function yldDelay(key, t) {                // how late vehicle `key` is running at time t
      if (t <= 0) return 0;
      const K = t / YLD_DT, k0 = Math.floor(K);
      yldCatchUp(k0 + 1);
      const a = yld.D.get(key); if (!a) return 0;
      if (k0 >= yld.k) return a[yld.k] || 0;
      const d0 = a[k0] || 0, d1 = a[k0 + 1] === undefined ? d0 : a[k0 + 1];
      return d0 + (d1 - d0) * (K - k0);
    }
    function plannedAt(t) {                    // every vehicle on the ground at time t, on its own plan, before spacing
      const out = [];
      for (const g of groups) {
        const st0 = startOf(g); if (g.carrier && (st0 === null || t < st0)) continue;
        if (sAt(g, t) === null) continue;
        vehicles(g).forEach((type, i) => {
          const w = struckAt(g, i, t), tv = VT[type].foot ? t : t - yldDelay(skey(g, i), t), p = w || rawPos(g, i, tv); if (!p) return;
          const T = VT[type];
          let stopped = !!w;
          if (!stopped && !T.ship && !T.foot) {
            const n = poseAt(g, i, t + 0.35);
            stopped = !p || !n || Math.hypot(n.x - p.x, n.z - p.z) < 0.2;
          }
          out.push({ g, i, type, key: skey(g, i), gid: g.id, x: p.x, z: p.z, hd: p.hd, struck: !!w, stopped, L: T.L, W: T.W, R: Math.hypot(T.L, T.W) / 2, ship: !!T.ship, foot: !!T.foot,
            fix: w || stopped ? 1 : 0 });     // a wreck or a stopped vehicle stays put; movers steer around it
        });
      }
      return out;
    }
    function passAround(V) {                   // a mover steers until the hulls are SEP_PASS clear of a stopped vehicle, or of a lower-key mover it is still passing
      const land = V.filter(v => !v.foot && !v.ship && !v.struck);
      const movers = land.filter(v => !v.stopped);
      if (!movers.length || land.length < 2) return;
      const reachMax = land.reduce((m, v) => Math.max(m, v.R), 0) * 2 + SEP_PASS;
      const C = Math.max(SEP_CELL, reachMax), key = (c, r) => c * 100003 + r, span = Math.ceil(reachMax / C);
      const blocked = (x, z) => CITY.ready && CITY.solidAt(x, z);
      for (let pass = 0; pass < 3; pass++) {
        const cells = new Map();
        for (const S of land) { const k = key(Math.floor(S.x / C), Math.floor(S.z / C)), a = cells.get(k); if (a) a.push(S); else cells.set(k, [S]); }
        for (const M of movers) {
          const rx = Math.cos(M.hd), rz = -Math.sin(M.hd);
          let best = null;
          const c0 = Math.floor(M.x / C), r0 = Math.floor(M.z / C);
          for (let dc = -span; dc <= span; dc++) for (let dr = -span; dr <= span; dr++) for (const S of cells.get(key(c0 + dc, r0 + dr)) || []) {
            if (S.key === M.key || (!S.stopped && S.key > M.key)) continue;
            const reach = M.R + S.R + SEP_PASS; if (Math.abs(M.x - S.x) > reach || Math.abs(M.z - S.z) > reach) continue;
            const ax = sepAxes(S, M, SEP_PASS); if (!ax) continue;   // already clear; c runs from the other vehicle to the mover
            const dx = M.x - S.x, dz = M.z - S.z, side = dx * rx + dz * rz;
            const dir = Math.abs(side) > 0.4 ? Math.sign(side) : 1;   // stay on the side already taken, else pass on the right
            const tryDir = d => {
              const u = { x: rx * d, z: rz * d }, dist = sepPush(ax, u);
              if (!isFinite(dist) || dist > reach) return null;
              const go = dist + 0.05;
              return { dist: go, nx: M.x + u.x * go, nz: M.z + u.z * go };
            };
            let pick = tryDir(dir), alt = tryDir(-dir);
            if (pick && alt && alt.dist + 0.05 < pick.dist) { const q = pick; pick = alt; alt = q; }
            if (!pick) pick = alt;
            if (pick && blocked(pick.nx, pick.nz)) pick = alt && alt !== pick && !blocked(alt.nx, alt.nz) ? alt : null;
            if (!pick) continue;
            if (!best || pick.dist > best.dist) best = pick;
          }
          if (!best) continue;
          M.x = best.nx; M.z = best.nz;
        }
      }
    }
    function settleStopped(V) {                // a vehicle that stops beside another keeps SEP_PASS; the lower key does not move
      const still = V.filter(v => !v.foot && !v.ship && v.stopped && !v.struck).sort((a, b) => a.key < b.key ? -1 : 1);
      for (let pass = 0; pass < 4; pass++) for (let i = 0; i < still.length; i++) for (let j = i + 1; j < still.length; j++) {
        const A = still[i], B = still[j];
        const reach = A.R + B.R + SEP_PASS; if (Math.abs(B.x - A.x) > reach || Math.abs(B.z - A.z) > reach) continue;
        const ax = sepAxes(A, B, SEP_PASS); if (!ax) continue;
        const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz) || 1;
        let ux = dx / d, uz = dz / d, dist = sepPush(ax, { x: ux, z: uz });
        if (!isFinite(dist)) { ux = Math.cos(B.hd); uz = -Math.sin(B.hd); dist = sepPush(ax, { x: ux, z: uz }); }
        if (!isFinite(dist)) continue;
        const go = dist + 0.05, nx = B.x + ux * go, nz = B.z + uz * go;
        if (CITY.ready && CITY.solidAt(nx, nz)) continue;
        B.x = nx; B.z = nz;
      }
    }
    function placeAll(t) {                     // every vehicle on the ground at time t, spaced; cached for the frame
      if (placedT === t && placedN === tickN) return placedList;
      const out = plannedAt(t), map = new Map();
      passAround(out);
      const later = plannedAt(t + 0.2); passAround(later);
      const ahead = new Map(later.map(v => [v.key, v]));
      for (const v of out) {
        const n = ahead.get(v.key);
        if (n && !v.stopped && !v.struck && !v.foot) {
          const dx = n.x - v.x, dz = n.z - v.z;
          if (dx * dx + dz * dz > 0.04) v.hd = Math.atan2(dx, dz);
        }
        map.set(v.key, v);
      }
      passAround(out);                         // heading changed with the steered path; clear the hulls again
      settleStopped(out);                      // two stopped vehicles keep SEP_PASS; the lower key stays put
      separate(out);
      placedT = t; placedN = tickN; placedList = out; placedMap = map;
      return out;
    }
    function vehiclesAt(t) {                   // every vehicle on the ground at time t (not aboard a ship), struck ones where they stopped
      const out = placeAll(t).map(v => ({ g: v.g, i: v.i, type: v.type, key: v.key, x: v.x, z: v.z, hd: v.hd, struck: v.struck }));
      for (const g of groups) {
        const st0 = startOf(g); if (g.carrier && (st0 === null || t < st0)) continue;
        const s0 = sAt(g, t); if (s0 === null) continue;
        eachDismount(g, t, (i, x, z, hd, down) => out.push({ g, i, type: 'inf', key: skey(g, i), x, z, hd, struck: down }));
      }
      return out;
    }
    const fxRoot = new THREE.Group(); fxRoot.name = 'world effects'; scene.add(fxRoot);   // world effects: seen whatever the Enemy switch says
    const puffTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    const flameTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
      const gr = x.createRadialGradient(32, 92, 2, 32, 80, 60); gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,.95)'); gr.addColorStop(0.6, 'rgba(255,110,20,.6)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
      x.fillStyle = gr; x.beginPath(); x.moveTo(32, 2); x.bezierCurveTo(62, 60, 62, 124, 32, 124); x.bezierCurveTo(2, 124, 2, 60, 32, 2); x.fill(); return new THREE.CanvasTexture(c); })();
    // Smoke drifts WSW on the trade winds (from about 070); placeholder, one wind for every fire.
    const WIND_FROM = 70, WIND = { x: -Math.sin(WIND_FROM * Math.PI / 180), z: Math.cos(WIND_FROM * Math.PI / 180) };   // local x = east, z = south
    const PUFFS = 14, PUFF_LIFE = 50, BURN_FULL = 180;   // a puff rises ~50 s; the fire is full for 3 min, then settles to 60 %
    function makeFx(type, dims) {               // dims: { W, H } for a non-OPFOR vehicle (civilians)
      const T = dims || VT[type], big = type === 'fuel' ? 1.8 : 1, g = new THREE.Group();
      const flames = [0xff8a30, 0xffcf70].map((c, k) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.renderOrder = 6; g.add(s); return s; });
      const puffs = []; for (let k = 0; k < PUFFS; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x111010, transparent: true, depthWrite: false })); s.renderOrder = 5; g.add(s); puffs.push(s); }
      fxRoot.add(g); return { g, flames, puffs, big, T };
    }
    function dropFx(w) { if (!w.fx) return; fxRoot.remove(w.fx.g); for (const o of w.fx.g.children) o.material.dispose(); w.fx = null; }
    function strike(g, i, t, cause) {
      const k = skey(g, i); if (struck.has(k)) return false;
      const v = vehiclesAt(t).find(o => o.key === k); if (!v) return false;
      const w = { t, x: v.x, z: v.z, hd: v.hd, cause, type: v.type }; w.fx = VT[v.type].foot ? null : makeFx(v.type); struck.set(k, w); return true;   // soldiers fall; they don't burn
    }
    const otherWrecks = new Map();             // civilian wrecks: key -> { t, x, z, fx, hidden }
    const burn = {
      add(key, x, z, t, dims) { if (otherWrecks.has(key)) return; otherWrecks.set(key, { t, x, z, fx: makeFx('civ', dims) }); },
      hide(key, on) { const w = otherWrecks.get(key); if (w) w.hidden = on; },
      clear() { for (const [, w] of otherWrecks) dropFx(w); otherWrecks.clear(); }
    };
    function animFx(t) {
      for (const [, w] of [...struck, ...otherWrecks]) {
        const f = w.fx; if (!f) continue;
        if (w.hidden) { f.g.visible = false; continue; }
        const a = t - w.t; f.g.visible = a >= 0; if (a < 0) continue;
        const wet = waterAt(w.x, w.z), top = (wet ? waterY(w.x, w.z) : heightAt(w.x, w.z) * ex) + f.T.H * (wet && f.T.amph ? 0.4 : 1);
        const ph = (w.x * 0.37 + w.z * 0.11) % 6.28, burn = (a < BURN_FULL ? 1 : 0.6) * Math.min(1, 0.4 + a / 3) * f.big;
        f.flames.forEach((s, k) => {
          const fl = 0.85 + 0.12 * Math.sin(t * 11 + ph + k * 2) + 0.08 * Math.sin(t * 27 + ph * 3 + k);
          const wdt = f.T.W * (k ? 1.2 : 2.0) * burn * fl, hgt = wdt * (k ? 1.7 : 1.5) * (0.9 + 0.1 * Math.sin(t * 7 + k + ph));
          s.scale.set(wdt, hgt, 1); s.position.set(w.x + (k ? 0.6 : -0.4), top + hgt * 0.4 - 0.8, w.z); s.material.opacity = k ? 0.9 : 0.85;
        });
        f.puffs.forEach((s, k) => {
          const age = ((a + k * PUFF_LIFE / PUFFS) % PUFF_LIFE);
          const born = a >= age; s.visible = born; if (!born) return;          // the column builds up after the hit, not all at once
          const u = age / PUFF_LIFE, rise = age * 2.8, drift = rise * 0.55 + age * 1.2;
          const sz = (f.T.W * 2 + 46 * Math.sqrt(u)) * f.big * (a < BURN_FULL ? 1 : 0.8);
          s.scale.set(sz, sz, 1); s.position.set(w.x + WIND.x * drift, top + 1 + rise + sz * 0.25, w.z + WIND.z * drift);
          s.material.opacity = Math.min(1, age / 1.5) * Math.pow(1 - u, 0.9);
          s.material.color.setRGB(0.07 + 0.30 * u, 0.065 + 0.29 * u, 0.06 + 0.28 * u);   // black at the fire, greying as it thins
        });
      }
    }
    function roadLift(m, x, z) {              // on a road the vehicle rides on the drawn surface; looked up again only after moving 2 m
      const u = m.userData; if (!ROADNET) return 0;
      if (u.rlx === undefined || Math.abs(x - u.rlx) + Math.abs(z - u.rlz) > 2) { u.rlx = x; u.rlz = z; u.rl = ROADNET.liftAt(x, z); }
      return u.rl;
    }
    function charred(m, on) {                  // dark, burnt-out look on a struck vehicle's own copy of its materials
      if (!!m.userData.charred === on) return; m.userData.charred = on;
      m.traverse(o => { if (!o.isMesh) return;
        if (on) { o.userData.mat = o.material; o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(x => { const c = x.clone(); if (c.color) c.color.multiplyScalar(0.18); return c; }); if (o.material.length === 1) o.material = o.material[0]; }
        else if (o.userData.mat) { for (const c of [].concat(o.material)) c.dispose(); o.material = o.userData.mat; delete o.userData.mat; } });
    }
    function pruneStruck() {                   // a deleted group or a shortened column drops its wrecks
      for (const [k, w] of struck) { const [gid, i] = k.split(':').map(Number), g = groups.find(o => o.id === gid);
        if (!g || slotType(g, i) !== w.type) { dropFx(w); struck.delete(k); } }
    }
    const struckCount = g => vehicles(g).filter((_, i) => struckAt(g, i, simT())).length;

    // ident (Lee, 2026-11-07): the group's diamond blinks inside a pulsing gold ring, like the UAS IDENT but the map stays put.
    //      Real clock, so it works while paused. Aboard cargo flashes its carrier.
    const identTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      x.lineWidth = 14; x.strokeStyle = 'rgba(10,14,10,.7)'; x.beginPath(); x.arc(64, 64, 52, 0, 2 * Math.PI); x.stroke();
      x.lineWidth = 7; x.strokeStyle = '#ffd25a'; x.stroke(); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; })();
    const idents = new Map();                  // group id -> { t0, ring }
    function identGroup(g) {
      let o = idents.get(g.id);
      if (!o) { const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: identTex, depthTest: false, transparent: true, sizeAttenuation: false })); ring.renderOrder = 21; root.add(ring); idents.set(g.id, o = { ring }); }
      o.t0 = performance.now();
    }
    function identTick() {
      const now = performance.now();
      for (const [gid, o] of idents) {
        const g = groups.find(x => x.id === gid), u = (now - o.t0) / 1800;
        const syms = [g && view.g.get(gid), g && g.carrier && view.g.get(g.carrier)].filter(Boolean).map(v => v.sym);
        if (!g || u >= 1) { root.remove(o.ring); o.ring.material.dispose(); idents.delete(gid); for (const s of syms) s.material.opacity = 1; continue; }
        const at = syms.find(s => s.visible), k = (u * 3) % 1, sz = 0.025 + 0.09 * k;   // three pulses, each growing and fading
        o.ring.visible = !!at && !obs;
        if (!at) continue;
        o.ring.position.copy(at.position); o.ring.scale.set(sz, sz, 1); o.ring.material.opacity = 1 - k;
        at.material.opacity = k < 0.5 ? 1 : 0.25;  // the diamond blinks with each pulse
      }
    }
    function rebuildViews() {
      for (const g of groups) for (const u of g.units) { needModel(u.type); if (VT[u.type].dismount) needModel('inf'); }
      for (const [, v] of view.g) {
        for (const m of v.meshes) { charred(m, false); root.remove(m); }
        root.remove(v.sym); v.sym.material.dispose(); v.label.remove();
      }
      view.g.clear();
      for (const g of groups) {
        const meshes = vehicles(g).map(t => { const m = makeVeh(t); m.visible = false; root.add(m); return m; });
        const sym = new THREE.Sprite(new THREE.SpriteMaterial({ map: diamondTex, depthTest: false, transparent: true, sizeAttenuation: false }));
        sym.scale.set(0.028, 0.028, 1); sym.renderOrder = 20; sym.visible = false; root.add(sym);
        const label = document.createElement('div'); label.className = 'tag rt oplab'; label.textContent = g.name; labelLayer.appendChild(label);
        view.g.set(g.id, { meshes, sym, label });
      }
    }
    function drape(pts, lift) {
      const out = [];
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 25));
        for (let j = (k === 1 ? 0 : 1); j <= n; j++) { const x = a.x + (b.x - a.x) * j / n, z = a.z + (b.z - a.z) * j / n; out.push(new THREE.Vector3(x, heightAt(x, z) * ex + lift, z)); }
      }
      return out;
    }
    const ringTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d');
      x.strokeStyle = '#d6b25a'; x.lineWidth = 6; x.beginPath(); x.arc(24, 24, 17, 0, Math.PI * 2); x.stroke();
      x.fillStyle = '#d6b25a'; x.fillRect(19, 15, 4, 18); x.fillRect(26, 15, 4, 18); return new THREE.CanvasTexture(c); })();
    let holdTags = [];
    let routeView = 'dim';                     // while a group is selected: 'all', 'dim' (others faint) or 'only' (its family alone)
    function focusSet(g) {                     // the selected group plus everything its route depends on or feeds
      const S = new Set(), root = familyRoot(g);
      for (const o of groups) if (familyRoot(o) === root) S.add(o);   // parent chain and every branch
      for (const o of [...S]) {
        const c = carrierOf(o); if (c) S.add(c);                       // the ship it rides
        for (const k of groups) if (k.carrier === o.id) S.add(k);      // cargo it carries
        if (o.join) { const t = groups.find(x => x.id === o.join.group); if (t) S.add(t); }   // the route it joins
        for (const k of groups) if (k.join && k.join.group === o.id) S.add(k);              // routes that join it
      }
      return S;
    }
    function rebuildLines() {
      for (const o of [...lines.children]) { if (o.isLine2) dropFat(o); else if (o.material) o.material.dispose(); }
      for (const o of handles.children) if (o.material) o.material.dispose();
      lines.clear(); handles.clear(); for (const h of holdTags) h.el.remove(); holdTags = [];
      const foc = sel && routeView !== 'all' ? focusSet(sel) : null;
      for (const g of groups) {
        if (g.route.length < 2) continue;
        if (foc && !foc.has(g)) {              // not part of the work in hand: faint thin line, or nothing
          if (routeView === 'only') continue;
          const f = fatLine(drape(routePath(g, g.route).pts, 4), fatMat(0xff6a55, 2, { dashed: true, dashSize: 60, gapSize: 40, opacity: 0.55 }));
          f.renderOrder = 13; lines.add(f); continue;
        }
        const on = sel && sel.id === g.id;
        g.route.forEach((p, k) => {
          if (!(+p.hold > 0) || k === g.route.length - 1) return;
          const l = toLocal(p.e, p.n), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, depthTest: false, transparent: true, sizeAttenuation: false }));
          s.scale.set(0.022, 0.022, 1); s.position.set(l.x, heightAt(l.x, l.z) * ex + 8, l.z); s.renderOrder = 22; lines.add(s);
          const el = document.createElement('div'); el.className = 'tag holdtag'; el.textContent = 'Hold ' + fmt(p.hold).slice(2); labelLayer.appendChild(el);
          holdTags.push({ el, pos: s.position });
        });
        const rp = routePath(g, g.route), pts = drape(rp.pts, 4);
        for (const l of rp.legs) for (const c of l.cross) {           // a straight piece through a building: solid amber over the dashes
          const x = fatLine(drape([{ x: c.x0, z: c.z0 }, { x: c.x1, z: c.z1 }], 6), fatMat(0xffb020, on ? 6 : 5, { opacity: 1 })); x.renderOrder = 16; lines.add(x);
        }
        const l = fatLine(pts, fatMat(on ? 0xd6b25a : 0xff6a55, on ? 4 : 3, { dashed: true, dashSize: 60, gapSize: 40, opacity: on ? 1 : 0.9 }));
        l.renderOrder = 15; lines.add(l);
        if (g.prof && g.prof.line) for (const run of g.prof.line) {     // fronts as solid bars; the selected group's own vehicle paths faintly
          for (const f of run.fronts) { const b = fatLine(drape([{ x: f.c.x - f.d.x * f.h, z: f.c.z - f.d.z * f.h }, { x: f.c.x + f.d.x * f.h, z: f.c.z + f.d.z * f.h }], 5), fatMat(on ? 0xd6b25a : 0xff6a55, on ? 4 : 3, { opacity: 1 })); b.renderOrder = 15; lines.add(b); }
          if (on) for (const vp of run.paths) for (const pl of vp) { const o = fatLine(drape(pl.pts, 3), pl.blocked ? fatMat(0xffb020, 2.5, { opacity: 1 }) : fatMat(0xd6b25a, 1.5, { opacity: 0.45 })); o.renderOrder = 14; lines.add(o); }
        }
      }
      if (sel && editing) {
        if (joinPick) {
          for (const o of groups) if (canJoin(sel, o)) o.route.forEach((q, i) => { if (i > 0 || !o.parent) addHandle(toLocal(q.e, q.n), hTexJoin, { gid: o.id, i, join: true }); });
        } else {
          for (const o of groups) if (o !== sel && inFamily(o, sel)) o.route.forEach((q, i) => addHandle(toLocal(q.e, q.n), hTexFam, { gid: o.id, i, fam: true }));
          const pts = sel.route.map(p => toLocal(p.e, p.n));
          pts.forEach((p, i) => addHandle(p, i === selPt ? hTexSel : hTexPt, { gid: sel.id, i }));
          if (sel.prof && sel.prof.line) for (const run of sel.prof.line) for (const f of run.fronts) if (f.k < sel.route.length)
            for (const side of [1, -1]) addHandle({ x: f.c.x + f.d.x * f.h * side, z: f.c.z + f.d.z * f.h * side }, hTexPt, { gid: sel.id, i: f.k, bar: side });
          const rp = routePath(sel, sel.route);
          rp.legs.forEach((l, i) => addHandle(halfway(l.pts), hTexMid, { i, mid: true }));   // on the driven path, not the chord
        }
      }
    }
    function halfway(P) {                      // the point half way along a polyline
      let L = 0; for (let k = 1; k < P.length; k++) L += Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z);
      let h = L / 2; for (let k = 1; k < P.length; k++) { const d = Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z);
        if (d >= h) { const f = h / (d || 1); return { x: P[k - 1].x + (P[k].x - P[k - 1].x) * f, z: P[k - 1].z + (P[k].z - P[k - 1].z) * f }; } h -= d; }
      return P[P.length - 1];
    }
    function addHandle(p, tex, data) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
      const k = data.mid ? 0.011 : data.fam || data.bar ? 0.013 : 0.016; s.scale.set(k, k, 1);
      s.position.set(p.x, heightAt(p.x, p.z) * ex + 6, p.z); s.renderOrder = 25; s.userData = data; handles.add(s);
    }
    const refsAt = (g, i) => groups.filter(o => (o.parent === g.id && o.splitAt === i) || (o.join && o.join.group === g.id && o.join.at === i));
    function shiftRefs(g, from, delta) {
      for (const o of groups) { if (o.parent === g.id && o.splitAt >= from) o.splitAt += delta; if (o.join && o.join.group === g.id && o.join.at >= from) o.join.at += delta; }
    }
    const familyRoot = g => { let r = g, d = 0; while (r.parent && d++ < 8) { const p = parentOf(r); if (!p) break; r = p; } return r; };
    const inFamily = (a, b) => familyRoot(a) === familyRoot(b);
    function joinsThrough(o, g, d = 0) { if (o === g) return true; if (!o.join || d > 8) return false; const n = groups.find(x => x.id === o.join.group); return !!n && joinsThrough(n, g, d + 1); }
    const canJoin = (g, o) => o !== g && o.route.length >= 2 && isShip(o) === isShip(g) && !joinsThrough(o, g) && !(o.parent === g.id);
    let joinPick = false;
    function syncBranches() {
      for (const g of groups) if (g.join) {
        const tg = groups.find(o => o.id === g.join.group), q = tg && tg.route[g.join.at];
        if (!q || g.route.length < 1) { delete g.join; continue; }
        const last = g.route.length - 1;
        g.route[last] = Object.assign({}, g.route[last], { e: q.e, n: q.n });   // keeps the point's hold and formation
      }
      for (const g of groups) if (g.carrier) {   // cargo starts at its ship's landing place and follows it, unless its first point was dragged away
        const c = carrierOf(g); if (!c) continue;
        const R = fullRoute(c), last = R[R.length - 1], f = g.route[0];
        if (g.offShip === undefined) {           // saved before cargo had a ship: a start away from the landing point was placed by hand
          g.offShip = groups.filter(o => o.carrier === c.id).indexOf(g);
          if (f && (!last || Math.hypot(f.e - last.e, f.n - last.n) > 1)) f.moved = true;
        }
        if (!last || (f && f.moved) || (g.join && g.route.length === 1)) continue;
        buildFam(c); const at = offPoint(g, c);
        if (f) g.route[0] = Object.assign({}, f, at); else g.route.push(at);
      }
      queueRamps();
      for (const g of groups) if (g.parent) {
        const p = parentOf(g), q = p && p.route[g.splitAt];
        if (!q) { detach(g); continue; }
        const first = Object.assign({}, g.route[0], { e: q.e, n: q.n });
        if (g.route.length) g.route[0] = first; else g.route.push(first);
        g._rides = !isShip(p) && g.splitAt > 0 && formAt(p.route, g.splitAt - 1) === 'line' && formAt(p.route, g.splitAt) === 'line';
        if (g._rides) { first.form = 'line'; first.ridesLine = true; }      // split from a front: it leaves in line. Set here, so it follows the parent's formation
        else if (first.ridesLine) { delete first.form; delete first.ridesLine; }
      }
      for (const g of groups) if (!g.parent) g._rides = false;
      for (const g of groups) if (!g._rides) buildFam(g);
    }
    function detach(b) { const st = b.parent ? startOf(b) : b.start; b.parent = null; delete b.splitAt; b.start = st === null || !isFinite(st) ? 0 : Math.round(st); }
    let note = '';
    function refresh() { syncBranches(); for (const g of groups) profile(g); pruneStruck(); rebuildViews(); rebuildLines(); renderList(); renderEditor(); save(); }
    // room: the host sends its groups plus their halts (halts are not in a scenario file); a student replaces its own with them.
    //      Movement is then worked out here from the clock, exactly as on the host.
    const netState = () => ({ snap: snapshot(), halts: groups.map(g => [g.id, g.halts || []]) });
    function applyNet(o) {
      const s = JSON.parse(JSON.stringify(o.snap)), h = new Map(o.halts);
      sel = null; editing = false; groups = s.groups; nextId = s.nextId || groups.length + 1;
      for (const g of groups) if (h.get(g.id) && h.get(g.id).length) g.halts = h.get(g.id);
      refresh();
    }

    // ---- per-frame placement
    const pv = new THREE.Vector3();
    function status(g) {
      const n = struckCount(g), all = vehicles(g).length;
      if (n && n === all) return 'All ' + all + ' struck';
      return statusMove(g) + (n ? ' · ' + n + ' of ' + all + ' struck' : '');
    }
    function statusMove(g) {
      if (g.parent) {
        const p = parentOf(g), st0 = startOf(g);
        if (st0 === null) return p && p.prof ? 'Never reaches point ' + (g.splitAt + 1) : 'Waiting for main route';
        if (simT() < st0) return 'With ' + p.name + ' until point ' + (g.splitAt + 1);
      }
      if (!g.prof) return 'No route';
      const st = startOf(g), t = simT();
      if (st === null) return 'Waiting for carrier route';
      const c = carrierOf(g);
      if (c && t < st) return (t < st - (g._qoff || 0) ? 'Aboard ' + c.name : 'In queue') + ' · off ' + fmt(st);
      if (c && g.prof.delay) { const n = ownCount(g), off = offloadOf(c), k = off > 0 ? Math.min(n, Math.floor((t - st) / off) + 1) : n;
        if (k < n) return 'Unloading ' + k + ' of ' + n + ' off'; }
      if (isHalted(g)) return 'Halted by instructor';
      if (!g.parent && (t < st || (t === st && t === 0))) return 'Starts ' + fmt(st);
      const s = sAt(g, t), e = moveTime(g, t);
      if (s >= g.prof.len) return 'At end of route';
      const stop = g.prof.stops.find(o => e >= o.t0 && e < o.t1);
      if (stop) return 'Holding at point ' + (stop.k + 1) + ' until ' + fmt(realTimeAt(g, stop.t1));
      return 'Moving ' + (s / 1000).toFixed(1) + ' / ' + (g.prof.len / 1000).toFixed(1) + ' km';
    }
    function tick() {
      const t = simT();
      foot.begin(); pips.begin(); placeAll(t);
      for (const g of groups) {
        const v = view.g.get(g.id); if (!v) continue;
        const cargo = !!g.carrier, st0 = startOf(g), aboard = cargo && (st0 === null || t < st0);
        const s0 = aboard ? null : sAt(g, t);
        let leadPos = null, anyPos = null;
        v.meshes.forEach((m, i) => {
          if (s0 === null) { m.visible = false; return; }
          const w = struckAt(g, i, t), p = placedMap.get(skey(g, i));       // placed and spaced by placeAll
          if (!p) { m.visible = false; return; }                             // aboard, or no route to stand on
          const T = VT[m.userData.t];
          charred(m, !!w);
          const wet = m.userData.wet = waterAt(p.x, p.z), ground = wet ? waterY(p.x, p.z) : (heightAt(p.x, p.z) + roadLift(m, p.x, p.z)) * ex;
          const draft = T.draft || (wet && T.amph ? T.H * 0.6 : 0);          // swimming IFVs ride low, about 1 m showing
          m.position.set(p.x, ground + T.H / 2 - draft, p.z); m.rotation.y = p.hd; m.visible = true;
          if (T.foot) foot.add(p.x, ground, p.z, p.hd, !!w);
          const px = T.foot ? PIP_FOOT : PIP_VEH; pips.add(p.x, m.position.y, p.z, w ? -px : px);
          if (!leadPos && !w && (!g.parent || s0 >= 0)) leadPos = m.position;   // the symbol rides the first vehicle still running
          if (!anyPos && (!g.parent || s0 >= 0)) anyPos = m.position;
        });
        if (s0 !== null) eachDismount(g, t, (i, x, z, hd, down) => { const y = waterAt(x, z) ? 0 : heightAt(x, z) * ex; foot.add(x, y, z, hd, down); pips.add(x, y + 1, z, down ? -PIP_FOOT : PIP_FOOT); });
        if (!leadPos) leadPos = anyPos;          // all struck: the symbol stays on the wrecks
        const showSym = !!leadPos && !obs && showEnemy && showSyms;
        v.sym.visible = showSym;
        if (showSym) v.sym.position.set(leadPos.x, leadPos.y + 30, leadPos.z);
      }
      foot.end(); pips.end(!obs && showEnemy && showSyms); identTick(); updateWakes(t); animFx(t);
      root.visible = showEnemy || (STUDENT && !!obs); lines.visible = !obs && showRoutes; handles.visible = !obs && showRoutes;
      if (++tickN % 15 === 0) updateStatuses();
    }
    // Screen names, after the camera has moved for this frame. Projecting them inside tick() left them
    // one frame behind the diamonds, so the names jittered while the god's-eye view panned or orbited.
    function placeLabels() {
      const w = canvas.clientWidth, h = canvas.clientHeight, names = !labelHidden();
      for (const g of groups) {
        const v = view.g.get(g.id); if (!v) continue;
        let show = names && v.sym.visible;
        if (show) { pv.copy(v.sym.position).project(camera); show = pv.z < 1 && Math.abs(pv.x) < 1.1 && Math.abs(pv.y) < 1.1;
          if (show) pinTag(v.label, (pv.x + 1) / 2 * w, (1 - pv.y) / 2 * h); }
        v.label.style.display = show ? '' : 'none';
      }
      const hideHolds = !names || obs || !showRoutes;
      for (const ht of holdTags) {
        let show = !hideHolds;
        if (show) { pv.copy(ht.pos).project(camera); show = pv.z < 1 && Math.abs(pv.x) < 1.1 && Math.abs(pv.y) < 1.1;
          if (show) pinTag(ht.el, (pv.x + 1) / 2 * w, (1 - pv.y) / 2 * h); }
        ht.el.style.display = show ? '' : 'none';
      }
    }
    let tickN = 0;
    const labelHidden = () => document.getElementById('tg-labels').getAttribute('aria-pressed') !== 'true';

    // ---- route editing on the map: click to add, drag a square to move, drag a faint square to insert,
    //      Delete removes the selected point, Enter or Done finishes
    let drag = null, downAt = null, dragged = false;
    function hitHandle(e) {
      const r = canvas.getBoundingClientRect(); let best = null, bd = 11;
      for (const s of handles.children) {
        pv.copy(s.position).project(camera); if (pv.z > 1) continue;
        const x = (pv.x + 1) / 2 * r.width + r.left, y = (1 - pv.y) / 2 * r.height + r.top, d = Math.hypot(x - e.clientX, y - e.clientY);
        const own = s.userData.gid === (sel && sel.id) && !s.userData.mid;     // own points win over family points and midpoints
        if (d < bd || (best && (best.mid || best.fam) && own && d < 11)) { bd = d; best = s.userData; }
      }
      return best;
    }
    const toEN = p => ({ e: Math.round(CE + p.x), n: Math.round(CN - p.z) });
    addEventListener('pointerdown', e => {
      if (!editing || !sel || !showRoutes || e.target !== canvas || e.button !== 0) return;   // routes hidden: no moving or adding points you can't see
      downAt = { x: e.clientX, y: e.clientY }; dragged = false;
      const h = hitHandle(e);
      if (joinPick) { if (h && h.join) { e.stopPropagation(); e.preventDefault(); doJoin(sel, groups.find(o => o.id === h.gid), h.i); downAt = null; } return; }
      if (!h) return;
      e.stopPropagation(); e.preventDefault(); controls.enabled = false;
      if (h.mid) { drag = { mid: h.i }; return; }
      if (h.bar) { drag = { bar: h.bar, i: h.i }; selPt = h.i; rebuildLines(); renderEditor(); return; }
      if (h.gid !== sel.id) { sel = groups.find(o => o.id === h.gid); renderList(); }
      drag = { i: h.i }; selPt = h.i; rebuildLines(); renderEditor();
    }, true);
    addEventListener('pointermove', e => {
      if (drag === null) return;
      const p = pick(e.clientX, e.clientY); if (!p) return;
      if (drag.bar) {                          // a front's end: sets its frontage and angle, the point stays put
        const q = sel.route[drag.i], c = toLocal(q.e, q.n), dx = (p.x - c.x) * drag.bar, dz = (p.z - c.z) * drag.bar;
        q.w = Math.max(10, Math.round(2 * Math.hypot(dx, dz))); q.ang = Math.atan2(dx, dz); dragged = true; profile(sel, true); rebuildLines(); return;
      }
      if (drag.mid !== undefined) { sel.route.splice(drag.mid + 1, 0, toEN(p)); shiftRefs(sel, drag.mid + 1, 1); drag = { i: drag.mid + 1 }; selPt = drag.i; }
      if (sel.parent && drag.i === 0) return;              // a branch starts where its parent splits
      if (sel.join && drag.i === sel.route.length - 1) return;   // and ends where it rejoins
      const handMoved = sel.carrier && drag.i === 0;   // cargo's start stays with its ship until it is really dragged, not on a click's jitter
      if (handMoved && !sel.route[0].moved && downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) <= 5) return;
      sel.route[drag.i] = Object.assign({}, sel.route[drag.i], toEN(p), handMoved ? { moved: true } : null); dragged = true; profile(sel, true); rebuildLines();
    }, true);
    addEventListener('pointerup', e => {
      if (drag !== null) { drag = null; controls.enabled = !obs; refresh(); downAt = null; return; }
      if (!editing || !sel || e.target !== canvas || !downAt) return;
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y); downAt = null;
      if (moved > 5) return;
      const p = pick(e.clientX, e.clientY); if (!p) return;
      if (joinPick) return;
      if (sel.join) { sel.route.splice(sel.route.length - 1, 0, toEN(p)); selPt = sel.route.length - 2; }   // new points go before the rejoin
      else {
        const pt = toEN(p); if (!sel.route.length && !isShip(sel) && startsAbreast(sel)) pt.form = 'line';   // a new land group starts in line
        sel.route.push(pt); selPt = sel.route.length - 1;
      }
      refresh();
    }, true);
    canvas.addEventListener('dblclick', () => { if (editing) setEditing(false); });
    addEventListener('keydown', e => {
      if (!editing || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (joinPick && e.key === 'Escape') { joinPick = false; rebuildLines(); renderEditor(); e.preventDefault(); return; }
      if (e.key === 'Enter' || e.key === 'Escape') { setEditing(false); e.preventDefault(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && sel.route.length) { e.preventDefault(); deletePoint(); }
    });
    function deletePoint() {                   // the selected (white) point, or the last one if none is selected
      const i = selPt >= 0 && selPt < sel.route.length ? selPt : sel.route.length - 1;
      if (sel.parent && i === 0) {             // nothing drawn on this branch yet: Delete simply backs out of the split
        if (sel.route.length === 1) return undoSplit(sel);
        note = 'That point is the split from ' + parentOf(sel).name + '. Press Undo split to take the branch back.'; renderEditor(); return;
      }
      if (sel.join && i === sel.route.length - 1) { note = 'That point is where it rejoins; press Unjoin first.'; renderEditor(); return; }
      const used = refsAt(sel, i), isUndrawn = o => o.parent === sel.id && o.splitAt === i && o.route.length === 1;
      if (used.length && !used.every(isUndrawn)) {
        const splits = used.filter(o => o.parent === sel.id && o.splitAt === i), joins = used.filter(o => !splits.includes(o)), say = [];
        if (splits.length) say.push(splits.map(o => o.name).join(', ') + ' split off here: press Undo split below first.');
        if (joins.length) say.push(joins.map(o => o.name).join(', ') + ' rejoin here: press Unjoin on ' + (joins.length > 1 ? 'them' : 'it') + ' first.');
        note = say.join(' '); renderEditor(); return;
      }
      for (const b of used) mergeBack(b);
      editing = true;                          // mergeBack ends editing; we are still on this route
      sel.route.splice(i, 1); shiftRefs(sel, i + 1, -1);
      selPt = Math.min(i, sel.route.length - 1); refresh();
    }
    function mergeBack(b) {                    // the branch's vehicles rejoin the rear of the parent's column, as they left it
      const p = parentOf(b);
      for (const u of b.units) { const last = p.units[p.units.length - 1]; if (last && last.type === u.type) last.n += u.n; else p.units.push({ type: u.type, n: u.n }); }
      removeGroup(b);
    }
    function undoSplit(b) {
      const p = parentOf(b), k = b.splitAt; if (!p) return;
      mergeBack(b); sel = p; editing = true; selPt = Math.min(k, p.route.length - 1); refresh();
    }
    function undoSplitBtn(btn, b) {            // a drawn branch route is lost, so that takes a second press
      if (b.route.length > 1 && !btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Confirm: discard its route'; return; }
      undoSplit(b);
    }
    function setEditing(on) {
      editing = on && !!sel;
      if (editing && !showRoutes) {
        showRoutes = true;
        $('tg-eroutes').setAttribute('aria-pressed', 'true');
      }
      joinPick = false;
      selPt = editing ? sel.route.length - 1 : -1;
      rebuildLines();
      renderEditor();
    }
    function doJoin(g, o, i) {
      if (!o || !canJoin(g, o)) return;
      if (!g.join) g.route.push({ e: o.route[i].e, n: o.route[i].n });
      g.join = { group: o.id, at: i }; joinPick = false; selPt = g.route.length - 1; refresh();
    }
    function unjoin(g) { if (g.join) { delete g.join; refresh(); } }

    // ---- groups
    function newGroup(opts) {
      const type = (opts && opts.type) || 'zbd', T = VT[type];
      const g = { id: nextId++, name: (opts && opts.name) || (T.name + ' ' + (groups.filter(o => o.units[0] && o.units[0].type === type).length + 1)),
        units: [{ type, n: T.ship ? 1 : T.squad || 6 }], route: [], roads: true, start: 0, land: T.land, water: T.water, gap: T.gap, carrier: null };
      if (T.ship) g.offload = 30;
      if (opts && opts.carrier) { g.carrier = opts.carrier; g.offShip = opts.offShip !== undefined ? opts.offShip : groups.filter(o => o.carrier === opts.carrier).length; }
      groups.push(g);
      if (opts && opts.stay) { refresh(); return g; }   // cargo (Lee, 2026-11-07): added as a subgroup in the list; the carrier's panel stays open
      sel = g; refresh(); setEditing(true); return g;
    }
    function splitHere(g, k) {
      const own = ownCount(g), take = Math.floor(own / 2), type = g.units.length ? g.units[g.units.length - 1].type : 'zbd';
      const units = [];
      let need = take;
      for (let r = g.units.length - 1; r >= 0 && need > 0; r--) {      // the rear of the column peels off
        const u = g.units[r], m = Math.min(need, u.n - (r === 0 ? 1 : 0)); if (m <= 0) continue;
        u.n -= m; need -= m; units.unshift({ type: u.type, n: m });
      }
      g.units = g.units.filter(u => u.n > 0);
      const b = { id: nextId++, name: g.name + ' B' + (branchesOf(g).length + 1), units: units.length ? units : [{ type, n: 1 }],
        route: [{ e: g.route[k].e, n: g.route[k].n }], start: 0, land: g.land, water: g.water, gap: g.gap, carrier: null, unload: 0, parent: g.id, splitAt: k, roads: g.roads !== false, loose: g.loose };
      groups.push(b); sel = b; refresh(); setEditing(true); return b;
    }
    function removeGroup(g) {
      for (const o of groups) if (o.carrier === g.id) { const st = startOf(o); o.carrier = null; o.start = st === null || !isFinite(st) ? 0 : Math.round(st); }
      for (const o of groups) if (o.parent === g.id) detach(o);
      for (const o of groups) if (o.join && o.join.group === g.id) delete o.join;
      groups = groups.filter(o => o !== g); if (sel === g) sel = null; editing = false; refresh();
    }

    // ---- panel
    const list = $('op-list'), ed = $('op-ed'), search = $('op-search');
    const folderState = new Map();
    const folderName = g => typeof g.folder === 'string' ? g.folder : '';
    const folderLabel = folder => folder || 'Unfiled';
    function rootGroup(g) {
      const seen = new Set();
      while (!seen.has(g)) {
        seen.add(g);
        const parent = groups.find(o => o.id === (g.carrier || g.parent));
        if (!parent) break;
        g = parent;
      }
      return g;
    }
    const clearSearch = $('op-search-clear');
    function updateSearch() {
      clearSearch.hidden = !search.value;
      renderList();
    }
    search.addEventListener('input', updateSearch);
    clearSearch.addEventListener('click', () => { search.value = ''; updateSearch(); search.focus(); });
    function vtOptions(ship, cur) { return (ship ? SHIPS : LAND).map(k => `<option value="${k}"${k === cur ? ' selected' : ''}>${VT[k].name}</option>`).join(''); }
    function summary(g) {
      const s = g.units.map(u => u.n + '× ' + VT[u.type].name).join(', ') || 'no vehicles', b = branchesOf(g).reduce((a, o) => a + total(o), 0);
      return (g.parent ? 'branch at point ' + (g.splitAt + 1) + ' · ' : '') + s + (b ? ' (+' + b + ' on branches)' : '');
    }
    function renderList() {
      list.textContent = '';
      if (!groups.length) { list.innerHTML = '<p class="hint">No enemy yet. Add a group, then click its route on the map.</p>'; return; }
      const top = groups.filter(g => !g.carrier && !g.parent);
      const children = new Map();
      for (const g of groups) {
        const parent = g.carrier || g.parent;
        if (!parent) continue;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(g);
      }
      for (const kids of children.values()) {
        kids.sort((a, b) => Number(!a.carrier) - Number(!b.carrier)
          || (a.carrier && b.carrier ? rampOf(a) - rampOf(b) || a.q - b.q : 0));
      }
      const row = (g, depth, container) => {
        const wrap = document.createElement('div'); wrap.className = 'gwrap'; wrap.style.marginLeft = depth * 14 + 'px';
        const b = document.createElement('button'); b.className = 'grow' + (sel === g ? ' on' : '');
        b.innerHTML = `<span class="gn"></span><span class="gs"></span><span class="gt" data-st="${g.id}"></span>`;
        b.querySelector('.gn').textContent = (depth ? '↳ ' : '') + g.name; b.querySelector('.gs').textContent = summary(g);
        b.addEventListener('click', () => { sel = g; editing = false; selPt = -1; rebuildLines(); renderList(); renderEditor(); });
        const hb = document.createElement('button'); hb.className = 'ghalt'; hb.dataset.halt = g.id;
        hb.addEventListener('click', () => { isHalted(g) ? resume(g) : halt(g); updateStatuses(); });
        const ib = document.createElement('button'); ib.className = 'ghalt'; ib.textContent = 'IDENT'; ib.title = 'Flash this group\'s symbol on the map'; ib.setAttribute('aria-label', 'Ident ' + g.name);
        ib.addEventListener('click', () => identGroup(g));
        const col = document.createElement('div'); col.className = 'gbtns'; col.append(hb, ib);   // Halt over IDENT, same size
        wrap.append(b, col); container.appendChild(wrap);
        if (g.carrier) dragQueue(g, b, wrap);
      };
      const query = search.value.trim().toLowerCase();
      const folders = new Map();
      const collect = (g, depth, rows) => {
        rows.push({ g, depth });
        for (const child of children.get(g.id) || []) collect(child, depth + 1, rows);
      };
      for (const g of top) {
        const name = folderName(g);
        if (!folders.has(name)) folders.set(name, []);
        collect(g, 0, folders.get(name));
      }
      for (const [name, entries] of folders) {
        const matches = query ? entries.filter(({ g }) => [g.name, ...g.units.map(u => VT[u.type].name)]
          .some(value => value.toLowerCase().includes(query))) : entries;
        const details = document.createElement('details'); details.className = 'op-folder';
        const heading = document.createElement('summary');
        const body = document.createElement('div'); body.className = 'glist';
        heading.textContent = folderLabel(name);
        const count = document.createElement('span'); count.className = 'op-folder-count';
        count.textContent = query
          ? matches.length + ' of ' + entries.length + ' matching'
          : entries.length + (entries.length === 1 ? ' group' : ' groups');
        heading.append(' ', count);
        for (const { g, depth } of matches) row(g, query ? 0 : depth, body);
        if (!matches.length) {
          const showAll = document.createElement('button');
          showAll.type = 'button'; showAll.textContent = 'Clear search and open folder';
          showAll.addEventListener('click', () => {
            folderState.set(name, true);
            search.value = ''; updateSearch(); search.focus();
          });
          body.appendChild(showAll);
        }
        details.append(heading, body);
        details.open = query ? matches.length > 0 : folderState.get(name) ?? !name;
        if (!query) details.addEventListener('toggle', () => { if (details.isConnected) folderState.set(name, details.open); });
        list.appendChild(details);
      }
      updateStatuses();
    }
    // drag a cargo row onto another off the same ramp to change the offload order (Lee, 2026-11-11). Pointer events, not
    // HTML drag and drop, so it works with a mouse, a pen or a finger. A press that never moves is still a click.
    let qDrag = null;                          // { g, y0, on, over, after }
    const sameRamp = (a, b) => a && b && a !== b && a.carrier === b.carrier && rampOf(a) === rampOf(b);
    function dragQueue(g, b, wrap) {
      b.style.touchAction = 'none'; b.title = 'Drag to change the offload order';
      wrap.dataset.gid = g.id;
      b.addEventListener('pointerdown', e => { if (e.button !== 0) return; qDrag = { g, y0: e.clientY, on: false, over: null, after: false }; });
      b.addEventListener('click', e => { if (b.dataset.dragged) { delete b.dataset.dragged; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    }
    const clearMarks = () => { for (const w of list.querySelectorAll('.gwrap')) w.style.boxShadow = ''; };
    addEventListener('pointermove', e => {
      if (!qDrag) return;
      if (!qDrag.on && Math.abs(e.clientY - qDrag.y0) < 6) return;
      qDrag.on = true; document.body.style.cursor = 'grabbing'; clearMarks();
      const el = document.elementFromPoint(e.clientX, e.clientY), w = el && el.closest && el.closest('#op-list .gwrap'), o = w && groups.find(x => x.id === +w.dataset.gid);
      qDrag.over = sameRamp(qDrag.g, o) ? o : null;
      if (qDrag.over) { const r = w.getBoundingClientRect(); qDrag.after = e.clientY > r.top + r.height / 2; w.style.boxShadow = qDrag.after ? '0 3px 0 #d6b25a' : '0 -3px 0 #d6b25a'; }
    });
    addEventListener('pointerup', () => {
      const d = qDrag; qDrag = null; if (!d) return;
      document.body.style.cursor = ''; clearMarks(); if (!d.on) return;
      const w = list.querySelector(`.gwrap[data-gid="${d.g.id}"] .grow`); if (w) w.dataset.dragged = '1';   // swallow the click that ends the drag
      if (!d.over) return;
      const q = groups.filter(o => sameRamp(o, d.over) || o === d.over).sort((x, y) => x.q - y.q).filter(o => o !== d.g);
      q.splice(q.indexOf(d.over) + (d.after ? 1 : 0), 0, d.g); q.forEach((o, k) => { o.q = k; });
      refresh();
    });
    addEventListener('pointercancel', () => { qDrag = null; document.body.style.cursor = ''; clearMarks(); });
    function updateStatuses() {
      for (const el of list.querySelectorAll('[data-st]')) { const g = groups.find(o => o.id === +el.dataset.st); if (g) el.textContent = status(g); }
      for (const el of list.querySelectorAll('[data-halt]')) { const g = groups.find(o => o.id === +el.dataset.halt); if (!g) continue;
        const on = isHalted(g); el.textContent = on ? 'Resume' : 'Halt'; el.setAttribute('aria-pressed', String(on));
        el.setAttribute('aria-label', (on ? 'Resume ' : 'Halt ') + g.name); el.disabled = !g.prof; }
    }
    function warnings(g) {
      const out = [];
      for (const b of [g, ...branchesOf(g)]) if (b.parent && b.prof !== undefined && startOf(b) === null && parentOf(b) && parentOf(b).prof) {
        const p = parentOf(b), short = Math.ceil(splitNeed(b) - p.prof.len);
        out.push(`${b.name}: the column's rear never reaches point ${b.splitAt + 1}. Extend ${p.name}'s route about ${short} m past it, or split earlier.`);
      }
      if (!g.units.length) out.push('Add at least one vehicle.');
      if (g.route.length < 2) out.push(editing ? 'Click on the map to add route points.' : 'No route yet: press Edit route and click on the map.');
      else {
        const P = g.prof, ship = isShip(g); let wet = 0, dry = 0;
        for (let i = 0; i < P.X.length; i++) { if (P.S[i] < 40 || P.S[i] > P.len - 60) continue; if (waterAt(P.X[i], P.Z[i])) wet++; else dry++; }
        if (ship && dry > 3) out.push('Route crosses land: ships stay on water.');
        const beached = ship ? (P.line || []).reduce((a, run) => a + run.paths.filter(vp => { const end = vp.length - 1; return vp.some((pl, j) => { for (let d = 40; d < pl.len - (j === end ? 60 : 0); d += 20) { const q = along(pl, d / pl.len); if (!waterAt(q.x, q.z)) return true; } return false; }); }).length, 0) : 0;
        if (beached) out.push(`${beached} ${beached > 1 ? 'ships' : 'ship'} in the line ${beached > 1 ? 'cross' : 'crosses'} land: narrow or move the front.`);
        const swimmers = g.units.every(u => VT[u.type].amph);
        if (!ship && wet > 3 && !swimmers) out.push('Route crosses water: ' + g.units.filter(u => !VT[u.type].amph).map(u => VT[u.type].name).join(', ') + ' cannot swim.');
        const legs = routePath(g, g.route).legs, pr = ks => ks.map(k => (k + 1) + '–' + (k + 2)).join(', ');
        const far = legs.map((l, k) => l.why === 'noroad' ? k : -1).filter(k => k >= 0), thru = legs.map((l, k) => l.cross.length ? k : -1).filter(k => k >= 0);
        if (far.length) out.push(`No road within ${ROAD_REACH} m (points ${pr(far)}): straight line.`);
        if (thru.length) out.push(`Points ${pr(thru)} cross a building (amber): move a point or add one.`);
        const stuck = (P.line || []).reduce((a, run) => a + run.paths.filter(vp => vp.some(pl => pl.blocked)).length, 0);
        if (stuck) out.push(`${stuck} ${stuck > 1 ? 'vehicles' : 'vehicle'} in the line still ${stuck > 1 ? 'cross' : 'crosses'} a building (amber): no way round, or a route point inside one. Move the point or front.`);
      }
      return out;
    }
    function renderEditor() {
      const g = sel;
      if (!g) { ed.hidden = true; return; }
      ed.hidden = false;
      const ship = isShip(g), c = carrierOf(g), kids = groups.filter(o => o.carrier === g.id);
      ed.innerHTML = `
        <h3 class="op-editor-title" id="op-editor-title"></h3>
        <div class="row"><span class="lbl">Name</span><input id="op-name" class="grid-in" aria-label="Group name"></div>
        <div class="row" id="op-folder-row"><label class="lbl" for="op-folder">Folder</label><select id="op-folder"></select><button type="button" id="op-new-folder">+ New folder</button></div>
        <form class="row" id="op-folder-form" hidden><input id="op-folder-name" class="grid-in" aria-label="New folder name" maxlength="60" required><button type="submit">Add</button><button type="button" id="op-folder-cancel">Cancel</button></form>
        <div class="units" id="op-units"></div>
        <div class="row"><button id="op-addunit">+ ${ship ? 'Ship' : 'Vehicle type'}</button></div>
        ${g.parent ? `<p class="hint">${g._rides ? `Stays in <b>${esc(parentOf(g).name)}</b>'s line until its point ${g.splitAt + 1}, then forms its own line.` : `Rides at the rear of <b>${esc(parentOf(g).name)}</b> and turns off at its point ${g.splitAt + 1}.`}</p>
               <div class="row"><button id="op-unsplit">Undo split</button><span class="hint">vehicles go back to ${esc(parentOf(g).name)}</span></div>`
          : c ? `<p class="hint">Carried by <b>${esc(c.name)}</b>. Comes off ${ordinal(g.q + 1)} in its ramp's queue: drag the cargo rows in the list to change the order.</p>
               <div class="row"><span class="lbl">Wait first</span><input id="op-start" style="width:70px" aria-label="Wait before offloading, mm:ss"><span class="hint">holds the queue</span></div>${shipPick(g, c)}`
            : `<div class="row"><span class="lbl">Start</span><input id="op-start" style="width:70px" aria-label="Start time, mm:ss"><span class="hint">mm:ss</span></div>`}
        <div class="row"><span class="lbl">Speed km/h</span>
          ${ship ? '' : '<label class="mini">land <input id="op-land" style="width:50px"></label>'}
          <label class="mini">water <input id="op-water" style="width:50px"></label></div>
        <div class="row"><span class="lbl">Spacing m</span><input id="op-gap" style="width:60px" aria-label="Spacing in metres"></div>
        ${ship ? '' : `<div class="row"><span class="lbl">Movement</span><button id="op-loose" aria-pressed="${loose(g)}">Loose</button><span class="hint">${loose(g) ? 'uneven spacing, slight drift' : 'exact spacing'}</span></div>`}
        ${ship ? '' : `<details class="op-folder" id="op-route-defaults"><summary>Route defaults</summary>
          <div class="row"><button id="op-roads" aria-pressed="${g.roads !== false}">Follow roads</button><span class="hint">${g.roads !== false ? 'Applies unless turned off for a leg' : 'All legs use straight lines'}</span></div></details>`}
        ${ship && carries(g) ? `<div class="row"><span class="lbl">Offload s</span><input id="op-offload" style="width:60px" aria-label="Seconds to offload each vehicle"><span class="hint">per vehicle, one at a time</span></div>${offloadPlan(g, kids)}` : ''}
        <div class="row"><span class="lbl">Route</span><button id="op-edit" aria-pressed="${editing}">${editing ? 'Done' : 'Edit route'}</button><button id="op-clear">Clear route</button></div>
        <p class="msg ${editing ? 'arm' : ''}" id="op-msg"></p>
        ${g.join ? `<div class="row"><span class="hint">Rejoins <b>${esc((groups.find(o => o.id === g.join.group) || {}).name || '?')}</b> at its point ${g.join.at + 1}, then follows its route.</span><button id="op-unjoin">Unjoin</button></div>`
          : editing && g.route.length >= 1 && groups.some(o => canJoin(g, o)) ? `<div class="row"><button id="op-join" aria-pressed="${joinPick}">${joinPick ? 'Cancel rejoin' : 'Rejoin a route'}</button><span class="hint">${joinPick ? 'Click a blue point on the route to rejoin.' : 'snap the end onto another route'}</span></div>` : ''}
        ${editing && selPt >= 0 && selPt < g.route.length ? `<div class="ptrow">
            <div class="row"><span class="lbl">Point ${selPt + 1} hold</span><input id="op-hold" style="width:70px" aria-label="Hold at this point, mm:ss"><span class="hint">mm:ss, 0 for none</span></div>
            ${selPt === g.route.length - 1 && !g.join ? '<p class="hint">End of route. This hold applies once the route continues from here.</p>' : ''}
            ${pointRows(g)}
            <div class="row"><button id="op-delpt">Delete point ${selPt + 1}</button></div>
            <div class="row"><button id="op-split">Split here</button><span class="hint">${branchesOf(g).filter(b => b.splitAt === selPt).map(b => esc(b.name)).join(', ') || (!ship && formAt(g.route, selPt) === 'line' && selPt > 0 && formAt(g.route, selPt - 1) === 'line' ? 'half the line forms its own line here' : 'rear vehicles take a new road')}</span></div>
            ${branchesOf(g).filter(b => b.splitAt === selPt).map(b => `<div class="row"><button class="op-unsplit-b" data-id="${b.id}">Undo split</button><span class="hint">${esc(b.name)}</span></div>`).join('')}</div>` : ''}
        ${!editing && g.route.some((p, k) => +p.hold > 0 && k < g.route.length - 1) ? `<p class="hint">Holds: ${g.route.map((p, k) => +p.hold > 0 && k < g.route.length - 1 ? 'point ' + (k + 1) + ' for ' + fmt(p.hold).slice(2) : '').filter(Boolean).join(', ')}.</p>` : ''}
        ${!ship || !carries(g) ? '' : shipsSpread(g) ? cargoByShip(g, kids) : `<div class="row"><span class="lbl">Cargo</span><button id="op-cargo">+ Cargo group</button></div>
                  <p class="hint">${kids.length ? 'Carrying ' + kids.map(k => esc(k.name)).join(', ') + '. Select one in the list above to edit it.' : 'Nothing aboard yet.'}</p>`}
        <div class="row"><button id="op-del" class="fire-btn">Delete group</button></div>`;
      const rootGroupForEditor = rootGroup(g), currentFolder = folderName(rootGroupForEditor);
      $('op-editor-title').textContent = folderLabel(currentFolder) + ' / ' + g.name;
      const folderSelect = $('op-folder'), folderForm = $('op-folder-form'), newFolder = $('op-folder-name');
      $('op-folder-row').hidden = rootGroupForEditor !== g;
      const names = [...new Set(groups.filter(o => !o.carrier && !o.parent).map(folderName).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      for (const name of ['', ...names]) folderSelect.add(new Option(folderLabel(name), name));
      folderSelect.value = currentFolder;
      function moveToFolder(name) {
        g.folder = name || undefined;
        folderState.set(name, true);
        save(); renderList(); renderEditor();
      }
      folderSelect.addEventListener('change', () => moveToFolder(folderSelect.value));
      $('op-new-folder').addEventListener('click', () => { folderForm.hidden = false; newFolder.focus(); });
      $('op-folder-cancel').addEventListener('click', () => { folderForm.hidden = true; $('op-new-folder').focus(); });
      folderForm.addEventListener('submit', e => {
        e.preventDefault();
        const name = newFolder.value.trim();
        if (!name) return;
        const existing = ['', ...names].find(folder => folderLabel(folder).toLowerCase() === name.toLowerCase());
        moveToFolder(existing ?? name);
      });
      $('op-name').value = g.name;
      $('op-name').addEventListener('change', e => { g.name = e.target.value.trim() || g.name; refresh(); });      const ub = $('op-units');
      g.units.forEach((u, i) => {
        const r = document.createElement('div'); r.className = 'row';
        r.innerHTML = `<select aria-label="Type">${vtOptions(ship, u.type)}</select><input type="number" min="1" max="60" value="${u.n}" style="width:56px" aria-label="Count"><button aria-label="Remove">×</button>`;
        r.querySelector('select').addEventListener('change', e => { u.type = e.target.value; refresh(); });
        r.querySelector('input').addEventListener('change', e => { u.n = Math.max(1, Math.min(60, Math.round(+e.target.value || 1))); refresh(); });
        r.querySelector('button').addEventListener('click', () => { g.units.splice(i, 1); refresh(); });
        ub.appendChild(r);
      });
      $('op-addunit').addEventListener('click', () => { g.units.push({ type: ship ? 'lcu' : (g.units[0] ? g.units[0].type : 'zbd'), n: ship ? 1 : 2 }); refresh(); });
      if ($('op-start')) $('op-start').value = fmt(g.start).slice(2);
      if ($('op-start')) $('op-start').addEventListener('change', e => { const v = parseT(e.target.value); if (v === null) { e.target.value = fmt(g.start).slice(2); return; } g.start = v; refresh(); });
      if ($('op-offship')) $('op-offship').addEventListener('change', e => { g.offShip = +e.target.value; delete g.route[0].moved; refresh(); });
      if ($('op-land')) { $('op-land').value = g.land; $('op-land').addEventListener('change', e => { g.land = Math.max(1, +e.target.value || g.land); refresh(); }); }
      $('op-water').value = g.water; $('op-water').addEventListener('change', e => { g.water = Math.max(0, +e.target.value || 0); refresh(); });
      if ($('op-roads')) $('op-roads').addEventListener('click', () => { g.roads = g.roads === false; refresh(); });
      $('op-gap').value = g.gap; $('op-gap').addEventListener('change', e => { g.gap = Math.max(5, +e.target.value || g.gap); refresh(); });
      if ($('op-offload')) { $('op-offload').value = offloadOf(g); $('op-offload').addEventListener('change', e => { g.offload = Math.max(0, Math.round(+e.target.value || 0)); refresh(); }); }
      if ($('op-hold')) { const p = g.route[selPt]; $('op-hold').value = fmt(+p.hold || 0).slice(2);
        $('op-hold').addEventListener('change', e => { const v = parseT(e.target.value); if (v === null) { e.target.value = fmt(+p.hold || 0).slice(2); return; }
          if (v > 0) p.hold = v; else delete p.hold; refresh(); }); }
      if ($('op-delpt')) $('op-delpt').addEventListener('click', deletePoint);
      const pt = g.route[selPt];
      if ($('op-form')) { $('op-form').value = pt.form || ''; $('op-form').addEventListener('change', e => {
        if (e.target.value) pt.form = e.target.value; else delete pt.form;
        if (pt.form === 'line' && !(+pt.w > 0)) pt.w = Math.round(frontage(g, g.route, selPt)); refresh(); }); }
      if ($('op-kmh')) { $('op-kmh').value = +pt.kmh > 0 ? pt.kmh : ''; $('op-kmh').addEventListener('change', e => { const v = +e.target.value; if (v > 0) pt.kmh = v; else delete pt.kmh; refresh(); }); }
      if ($('op-straight')) $('op-straight').addEventListener('click', () => { if (pt.straight) delete pt.straight; else pt.straight = true; refresh(); });
      if ($('op-loose')) $('op-loose').addEventListener('click', () => { g.loose = !loose(g); refresh(); });
      if ($('op-split')) $('op-split').addEventListener('click', () => splitHere(g, selPt));
      if ($('op-unsplit')) $('op-unsplit').addEventListener('click', e => undoSplitBtn(e.target, g));
      for (const u of ed.querySelectorAll('.op-unsplit-b')) u.addEventListener('click', e => undoSplitBtn(e.target, groups.find(o => o.id === +u.dataset.id)));
      if ($('op-join')) $('op-join').addEventListener('click', () => { joinPick = !joinPick; rebuildLines(); renderEditor(); });
      if ($('op-unjoin')) $('op-unjoin').addEventListener('click', () => unjoin(g));
      $('op-edit').addEventListener('click', () => setEditing(!editing));
      $('op-clear').addEventListener('click', () => {
        for (const b of branchesOf(g)) detach(b);
        for (const o of groups) if (o.join && o.join.group === g.id) delete o.join;
        delete g.join;
        g.route = g.parent ? g.route.slice(0, 1) : []; refresh(); setEditing(true); });
      if ($('op-cargo')) $('op-cargo').addEventListener('click', () => newGroup({ type: 'fuel', carrier: g.id, stay: true, name: g.name + ' cargo ' + (kids.length + 1) }));
      for (const b of ed.querySelectorAll('.op-shipcargo')) b.addEventListener('click', () => { const r = +b.dataset.ship;
        newGroup({ type: 'fuel', carrier: g.id, offShip: r, stay: true, name: g.name + ' ship ' + (r + 1) + ' cargo ' + (kids.filter(k => k.offShip % shipsSpread(g) === r).length + 1) }); });
      $('op-del').addEventListener('click', e => { if (e.target.dataset.armed) removeGroup(g); else { e.target.dataset.armed = '1'; e.target.textContent = 'Confirm delete'; } });
      const w = warnings(g), m = $('op-msg');
      const n0 = note; note = '';
      m.textContent = (n0 ? n0 + ' ' : '') + (editing ? (joinPick ? 'Pick the point where this group rejoins: click a blue square. Esc cancels.' : '')   // no instructions or warnings while drawing (Lee, 2026-11-07); warnings show after Done
                              : w.join(' ') || (g.prof ? `Route ${(g.prof.len / 1000).toFixed(1)} km, about ${Math.round(g.prof.dur / 60)} min for the lead.` : ''));
      if (n0 || (!editing && w.length)) m.className = 'msg bad';
    }
    const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
    function offloadPlan(c, kids) {            // each ramp's queue with its off times, in order
      if (!kids.length) return '';
      const arr = c.prof ? realTimeAt(c, c.prof.dur) : null, n = shipsSpread(c), off = offloadOf(c), rows = [];
      for (let r = 0; r < Math.max(1, n); r++) {
        const q = kids.filter(k => rampOf(k) === r).sort((a, b) => a.q - b.q); if (!q.length) continue;
        const at = k => arr === null || !isFinite(arr) ? '' : ' ' + fmt(arr + k._qoff) + '–' + fmt(arr + k._qoff + (ownCount(k) - 1) * off);
        rows.push(`<p class="hint">${n ? 'Ship ' + (r + 1) + ': ' : ''}${q.map((k, i) => (i + 1) + '. ' + esc(k.name) + at(k)).join(' · ')}</p>`);
      }
      return `<div class="lbl">Offload order</div>${rows.join('')}<p class="hint">Drag cargo rows in the list above to reorder.${arr === null ? ' Times show once the ship has a route.' : ''}</p>`;
    }
    function cargoByShip(g, kids) {            // ship first: each ship's row adds cargo off that ship and lists what it carries
      const n = shipsSpread(g), mine = r => kids.filter(k => !(k.route[0] && k.route[0].moved) && k.offShip % n === r), placed = kids.filter(k => k.route[0] && k.route[0].moved);
      const names = list => list.length ? `<span class="hint">${list.map(k => esc(k.name)).join(', ')}</span>` : '';   // names only: a cargo group is edited from the list above
      return `<div class="lbl">Cargo, looking along the route</div>` + Array.from({ length: n }, (_, r) => `<div class="row"><span class="lbl">Ship ${r + 1}${r ? r === n - 1 ? ' (right)' : '' : ' (left)'}</span><button class="op-shipcargo" data-ship="${r}">+ Cargo group</button>${names(mine(r))}</div>`).join('')
        + (placed.length ? `<div class="row"><span class="lbl">Placed by hand</span>${names(placed)}</div>` : '')
        + (kids.length ? '<p class="hint">Select a cargo group in the list above to edit it.</p>' : '');
    }
    function shipPick(g, c) {                  // which ship in a Line landing this cargo rolls off
      const n = shipsSpread(c), moved = g.route[0] && g.route[0].moved; if (!n) return '';
      const opts = Array.from({ length: n }, (_, r) => `<option value="${r}"${!moved && g.offShip % n === r ? ' selected' : ''}>Ship ${r + 1}${r ? r === n - 1 ? ' (right end)' : '' : ' (left end)'}</option>`).join('');
      return `<div class="row"><span class="lbl">Off ship</span><select id="op-offship" aria-label="Ship this cargo rolls off">${moved ? '<option selected disabled>Start moved by hand</option>' : ''}${opts}</select><span class="hint">looking along its route</span></div>`;
    }
    function pointRows(g) {                    // the selected point's formation, speed and roads to the next point
      const k = selPt, p = g.route[k], end = k === g.route.length - 1 && !g.join, R = g.route;
      let h = '';                              // Formation shows on the last point too: it applies to the points clicked after it
      if (g._rides && k === 0) h += `<p class="hint">Leaves ${esc(parentOf(g).name)}'s front here in line. Set a Column point further on to regroup.</p>`;
      else h += `<div class="row"><span class="lbl">Formation</span><select id="op-form" aria-label="Formation from this point">
          <option value="">As before (${k ? (formAt(R, k - 1) === 'line' ? 'Line' : 'Column') : 'Column'})</option><option value="line">Line</option><option value="column">Column</option></select></div>`;
      if (k === 0 && formAt(R, 0) === 'line' && startsAbreast(g)) h += '<p class="hint">Starts abreast on this front. Choose Column to start in column instead.</p>';
      else if (formAt(R, k) === 'line' && (!k || formAt(R, k - 1) !== 'line') && !(g._rides && k === 0)) h += `<p class="hint">Spreads out from here, ${isShip(g) ? 'each ship on its own track' : 'each vehicle on its own street'}, abreast at later points. A Column point regroups them.</p>`;
      if (!end) h += `<div class="row"><span class="lbl">Speed to next</span><input id="op-kmh" style="width:50px" placeholder="group" aria-label="Speed to the next point, km/h"><span class="hint">km/h</span></div>`;
      if (!end && !isShip(g) && g.roads !== false) h += `<div class="row"><span class="lbl">To next point</span><button id="op-straight" aria-pressed="${!p.straight}">Follow roads</button><span class="hint">${p.straight ? 'straight line' : 'on the roads'}</span></div>`;
      return h;
    }
    $('op-new').addEventListener('click', () => newGroup({ type: $('op-newtype').value }));
    for (const b of $('op-rview').querySelectorAll('button')) b.addEventListener('click', () => {
      routeView = b.dataset.v;
      for (const o of $('op-rview').querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b));
      rebuildLines();
    });
    $('op-newtype').innerHTML = [...LAND, ...SHIPS].map(k => `<option value="${k}">${VT[k].name}${VT[k].ship ? ' (ship)' : ''}</option>`).join('');
    $('op-clearall').addEventListener('click', e => {
      if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = 'Confirm: remove all'; return; }
      groups = []; sel = null; editing = false; delete e.target.dataset.armed; e.target.textContent = 'Remove all'; refresh();
    });

    load(); refresh();
    return { tick, placeLabels, farTick, onExaggeration: rebuildLines, debug: { snapshot, netState, applyNet, models: tmpl, view, lines, handles, pips: pips.obj, fxRoot, set showEnemy(v) { showEnemy = !!v; }, set showSyms(v) { showSyms = !!v; }, set showRoutes(v) { showRoutes = !!v; }, get groups() { return groups; }, VT, waterAt, toLocal, splitHere, resolve, offsetOf, doJoin, unjoin, fullRoute, get joinPick() { return joinPick; }, halt, resume, isHalted, moveTime, struck, strike, vehiclesAt, vName, struckAt, burn, fxRules: { PUFFS, PUFF_LIFE, BURN_FULL, WIND_FROM }, routePath, pathEN: g => routePath(g, fullRoute(g)).pts.map(p => ({ e: CE + p.x, n: CN - p.z })), roadRules: { ROAD_W, ROAD_REACH }, realTimeAt, newGroup, refresh, sAt, posAt, vehAt, placeAll, yld, yldDelay, yldCatchUp, root, startOf, status, select(g) { sel = g; renderList(); renderEditor(); }, setEditing } };
  })();
  window.__opfor = OPFOR.debug;

  // ---- DAMAGE: does a burst strike a vehicle. Ported from the Fire Mission Sim (js/sim-damage.js,
  //      claude/sim-damage-model.md): each burst rolls separately against each vehicle,
  //          P(struck) = Pdh * exp( -(d / R)^2 )
  //      d = ground distance from the burst to the vehicle at the moment it lands, R = radius for that
  //      munition against that class (Carleton damage function, circular form). Pdh = chance a burst right
  //      on the vehicle strikes it: 1 for artillery (as in the sim); below 1 for the smaller UAS warheads, so a
  //      tracked drone strike is not a sure thing. The dice are keyed (seed | burst id | vehicle), never drawn
  //      in order, so 1x and 10x give the same result and a replay is identical.
  //      Water (Lee, 2026-12-29): same curve, shorter R. A PD burst on water kills by hull shock; fragments
  //      die in metres. Mixed shore uses 0.7 × land R (wet burst, dry vehicle) or max(water R, 0.5 × land R)
  //      (dry burst, wet vehicle). Tubes, mortars, rockets and airdrops all use it. UAS keep their own rows.
  //      EVERY NUMBER HERE IS A PLACEHOLDER. Artillery 155/105 rows are the sim's (accepted by Lee 2026-09-27);
  //      mortar and UAS rows are new guesses by Claude, unsourced. Tune them here.
  const DAMAGE = (() => {
    const CLASS = { zbd: 'armor', ztd: 'armor', ztz96: 'armor', plz: 'armor', hq17: 'armor', eng: 'eng', fuel: 'soft', civ: 'soft', inf: 'soft' };   // civilians: unarmoured, soft   // ships (LCU, RoRo) absent = immune
    const R = {
      m777:        { soft: 35, eng: 15, armor: 10 },             // = sim M109 155 mm
      m119:        { soft: 25, eng: 10, armor: 6 },              // = sim M101 105 mm
      m120:        { soft: 25, eng: 10, armor: 6 },              // guess: like 105
      m252:        { soft: 15, eng: 5,  armor: 3 },              // guess
      altius_600m: { soft: 10, eng: 3,  armor: 2 },              // guesses from here down
      altius_700m: { soft: 15, eng: 5,  armor: 4 },
      switchblade_300: { soft: 8, eng: 3,  armor: 2 },
      switchblade_600: { soft: 12, eng: 4,  armor: 3 },
      lucas:      { soft: 30, eng: 12, armor: 8 },
      // Quick fire only (Claude, 2026-11-11, unsourced guesses for Lee to tune). Scaled from the 155 row by roughly the
      // cube root of explosive weight, softened for frag: blast reach grows slower than the airdrop munition.
      gmlrs:       { soft: 50, eng: 22, armor: 14 },             // M31 unitary, ~90 kg warhead
      rt_mk15:     { soft: 25, eng: 10, armor: 6 },              // RT-2000 Mk15 117 mm, ~105-class
      rt_mk30:     { soft: 35, eng: 15, armor: 9 },              // RT-2000 Mk30 180 mm, ~155-class
      rt_mk45:     { soft: 50, eng: 20, armor: 12 },             // RT-2000 Mk45 227 mm, HE treated as unitary
      atacms:      { soft: 75, eng: 35, armor: 18 },             // M57 unitary, ~225 kg warhead
      mk81:        { soft: 55, eng: 25, armor: 12 },             // 250 lb
      mk82:        { soft: 75, eng: 35, armor: 18 },             // 500 lb
      mk83:        { soft: 100, eng: 45, armor: 25 },            // 1,000 lb
      mk84:        { soft: 130, eng: 60, armor: 35 }             // 2,000 lb
    };
    const PDH = {                                                 // chance a burst ON the vehicle strikes it (missing = 1)
      altius_600m: { eng: 0.6, armor: 0.35 },
      altius_700m: { eng: 0.9, armor: 0.85 },
      switchblade_300: { eng: 0.6, armor: 0.35 },
      switchblade_600: { eng: 0.9, armor: 0.8 },
      lucas:       { armor: 0.9 }
    };
    // Water radii: 155/105 match the Fire Mission Sim. The rest scale from the land row
    // (soft × 8/35, eng × 0.4, armour × 0.5) and round to the nearest metre.
    const RW = {
      m777: { soft: 8, eng: 6, armor: 5 },
      m119: { soft: 5, eng: 4, armor: 3 },
      m120: { soft: 5, eng: 4, armor: 3 },
      m252: { soft: 3, eng: 2, armor: 1.5 }
    };
    const WATER_K = { soft: 8 / 35, eng: 0.4, armor: 0.5 };
    const WET_ON_LAND = 0.7, LAND_ON_WET = 0.5;
    const UAS_MISS = 0;                                           // guidance scatter, metres (1 sigma each axis). 0 = hits the aim point exactly (Lee, 2026-11-15; was 1.0)
    const SEED = 0xB1A57;
    function hash(str) {
      let h = 0x811c9dc5 ^ SEED;
      for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
      h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
      return h >>> 0;
    }
    function u01(key) {
      const a = (hash(key) + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    // UAS rules (Lee, 2026-11-15: "way easier for UAS"). Tanks (ZTZ-96): only the anti-armour warheads (Altius 700M,
    // Switchblade 600) can strike one; any other UAS bursts on it with no effect (it keeps going, no fire). Altius 600M/700M
    // and Switchblade 300/600 strike every other vehicle for certain, and the anti-armour pair a tank, within UAS_SURE_R
    // (or R if larger); past that the normal fall-off applies. LUCAS keeps the normal fall-off, and cannot strike a tank.
    const UAS = { altius_600m: true, altius_700m: true, switchblade_300: true, switchblade_600: true, lucas: true };
    const UAS_SURE = { altius_600m: true, altius_700m: true, switchblade_300: true, switchblade_600: true };
    const ANTI_ARMOUR = { altius_700m: true, switchblade_600: true }, TANK = 'ztz96', UAS_SURE_R = 3;
    function waterRadius(mun, c) {
      if (RW[mun] && typeof RW[mun][c] === 'number') return RW[mun][c];
      const land = R[mun] && R[mun][c]; if (!(land > 0) || !WATER_K[c]) return 0;
      return Math.max(1, Math.round(land * WATER_K[c]));
    }
    function radiusAt(mun, type, burstWet, targetWet) {
      const c = CLASS[type], land = R[mun] && R[mun][c]; if (!(land > 0)) return 0;
      if (UAS[mun] || (!burstWet && !targetWet)) return land;
      const water = waterRadius(mun, c);
      if (burstWet && targetWet) return water;
      if (burstWet && !targetWet) return land * WET_ON_LAND;
      return Math.max(water, land * LAND_ON_WET);
    }
    function pStrike(mun, type, d, burstWet, targetWet) {
      const c = CLASS[type], r = radiusAt(mun, type, !!burstWet, !!targetWet); if (!(r > 0)) return 0;
      if (UAS[mun]) {
        if (type === TANK && !ANTI_ARMOUR[mun]) return 0;
        if (UAS_SURE[mun] && d <= Math.max(r, UAS_SURE_R)) return 1;
      }
      const pdh = PDH[mun] && typeof PDH[mun][c] === 'number' ? PDH[mun][c] : 1;
      return pdh * Math.exp(-(d / r) * (d / r));
    }
    // one burst at local (x, z), time t. Returns { hits: [{v, d, p}], near: {v, d} | null }
    // y (m, absolute) given = the burst was on a building or crest above the ground: distance is then 3D to the vehicle's
    // centre. Ground bursts keep the sim's ground distance. Either way a building between burst and vehicle shields it.
    function shielded(x, z, yb, vx, vz, vy) {
      const L = Math.hypot(vx - x, vz - z), n = Math.floor(L / 3);
      for (let k = 1; k < n; k++) {
        const f = k / n, d0 = f * L; if (d0 < 3 || L - d0 < 4) continue;          // not the burst's own wall, not the vehicle's own spot
        const px = x + (vx - x) * f, pz = z + (vz - z) * f, roof = CITY.roofAt(px, pz, true);
        if (roof !== null && roof > yb + (vy - yb) * f) return true;
      }
      return false;
    }
    function burstAt(id, mun, x, z, t, y) {
      const O = OPFOR.debug, out = { hits: [], near: null, shielded: 0 }, wetB = O.waterAt(x, z), up = y !== undefined;
      const yb = up ? y : (wetB ? 0 : heightAt(x, z)) + 1;
      for (const v of [...O.vehiclesAt(t), ...CIV.vehiclesAt(t, x, z, 460)]) {   // civilians beyond 450 m can't be struck; the nearest report only cares within 30 m
        const dh = Math.hypot(v.x - x, v.z - z), vyOf = () => (O.waterAt(v.x, v.z) ? 0 : heightAt(v.x, v.z)) + 1.5;   // height only when it's needed
        const d = up && dh <= 450 ? Math.hypot(dh, vyOf() - y) : dh;
        if (!out.near || d < out.near.d) out.near = { v, d };
        if (v.struck || d > 450) continue;
        const wetV = O.waterAt(v.x, v.z);
        let p = pStrike(mun, v.type, d, wetB, wetV);
        if (!(p > 0) || u01(id + '|' + v.key) >= p) continue;                      // dice first: the costly building check only runs for a would-be hit (same results)
        if (CITY.ready && shielded(x, z, yb, v.x, v.z, vyOf())) { out.shielded++; continue; }   // shielded now counts only would-be hits
        if ((v.civ ? CIV.strike(v.i, t, !!v.civ.boat) : O.strike(v.g, v.i, t, id))) {
          out.hits.push({ v, d, p });
          NET.emit('strike', v.civ ? { civ: v.i, boat: !!v.civ.boat, t } : { g: v.g.id, i: v.i, t, cause: id });   // a room's students apply the same strike
        }
      }
      return out;
    }
    // artillery: every round that lands
    FIRES.onImpact((imp, m, k) => {
      const tag = m.tag || 'M' + m.id, p = toLocal(imp.e, imp.n), r = burstAt(tag + '|' + k, m.mun || m.u.type, p.x, p.z, imp.t, imp.what ? imp.y : undefined);
      for (const h of r.hits) { m.struck = (m.struck || 0) + 1; if (h.v.civ) m.civ = (m.civ || 0) + 1; FIRES.log(`${tag} STRUCK ${h.v.civ ? h.v.name.toUpperCase() : OPFOR.debug.vName(h.v.g, h.v.i)} (${Math.round(h.d)} m)`, { k: 'struck', civ: !!h.v.civ }); }
    });
    // UAS: aim point plus a little keyed guidance scatter
    function uasImpact(id, type, x, z, t) {
      const g = k => { const u = Math.max(1e-9, u01(id + '|' + k)), w = u01(id + '|' + k + 'b'); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w); };
      const px = x + g('mx') * UAS_MISS, pz = z + g('mz') * UAS_MISS;
      return Object.assign(burstAt(id, type, px, pz, t), { x: px, z: pz });
    }
    return { burstAt, uasImpact, pStrike, radiusAt, waterRadius, shielded, R, RW, PDH, CLASS, UAS_MISS, UAS_SURE_R, WET_ON_LAND, LAND_ON_WET };
  })();
  window.__damage = DAMAGE;

  // ---- CIVILIANS (Lee, 2026-11-02): background traffic on the OSM roads — false targets and clutter.
  //      Display → Civilians picks the density. Cars are seeded (same streets every run, and in multiplayer later);
  //      a bigger setting adds cars, it never reshuffles the smaller one. About half are parked at the kerb, the rest
  //      drive a random walk over the road graph at a road-class speed, on the right-hand side. A moving car's place is a
  //      fixed function of the clock (pause, 10x and replays agree). No traffic rules, lights or collisions.
  //      Drawing is kept light: full models only near where someone is looking (the main view's centre and each open
  //      UAS feed's aim point), untextured car silhouettes elsewhere out to FAR_R, nothing beyond. Civilians can be struck exactly like
    //      enemy vehicles (soft class): a struck car stops where it is and burns (Lee, 2026-11-02).
  const CIV = (() => {
    const LEVELS = [['off', 'Off', 0], ['sparse', 'Sparse', 700], ['normal', 'Normal', 1800], ['rush', 'Rush hour', 3600]];   // cars across the whole map — placeholders
    const PARKED = 0.5, KMH = [50, 40, 30];       // share parked; driving speed by road class (major / mid / minor) — placeholders
    const FAR_R = 3500, NEAR_CAP = 220;           // silhouettes out to FAR_R from a camera; at most NEAR_CAP full models
    const COLOURS = { white: 0xe8e8e4, silver: 0xa9adb0, black: 0x1d1e20, 'dark blue': 0x1f2c48, red: 0x9e2222, 'dark green': 0x24402c, brown: 0x5a3f2a,
      grey: 0x6f7274, navy: 0x1d2640, cream: 0xd9d2b8, 'dark grey': 0x46484a, maroon: 0x5c1d22, rust: 0x8a4a2a, olive: 0x5e5f33, taupe: 0x8a7f70, 'off-white': 0xdcd8cc, 'dark teal': 0x1f4a4c };
    let level = LITE ? 'sparse' : 'normal', specs = null, N = 0, built = false; const cars = [];
    const grp = new THREE.Group(); grp.name = 'civilians'; scene.add(grp);
    function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

    // ---- placement: weighted pick of a road edge, then a spot on it
    function build() {
      const R = ROADNET, E = R.E, X = R.X, Z = R.Z, nE = E.length / 3, max = LEVELS[LEVELS.length - 1][2];
      const wPark = [0, 0.6, 1], wDrive = [2, 1.5, 1], cumP = new Float64Array(nE), cumD = new Float64Array(nE);
      let sp = 0, sd = 0;
      for (let e = 0; e < nE; e++) {
        const a = E[e * 3], b = E[e * 3 + 1], c = E[e * 3 + 2], L = Math.hypot(X[b] - X[a], Z[b] - Z[a]);
        const on = Math.abs(X[a]) < HW && Math.abs(Z[a]) < HH && L > 4;
        sp += on && L > 24 ? L * wPark[c] : 0; sd += on ? L * wDrive[c] : 0; cumP[e] = sp; cumD[e] = sd;
      }
      const pickEdge = (cum, u) => { const v = u * cum[cum.length - 1]; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < v) lo = m + 1; else hi = m; } return lo; };
      const r = rng(0xC1F1A);
      cars.length = 0;
      for (let i = 0; i < max; i++) {
        const parked = r() < PARKED, e = pickEdge(parked ? cumP : cumD, r()), mi = Math.floor(r() * specs.length), dir = r() < 0.5 ? 1 : -1, t = parked ? 0.15 + 0.7 * r() : r();
        const c = { i, mi, parked, seed: (0xC1F1A + i * 7919) >>> 0, cl: E[e * 3 + 2] };
        const a = E[e * 3], b = E[e * 3 + 1], hw = R.WD[e] / 2;
        const [ax, az, bx, bz] = dir > 0 ? [X[a], Z[a], X[b], Z[b]] : [X[b], Z[b], X[a], Z[a]];
        const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
        if (parked) {                            // at the kerb on the right, nose along the road
          const off = Math.max(1.2, hw - 1.1);
          c.x = ax + ux * L * t - uz * off; c.z = az + uz * L * t + ux * off; c.hd = Math.atan2(ux, uz);
        } else {
          c.e0 = e; c.from = dir > 0 ? a : b; c.to = dir > 0 ? b : a; c.s0 = t * L;
          c.v = KMH[E[e * 3 + 2]] / 3.6 * (0.85 + 0.3 * r());
          resetPath(c);
        }
        cars.push(c);
      }
      initCarSilhouettes();
      buildBoats();
      built = true;
      if (!modelsStarted) setTimeout(loadModels, 1500);   // models load in the background once traffic exists; silhouettes until then
    }
    // ---- a driving car's path: edges chosen by its own dice, generated as far as needed; lane offset to the right
    function resetPath(c) { c.r = rng(c.seed); c.seg = []; c.base = 0; c.prevN = c.from; c.curN = c.to; addSeg(c, c.e0, c.from, c.to); }
    function addSeg(c, e, a, b) {
      const R = ROADNET, L = Math.hypot(R.X[b] - R.X[a], R.Z[b] - R.Z[a]) || 0.1, s = c.seg.length ? c.seg[c.seg.length - 1].s1 : 0;
      c.seg.push({ ax: R.X[a], az: R.Z[a], bx: R.X[b], bz: R.Z[b], s0: s, s1: s + L, off: Math.min(1.8, Math.max(1, R.WD[e] / 4)), cl: R.E[e * 3 + 2] });
    }
    function extend(c) {                         // next edge from the current node: never straight back unless it is a dead end
      const R = ROADNET, n = c.curN, opts = [];
      for (let k = R.deg[n]; k < R.deg[n + 1]; k++) if (R.to[k] !== c.prevN) opts.push(k);
      const k = opts.length ? opts[Math.floor(c.r() * opts.length)] : R.deg[n];
      const nb = R.to[k]; addSeg(c, R.eid[k], n, nb); c.prevN = n; c.curN = nb;
    }
    function drivePos(c, t) {
      let s = c.s0 + c.v * t;
      if (c.seg.length && s < c.seg[0].s0) resetPath(c);                    // the clock went back: replay from the start
      while (c.seg[c.seg.length - 1].s1 < s) extend(c);
      while (c.seg.length > 6 && c.seg[1].s1 < s) c.seg.shift();            // forget road far behind
      let g = c.seg[0]; for (const q of c.seg) if (q.s1 >= s) { g = q; break; }
      const L = g.s1 - g.s0, f = Math.min(1, Math.max(0, (s - g.s0) / L)), ux = (g.bx - g.ax) / L, uz = (g.bz - g.az) / L;
      return { x: g.ax + ux * L * f - uz * g.off, z: g.az + uz * L * f + ux * g.off, hd: Math.atan2(ux, uz), cl: g.cl };
    }
    const posOf = (c, t) => c.st && t >= c.st.t ? c.st : c.parked ? c : drivePos(c, t);
    const TYPE = { hatch: 'hatchback', pickup: 'pickup', van: 'panel van', minivan: 'minivan', smallvan: 'small van', sedan: 'sedan' };
    const civName = c => 'civilian ' + specs[c.mi].colour + ' ' + (TYPE[specs[c.mi].type] || 'car');
    const hit = [];                              // struck cars, for the fire's visibility when the setting changes
    function vehiclesAt(t, x, z, R) {            // for DAMAGE: the civilians on the map at time t; given (x, z, R), only those within R m
      const out = [], far = x === undefined ? () => false : p => Math.abs(p.x - x) > R || Math.abs(p.z - z) > R;   // records only for cars that can matter (was ~1,800 per burst)
      for (let i = 0; i < N; i++) { const c = cars[i];
        if (x !== undefined && c._pt !== undefined && !c.parked && !c.st) {   // a driving car is within v × |Δt| (+ lane offset) of where we last placed it:
          const reach = c.v * Math.abs(t - c._pt) + 2;                         // skip it unplaced when even that can't bring it within R
          if (Math.abs(c._px - x) - reach > R || Math.abs(c._pz - z) - reach > R) continue; }
        const p = posOf(c, t); if (!c.parked) { c._px = p.x; c._pz = p.z; c._pt = t; } if (far(p)) continue; out.push({ civ: c, i, type: 'civ', key: 'civ:' + i, x: p.x, z: p.z, hd: p.hd, struck: !!(c.st && t >= c.st.t), name: civName(c) }); }
      for (let i = 0; i < NBt; i++) { const b = boats[i], p = boatPos(b, t); if (far(p)) continue; out.push({ civ: b, i, type: 'civ', key: 'boat:' + i, x: p.x, z: p.z, hd: p.hd, struck: !!(b.st && t >= b.st.t), name: 'civilian fishing boat' }); }
      return out;
    }
    function strike(i, t, boat) {
      if (boat) { const b = boats[i]; if (!b || b.st) return false; const p = boatPos(b, t); b.st = { t, x: p.x, z: p.z, hd: p.hd }; hit.push(b);
        OPFOR.debug.burn.add('boat:' + i, p.x, p.z, t, { W: 5, H: 2.5, amph: false }); return true; }
      const c = cars[i]; if (!c || c.st) return false;
      const p = posOf(c, t), sp = specs[c.mi]; c.st = { t, x: p.x, z: p.z, hd: p.hd, cl: p.cl }; hit.push(c);
      OPFOR.debug.burn.add('civ:' + i, p.x, p.z, t, { W: sp.W, H: sp.H, amph: false }); return true;
    }

    // ---- drawing: one InstancedMesh per model part (full models) + one instanced box set (far)
    let parts = [];                              // per model: [{ mesh: InstancedMesh, local: Matrix4 }]
    const silhouettes = [];
    function initCarSilhouettes() {
      // The palette is sRGB like the model paint, but r128 instance colours are linear.
      // Convert once per spec, including the untextured LITE path, not per car per frame.
      for (const sp of specs) sp.paint = new THREE.Color(COLOURS[sp.colour] || 0x888888).convertSRGBToLinear();
      // Three side profiles based on the civilian pack's passenger cars, pickups and vans. Nose is +Z.
      const profiles = [
        [[-0.5, 0.12], [0.5, 0.12], [0.5, 0.52], [0.25, 0.58], [0.07, 1], [-0.25, 1], [-0.39, 0.6], [-0.5, 0.55]],
        [[-0.5, 0.12], [0.5, 0.12], [0.5, 0.56], [0.28, 0.6], [0.12, 1], [-0.14, 1], [-0.18, 0.6], [-0.5, 0.6]],
        [[-0.5, 0.12], [0.5, 0.12], [0.5, 0.51], [0.34, 0.55], [0.19, 0.94], [0.06, 1], [-0.46, 1], [-0.5, 0.89]]
      ];
      const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
      const capacities = profiles.map(() => 0);
      const profileOf = specs.map(({ type }) => type === 'pickup' ? 1 : type.endsWith('van') ? 2 : 0);
      for (const c of cars) { c.profile = profileOf[c.mi]; capacities[c.profile]++; }
      for (const [i, profile] of profiles.entries()) {
        const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
        geometry.translate(0, 0, -0.5).rotateY(-Math.PI / 2);
        const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacities[i]));
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false;
        silhouettes.push(mesh); grp.add(mesh);
      }
      parts = specs.map(() => []);
    }
    let modelsStarted = false;
    async function loadModels() {
      modelsStarted = true;
      if (!THREE.GLTFLoader) return;
      await BOOT.modelsReady;
      await loadBoat();
      if (LITE) return;                          // lite: cars use untextured silhouettes (30 textured models cost too much memory on a phone)
      // one at a time, in the background: 30 small files; cars use silhouettes until their model arrives
      const loader = new THREE.GLTFLoader();
      for (let mi = 0; mi < specs.length; mi++) {
        try {
          const gl = await new Promise((res, rej) => loader.load('data/civ/' + specs[mi].file, res, undefined, rej));
          gl.scene.updateMatrixWorld(true);
          gl.scene.traverse(o => { if (!o.isMesh) return;
            const m = new THREE.InstancedMesh(o.geometry, o.material, NEAR_CAP); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for (let k = 0; k < NEAR_CAP; k++) m.setColorAt(k, WHITE);   // before count = 0: three sizes the colour buffer from count
            m.count = 0; m.frustumCulled = false;
            grp.add(m); parts[mi].push({ mesh: m, local: o.matrixWorld.clone() }); });
        } catch (e) { console.warn('Civilian model failed to load:', specs[mi].file, e); }
      }
    }
    const WHITE = new THREE.Color(1, 1, 1), BURNT = new THREE.Color(0.17, 0.16, 0.15);
    const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    let focus = [], cams = [], frame = 0;
    function tick(t, extraFocus) {
      if (!built || !N) { grp.visible = false; if (frame++ % 30 === 0) for (const c of hit) OPFOR.debug.burn.hide((c.boat ? 'boat:' : 'civ:') + c.i, true); for (const q of boatParts) q.mesh.visible = false; wakes.visible = false; return; }
      grp.visible = true;
      if ((frame++ & 1) && !extraFocus.length) return;    // perf: traffic is updated at half the frame rate (every frame while a feed is open)
      if (frame % 10 < 2) {                  // where people are looking: main view centre (+ open feeds' aim points)
        const r = canvas.getBoundingClientRect(), p = pick(r.left + r.width / 2, r.top + r.height / 2);
        const dist = p ? Math.hypot(camera.position.x - p.x, camera.position.z - p.z, camera.position.y - heightAt(p.x, p.z) * ex) : 3000;
        focus = (p ? [{ x: p.x, z: p.z, r: Math.min(900, Math.max(250, dist * 0.6)) }] : []).concat(extraFocus || []);
        cams = [camera.position].concat((extraFocus || []).map(f => f.cam).filter(Boolean));
      }
      const near = [];
      for (const mesh of silhouettes) mesh.count = 0;
      for (const m of parts) for (const q of m) q.mesh.count = 0;
      for (let i = 0; i < N; i++) {
        const c = cars[i], p = posOf(c, t);
        let best = Infinity; for (const f of focus) { const d = Math.hypot(p.x - f.x, p.z - f.z) / f.r; if (d < best) best = d; }
        c.cx = p.x; c.cz = p.z; c.chd = p.hd; if (p.cl !== undefined) c.cl = p.cl;
        if (best <= 1) {
          if (LITE) drawSilhouette(c, t); else near.push([best, c]);
          continue;
        }
        let far = true; for (const k of cams) if (Math.hypot(p.x - k.x, p.z - k.z) < FAR_R) { far = false; break; }
        if (far) continue;
        drawSilhouette(c, t);
      }
      near.sort((a, b) => a[0] - b[0]);
      near.forEach(([, c], j) => {
        const pp = parts[c.mi];
        if (j >= NEAR_CAP || !pp.length || pp[0].mesh.count >= NEAR_CAP) { drawSilhouette(c, t); return; }
        place(c); const burnt = c.st && t >= c.st.t;
        for (const q of pp) { M2.multiplyMatrices(M, q.local); q.mesh.setColorAt(q.mesh.count, burnt ? BURNT : WHITE); q.mesh.setMatrixAt(q.mesh.count++, M2); }
      });
      for (const m of parts) for (const q of m) { q.mesh.visible = q.mesh.count > 0; sendInst(q.mesh); }
      if (frame % 30 === 0) for (const c of hit) OPFOR.debug.burn.hide((c.boat ? 'boat:' : 'civ:') + c.i, c.i >= (c.boat ? NBt : N));   // a lower setting hides its wrecks' fires too
      drawBoats(t);
      for (const mesh of silhouettes) { mesh.visible = mesh.count > 0; sendInst(mesh); }
    }
    function place(c) { P.set(c.cx, (heightAt(c.cx, c.cz) + ROAD_LIFT[c.cl]) * ex, c.cz); Q.setFromAxisAngle(Y, c.chd); S.set(1, 1, 1); M.compose(P, Q, S); }
    function drawSilhouette(c, t) {
      const mesh = silhouettes[c.profile], k = mesh.count++, sp = specs[c.mi]; P.set(c.cx, (heightAt(c.cx, c.cz) + ROAD_LIFT[c.cl]) * ex, c.cz); Q.setFromAxisAngle(Y, c.chd); S.set(sp.W, sp.H, sp.L);
      M.compose(P, Q, S); mesh.setMatrixAt(k, M); mesh.setColorAt(k, c.st && t >= c.st.t ? BURNT : sp.paint);
    }
    // ---- boats (Lee, 2026-11-03): fishing boats offshore, under the same Civilians setting. About half lie at anchor
    //      (gently swinging), the rest motor between random offshore points. Kept 150 m+ off the shore; paths stay on water.
    //      Same rules as cars: seeded, a fixed function of the clock, trackable, and they can be struck (soft) and burn.
    const BOATS = { off: 0, sparse: 6, normal: 14, rush: 28 }, BOAT_KN = [4, 8], BOAT_DRAFT = 1.4, BOAT_YAW = Math.PI;   // bow is -Z in the file
    const boats = []; let NBt = 0, boatParts = [];
    const wet = (x, z) => Math.abs(x) < HW - 50 && Math.abs(z) < HH - 50 && OPFOR.debug.waterAt(x, z);
    const offshore = (x, z) => { if (!wet(x, z)) return false; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (!wet(x + Math.cos(a) * 150, z + Math.sin(a) * 150)) return false; } return true; };
    const clearRun = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 40); for (let k = 1; k < n; k++) if (!offshore(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return false; return true; };
    function buildBoats() {
      const r = rng(0xB0A75); boats.length = 0;
      for (let i = 0, tries = 0; boats.length < BOATS.rush && tries < 20000; tries++) {
        const x = (r() * 2 - 1) * HW, z = (r() * 2 - 1) * HH; if (!offshore(x, z)) continue;
        const b = { i: boats.length, boat: true, x, z, hd: r() * Math.PI * 2, anchored: r() < 0.5, seed: (0xB0A75 + boats.length * 104729) >>> 0 };
        if (!b.anchored) { b.v = (BOAT_KN[0] + r() * (BOAT_KN[1] - BOAT_KN[0])) * 0.5144; boatPath(b); }
        boats.push(b);
      }
    }
    function boatPath(b) { b.r = rng(b.seed); b.wp = [{ x: b.x, z: b.z, s: 0 }]; }
    function boatNext(b) {                       // next waypoint: 0.8–3 km away, straight run over open water
      const p = b.wp[b.wp.length - 1];
      for (let k = 0; k < 40; k++) {
        const a = b.r() * Math.PI * 2, d = 800 + b.r() * 2200, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        if (offshore(x, z) && clearRun(p.x, p.z, x, z)) { b.wp.push({ x, z, s: p.s + d }); return; }
      }
      b.wp.push({ x: p.x + 1, z: p.z, s: p.s + 1 });                       // boxed in: idle in place
    }
    function boatPos(b, t) {
      if (b.st && t >= b.st.t) return b.st;
      if (b.anchored) return { x: b.x, z: b.z, hd: b.hd + 0.25 * Math.sin(t / 47 + b.i) };   // swinging at anchor
      const s = b.v * t;
      if (s < b.wp[0].s) boatPath(b);
      while (b.wp.length < 2 || b.wp[b.wp.length - 1].s < s) boatNext(b);
      while (b.wp.length > 3 && b.wp[1].s < s) b.wp.shift();
      let k = 1; while (k < b.wp.length - 1 && b.wp[k].s < s) k++;
      const A = b.wp[k - 1], B = b.wp[k], f = (s - A.s) / ((B.s - A.s) || 1);
      return { x: A.x + (B.x - A.x) * f, z: A.z + (B.z - A.z) * f, hd: Math.atan2(B.x - A.x, B.z - A.z) };
    }
    async function loadBoat() {
      try {
        const gl = await new Promise((res, rej) => new THREE.GLTFLoader().load('data/m11.bin', res, undefined, rej));
        gl.scene.updateMatrixWorld(true);
        gl.scene.traverse(o => { if (!o.isMesh) return;
          const m = new THREE.InstancedMesh(o.geometry, o.material, BOATS.rush); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          for (let k = 0; k < BOATS.rush; k++) m.setColorAt(k, WHITE);   // before count = 0 (see the cars)
          m.count = 0; m.frustumCulled = false;
          grp.add(m); boatParts.push({ mesh: m, local: o.matrixWorld.clone() }); });
      } catch (e) { console.warn('Boat model failed to load:', e); }
    }
    // V wake: one flat textured quad per moving boat (Kelvin arms ~19 deg + a foam centre line), all in one draw call
    const WAKE_L = 80, WAKE_W = 2 * WAKE_L * Math.tan(19.5 * Math.PI / 180);
    const wakeTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d');
      const fade = g.createLinearGradient(0, 0, 0, 256); fade.addColorStop(0, 'rgba(240,246,248,0.95)'); fade.addColorStop(1, 'rgba(240,246,248,0)');
      g.strokeStyle = fade; g.lineCap = 'round';
      g.lineWidth = 7; g.beginPath(); g.moveTo(64, 4); g.lineTo(6, 252); g.moveTo(64, 4); g.lineTo(122, 252); g.stroke();   // arms
      g.lineWidth = 16; g.globalAlpha = 0.7; g.beginPath(); g.moveTo(64, 4); g.lineTo(64, 200); g.stroke();                // churned centre
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; })();
    const wakeGeo = new THREE.PlaneGeometry(WAKE_W, WAKE_L); wakeGeo.rotateX(-Math.PI / 2); wakeGeo.translate(0, 0, WAKE_L / 2);   // apex at the origin, trailing +Z
    const wakes = new THREE.InstancedMesh(wakeGeo, new THREE.MeshBasicMaterial({ map: wakeTex, transparent: true, depthWrite: false }), BOATS.rush);
    wakes.count = 0; wakes.frustumCulled = false; wakes.renderOrder = 2; grp.add(wakes);
    function drawBoats(t) {
      for (const q of boatParts) q.mesh.count = 0;
      wakes.count = 0;
      for (let i = 0; i < NBt; i++) {
        const b = boats[i], p = boatPos(b, t);
        let far = true; for (const k of cams) if (Math.hypot(p.x - k.x, p.z - k.z) < FAR_R * 1.7) { far = false; break; }
        if (far) continue;
        P.set(p.x, -BOAT_DRAFT, p.z); Q.setFromAxisAngle(Y, p.hd + BOAT_YAW); S.set(1, 1, 1); M.compose(P, Q, S);
        const burnt = b.st && t >= b.st.t;
        for (const q of boatParts) { M2.multiplyMatrices(M, q.local); q.mesh.setColorAt(q.mesh.count, burnt ? BURNT : WHITE); q.mesh.setMatrixAt(q.mesh.count++, M2); }
        if (!b.anchored && !burnt) {               // wake from the stern, pointing back along the track
          const fx = Math.sin(p.hd), fz = Math.cos(p.hd);
          P.set(p.x - fx * 7.5, 0.3, p.z - fz * 7.5); Q.setFromAxisAngle(Y, p.hd + Math.PI); M.compose(P, Q, S); wakes.setMatrixAt(wakes.count++, M);
        }
      }
      wakes.visible = wakes.count > 0; sendInst(wakes);
      for (const q of boatParts) { q.mesh.visible = q.mesh.count > 0; sendInst(q.mesh); }
    }

    // ---- for UAS tracking: civilians near a point, as stand-ins the camera can follow like an enemy vehicle
    const proxies = new Map();
    function proxy(c) {
      let o = proxies.get(c.i); if (o) return o;
      o = { parent: grp, visible: true, userData: { t: 'civ', civ: c.i }, getWorldPosition: v => { const p = posOf(c, FIRES.debug.simT); return v.set(p.x, heightAt(p.x, p.z) * ex + 0.7, p.z); } };
      proxies.set(c.i, o); return o;
    }
    function near(x, z, R) {
      const out = [], t = FIRES.debug.simT;
      for (let i = 0; i < N; i++) { const c = cars[i], p = posOf(c, t), dd = Math.hypot(p.x - x, p.z - z); if (dd <= R) out.push({ m: proxy(c), dd }); }
      for (let i = 0; i < NBt; i++) { const b = boats[i], p = boatPos(b, t), dd = Math.hypot(p.x - x, p.z - z); if (dd <= R) out.push({ m: boatProxy(b), dd }); }
      return out;
    }
    function boatProxy(b) {
      let o = proxies.get('b' + b.i); if (o) return o;
      o = { parent: grp, visible: true, userData: { t: 'civ', boat: b.i }, getWorldPosition: v => { const p = boatPos(b, FIRES.debug.simT); return v.set(p.x, 1.5, p.z); } };
      proxies.set('b' + b.i, o); return o;
    }

    // ---- Display → Civilians
    async function set(lv) {
      level = lv; N = (LEVELS.find(l => l[0] === lv) || LEVELS[0])[2]; NBt = BOATS[lv] || 0;
      for (const [k] of LEVELS) { const b = document.getElementById('cv-' + k); if (b) b.setAttribute('aria-pressed', String(k === lv)); }
      if (N && !specs) specs = (await load('civ/civ.json', 'json')).vehicles;
      if (N && !built && ROADNET) build();
    }
    for (const [k] of LEVELS) { const b = document.getElementById('cv-' + k); if (b) b.addEventListener('click', () => set(k)); }
    const prevRN = onRoadNet; onRoadNet = () => { if (prevRN) prevRN(); if (N && specs && !built) build(); };
    set(level);
    // room: a tracked civilian travels as { civ: i } or { boat: i }; this finds the same car or boat here
    const proxyOf = (i, boat) => boat ? (boats[i] ? boatProxy(boats[i]) : null) : (cars[i] ? proxy(cars[i]) : null);
    const hits = () => [...cars.filter(c => c.st).map(c => ({ civ: c.i, boat: false, t: c.st.t })), ...boats.filter(b => b.st).map(b => ({ civ: b.i, boat: true, t: b.st.t }))];
    return { tick, near, set, vehiclesAt, strike, proxyOf, hits, debug: { cars, boats, BOATS, boatPos, get NBt() { return NBt; }, LEVELS, PARKED, KMH, FAR_R, NEAR_CAP, get N() { return N; }, get level() { return level; }, posOf, grp, get parts() { return parts; } } };
  })();
  window.__civ = CIV.debug;

  // ---- UAS: friendly loitering munitions / one-way-attack drones.
  //      Launch points come from the scenario file (data/uas.json); the instructor can add more.
  //      Drones fly themselves (an orbit the operator can move); students run the camera in pop-out feed windows.
  //      Flight is stepped from the sim clock. No handoff. Impacts roll damage in the DAMAGE module.
  //      Rule (Lee): give students nothing they would not have outside the sim. The trainer never flags
  //      targets; marks are a grid, a time and the student's own note.
  const UAS = (function () {
    const $ = id => document.getElementById(id);
    // Camera tiers (Lee, 2026-11-01): ISR sharpest with the most zoom; attack Altius degraded; Switchblade worst.
    // These are training choices, not published figures (neither maker publishes camera specs).
    // res = render scale before upscaling, noise = static strength, blur px, fov range deg, drop = chance a frame freezes.
    const CAM = {
      isr:    { res: 1,    noise: 0,    blur: 0,   fovMin: 0.5, fovMax: 60, drop: 0 },
      attack: { res: 0.55, noise: 0.08, blur: 0.5, fovMin: 2,   fovMax: 50, drop: 0 },
      sb:     { res: 0.35, noise: 0.16, blur: 0.9, fovMin: 5,   fovMax: 45, drop: 0.03 }
    };
    // Variants. Published where noted (see project doc claude/trainer-owa-uas.md); the rest are estimates.
    //  speed = transit m/s, loiter = speed once on station (max-endurance), dive m/s, endur s, alt m above ground,
    //  r orbit radius m, turn deg/s, burst = blast size. No limit on how many launch (Lee, 2026-11-02: the instructor limits them).
    //  Altius: Anduril publishes no speeds; transit 33 / loiter 22 m/s are estimates (the older Altius-600 is quoted at
    //  60 km/h cruise, 90 km/h max). Altius height 610 m = Lee's ~2,000 ft AGL assumption. Switchblade 200 m = its
    //  published 650 ft AGL operating height; its published loiter speed is 113 km/h (31 m/s).
    const S600 = [1.24, 0.6, 0.53];      // the model is an Altius-700; the 600s are ~1.0 m long, ~2.54 m span
    const TYPES = {
      altius_isr:  { fam: 'altius', label: 'Altius ISR',  short: 'ISR',  model: 'data/m08.bin', scale: S600, speed: 33, loiter: 22, dive: 0,  endur: 3.5 * 3600, alt: 610, r: 1000, turn: 12, cam: 'isr',    burst: 0,    recover: true },
      altius_600m: { fam: 'altius', label: 'Altius 600M', short: '600M', model: 'data/m08.bin', scale: S600, speed: 33, loiter: 22, dive: 60, endur: 90 * 60,    alt: 610, r: 700,  turn: 12, cam: 'attack', burst: 0.45 },
      altius_700m: { fam: 'altius', label: 'Altius 700M', short: '700M', model: 'data/m08.bin', scale: null, speed: 33, loiter: 22, dive: 65, endur: 75 * 60,    alt: 610, r: 700,  turn: 10, cam: 'attack', burst: 0.85 },
      // Switchblade 300 (anti-personnel) and 600 (anti-armour), split 2026-11-15. The 300: published ~101 km/h cruise
      // (28 m/s), 160 km/h dash (44 m/s), ~20 min endurance, ~0.5 m long (model scaled 0.4); height, orbit, turn, burst guessed.
      switchblade_300: { fam: 'switchblade', label: 'Switchblade 300', short: 'SB300', model: 'data/m09.bin', scale: [0.4, 0.4, 0.4], speed: 28, dive: 44, endur: 20 * 60, alt: 150, r: 250, turn: 22, cam: 'sb', burst: 0.35, waveoff: true },
      switchblade_600: { fam: 'switchblade', label: 'Switchblade 600', short: 'SB600', model: 'data/m09.bin', scale: null, speed: 31, dive: 51, endur: 40 * 60, alt: 200, r: 350, turn: 18, cam: 'sb', burst: 0.6, waveoff: true },
      lucas:       { fam: 'lucas', label: 'LUCAS', short: 'LUCAS', model: 'data/m10.bin', scale: null, speed: 51, dive: 60, endur: 6 * 3600, alt: 1000, r: 0, turn: 8, cam: null, burst: 0.9, gps: true }
    };
    const FAMS = { altius: 'Altius', switchblade: 'Switchblade', lucas: 'LUCAS' };
    const famTypes = f => Object.keys(TYPES).filter(k => TYPES[k].fam === f);
    // Easy mode (Lee, 2026-11-15; set false to undo): Strike needs a tracked vehicle, not a stare point.
    const STRIKE_TRACK_ONLY = true;
    const NEED_TRACK = 'Track a vehicle first: press Track, then click the vehicle in the video (or Shift-click it).';
    const TURNAROUND = 10 * 60;           // a recovered ISR leaves the In Flight list after this long
    const FEED_W = 800, FEED_H = 500, MAX_FEEDS_PER_FRAME = 4;
    const lps = [], drones = [], marks = [];
    let nextId = 1, armed = null, rr = 0;
    const simT = () => FIRES.debug.simT;
    const fmt = s => { s = Math.max(0, Math.floor(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
    const gy = (x, z) => heightAt(x, z) * ex;
    // gs: the top surface a sensor sees — roof if there is a building, else ground (buildings count even when hidden in Display)
    const gs = (x, z) => { const g = heightAt(x, z), r = CITY.roofAt(x, z, true); return (r !== null && r > g ? r : g) * ex; };
    function los(o, p) {                       // clear line from o to p (world), blocked by buildings or terrain; last 3 m ignored
      const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z, L = Math.hypot(dx, dy, dz), n = Math.ceil(L / 5);
      for (let k = 1; k < n; k++) { const f = k / n; if (L * (1 - f) < 3) break; const x = o.x + dx * f, z = o.z + dz * f; if (o.y + dy * f < gs(x, z) - 0.5) return false; }
      return true;
    }
    const MASK_LOSE = 2;                       // seconds a tracked vehicle can be masked before the track drops
    const gridAt = (x, z) => FIRES.debug.toGrid(CE + x, CN - z) || '—';
    const onMap = (x, z) => Math.abs(x) <= HW && Math.abs(z) <= HH;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const wrapPi = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
    function msg(id, text, cls) { const el = $(id); el.textContent = text; el.className = 'msg' + (cls ? ' ' + cls : ''); }

    // ---- 3D: models (loaded once, cloned per drone), map overlays (hidden from feeds)
    const tmpl = {};
    const models = new THREE.Group(), ui = new THREE.Group(); models.name = 'UAS models'; ui.name = 'UAS overlays'; scene.add(models, ui);
    function body(type) { const T = TYPES[type], m = tmpl[T.model]; if (!m) return null; const c = m.clone(); if (T.scale) c.scale.set(T.scale[0], T.scale[1], T.scale[2]); return c; }
    if (THREE.GLTFLoader) for (const url of new Set(Object.values(TYPES).map(t => t.model))) new THREE.GLTFLoader().load(url, gl => {
      tmpl[url] = gl.scene;
      for (const d of drones) if (TYPES[d.type].model === url && !d.obj.children.length) d.obj.add(body(d.type));
    }, undefined, e => console.warn('UAS model failed to load:', url, e));
    const uasSymTex = {};
    function symTex(label, lp) {           // friendly frame: a launcher square, or a small aircraft chevron
      const k = lp ? 'lp' : 'uav';
      if (uasSymTex[k]) return uasSymTex[k];
      const c = document.createElement('canvas'); c.width = 384; c.height = 128; const g = c.getContext('2d');
      g.fillStyle = SYM_FILL; g.strokeStyle = SYM_EDGE; g.lineWidth = 5;
      if (lp) { g.fillRect(162, 10, 60, 50); g.strokeRect(162, 10, 60, 50); g.beginPath(); g.moveTo(172, 50); g.lineTo(192, 22); g.lineTo(212, 50); g.stroke(); }
      else { g.beginPath(); g.moveTo(192, 10); g.lineTo(222, 58); g.lineTo(192, 46); g.lineTo(162, 58); g.closePath(); g.fill(); g.stroke(); }
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return uasSymTex[k] = t;
    }
    function sprite(label, lp) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: symTex(label, lp), depthTest: false, transparent: true, sizeAttenuation: false }));
      const k = lp ? SYM_K : SYM_K * 0.88; s.scale.set(384 * k, 128 * k, 1); s.renderOrder = 12; ui.add(s); symTag(s, label); return s;
    }
    // IDENT (Lee, 2026-11-02): pans the map to a UAS and flashes three expanding gold rings on its symbol, like a
    // radar ident. Runs on the real clock, so it works while paused.
    const identTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      g.lineWidth = 14; g.strokeStyle = 'rgba(10,14,10,.7)'; g.beginPath(); g.arc(64, 64, 52, 0, 2 * Math.PI); g.stroke();
      g.lineWidth = 7; g.strokeStyle = '#ffd25a'; g.stroke(); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; })();
    function ident(d) {
      const t = controls.target, nx = d.pos.x, nz = d.pos.z, ny = gy(nx, nz);
      camera.position.x += nx - t.x; camera.position.z += nz - t.z; t.set(nx, ny, nz);   // pan: keep the view's angle and height
      if (!d.identRing) { d.identRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: identTex, depthTest: false, transparent: true, sizeAttenuation: false })); d.identRing.renderOrder = 13; ui.add(d.identRing); }
      d.identT0 = performance.now();
    }
    function identTick() {
      const now = performance.now();
      for (const d of drones) {
        const r = d.identRing; if (!r) continue;
        const u = (now - d.identT0) / 1800;
        if (u >= 1 || d.state !== 'fly') { ui.remove(r); r.material.dispose(); d.identRing = null; continue; }
        const k = (u * 3) % 1, sz = 0.025 + 0.09 * k;                       // three pulses, each growing and fading
        r.scale.set(sz, sz, 1); r.material.opacity = 1 - k; r.visible = !obs;
        r.position.copy(d.sym.position);
      }
    }
    // overlays: thick lines (friendly blue for flight paths, gold for the camera), all hidden from the feeds
    function polyline(pts, color, loop, width, o) { const l = fatLine(pts, fatMat(color, width || 3, o), loop); l.renderOrder = 11; ui.add(l); return l; }
    function setLine(l, pts, loop) {
      const segs = loop ? pts.length : pts.length - 1, g = l.geometry;
      const sAttr = g && g.attributes.instanceStart, dAttr = g && g.attributes.instanceDistanceStart;
      if (segs > 0 && sAttr && sAttr.data && sAttr.data.array.length === segs * 6) {
        const arr = sAttr.data.array, darr = dAttr && dAttr.data && dAttr.data.array.length === segs * 2 ? dAttr.data.array : null;
        let dist = 0;
        for (let i = 0; i < segs; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length], o = i * 6;
          arr[o] = a.x; arr[o + 1] = a.y; arr[o + 2] = a.z; arr[o + 3] = b.x; arr[o + 4] = b.y; arr[o + 5] = b.z;
          if (darr) { darr[i * 2] = dist; dist += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); darr[i * 2 + 1] = dist; }
        }
        sAttr.data.needsUpdate = true;
        if (darr) dAttr.data.needsUpdate = true;
        g.computeBoundingBox(); g.computeBoundingSphere();
        return;
      }
      const a = []; for (const p of loop ? [...pts, pts[0]] : pts) a.push(p.x, p.y, p.z);
      l.geometry.dispose(); l.geometry = new THREE.LineGeometry(); l.geometry.setPositions(a); l.computeLineDistances();
    }
    function dropObj(o) { if (!o) return; if (o.isLine2) return dropFat(o); ui.remove(o); models.remove(o); o.geometry && o.geometry.dispose(); o.material && o.material.dispose && o.material.dispose(); }
    function footFill() {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xd6b25a, transparent: true, opacity: 0.18, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 10; m.frustumCulled = false; ui.add(m); return m;
    }
    const FT = 0.3048, ft = m => Math.round(m / FT / 100) * 100, ftStr = m => ft(m).toLocaleString('en-US') + ' ft';

    // ---- ground hits: march a ray to the terrain (same idea as the map pick)
    function rayGround(o, d, maxT, step) {
      maxT = maxT || 25000; step = step || 6;
      let prev = 0;
      for (let t = step; t < maxT; t += step) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (y <= gs(x, z)) {                     // roofs and walls stop the ray, not just the ground
          let lo = prev, hi = t;
          for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (o.y + d.y * mid <= gs(o.x + d.x * mid, o.z + d.z * mid)) hi = mid; else lo = mid; }
          return new THREE.Vector3(o.x + d.x * hi, o.y + d.y * hi, o.z + d.z * hi);
        }
        prev = t;
        if (y < -50) break;
      }
      return null;
    }

    // ---- launch points: one per family; any number of each variant can launch from it
    function addLP(fam, x, z, name) {
      const n = lps.filter(l => l.fam === fam).length + 1;
      const lp = { id: nextId++, fam, name: uniqueName(name || (FAMS[fam] + (n > 1 ? ' ' + n : ''))), x, z };
      lp.sprite = sprite(lp.name, true); lp.sprite.position.set(x, gy(x, z) + 40, z);
      lps.push(lp); FIRES.log('Placed ' + lp.name + ' launch point at ' + gridAt(x, z) + (onMap(x, z) ? '' : ' (off the map)')); lpsChanged(); return lp;
    }
    // Move and remove (Lee, 2026-11-11). A drone keeps a link to its launch point (d.lp), read live, so a move just
    // redirects anything recovering. A removal re-homes its drones to the nearest launch point of the same family;
    // with none left d.lp is null: Recover is greyed and the drone flies on until tasked or out of endurance.
    function uniqueName(name, skip) { let s = name, i = 2; while (lps.some(l => l !== skip && l.name === s)) s = name + ' ' + i++; return s; }
    function lpsChanged() { draw(); saveLPs(); FIRES.lpsChanged(); }
    const LP_ON_MAP = 'Altius and Switchblade launch points must be on the map.';
    function moveLP(lp, x, z) {
      if (!onMap(x, z) && lp.fam !== 'lucas') return LP_ON_MAP;
      lp.x = x; lp.z = z; lp.sprite.position.set(x, gy(x, z) + 40, z);
      for (const d of drones) if (d.lp === lp && d.state === 'fly' && d.task.kind === 'recover') drawTask(d);
      FIRES.log('Moved ' + lp.name + ' launch point to ' + gridAt(x, z) + (onMap(x, z) ? '' : ' (off the map)')); lpsChanged(); return '';
    }
    function heir(lp) {           // nearest other launch point of the same family
      let best = null, bd = Infinity;
      for (const l of lps) if (l !== lp && l.fam === lp.fam) { const dd = Math.hypot(l.x - lp.x, l.z - lp.z); if (dd < bd) { bd = dd; best = l; } }
      return best;
    }
    function removeNote(lp) {     // '' when nothing in the air depends on it
      const a = drones.filter(d => d.lp === lp && d.state === 'fly' && TYPES[d.type].recover); if (!a.length) return '';
      const h = heir(lp), who = a.length === 1 ? a[0].name + ' is' : a.length + ' recoverable drones are';
      return who + ' airborne from ' + lp.name + (h ? ' and will re-home to ' + h.name : '. With no other ' + FAMS[lp.fam] + ' launch point, ' + (a.length === 1 ? 'it' : 'they') + ' cannot be recovered') + '.';
    }
    function removeLP(lp) {
      if (!lps.includes(lp)) return;
      const h = heir(lp);
      for (const d of drones) {
        if (d.lp !== lp) continue;
        d.lp = h;
        if (d.state !== 'fly') continue;
        if (TYPES[d.type].recover) FIRES.log(d.name + (h ? ' re-homed to ' + h.name : ' has no launch point to recover to'));
        if (d.task.kind === 'recover') { if (h) drawTask(d); else setTask(d, { kind: 'orbit', cx: d.pos.x, cz: d.pos.z, r: TYPES[d.type].r }); }
      }
      dropObj(lp.sprite); lps.splice(lps.indexOf(lp), 1); FIRES.log('Removed ' + lp.name + ' launch point'); lpsChanged();
    }
    // a Remove button that asks once when drones depend on the launch point; say(text, cls) shows the warning.
    // The ask lives on the launch point for 6 s (real clock), so the UAS panel's periodic redraw keeps it.
    function lpRemoveBtn(lp, say) {
      const b = document.createElement('button'), asked = () => lp.rmAsk && performance.now() - lp.rmAsk < 6000;
      b.textContent = asked() ? 'Confirm' : 'Remove';
      b.addEventListener('click', () => {
        const n = removeNote(lp);
        if (n && !asked()) { lp.rmAsk = performance.now(); b.textContent = 'Confirm'; say(n + ' Press Confirm to remove.', 'arm'); setTimeout(() => { if (lps.includes(lp)) { draw(); FIRES.lpsChanged(); } }, 6100); return; }
        removeLP(lp); say('Removed ' + lp.name + '.');
      });
      return b;
    }
    FIRES.linkUAS({ lps, moveLP, removeLP, lpRemoveBtn, LP_ON_MAP });
    const lpList = () => lps.map(l => ({ fam: l.fam, name: l.name, e: Math.round(CE + l.x), n: Math.round(CN - l.z) }));
    // Saved only once the start-up set is in, so a browser that never edits them keeps following data/uas.json
    let lpsReady = false;
    function saveLPs() { if (lpsReady && !NOSAVE) try { localStorage.setItem(STORE.lps, JSON.stringify(lpList())); } catch (e) {} }
    // Default set (Lee's KML v1.2 converted): { lps: [{ fam, name, e, n }] } (an old rounds field is ignored)
    let savedLPs = null; try { savedLPs = JSON.parse(localStorage.getItem(STORE.lps)); } catch (e) {}
    // Don't strand a previously saved exercise in a reload loop because of
    // one corrupt entry. Leave the stored copy alone until the user edits it.
    if (Array.isArray(savedLPs) && !validLPs(savedLPs)) {
      console.warn('Ignoring malformed saved launch points.');
      savedLPs = savedLPs.filter(validLP);
    }
    // a room's student starts with none: it gets the host's
    // Even a saved list must wait until the controls below are initialized.
    const initialLPs = NET.client ? Promise.resolve({ lps: [] }) :
      Array.isArray(savedLPs) ? Promise.resolve({ lps: savedLPs }) : load('uas.json', 'json');
    initialLPs.then(j => {
      if (!validLPs(j.lps)) throw new Error('Invalid launch point list');
      for (const l of j.lps) if (FAMS[l.fam]) { const p = toLocal(l.e, l.n); addLP(l.fam, p.x, p.z, l.name); }
    }).then(() => { lpsReady = true; BOOT.done('friendly'); }).catch(e => BOOT.error('friendly', e));

    // ---- drones
    function launch(lp, type, target) {
      const T = TYPES[type];
      if (T.gps && !target) return msg('uas-lmsg', 'Enter a target grid for ' + T.label + '.', 'bad');
      const n = drones.filter(d => d.type === type).length + 1;
      const d = { id: nextId++, type, name: T.label + ' ' + n, lp, t0: simT(), state: 'fly', why: '',
        pos: new THREE.Vector3(lp.x, gy(lp.x, lp.z) + 3, lp.z), hdg: 0, pitch: 0, alt: T.alt,
        task: T.gps ? { kind: 'gps', tx: target.x, tz: target.z } : { kind: 'orbit', cx: lp.x, cz: lp.z, r: T.r },
        cam: { mode: 'scan', az: 0, el: -0.6, fov: 30, sx: lp.x, sz: lp.z, trk: null, last: null },
        cam3: new THREE.PerspectiveCamera(30, FEED_W / FEED_H, 1, 30000), feed: null, armedStrike: 0 };
      if (T.gps) d.hdg = Math.atan2(target.x - lp.x, target.z - lp.z);
      d.obj = new THREE.Group(); const b = body(type); if (b) d.obj.add(b); models.add(d.obj);
      d.sym = sprite(d.name, false); d.foot = null; d.spiLine = null; d.taskLine = null;
      drones.push(d);
      FIRES.log(d.name + ' launched from ' + lp.name + (T.gps ? ' on ' + gridAt(target.x, target.z) + ', time of flight about ' + fmt(eta(d)) : ''), { k: 'launch' });
      drawTask(d); draw(); return d;
    }
    function eta(d) {          // seconds to impact for a GPS drone: cruise to the dive point, then the dive
      const T = TYPES[d.type], k = d.task;
      const tx = k.kind === 'gps' ? k.tx : k.lx, tz = k.kind === 'gps' ? k.tz : k.lz;
      const h = Math.hypot(tx - d.pos.x, tz - d.pos.z), agl = d.pos.y - gy(tx, tz);
      if (k.kind === 'strike') return Math.hypot(h, agl) / T.dive;
      const div = diveStart(d), cruise = Math.max(0, h - div);
      return cruise / T.speed + Math.hypot(Math.min(h, div), agl) / T.dive;
    }
    const diveStart = d => Math.max(250, (d.pos.y - gy(d.pos.x, d.pos.z)) * 0.45);   // ~65 deg dive from cruise height
    function setTask(d, task) { if (d.state !== 'fly') return; d.task = task; drawTask(d); draw(); }
    // flight paths are drawn at flight height, with a thin drop line to the ground where it helps
    // Display panel → UAS rows (Lee, 2026-11-02): what the god's-eye view draws for friendly UAS. Not saved between visits.
    const show = { sym: true, marks: true, orbits: true, routes: true, fov: true, spi: true, scan: true };
    for (const [id, key] of [['tg-u-sym', 'sym'], ['tg-u-marks', 'marks'], ['tg-u-orbit', 'orbits'], ['tg-u-route', 'routes'],
      ['tg-u-fov', 'fov'], ['tg-u-spi', 'spi'], ['tg-u-scan', 'scan']]) if (document.getElementById(id)) toggle(id, on => { show[key] = on; });
    function applyShow() {
      for (const d of drones) {
        if (d.taskLine) d.taskLine.visible = d.task.kind === 'orbit' ? show.orbits : show.routes;
        if (d.dropLine) d.dropLine.visible = show.orbits;
        if (d.foot) d.foot.visible = show.fov; if (d.footFill) d.footFill.visible = show.fov;
        if (d.spiLine) d.spiLine.visible = show.spi;
        if (d.state === 'fly' || d.state === 'falling') d.sym.visible = !obs && show.sym;
      }
      for (const lp of lps) if (lp.sprite) lp.sprite.visible = friendlyOn;     // launch points are friendly positions
      for (const mk of marks) if (mk.sprite) mk.sprite.visible = show.marks;
    }
    function scanArea(d) {                  // dashed gold circle: the disc Scan mode sweeps (same centre and radius as aim())
      if (!(show.scan && d.cam.mode === 'scan' && d.state === 'fly')) { if (d.scanLine) { dropObj(d.scanLine); d.scanLine = null; d.scanKey = null; } return; }
      const k = d.task; let cx, cz, R;
      if (k.kind === 'orbit') { cx = k.cx; cz = k.cz; R = k.r * 1.1; } else { cx = d.pos.x + Math.sin(d.hdg) * 700; cz = d.pos.z + Math.cos(d.hdg) * 700; R = 450; }
      const key = k.kind === 'orbit' ? cx + ',' + cz + ',' + R : null;
      if (d.scanLine && (key ? key === d.scanKey : uiTick % 10)) return;   // fixed area: once; area ahead of a transiting UAS: a few times a second
      const pts = [];
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R; pts.push(new THREE.Vector3(x, gy(x, z) + 5, z)); }
      if (d.scanLine) setLine(d.scanLine, pts, true); else d.scanLine = polyline(pts, 0xd6b25a, true, 1.5, { dashed: true, dashSize: 40, gapSize: 30, opacity: 0.85 });
      d.scanKey = key;
    }
    function drawTask(d) {
      dropObj(d.taskLine); dropObj(d.dropLine); d.taskLine = d.dropLine = null; const k = d.task;
      if (d.state !== 'fly') return;
      const BLUE = 0x6fb4ff;
      if (k.kind === 'orbit') {
        const y = gy(k.cx, k.cz) + d.alt, pts = [];
        for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; pts.push(new THREE.Vector3(k.cx + Math.cos(a) * k.r, y, k.cz + Math.sin(a) * k.r)); }
        d.taskLine = polyline(pts, BLUE, true, 3);
        d.dropLine = polyline([new THREE.Vector3(k.cx, y, k.cz), new THREE.Vector3(k.cx, gy(k.cx, k.cz), k.cz)], BLUE, false, 1.5, { dashed: true, dashSize: 25, gapSize: 25, opacity: 0.8 });
      } else if (k.kind === 'gps') {
        const dx = k.tx - d.pos.x, dz = k.tz - d.pos.z, h = Math.hypot(dx, dz), ds = Math.min(h, diveStart(d));
        const turn = new THREE.Vector3(k.tx - dx / h * ds, d.pos.y, k.tz - dz / h * ds);
        d.taskLine = polyline([d.pos.clone(), turn, new THREE.Vector3(k.tx, gy(k.tx, k.tz), k.tz)], 0xd6b25a, false, 3);
      } else if (k.kind === 'recover') d.taskLine = polyline([d.pos.clone(), new THREE.Vector3(d.lp.x, gy(d.lp.x, d.lp.z) + 20, d.lp.z)], BLUE, false, 3, { dashed: true, dashSize: 60, gapSize: 40 });
    }
    function clearOverlays(d) { dropObj(d.taskLine); dropObj(d.dropLine); dropObj(d.foot); dropObj(d.footFill); dropObj(d.spiLine); dropObj(d.scanLine); d.taskLine = d.dropLine = d.foot = d.footFill = d.spiLine = d.scanLine = null; d.obj.visible = false; d.sym.visible = false; }
    // why: what the feed, the UAS list and students see; logWhy (optional): the fuller line for the instructor's Logbook
    function kill(d, why, logWhy, ev) { d.state = 'dead'; d.why = why; clearOverlays(d); FIRES.log(d.name + ' ' + (logWhy || why), ev); draw(); }
    // out of endurance (Lee, 2026-11-02): power is lost and the airframe falls — gliding on briefly, then tumbling
    // nose-down to the ground while its feed breaks up; at the ground the feed shows static and SIGNAL LOST.
    // The warhead (600M/700M, Switchblade, LUCAS) is assumed safe — no detonation on the crash.
    function startFall(d) {
      const T = TYPES[d.type];
      clearOverlays(d); d.obj.visible = true; d.sym.visible = !obs;
      d.state = 'falling'; d.why = 'out of endurance, going down';
      d.fall = { t0: simT(), vh: T.loiter || T.speed, vy: 0, spin: (d.id % 2 ? 1 : -1) * (0.5 + (d.id * 0.37) % 0.6), roll: 0 };
      d.cam.mode = 'free'; d.cam.trk = null; d.cam.slew = null;    // the gimbal is dead: the view rides the airframe
      FIRES.log(d.name + ' out of endurance at ' + gridAt(d.pos.x, d.pos.z) + ': power lost, going down.'); draw();
    }
    function fallStep(d, dt) {
      const f = d.fall, c = d.cam;
      f.vh *= Math.exp(-0.35 * dt); f.vy = Math.max(f.vy - 9.8 * dt, -55);        // drag-limited fall (~55 m/s)
      const dh = f.spin * Math.min(1, (simT() - f.t0) / 4) * dt;                   // the spin builds over a few seconds
      d.hdg = wrapPi(d.hdg + dh); f.roll += dh * 2.5;
      d.pos.x += Math.sin(d.hdg) * f.vh * dt; d.pos.z += Math.cos(d.hdg) * f.vh * dt; d.pos.y += f.vy * dt;
      d.pitch = Math.atan2(-f.vy, Math.max(1, f.vh));
      c.az += dh; c.el += (-1.35 - c.el) * Math.min(1, 0.6 * dt);
      const g = gy(d.pos.x, d.pos.z);
      if (d.pos.y <= g) { d.pos.y = g; kill(d, 'out of endurance; crashed at ' + gridAt(d.pos.x, d.pos.z) + '.'); }
    }
    function land(d) {
      d.state = 'landed'; d.why = 'recovered at ' + d.lp.name; d.landedAt = simT(); clearOverlays(d);
      FIRES.log(d.name + ' recovered at ' + d.lp.name + '.'); draw();
    }
    function vehiclesNear(x, z, R) {          // OPFOR vehicles within R metres (ground distance), nearest first
      const out = [], v = new THREE.Vector3();
      for (const [, g] of OPFOR.debug.view.g) for (const m of g.meshes) if (m.visible && m.parent) { m.getWorldPosition(v); const dd = Math.hypot(v.x - x, v.z - z); if (dd <= R) out.push({ m, dd }); }
      out.push(...CIV.near(x, z, R));            // civilians can be tracked too: the camera cannot tell friend from foe
      return out.sort((a, b) => a.dd - b.dd);
    }
    function impact(d, p) {
      const r = DAMAGE.uasImpact('U' + d.id, d.type, p.x, p.z, simT());
      FIRES.blast(CE + r.x, CN - r.z, TYPES[d.type].burst, undefined, 'uas');
      const O = OPFOR.debug, nm = v => v.civ ? v.name.toUpperCase() : O.vName(v.g, v.i);
      const res = r.hits.length ? 'STRUCK ' + r.hits.map(h => nm(h.v) + ' (' + Math.round(h.d) + ' m)').join(', ')
        : r.near && r.near.d <= 30 ? Math.round(r.near.d) + ' m from ' + nm(r.near.v) + (r.near.v.struck ? ' (already struck)' : '')
          + (!r.near.v.struck && DAMAGE.pStrike(d.type, 'ztz96', 0) === 0 && r.near.v.type === 'ztz96' ? ', no effect on the tank' : ', not struck')
        : 'no vehicle within 30 m';
      kill(d, 'impact at ' + gridAt(r.x, r.z) + '.', 'impact at ' + gridAt(r.x, r.z) + ': ' + res + '.',
        { k: 'splash', hit: r.hits.length ? (r.hits.some(h => h.v.civ) ? 'civ' : 'struck') : null });   // timeline: the impact, plus a strike dot   // no BDA/PID on the feed (Lee, 2026-11-15)
    }
    function strikePoint(d) {
      const k = d.task;
      if (k.trk && k.trk.parent && k.trk.visible) { const v = new THREE.Vector3(); k.trk.getWorldPosition(v); k.lx = v.x; k.lz = v.z; return v; }
      return new THREE.Vector3(k.lx, gy(k.lx, k.lz) + 1, k.lz);
    }
    function commitStrike(d) {
      if (d.state !== 'fly' || !TYPES[d.type].burst) return;
      const c = d.cam;
      if (STRIKE_TRACK_ONLY ? !(c.mode === 'track' && c.trk) : c.mode !== 'stare' && c.mode !== 'track') return note(d, STRIKE_TRACK_ONLY ? NEED_TRACK : 'Stare at a point or track a vehicle first.');
      const trk = c.mode === 'track' ? c.trk : null;
      d.prevTask = d.task;
      setTask(d, { kind: 'strike', trk, lx: c.mode === 'track' && c.last ? c.last.x : c.sx, lz: c.mode === 'track' && c.last ? c.last.z : c.sz });
      FIRES.log(d.name + ' committed: terminal dive on ' + gridAt(d.task.lx, d.task.lz) + (trk ? ' (tracked vehicle)' : ''), { k: 'shot' });
    }
    function waveOff(d) {          // Switchblade: pull out of the dive and climb back to an orbit over the aim point
      const T = TYPES[d.type];
      if (!T.waveoff || d.state !== 'fly' || d.task.kind !== 'strike') return;
      const p = strikePoint(d);
      if (d.pos.distanceTo(p) < T.dive * 3) return note(d, 'Too late to wave off.');
      setTask(d, { kind: 'orbit', cx: p.x, cz: p.z, r: T.r }); d.pitch = 0;
      FIRES.log(d.name + ' waved off; climbing back to orbit over ' + gridAt(p.x, p.z)); note(d, 'Waved off.');
    }
    function recover(d) {
      if (!TYPES[d.type].recover || d.state !== 'fly' || !d.lp) return;
      setTask(d, { kind: 'recover' }); FIRES.log(d.name + ' returning to ' + d.lp.name + ' for recovery');
    }

    // ---- commands (multiplayer plan, Trainer/notes/trainer-multiplayer.md): every order that changes what a drone does,
    //      and every mark, goes through cmd(op, args). Args are plain data (ids and map x/z, never objects), so in a room a
    //      student's command can be sent to the host and run there. Solo: it runs here at once. The camera itself (slew,
    //      zoom, stare, track) stays with whoever is flying and will be shared as state, not as commands.
    const droneById = id => drones.find(d => d.id === id), lpById = id => lps.find(l => l.id === id);
    const OPS = {
      launch:  a => { const lp = lpById(a.lp); return lp ? launch(lp, a.type, a.target || null) : null; },
      orbit:   a => { const d = droneById(a.d); if (d && d.task.kind !== 'strike') setTask(d, { kind: 'orbit', cx: a.x, cz: a.z, r: a.r || d.task.r || TYPES[d.type].r }); },
      alt:     a => { const d = droneById(a.d); if (d) { d.alt = a.alt; drawTask(d); draw(); } },
      radius:  a => { const d = droneById(a.d); if (d && d.task.kind === 'orbit') { d.task.r = a.r; drawTask(d); } },
      strike:  a => { const d = droneById(a.d); if (d) commitStrike(d); },
      waveoff: a => { const d = droneById(a.d); if (d) waveOff(d); },
      recover: a => { const d = droneById(a.d); if (d) recover(d); },
      mark:    a => addMark(a.d == null ? null : droneById(a.d), a.x, a.z, a.note || '', a.by),
      unmark:  a => { const mk = marks.find(m => m.id === a.id); if (mk) { dropObj(mk.sprite); marks.splice(marks.indexOf(mk), 1); draw(); } },
      take:    a => { if (droneById(a.d)) { ctl.set(a.d, a.by); draw(); } },
      release: a => { if (ctl.get(a.d) === a.by) { ctl.delete(a.d); draw(); } }
    };
    // ---- control (Lee, 2026-11-11): anyone in a room can watch any feed; one person flies each UAS. Whoever launches it
    //      flies it; Take control takes a free one (the instructor can take any); Release frees it. Solo: always yours.
    //      Map: drone id -> callsign. No entry = free (the instructor's to fly).
    const ctl = new Map();
    const flier = d => ctl.get(d.id) || null;
    const mine = d => !NET.room || flier(d) === NET.cs || (NET.host && !flier(d));
    const ORDERS = new Set(['orbit', 'alt', 'radius', 'strike', 'waveoff', 'recover']);
    // run a command for callsign `by` (the host's own, or one a student sent); orders need control of that drone
    function runCmd(op, a, by) {
      if (!OPS[op]) return null;
      a = Object.assign({}, a, { by });
      if (ORDERS.has(op)) {
        const d = droneById(a.d); if (!d) return null;
        const f = ctl.get(d.id);
        if (by !== NET.cs ? f !== by : (f && f !== by)) return null;        // a student needs control; the instructor needs it free or theirs
        if (op === 'strike' && a.cam) applyCam(d, a.cam);                  // the flier's camera, exactly as it was when they pressed Strike
      }
      if (op === 'take' && by !== NET.cs && ctl.get(a.d) && ctl.get(a.d) !== by) return null;   // students take only a free UAS
      const r = OPS[op](a);
      if (op === 'launch' && r && NET.room) { ctl.set(r.id, by); draw(); }
      return r;
    }
    let sendCmd = null;          // set by the ROOM module: a student's commands go to the host instead of running here
    function cmd(op, a) {
      if (!OPS[op]) throw new Error('Unknown UAS command: ' + op);
      a = a || {};
      if (op === 'strike' && NET.room) { const d = droneById(a.d); if (d) a = Object.assign({}, a, { cam: serCam(d.cam) }); }
      return sendCmd ? sendCmd(op, a) : runCmd(op, a, NET.cs);
    }

    // ---- room: drone state as plain data. The host flies every drone and sends this; students mirror it and draw it.
    //      A tracked vehicle travels as { g, i } (enemy group id, vehicle index) or { civ, boat } (civilian).
    function trkRef(m) {
      if (!m) return null;
      if (m.userData && m.userData.t === 'civ') return m.userData.boat !== undefined ? { civ: m.userData.boat, boat: true } : { civ: m.userData.civ, boat: false };
      for (const [gid, v] of OPFOR.debug.view.g) { const i = v.meshes.indexOf(m); if (i >= 0) return { g: gid, i }; }
      return null;
    }
    function trkFind(r) {
      if (!r) return null;
      if (r.civ !== undefined) return CIV.proxyOf(r.civ, r.boat);
      const v = OPFOR.debug.view.g.get(r.g); return v ? v.meshes[r.i] || null : null;
    }
    const r1 = v => Math.round(v * 10) / 10;
    const serCam = c => ({ mode: c.mode, az: +c.az.toFixed(4), el: +c.el.toFixed(4), fov: +c.fov.toFixed(2), sx: r1(c.sx), sz: r1(c.sz), sy: c.sy == null ? null : r1(c.sy), trk: trkRef(c.trk), last: c.last ? { x: r1(c.last.x), z: r1(c.last.z) } : null });
    function applyCam(d, s) {
      const c = d.cam; c.mode = s.mode; c.az = s.az; c.el = s.el; c.fov = s.fov; c.sx = s.sx; c.sz = s.sz; c.sy = s.sy == null ? null : s.sy; c.last = s.last;
      c.trk = s.mode === 'track' ? trkFind(s.trk) : null; if (s.mode === 'track' && !c.trk) c.mode = 'stare';
      c.slew = null;
    }
    function serTask(k) { const o = Object.assign({}, k); if ('trk' in o) o.trk = trkRef(k.trk); if (o.pts) o.pts = o.pts.map(p => ({ x: r1(p.x), z: r1(p.z) })); return o; }
    function readTask(o) { const k = Object.assign({}, o); if ('trk' in k) k.trk = trkFind(o.trk); return k; }
    function serDrone(d) {
      return { id: d.id, type: d.type, name: d.name, lp: d.lp ? d.lp.id : null, t0: d.t0, state: d.state, why: d.why, landedAt: d.landedAt,
        pos: [r1(d.pos.x), r1(d.pos.y), r1(d.pos.z)], hdg: +d.hdg.toFixed(4), pitch: +d.pitch.toFixed(4), alt: d.alt,
        task: serTask(d.task), cam: serCam(d.cam), fall: d.fall ? { t0: d.fall.t0, roll: +d.fall.roll.toFixed(3) } : null };
    }
    const netState = () => ({ t: simT(), drones: drones.map(serDrone), ctl: [...ctl],
      lps: lps.map(l => ({ id: l.id, fam: l.fam, name: l.name, x: r1(l.x), z: r1(l.z) })),
      marks: marks.map(m => ({ id: m.id, t: m.t, x: m.x, z: m.z, by: m.by, note: m.note })) });
    // a student: make a mirror of a drone the host launched (the same object launch() builds, without the log)
    function mirror(s) {
      const T = TYPES[s.type];
      const d = { id: s.id, type: s.type, name: s.name, lp: lpById(s.lp), t0: s.t0, state: 'fly', why: '',
        pos: new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]), hdg: s.hdg, pitch: s.pitch, alt: s.alt, task: readTask(s.task),
        cam: { mode: 'scan', az: 0, el: -0.6, fov: 30, sx: s.pos[0], sz: s.pos[2], trk: null, last: null },
        cam3: new THREE.PerspectiveCamera(30, FEED_W / FEED_H, 1, 30000), feed: null, armedStrike: 0 };
      d.obj = new THREE.Group(); const b = body(s.type); if (b) d.obj.add(b); models.add(d.obj);
      d.sym = sprite(d.name, false); d.foot = null; d.spiLine = null; d.taskLine = null;
      drones.push(d); drawTask(d); return d;
    }
    function unmirror(d) {
      clearOverlays(d); dropObj(d.sym); models.remove(d.obj);
      if (d.feed && !d.feed.closed) d.feed.close();
      ctl.delete(d.id); camLast.delete(d.id); drones.splice(drones.indexOf(d), 1); draw();
    }
    let lastLPs = '', lastMarks = '';
    function applyNet(o) {
      const lj = JSON.stringify(o.lps);
      if (lj !== lastLPs) {                       // the instructor's launch points, with the host's ids
        lastLPs = lj;
        for (const lp of lps) dropObj(lp.sprite); lps.length = 0;
        for (const l of o.lps) { const lp = Object.assign({}, l); lp.sprite = sprite(lp.name, true); lp.sprite.position.set(lp.x, gy(lp.x, lp.z) + 40, lp.z); lps.push(lp); }
        for (const d of drones) d.lp = d.lp ? lpById(d.lp.id) : null;
        FIRES.lpsChanged();
      }
      const now = performance.now();
      // a mirror the host no longer has, or whose id now names another drone (a different launch): remove it (step 4)
      const want = new Map(o.drones.map(s => [s.id, s]));
      for (const d of drones.slice()) { const s = want.get(d.id); if (!s || s.type !== d.type || s.t0 !== d.t0) unmirror(d); }
      for (const s of o.drones) {
        let d = droneById(s.id); if (!d) d = mirror(s);
        d.net = { pos: new THREE.Vector3(s.pos[0], s.pos[1], s.pos[2]), t: o.t, prev: d.net, at: now };
        d.hdgNet = s.hdg; d.pitch = s.pitch; d.alt = s.alt; d.t0 = s.t0; d.landedAt = s.landedAt; d.why = s.why; d.lp = lpById(s.lp);
        if (s.fall) d.fall = Object.assign(d.fall || {}, s.fall);
        if (s.state !== d.state) {
          const was = d.state; d.state = s.state;
          if (s.state === 'fly') { d.obj.visible = true; drawTask(d); }
          else if (s.state === 'falling') { clearOverlays(d); d.obj.visible = true; }
          else if (was === 'fly' || was === 'falling') clearOverlays(d);
        }
        const tj = JSON.stringify(s.task);
        if (tj !== d.taskJ) { d.taskJ = tj; d.task = readTask(s.task); drawTask(d); }
        if (!mine(d) || !d.camSent) applyCam(d, s.cam);              // the flier's own camera stays theirs
        if (mine(d)) d.camSent = true;
      }
      const cj = JSON.stringify(o.ctl);
      if (cj !== JSON.stringify([...ctl])) { ctl.clear(); for (const [k, v] of o.ctl) ctl.set(k, v); draw(); }
      const mj = JSON.stringify(o.marks);
      if (mj !== lastMarks) {
        lastMarks = mj;
        for (const mk of marks) dropObj(mk.sprite); marks.length = 0;
        for (const m of [...o.marks].reverse()) addMark(null, m.x, m.z, m.note, m.by, m);
        draw();
      }
    }
    // a student: the camera of each drone they fly, when it has changed (sent to the host a few times a second)
    const camLast = new Map();
    function camOut() {
      const out = [];
      for (const d of drones) if (d.state === 'fly' && flier(d) === NET.cs) { const c = serCam(d.cam), j = JSON.stringify(c); if (camLast.get(d.id) !== j) { camLast.set(d.id, j); out.push({ d: d.id, cam: c }); } }
      return out;
    }
    // a student: move each mirror toward where the host says it is, projected on by its last known velocity
    function netMove() {
      const t = simT();
      for (const d of drones) {
        const n = d.net; if (!n) continue;
        let px = n.pos.x, py = n.pos.y, pz = n.pos.z;
        if (n.prev && n.t > n.prev.t && d.state === 'fly') {
          const k = Math.min(1, Math.max(0, t - n.t)) / (n.t - n.prev.t);      // project at most 1 s ahead
          px += (n.pos.x - n.prev.pos.x) * k; py += (n.pos.y - n.prev.pos.y) * k; pz += (n.pos.z - n.prev.pos.z) * k;
        }
        const far = Math.hypot(px - d.pos.x, pz - d.pos.z) > 300, a = far ? 1 : 0.25;
        d.pos.x += (px - d.pos.x) * a; d.pos.y += (py - d.pos.y) * a; d.pos.z += (pz - d.pos.z) * a;
        if (d.hdgNet !== undefined) d.hdg = wrapPi(d.hdg + wrapPi(d.hdgNet - d.hdg) * a);
      }
    }

    // ---- flight: steered toward a target point, limited turn rate, eased to the set height
    function steer(d, tx, tz, dt, spd) {
      const T = TYPES[d.type], want = Math.atan2(tx - d.pos.x, tz - d.pos.z), maxT = T.turn * Math.PI / 180 * dt;
      spd = spd || T.speed; d.spd = spd;
      d.hdg = wrapPi(d.hdg + clamp(wrapPi(want - d.hdg), -maxT, maxT));
      d.pos.x += Math.sin(d.hdg) * spd * dt; d.pos.z += Math.cos(d.hdg) * spd * dt;
    }
    function step(d, dt) {
      const T = TYPES[d.type];
      if (d.state === 'landed') { if (simT() - d.landedAt >= TURNAROUND) { d.state = 'ready'; draw(); } return; }
      if (d.state === 'falling') return fallStep(d, dt);
      if (d.state !== 'fly') return;
      if (simT() - d.t0 > T.endur) return startFall(d);
      if (!d.warned && T.endur - (simT() - d.t0) < 300) { d.warned = true; FIRES.log(d.name + ': 5 minutes of endurance left.'); }
      const k = d.task;
      if (k.kind === 'strike') {
        const p = strikePoint(d), dx = p.x - d.pos.x, dy = p.y - d.pos.y, dz = p.z - d.pos.z, L = Math.hypot(dx, dy, dz), s = T.dive * dt;
        if (L <= s + 3 || d.pos.y <= gy(d.pos.x, d.pos.z)) return impact(d, p);
        d.pos.x += dx / L * s; d.pos.y += dy / L * s; d.pos.z += dz / L * s;
        d.hdg = Math.atan2(dx, dz); d.pitch = Math.atan2(-dy, Math.hypot(dx, dz)); return;
      }
      d.pitch = 0;
      if (k.kind === 'gps') {
        if (Math.hypot(k.tx - d.pos.x, k.tz - d.pos.z) <= diveStart(d)) { d.task = { kind: 'strike', trk: null, lx: k.tx, lz: k.tz }; drawTask(d); return step(d, dt); }
        steer(d, k.tx, k.tz, dt);
      } else if (k.kind === 'recover') {
        const h = Math.hypot(d.lp.x - d.pos.x, d.lp.z - d.pos.z), agl = d.pos.y - gy(d.pos.x, d.pos.z);
        if (h < 120 && agl < 40) return land(d);
        if (h > 150) steer(d, d.lp.x, d.lp.z, dt);
        else { d.pos.x += (d.lp.x - d.pos.x) * Math.min(1, dt * 0.5); d.pos.z += (d.lp.z - d.pos.z) * Math.min(1, dt * 0.5); }
        const wantY = gy(d.pos.x, d.pos.z) + (h < 1500 ? Math.max(5, h * 0.25) : d.alt);
        d.pos.y += clamp(wantY - d.pos.y, -8 * dt, 8 * dt); return;
      } else {
        if (k.kind !== 'orbit') { setTask(d, { kind: 'orbit', cx: d.pos.x, cz: d.pos.z, r: T.r }); return step(d, dt); }
        let tx, tz, spd = T.speed;
        const ox = d.pos.x - k.cx, oz = d.pos.z - k.cz, D = Math.hypot(ox, oz);
        if (D > k.r * 1.5) { tx = k.cx; tz = k.cz; }
        else { const th = Math.atan2(oz, ox) + 0.45; tx = k.cx + Math.cos(th) * k.r; tz = k.cz + Math.sin(th) * k.r; }
        if (D <= k.r * 1.3) spd = T.loiter || T.speed;          // on station: slow to max-endurance speed
        steer(d, tx, tz, dt, spd);
      }
      const wantY = gy(d.pos.x, d.pos.z) + d.alt; d.pos.y += clamp(wantY - d.pos.y, -8 * dt, 8 * dt);
    }

    // ---- camera: scan (hands-off sweep), stare (ground point; drags, arrows and prepoint slew it), track (a vehicle)
    const tv = new THREE.Vector3();
    // Point the camera at a spot and hold it. y (world) is the height the sight line actually met, and it must be kept: a line
    // that meets the side of a building shares its x, z with both the roof edge and the street, so looking the height up again
    // threw the view onto one or the other. That froze the down arrow on walls and made the up arrow lurch (2026-12-29).
    // Leave y out for a map point (a grid, a lost track): the camera then holds the ground or roof there.
    function stareAt(c, x, z, y) { c.mode = 'stare'; c.sx = x; c.sz = z; c.sy = y == null ? null : y / ex; c.trk = null; c.slew = null; }
    function aim(d) {
      const c = d.cam;
      if (c.mode === 'track') {
        if (c.trk && c.trk.parent && c.trk.visible) {
          c.trk.getWorldPosition(tv);
          const seen = los(d.cam3.position, tv.clone().setY(tv.y + 1.5));          // a building or crest between camera and vehicle
          if (seen) c.maskT = null; else if (c.maskT == null) c.maskT = simT();
          if (seen || simT() - c.maskT < MASK_LOSE) { c.last = { x: tv.x, z: tv.z }; return tv.clone().setY(tv.y + 1); }
          c.maskT = null; stareAt(c, c.last.x, c.last.z); note(d, 'Track lost: target masked.');
        } else { if (c.last) stareAt(c, c.last.x, c.last.z); else c.mode = 'stare'; note(d, 'Track lost.'); }
      }
      if (c.mode === 'stare') {
        const s = c.slew;                   // prepoint: swing smoothly from the old point to the new one, then hold it
        if (s && s.tx === c.sx && s.tz === c.sz) {
          const u = Math.min(1, (performance.now() - s.t0) / s.dur), k = u * u * (3 - 2 * u);
          if (u < 1) return new THREE.Vector3(s.fx + (c.sx - s.fx) * k, s.fy + (gs(c.sx, c.sz) - s.fy) * k, s.fz + (c.sz - s.fz) * k);   // a straight swing: following the roofs on the way made it bounce
          c.slew = null;
        }
        return new THREE.Vector3(c.sx, c.sy == null ? gs(c.sx, c.sz) : c.sy * ex, c.sz);   // a stare on a roof holds the roof, on a wall the wall
      }
      if (c.mode === 'scan') {
        let cx, cz, R;
        if (d.task.kind === 'orbit') { cx = d.task.cx; cz = d.task.cz; R = d.task.r * 1.1; }
        else { cx = d.pos.x + Math.sin(d.hdg) * 700; cz = d.pos.z + Math.cos(d.hdg) * 700; R = 450; }
        const t = simT() + d.id * 37, rho = R * (0.12 + 0.88 * (0.5 + 0.5 * Math.sin(t * 0.045))), phi = t * 0.09;
        const x = cx + Math.cos(phi) * rho, z = cz + Math.sin(phi) * rho; return new THREE.Vector3(x, gy(x, z), z);
      }
      return null;
    }
    function updateCam(d, aspect) {
      const cam = d.cam3, c = d.cam, tier = CAM[TYPES[d.type].cam] || CAM.attack;
      c.fov = clamp(c.fov, tier.fovMin, tier.fovMax);
      cam.aspect = aspect || FEED_W / FEED_H; cam.fov = c.fov;
      cam.position.set(d.pos.x, d.pos.y - 1.5, d.pos.z);
      const a = aim(d);
      if (a) { const dx = a.x - cam.position.x, dy = a.y - cam.position.y, dz = a.z - cam.position.z; c.az = Math.atan2(dx, dz); c.el = Math.atan2(dy, Math.hypot(dx, dz)); }
      c.el = clamp(c.el, -1.55, 0.2);
      tv.set(Math.sin(c.az) * Math.cos(c.el), Math.sin(c.el), Math.cos(c.az) * Math.cos(c.el)).add(cam.position);
      cam.lookAt(tv); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    }
    const rc = new THREE.Raycaster(), nv = new THREE.Vector2();
    function groundThrough(d, nx, ny) { nv.set(nx, ny); rc.setFromCamera(nv, d.cam3); return rayGround(rc.ray.origin, rc.ray.direction); }
    // ground-stabilised slew (Lee, 2026-11-02): a mouse drag or arrow key turns the view by an angle, then locks on the
    // ground point now under the crosshair (stare), so the picture no longer drifts as the drone flies its orbit.
    // Slewing breaks a track, as on a real sensor.
    const sd = new THREE.Vector3();
    function slewBy(d, daz, del) {
      const c = d.cam; updateCam(d);
      // looking steeply down, a turn about the vertical barely moves the picture: turn further, so sideways keeps its speed
      const az = c.az + daz / Math.max(0.25, Math.cos(c.el)), el = clamp(c.el + del, -1.55, -0.01);
      sd.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const p = rayGround(d.cam3.position, sd);
      if (!p) return del ? slewBy(d, daz, 0) : false;   // only sky that way: keep the sideways part, drop the upward part
      stareAt(c, p.x, p.z, p.y); return true;
    }
    // held keys in a feed window: arrows turn half a field of view per second (Shift x3), + and - zoom. d.slewKeys holds
    // code -> { act, seen, up }: a tap that starts and ends between two frames still counts for one. After a stall, at most
    // 0.1 s of turn is applied, so the view doesn't leap to catch up.
    const KEY_ZOOM = 1.5;                   // zoom rate: e^1.5, about 4.5x, per second
    let lastKeySlew = 0;
    function keySlew() {
      const now = performance.now(), dt = lastKeySlew ? Math.min(0.1, (now - lastKeySlew) / 1000) : 0; lastKeySlew = now;
      for (const d of drones) {
        const K = d.slewKeys;
        if (!d.feed || !K || !K.size || d.state !== 'fly' || !mine(d)) continue;
        const on = {}; for (const [code, k] of K) { on[k.act] = 1; k.seen = true; if (k.up) K.delete(code); }
        const zoom = (on.in || 0) - (on.out || 0);
        if (zoom) { d.cam.fov *= Math.exp(-zoom * KEY_ZOOM * dt); updateCam(d); }          // fov is clamped in updateCam
        const rate = d.cam.fov * Math.PI / 180 * (d.slewFast ? 1.5 : 0.5) * dt;
        const daz = ((on.ArrowLeft || 0) - (on.ArrowRight || 0)) * rate, del = ((on.ArrowUp || 0) - (on.ArrowDown || 0)) * rate;
        if (daz || del) slewBy(d, daz, del);
      }
    }

    // ---- per-frame: fly (sub-stepped so 10x stays stable), then overlays
    let lastSim = null, uiTick = 0;
    function tick() {
      const t = simT(); if (lastSim === null) lastSim = t;
      let dt = t - lastSim; lastSim = t; if (dt < 0) dt = 0;
      if (NET.client) netMove();                 // a room's student: the host flies every drone
      else while (dt > 1e-6) { const h = Math.min(0.25, dt); for (const d of drones) step(d, h); dt -= h; }
      for (const d of drones) {
        if (d.state === 'falling') {
          d.obj.position.copy(d.pos); d.obj.rotation.set(d.pitch, d.hdg, d.fall.roll, 'YXZ');
          d.sym.position.set(d.pos.x, d.pos.y + 25, d.pos.z); d.sym.visible = !obs; continue;
        }
        if (d.state !== 'fly') continue;
        d.obj.position.copy(d.pos); d.obj.rotation.set(d.pitch, d.hdg, 0, 'YXZ');
        d.sym.position.set(d.pos.x, d.pos.y + 25, d.pos.z); d.sym.visible = !obs;
        if ((d.task.kind === 'gps' || d.task.kind === 'recover') && uiTick % 10 === 0) drawTask(d);
        if (!TYPES[d.type].cam) continue;           // LUCAS: no camera, no footprint
        updateCam(d);
        const pts = [];
        for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          nv.set(nx, ny); rc.setFromCamera(nv, d.cam3);
          const h = rayGround(rc.ray.origin, rc.ray.direction, 9000, 20);
          pts.push(h ? h.setY(h.y + 4) : rc.ray.origin.clone().addScaledVector(rc.ray.direction, 3000).setY(gy(d.pos.x, d.pos.z) + 4));
        }
        if (!d.foot) d.foot = polyline(pts, 0xd6b25a, true, 2); else setLine(d.foot, pts, true);
        if (!d.footFill) d.footFill = footFill();
        { const a = d.footFill.geometry.attributes.position; pts.forEach((q, i) => a.setXYZ(i, q.x, q.y, q.z)); a.needsUpdate = true; }
        nv.set(0, 0); rc.setFromCamera(nv, d.cam3); d.spi = rayGround(rc.ray.origin, rc.ray.direction);
        const sp = [d.pos.clone(), d.spi ? d.spi.clone().setY(d.spi.y + 2) : d.pos.clone()];
        if (!d.spiLine) d.spiLine = polyline(sp, 0xd6b25a, false, 1.5, { dashed: true, dashSize: 30, gapSize: 20 }); else setLine(d.spiLine, sp, false);
      }
      for (const d of drones) if (TYPES[d.type].cam) scanArea(d);
      applyShow();
      identTick();
      ui.visible = !obs;
      // don't rebuild under a focused input or open select, or while a button in the panel is held down: a rebuild between
      // press and release swaps the button out and the browser drops the click (Lee, 2026-11-15: Launch "didn't take")
      if (++uiTick % 15 === 0 && !uasPress && !$('w-uas').contains(document.activeElement)) draw();
    }

    // ---- feeds: the main window renders every feed (terrain loaded once) and copies each into its pop-out
    function hideForFeed(on, keep) {
      const list = [groups.grid, groups.sketch, ui, FIRES.debug.unitGroup, FIRES.debug.arcGroup, OPFOR.debug.lines, OPFOR.debug.handles, OPFOR.debug.pips];
      if (on) { keep.length = 0; for (const o of list) { keep.push(o.visible); o.visible = false; }
        for (const [, g] of OPFOR.debug.view.g) { keep.push(g.sym.visible); g.sym.visible = false; } }
      else { let i = 0; for (const o of list) o.visible = keep[i++]; for (const [, g] of OPFOR.debug.view.g) g.sym.visible = keep[i++]; }
      // the sensor sees the real world: buildings, trees and the enemy show in the feed even if the instructor hid them
      const real = [window.__city.bGrp, window.__city.tGrp, OPFOR.debug.root];
      if (on) { keep.realV = real.map(o => o.visible); for (const o of real) o.visible = true; }
      else if (keep.realV) real.forEach((o, i) => { o.visible = keep.realV[i]; });
    }
    const kept = [], qKept = [];
    const feedHide = on => hideForFeed(on, qKept);     // the sUAS feed (main view) sees what the feeds see
    const noise = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), im = g.createImageData(256, 256);
      for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); return c; })();
    const small = document.createElement('canvas'), sctx = small.getContext('2d');
    function snow(g, alpha, scale) {        // seamless TV snow: the noise tile as a repeating pattern at a random offset
      if (!g.snowPat) g.snowPat = g.createPattern(noise, 'repeat');
      g.save(); g.globalAlpha = alpha; g.setTransform(scale, 0, 0, scale, -Math.random() * 256 * scale, -Math.random() * 256 * scale);
      g.fillStyle = g.snowPat; g.fillRect(0, 0, FEED_W / scale + 256, FEED_H / scale + 256); g.restore();
    }
    // ---- IR (Lee, 2026-11-15): white-hot thermal. The picture is the normal frame made grey and darker (IR_BASE); then a
    //      second pass redraws only the hot things (enemy vehicles and soldiers, ships, civilian cars and boats, other drones)
    //      in flat white, keeping the first pass's depth so buildings and terrain still hide them. One extra draw of small
    //      objects per IR feed. Simplifications: every vehicle is equally hot, parked civilian cars included; the ground has
    //      no heat of its own. Display only, per viewer: not sent to the room.
    const IR_BASE = 'grayscale(1) brightness(0.5) contrast(1.2)';
    const feedFiltersSupported = typeof sctx.filter === 'string';
    const hotMat = new THREE.ShaderMaterial({
      vertexShader: 'void main() { vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * p; }',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }'
    });
    const irCC = new THREE.Color();
    function irPass(d) {
      const hot = new Set([OPFOR.debug.root, CIV.debug.grp, models]);
      const vis = scene.children.map(o => o.visible), off = [];
      for (const o of scene.children) if (!hot.has(o)) o.visible = false;
      for (const r of hot) for (const o of r.children)          // not bodies: symbols, pips, rings, wakes
        if (o.visible && (o.isSprite || o.isPoints || (o.material && !Array.isArray(o.material) && (o.material.transparent || o.material.isShaderMaterial)))) { o.visible = false; off.push(o); }
      const bg = scene.background, ac = renderer.autoClear, ca = renderer.getClearAlpha(); renderer.getClearColor(irCC);
      scene.background = null; renderer.autoClear = false; renderer.setClearColor(0x000000, 1); renderer.clear(true, false, false);   // colour only: keep the depth
      scene.overrideMaterial = hotMat; renderer.render(scene, d.cam3); scene.overrideMaterial = null;
      renderer.setClearColor(irCC, ca); renderer.autoClear = ac; scene.background = bg;
      for (const o of off) o.visible = true;
      scene.children.forEach((o, i) => { o.visible = vis[i]; });
    }
    // IR on the main view (a camera OP, 2026-11-15): after the normal render, a black veil dims the frame, then the hot
    // things are drawn white over it with the frame's own depth. The canvas's CSS filter makes the rest grey.
    const dimScene = new THREE.Scene(), dimCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    dimScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false })));
    function irOver(cam) {
      const ac = renderer.autoClear; renderer.autoClear = false;
      renderer.render(dimScene, dimCam);
      const hot = new Set([OPFOR.debug.root, CIV.debug.grp, models]), vis = scene.children.map(o => o.visible), off = [];
      for (const o of scene.children) if (!hot.has(o)) o.visible = false;
      for (const r of hot) for (const o of r.children)
        if (o.visible && (o.isSprite || o.isPoints || (o.material && !Array.isArray(o.material) && (o.material.transparent || o.material.isShaderMaterial)))) { o.visible = false; off.push(o); }
      const bg = scene.background; scene.background = null;
      scene.overrideMaterial = hotMat; renderer.render(scene, cam); scene.overrideMaterial = null;
      scene.background = bg; renderer.autoClear = ac;
      for (const o of off) o.visible = true;
      scene.children.forEach((o, i) => { o.visible = vis[i]; });
    }
    // The feed picture is 800×500. A smaller canvas used to crop that rectangle and stretch it, which widened every vehicle.
    // Grow the drawing buffer to the feed size, copy the 800×500 corner, then restore the window size if the map is still showing.
    function fitFeedBuffer(enlarge) {
      const pr = renderer.getPixelRatio();
      const cw = canvas.clientWidth || innerWidth, ch = canvas.clientHeight || innerHeight;
      const w = enlarge ? Math.max(FEED_W, cw) : cw, h = enlarge ? Math.max(FEED_H, ch) : ch;
      if (w && h && (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr))) {
        renderer.setSize(w, h, false); if (FXAA) FXAA.resize();
      }
    }
    function feedNeedsFullSize() { return (canvas.clientWidth || innerWidth) < FEED_W || (canvas.clientHeight || innerHeight) < FEED_H; }
    fitCoveringFeed = () => { if (feedCovers() && feedNeedsFullSize()) fitFeedBuffer(true); };
    function renderFeeds() {
      for (const d of drones) if (d.feed && d.feed.closed) d.feed = null;
      keySlew();
      const open = drones.filter(d => d.feed);
      if (!open.length) { fitFeedBuffer(false); return; }
      const covers = feedCovers(), grew = feedNeedsFullSize();
      if (grew) fitFeedBuffer(true);
      const pr = renderer.getPixelRatio();
      hideForFeed(true, kept); renderer.setScissorTest(true);
      const n = Math.min(open.length, MAX_FEEDS_PER_FRAME);
      for (let j = 0; j < n; j++) {
        const d = open[(rr + j) % open.length], g = d.fctx, tier = CAM[TYPES[d.type].cam];
        if (d.state !== 'fly' && d.state !== 'falling') {
          g.filter = 'none'; g.fillStyle = '#000'; g.fillRect(0, 0, FEED_W, FEED_H);
          if (d.state === 'dead') {                 // snow: two layers of the noise tile at random offsets, then a dark band for the text
            snow(g, 1, 2); snow(g, 0.35, 1);
            g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, FEED_H / 2 - 44, FEED_W, 84);
          }
          g.fillStyle = '#d6b25a'; g.font = '600 28px monospace'; g.textAlign = 'center';
          g.fillText(d.state === 'dead' ? 'SIGNAL LOST' : 'RECOVERED', FEED_W / 2, FEED_H / 2 - 10); g.font = '16px monospace'; g.fillText(d.why.slice(0, 80), FEED_W / 2, FEED_H / 2 + 22); hud(d); continue;
        }
        const falling = d.state === 'falling', fu = falling ? Math.min(1, (simT() - d.fall.t0) / 12) : 0;   // how far the picture has broken up
        if (falling && Math.random() < 0.05 + 0.3 * fu) { hud(d); continue; }        // dropped frames, more as it falls
        if (tier.drop && Math.random() < tier.drop) { hud(d); continue; }          // frozen frame
        updateCam(d, FEED_W / FEED_H); d.obj.visible = false;
        renderer.setViewport(0, 0, FEED_W, FEED_H); renderer.setScissor(0, 0, FEED_W, FEED_H); renderer.render(scene, d.cam3);
        const sw = Math.max(80, Math.round(FEED_W * tier.res)), sh = Math.max(50, Math.round(FEED_H * tier.res));
        const ir = !!d.ir, base = ir && feedFiltersSupported ? IR_BASE + ' ' : '';
        const put = (blur, extra) => {            // the frame just rendered -> the feed, at this camera's resolution and blur
          const f = (extra || '') + (blur ? ' blur(' + blur + 'px)' : '');
          if (tier.res < 1) {
            if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
            sctx.clearRect(0, 0, sw, sh); sctx.drawImage(canvas, 0, canvas.height - FEED_H * pr, FEED_W * pr, FEED_H * pr, 0, 0, sw, sh);
            g.filter = f.trim() || 'none'; g.imageSmoothingEnabled = true; g.drawImage(small, 0, 0, sw, sh, 0, 0, FEED_W, FEED_H);
          } else { g.filter = f.trim() || 'none'; g.drawImage(canvas, 0, canvas.height - FEED_H * pr, FEED_W * pr, FEED_H * pr, 0, 0, FEED_W, FEED_H); }
          g.filter = 'none';
        };
        put(tier.blur, base);
        if (ir && !feedFiltersSupported) {
          // Some mobile browsers lack Canvas 2D filters. Convert the base frame before drawing overlays.
          g.save();
          g.globalCompositeOperation = 'saturation';
          g.fillStyle = '#808080';
          g.fillRect(0, 0, FEED_W, FEED_H);
          g.globalCompositeOperation = 'source-over';
          g.fillStyle = 'rgba(0,0,0,0.5)';
          g.fillRect(0, 0, FEED_W, FEED_H);
          g.restore();
        }
        if (ir) {                                 // thermal: vehicles, people and drones drawn white-hot over the dimmed grey picture
          irPass(d);
          g.save(); g.globalCompositeOperation = 'lighter';
          g.globalAlpha = 0.55; put(Math.max(3, tier.blur * 3));      // glow
          g.globalAlpha = 0.95; put(tier.blur);                      // the shape
          g.restore();
        }
        d.obj.visible = true;
        if (tier.noise) { g.globalAlpha = tier.noise; g.drawImage(noise, -Math.random() * 200, -Math.random() * 200, 1024, 1024); g.globalAlpha = 1; }
        if (falling) {
          const jx = (Math.random() - 0.5) * 30 * fu, jy = (Math.random() - 0.5) * 20 * fu;      // shake and tearing
          if (jx || jy) g.drawImage(g.canvas, jx, jy);
          for (let b = Math.floor(1 + 4 * fu * Math.random()); b > 0; b--) {
            const y = Math.random() * FEED_H, h = 4 + Math.random() * 30 * fu, sx = (Math.random() - 0.5) * 120 * fu;
            g.drawImage(g.canvas, 0, y, FEED_W, h, sx, y, FEED_W, h);
          }
          snow(g, 0.05 + 0.75 * fu * fu, 2);           // light at first, near-total just before impact
        }
        g.strokeStyle = 'rgba(230,233,223,.85)'; g.lineWidth = 1.5; const X = FEED_W / 2, Y = FEED_H / 2;
        g.beginPath(); g.moveTo(X - 30, Y); g.lineTo(X - 8, Y); g.moveTo(X + 8, Y); g.lineTo(X + 30, Y); g.moveTo(X, Y - 30); g.lineTo(X, Y - 8); g.moveTo(X, Y + 8); g.lineTo(X, Y + 30); g.stroke();
        paintHud(d, g);
        trackBox(d, g);
        hud(d);
      }
      rr = (rr + n) % Math.max(1, open.length);
      renderer.setScissorTest(false); hideForFeed(false, kept);
      if (grew && !covers) fitFeedBuffer(false);
      renderer.setViewport(0, 0, canvas.width / pr, canvas.height / pr);
    }
    // overlay (2026-12-25): 2D chrome on the copied frame — heading tape (sensor + airframe), look-down
    // ladder, altitude + VSI, a small attitude ball, north arrow. No extra 3D; the feed already paid for the picture.
    const HUD_INK = '#e6e9df', HUD_GOLD = '#d6b25a', HUD_HOT = '#ff8a73';
    const hudN = new THREE.Vector3();
    // grid heading: +X is east, +Z is south (northing is CN − z), so 0 rad is south. 000 on the tape is grid north.
    const toHdg = r => { let d = 180 - r * 180 / Math.PI; d %= 360; return d < 0 ? d + 360 : d; };
    const wrap180 = d => { d %= 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
    function hudTxt(g, s, x, y, col) {
      g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 3; g.lineJoin = 'round';
      g.strokeText(s, x, y); g.fillStyle = col || HUD_INK; g.fillText(s, x, y);
    }
    function hudStroke(g, col, w, path) {
      g.beginPath(); path(); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = w + 1.8; g.stroke();
      g.beginPath(); path(); g.strokeStyle = col; g.lineWidth = w; g.stroke();
    }
    function paintHud(d, g) {
      const fly = d.state === 'fly' || d.state === 'falling', T = TYPES[d.type];
      const X = FEED_W / 2, Y = FEED_H / 2, t = simT();
      const agl = d.pos.y - gy(d.pos.x, d.pos.z), aglFt = agl / FT, mslFt = (heightAt(d.pos.x, d.pos.z) + agl) / FT;
      if (d.hudAltT == null || t < d.hudAltT) { d.hudAlt = aglFt; d.hudAltT = t; d.vsi = 0; }
      else if (t > d.hudAltT) {
        const dt = t - d.hudAltT, raw = (aglFt - d.hudAlt) / dt * 60;
        d.vsi += (raw - d.vsi) * Math.min(1, dt * 2.5); d.hudAlt = aglFt; d.hudAltT = t;
      }
      const look = toHdg(d.cam.az), ac = toHdg(d.hdg), elDeg = d.cam.el * 180 / Math.PI;
      const mode = d.state === 'falling' ? 'NO POWER' : !fly ? (d.state === 'dead' ? 'LOST' : 'RECOVERED')
        : d.task.kind === 'strike' ? 'TERMINAL' : d.task.kind === 'recover' ? 'RTB' : d.cam.mode.toUpperCase();
      const left = Math.max(0, T.endur - (t - d.t0)), spi = d.state === 'fly' ? d.spi : null;
      const modeCol = (d.task.kind === 'strike' || d.state === 'falling') ? HUD_HOT : HUD_GOLD;
      g.save(); g.font = '600 12px monospace'; g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      hudTxt(g, d.name, 10, 16);
      g.font = '700 13px monospace'; hudTxt(g, mode, 10, 32, modeCol);
      g.font = '600 11px monospace'; hudTxt(g, d.ir ? 'IR WHT' : 'TV', 10, 46, d.ir ? '#fff' : HUD_INK);
      hudTxt(g, 'AC  ' + String(Math.round(ac) % 360).padStart(3, '0'), 10, 62, HUD_GOLD);
      if (NET.room) hudTxt(g, 'FLY  ' + (flier(d) ? (flier(d) === NET.cs ? 'YOU' : flier(d)) : NET.host ? 'YOU' : 'INSTRUCTOR'), 10, 78, HUD_GOLD);
      g.textAlign = 'right';
      hudTxt(g, 'T+' + fmt(t), FEED_W - 10, 16);
      hudTxt(g, 'END  ' + (fly ? fmt(left) : '—'), FEED_W - 10, 32, fly && left < 300 ? HUD_HOT : HUD_INK);
      g.textAlign = 'left';
      hudTxt(g, 'POS  ' + (fly ? gridAt(d.pos.x, d.pos.z) : '—'), 10, FEED_H - 28);
      hudTxt(g, 'FOV  ' + d.cam.fov.toFixed(1) + '°', 10, FEED_H - 12);
      g.textAlign = 'right';
      hudTxt(g, 'SPI  ' + (fly && spi ? gridAt(spi.x, spi.z) : '—'), FEED_W - 10, FEED_H - 28);
      hudTxt(g, 'RNG  ' + (fly && spi ? (spi.distanceTo(d.pos) / 1000).toFixed(2) + ' km' : '—'), FEED_W - 10, FEED_H - 12);

      // heading tape: centred on sensor look; gold caret is airframe heading
      const tw = 300, pxd = 2.5, ty = 10, th = 22;
      g.save(); g.beginPath(); g.rect(X - tw / 2, ty - 2, tw, th + 14); g.clip();
      hudStroke(g, HUD_INK, 1.15, () => { g.moveTo(X - tw / 2, ty + th); g.lineTo(X + tw / 2, ty + th); });
      g.font = '600 11px monospace'; g.textAlign = 'center';
      const h0 = Math.floor((look - tw / 2 / pxd) / 5) * 5;
      hudStroke(g, HUD_INK, 1.1, () => {
        for (let h = h0; h <= look + tw / 2 / pxd + 5; h += 5) {
          const hd = ((h % 360) + 360) % 360, x = X + wrap180(hd - look) * pxd, major = hd % 10 === 0;
          g.moveTo(x, ty + th); g.lineTo(x, ty + th - (major ? 10 : 5));
        }
      });
      const n0 = Math.ceil((look - tw / 2 / pxd) / 10) * 10;
      for (let h = n0; h <= look + tw / 2 / pxd + 10; h += 10) {
        const hd = ((h % 360) + 360) % 360, x = X + wrap180(hd - look) * pxd;
        const lab = hd === 0 ? 'N' : hd === 90 ? 'E' : hd === 180 ? 'S' : hd === 270 ? 'W' : String(hd).padStart(3, '0');
        hudTxt(g, lab, x, ty + 10);
      }
      const acOff = wrap180(ac - look), acSpan = tw / 2 / pxd, acx = X + clamp(acOff, -acSpan, acSpan) * pxd;
      g.fillStyle = HUD_GOLD; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1.5;
      g.beginPath();
      if (Math.abs(acOff) > acSpan) {           // airframe heading is off the tape: a gold arrow at that edge
        const s = acOff > 0 ? 1 : -1;
        g.moveTo(acx + s * 7, ty + th - 5); g.lineTo(acx, ty + th - 10); g.lineTo(acx, ty + th); g.closePath();
      } else {
        g.moveTo(acx, ty + th); g.lineTo(acx - 6, ty + th - 9); g.lineTo(acx + 6, ty + th - 9); g.closePath();
      }
      g.fill(); g.stroke();
      g.restore();
      hudStroke(g, HUD_INK, 1.3, () => { g.moveTo(X, ty + th); g.lineTo(X - 5, ty + th + 7); g.lineTo(X + 5, ty + th + 7); g.closePath(); });
      const hs = String(Math.round(look) % 360).padStart(3, '0');
      g.font = '700 13px monospace'; g.textAlign = 'center';
      const hw = g.measureText(hs).width;
      hudStroke(g, HUD_INK, 1.1, () => { g.rect(X - hw / 2 - 5, ty + th + 10, hw + 10, 16); });
      hudTxt(g, hs, X, ty + th + 22);
      g.font = '600 9px monospace'; hudTxt(g, 'LOOK', X, ty + th + 36);

      // look-down ladder (sensor elevation), left
      const pxEl = 3.2, ph = 176, py0 = Y + 8, elx = 36;
      g.save(); g.beginPath(); g.rect(elx - 30, py0 - ph / 2, 62, ph); g.clip();
      hudStroke(g, HUD_INK, 1.1, () => {
        g.moveTo(elx, py0 - ph / 2); g.lineTo(elx, py0 + ph / 2);
        const e0 = Math.floor((elDeg - ph / 2 / pxEl) / 5) * 5;
        for (let e = e0; e <= elDeg + ph / 2 / pxEl + 5; e += 5) {
          const y = py0 - (e - elDeg) * pxEl, major = e % 10 === 0;
          g.moveTo(elx, y); g.lineTo(elx + (major ? 8 : 4), y);
        }
      });
      g.font = '600 10px monospace'; g.textAlign = 'right';
      const e0 = Math.floor((elDeg - ph / 2 / pxEl) / 10) * 10;
      for (let e = e0; e <= elDeg + ph / 2 / pxEl + 10; e += 10) hudTxt(g, String(e), elx - 4, py0 - (e - elDeg) * pxEl + 3);
      g.restore();
      const els = (elDeg >= 0 ? '+' : '') + Math.round(elDeg) + '°';
      g.font = '700 12px monospace'; g.textAlign = 'center';
      const elw = g.measureText(els).width;
      hudStroke(g, HUD_INK, 1.1, () => { g.rect(elx + 26 - elw / 2 - 4, py0 - 8, elw + 8, 16); });
      hudTxt(g, els, elx + 26, py0 + 4);
      g.font = '600 9px monospace'; hudTxt(g, 'EL', elx + 26, py0 + ph / 2 + 14);

      // altitude tape (AGL ft) + VSI, right
      const pxFt = 0.4, ah = 176, ay0 = Y + 8, alx = FEED_W - 36;
      g.save(); g.beginPath(); g.rect(alx - 56, ay0 - ah / 2, 78, ah); g.clip();
      hudStroke(g, HUD_INK, 1.1, () => {
        g.moveTo(alx, ay0 - ah / 2); g.lineTo(alx, ay0 + ah / 2);
        const a0 = Math.floor((aglFt - ah / 2 / pxFt) / 50) * 50;
        for (let a = a0; a <= aglFt + ah / 2 / pxFt + 50; a += 50) {
          const y = ay0 - (a - aglFt) * pxFt, major = a % 100 === 0;
          g.moveTo(alx, y); g.lineTo(alx - (major ? 8 : 4), y);
        }
      });
      g.font = '600 10px monospace'; g.textAlign = 'right';
      const a0 = Math.floor((aglFt - ah / 2 / pxFt) / 100) * 100;
      for (let a = a0; a <= aglFt + ah / 2 / pxFt + 100; a += 100) hudTxt(g, String(Math.round(a)), alx - 10, ay0 - (a - aglFt) * pxFt + 3);
      g.restore();
      const as = String(Math.round(aglFt / 10) * 10);
      g.font = '700 12px monospace'; g.textAlign = 'center';
      const aw = g.measureText(as).width;
      hudStroke(g, HUD_INK, 1.1, () => { g.rect(alx - 18 - aw / 2 - 4, ay0 - 8, aw + 8, 16); });
      hudTxt(g, as, alx - 18, ay0 + 4);
      g.font = '600 9px monospace'; hudTxt(g, 'AGL', alx - 18, ay0 + ah / 2 + 14);
      hudTxt(g, Math.round(mslFt).toLocaleString('en-US') + ' MSL', alx - 18, ay0 + ah / 2 + 26);
      const vsiX = alx - 58, vsiH = 64, vsiN = clamp(d.vsi, -2000, 2000), vsiY = ay0 - (vsiN / 2000) * (vsiH / 2);
      hudStroke(g, HUD_INK, 1.05, () => { g.moveTo(vsiX, ay0 - vsiH / 2); g.lineTo(vsiX, ay0 + vsiH / 2); });
      g.fillStyle = Math.abs(d.vsi) > 80 ? HUD_GOLD : HUD_INK;
      g.beginPath(); g.moveTo(vsiX + 1, vsiY); g.lineTo(vsiX - 7, vsiY - 4); g.lineTo(vsiX - 7, vsiY + 4); g.closePath(); g.fill();
      g.font = '600 9px monospace'; g.textAlign = 'center';
      const vs = Math.round(d.vsi / 10) * 10;
      hudTxt(g, (vs > 0 ? '+' : '') + vs, vsiX - 2, ay0 + vsiH / 2 + 12, Math.abs(vs) > 80 ? HUD_GOLD : HUD_INK);
      hudTxt(g, 'FPM', vsiX - 2, ay0 + vsiH / 2 + 22);

      // attitude ball: airframe pitch/roll (level on orbit; noses down in a terminal dive)
      const ax = 70, ay = FEED_H - 86, ar = 26;
      const pitchAero = -(d.pitch || 0), roll = (d.state === 'falling' && d.fall) ? d.fall.roll : 0;
      g.save(); g.beginPath(); g.arc(ax, ay, ar, 0, Math.PI * 2); g.clip();
      g.translate(ax, ay); g.rotate(-roll);
      const pOff = clamp(pitchAero * 180 / Math.PI, -40, 40) * 0.65;
      g.fillStyle = 'rgba(50,90,140,.4)'; g.fillRect(-ar * 3, -ar * 3, ar * 6, ar * 3 + pOff);
      g.fillStyle = 'rgba(90,65,35,.4)'; g.fillRect(-ar * 3, pOff, ar * 6, ar * 3);
      hudStroke(g, HUD_INK, 1.15, () => { g.moveTo(-ar * 2, pOff); g.lineTo(ar * 2, pOff); });
      g.restore();
      hudStroke(g, HUD_INK, 1.2, () => { g.arc(ax, ay, ar, 0, Math.PI * 2); });
      hudStroke(g, HUD_GOLD, 1.35, () => { g.moveTo(ax - 14, ay); g.lineTo(ax - 4, ay); g.moveTo(ax + 4, ay); g.lineTo(ax + 14, ay); g.moveTo(ax, ay); g.lineTo(ax, ay + 5); });

      // north arrow: upper-right, below END and left of the alt tape. Shaft points toward grid north in the picture.
      hudN.set(0, 0, -1).transformDirection(d.cam3.matrixWorldInverse);
      const nxy = Math.hypot(hudN.x, hudN.y);
      if (nxy > 0.12) {
        const nang = Math.atan2(hudN.x, hudN.y), s = Math.sin(nang), c = Math.cos(nang);
        const cx = FEED_W - 108, cy = 112, len = 54, head = 15, tail = 18;
        const tipx = cx + s * len, tipy = cy - c * len;
        const hx = cx + s * (len - head), hy = cy - c * (len - head);
        const px = c * 7.5, py = s * 7.5;
        hudStroke(g, HUD_INK, 2.6, () => { g.moveTo(cx - s * tail, cy + c * tail); g.lineTo(hx, hy); });
        g.fillStyle = HUD_INK; g.strokeStyle = 'rgba(0,0,0,.85)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(tipx, tipy); g.lineTo(hx - px, hy - py); g.lineTo(hx + px, hy + py); g.closePath(); g.fill(); g.stroke();
        g.font = '700 13px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
        hudTxt(g, 'N', cx + s * (len + 14), cy - c * (len + 14));
      }
      g.restore();
    }
    // track box (Lee, 2026-11-15): gold corner brackets round the tracked vehicle, sized to it; red once the dive is committed
    const tbV = new THREE.Vector3();
    function trackBox(d, g) {
      const m = d.task.kind === 'strike' ? d.task.trk : d.cam.mode === 'track' ? d.cam.trk : null;
      if (!m || !m.parent || !m.visible) return;
      m.getWorldPosition(tbV); tbV.y += 1;
      const dist = d.cam3.position.distanceTo(tbV); tbV.project(d.cam3);
      if (tbV.z > 1 || Math.abs(tbV.x) > 1.2 || Math.abs(tbV.y) > 1.2) return;
      const x = (tbV.x + 1) / 2 * FEED_W, y = (1 - tbV.y) / 2 * FEED_H;
      const VT = OPFOR.debug.VT[m.userData.t], len = VT ? VT.L : 6;
      if (d.tbMesh !== m) { d.tbMesh = m; d.tbN = (d.tbN || 0) + 1; }      // track number, per drone: no identity in the label (Lee, 2026-11-15)
      const pxm = FEED_H / 2 / (dist * Math.tan(d.cam3.fov * Math.PI / 360));
      const h = clamp(len * 0.65 * pxm, 12, FEED_H / 3), c = h * 0.4, hot = d.task.kind === 'strike';
      g.save(); g.strokeStyle = hot ? '#ff5a3c' : '#ffd24a'; g.lineWidth = 2; g.shadowColor = '#000'; g.shadowBlur = 3;
      g.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = x + sx * h, py = y + sy * h; g.moveTo(px - sx * c, py); g.lineTo(px, py); g.lineTo(px, py - sy * c); }
      g.stroke();
      g.fillStyle = g.strokeStyle; g.font = '600 13px monospace'; g.textAlign = 'left';
      g.fillText((hot ? 'TERMINAL ' : 'TRK ') + String(d.tbN).padStart(2, '0'), x - h, y - h - 6); g.restore();
    }
    function hud(d) {
      const w = d.feed; if (!w || w.closed) return; const doc = w.document;
      if ((d.hudN = (d.hudN || 0) + 1) % 6) return;
      const fly = d.state === 'fly' || d.state === 'falling';
      if (NET.room) doc.body.classList.toggle('watch', !mine(d));
      for (const m of ['scan', 'stare', 'track']) doc.getElementById('m-' + m).setAttribute('aria-pressed', String(d.cam.mode === m || (m === 'track' && !!d.pickTrack)));
      doc.getElementById('m-ir').setAttribute('aria-pressed', String(!!d.ir)); doc.getElementById('m-tv').setAttribute('aria-pressed', String(!d.ir));
      doc.getElementById('m-track').classList.toggle('pick', !!d.pickTrack); doc.getElementById('fv').classList.toggle('pick', !!d.pickTrack);
      const sb = doc.getElementById('f-strike');
      if (sb) { sb.disabled = !fly || d.task.kind === 'strike' || d.task.kind === 'recover';
        if (d.armedStrike && performance.now() > d.armedStrike) { d.armedStrike = 0; sb.textContent = 'Strike'; sb.classList.remove('armed'); } }
      const ab = doc.getElementById('f-abort'); if (ab) ab.hidden = !(fly && d.task.kind === 'strike');
      const rb = doc.getElementById('f-recover'); if (rb) rb.disabled = !fly || d.task.kind === 'recover';
    }
    function note(d, text) { const w = d.feed; if (w && !w.closed) { const el = w.document.getElementById('f-msg'); el.textContent = text; } }
    // touch (phones, tablets; 2026-11-18): bigger buttons, no text under the close button, and tap / drag / pinch instead of click / wheel
    const FEED_TOUCH = matchMedia('(pointer: coarse)').matches;
    const FEED_HTML = (name, T) => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name} — UAS feed</title><style>
      html,body{margin:0;background:#0b0f0c;color:#e6e9df;font:13px ui-monospace,Menlo,Consolas,monospace;height:100%}
      #fv{touch-action:none}
      body.touch #bar{gap:6px;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px))}
      body.touch button,body.touch input{font-size:14px;min-height:40px;padding:6px 12px}
      body.touch #m-sensor button{min-height:34px;padding:4px 16px}
      body.touch .sep{display:none}
      body.touch #f-note{flex:1 1 120px}
      body.touch #f-msg{font-size:12px}
      body.touch #z-in,body.touch #z-out{display:none}
      body.touch:not(.more) .xtra{display:none!important}
      #f-more{display:none} body.touch #f-more{display:inline-block} body.touch.more #f-more{border-color:#d6b25a;color:#d6b25a}
      @media (max-width:700px){body.touch #bar{gap:5px} body.touch button{padding:6px 10px} body.touch #f-msg{line-height:1.35}}
      #wrap{display:flex;flex-direction:column;height:100%}
      #fv{display:block;width:100%;flex:1 1 auto;min-height:0;object-fit:contain;background:#000;cursor:crosshair}
      #bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;border-top:1px solid #526354;background:#111915}
      button,input{font:12px ui-monospace,Menlo,Consolas,monospace;color:#f0f2e9;background:#1b2620;border:1px solid #526354;border-radius:4px;padding:4px 8px}
      button[aria-pressed=true]{border-color:#e4bf72;color:#ffe09d;background:#403823}
      button:focus-visible,input:focus-visible{outline:2px solid #e4bf72;outline-offset:1px}
      button:disabled{opacity:.4} [hidden]{display:none!important}
      #f-strike{border-color:#c8402c;color:#ffb3a5;font-weight:600} #f-strike.armed{background:#5a1a10}
      #f-abort{border-color:#d6b25a;color:#d6b25a;font-weight:600}
      #f-note{flex:1 1 160px}
      #f-msg{color:#b7c2b3;flex-basis:100%;min-height:1.2em}
      .sep{width:1px;height:20px;background:#2c3a2f}
      body.watch #bar button:not(#f-mark),body.watch #f-pp{opacity:.35}
      #m-track{border-color:#d6b25a;color:#ffd24a;font-weight:600} #m-track.pick{background:#4a3c12} #fv.pick{cursor:cell}
      #f-msg b{color:#ffd24a;font-weight:600}
      #m-sensor{display:inline-flex;border:1px solid #6a7a6d;border-radius:14px;padding:2px;background:#070a08}
      #m-sensor button{border:0;border-radius:11px;padding:3px 12px;font-weight:700;letter-spacing:.06em;background:transparent;color:#8a948b}
      #m-sensor button[aria-pressed=true]{background:#e6e9df;color:#0b0f0c}
      #m-sensor #m-ir[aria-pressed=true]{background:#fff;color:#000}
    </style></head><body${FEED_TOUCH ? ' class="touch"' : ''}><div id="wrap">
      <div style="position:relative;flex:1 1 auto;min-height:0;display:flex"><canvas id="fv" width="${FEED_W}" height="${FEED_H}"></canvas></div>
      <div id="bar">
        <div id="m-sensor" role="group" aria-label="Sensor"><button id="m-tv" title="Daylight colour camera">TV</button><button id="m-ir" title="Thermal (white-hot): vehicles, people and drones glow">IR</button></div>
        <span class="sep"></span><button id="m-scan" title="Hands-off sweep of the orbit area">Scan</button>
        <button id="m-stare" title="Click the video: lock on that ground point">Stare</button><button id="m-track" title="Press, then click a vehicle in the video to follow it (or Shift-click a vehicle any time)">${FEED_TOUCH ? '⌖ Track' : '⌖ Track vehicle'}</button>
        <span class="sep"></span><button id="z-in" title="Zoom in (hold + or Page Up, or mouse wheel)">Zoom +</button><button id="z-out" title="Zoom out (hold − or Page Down, or mouse wheel)">Zoom −</button>
        <button id="f-orbit" title="Move the orbit to the point under the crosshair">Orbit here</button>
        ${T.fam === 'altius' ? '<span class="sep"></span><input id="f-pp" class="xtra" value="4Q FJ " size="17" spellcheck="false" aria-label="Prepoint grid" title="Grid to slew the camera to (Enter)"><button id="f-ppgo" class="xtra" title="Slew the camera to this grid and hold it">Prepoint</button>' : ''}
        <span class="sep"></span><input id="f-note" class="xtra" placeholder="note for the mark (what you see)"><button id="f-mark" title="Mark the grid under the crosshair">Mark</button>
        ${T.burst ? '<button id="f-strike" title="Dive on the tracked vehicle (click twice)">Strike</button>' : ''}
        ${T.waveoff ? '<button id="f-abort" hidden title="Pull out of the dive and climb back to orbit">Wave off</button>' : ''}
        ${T.recover ? '<button id="f-recover" title="Fly back to the launch point and land">Recover</button>' : ''}
        <button id="f-more" aria-pressed="false" title="Prepoint grid and mark note" onclick="this.setAttribute('aria-pressed',document.body.classList.toggle('more'))">More</button>
        <div id="f-msg">${FEED_TOUCH ? '<b>To strike: ⌖ Track, tap the vehicle, then Strike.</b> Tap: stare. Drag: slew. Pinch: zoom.'
          : '<b>To strike: press ⌖ Track vehicle, click the vehicle, then Strike.</b> Click: stare at a point. Shift-click: track. Drag or arrows: slew (Shift: faster). Wheel or +/−: zoom.'}</div>
      </div></div></body></html>`;
    // reminder before the first feed (and again if the browser blocks one): feeds open as pop-up windows
    let modal = null, skipModal = false;
    try { skipModal = localStorage.getItem('fist-uas-popup-ok') === '1'; } catch (e) {}
    function feedModal(d, blocked) {
      if (!modal) {
        modal = document.createElement('div'); modal.className = 'umodal'; modal.hidden = true;
        modal.innerHTML = '<div class="umodal-b" role="dialog" aria-modal="true" aria-labelledby="umodal-h"><h3 id="umodal-h"></h3><p class="umodal-t"></p>' +
          '<p class="umodal-t2">If nothing opens, the browser blocked it: click the blocked pop-up icon at the right end of the address bar, choose <b>Always allow pop-ups</b> for this site, then press <b>View feed</b> again.</p>' +
          '<label class="umodal-c"><input type="checkbox"> Don\'t show this again</label><div class="row"><button class="feed-btn umodal-go">Open feed</button><button class="umodal-x">Cancel</button></div></div>';
        document.body.appendChild(modal);
        modal.querySelector('.umodal-x').addEventListener('click', () => { modal.hidden = true; });
        modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
        modal.querySelector('.umodal-go').addEventListener('click', () => {
          if (modal.querySelector('input').checked) { skipModal = true; try { localStorage.setItem('fist-uas-popup-ok', '1'); } catch (e) {} }
          modal.hidden = true; if (modal.d) openFeed(modal.d, true);
        });
      }
      modal.d = d;
      modal.querySelector('h3').textContent = blocked ? 'The browser blocked the feed window' : 'Drone feeds open in their own window';
      modal.querySelector('.umodal-t').textContent = blocked ? 'Pop-ups are blocked for this site, so ' + d.name + "'s feed could not open."
        : "Each drone's camera opens in a separate window, so you can drag it to another monitor.";
      modal.querySelector('.umodal-c').hidden = blocked;
      modal.hidden = false; modal.querySelector('.umodal-go').focus();
    }
    // phones and tablets (2026-11-18): the feed opens inside this page, full screen. A pop-up there is a new tab, which hides this
    // one, and a hidden tab draws no frames, so the feed (drawn from this page's loop) went black or froze. One feed at a time.
    // ?feed=page / ?feed=window force either way. inPage() is the stand-in the rest of the feed code treats as the window.
    const FEED_INPAGE = (q => q === 'page' || (q !== 'window' && matchMedia('(pointer: coarse)').matches))(new URLSearchParams(location.search).get('feed'));
    function inPage(d) {
      for (const o of drones) if (o !== d && o.feed && !o.feed.closed) o.feed.close();
      const box = document.createElement('div'); box.className = 'feed-page';
      const fr = document.createElement('iframe'); fr.title = d.name + ' feed';
      const x = document.createElement('button'); x.className = 'feed-page-x'; x.type = 'button'; x.textContent = '×'; x.title = 'Close feed'; x.setAttribute('aria-label', 'Close ' + d.name + ' feed');
      box.append(fr, x); document.body.appendChild(box);
      const shut = () => { box.remove(); d.slewKeys && d.slewKeys.clear(); };
      x.addEventListener('click', shut);
      return { get closed() { return !box.isConnected; }, close: shut, focus() {}, inPage: true,
        get document() { return fr.contentDocument; }, addEventListener: (...a) => fr.contentWindow.addEventListener(...a) };
    }
    const feedCovers = () => FEED_INPAGE && drones.some(d => d.feed && d.feed.inPage && !d.feed.closed);
    function openFeed(d, confirmed) {
      if (!TYPES[d.type].cam) return;
      if (d.feed && !d.feed.closed) { d.feed.focus(); return; }
      if (!confirmed && !skipModal && !FEED_INPAGE) return feedModal(d, false);
      const w = FEED_INPAGE ? inPage(d) : window.open('', 'uas-feed-' + d.id, 'width=860,height=640');
      if (!w) return feedModal(d, true);
      w.document.open(); w.document.write(FEED_HTML(d.name, TYPES[d.type])); w.document.close();
      const doc = w.document, cv = doc.getElementById('fv');
      d.feed = w; d.fctx = cv.getContext('2d');
      const ndc = e => { const r = cv.getBoundingClientRect(), s = Math.min(r.width / FEED_W, r.height / FEED_H), ox = r.left + (r.width - FEED_W * s) / 2, oy = r.top + (r.height - FEED_H * s) / 2;
        return [((e.clientX - ox) / (FEED_W * s)) * 2 - 1, -((e.clientY - oy) / (FEED_H * s)) * 2 + 1]; };
      // in a room only the flier steers the camera or gives orders; watchers get a note (marks are open to everyone)
      const fly = () => { if (mine(d)) return true; note(d, (flier(d) ? 'Flown by ' + flier(d) : 'Flown by the instructor') + '. Take control in the UAS panel to fly it.'); return false; };
      const zoom = f => { if (!fly()) return; d.cam.fov *= f; updateCam(d); };
      let drag = null, pinch = 0;
      const pts = new Map(), spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
      cv.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;      // a right-click's menu swallows the release, and the view then followed the bare mouse
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { cv.setPointerCapture(e.pointerId); } catch (err) {}
        if (pts.size === 2) { pinch = spread(); if (drag) drag.moved = true; return; }      // two fingers: a pinch, never a tap
        if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, moved: false };
      });
      const lift = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
      cv.addEventListener('pointercancel', e => { lift(e); drag = null; });
      cv.addEventListener('pointermove', e => {
        if (e.pointerType === 'mouse' && drag && !(e.buttons & 1)) { lift(e); drag = null; }     // the release was missed: let go
        if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size >= 2) { if (pinch && mine(d)) { const s = spread(); d.cam.fov *= pinch / s; updateCam(d); pinch = s; } return; }   // fov is clamped in updateCam
        if (!drag || d.state !== 'fly' || !mine(d)) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return; drag.moved = true; drag.x = e.clientX; drag.y = e.clientY;
        const k = d.cam.fov * Math.PI / 180 / cv.getBoundingClientRect().height;
        slewBy(d, dx * k, dy * k);           // the picture follows the hand on both axes (sideways used to run backwards)
      });
      cv.addEventListener('pointerup', e => {
        const two = pts.size > 1; lift(e); if (two || pts.size) { if (drag) drag.moved = true; return; }   // the last finger up ends it
        const was = drag; drag = null; if (!was || was.moved || d.state !== 'fly' || !fly()) return;
        const [nx, ny] = ndc(e); updateCam(d); const p = groundThrough(d, nx, ny); if (!p) return note(d, 'No ground there.');
        if (e.shiftKey || d.pickTrack) {
          d.pickTrack = false;
          const v = vehiclesNear(p.x, p.z, 40).find(o => { const w = new THREE.Vector3(); o.m.getWorldPosition(w); return los(d.cam3.position, w.setY(w.y + 1.5)); });
          if (v) { d.cam.mode = 'track'; d.cam.trk = v.m; d.cam.last = { x: p.x, z: p.z }; note(d, 'Tracking' + (TYPES[d.type].burst ? ': Strike is ready.' : '.')); return; }
          note(d, 'No vehicle there to track; staring at the point instead. Press ⌖ Track vehicle and click closer to one.');
        }
        stareAt(d.cam, p.x, p.z, p.y);
      });
      cv.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15); }, { passive: false });
      const B = id => doc.getElementById(id);
      B('m-scan').addEventListener('click', () => { if (!fly()) return; d.cam.mode = 'scan'; d.cam.trk = null; });
      B('m-stare').addEventListener('click', () => { if (fly() && d.spi) stareAt(d.cam, d.spi.x, d.spi.z, d.spi.y); });
      B('m-track').addEventListener('click', () => { if (!fly()) return; d.pickTrack = !d.pickTrack; note(d, d.pickTrack ? (FEED_TOUCH ? 'Tap' : 'Click') + ' a vehicle in the video to track it.' : ''); });
      B('m-tv').addEventListener('click', () => { d.ir = false; d.hudN = 5; hud(d); });   // display only: anyone watching may switch it, no control needed
      B('m-ir').addEventListener('click', () => { d.ir = true; d.hudN = 5; hud(d); });    // hudN 5: hud() runs on its next count
      B('z-in').addEventListener('click', () => zoom(1 / 1.5));
      B('z-out').addEventListener('click', () => zoom(1.5));
      B('f-orbit').addEventListener('click', () => { if (fly() && d.spi && d.state === 'fly' && d.task.kind !== 'strike') { cmd('orbit', { d: d.id, x: d.spi.x, z: d.spi.z }); note(d, 'Orbit moved to ' + gridAt(d.spi.x, d.spi.z) + '.'); } });
      B('f-mark').addEventListener('click', () => { if (!d.spi) return; cmd('mark', { d: d.id, x: d.spi.x, z: d.spi.z, note: B('f-note').value.trim() }); B('f-note').value = ''; note(d, 'Marked ' + gridAt(d.spi.x, d.spi.z) + '.'); });
      if (B('f-strike')) B('f-strike').addEventListener('click', e => {
        if (!fly()) return;
        if (!d.armedStrike) { if (STRIKE_TRACK_ONLY ? !(d.cam.mode === 'track' && d.cam.trk) : d.cam.mode !== 'stare' && d.cam.mode !== 'track') return note(d, STRIKE_TRACK_ONLY ? NEED_TRACK : 'Stare at a point or track a vehicle first.'); d.armedStrike = performance.now() + 5000; e.target.textContent = 'Confirm strike'; e.target.classList.add('armed'); return; }
        d.armedStrike = 0; e.target.textContent = 'Strike'; e.target.classList.remove('armed'); cmd('strike', { d: d.id });
      });
      if (B('f-abort')) B('f-abort').addEventListener('click', () => { if (fly()) cmd('waveoff', { d: d.id }); });
      if (B('f-recover')) B('f-recover').addEventListener('click', () => { if (fly()) cmd('recover', { d: d.id }); });
      // prepoint (Altius): type a grid, the camera slews there (about 60 deg/s) and stares at it
      const prepoint = () => {
        if (d.state !== 'fly') return note(d, 'The drone is not flying.');
        if (!fly()) return;
        const g = FIRES.debug.parseGrid(B('f-pp').value); if (g.err) return note(d, g.err);
        const p = toLocal(g.e, g.n); if (!inPlay(p.x, p.z)) return note(d, 'That grid is off the map.');
        const c = d.cam; updateCam(d);
        const f = d.spi || new THREE.Vector3(c.sx, gy(c.sx, c.sz), c.sz), o = d.cam3.position;
        const ang = f.clone().sub(o).angleTo(new THREE.Vector3(p.x, gy(p.x, p.z), p.z).sub(o));
        stareAt(c, p.x, p.z);
        c.slew = { fx: f.x, fy: f.y, fz: f.z, tx: p.x, tz: p.z, t0: performance.now(), dur: clamp(ang / (Math.PI / 3) * 1000, 300, 2000) };
        const tg = new THREE.Vector3(p.x, gy(p.x, p.z), p.z), dir = tg.clone().sub(o), L = dir.length(), hit = rayGround(o, dir.normalize());
        note(d, 'Prepoint ' + gridAt(p.x, p.z) + (hit && hit.distanceTo(o) < L - 30 ? ' — masked from here by a building or terrain; the SPI shows what is in the way.' : '.'));
        return true;
      };
      if (B('f-ppgo')) B('f-ppgo').addEventListener('click', prepoint);
      // keys, all held: arrows slew, + - (or Page Up / Page Down) zoom; ignored while typing in the note or grid box. Enter in the
      // grid box runs the prepoint and then leaves the box, as does Esc, so the arrows go back to the camera.
      // Kept by e.code: the key that types + is = again if Shift is let go first, and its release would be missed.
      d.slewKeys = new Map();
      const typing = () => { const a = doc.activeElement; return !!a && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
      const KEY_ACT = { ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', '+': 'in', '=': 'in', PageUp: 'in', '-': 'out', _: 'out', PageDown: 'out' };
      w.addEventListener('keydown', e => {
        if (typing()) { const a = doc.activeElement; if (e.key === 'Escape' || (e.key === 'Enter' && a.id === 'f-pp' && prepoint())) a.blur(); return; }
        d.slewFast = e.shiftKey;
        const act = KEY_ACT[e.key]; if (!act || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault(); const k = d.slewKeys.get(e.code);
        if (k) k.up = false; else if (fly()) d.slewKeys.set(e.code, { act, seen: false, up: false });
      });
      w.addEventListener('keyup', e => { d.slewFast = e.shiftKey; const k = d.slewKeys.get(e.code); if (k) { if (k.seen) d.slewKeys.delete(e.code); else k.up = true; } });
      w.addEventListener('blur', () => d.slewKeys.clear());
    }

    // ---- marks: a grid, a time and the student's own note (no prediction, no truth)
    // by: who marked it in a room (callsign); from: a mark the host sent (a student redraws the host's list, no log)
    const markTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.strokeStyle = '#ffd25a'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(12, 12); g.lineTo(52, 52); g.moveTo(52, 12); g.lineTo(12, 52); g.stroke();
      return new THREE.CanvasTexture(c);
    })();
    function addMark(d, x, z, text, by, from) {
      const mk = { id: from ? from.id : nextId++, t: from ? from.t : simT(), x, z, grid: gridAt(x, z), by: from ? from.by : (by && NET.room ? by + (d ? ' (' + d.name + ')' : '') : d ? d.name : 'Map'), note: text || '' };
      mk.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex, depthTest: false, transparent: true, sizeAttenuation: false }));
      mk.sprite.scale.set(0.03, 0.03, 1); mk.sprite.renderOrder = 13; mk.sprite.position.set(x, gy(x, z) + 10, z); ui.add(mk.sprite);
      marks.unshift(mk); if (from) return mk;
      FIRES.log('MARK ' + mk.grid + ' (' + mk.by + ')' + (mk.note ? ': ' + mk.note : ''), { k: 'mark' }); draw(); return mk;
    }

    // ---- panel
    const addRow = $('uas-add');
    for (const [k, label] of Object.entries(FAMS)) {
      const b = document.createElement('button'); b.textContent = '+ ' + label; b.title = 'Add a ' + label + ' launch point';
      b.addEventListener('click', () => { armed = { kind: 'lp', fam: k }; msg('uas-msg', 'Click the map to place a ' + label + ' launch point, or type a grid and press Place' + (k === 'lucas' ? ' (LUCAS may be off the map)' : '') + '. Esc cancels.', 'arm'); });
      addRow.appendChild(b);
    }
    $('uas-place').addEventListener('click', () => {
      if (!armed || armed.kind !== 'lp') return msg('uas-msg', 'Pick a type first.', 'bad');
      const g = FIRES.debug.parseGrid($('uas-grid').value); if (g.err) return msg('uas-msg', g.err, 'bad');
      const p = toLocal(g.e, g.n); if (!onMap(p.x, p.z) && armed.fam !== 'lucas') return msg('uas-msg', 'Altius and Switchblade launch points must be on the map.', 'bad');
      addLP(armed.fam, p.x, p.z); armed = null; msg('uas-msg', 'Placed.');
    });
    function btn(text, title, fn, cls) { const b = document.createElement('button'); b.textContent = text; if (title) b.title = title; if (cls) b.className = cls; b.addEventListener('click', fn); return b; }
    // Launch guard (Lee, 2026-11-15: repeat clicks during a hitch spawned 6 drones). After a launch from a launch point,
    // that button reads "Launched" and ignores clicks for LAUNCH_COOL ms; it survives the panel's rebuilds (kept by key).
    // Clicks queued while the page was busy all land inside the window, so they are dropped too.
    const LAUNCH_COOL = 1500, launchedAt = new Map();
    let uasPress = false;      // a pointer is held down in the UAS panel: the periodic rebuild in tick() waits
    $('w-uas').addEventListener('pointerdown', () => { uasPress = true; });
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { uasPress = false; });
    const cooling = key => performance.now() - (launchedAt.get(key) || -1e9) < LAUNCH_COOL;
    function launchBtn(text, title, key, go) {
      const b = btn(text, title, () => { if (cooling(key)) return; if (go() === false) return; launchedAt.set(key, performance.now()); draw(); setTimeout(draw, LAUNCH_COOL + 30); });
      if (cooling(key)) { b.disabled = true; b.textContent = 'Launched'; b.classList.add('sent'); }
      return b;
    }
    function sel(title, opts, cur, fn, fmtO) {
      const s = document.createElement('select'); s.title = title;
      if (!opts.includes(cur)) opts = [...opts, cur].sort((a, b) => a - b);
      for (const v of opts) { const o = document.createElement('option'); o.value = v; o.textContent = fmtO(v); if (v === cur) o.selected = true; s.appendChild(o); }
      s.addEventListener('change', () => fn(Number(s.value))); return s;
    }
    function draw() {
      const L = $('uas-lps'); L.textContent = '';
      for (const lp of lps) {
        const row = document.createElement('div'); row.className = 'drow';
        const nm = document.createElement('div'); nm.className = 'dn'; nm.innerHTML = '<span></span><span class="ug"></span>';
        nm.firstChild.textContent = lp.name; nm.lastChild.textContent = 'Launch Point ' + gridAt(lp.x, lp.z) + (onMap(lp.x, lp.z) ? '' : ' · off map');
        row.appendChild(nm);
        const bar = document.createElement('div'); bar.className = 'row';
        if (lp.fam === 'lucas') {
          const inp = document.createElement('input'); inp.className = 'grid-in'; inp.placeholder = 'target grid'; inp.value = lp.draft != null ? lp.draft : '4Q FJ ';
          inp.addEventListener('focus', () => { const n = inp.value.length; inp.setSelectionRange(n, n); }); inp.addEventListener('input', () => { lp.draft = inp.value; });
          bar.appendChild(inp);
          bar.appendChild(launchBtn('Launch', 'Fly to the grid and strike it. No camera.', lp.id + ':lucas', () => {
            const g = FIRES.debug.parseGrid(inp.value); if (g.err) { msg('uas-lmsg', g.err, 'bad'); return false; }
            const p = toLocal(g.e, g.n); if (!inPlay(p.x, p.z)) { msg('uas-lmsg', 'Target must be on the map.', 'bad'); return false; }
            lp.draft = null; msg('uas-lmsg', ''); cmd('launch', { lp: lp.id, type: 'lucas', target: { x: p.x, z: p.z } });
          }));
        } else for (const k of famTypes(lp.fam)) bar.appendChild(launchBtn((famTypes(lp.fam).length > 1 ? TYPES[k].short : 'Launch'), 'Launch one ' + TYPES[k].label + '; it orbits over the launch point until tasked', lp.id + ':' + k, () => { cmd('launch', { lp: lp.id, type: k }); }));
        if (!STUDENT) bar.appendChild(lpRemoveBtn(lp, (t, c) => msg('uas-lmsg', t, c)));   // launch points are the instructor's
        row.appendChild(bar); L.appendChild(row);
      }
      const D = $('uas-list'); D.textContent = '';
      for (const d of drones) {
        if (d.state === 'ready') continue;
        const T = TYPES[d.type], row = document.createElement('div'); row.className = 'drow' + (d.state !== 'fly' ? ' dead' : '');
        const k = d.task;
        const st = d.state === 'falling' ? 'Going down' : d.state === 'dead' ? (d.why.startsWith('impact') ? 'Expended' : 'Lost') : d.state === 'landed' ? 'Recovered' :
          k.kind === 'strike' ? 'Terminal' : k.kind === 'gps' ? 'Inbound' : k.kind === 'recover' ? 'Returning' : 'Orbit ' + k.r + ' m';
        const nm = document.createElement('div'); nm.className = 'dn';
        nm.innerHTML = '<span></span><span class="ug"></span>'; nm.firstChild.textContent = d.name + '  ' + st;
        nm.lastChild.textContent = d.state === 'landed' ? 'ready in ' + fmt(TURNAROUND - (simT() - d.landedAt)) : d.state !== 'fly' ? d.why :
          T.gps ? 'impact in about ' + fmt(eta(d)) + ' · ' + gridAt(k.kind === 'gps' ? k.tx : k.lx, k.kind === 'gps' ? k.tz : k.lz)
            : 'cam ' + d.cam.mode + ' · ' + fmt(Math.max(0, T.endur - (simT() - d.t0))) + ' left · ' + ftStr(d.alt) + ' AGL';
        row.appendChild(nm);
        if (d.state === 'dead' || d.state === 'landed') {        // nothing left to do: a small grey feed button beside the name, no button row (Lee, 2026-11-15)
          if (T.cam) row.appendChild(btn('Feed', 'Open this drone\'s last picture', () => openFeed(d), 'feed-off'));
          D.appendChild(row); continue;
        }
        const bar = document.createElement('div'); bar.className = 'row';
        if (NET.room && d.state === 'fly' && !T.gps) {           // who flies it, and Take control / Release
          const f = flier(d), who = document.createElement('span'); who.className = 'ug ctl';
          who.textContent = f ? (f === NET.cs ? 'You fly it' : 'Flown by ' + f) : NET.host ? 'Free: yours until a student takes it' : 'Free';
          bar.appendChild(who);
          if (f && f === NET.cs) bar.appendChild(btn('Release', 'Stop flying it, so someone else can take it', () => cmd('release', { d: d.id })));
          else if (f ? NET.host : NET.client) bar.appendChild(btn('Take control', 'Fly this UAS: its orders and camera become yours', () => cmd('take', { d: d.id })));
        }
        if (d.state === 'fly' && !T.gps && k.kind !== 'strike' && mine(d)) {
          bar.appendChild(btn('Set orbit', 'Click the map. The UAS flies there and orbits. Set it again to move the orbit.', () => { armed = { kind: 'orbit', d }; msg('uas-dmsg', 'Click the map where ' + d.name + ' should orbit. Esc cancels.', 'arm'); }));
          bar.appendChild(sel('Height above ground', [500, 1000, 2000, 3000, 5000, 8000], ft(d.alt), v => cmd('alt', { d: d.id, alt: v * FT }), v => v.toLocaleString('en-US') + ' ft'));
          if (k.kind === 'orbit') bar.appendChild(sel('Orbit radius', [250, 400, 700, 1000, 1500, 2500], k.r, v => cmd('radius', { d: d.id, r: v }), v => 'r ' + v));
          if (T.recover && k.kind !== 'recover') { const b = btn('Recover', d.lp ? 'Fly back to ' + d.lp.name + ' and land' : 'No ' + FAMS[T.fam] + ' launch point to recover to', () => cmd('recover', { d: d.id })); b.disabled = !d.lp; bar.appendChild(b); }
        }
        if (d.state === 'fly' && T.waveoff && k.kind === 'strike' && mine(d)) bar.appendChild(btn('Wave off', 'Pull out of the dive', () => cmd('waveoff', { d: d.id })));
        if (d.state === 'fly') bar.appendChild(btn('IDENT', 'Centre the map on this UAS and flash its symbol', () => ident(d)));
        if (T.cam) bar.appendChild(btn('View feed', 'Open this drone\'s camera in its own window', () => openFeed(d), 'feed-btn'));
        row.appendChild(bar); D.appendChild(row);
      }
      if (!D.children.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Nothing in flight. Launch from Launch UAS above.'; D.appendChild(p); }
      const M = $('uas-marks'); M.textContent = '';
      if (!marks.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'No marks yet. Mark from a feed (grid under the crosshair).'; M.appendChild(p); }
      for (const mk of marks) {
        const row = document.createElement('div'); row.className = 'urow mrow';
        const nm = document.createElement('span'); nm.className = 'un'; nm.textContent = 'T+' + fmt(mk.t) + '  ' + mk.grid + '  (' + fmt(simT() - mk.t) + ' ago)';
        const gr = document.createElement('span'); gr.className = 'ug'; gr.textContent = mk.by + (mk.note ? ' — ' + mk.note : ''); nm.appendChild(gr);
        row.append(nm, btn('Go', 'Look at this mark on the map', () => controls.target.set(mk.x, gy(mk.x, mk.z), mk.z)),
          btn('×', 'Delete this mark', () => cmd('unmark', { id: mk.id })));
        M.appendChild(row);
      }
    }
    // ---- map clicks (a click, not the end of a drag); typing in panel inputs must not trip Enter/Esc
    // Left-drag pans the map, and OrbitControls starts that pan on a few pixels of movement, which used to
    // throw the click away. While a click will place an orbit or a launch point, the pan waits.
    let down = null, placeHold = false;
    canvas.addEventListener('pointerdown', e => {
      if (!armed || obs || e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY };
      placeHold = true; controls.enabled = false;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      e.stopImmediatePropagation(); e.preventDefault();
    }, true);
    const releasePlace = () => { if (!placeHold) return; placeHold = false; if (!obs) controls.enabled = true; };
    addEventListener('pointerup', releasePlace, true);
    addEventListener('pointercancel', () => { releasePlace(); down = null; }, true);
    canvas.addEventListener('pointerdown', e => { if (!placeHold) down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', e => {
      if (!down || obs || !armed) { down = null; return; }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null; if (moved > 14) return;
      const p = pick(e.clientX, e.clientY); if (!p) return;
      if (armed.kind === 'lp') { addLP(armed.fam, p.x, p.z); armed = null; msg('uas-msg', 'Placed.'); }
      else if (armed.kind === 'orbit') { const d = armed.d; armed = null; cmd('orbit', { d: d.id, x: p.x, z: p.z }); msg('uas-dmsg', d.name + ' orbiting ' + gridAt(p.x, p.z) + '.'); }
    });
    addEventListener('keydown', e => {
      if (!armed) return;
      if (e.key === 'Escape') { armed = null; msg('uas-msg', ''); msg('uas-dmsg', 'Cancelled.'); draw(); }
    });
    addEventListener('beforeunload', () => { for (const d of drones) if (d.feed && !d.feed.closed) d.feed.close(); });
    draw();
    const feedCams = () => drones.filter(d => d.feed && (d.state === 'fly' || d.state === 'falling')).map(d => d.cam3);
    const feedFocus = () => drones.filter(d => d.feed && d.spi && d.state === 'fly').map(d => ({ x: d.spi.x, z: d.spi.z, r: 350, cam: d.cam3.position }));
    return { tick, renderFeeds, irOver, feedHide, feedFocus, feedCams, feedCovers, cmd, runCmd, netState, applyNet, applyCam, droneById, setSend(f) { sendCmd = f; }, camOut, debug: { cmd, OPS, ctl, mine, lpList, TYPES, CAM, lps, drones, marks, addLP, launch, setTask, openFeed, commitStrike, waveOff, recover, addMark, eta, models: tmpl, updateCam, groundThrough, los, rayGround } };
  })();
  window.__uas = UAS.debug;

  // ---- SCENARIO: export the working scenario to a file; load a built-in one (data/scenarios/index.json) or a file.
  //      File: { format: 'fist-scenario', version: 1, name, opfor: { nextId, groups }, units: [...], lps: [...], ops: [...] }
  //      ops (friendly positions, 2026-11-15) is optional: a file without it gets data/ops.json.
  (function scenario() {
    const $ = id => document.getElementById(id), list = $('sc-list'), nameIn = $('sc-name'), fileIn = $('sc-filein');
    const msg = (text, cls) => { $('sc-msg').textContent = text; $('sc-msg').className = 'msg' + (cls ? ' ' + cls : ''); };
    let builtIn = [], fromFile = null;
    try { nameIn.value = localStorage.getItem(STORE.name) || ''; } catch (e) {}
    if (nameIn.value) msg('Current scenario: ' + nameIn.value);
    nameIn.addEventListener('input', () => { try { localStorage.setItem(STORE.name, nameIn.value.trim()); } catch (e) {} });

    let loading = false;
    function fillList() {
      list.replaceChildren();
      function add(value, title, current) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'grow' + (current ? ' on' : '');
        row.disabled = value === null;
        row.setAttribute('aria-label', row.disabled ? title + ' (unavailable)' : 'Load ' + title);
        const label = document.createElement('span');
        label.className = 'gn';
        label.textContent = title;
        row.appendChild(label);
        if (row.disabled) {
          const status = document.createElement('span');
          status.className = 'gt';
          status.textContent = 'Unavailable';
          row.appendChild(status);
        } else {
          row.addEventListener('click', () => loadScenario(value, title));
        }
        list.appendChild(row);
      }
      builtIn.forEach((s, i) => add(s.file ? String(i) : null, s.name, s.name === nameIn.value));
      if (fromFile) add('file', 'File: ' + fromFile.name);
      if (!list.childElementCount) list.textContent = 'No built-in scenarios yet';
    }
    load('scenarios/index.json', 'json').then(j => { if (j && Array.isArray(j.scenarios)) builtIn = j.scenarios; }).catch(() => {}).then(fillList);

    function isValid(s) {
      const VT = OPFOR.debug.VT;
      return !!s && s.format === 'fist-scenario' && s.version === 1 && Array.isArray(s.units) && validLPs(s.lps) && !!s.opfor && Array.isArray(s.opfor.groups) &&
        (s.ops === undefined || validOps(s.ops)) &&
        s.opfor.groups.every(g => Array.isArray(g.route) && Array.isArray(g.units) && g.units.every(u => VT[u.type]));
    }
    function apply(s) {       // the reload gives a clean start: clock at zero, no missions, drones or damage left over
      if (!isValid(s)) return msg('That is not a usable scenario file.', 'bad');
      try {
        localStorage.setItem(STORE.opfor, JSON.stringify(s.opfor));
        localStorage.setItem(STORE.units, JSON.stringify(s.units));
        localStorage.setItem(STORE.lps, JSON.stringify(s.lps));
        localStorage.setItem(STORE.name, s.name || '');
        if (s.ops) localStorage.setItem(OPS_KEY, JSON.stringify(s.ops)); else localStorage.removeItem(OPS_KEY);   // none: data/ops.json
      } catch (e) { return msg('This browser would not store the scenario.', 'bad'); }
      location.reload();
    }
    async function loadScenario(value, title) {
      if (loading) return;
      const hasWork = OPFOR.debug.groups.length > 0 || FIRES.debug.units.length > 0;
      if (hasWork && !window.confirm('Load ' + title + ' and replace the current exercise?')) return;
      loading = true;
      try {
        const scenario = value === 'file' ? fromFile : await load('scenarios/' + builtIn[Number(value)].file, 'json');
        apply(scenario);
      } catch (e) {
        msg('Could not load that scenario.', 'bad');
      } finally {
        loading = false;
      }
    }
    $('sc-open').addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files[0]; fileIn.value = ''; if (!f) return;
      let s = null; try { s = JSON.parse(await f.text()); } catch (e) {}
      if (!isValid(s)) return msg('That is not a usable scenario file.', 'bad');
      fromFile = s; if (!s.name) s.name = f.name.replace(/\.json$/i, '');
      fillList(); loadScenario('file', s.name);
    });
    $('sc-export').addEventListener('click', () => {
      const name = nameIn.value.trim() || 'Untitled scenario';
      const body = JSON.stringify({ format: 'fist-scenario', version: 1, name, opfor: OPFOR.debug.snapshot(), units: FIRES.debug.unitList(), lps: UAS.debug.lpList(), ops: SKETCH.ops }, null, 1);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
      a.download = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      msg('Exported ' + a.download + '.');
    });
  })();


  // ---- banner: keep --tb-h in step with the banner so panels and the observer bar sit below it
  const topbar = document.getElementById('topbar');
  function setTbH() { document.documentElement.style.setProperty('--tb-h', topbar.offsetHeight + 'px'); }
  setTbH(); new ResizeObserver(setTbH).observe(topbar);

  // ---- timeline: elapsed sim time on a scale that stretches as the exercise runs, with the key events from the Logbook
  //      (Lee, 2026-11-15): marks, calls for fire, UAS launches, shots (with their time of flight), splashes and strikes.
  //      Redrawn only when the Logbook gains an entry or the scale stretches. Students never see strikes (truth).
  (function timeline() {
    const ticks = document.getElementById('tl-ticks'), now = document.getElementById('tl-now'), done = document.getElementById('tl-done'), evs = document.getElementById('tl-ev');
    let span = 0, ver = -1;
    const LANE = { mark: 'top', cff: 'top', launch: 'top', shot: 'full', splash: 'bot' };
    const NAME = { mark: 'Mark', cff: 'Call for fire', launch: 'UAS launch', shot: 'Shot', splash: 'Splash', struck: 'Struck', civ: 'Civilian struck' };
    const pct = s => (100 * Math.min(1, s / span)) + '%';
    function drawEvents() {
      const LB = window.__logbook; if (!LB) return;
      const fr = document.createDocumentFragment(), add = (e, k, at, lane) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'ev ' + lane + ' ' + k; b.style.left = pct(at);
        b.title = NAME[k] + ' · ' + e.text; b.setAttribute('aria-label', b.title);
        b.addEventListener('click', () => LB.show(e)); fr.appendChild(b);
      };
      for (let i = LB.entries.length - 1; i >= 0; i--) {     // oldest first, so later marks sit on top
        const e = LB.entries[i], v = e.ev; if (!v) continue;
        const at = v.at !== undefined ? v.at : e.t;
        if (v.k === 'shot' && v.end > at) { const bar = document.createElement('i'); bar.className = 'tof'; bar.style.left = pct(at); bar.style.width = `calc(${pct(v.end)} - ${pct(at)})`; fr.appendChild(bar); }
        if (v.k === 'struck') { if (!STUDENT) add(e, v.civ ? 'civ' : 'struck', at, 'dot'); continue; }
        if (LANE[v.k]) add(e, v.k, at, LANE[v.k]);
        if (v.hit && !STUDENT) add(e, v.hit, at, 'dot');
      }
      evs.textContent = ''; evs.appendChild(fr);
    }
    function draw() {
      ticks.textContent = '';
      const step = span <= 1200 ? 60 : span <= 3600 ? 300 : 600, major = step * 5;
      for (let s = step; s < span; s += step) {
        const i = document.createElement('i'); i.style.left = (100 * s / span) + '%'; if (s % major === 0) i.className = 'maj'; ticks.appendChild(i);
        if (s % major === 0) { const b = document.createElement('b'); b.style.left = (100 * s / span) + '%'; b.textContent = Math.round(s / 60) + 'm'; ticks.appendChild(b); }
      }
    }
    (function upd() {
      const t = window.__fires ? window.__fires.simT : 0;
      const want = Math.max(600, Math.ceil((t + 120) / 600) * 600);
      if (want !== span) { span = want; draw(); ver = -1; }
      if (window.__logbook && window.__logbook.ver !== ver) { ver = window.__logbook.ver; drawEvents(); }
      const f = Math.min(1, t / span); now.style.left = `calc(${100 * f}% - 1px)`; done.style.width = (100 * f) + '%';
      setTimeout(upd, 250);
    })();
  })();

  // ---- control panels: toolbar toggles, drag by the title bar, several open at once,
  //      position and open/closed remembered in this browser only
  window.__wins = (function () {
    const KEY = 'fist-trainer-panels-v1', wins = [...document.querySelectorAll('.win')];
    const tools = [...document.querySelectorAll('#tools [data-win]')];
    const SHEET = matchMedia('(pointer: coarse) and (max-width: 700px), (pointer: coarse) and (max-height: 500px)');   // phones: panels are sheets, one at a time
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
    if (LITE) for (const k of Object.keys(saved)) saved[k].open = false;   // phones: start with the view clear; the toolbar opens panels
    const save = () => { try { const o = {}, sheet = SHEET.matches; for (const w of wins) {
      // CSS pins sheets to the viewport. Reading offsets on first open forces a full
      // synchronous layout and would save sheet coordinates as desktop positions.
      const x = sheet ? (saved[w.id]?.x ?? parseFloat(w.style.left)) : w.offsetLeft;
      const y = sheet ? (saved[w.id]?.y ?? parseFloat(w.style.top)) : w.offsetTop;
      o[w.id] = { x, y, open: !w.hidden }; }
      saved = o; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };
    let z = 10;
    const tbH = () => topbar.offsetHeight;
    function defaults(w) {
      const W = innerWidth, gap = 16, top = tbH() + 12;
      if (W < 700) return { x: gap, y: top, open: !LITE && w.id === 'w-ops' };
      if (w.id === 'w-ops') return { x: gap, y: top, open: true };
      if (w.id === 'w-fires') return { x: W - 336 - gap, y: top, open: true };
      return { x: gap + 336 + 12, y: top, open: false };   // Display, OPFOR and later panels open beside OPs
    }
    function clamp(w, x, y) {
      const minY = tbH() + 4, maxX = innerWidth - 60, maxY = innerHeight - 44;
      w.style.left = Math.max(-w.offsetWidth + 80, Math.min(maxX, x)) + 'px';
      w.style.top = Math.max(minY, Math.min(maxY, y)) + 'px';
    }
    function sync() { for (const b of tools) b.setAttribute('aria-pressed', String(!document.getElementById(b.dataset.win).hidden)); }
    function front(w) { w.style.zIndex = ++z; }
    function show(w, on) {
      if (on && SHEET.matches) for (const o of wins) if (o !== w) o.hidden = true;
      w.hidden = !on;
      if (on) { front(w); if (!SHEET.matches) clamp(w, w.offsetLeft, w.offsetTop); }
      sync(); save();
    }
    for (const w of wins) {
      const s = saved[w.id] || defaults(w);
      w.hidden = !s.open; w.style.left = s.x + 'px'; w.style.top = s.y + 'px';
      if (!w.hidden) clamp(w, s.x, s.y);
      w.addEventListener('pointerdown', () => front(w));
      w.querySelector('.win-x').addEventListener('click', () => show(w, false));
      const h = w.querySelector('.win-h');
      h.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const ox = e.clientX - w.offsetLeft, oy = e.clientY - w.offsetTop; try { h.setPointerCapture(e.pointerId); } catch (err) {}
        const mv = ev => clamp(w, ev.clientX - ox, ev.clientY - oy);
        const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); save(); };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
    }
    for (const b of tools) b.addEventListener('click', () => { const w = document.getElementById(b.dataset.win); show(w, w.hidden); });
    addEventListener('resize', () => { for (const w of wins) if (!w.hidden) clamp(w, w.offsetLeft, w.offsetTop); });
    sync();
    // standing at an OP: panels, toolbar and the 3D/Map switch step aside; the clock stays
    let before = null;
    const right = document.querySelector('.tb-right');
    function observer(on) {
      document.getElementById('rules-btn').hidden = on; document.getElementById('log-btn').hidden = on;
      if (on) { before = wins.filter(w => !w.hidden); for (const w of wins) w.hidden = true; right.hidden = true; }
      else { for (const w of before || []) w.hidden = false; before = null; right.hidden = false; sync(); }
    }
    return { observer, show: (id, on) => show(document.getElementById(id), on) };
  })();

  // ---- RULES & ASSUMPTIONS (Lee, 2026-11-02): a bottom-right tab that opens a page of every design choice and number.
  //      Built from the live tables (FIRES, UAS, OPFOR, DAMAGE), so it cannot drift from what the sim does.
  //      Rename the tab here: RULES_TITLE.
  (function rules() {
    const RULES_TITLE = 'Rules and Assumptions';
    const btn = document.getElementById('rules-btn'), dlg = document.getElementById('rules'), body = document.getElementById('rules-b');
    btn.textContent = RULES_TITLE; document.getElementById('rules-title').textContent = RULES_TITLE;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const tbl = (head, rows, cls) => '<table class="rt' + (cls ? ' ' + cls : '') + '"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const list = items => '<ul class="rl">' + items.map(i => '<li>' + i + '</li>').join('') + '</ul>';
    const f = fn => esc(String(fn).replace(/^\s*\w+\s*=>\s*/, ''));               // "R => 8 + R / 350" -> "8 + R / 350"
    const kmh = ms => Math.round(ms * 3.6);
    const mmss = s => s >= 3600 ? (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h' : Math.round(s / 60) + ' min';
    const pct = p => p >= 0.995 ? '100' : p < 0.005 ? '0' : Math.round(p * 100) + '';
    const PH = '<span class="ph">placeholder</span>';

    function build() {
      const FT = FIRES.debug.TYPES, UT = UAS.debug.TYPES, CAM = UAS.debug.CAM, VT = OPFOR.debug.VT, FX = OPFOR.debug.fxRules, D = DAMAGE;
      const CLS = { soft: 'Soft (fuel truck, civilians)', eng: 'Engineering', armor: 'Armour (ZBD, ZTD, PLZ)' }, cls = Object.keys(CLS);
      const MUN = Object.keys(D.R), QF = FIRES.debug.QF, munName = k => FT[k] ? FT[k].short : UT[k] ? UT[k].label : QF[k] ? QF[k].label : k, src = k => k === 'm777' || k === 'm119' ? 'Fire Mission Sim' : PH;
      const MISS = [0, 5, 10, 15, 20, 30, 50];
      const sec = [];

      sec.push(['dmg', 'Damage', `
        <p class="fm">P(struck, one burst) = Pdh × exp( −(d / R)² )</p>
        ${tbl(['Term', 'Meaning'], [
          ['d', 'ground distance, burst to vehicle, at the moment that burst lands (m)'],
          ['R', 'radius for that munition vs that class (m) — at d = R, P ≈ 37 % of Pdh'],
          ['Pdh', 'chance a burst right on the vehicle strikes it'],
          ['Mission', 'P(struck) = 1 − Π(1 − p<sub>i</sub>) — every round rolls separately; one success is enough']])}
        ${list([
          'One outcome: <b>struck or not struck</b>. Struck = stops for good, burns. No M/K/F-kill.',
          'Dice are keyed (seed | burst | vehicle), not drawn in order: 1×, 5×, 10× give the same result.',
          'Water uses the same fall-off with a shorter R. A point-detonating burst on water sits at the waterline: fragments that enter the water die in metres, and the remaining kill is shock on the hull. A direct or near-direct hit can still stop a swimming vehicle; a typical miss in the sheaf does not.',
          'R comes from the two media. Both on land: the land table. Both in the water: the water table. Burst in the water, vehicle on land: ' + D.WET_ON_LAND + ' × land R (air fragments still fly). Burst on land, vehicle in the water: the larger of water R and ' + D.LAND_ON_WET + ' × land R.',
          'Artillery, mortars, rockets and airdrops all use that medium rule. UAS keep their own rows: a drone strikes the vehicle it hits.',
          'Ships (LCU, RoRo) cannot be struck; nor can cargo still aboard.',
          'A struck vehicle is not rolled again. The rest of its column drives on past it (no bypass logic yet).',
          D.UAS_MISS ? 'UAS impacts get ' + D.UAS_MISS + ' m (1σ, each axis) guidance scatter around the aim point.' : 'UAS impacts land exactly on the aim point (no guidance scatter); a strike needs a tracked vehicle.',
          'UAS vs tanks (ZTZ-96): only the anti-armour Altius 700M and Switchblade 600 can strike one. Other UAS burst with no effect; the tank drives on.',
          'Altius 600M/700M and Switchblade 300/600 strike any other vehicle for certain within ' + D.UAS_SURE_R + ' m (or R if larger); the 700M and SB600 a tank too. LUCAS: the table below.',
          'Artillery rounds burst on the first building or terrain crest in their path (see Artillery); a burst on a building uses 3D distance.',
          'A building between a burst and a vehicle shields the vehicle completely (artillery and UAS).',
          'Drone flight paths ignore buildings (the operator steers to the end).'])}
        <h4>R and Pdh — land</h4>
        ${tbl(['Munition', ...cls.map(c => CLS[c] + '<br>R m · Pdh'), 'Source'],
          MUN.map(k => [munName(k), ...cls.map(c => { const r = D.R[k][c], p = D.PDH[k] && typeof D.PDH[k][c] === 'number' ? D.PDH[k][c] : 1; return r + ' · ' + (p === 1 ? '1' : p.toFixed(2)); }), src(k)]), 'num')}
        <h4>R — burst and vehicle both in the water</h4>
        ${tbl(['Munition', ...cls.map(c => CLS[c] + '<br>R m')],
          MUN.filter(k => !UT[k]).map(k => [munName(k), ...cls.map(c => D.radiusAt(k, c === 'soft' ? 'fuel' : c === 'eng' ? 'eng' : 'zbd', true, true))]), 'num')}
        <h4>Chance one burst strikes, by miss distance, land (%)</h4>
        ${tbl(['Munition', 'Class', ...MISS.map(m => m + ' m')],
          MUN.flatMap(k => cls.map((c, j) => [j ? '' : munName(k), CLS[c].split(' ')[0], ...MISS.map(m => pct(D.pStrike(k, c === 'soft' ? 'fuel' : c === 'eng' ? 'eng' : 'zbd', m)))])), 'num')}
        <h4>Chance one burst strikes, by miss distance, both in the water (%)</h4>
        ${tbl(['Munition', 'Class', ...MISS.map(m => m + ' m')],
          MUN.filter(k => !UT[k]).flatMap(k => cls.map((c, j) => [j ? '' : munName(k), CLS[c].split(' ')[0], ...MISS.map(m => pct(D.pStrike(k, c === 'soft' ? 'fuel' : c === 'eng' ? 'eng' : 'zbd', m, true, true)))])), 'num')}`]);

      sec.push(['arty', 'Artillery', `
        ${tbl(['Unit', 'Tubes', 'Range m', 'Angle', 'Top MV m/s', 'Charges (% of top MV)', 'Volley every', 'Sheaf m', 'Range σ m', 'Deflection σ m'],
          Object.entries(FT).map(([k, t]) => { const w = FIRES.debug.BAL.W[k]; return [t.label, t.tubes, t.min + '–' + t.max, t.angle === 'high' ? 'high only' : 'high (default) / low', w.v, w.ch.map(c => Math.round(c * 100)).join(' / '), t.interval + ' s', t.sheaf, f(t.sR), f(t.sD)]; }), 'num')}
        <p class="fm">a = g + (−k·|v|·v) &nbsp; — gravity plus quadratic drag, constant air density, 0.05 s steps</p>
        ${list([
          'R = range gun to target, m. Muzzle velocities, charges and drag are notional — not firing tables ' + PH + '.',
          'k fitted so the top charge\'s maximum range = the unit\'s max range (M777 ' + FIRES.debug.BAL.W.m777.k.toExponential(2) + ', M119 ' + FIRES.debug.BAL.W.m119.k.toExponential(2) + ', 120 mm ' + FIRES.debug.BAL.W.m120.k.toExponential(2) + ', 81 mm ' + FIRES.debug.BAL.W.m252.k.toExponential(2) + ' per m).',
          'Charge choice — Low: lowest charge that reaches at ≤ ' + FIRES.debug.BAL.LOW_MAX + ' mils. High: charge with QE closest to ' + FIRES.debug.BAL.HIGH_BEST + ' mils (within ' + FIRES.debug.BAL.HIGH_MIN + '–' + FIRES.debug.BAL.HIGH_MAX + ').',
          'Time of flight, the drawn arc and the shells all come from the computed trajectory. Height difference gun → target is included.',
          'No ammunition count or limit: the instructor sets rounds per tube each mission. Parallel sheaf: tubes spread evenly across the gun-target line over the sheaf width, then gaussian scatter (σ above). Each round fires up to 1.5 s after its volley time.',
          'Each round flies the mission path stretched to its own impact point. It bursts on the first <b>building</b> or <b>terrain crest</b> below its path (first 30 m from the guns and off-map stretches not checked).',
          'A burst on a building rolls damage by 3D distance to the vehicle. A building between any burst and a vehicle shields it completely.',
          'Not modelled: air density with height, wind, drift, fuzes, shell types, mean-point-of-impact error, different dispersion at high angle.'])}
        <h4>Call for fire — the Fire Mission Sim's mission types</h4>
        ${tbl(['Type of mission', 'Tubes', 'Rounds per tube', 'Rounds apart'],
          [['Fire for effect', 'all', 'instructor sets', 'unit\'s volley interval'], ['Immediate suppression', 'all', '1', '—'],
           ['Adjust fire', 'half, rounded up (sim: 3 of 6)', '1', '—'], ['Suppression', '1', '18', '7 s (about 2 minutes)']])}
        ${list([
          'Method of control decides only when the guns fire. <b>When ready</b>: on Send. <b>At my command</b>: laid and held until FIRE is pressed. <b>Time on target</b>: fired at TOT − time of flight, so the first rounds land at the TOT (sim clock); a TOT inside the time of flight is refused.',
          'A held mission is solved again when it fires: a unit moved meanwhile fires from its new position; a unit removed or now out of range cancels the mission.',
          'No acknowledgement delay and no one-mission-per-battery rule (both are in the sim): the instructor is the FDC.'])}
        <h4>Examples — same height gun and target</h4>
        ${tbl(['Unit', 'Range', 'Low: charge · QE · ToF', 'High: charge · QE · ToF'],
          Object.entries(FT).flatMap(([k, t]) => [1000, 3000, 5000, 10000, 15000, 20000].filter(R => R >= t.min && R <= t.max).map((R, j) => {
            const c = s => s.err ? '—' : 'ch ' + s.ch + ' · ' + Math.round(s.qe) + ' mils · ' + Math.round(s.tof) + ' s';
            return [j ? '' : t.short, R / 1000 + ' km', t.angle === 'high' ? 'n/a' : c(FIRES.debug.BAL.solve(k, R, 0, false)), c(FIRES.debug.BAL.solve(k, R, 0, true))]; })), 'num')}`]);

      sec.push(['qf', 'Quick fire', `
        ${tbl(['Munition', 'Group', 'Default count', 'Default spread (1σ) m', 'Between impacts s', 'R soft · eng · armour m'],
          Object.entries(QF).map(([k, q]) => [q.label, q.cat, q.n, q.sd, q.gap, D.R[k].soft + ' · ' + D.R[k].eng + ' · ' + D.R[k].armor]), 'num')}
        ${list([
          'For the instructor: effects land on the aim point at once. No firing unit, no flight, no range limit, no trajectory, no masking by buildings or crests on the way in.',
          'Each round lands at the aim point plus gaussian scatter (spread, 1σ each axis). One landing inside a building footprint bursts on the roof.',
          'Damage rolls exactly as for any other burst (see Damage), including the water and shoreline radii.',
          'RT-2000 rockets are treated as unitary HE; the Mk45 submunition load is not modelled. GMLRS and ATACMS are the unitary warheads.',
          'All quick-fire figures are guesses scaled from the 155 mm row by explosive weight ' + PH + '.'])}`]);

      sec.push(['uas', 'UAS', `
        ${tbl(['Type', 'Transit', 'Loiter', 'Dive', 'Endurance', 'Cruise AGL', 'Orbit r', 'Turn', 'Camera', 'Notes'],
          Object.values(UT).map(t => [t.label, t.speed + ' m/s (' + kmh(t.speed) + ' km/h)', t.loiter ? t.loiter + ' m/s' : '—', t.dive ? t.dive + ' m/s' : '—', mmss(t.endur), t.alt + ' m', t.r ? t.r + ' m' : '—', t.turn + '°/s', t.cam || 'none',
            [t.recover ? 'recoverable' : '', t.waveoff ? 'can wave off' : '', t.gps ? 'GPS target only' : '', !t.burst ? 'no warhead' : ''].filter(Boolean).join(', ') || '—']), 'num')}
        <h4>Camera tiers</h4>
        ${tbl(['Tier', 'Resolution', 'Noise', 'Blur', 'Zoom (FOV)', 'Frame drop'],
          Object.entries(CAM).map(([k, c]) => [k, Math.round(c.res * 100) + ' %', c.noise, c.blur, c.fovMin + '–' + c.fovMax + '°', Math.round(c.drop * 100) + ' %']), 'num')}
        ${list([
          'Speeds, endurance and heights: published where available, otherwise estimates — see the UAS project doc. Treat as ' + PH + '.',
          'Terminal dive starts at max(250 m, 0.45 × height) out — about a 65° dive.',
          'Out of endurance: power lost, airframe falls; the warhead does <b>not</b> detonate.',
          'No launch limits (the instructor limits them). Recovered ISR leaves the list after 10 min.',
          'Flight is automatic (orbit, route, scan); no manual flying. No drone-to-drone handoff.',
          'Camera sight lines stop at buildings and terrain: stare, SPI, marks and prepoint land on the first roof, wall or slope.',
          'Track holds through up to 2 s of masking, then drops ("Track lost: target masked"). Shift-click locks only a vehicle the camera can see.',
          'Feeds always show buildings, trees and the enemy, whatever the instructor\'s Display switches say.',
          'Feed chrome (heading tape with sensor look and airframe heading, look-down ladder, altitude, VSI, attitude ball, north arrow) is drawn in 2D on the copied video — no extra 3D pass. Headings are grid north. Training overlay, not a real ground station.'])}`]);

      sec.push(['opfor', 'Enemy vehicles', `
        ${tbl(['Type', 'L × W × H m', 'Land', 'Water', 'Gap', 'Damage class', 'Notes'],
          Object.entries(VT).map(([k, t]) => [t.name, t.L + ' × ' + t.W + ' × ' + t.H, t.land ? t.land + ' km/h' : '—', t.water ? t.water + ' km/h' : '—', t.gap + ' m',
            D.CLASS[k] ? CLS[D.CLASS[k]].split(' ')[0] : 'cannot be struck',
            [t.amph ? 'amphibious' : '', t.ship ? 'draft ' + t.draft + ' m, ' + (t.combat ? 'warship, carries no cargo' : 'offloads one vehicle at a time (30 s each unless set on the ship)') : ''].filter(Boolean).join(', ') || '—']), 'num')}
        ${list([
          'Sizes and speeds are approximate public figures ' + PH + '; speed and gap are set per group in the editor.',
          'Water = no terrain data or ground below 0.3 m.',
          'Swimming amphibians ride low (0.6 × height under water).',
          'Movement is a fixed function of the clock: column in file at the set gap, scripted holds, instructor halt/resume.',
          'No vehicle-to-vehicle avoidance. Struck vehicles do not block the road.',
          'Each ZBD lets out ' + VT.inf.squad + ' soldiers 30 m after it comes ashore, without stopping. They walk its route at ' + VT.inf.land + ' km/h and stop at its end or the next water. Each can be struck; a ZBD struck before it lands lets out nobody.'])}
        <h4>Routes and roads</h4>
        ${tbl(['Rule', 'Value'], [
          ['Follow roads', 'on by default for land groups; shortest road path between each pair of clicked points'],
          ['Road preference', 'cost per metre × ' + OPFOR.debug.roadRules.ROAD_W.join(' / ') + ' (major / mid / minor road) — ' + PH],
          ['Snap reach', 'a clicked point joins the nearest road by a straight link if one is within ' + OPFOR.debug.roadRules.ROAD_REACH + ' m'],
          ['Straight legs', 'ships; Follow roads off; either end in the water (landings, swims); no road within reach'],
          ['Spacing', 'vehicles in different groups keep 6 m between hulls; a mover steers around a stopped vehicle, which stays put'],
          ['Buildings', 'off-road legs and each vehicle of a line steer around building footprints, through gaps roughly 5 to 11 m wide or more; a vehicle on a longer way round speeds up to stay level. Amber where no way round was found, and on the short links to a road'],
          ['Road data', 'OpenStreetMap drivable roads; no one-way streets, lanes, width or traffic'],
          ['Column behind its start point', 'lined up straight back from the first stretch of road']])}`]);

      { const CV = window.__civ;
        sec.push(['civ', 'Civilians', `
        ${tbl(['Setting', 'Cars on the map', 'Fishing boats'], CV.LEVELS.map(l => [l[1], l[2] ? l[2] + ' ' + PH : 'none', CV.BOATS[l[0]] || 'none']))}
        ${list([
          'Seeded: the same cars on the same streets every run. A higher setting adds cars; it never reshuffles the lower one.',
          Math.round(CV.PARKED * 100) + ' % parked at the kerb on minor and mid roads (never on major roads); the rest drive.',
          'Driving speed by road class: ' + CV.KMH.join(' / ') + ' km/h (major / mid / minor), ±15 % per car ' + PH + '. Right-hand traffic.',
          'Drivers take a random turn at each junction (never straight back unless it is a dead end). No lights, rules or collisions — cars pass through each other.',
          'A moving car\'s position is a fixed function of the clock: pause, 10× and replays agree.',
          'Drawn as full models near where someone is looking (main view centre, open UAS feeds\' aim points; up to ' + CV.NEAR_CAP + '), untextured car silhouettes elsewhere out to ' + CV.FAR_R / 1000 + ' km, nothing beyond.',
          'UAS can track civilians exactly like enemy vehicles — the camera does not tell friend from foe.',
          'Boats: about half at anchor (swinging slowly), the rest motor at 4–8 kn between random points 0.8–3 km apart, always 150 m+ offshore and on open water. Moving boats trail a simple V wake (one flat textured shape, ~80 m long, ~19.5° arms).',
          'Civilians (cars and boats) can be struck exactly like enemy vehicles: soft class (same radii as a fuel truck), Pdh 1. A struck car stops where it is, darkens and burns; the fires log names it ("STRUCK CIVILIAN WHITE PICKUP").'])}`]); }
      sec.push(['fx', 'Effects', `
        ${tbl(['Effect', 'Rule'], [
          ['Shell burst', 'flash 0.8 s; smoke 60 s; scorch fades over 10 min'],
          ['Struck vehicle', 'model darkened, stops where hit'],
          ['Fire', 'full for ' + mmss(FX.BURN_FULL) + ', then 60 %; fuel truck 1.8× bigger; burns to end of exercise'],
          ['Smoke', FX.PUFFS + ' puffs, each rises ' + FX.PUFF_LIFE + ' s (~2.8 m/s, ~140 m), black → grey'],
          ['Wind', 'from ' + String(FX.WIND_FROM).padStart(3, '0') + '° (trade wind), one wind for all fires — ' + PH],
          ['Clock', 'all effects run on sim time: pause freezes them']])}`]);

      sec.push(['obs', 'Observation', `
        ${tbl(['Item', 'Value'], [
          ['Eye height', '1.8 m standing, 0.5 m prone'],
          ['Target height (viewshed)', '2.5 m vehicle, 0 m bare ground'],
          ['Viewshed range', '5 or 10 km'],
          ['Naked-eye field of view', '55°'],
          ['Binoculars', 'Steiner M30r 8×30, mil reticle (6400 mils); true field 7.5° — ' + PH + ', not from the spec'],
          ['Terrain', 'USGS 3DEP 1 m DEM, thinned to 10 m'],
          ['Buildings and trees', '2020 NOAA lidar; block sight on a 10 m grid; trees block completely'],
          ['OP inside a building', 'observer stands on the roof'],
          ['Map clicks (instructor)', 'land on a roof or wall when Buildings are shown, else on the ground'],
          ['Phones and tablets', (LITE ? 'THIS DEVICE: ' : '') + 'demo (lite) mode — 1x resolution, no anti-aliasing, civilians Sparse with untextured car silhouettes, trees simplified at half the distance. ?lite=1 / ?lite=0 forces it.'],
          ['Trees drawn (display only)', 'only those in 250 m cells inside some camera\'s view (main view or an open UAS feed); simpler shapes and no trunks once a tree is a few pixels across, none past about 20 km. Sight lines still use every tree.'],
          ['Terrain drawn (display only)', 'in ~1.5 km tiles; tiles outside the view are skipped, and distant tiles use every 2nd or 4th grid point (full detail near a camera and under a viewshed). Sight lines, heights and clicks still use the 10 m grid.'],
          ['Far enemy vehicles (display only)', 'drawn as a plain box of the model\'s colour once under about 3 pixels long in every camera.'],
          ['Traffic updates', 'civilian positions are redrawn at half the frame rate (every frame while a UAS feed is open)']])}`]);

      body.innerHTML = '<nav class="rnav">' + sec.map(s => `<a href="#r-${s[0]}">${s[1]}</a>`).join('') + '</nav>' +
        sec.map(s => `<section id="r-${s[0]}"><h3>${s[1]}</h3>${s[2]}</section>`).join('');
      // Keep horizontal scrolling local to each wide table, not the whole dialog.
      for (const table of body.querySelectorAll('table.rt')) {
        const wrap = document.createElement('div'); wrap.className = 'rt-scroll';
        table.before(wrap); wrap.appendChild(table);
      }
      for (const a of body.querySelectorAll('.rnav a')) a.addEventListener('click', e => { e.preventDefault(); body.querySelector(a.getAttribute('href')).scrollIntoView({ block: 'start' }); });
    }
    let built = false;   // built once per page load: the example table runs ~50 trajectory solutions
    function open(on) { if (on && !built) { build(); built = true; } dlg.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) document.getElementById('rules-x').focus(); else btn.focus(); }
    btn.addEventListener('click', () => open(dlg.hidden));
    document.getElementById('rules-x').addEventListener('click', () => open(false));
    dlg.addEventListener('click', e => { if (e.target === dlg) open(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !dlg.hidden) { e.stopPropagation(); open(false); } }, true);
    window.__rules = { open };
  })();

  // ---- render loop with label projection
  const v = new THREE.Vector3();
  BOOT.after(liteNote);                // the boot screen (BOOT, at the top) lifts itself once everything is in and drawing smoothly
  let lastT = performance.now(), lastFrameAt = performance.now();   // lastFrameAt: when the render loop last ran
  // ---- step the sim without drawing (step 4, 2026-11-14). A hidden tab gets no animation frames, so while hosting the
  //      instructor's clock, fires, enemy and drones would stop for everyone the moment they switched to ATAK or slides.
  //      ROOM calls this from PULSE whenever the render loop has not run for a while; the loop picks up from here.
  function simStep(now) {
    const dt = Math.max(0, Math.min(0.25, (now - lastT) / 1000)); lastT = Math.max(lastT, now);
    FIRES.tick(dt); OPFOR.tick(); UAS.tick();
  }
  // ---- PULSE: repeating timers that keep time in a hidden tab. A page's own setInterval drops to once a second when the
  //      tab is hidden, and to once a minute after about 5 minutes; a worker's timer does not, and its messages are not
  //      timers. One 100 ms beat from a tiny inline worker runs every job that is due. The worker exists only while a
  //      session needs it, so solo stays as it was. Falls back to setInterval if a worker can't be made.
  const PULSE = (() => {
    const jobs = new Set(); let w = null, iv = null;
    function beat() { const now = performance.now(); for (const j of jobs) if (now >= j.next) { j.next = Math.max(j.next + j.ms, now - j.ms); try { j.f(now); } catch (e) { console.error(e); } } }
    function start() {
      if (w || iv) return;
      try {
        const src = 'let h=setInterval(()=>postMessage(0),100);onmessage=()=>{clearInterval(h);close();}';
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        w = new Worker(url); URL.revokeObjectURL(url); w.onmessage = beat; w.onerror = () => { w = null; iv = setInterval(beat, 100); };
      } catch { w = null; iv = setInterval(beat, 100); }
    }
    function stopAll() { if (w) { w.postMessage(0); w = null; } if (iv) { clearInterval(iv); iv = null; } }
    return {
      every(f, ms) { const j = { f, ms, next: performance.now() + ms }; jobs.add(j); start(); return () => { jobs.delete(j); if (!jobs.size) stopAll(); }; },
      get worker() { return !!w; }
    };
  })();
  window.__pulse = PULSE;
  // ---- performance readout (Display → Diagnostics → Performance; Lee, 2026-11-03): what each frame costs, so a
  //      feature's weight can be seen by switching it on and off. Frame time, fps, JS time per module, GPU work.
  const PERF = (() => {
    const el = document.getElementById('perf'), txt = document.getElementById('perf-txt'), btn = document.getElementById('tg-perf');
    document.getElementById('perf-x').addEventListener('click', () => { if (on) btn.click(); });   // the X: same as switching Performance off
    let on = false, acc = {}, frames = 0, t0 = performance.now(), frameMs = 0, worst = 0;
    // GPU time (2026-11-16): a timer query around each frame's GL work, read back a few frames later, so the readout
    // shows what the graphics card spends, not just the JS. Spikes: any gap between frames over SPIKE_MS is logged
    // with what the frame before it spent (JS by module, GPU) and how much ran outside the loop (GC, timers, layout).
    const gl = renderer.getContext(), TQ = renderer.capabilities.isWebGL2 ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const budget = document.getElementById('gpu-budget'), budgetLabel = document.getElementById('gpu-budget-label');
    const SPIKE_MS = 70, frameBudget = 1000 / 60;
    const gpuTaps = new Set();                            // extra listeners for each GPU reading (BENCH)
    let qs = [], curQ = null, gpuAcc = 0, gpuN = 0, gpuWorst = 0, lastGpu = 0, loopT0 = 0, cur = {}, prev = null, spikes = [], big = null, made0 = [0, 0, 0];   // big: the worst spike of the last 30 s, kept so it can be read
    renderer.info.autoReset = false;                       // count every render in a frame (main view + UAS feeds)
    if (btn) btn.addEventListener('click', () => { on = !on; btn.setAttribute('aria-pressed', String(on)); el.hidden = !on; spikes = []; big = null; });
    function time(name, fn) { if (!on) return fn(); const a = performance.now(); const r = fn(); const d = performance.now() - a; acc[name] = (acc[name] || 0) + d; cur[name] = (cur[name] || 0) + d; return r; }
    function begin() {                                     // first thing in the loop; the GPU timer runs always (RES uses it)
      loopT0 = performance.now(); cur = {}; made0 = madeNow();
      if (TQ && !curQ && qs.length < 4) { curQ = gl.createQuery(); gl.beginQuery(TQ.TIME_ELAPSED_EXT, curQ); }
    }
    function pollGpu() {
      if (!TQ) return;
      const dis = gl.getParameter(TQ.GPU_DISJOINT_EXT);
      while (qs.length && gl.getQueryParameter(qs[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = qs.shift();
        if (!dis) { const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; lastGpu = v; gpuAcc += v; gpuN++; gpuWorst = Math.max(gpuWorst, v); RES.gpu(v); for (const f of gpuTaps) f(v); }
        gl.deleteQuery(q);
      }
    }
    function frame(ms) {
      const inf = renderer.info.render, mem = renderer.info.memory;
      if (curQ) { gl.endQuery(TQ.TIME_ELAPSED_EXT); qs.push(curQ); curQ = null; }
      pollGpu();
      if (!TQ && prev) RES.frame(ms, prev.js);              // no GPU timer (Safari, iOS): judge from the frame gap instead
      if (!on) { gpuAcc = 0; gpuN = 0; gpuWorst = 0; }
      if (on) {
        frameMs += ms; worst = Math.max(worst, ms); frames++; acc.calls = (acc.calls || 0) + inf.calls; acc.tris = (acc.tris || 0) + inf.triangles;
        if (ms > SPIKE_MS && prev) {                       // this gap = the last frame's loop + whatever ran after it
          const parts = Object.entries(prev.parts).filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', ');
          const line = `${ms.toFixed(0)} ms: loop JS ${prev.js.toFixed(0)}${parts ? ' (' + parts + ')' : ''} · outside loop ${Math.max(0, ms - prev.js).toFixed(0)} · GPU ${lastGpu.toFixed(0)}${prev.made ? ' · sent ' + prev.made : ''}`;
          spikes.unshift(line);
          const tn = performance.now(); if (!big || ms >= big.ms || tn - big.t > 30000) big = { ms, line, t: tn };
          spikes.length = Math.min(spikes.length, 4);
        }
      }
      renderer.info.reset();
      const now = performance.now(); if (!on || now - t0 < 1000) return;
      const n = frames || 1, f = k => ((acc[k] || 0) / n).toFixed(1);
      const heap = performance.memory ? ' · JS heap ' + Math.round(performance.memory.usedJSHeapSize / 1e6) + ' MB' : '';
      const gpu = !TQ ? ' · GPU time n/a in this browser' : gpuN ? ` · GPU ${(gpuAcc / gpuN).toFixed(1)} ms (worst ${gpuWorst.toFixed(0)})` : '';
      budget.hidden = !gpuN;
      if (gpuN) {
        const used = gpuAcc / gpuN, remaining = frameBudget - used;
        budgetLabel.textContent = `GPU · 60 fps target 16.7 ms · ${Math.abs(remaining).toFixed(1)} ms ${remaining >= 0 ? 'spare' : 'over'}`;
        budget.classList.toggle('over', remaining < 0);
        budget.style.setProperty('--used', Math.min(100, used / frameBudget * 50) + '%');
      }
      txt.textContent = `${Math.round(n * 1000 / (now - t0))} fps · frame ${(frameMs / n).toFixed(1)} ms (worst ${worst.toFixed(0)})${gpu} · res ${RES.label()}\n` +
        `JS ms/frame: fires ${f('fires')} · enemy ${f('opfor')} · UAS ${f('uas')} · civilians ${f('civ')} · trees ${f('trees')} · feeds ${f('feeds')} · draw ${f('render')}\n` +
        `GPU/frame: ${Math.round((acc.calls || 0) / n)} draw calls · ${((acc.tris || 0) / n / 1e6).toFixed(2)} M triangles · ${mem.geometries} geometries · ${mem.textures} textures${heap}` +
        (waterPreview === 'swell' ? '\nBeach swell: ' + (swellDetail.value ? 'full detail' : 'reduced for performance') : '') +
        (big ? `\nWorst spike, last 30 s (${Math.round((now - big.t) / 1000)} s ago):\n  ${big.line}` : '') +
        (spikes.length ? '\nSpikes (newest first):\n  ' + spikes.join('\n  ') : '') +
        (el.dataset.bench ? '\n' + el.dataset.bench : '');
      acc = {}; frames = 0; frameMs = 0; worst = 0; t0 = now; gpuAcc = 0; gpuN = 0; gpuWorst = 0;
    }
    // what the frame sent to the graphics card (2026-11-16): shader links (compile on first sight) and upload bytes
    // (textures, buffers), counted at the GL calls so re-uploads of existing textures and buffers show too.
    const up = { link: 0, tex: 0, buf: 0 };
    const wrap = (name, f) => { const o = gl[name]; gl[name] = function () { f(arguments); return o.apply(gl, arguments); }; };
    const srcPx = s => s ? (s.videoWidth || s.naturalWidth || s.width || 0) * (s.videoHeight || s.naturalHeight || s.height || 0) * 4 : 0;
    wrap('linkProgram', () => up.link++);
    wrap('texImage2D', a => { up.tex += a.length >= 9 ? a[3] * a[4] * 4 : srcPx(a[5]); });
    wrap('texSubImage2D', a => { up.tex += a.length >= 9 ? a[4] * a[5] * 4 : srcPx(a[6]); });
    wrap('bufferData', a => { up.buf += typeof a[1] === 'number' ? a[1] : (a[1] ? a[1].byteLength : 0); });
    wrap('bufferSubData', a => { up.buf += !a[2] ? 0 : a.length >= 5 && a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a.length >= 4 ? a[2].byteLength - (a[3] || 0) * a[2].BYTES_PER_ELEMENT : a[2].byteLength; });
    function madeNow() { return [up.link, up.tex, up.buf]; }
    const mb = v => v >= 1e6 ? (v / 1e6).toFixed(1) + ' MB' : Math.round(v / 1e3) + ' kB';
    function end() {                                       // last thing in the loop
      const d = madeNow().map((v, i) => v - made0[i]);
      const made = [d[0] ? d[0] + (d[0] > 1 ? ' shaders' : ' shader') : '', d[1] >= 1e5 ? 'textures ' + mb(d[1]) : '', d[2] >= 1e5 ? 'buffers ' + mb(d[2]) : ''].filter(Boolean).join(', ');
      prev = { js: performance.now() - loopT0, parts: cur, made };
    }
    return { time, frame, begin, end, gpuTaps, get timer() { return !!TQ; }, get loopMs() { return prev?.js; } };
  })();
  // ---- RES: automatic resolution (Lee, 2026-11-16: performance first, any device). The GPU cost follows the pixels drawn
  //      (measured: ?lite=1 at 1x took GPU from ~26 to ~15 ms), so the render scale moves to keep the GPU inside a budget:
  //      over GPU_HI ms a frame it draws fewer pixels, under GPU_LO more, never above the screen's own (MAX) or below MIN.
  //      Steps at most every RES_GAP ms; each change costs one buffer resize. Uses the GPU timer (PERF); without one
  //      (Safari, iOS) the gap between frames less our JS. ?res=auto (default) or ?res=1 / 1.5 / ... fixes it.
  //      Display -> Ground and city -> Picture (Lee, 2026-11-16): Smooth = this auto scale (default); Sharp = the screen's
  //      full resolution always (~10-15 ms more GPU on a laptop: for demos and screenshots). Kept per browser (RES_KEY).
  const RES_KEY = 'fist-trainer-picture';
  const RES = (() => {
    const q = new URLSearchParams(location.search).get('res');
    const MAX = LITE ? 1 : Math.min(devicePixelRatio, 2), MIN = Math.min(MAX, LITE ? 0.6 : 1);   // never under 1 CSS pixel on a laptop: below that the city goes soft (Lee) for ~6 ms
    const GPU_HI = 16, GPU_LO = 10, GAP_HI = 22, GAP_LO = 15, RES_GAP = 1500;
    const forced = q && q !== 'auto' && isFinite(parseFloat(q)) ? Math.max(0.25, Math.min(2, parseFloat(q))) : null;
    let sharp = false; try { sharp = localStorage.getItem(RES_KEY) === 'sharp'; } catch (e) {}
    let fixed = forced || (sharp ? MAX : null);
    let pr = renderer.getPixelRatio(), acc = 0, n = 0, t0 = performance.now(), last = 0;
    let pending = pr;
    function set(v) { pending = Math.round(v * 20) / 20; }
    function beforeDraw() {
      // GPU samples arrive after drawing. Resize at the next frame's start so that same frame repaints the cleared buffer.
      if (Math.abs(pending - pr) < 0.01) return;
      pr = pending; renderer.setPixelRatio(pr); resize(); PR_U.value = pr; last = performance.now();
    }
    if (fixed) set(fixed);
    let hold = false;                                      // BENCH holds the scale still while it measures
    let overloaded = 0, spare = 0;
    function judge(val, hi, lo) {                         // one reading a frame; acts once a second
      if (fixed || hold || document.hidden) return;
      acc += val; n++; const now = performance.now();
      if (now - t0 < 1000 || n < 8) return;
      const avg = acc / n; acc = 0; n = 0; t0 = now;
      if (now - last < RES_GAP) return;                   // let a change settle before judging again
      if (waterPreview === 'swell') {
        overloaded = avg > hi && pr <= MIN ? overloaded + 1 : 0;
        spare = avg < lo ? spare + 1 : 0;
        if (overloaded >= 4) swellDetail.value = 0;
        if (spare >= 8) swellDetail.value = 1;
      }
      if (avg > hi && pr > MIN) set(Math.max(MIN, pr * Math.max(0.8, Math.sqrt(hi / avg))));   // pixels ~ pr²
      else if (avg < lo && pr < MAX) set(Math.min(MAX, pr * 1.1));
    }
    return {
      beforeDraw,
      gpu(ms) { judge(ms, GPU_HI, GPU_LO); },
      frame(ms, js) { judge(Math.max(0, ms - js), GAP_HI, GAP_LO); },
      label() { return pr.toFixed(2) + '×' + (forced ? ' fixed' : sharp ? ' sharp' : ' auto'); },
      get sharp() { return sharp; },
      setSharp(on) {                                       // the Picture switch
        sharp = !!on; if (!NOSAVE) try { localStorage.setItem(RES_KEY, sharp ? 'sharp' : 'smooth'); } catch (e) {}
        if (forced) return;                                // ?res= in the address wins
        fixed = sharp ? MAX : null; if (sharp) { set(MAX); swellDetail.value = 1; }
        overloaded = spare = 0; acc = 0; n = 0; t0 = performance.now(); last = 0;
      },
      set hold(v) { hold = v; if (v) pending = pr; }, setScale: set,
      get pr() { return pr; }
    };
  })();
  window.__res = RES;
  { const bs = document.getElementById('rs-sharp'), bm = document.getElementById('rs-smooth');
    const show = () => { if (bs) bs.setAttribute('aria-pressed', String(RES.sharp)); if (bm) bm.setAttribute('aria-pressed', String(!RES.sharp)); };
    if (bs) bs.addEventListener('click', () => { RES.setSharp(true); show(); });
    if (bm) bm.addEventListener('click', () => { RES.setSharp(false); show(); });
    show(); }

  // ---- BENCH (2026-11-16): what each layer costs the GPU at the current view. Diagnostics -> GPU cost by layer (or
  //      window.__bench()). Hides one layer at a time and times the GPU against the full scene, measured just before
  //      and after each case so drift cancels. Also times half resolution, to show how much of the cost is pixels.
  //      Takes ~1 min; keep the camera still. Results go in the Performance readout box (and the console).
  const BENCH = (() => {
    let running = false;
    const sample = n => new Promise(res => {               // median of n GPU readings, after 3 warm-up frames
      const v = []; let skip = 3;
      const tap = ms => { if (skip > 0) { skip--; return; } v.push(ms); if (v.length >= n) { PERF.gpuTaps.delete(tap); v.sort((a, b) => a - b); res(v[v.length >> 1]); } };
      PERF.gpuTaps.add(tap);
    });
    function cases() {
      const out = [], skip = new Set(['sky']);
      for (const c of scene.children) {
        if (!c.visible || c.isLight || skip.has(c.name)) continue;
        let tris = 0; c.traverse(o => { if (o.geometry && o.visible) { const g = o.geometry, k = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0); tris += (o.isInstancedMesh ? o.count : 1) * k / 3; } });
        if (!tris) continue;
        const name = c.name || ('unnamed ' + c.type);
        if (c.name === 'city') { for (const k of c.children) if (k.visible) out.push({ name: k.name, obj: k }); }
        else out.push({ name, obj: c });
      }
      return out;
    }
    async function run() {
      if (running) return; if (!PERF.timer) { alert('This browser has no GPU timer; the benchmark needs one (try Chrome or Edge).'); return; }
      running = true; RES.hold = true;
      const el = document.getElementById('perf'), btn = document.getElementById('tg-perf');
      if (el.hidden && btn) btn.click();
      const say = t => { el.dataset.bench = t; };
      const rows = [], N = 15, list = cases();
      try {
        const base0 = await sample(N);
        for (let i = 0; i < list.length; i++) {
          const c = list[i]; say(`benchmark ${i + 1}/${list.length + 1}: ${c.name}`);
          const a = await sample(N); c.obj.visible = false; const off = await sample(N); c.obj.visible = true; const b = await sample(N);
          rows.push([c.name, (a + b) / 2 - off]);
        }
        say('benchmark: half resolution');
        const pr = RES.pr, a = await sample(N); RES.setScale(pr / 2); const half = await sample(N); RES.setScale(pr); const b = await sample(N + 5);
        rows.sort((x, y) => y[1] - x[1]);
        const txt = `GPU cost by layer at this view (full scene ${base0.toFixed(1)} ms, res ${pr.toFixed(2)}×):\n` +
          rows.map(([n, d]) => `  ${n.padEnd(22)} ${d >= 0 ? '−' : '+'}${Math.abs(d).toFixed(1)} ms`).join('\n') +
          `\n  half resolution        −${Math.max(0, (a + b) / 2 - half).toFixed(1)} ms (pixels' share of the cost)`;
        console.log(txt); say(txt);
      } finally { running = false; RES.hold = false; }
    }
    return { run };
  })();
  window.__bench = () => BENCH.run();
  if (!STUDENT && new URLSearchParams(location.search).has('waterBench')) {
    window.__waterBench = async () => {
      if (ground.material !== photoMat || mapView || obs || NET.host) {
        throw Error('Use the solo 3D photo terrain for the water comparison');
      }
      const { run } = await import('../../tools/water-benchmark.mjs');
      return run({ renderer, camera, controls, ground, sea, sky, waterFragment, skyFragment, hasSun, hasFoam,
        groundShader, seaShader, makeWaterMask, gpuTaps: PERF.gpuTaps, timer: PERF.timer, loopMs: () => PERF.loopMs,
        skyView(on) {
          if (!on) { leaveObserver(); return; }
          const mount = SKETCH.ops.find(o => o.kind === 'camera');
          if (!mount) throw Error('Beach camera unavailable');
          enterObserver(mount);
          yaw = Math.atan2(SUN_POSITION.x, -SUN_POSITION.z);
          pitch = Math.atan2(SUN_POSITION.y, Math.hypot(SUN_POSITION.x, SUN_POSITION.z));
          applyLook();
        }
      });
    };
  }
  { const b = document.getElementById('tg-bench'); if (b) b.addEventListener('click', () => BENCH.run()); }
  // ---- ROOM (multiplayer; plan in Trainer/notes/trainer-multiplayer.md). The host (instructor) runs the sim and sends: the
  //      enemy groups and halts, firing units, civilian level and damage when they change; every drone, launch point, mark,
  //      who flies what, and the clock 5x a second; each burst and strike as it happens. A student moves the enemy and
  //      civilians itself from those and the clock, mirrors the drones, and sends back commands (UAS orders, Take control)
  //      and the camera of any drone it flies.
  //      Link (step 3): a websocket to the Cloudflare relay (source: Fires Lab\relay\, beside the repo) at RELAY_URL, or
  //      &relay=local (ws://<this host>:8787, i.e. `npm run dev` in relay\) or &relay=wss://…; &relay=tab (or no relay) is
  //      a BroadcastChannel (tabs of one browser). The relay sends host messages to every student (or to the one named in
  //      "to") and student messages to the host, and itself says bye / hostbye / nohost / hostok.
  //      Instructor PIN: the host claims the session with a PIN (&pin=, else one kept in this browser's localStorage per
  //      code); another instructor is refused while the session is held. The Live Session panel shows a link carrying it.
  //      openRoom() starts the link from NET (at load, or when an instructor hosts or a student gives a callsign: SESSION
  //      below); ROOM.stop() ends a hosted session and leaves the sim as it is (solo again).
  // ---- CHAT (Lee, 2026-11-15): one group chat for everyone in a live session, for announcements ("pausing for lunch").
  //      No private messages, nothing stored: the instructor's page keeps the last CHAT_KEEP lines and sends them to anyone
  //      who joins or reconnects (in 'full'). A student's line goes to the instructor as 'say'; the instructor's page stamps
  //      it (id, sim time) and sends it to everyone as 'chat'. The instructor's pause / resume posts a line by itself.
  //      The icon sits beside Rules and Assumptions, shown only while a session is open (CHAT.room from openRoom / stop).
  const CHAT = (() => {
    const CHAT_KEEP = 100, MAX = 300;
    const $ = id => document.getElementById(id);
    const btn = $('chat-btn'), win = $('chat'), log = $('chat-log'), form = $('chat-f'), inp = $('chat-in'), num = $('chat-n'), toast = $('chat-toast');
    let lines = [], seen = new Set(), unread = 0, toastT = 0, nextId = 1;
    const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, MAX);
    const tstr = t => { t = Math.max(0, Math.floor(t || 0)); return 'T+' + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
    function row(l) {
      const d = document.createElement('div'); d.className = 'cl' + (l.host ? ' host' : '') + (l.sys ? ' sys' : '');
      const t = document.createElement('span'); t.className = 'ct'; t.textContent = tstr(l.t); d.appendChild(t);
      if (!l.sys) { const c = document.createElement('span'); c.className = 'cs'; c.textContent = l.cs; d.appendChild(c); }
      d.appendChild(document.createTextNode(l.text)); return d;
    }
    function draw() {
      log.textContent = '';
      if (!lines.length) { const p = document.createElement('div'); p.className = 'empty'; p.textContent = 'No messages yet. Everyone in the session sees what is written here.'; log.appendChild(p); }
      for (const l of lines) log.appendChild(row(l));
      log.scrollTop = log.scrollHeight;
    }
    function badge() { num.hidden = true; btn.classList.toggle('unread', !!unread); btn.title = unread ? 'Session chat: new messages' : 'Session chat'; }   // no count (Lee): the icon lights up instead
    function showToast(l) {
      toast.textContent = ''; const b = document.createElement('b'); b.textContent = l.sys ? 'SESSION' : l.cs; toast.append(b, document.createTextNode(l.text));
      toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 6000);
    }
    function add(l, quiet) {                         // one line from the instructor's page (or made there)
      if (!l || seen.has(l.id)) return;
      seen.add(l.id); lines.push(l); if (lines.length > CHAT_KEEP) lines.splice(0, lines.length - CHAT_KEEP);
      if (!win.hidden) { draw(); return; }
      if (quiet || l.cs === NET.cs && !l.sys) return;
      unread++; badge(); showToast(l);
    }
    function load(arr) { lines = []; seen = new Set(); for (const l of arr || []) { seen.add(l.id); lines.push(l); } if (!win.hidden) draw(); }
    function open(on) {
      win.hidden = !on; btn.setAttribute('aria-expanded', String(on));
      if (on) { unread = 0; badge(); toast.hidden = true; draw(); inp.focus(); }
    }
    // the instructor's page: stamp a line, keep it, send it to everyone
    function post(cs, text, opt) {
      text = clean(text); if (!text || !NET.host || !ROOM) return;
      const l = Object.assign({ id: NET.room + ':' + (nextId++) + ':' + Date.now().toString(36), t: FIRES.debug.simT, cs: clean(cs).slice(0, 20) || '?', text }, opt || {});
      add(l, cs === NET.cs || !!(opt && opt.sys)); ROOM.send('chat', { line: l });   // the instructor isn't told of their own lines or pauses
    }
    form.addEventListener('submit', e => {
      e.preventDefault(); const text = clean(inp.value); if (!text || !ROOM) return; inp.value = '';
      if (NET.host) post(NET.cs, text, { host: true }); else ROOM.send('say', { text });
    });
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') open(false); });   // typing never drives the sim
    btn.addEventListener('click', () => open(win.hidden));
    $('chat-x').addEventListener('click', () => open(false));
    toast.addEventListener('click', () => open(true));
    return {
      room(on) { btn.hidden = !on; if (!on) { open(false); toast.hidden = true; lines = []; seen = new Set(); unread = 0; badge(); } },
      add, load, post, get lines() { return lines; }, clean
    };
  })();
  window.__chat = CHAT;

  const RELAY_URL = 'wss://fist-relay.fireslab.workers.dev';   // deployed 2026-11-13 (`npx wrangler deploy` in relay\)
  let ROOM = null;
  const roomHooks = { roster() {}, refused() {} };             // filled in by SESSION
  function openRoom() {
    if (ROOM || !NET.room || !NET.cs) return ROOM;
    ROOM = makeRoom(); window.__room = ROOM; CHAT.room(true);
    return ROOM;
  }
  function makeRoom() {
    const q = new URLSearchParams(location.search), rq = q.get('relay');
    const relay = rq === 'tab' ? null : rq === 'local' ? 'ws://' + location.hostname + ':8787' : rq && /^wss?:\/\//.test(rq) ? rq : RELAY_URL || null;
    const me = Math.random().toString(36).slice(2, 10), code = NET.room;
    let pin = '';
    if (NET.host && relay) {
      try { pin = q.get('pin') || localStorage.getItem('fist-room-pin-' + code) || ''; } catch {}
      if (!pin) pin = String(Math.floor(1000 + Math.random() * 9000));
    }
    const keepPin = () => { try { localStorage.setItem('fist-room-pin-' + code, pin); } catch {} };   // on the relay's hostok
    let handle = () => {}, onLink = () => {};
    const link = (() => {
      if (!relay) { const ch = new BroadcastChannel('fist-room-' + code); ch.onmessage = e => handle(e.data); return { post: o => ch.postMessage(o), close: () => ch.close() }; }
      const url = relay.replace(/\/+$/, '') + '/room/' + encodeURIComponent(code) + '?' +
        new URLSearchParams({ role: NET.host ? 'host' : 'student', id: me, cs: NET.cs, pin });
      let ws = null, tries = 0, shut = false;
      const connect = () => {
        if (shut) return;
        ws = new WebSocket(url);
        ws.onopen = () => { tries = 0; onLink('open'); };
        ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); };
        ws.onclose = e => {
          ws = null;
          if (shut) return;
          if (e.code === 4003) { onLink('refused'); return; }          // another instructor holds this code: don't retry
          onLink('closed'); setTimeout(connect, Math.min(10000, 1000 * 2 ** tries++));
        };
      };
      connect();
      return { post: o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { shut = true; if (ws) ws.close(1000); } };
    })();
    const send = (type, o) => link.post(Object.assign({ type, from: me, cs: NET.cs }, o || {}));
    const timers = [], every = (f, ms) => timers.push(PULSE.every(f, ms));   // PULSE: keeps time in a hidden tab
    const F = FIRES.debug, O = OPFOR.debug, badge = document.getElementById('room-badge');
    const slot = document.getElementById('room-slot'), whoBox = document.getElementById('room-who'), whoList = document.getElementById('room-who-list');
    let rosterOpen = false;
    // Host only: the count in the banner opens into the callsigns currently connected. Students keep a plain status line.
    const paintWho = who => {
      whoList.textContent = '';
      const list = who || [], tally = new Map();
      for (const cs of list) tally.set(cs, (tally.get(cs) || 0) + 1);
      if (!tally.size) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No one has joined yet.'; whoList.appendChild(li); return; }
      for (const [cs, n] of [...tally.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' }))) {
        const li = document.createElement('li'); li.textContent = n > 1 ? cs + ' ×' + n : cs; whoList.appendChild(li);
      }
    };
    const setRosterOpen = on => {
      rosterOpen = !!on && badge.classList.contains('host');
      whoBox.hidden = !rosterOpen;
      if (!badge.classList.contains('host')) return;
      badge.setAttribute('aria-expanded', rosterOpen ? 'true' : 'false');
      badge.title = rosterOpen ? 'Hide who is in the session' : 'Show who is in the session';
    };
    const onBadgeClick = () => { if (badge.classList.contains('host')) setRosterOpen(!rosterOpen); };
    const onBadgeKey = e => {
      if (!badge.classList.contains('host')) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRosterOpen(!rosterOpen); }
      else if (e.key === 'Escape' && rosterOpen) { e.preventDefault(); setRosterOpen(false); }
    };
    const onDocPointer = e => { if (rosterOpen && !slot.contains(e.target)) setRosterOpen(false); };
    const onDocKey = e => {
      if (e.key !== 'Escape' || !rosterOpen) return;
      setRosterOpen(false); e.preventDefault(); e.stopPropagation();   // first Escape only closes the list
    };
    badge.addEventListener('click', onBadgeClick);
    badge.addEventListener('keydown', onBadgeKey);
    document.addEventListener('pointerdown', onDocPointer);
    document.addEventListener('keydown', onDocKey, true);
    const say = (text, cls, title) => {
      slot.hidden = false; badge.hidden = false; badge.textContent = text; badge.className = cls || '';
      if (cls === 'host') {
        badge.setAttribute('role', 'button'); badge.tabIndex = 0; badge.setAttribute('aria-controls', 'room-who');
        setRosterOpen(rosterOpen);
      } else {
        rosterOpen = false; whoBox.hidden = true;
        badge.setAttribute('role', 'status'); badge.removeAttribute('tabindex');
        badge.removeAttribute('aria-controls'); badge.removeAttribute('aria-expanded');
        badge.title = title || '';
      }
    };
    const struckList = () => [...O.struck].map(([k, w]) => { const [g, i] = k.split(':').map(Number); return { g, i, t: w.t, cause: w.cause }; });
    const onUnload = () => send(NET.host ? 'hostbye' : 'bye');
    addEventListener('beforeunload', onUnload);
    function stop() {
      onUnload(); link.close(); for (const off of timers) off();
      removeEventListener('beforeunload', onUnload);
      badge.removeEventListener('click', onBadgeClick);
      badge.removeEventListener('keydown', onBadgeKey);
      document.removeEventListener('pointerdown', onDocPointer);
      document.removeEventListener('keydown', onDocKey, true);
      rosterOpen = false; whoBox.hidden = true; slot.hidden = true;
      NET.emit = () => {}; badge.hidden = true;
      if (NET.host) { NET.room = null; NET.host = false; }
      ROOM = null; window.__room = null; CHAT.room(false);
    }
    if (NET.host) {
      const students = new Map();                 // tab id -> { cs, seen }
      const roster = () => { const n = students.size, who = [...students.values()].map(s => s.cs);
        paintWho(who);
        say('Session ' + code + ' · ' + n + ' student' + (n === 1 ? '' : 's'), 'host');
        roomHooks.roster(who, pin); };
      const dmg = () => ({ opfor: struckList(), civ: CIV.hits() });
      const full = to => send('full', { to, opfor: O.netState(), units: F.unitList(), civ: CIV.debug.level, clock: { t: F.simT, speed: F.speed }, dmg: dmg(), uas: UAS.netState(), chat: CHAT.lines, ops: SKETCH.ops });
      NET.emit = (type, o) => send(type, o);
      onLink = st => {
        if (st === 'open') roster();
        else if (st === 'refused') { say('Session ' + code + ' is held by another instructor', 'lost'); roomHooks.refused(); }
        else say('Session ' + code + ' · relay connection lost, retrying…', 'lost');
      };
      handle = m => {
        if (!m || m.from === me) return;
        if (m.type === 'hostok') { keepPin(); return; }
        if (m.type === 'hello' || m.type === 'ping') {
          const isNew = !students.has(m.from); students.set(m.from, { cs: m.cs, seen: performance.now() });
          if (m.type === 'hello') { full(m.from); if (isNew) FIRES.log(m.cs + ' joined the session'); }
          if (isNew) roster();
        } else if (m.type === 'bye') { const s = students.get(m.from); if (s) { students.delete(m.from); FIRES.log(s.cs + ' left the session'); roster(); } }
        else if (m.type === 'say') { if (students.has(m.from)) CHAT.post(m.cs, m.text); }   // a student's chat line: stamp it, send to all
        else if (m.type === 'cmd') UAS.runCmd(m.op, m.a || {}, m.cs);
        else if (m.type === 'cam') { const d = UAS.droneById(m.d); if (d && UAS.debug.ctl.get(d.id) === m.cs) UAS.applyCam(d, m.cam); }
      };
      every(now => { if (now - lastFrameAt > 300) simStep(now); }, 100);   // tab hidden: no frames, so step the sim here
      every(() => send('uas', Object.assign(UAS.netState(), { clock: { t: F.simT, speed: F.speed } })), 200);   // one message: the relay bills per message
      const last = {};
      const changed = (k, v) => { const j = JSON.stringify(v); if (j === last[k]) return false; last[k] = j; return true; };
      changed('opfor', O.netState()); changed('units', F.unitList()); changed('civ', CIV.debug.level);
      let wasPaused = F.speed === 0;
      every(() => {
        const p = F.speed === 0;                   // pause / resume: say so in the chat (seen within a second)
        if (p !== wasPaused) { wasPaused = p; CHAT.post('SESSION', p ? 'Instructor paused the sim.' : 'Instructor resumed the sim.', { sys: true }); }
        const op = O.netState(), un = F.unitList();
        if (changed('opfor', op)) send('opfor', { opfor: op });
        if (changed('units', un)) send('units', { units: un });
        if (changed('civ', CIV.debug.level)) send('civ', { civ: CIV.debug.level });
        send('dmg', { dmg: dmg() });
        const now = performance.now();
        for (const [id, s] of students) if (now - s.seen > 7000) { students.delete(id); FIRES.log(s.cs + ' lost contact'); roster(); }
      }, 1000);
      roster();
      return { send, students, stop, get pin() { return pin; } };
    }
    // ---- student
    let joined = false, lastHost = 0, paused = false, hostId = null, lost = false;
    const HOST_TYPES = new Set(['full', 'uas', 'clock', 'opfor', 'units', 'civ', 'burst', 'shot', 'strike', 'dmg', 'hostbye', 'chat']);
    // a message from a different instructor page than the one this student joined (the instructor reloaded, or hosts from
    // another computer) means a fresh sim: missions, wrecks and drones from the old one would be stale, so start clean
    function sameHost(m) {
      if (!m.from || !HOST_TYPES.has(m.type)) return true;    // relay notices, and other students' messages over a tab link
      if (!hostId) { hostId = m.from; return true; }
      if (m.from === hostId) return true;
      say('Session ' + code + ' · the instructor restarted, rejoining…', 'lost');
      stop(); setTimeout(() => location.reload(), 300); return false;
    }
    const status = () => say('Session ' + code + ' · ' + NET.cs + (paused ? ' · PAUSED BY INSTRUCTOR' : ''), paused ? 'paused' : 'ok');
    function strikeOne(s) {
      if (s.g !== undefined) { const g = O.groups.find(o => o.id === s.g); return !!g && O.strike(g, s.i, s.t, s.cause); }
      return CIV.strike(s.civ, s.t, !!s.boat);
    }
    const applyDmg = d => { for (const s of d.opfor || []) strikeOne(s); for (const s of d.civ || []) strikeOne(s); };   // already-struck ones are skipped
    function clock(c) {
      lastHost = performance.now(); lost = false; F.speed = c.speed;
      if (Math.abs(F.simT - c.t) > 0.3) F.simT = c.t;
      const p = c.speed === 0; if (p !== paused || !badge.textContent.includes(NET.cs)) { paused = p; status(); }
    }
    onLink = st => {
      if (st === 'open') { joined = false; send('hello'); }          // (re)connected: ask for the full state again
      else if (st === 'closed') say('Session ' + code + ' · relay connection lost, retrying…', 'lost');
    };
    handle = m => {
      if (!m || m.from === me) return;
      if (!sameHost(m)) return;
      if (m.type === 'nohost') { if (!joined) say('Session ' + code + ' · waiting for the instructor…', 'lost'); return; }
      if (m.type === 'full') {
        if (m.to !== me) return;
        joined = true; clock(m.clock);
        CIV.set(m.civ); FIRES.setUnits(m.units); O.applyNet(m.opfor); UAS.applyNet(m.uas); applyDmg(m.dmg); CHAT.load(m.chat);
        if (m.ops) setOps(m.ops);
        status(); return;
      }
      if (!joined) return;
      if (m.type === 'clock') clock(m);
      else if (m.type === 'uas') { if (m.clock) clock(m.clock); UAS.applyNet(m); }
      else if (m.type === 'opfor') O.applyNet(m.opfor);
      else if (m.type === 'units') FIRES.setUnits(m.units);
      else if (m.type === 'civ') CIV.set(m.civ);
      else if (m.type === 'burst') FIRES.blast(m.e, m.n, m.s, m.y, m.k);
      else if (m.type === 'shot') FIRES.netShot(m);
      else if (m.type === 'strike') strikeOne(m);
      else if (m.type === 'dmg') applyDmg(m.dmg);
      else if (m.type === 'chat') CHAT.add(m.line);
      else if (m.type === 'hostbye') { lastHost = 0; joined = false; F.speed = 0; say('Session ' + code + ' · the instructor left', 'lost'); }
    };
    UAS.setSend((op, a) => send('cmd', { op, a }));
    say('Session ' + code + ' · joining as ' + NET.cs + '…', 'lost');
    send('hello');
    every(() => { if (!joined) send('hello'); else send('ping'); }, 1500);
    every(() => { if (joined) for (const c of UAS.camOut()) send('cam', c); }, 200);
    every(() => {                                  // no word from the instructor for 5 s: say so and hold the clock, so the
      if (!joined) return;                         // enemy doesn't drive on here while the instructor's sim has stopped
      const quiet = performance.now() - lastHost > 5000;
      if (quiet && !lost) { lost = true; F.speed = 0; say('Session ' + code + ' · lost the instructor, waiting…', 'lost'); }
      else if (!quiet && badge.className === 'lost') status();
    }, 1000);
    return { send, stop };
  }

  // ---- welcome screen and live sessions (2026-11-13). A plain /trainer/ opens the welcome screen: Start Sandbox (solo,
  //      as before), Host Live Session (solo plus a session code: hostSession) or Join Live Session (code + callsign, then
  //      the page reloads as ?join=CODE&cs=CALLSIGN). A student link ?join=CODE without &cs asks only for the callsign.
  //      An instructor can also host later from the topbar's Host Live Session button. The Live Session panel (w-session)
  //      shows the code, the join link and its QR code (qrcode-generator, bundled in vendor/ and loaded only when needed),
  //      who has joined, the link for hosting from another computer, and End session.
  //      The callsign is remembered in localStorage ('fist-callsign'): the one thing a student writes, a preference only.
  const SESSION = (() => {
    const $ = id => document.getElementById(id);
    const WORDS = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'KILO', 'LIMA', 'MIKE', 'OSCAR', 'PAPA', 'ROMEO', 'SIERRA', 'TANGO', 'VICTOR', 'WHISKEY', 'YANKEE', 'ZULU'];
    const newCode = () => WORDS[Math.floor(Math.random() * WORDS.length)] + (10 + Math.floor(Math.random() * 90));
    const { setQuery, base, relayQ } = WELCOME;
    const hostBtn = $('host-btn'), win = $('w-session');
    let retries = 0;

    // ---- hosting
    function syncBtn() {
      const short = NET.host ? 'Live' : 'Host';
      const suffix = document.createElement('span');
      suffix.textContent = NET.host ? ' Session' : ' Multiplayer Session';
      hostBtn.replaceChildren(short, suffix);
      hostBtn.setAttribute('aria-label', short + suffix.textContent);
      hostBtn.title = NET.host ? 'Session code, join link and who has joined' : 'Open a multiplayer session: others join your battlefield with a code';
    }
    function hostSession(code) {
      if (STUDENT || ROOM) return;
      NET.room = code; NET.host = true; NET.cs = NET.cs || 'INSTRUCTOR';
      setQuery({ room: code, pin: null });
      openRoom(); syncBtn(); draw([]); __wins.show('w-session', true);
    }
    function endSession() {
      if (!ROOM || !NET.host) return;
      ROOM.stop(); setQuery({ room: null, pin: null }); syncBtn(); __wins.show('w-session', false);
      FIRES.log('Live session ended');
    }
    roomHooks.refused = () => {                 // a code someone else holds: a fresh code for a generated one, else say so
      if (retries++ < 5 && !new URLSearchParams(location.search).get('pin')) { ROOM.stop(); hostSession(newCode()); }
      else $('ss-who').textContent = 'Another instructor holds this code. End the session and host again for a new code.';
    };
    roomHooks.roster = (who, pin) => { draw(who, pin); };
    let qrFor = '';
    function draw(who, pin) {
      if (!NET.host) return;
      const link = base() + '?join=' + NET.room + relayQ;
      $('ss-code').textContent = NET.room;
      $('ss-link').value = link;
      $('ss-who').textContent = who && who.length ? 'Joined: ' + who.join(', ') : 'No one has joined yet.';
      if (pin !== undefined) { $('ss-pinlink').textContent = base() + '?room=' + NET.room + '&pin=' + pin + relayQ; $('ss-pin').hidden = !pin; }
      if (qrFor !== link) { qrFor = link; qr(link); }
    }
    let qrLib = null;
    function qr(text) {
      const box = $('ss-qr'); box.textContent = '';
      qrLib = qrLib || new Promise((ok, bad) => { if (window.qrcode) return ok(window.qrcode);
        const s = document.createElement('script'); s.src = 'vendor/qrcode.min.js';   // bundled (MIT), so the QR works on an offline local session
        s.onload = () => window.qrcode ? ok(window.qrcode) : bad(); s.onerror = bad; document.head.appendChild(s); });
      qrLib.then(lib => { if (qrFor !== text) return; const c = lib(0, 'M'); c.addData(text); c.make(); box.innerHTML = c.createSvgTag(4, 0); box.hidden = false; })
        .catch(() => { qrLib = null; box.hidden = true; });
    }
    hostBtn.addEventListener('click', () => { if (NET.host) __wins.show('w-session', win.hidden); else hostSession(newCode()); });
    $('ss-end').addEventListener('click', endSession);
    $('ss-copy').addEventListener('click', () => {
      const i = $('ss-link'); i.select();
      (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).catch(() => document.execCommand('copy'))
        .finally(() => { $('ss-copy').textContent = 'Copied'; setTimeout(() => { $('ss-copy').textContent = 'Copy'; }, 1500); });
    });
    syncBtn();
    if (!NET.host && !win.hidden) __wins.show('w-session', false);   // a panel left open last time, with no session now

    // Don't advertise an instructor map that may still fail to load. Student
    // links and callsign submissions connect as before.
    WELCOME.ready(a => { if (a === 'host') BOOT.after(() => hostSession(newCode())); else openRoom(); });
    if (NET.room && NET.cs) {
      if (NET.host) BOOT.after(openRoom);
      else openRoom();
    }
    return { hostSession, endSession, newCode };
  })();
  window.__session = SESSION;

  // ---- student screen: on the map (not at an OP, not in a feed) hide the enemy, civilians, bursts, smoke and fire
  //      for the one main render, then put them back. Feeds render first with their own rules, so they still see the
  //      ground and the vehicles. The trajectory arc is never part of this: it is god's-eye truth, hidden for the
  //      whole student session, on the map and at an OP.
  function studentVeil() {
    const list = [OPFOR.debug.root, OPFOR.debug.pips, OPFOR.debug.lines, OPFOR.debug.handles, OPFOR.debug.fxRoot, CIV.debug.grp, FIRES.debug.fxGroup];
    const out = []; for (const o of list) if (o) { out.push([o, o.visible]); o.visible = false; }
    return out;
  }
  if (STUDENT) {
    document.getElementById('vw-map').click();               // the student's main view is the 2D map
    window.__opfor.showEnemy = false; window.__opfor.showRoutes = false;
    FIRES.debug.arcGroup.visible = false;                    // the arc and the shell markers stay off, including at an OP
  }
  let lastFrameStart = performance.now();
  // ---- MAP GRID LABELS (Lee, 2026-11-11): in the 2D Map view the 1 km grid is numbered in the margins like a printed
  //      map: easting along the top and bottom, northing down both sides, two principal digits (621000 E -> 21), plus a
  //      grid zone box (zone and 100 km square at the view centre). Every 2nd, 5th or 10th line when zoomed out so the
  //      numbers never crowd. Shown with Display -> Grid; hidden in 3D, at an OP and in UAS feeds (HTML, not in the scene).
  const MAPGRID = (() => {
    const box = document.createElement('div'); box.id = 'mapgrid'; box.hidden = true; document.body.insertBefore(box, labelBox.nextSibling);
    const gzd = document.createElement('div'); gzd.className = 'gzd'; box.appendChild(gzd);
    const pool = []; let used = 0;
    const lab = (txt, x, y, cls) => {
      let d = pool[used]; if (!d) { d = document.createElement('div'); box.appendChild(d); pool.push(d); }
      used++; if (d.textContent !== txt) d.textContent = txt; d.className = 'gl ' + cls;
      d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.display = '';
    };
    const P = new THREE.Vector3(), MIN_PX = 46, STEPS = [1, 2, 5, 10];
    const sx = (x, z) => { P.set(x, 0, z).project(camera); return (P.x + 1) / 2 * canvas.clientWidth; };
    const sy = (x, z) => { P.set(x, 0, z).project(camera); return (1 - P.y) / 2 * canvas.clientHeight; };
    let top = 0, bottom = 0;
    function edges() {                    // the margins: below the banner, above the readout
      const tb = document.getElementById('topbar'), rd = document.querySelector('.readout');
      top = tb ? tb.getBoundingClientRect().bottom : 0;
      bottom = rd ? rd.getBoundingClientRect().top : canvas.clientHeight;
    }
    addEventListener('resize', edges);
    function tick() {
      const on = mapView && groups.grid.visible;
      if (box.hidden !== !on) { box.hidden = !on; if (on) edges(); }
      if (!on) return;
      used = 0;
      const w = canvas.clientWidth, t = controls.target, E0 = CE + PLAY.x0, E1 = CE + PLAY.x1, N0 = CN - PLAY.z1, N1 = CN - PLAY.z0;
      const kmPx = Math.abs(sx(t.x + 1000, t.z) - sx(t.x, t.z)), step = 1000 * (STEPS.find(k => k * kmPx >= MIN_PX) || 20);
      const yTop = top + 6, yBot = bottom - 6;
      for (let e = Math.ceil(E0 / step) * step; e <= E1; e += step) {          // eastings: top and bottom margins
        const x = sx(e - CE, t.z); if (x < 28 || x > w - 28) continue;
        const txt = String(Math.floor((e % 100000) / 1000)).padStart(2, '0');
        lab(txt, x, yTop, 'e top'); lab(txt, x, yBot, 'e bot');
      }
      for (let n = Math.ceil(N0 / step) * step; n <= N1; n += step) {          // northings: both side margins
        const y = sy(t.x, CN - n); if (y < top + 64 || y > bottom - 30) continue;   // clear of the zone box
        const txt = String(Math.floor((n % 100000) / 1000)).padStart(2, '0');
        lab(txt, 8, y, 'n left'); lab(txt, w - 8, y, 'n right');
      }
      for (let i = used; i < pool.length; i++) pool[i].style.display = 'none';
      const g = (FIRES.debug.toGrid(CE + t.x, CN - t.z) || '').split(' ');
      const txt = g.length > 1 ? 'GZD ' + g[0] + '  ·  ' + g[1] + '  ·  1 km grid' : '';
      if (gzd.textContent !== txt) gzd.textContent = txt;
      gzd.style.top = (top + 30) + 'px';
    }
    return { tick };
  })();
  (function loop(now, once) {
    now = now || performance.now(); const dt = Math.max(0, Math.min(0.25, (now - lastT) / 1000)); lastT = Math.max(lastT, now);   // simStep may have run since this frame's timestamp
    RES.beforeDraw();
    PERF.begin();
    PERF.time('fires', () => FIRES.tick(dt));
    PERF.time('opfor', () => OPFOR.tick());
    PERF.time('uas', () => UAS.tick());
    PERF.time('civ', () => CIV.tick(FIRES.debug.simT, UAS.feedFocus()));
    if (!obs) { navTick(dt); controls.update(); } else obsTick(dt); reticleTick(); sky.position.copy(camera.position); WATER.time.value = now / 1000;
    const cams = [camera, ...UAS.feedCams()];
    PERF.time('trees', () => { CITY.treeTick(cams); GROUND.update(cams); OPFOR.farTick(cams); });
    if (!glLost) {
      PERF.time('feeds', () => UAS.renderFeeds());
      const veiled = STUDENT && !obs ? studentVeil() : null;     // the student's map hides what only the sensors may show
      PERF.time('render', () => {
        if (UAS.feedCovers()) { /* a full-screen in-page feed (phones) hides the main view: don't draw it */ }
        else if (quadRender()) { /* the sUAS feed: hazed, and broken up past Q_CLEAR (QFX) */ }
        else if (obs && camOP && camIR) { renderer.render(scene, camera); UAS.irOver(camera); }   // a camera OP in IR: straight to screen, so the hot pass keeps the depth
        else if (FXAA) FXAA.render(scene, camera); else renderer.render(scene, camera);
      });
      if (veiled) for (const [o, v] of veiled) o.visible = v;
    }
    BOOT.frame(now - lastFrameStart); PERF.frame(now - lastFrameStart); lastFrameStart = now; lastFrameAt = performance.now();
    PERF.time('labels', () => {
      MAPGRID.tick();
      OPFOR.placeLabels();
      symTagTick(camera, canvas.clientWidth, canvas.clientHeight);
      if (!labelBox.hidden) {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        for (const t of tags) {
          v.copy(t.v).project(camera);
          const show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
          t.d.style.display = show ? '' : 'none';
          if (show) pinTag(t.d, (v.x + 1) / 2 * w, (1 - v.y) / 2 * h - 0.005 * camera.projectionMatrix.elements[5] * h);
        }
      }
      finishTags();
    });
    PERF.end();
    if (!once) requestAnimationFrame(loop);
    // testing aid: window.__frame() runs one frame by hand (a page in a hidden window gets no animation frames)
    if (!window.__frame) window.__frame = () => loop(performance.now(), true);
  })();
})().catch(err => { const m = 'Sandbox could not start in this browser. ' + (err.message || 'Please retry.');
  if (window.__boot) window.__boot.fail(m); else { const l = document.getElementById('loading'); l.hidden = false; l.textContent = m; } });
