// The screens: loading, the title card with the name and the look, pause, settings, achievements, credits.
import { D } from './data.js';
import { $, G, Settings, el, show, on, emit, isTouch, hint } from './core.js';
import { QUALITY, setQuality, resolveQuality, setFov } from './engine.js';
import { randomLook, cleanLook } from './figure.js';

const SCREENS = ['title', 'pause', 'achievements', 'settings', 'credits', 'finish'];
let back = null; // where Settings, Credits and Achievements return to

export function bootStep(text, fraction) {
  $('boot-step').textContent = text;
  $('boot-bar').style.width = `${Math.round(fraction * 100)}%`;
  $('boot-progress').setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
}
export function fatal(title, detail) {
  for (const s of [...SCREENS, 'boot', 'hud']) show(s, false);
  $('fatal-title').textContent = title;
  $('fatal-detail').textContent = detail;
  show('fatal', true);
}

export function openScreen(name) {
  for (const s of SCREENS) show(s, s === name);
  if (name) { const first = $(name).querySelector('button.primary') || $(name).querySelector('button'); if (first && !isTouch()) first.focus({ preventScroll: true }); }
}
export const screenOpen = () => SCREENS.find((s) => !$(s).classList.contains('hidden')) || null;

export function initUI() {
  buildLook();
  // ---- title
  const name = $('you-name');
  name.value = Settings.v.name || '';
  name.addEventListener('input', () => Settings.set('name', name.value.trim().slice(0, 16)));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); $('btn-start').click(); } });
  const online = $('you-online');
  online.checked = Settings.v.online !== false;
  online.addEventListener('change', () => Settings.set('online', online.checked));
  const click = (id, fn) => $(id).addEventListener('click', fn);
  click('btn-start', () => emit('start', 'tour'));
  click('btn-roam', () => emit('start', 'roam'));
  click('btn-settings', () => { back = 'title'; openSettings(); });
  click('btn-credits', () => { back = 'title'; openScreen('credits'); });
  click('btn-music-title', toggleMusic);
  click('btn-music', toggleMusic);
  paintMusic();
  // ---- pause
  click('btn-resume', () => emit('resume'));
  click('btn-restart', () => emit('start', 'tour'));
  click('btn-settings2', () => { back = 'pause'; openSettings(); });
  click('btn-ach', () => { back = 'pause'; fillAchievements(); openScreen('achievements'); });
  click('btn-credits2', () => { back = 'pause'; openScreen('credits'); });
  click('btn-quit', () => emit('quit'));
  click('btn-ach-back', () => openScreen(back || 'pause'));
  click('btn-settings-back', () => openScreen(back || 'pause'));
  click('btn-credits-back', () => openScreen(back || 'pause'));
  // ---- finish
  click('btn-again', () => emit('start', 'tour'));
  click('btn-finish-roam', () => emit('keep-walking'));
  click('btn-credits3', () => { back = 'finish'; openScreen('credits'); });

  // ---- settings
  const bind = (id, key, read, write) => {
    const e = $(id);
    write(e, Settings.v[key]);
    e.addEventListener('input', () => Settings.set(key, read(e)));
  };
  const num = (e) => Number(e.value), chk = (e) => e.checked;
  bind('set-quality', 'quality', (e) => e.value, (e, v) => { e.value = v; });
  bind('set-sens', 'sens', num, (e, v) => { e.value = v; });
  bind('set-volume', 'volume', num, (e, v) => { e.value = v; });
  bind('set-fov', 'fov', num, (e, v) => { e.value = v; });
  bind('set-invert', 'invert', chk, (e, v) => { e.checked = !!v; });
  bind('set-bob', 'bob', chk, (e, v) => { e.checked = !!v; });
  bind('set-chat', 'chat', chk, (e, v) => { e.checked = !!v; });
  bind('set-map', 'map', chk, (e, v) => { e.checked = !!v; });
  on('setting', (key, v) => {
    if (key === 'quality') { setQuality(resolveQuality()); settingsInfo(); }
    if (key === 'fov') setFov(v);
  });
  on('quality', settingsInfo);

  // ---- credits
  const list = $('credits-list');
  for (const c of D.meta.credits) list.append(el('li', {}, c));
  $('credits-honesty').textContent = D.meta.honesty_note;
  $('credits-sounds-note').textContent = D.meta.sound_credit;
  $('credits-extra').textContent = `three.js (MIT licence) draws the level. Everything else, the builder that turns the map into streets and buildings, the figures and their moves, the music and the small server that lets people meet here, was written for this walk. Data pack: ${D.meta.title}, version ${D.meta.version}, built ${D.meta.created}.`;
  $('credits-trademark').textContent = D.meta.trademark_note;
  on('ach', achCount);
  achCount();
}

function paintMusic() {
  const on = Settings.v.music !== false;
  $('btn-music').setAttribute('aria-pressed', String(on));
  $('btn-music').setAttribute('aria-label', on ? 'Stop music' : 'Play music');
  $('btn-music-label').textContent = on ? 'Music' : 'Music off';
  $('btn-music-title').setAttribute('aria-pressed', String(on));
  $('btn-music-title').textContent = on ? 'Stop music' : 'Play music';
}
function toggleMusic() {
  Settings.set('music', Settings.v.music === false);
  paintMusic();
  hint(Settings.v.music === false ? 'Music off' : 'Music on', 1.6);
}

function openSettings() { settingsInfo(); openScreen('settings'); }
function settingsInfo() {
  const q = QUALITY[G.quality];
  if (!q || !$('set-info')) return;
  const auto = Settings.v.quality === 'auto';
  $('set-info').textContent = `${auto ? 'Automatic has chosen' : 'Using'} ${G.quality}: shadows ${q.shadowMap} px, view to ${q.far} m. Automatic steps down when frames take too long.`;
}

// ---------------------------------------------------------------- the look
function buildLook() {
  const M = D.g.multiplayer, box = $('you-look');
  const rows = [
    ['Jacket', 'jacket', M.jackets, null],
    ['Skin', 'skin', M.skins, null],
    ['Hair', 'hair', M.hair_styles, M.hair_style_names],
    ['Hair colour', 'hairColor', M.hair_colors, null],
  ];
  const buttons = {};
  for (const [label, key, values, names] of rows) {
    box.append(el('span', { class: 'look-label' }, label));
    const row = el('div', { class: 'swatches', role: 'group', 'aria-label': label });
    buttons[key] = values.map((v, i) => {
      const b = names ? el('button', { type: 'button', class: 'chip' }, names[i]) : el('button', { type: 'button', class: 'sw', style: `--c:${v}`, 'aria-label': `${label} ${i + 1}` });
      b.addEventListener('click', () => { Settings.set('look', { ...cleanLook(Settings.v.look), [key]: i }); });
      row.append(b);
      return b;
    });
    box.append(row);
  }
  const mark = () => { const l = cleanLook(Settings.v.look); for (const key of Object.keys(buttons)) buttons[key].forEach((b, i) => b.setAttribute('aria-pressed', String(l[key] === i))); };
  on('setting', (key) => { if (key === 'look') mark(); });
  $('you-shuffle').addEventListener('click', () => Settings.set('look', randomLook()));
  mark();
}

// ---------------------------------------------------------------- achievements
function achCount() {
  const all = D.g.fun.achievements, got = all.filter((a) => Settings.v.ach[a.id]).length;
  $('ach-count').textContent = `${got} of ${all.length}`;
}
function fillAchievements() {
  const list = $('ach-list');
  list.textContent = '';
  for (const a of D.g.fun.achievements) {
    const got = !!Settings.v.ach[a.id];
    const li = el('li', got ? { class: 'got' } : {});
    li.append(el('span', { class: 'mark' }, got ? '✓' : ''));
    const d = el('div');
    d.append(el('b', {}, a.title), el('span', {}, a.text));
    li.append(d);
    list.append(li);
  }
}
