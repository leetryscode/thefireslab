// Self-paced terrain tour. All positions are local metres on the trainer's existing terrain.
export function startTour(camera, hill, heightAt) {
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
  const stops = [
    { name: 'Island overview', eye: vector(2790, 7100, 8550), aim: vector(-500, -1200, -150), fov: 48 },
    { name: 'Waikīkī coast', eye: vector(3150, 2080, 5150), aim: vector(1470, 0, 2740), fov: 47 },
    { name: 'OP Volcano', eye: hillEye, aim: field.clone().add(vector(0, 125, 0)), fov: 55 },
    { name: 'Field through binoculars', eye: hillEye, aim: field, fov: 9 }
  ];
  const actions = ['Explore the coast', 'Go to OP Volcano', 'Raise binoculars', 'Explore sandbox'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const aim = stops[0].aim.clone(), pin = hillEye.clone();
  let stop = 0, flight = null, paused = false;
  camera.near = 0.5;

  function refresh() {
    title.textContent = (stop + 1) + ' / 4 · ' + stops[stop].name;
    back.disabled = stop === 0;
    next.textContent = flight ? (paused ? 'Resume flight' : 'Skip movement') : actions[stop];
    observer.hidden = stop < 2 || (stop === 2 && !!flight);
    binoculars.disabled = !!flight;
    binoculars.setAttribute('aria-pressed', String(stop === 3 && !flight));
    binoculars.classList.toggle('demo-cue', stop === 2 && !flight);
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
    const end = stops[stop]; pose(end.eye, end.aim, end.fov, Number(stop === 3)); refresh();
  }
  function go(index) {
    const old = stop; stop = index;
    if (reduced.matches) { settle(); return; }
    const binocular = old === 3 || index === 3;
    flight = { eye: camera.position.clone(), aim: aim.clone(), fov: camera.fov,
      glass: Number(panel.style.getPropertyValue('--glass')), elapsed: 0,
      duration: binocular ? 1250 : (index === 0 || old === 0 ? 3100 : 3800),
      lift: binocular ? 0 : 220 };
    paused = false; refresh();
  }
  function update(dt) {
    if (!flight || paused || document.hidden) return;
    flight.elapsed += dt;
    const u = Math.min(1, flight.elapsed / flight.duration);
    if (u === 1 || reduced.matches) { settle(); return; }
    const t = u * u * (3 - 2 * u), end = stops[stop];
    const eye = flight.eye.clone().lerp(end.eye, t);
    eye.y += 4 * t * (1 - t) * flight.lift;
    pose(eye, flight.aim.clone().lerp(end.aim, t), THREE.MathUtils.lerp(flight.fov, end.fov, t),
      THREE.MathUtils.lerp(flight.glass, Number(stop === 3), t));
  }
  function leave(solo) {
    const url = new URL(location.href);
    url.searchParams.delete('tour');
    if (solo) url.searchParams.set('start', 'solo');
    location.replace(url.href);
  }
  exit.onclick = () => leave(false);
  binoculars.onclick = () => { if (!flight && stop >= 2) go(stop === 2 ? 3 : 2); };
  map.onclick = () => go(1);
  back.onclick = () => { if (stop) go(stop - 1); };
  next.onclick = () => {
    if (paused) { paused = false; refresh(); }
    else if (flight) settle();
    else if (stop < stops.length - 1) go(stop + 1);
    else leave(true);
  };
  panel.addEventListener('pointerdown', e => {
    if (flight && !e.target.closest('button')) { paused = true; refresh(); }
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); leave(false); }
    if (!panel.hidden && !observer.hidden && !flight && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyB') {
      e.preventDefault(); binoculars.click();
    }
  });
  camera.updateProjectionMatrix(); settle();
  return { update, get atOP() { return stop >= 2; }, get binoculars() { return stop === 3 && !flight; }, show() {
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
