// Self-paced terrain tour. All positions are local metres on the trainer's existing terrain.
export function startTour(camera, hill, heightAt, opts) {
  const panel = document.querySelector('#coast-tour');
  const title = document.querySelector('#coast-title'), back = document.querySelector('#coast-back');
  const next = document.querySelector('#coast-next'), exit = document.querySelector('#coast-exit');
  const topbar = document.querySelector('#topbar'), observer = document.querySelector('#obsbar');
  const binoculars = document.querySelector('#bino'), map = document.querySelector('#obsexit');
  const marker = document.createElement('span');
  marker.className = 'coast-marker'; marker.textContent = 'OP Volcano'; panel.prepend(marker);
  const vector = (x, y, z) => new THREE.Vector3(x, y, z);
  const hillEye = vector(hill.x, heightAt(hill.x, hill.z) + 1.8, hill.z);
  const field = vector(1490, heightAt(1490, 2940) + 1, 2940);
  const opAim = field.clone().add(vector(0, 125, 0));
  const stops = [
    { name: 'Island overview', eye: vector(2790, 7100, 8550), aim: vector(-500, -1200, -150), fov: 48 },
    { name: 'Waikīkī coast', eye: vector(3150, 2080, 5150), aim: vector(1470, 0, 2740), fov: 47 },
    { name: 'OP Volcano', eye: hillEye, aim: opAim, fov: 55 },
    { name: 'Field through binoculars', eye: hillEye, aim: field, fov: 9 },
    { name: 'Fire mission', eye: hillEye, aim: field, fov: 9 },
    { name: 'Fires control', eye: vector(3150, 2080, 5150), aim: vector(1470, 0, 2740), fov: 47 },
    { name: 'OP Volcano', eye: hillEye, aim: opAim.clone(), fov: 55 }
  ];
  const actions = ['Explore the coast', 'Go to OP Volcano', 'Raise binoculars', 'Call for fire', 'Open fires control', 'Return to OP Volcano', 'Explore sandbox'];
  const radio = document.querySelector('#coast-radio');
  const fires = document.querySelector('#w-fires');
  const send = document.querySelector('#fm-fire');
  const onExplore = opts && opts.onExplore;
  const enterOP = opts && opts.enterOP;
  const leaveOP = opts && opts.leaveOP;
  const DEMO_TARGET_GRID = '04Q FJ 225 520';
  const FIRES_STOP = 5, OP_RETURN = 6;
  let ended = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const aim = stops[0].aim.clone(), pin = hillEye.clone();
  let stop = 0, flight = null, paused = false;
  camera.near = 0.5;
  const atHill = () => (stop >= 2 && stop <= 4) || stop === OP_RETURN;
  const glassOn = () => stop === 3 || stop === 4;

  function refresh() {
    title.textContent = (stop + 1) + ' / ' + stops.length + ' · ' + stops[stop].name;
    back.disabled = stop === 0;
    next.textContent = flight ? (paused ? 'Resume flight' : 'Skip movement') : actions[stop];
    observer.hidden = !atHill() || ((stop === 2 || stop === OP_RETURN) && !!flight);
    binoculars.disabled = !!flight || stop < 2 || stop > 4;
    binoculars.setAttribute('aria-pressed', String(glassOn() && !flight));
    binoculars.classList.toggle('demo-cue', stop === 2 && !flight);
    if (radio) radio.hidden = stop !== 4;
    document.body.classList.toggle('coast-fires', stop === FIRES_STOP);
    if (fires) {
      fires.hidden = stop !== FIRES_STOP;
      fires.inert = false;
      if (stop === FIRES_STOP) fillFires();
    }
    if (send) send.classList.toggle('demo-cue', stop === FIRES_STOP && !flight);
  }
  function fillFires() {
    const grid = document.querySelector('#fm-grid');
    if (grid) {
      grid.value = DEMO_TARGET_GRID;
      grid.placeholder = 'target grid';
      grid.dispatchEvent(new Event('input', { bubbles: true }));
      grid.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const type = document.querySelector('#fm-type');
    if (type) { type.value = 'ffe'; type.dispatchEvent(new Event('change', { bubbles: true })); }
    const rds = document.querySelector('#fm-rds');
    if (rds) { rds.value = '6'; rds.dispatchEvent(new Event('change', { bubbles: true })); }
    const high = document.querySelector('#fm-high');
    if (high && high.getAttribute('aria-pressed') !== 'true') high.click();
    const ctl = document.querySelector('#fm-control');
    if (ctl) { ctl.value = 'ready'; ctl.dispatchEvent(new Event('change', { bubbles: true })); }
    if (send) send.scrollIntoView({ block: 'nearest' });
  }
  function pose(eye, target, fov, glass) {
    camera.position.copy(eye);
    camera.position.y = Math.max(camera.position.y, heightAt(eye.x, eye.z) + 1.8);
    aim.copy(target); camera.lookAt(aim);
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    panel.style.setProperty('--glass', String(glass));
    camera.updateMatrixWorld();
    pin.copy(hillEye).project(camera);
    marker.hidden = stop > 1 || pin.z > 1 || Math.abs(pin.x) > 1 || Math.abs(pin.y) > 1;
    if (!marker.hidden) {
      marker.style.left = (50 + 50 * pin.x) + '%'; marker.style.top = (50 - 50 * pin.y) + '%';
    }
  }
  function settle() {
    flight = null; paused = false;
    if (stop === OP_RETURN && typeof enterOP === 'function') {
      enterOP(stops[stop].aim);
      panel.style.setProperty('--glass', '0');
      marker.hidden = true;
      refresh();
      return;
    }
    const end = stops[stop]; pose(end.eye, end.aim, end.fov, Number(glassOn())); refresh();
  }
  function go(index) {
    const old = stop; stop = index;
    if (old === OP_RETURN && index !== OP_RETURN && typeof leaveOP === 'function') leaveOP();
    if (reduced.matches || index === FIRES_STOP || old === FIRES_STOP || index === OP_RETURN || old === OP_RETURN) { settle(); return; }
    const binocular = old === 3 || index === 3 || old === 4 || index === 4;
    flight = { eye: camera.position.clone(), aim: aim.clone(), fov: camera.fov,
      glass: Number(panel.style.getPropertyValue('--glass')), elapsed: 0,
      duration: binocular ? 1250 : (index === 0 || old === 0 ? 3100 : 3800),
      lift: binocular ? 0 : 220 };
    paused = false; refresh();
  }
  function update(dt) {
    if (ended || !flight || paused || document.hidden) return;
    flight.elapsed += dt;
    const u = Math.min(1, flight.elapsed / flight.duration);
    if (u === 1 || reduced.matches) { settle(); return; }
    const t = u * u * (3 - 2 * u), end = stops[stop];
    const eye = flight.eye.clone().lerp(end.eye, t);
    eye.y += 4 * t * (1 - t) * flight.lift;
    pose(eye, flight.aim.clone().lerp(end.aim, t), THREE.MathUtils.lerp(flight.fov, end.fov, t),
      THREE.MathUtils.lerp(flight.glass, Number(glassOn()), t));
  }
  function leave(solo) {
    const url = new URL(location.href);
    url.searchParams.delete('tour');
    if (solo) url.searchParams.set('start', 'solo');
    location.replace(url.href);
  }
  function takeOver() {
    if (ended) return;
    ended = true; flight = null; paused = false;
    panel.hidden = true;
    if (radio) radio.hidden = true;
    marker.hidden = true;
    document.body.classList.remove('coast-fires', 'coast-binos');
    if (send) send.classList.remove('demo-cue');
    if (fires) { fires.hidden = true; fires.inert = false; }
    const keepOP = stop === OP_RETURN;
    observer.hidden = !keepOP;
    if (keepOP) binoculars.disabled = false;
    if (typeof onExplore === 'function') onExplore({ aim: aim.clone(), eye: camera.position.clone(), fov: camera.fov, keepOP });
  }
  exit.onclick = () => leave(false);
  binoculars.onclick = () => { if (!ended && !flight && stop >= 2 && stop <= 4) go(stop === 2 ? 3 : 2); };
  map.onclick = () => { if (!ended) go(stop === FIRES_STOP ? FIRES_STOP : 1); };
  back.onclick = () => { if (!ended && stop) go(stop - 1); };
  next.onclick = () => {
    if (ended) return;
    if (paused) { paused = false; refresh(); }
    else if (flight) settle();
    else if (stop < stops.length - 1) go(stop + 1);
    else takeOver();
  };
  panel.addEventListener('pointerdown', e => {
    if (!ended && flight && !e.target.closest('button')) { paused = true; refresh(); }
  });
  window.addEventListener('keydown', e => {
    if (ended) return;
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); leave(false); }
    if (!panel.hidden && !observer.hidden && !flight && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyB') {
      e.preventDefault(); binoculars.click();
    }
  });
  camera.updateProjectionMatrix(); settle();
  return { update, get atOP() { return atHill(); }, get binoculars() { return glassOn() && !flight; }, get step() { return stop; }, show() {
    // Use the trainer's own toolbar and observer controls. The tour owns navigation.
    topbar.inert = true;
    document.querySelector('#br-dock').inert = true;
    document.querySelector('#obswhere').textContent = stops[2].name;
    document.querySelector('#quad-go').disabled = true;
    document.querySelector('#obshint').textContent = 'Select Binoculars to take a closer look at the field.';
    const sizeBar = () => document.documentElement.style.setProperty('--tb-h', topbar.offsetHeight + 'px');
    new ResizeObserver(sizeBar).observe(topbar); sizeBar();
    panel.hidden = false; next.focus();
  } };
}
