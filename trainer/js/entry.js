(() => {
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
  // Resolve the entry choice before terrain loading starts. Room links can bypass the menu.
  const WELCOME = (() => {
    const $ = id => document.getElementById(id), wl = $('welcome'), form = $('wl-form');
    const setQuery = p => { const u = new URL(location.href); for (const [k, v] of Object.entries(p)) { if (v == null) u.searchParams.delete(k); else u.searchParams.set(k, v); } history.replaceState(null, '', u); };
    const base = () => location.origin + location.pathname;
    const relayQ = (r => r ? '&relay=' + encodeURIComponent(r) : '')(new URLSearchParams(location.search).get('relay'));   // links carry &relay= on
    let selected;
    const choice = new Promise(resolve => { selected = resolve; });
    let lastCs = ''; try { lastCs = localStorage.getItem('fist-callsign') || ''; } catch {}
    let primary = $('wl-demo');
    try {
      if (localStorage.getItem('fist-trainer-scenario-name-v1')) {
        primary = $('wl-start');
        $('wl-main').prepend(primary);
        primary.classList.add('wl-big'); $('wl-demo').classList.remove('wl-big');
      }
    } catch {}
    function show(mode) {
      wl.hidden = false;
      const joinOnly = mode === 'callsign';
      $('wl-main').hidden = mode !== 'main'; form.hidden = mode === 'main';
      $('wl-code-l').hidden = joinOnly;
      $('wl-form-t').textContent = joinOnly ? 'Join Multiplayer Session ' + NET.room : 'Join Multiplayer Session';
      $('wl-msg').textContent = '';
      $('wl-cs').value = $('wl-cs').value || lastCs;
      if (mode === 'main') primary.focus();
      else (joinOnly || $('wl-code').value ? $('wl-cs') : $('wl-code')).focus();
    }
    function choose(mode) {
      wl.hidden = true; document.body.classList.remove('choosing');
      document.body.classList.toggle('coast-demo', mode === 'demo');
      $('loading').hidden = false; selected(mode);
    }
    $('wl-start').addEventListener('click', () => choose('solo'));
    $('wl-demo').addEventListener('click', () => choose('demo'));
    $('wl-host').addEventListener('click', () => choose('host'));
    $('wl-join').addEventListener('click', () => show('join'));
    $('wl-back').addEventListener('click', () => { if (STUDENT) location.href = base() + (relayQ ? '?' + relayQ.slice(1) : ''); else show('main'); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const cs = NET_CS($('wl-cs').value), code = STUDENT ? NET.room : NET_CODE($('wl-code').value);
      if (!code) { $('wl-msg').textContent = 'Enter the session code your instructor gave you.'; $('wl-code').focus(); return; }
      if (!cs) { $('wl-msg').textContent = 'Enter a callsign, so others know who you are.'; $('wl-cs').focus(); return; }
      try { localStorage.setItem('fist-callsign', cs); } catch {}
      if (!STUDENT) { location.href = base() + '?join=' + encodeURIComponent(code) + '&cs=' + encodeURIComponent(cs) + relayQ; return; }   // the student screen needs a fresh load
      NET.cs = cs; setQuery({ cs }); choose('join');
    });
    if (STUDENT && NET.room && !NET.cs) show('callsign');
    else if (!STUDENT && !NET.room && new URLSearchParams(location.search).get('start') === 'solo') { setQuery({ start: null }); choose('solo'); }
    else if (!STUDENT && !NET.room) show('main');
    else choose('direct');
    return { choice, setQuery, base, relayQ, show };
  })();
  window.trainerEntry = { STUDENT, NET, NET_CS, NET_CODE, WELCOME };
})();
