// Loaded only by the developer console entry point on ?waterBench=1.
const poses = {
  beach: [630, 45, 1920, 460, 0, 1830],
  ocean: [-18000, 85, 22000, -18700, 0, 21600],
  overview: [1200, 8200, 10200, -2200, 0, 600],
  sky: null
};
const median = values => {
  const v = [...values].sort((a, b) => a - b);
  return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
};

// The timer queues at most four unfinished queries. Discard eight valid
// results after each switch before collecting the next block.
function sample({gpuTaps, loopMs}, count = 24) {
  return new Promise((resolve, reject) => {
    const gpu = [], js = [], intervals = [];
    let skip = 8, last, raf;
    function finish(error) {
      gpuTaps.delete(tap);
      cancelAnimationFrame(raf);
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', visibility);
      if (error) reject(error);
      else resolve({gpu, js, intervals, gpuMs: median(gpu)});
    }
    function visibility() { if (document.hidden) finish(Error('Benchmark tab lost visibility')); }
    function frame(t) {
      if (skip <= 0) {
        if (last !== undefined) intervals.push(t - last);
        js.push(loopMs());
        last = t;
      }
      raf = requestAnimationFrame(frame);
    }
    function tap(ms) {
      if (skip-- > 0) return;
      gpu.push(ms);
      if (gpu.length === count) finish();
    }
    const timeout = setTimeout(() => finish(Error('GPU timer stalled')), 45000);
    document.addEventListener('visibilitychange', visibility);
    gpuTaps.add(tap);
    raf = requestAnimationFrame(frame);
  });
}

let running = false;
export async function run(ctx) {
  const modes = new URLSearchParams(location.search).get('water') === 'swell'
    ? ['surf', 'swell'] : ['lighting', 'sun', 'foam', 'surf'];
  const baseline = modes[0];
  if (running) throw Error('Water comparison already running');
  if (!ctx.timer || document.hidden || !window.__res.label().includes('fixed')) {
    throw Error('Use a foreground tab with a hardware GPU timer and ?res=1');
  }
  const {ground, sea, sky, camera, controls, renderer} = ctx;
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const clock = document.querySelector('#ck-play');
  if (!document.querySelector('#welcome').hidden || !document.querySelector('#obsbar').hidden ||
      clock.getAttribute('aria-label') === 'Pause') throw Error('Start solo in 3D and pause the clock first');
  const original = {ground: ground.material, sea: sea.material, sky: sky.material};
  const eye = camera.position.clone(), target = controls.target.clone();
  const masks = [], materials = new Map();
  const result = {browser: navigator.userAgent, gpu: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
    buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], poses, blocks: [], differences: []};
  const select = mode => {
    const m = materials.get(mode);
    ground.material = m.ground; sea.material = m.sea; sky.material = m.sky;
  };
  let atSky = false;
  running = true;
  try {
    masks.push(ctx.makeWaterMask(false), ctx.makeWaterMask(true));
    for (const mode of modes) {
      const shader = ctx.waterFragment(mode), m = {
        ground: original.ground.clone(), sea: original.sea.clone(), sky: original.sky.clone()
      };
      materials.set(mode, m);
      m.ground.onBeforeCompile = ctx.groundShader(shader, masks[Number(ctx.hasFoam(mode))]);
      m.sea.onBeforeCompile = ctx.seaShader(mode === 'swell' ? ctx.waterFragment('surf') : shader);
      m.ground.customProgramCacheKey = () => 'ground-' + mode;
      m.sea.customProgramCacheKey = () => 'sea-' + mode;
      m.sky.fragmentShader = ctx.skyFragment(ctx.hasSun(mode));
    }
    for (const [view, pose] of Object.entries(poses)) {
      if (pose) {
        camera.position.fromArray(pose); controls.target.fromArray(pose, 3); controls.update();
      } else { ctx.skyView(true); atSky = true; }
      for (const mode of modes) { select(mode); await sample(ctx, 12); }
      if (renderer.info.programs.some(p => !gl.getProgramParameter(p.program, gl.LINK_STATUS))) {
        throw Error('Shader link failure in ' + view);
      }
      async function block(mode, round) {
        select(mode);
        const reading = await sample(ctx);
        result.blocks.push({view, round, mode, ...reading});
        return reading.gpuMs;
      }
      // Each effect occupies each order position once. lighting vs lighting is
      // a sham switch that estimates noise at this camera and sampling interval.
      for (let round = 0; round < 4; round++) {
        let before = await block(baseline, round);
        for (let j = 0; j < modes.length; j++) {
          const mode = modes[(round + j) % modes.length];
          const test = await block(mode, round);
          const after = await block(baseline, round);
          result.differences.push({view, round, mode, deltaMs: test - (before + after) / 2});
          before = after;
        }
      }
      console.info('Water comparison finished', view);
    }
    return result;
  } finally {
    if (atSky) ctx.skyView(false);
    ground.material = original.ground; sea.material = original.sea; sky.material = original.sky;
    camera.position.copy(eye); controls.target.copy(target); controls.update();
    for (const m of materials.values()) for (const material of Object.values(m)) material.dispose();
    for (const mask of masks) mask.dispose();
    running = false;
  }
}
