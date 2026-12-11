// A check for the browser console (with ?debug, and the server started with --dev so that tools/ is served):
// gets into the nearest car and drives the lap along points read off the mapped streets, stepping the game's
// frames itself. It tells whether the lap can be driven, where the car got stuck, and the time.
//   (await import('/tools/autodrive.js')).default()
export default function autodrive(w = window.__walk) {
  if (!w) return 'open the page with ?debug';
  const route = [[-8, 38.2], [-18.1, 36.7], [-30, 34.2], [-35.9, 32.6], [-39, 28.8], [-42.6, 26], [-43, 22], [-36.2, 4.9], [-29.2, -13], [-14.4, -35.8], [-1, -53.7], [18.9, -79.3], [33.4, -93.5], [40.8, -104.4], [47, -116.2], [61.3, -119.9], [92.2, -121.8], [128.5, -121.7], [168, -117.3], [183, -114.2], [187.6, -109], [186.6, -103], [178.9, -88.5], [158, -69], [135.6, -48.1], [100, -15], [56, 26], [37, 44], [31, 47.2], [18.9, 41.5], [8, 39.9], [0.5, 38.7]];
  let t = performance.now();
  const keys = {};
  const key = (code, down) => { if (!!keys[code] === down) return; keys[code] = down; dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true })); };
  const step = () => { t += 16.7; w.frame(t); };
  step();
  if (!w.Pl.car) w.emit('act', 'drive');
  const c = w.Pl.car;
  if (!c) return 'no car within reach';
  const Rc = w.Cars.race, log = [];
  let k = 0, stuck = 0, lastGate = -2, frames = 0, bumps = 0;
  const t0 = w.G.time;
  Rc.last = 0;
  for (; frames < 60 * 300 && !Rc.last; frames++) {
    const p = route[k % route.length];
    const q = route[(k + route.length - 1) % route.length];
    if (Math.hypot(p[0] - c.x, p[1] - c.z) < 5.5 || (c.x - p[0]) * (p[0] - q[0]) + (c.z - p[1]) * (p[1] - q[1]) > 0) { k++; continue; }
    let err = Math.atan2(p[0] - c.x, -(p[1] - c.z)) - c.heading;
    err = Math.atan2(Math.sin(err), Math.cos(err));
    const back = stuck > 0;
    key('ArrowLeft', back ? err > 0.06 : err < -0.06); key('ArrowRight', back ? err < -0.06 : err > 0.06);
    const fast = Math.abs(err) > 0.7 ? 4 : Math.abs(err) > 0.3 ? 8 : 15;
    if (back) { stuck--; key('ArrowUp', false); key('ArrowDown', true); } else { key('ArrowDown', false); key('ArrowUp', c.speed < fast); }
    step();
    if (!back && Math.abs(c.speed) < 0.3 && frames % 30 === 0 && frames > 60) { stuck = 45; bumps++; log.push(`stuck at ${c.x.toFixed(0)}, ${c.z.toFixed(0)} heading for point ${k % route.length}`); if (bumps > 25) break; }
    const cur = Rc.on ? Rc.next : -1;
    if (cur !== lastGate) { log.push(`${(w.G.time - t0).toFixed(1)} s: next gate ${cur} (at ${c.x.toFixed(0)}, ${c.z.toFixed(0)})`); lastGate = cur; }
  }
  for (const code of Object.keys(keys)) key(code, false);
  return JSON.stringify({ errors: w.errors, lap: Rc.last, par: w.D.computed.lap_par_s, seconds: +(w.G.time - t0).toFixed(1), log, race: document.getElementById('race').textContent, board: document.getElementById('board-list').textContent, at: [Math.round(c.x), Math.round(c.z)] }, null, 1);
}
