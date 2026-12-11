// Achievements: kept on this device, announced once with a small card.
import { D } from './data.js';
import { $, Settings, emit, show } from './core.js';
import { sfx } from './audio.js';

const queue = [];
let showing = false;

export const has = (id) => !!Settings.v.ach[id];
export function award(id) {
  if (Settings.v.ach[id]) return false;
  const a = D.g.fun.achievements.find((x) => x.id === id);
  if (!a) return false;
  Settings.v.ach = { ...Settings.v.ach, [id]: Date.now() };
  Settings.save();
  emit('ach', id);
  queue.push(a);
  if (!showing) next();
  return true;
}
function next() {
  const a = queue.shift();
  if (!a) { showing = false; show('toast', false); return; }
  showing = true;
  $('toast-title').textContent = a.title;
  $('toast-text').textContent = a.text;
  const t = $('toast');
  t.classList.remove('hidden');
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  sfx('chime');
  setTimeout(next, 4200);
}
