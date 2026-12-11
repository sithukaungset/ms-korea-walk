// Start-up and the frame loop.
import { $, G, OPT, Settings, show, on, emit, reportError, errors, hint, isTouch } from './core.js';
import { D, loadData } from './data.js';
import { R, initEngine, render, watchFrameTime, shadowFocus } from './engine.js';
import { W, buildWorld, finishWorld } from './world.js';
import { buildLandmarks } from './landmarks.js';
import { In, initInput, readInput, endInput } from './input.js';
import { Pl, initPlayer, resetPlayer, updatePlayer, updateCamera } from './player.js';
import { bootStep, fatal, initUI, openScreen, screenOpen } from './ui.js';
import { Au, initAudio, updateAudio } from './audio.js';
import { DJ, buildDJ, updateDJ } from './dj.js';
import { Cars, buildCars, updateCars } from './car.js';
import { Fun, initFun, updateFun } from './fun.js';
import { initMap, updateMap } from './map.js';
import { Net, initNet, updateNet } from './net.js';
import { Tour, initTour, updateTour } from './tour.js';
import { Office, initOffice, updateOffice } from './office.js';
import { segmentCount } from './collide.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function boot() {
  try {
    bootStep('Reading the map', 0.05);
    await loadData();
    await nextFrame();
    bootStep('Lighting an autumn morning', 0.15);
    initEngine($('view'));
    const steps = ['Laying the ground', 'Paving the streets', 'Raising the buildings', 'Planting the trees', 'Setting out the street furniture'];
    let n = 0;
    // the world is built in one go; the step names are shown as it goes where the browser gets a chance to paint
    buildWorld((name) => { n++; bootStep(name, 0.15 + 0.1 * n); });
    await nextFrame();
    bootStep('Raising the towers and the gate', 0.72);
    buildLandmarks();
    buildDJ();
    buildCars();
    const tris = finishWorld();
    await nextFrame();
    bootStep('Waking the walkers', 0.85);
    initInput();
    initPlayer();
    initAudio();
    initFun();
    initMap();
    initTour();
    initOffice();
    initNet();
    initUI();
    wire();
    if (OPT.debug) { window.__walk = { G, D, R, W, Pl, Au, Settings, emit, errors, In, DJ, Cars, Fun, Tour, Net, Office, frame: (ms) => step(ms) }; console.info(`world: ${Math.round(tris)} triangles in ${W.group.children.length} meshes, ${segmentCount()} collision segments`); }
    bootStep('Ready', 1);
    // one frame is drawn behind the loading screen so that shaders are compiled before it lifts
    updateCamera(0); render();
    await nextFrame();
    show('boot', false);
    if (OPT.autostart === 'tour' || OPT.autostart === 'roam') emit('start', OPT.autostart);
    else { G.mode = 'title'; openScreen('title'); }
    requestAnimationFrame(frame);
  } catch (e) {
    console.error(e);
    fatal('The walk could not start', String((e && e.message) || e));
  }
}

function wire() {
  on('start', (kind) => {
    G.kind = kind; G.mode = 'play'; G.time = 0;
    resetPlayer();
    openScreen(null);
    show('hud', true);
    $('view').focus({ preventScroll: true });
    emit('begin', kind);
    if (!isTouch() && kind === 'roam') hint('Arrow keys walk and turn. Shift runs, Space jumps.', 5);
  });
  on('resume', () => { G.mode = 'play'; openScreen(null); $('view').focus({ preventScroll: true }); });
  on('quit', () => { G.mode = 'title'; show('hud', false); openScreen('title'); emit('end'); });
  on('keep-walking', () => { G.kind = 'roam'; G.mode = 'play'; openScreen(null); emit('begin-roam'); });
  on('finish', () => { G.mode = 'pause'; openScreen('finish'); });
  on('act', (what) => {
    if (what !== 'menu') return;
    if (G.modal) { emit('close-modal'); return; }
    if (G.mode === 'play') { G.mode = 'pause'; openScreen('pause'); }
    else if (G.mode === 'pause') {
      const s = screenOpen();
      if (s === 'pause') emit('resume');
      else if (s === 'finish') emit('keep-walking');
      else if (s) { const b = $(s).querySelector('.actions.end button'); if (b) b.click(); }
    } else if (G.mode === 'title') { const s = screenOpen(); if (s && s !== 'title') { const b = $(s).querySelector('.actions.end button'); if (b) b.click(); } }
  });
}

// The title card stands on the left; behind it the walker waits on the pavement with the towers above.
function titleCamera() {
  const cam = R.camera, t = G.now;
  const h = Pl.heading, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
  const sway = Math.sin(t * 0.12) * 0.5;
  cam.position.set(Pl.x - fx * 4.4 + rx * (1.9 + sway), 1.25, Pl.z - fz * 4.4 + rz * (1.9 + sway));
  cam.lookAt(Pl.x + fx * 14 - rx * 5.5, 9.5, Pl.z + fz * 14 - rz * 5.5);
  Pl.fig.group.visible = true;
  shadowFocus(Pl.x, 0, Pl.z);
}

let last = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  step(ms);
}
function step(ms) {
  const now = ms / 1000;
  const dt = Math.min(0.1, Math.max(0, now - (last || now)));
  last = now;
  G.dt = dt; G.now += dt; G.frame++;
  try {
    readInput();
    if (G.mode === 'play') G.time += dt;
    updateOffice(dt);
    updatePlayer(dt);
    updateCars(dt);
    updateAudio(dt);
    updateDJ(dt);
    Pl.fig.update(dt, Au.audible ? Au.beat : null, Au.audible ? Au.rate : 1); // with music in the air, moves keep its time
    updateFun(dt);
    updateNet(dt);
    updateTour(dt);
    if (G.mode === 'title' && !Pl.fixed) titleCamera(); else updateCamera(dt);
    updateMap(dt);
    render();
    watchFrameTime(dt);
    endInput();
  } catch (e) { reportError('frame', e); }
}

boot();
