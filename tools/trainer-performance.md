# Trainer performance audit

Use this procedure to answer “what does this change cost?” Run it first on the current build alone to measure ordinary variation. Keep the raw readings with the review so another person can reproduce the comparison.

## Same-scene sun and foam comparison

Open `/trainer/?res=1&water=lighting&waterBench=1` in a dedicated foreground tab. Start the solo sandbox, pause the clock, use the default photo-based 3D scene, and close panels and feeds. Keep the viewport fixed. In Chromium DevTools run `copy(JSON.stringify(await window.__waterBench()))` and save the copied JSON with the review. Leave the camera alone until the promise resolves.

The runner warms the four material variants at each view, then measures the beach, open ocean, overview and sun-facing sky in one loaded scene. Each test sits between two first-pass lighting samples. Four rounds rotate the order of sun, foam, both, and an identical-lighting control. Eight valid GPU results are discarded at each switch before 24 are recorded. The output includes the raw GPU, loop JS and frame-interval readings, camera poses, buffer size, and GPU identification. The sky view uses the existing fixed camera mount aimed at the sun.

For each view, report the median of the four paired differences for each effect. Each difference is the middle block's median GPU time minus the average of its two surrounding baseline medians. Show the range of differences from the identical-lighting control to indicate drift. Four repeats on one device give a screening result; changes of sign or differences within control variation need more evidence to quantify. This test measures warmed rendering, with one camera and a paused scenario.

## Set up once per device

For the Waikīkī swell comparison use `?res=1&water=swell&waterBench=1` with the same procedure above. This compares the sun-and-foam preview against the swell and includes a sun-and-foam self-comparison. Fixed resolution keeps the swell at full quality for measurement. For a device-adaptive visual check, open `?water=swell&tour=surf` with Picture set to Smooth. Display → Diagnostics → Performance shows the average GPU time remaining or over a 16.7 ms budget and the active swell detail. The center tick is the 60 fps budget; the full bar spans two frame periods.

1. Serve the repo root locally with `python -m http.server 8000` and open `http://localhost:8000/trainer/?res=1`. Use the same browser, hardware GPU, power mode, browser zoom, viewport and trainer detail settings throughout. Record these, the drawing-buffer dimensions, and the baseline and candidate revisions (including local edits). An agent can run this on any machine with access to the build. Label results with the machine that produced them.
2. Enter the solo sandbox. Use the same scenario, clock state, visible layers and open panels for each run. For a rendering change, pause the scenario clock. Open **Display → Diagnostics → Performance**. Confirm the readout shows **1.00× fixed**. Keep the tab visible and the DevTools docking arrangement constant.
3. Save a camera pose for the default overview and for the view where the change should have the largest effect. For water, also save a mixed shoreline view with reef and buildings visible. Include a reference screenshot per view. For the ordinary 3D orbit camera, this console command copies a pose and the actual buffer size in Chromium DevTools.

```js
const {camera, controls, renderer} = window.__view;
copy(JSON.stringify({
  eye: camera.position.toArray(),
  target: controls.target.toArray(),
  zoom: camera.zoom,
  buffer: [renderer.domElement.width, renderer.domElement.height]
}));
```

To restore, assign the saved JSON to `pose` in the console, then run the following in the same 3D view. Check framing against the screenshot and verify the buffer dimensions match.

```js
window.__view.camera.position.fromArray(pose.eye);
window.__view.controls.target.fromArray(pose.target);
window.__view.camera.zoom = pose.zoom;
window.__view.camera.updateProjectionMatrix();
window.__view.controls.update();
```

## Measure each view

1. Let assets load and the camera settle. Wait at least ten more seconds after each load or switch. Keep the camera still. Take screenshots and motion clips outside the timed interval.
2. Run the console snippet below. It samples ten consecutive updates of the trainer's performance panel and collects animation frame intervals over the same window. It returns the median of the panel's one-second average GPU timings, the median reported time for each instrumented JS section, and the 95th-percentile frame interval. A GPU result of `null` means the panel supplied no GPU time. The JS sections cover instrumented work only. Frame intervals include browser scheduling and display refresh.

```js
await (async () => {
  const panel = document.querySelector('#perf');
  const readout = document.querySelector('#perf-txt');
  if (!readout || panel.hidden) throw Error('Open the Performance readout first.');
  const rows = [], intervals = [];
  let lastFrame;
  const observer = new MutationObserver(() => rows.push(readout.textContent.split('\n').slice(0, 3)));
  observer.observe(readout, {childList: true});
  const start = performance.now();
  try {
    while (rows.length < 11) {
      const now = await new Promise(requestAnimationFrame);
      if (document.hidden || now - start > 20000) throw Error('Interrupted sample. Repeat in the foreground.');
      if (lastFrame !== undefined && rows.length) intervals.push(now - lastFrame);
      lastFrame = now;
    }
  } finally {
    observer.disconnect();
  }
  const percentile = (values, p) => values.length
    ? values.slice().sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
    : null;
  const gpu = [], sections = {};
  for (const [summary, js] of rows.slice(1)) {
    const match = summary.match(/GPU ([\d.]+) ms/);
    if (match) gpu.push(Number(match[1]));
    for (const [, name, ms] of js.matchAll(/(\w+) ([\d.]+)/g)) {
      (sections[name] ??= []).push(Number(ms));
    }
  }
  return {
    gpuMs: percentile(gpu, 0.5), gpuWindows: gpu.length,
    jsMs: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, percentile(v, 0.5)])),
    frameP95Ms: percentile(intervals, 0.95), frames: intervals.length, raw: rows.slice(1)
  };
})()
```

3. For the first audit, run the baseline three times per view. Record the range of each metric. For a change, alternate baseline and candidate on the same machine for three pairs per view. Report the median paired difference (candidate minus baseline) and all three differences. If a difference is within baseline variation or changes sign, label it inconclusive. Repeat on the intended device if the only available renderer is software.
4. Use **GPU cost by layer** separately to investigate a regression. It changes scene visibility and render scale during its run. For water, compare whole frames first because both terrain and open sea use the water shader.

## Report

| View and metric (ms) | Baseline range | Baseline | Candidate | Paired differences | Median difference |
|---|---:|---:|---:|---|---:|
| | | | | | |

Identify any missing readings and attach the run settings, camera poses, raw results and matching images. For animated changes, include a short clip from the affected view. Report the visible benefit alongside the cost. Leave the keep/revert decision to the reviewer when the benefit or timing is ambiguous.
