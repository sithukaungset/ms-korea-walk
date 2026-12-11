// The walk's web server: static files, and the live endpoint (WebSockets on /live) that lets people see each
// other, chat and share the DJ. No dependencies: Node 18 or newer.
//
//   node server.mjs                 http://localhost:8092
//   PORT=3000 node server.mjs       another port (Azure App Service sets PORT itself)
//   node server.mjs --dev           also serves tools/cache/ (the plan drawings)
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname, sep } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8092;
const DEV = process.argv.includes('--dev');

// ------------------------------------------------------------------ static files
const PUBLIC = ['index.html', 'css', 'src', 'data', 'vendor', ...(DEV ? ['tools'] : [])];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const cache = new Map(); // path -> { mtimeMs, etag, raw, gz }

async function load(file) {
  const st = await stat(file);
  if (!st.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit;
  const raw = await readFile(file);
  const entry = { mtimeMs: st.mtimeMs, etag: `"${createHash('sha1').update(raw).digest('base64url').slice(0, 20)}"`, raw, gz: COMPRESS.has(extname(file)) && raw.length > 1024 ? gzipSync(raw, { level: 6 }) : null };
  cache.set(file, entry);
  return entry;
}

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
};

async function serveStatic(req, res) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'Bad request'); }
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/healthz') return send(res, 200, 'ok');
  const rel = normalize(pathname).replace(/^[\\/]+/, '');
  const top = rel.split(sep)[0];
  if (rel.includes('..') || rel.includes('\0') || !PUBLIC.includes(top)) return send(res, 404, 'Not found');
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT + sep)) return send(res, 404, 'Not found');
  try {
    const f = await load(file);
    const headers = { ...HEADERS, 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: f.etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
    const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = gz ? f.gz : f.raw;
    if (gz) headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return send(res, 404, 'Not found');
    console.error('static:', e);
    send(res, 500, 'Server error');
  }
}
function send(res, code, text) { res.writeHead(code, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); }

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  serveStatic(req, res);
});

// ------------------------------------------------------------------ live: rooms of people
// Limits. A client that breaks one is dropped: nothing a browser running the game sends comes near them.
const ROOM_SIZE = Number(process.env.LIVE_ROOM_SIZE) || 40;
const MAX_PEOPLE = Number(process.env.LIVE_MAX_PEOPLE) || 400;
const MAX_FRAME = 2048;          // bytes of one message
const TICK_MS = 100;             // the world is sent ten times a second
const WORLD_HALF = 600;          // metres: positions outside are refused
const CHAT_MAX = 140, NAME_MAX = 16;
const FIREWORKS_COOLDOWN_MS = 45000;
const SONG_COOLDOWN_MS = 4000;
const LAP_MIN_S = 20;            // no lap of the block is driven faster, and no two are driven closer together
const IDLE_MS = 70000;

const rooms = new Map(); // id -> room
let nextRoom = 1, nextPerson = 1, peopleCount = 0;

function makeRoom() {
  // epoch: the moment the room's music started; everyone works out the song and the beat from it
  const room = { id: nextRoom++, people: new Map(), epoch: Date.now(), lastFireworks: 0, lastSong: 0, cars: new Map(), ball: null, laps: [] };
  rooms.set(room.id, room);
  return room;
}
// A newcomer joins the fullest room that still has space, so that people meet.
function pickRoom() {
  let best = null;
  for (const r of rooms.values()) if (r.people.size < ROOM_SIZE && (!best || r.people.size > best.people.size)) best = r;
  return best || makeRoom();
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const fin = (v, lo, hi, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const int = (v, lo, hi, fallback = 0) => Math.round(fin(v, lo, hi, fallback));
const HEX = /^#[0-9a-f]{6}$/i;

function cleanLook(l) {
  const o = l && typeof l === 'object' ? l : {};
  return { jacket: int(o.jacket, 0, 15), skin: int(o.skin, 0, 15), hair: int(o.hair, 0, 15), hairColor: int(o.hairColor, 0, 15) };
}

function broadcast(room, msg, except = null) {
  const frame = encodeFrame(JSON.stringify(msg));
  for (const p of room.people.values()) if (p !== except && p.ready) p.socket.write(frame);
}
const sendTo = (p, msg) => { if (!p.socket.destroyed) p.socket.write(encodeFrame(JSON.stringify(msg))); };

function onMessage(p, text) {
  let m;
  try { m = JSON.parse(text); } catch { return drop(p, 1003, 'not JSON'); }
  if (!m || typeof m !== 'object' || typeof m.t !== 'string') return drop(p, 1003, 'no type');
  p.lastSeen = Date.now();
  const room = p.room;
  if (m.t === 'hello') {
    if (p.ready) return;
    p.name = clean(m.name, NAME_MAX) || 'Visitor';
    p.look = cleanLook(m.look);
    p.ready = true;
    sendTo(p, {
      t: 'welcome', id: p.id, room: room.id, now: Date.now(), epoch: room.epoch,
      people: [...room.people.values()].filter((q) => q.ready && q !== p).map((q) => ({ id: q.id, name: q.name, look: q.look })),
      cars: [...room.cars].map(([i, c]) => ({ i, ...c })), ball: room.ball, laps: room.laps,
      fireworksIn: Math.max(0, room.lastFireworks + FIREWORKS_COOLDOWN_MS - Date.now()),
    });
    broadcast(room, { t: 'join', id: p.id, name: p.name, look: p.look }, p);
    return;
  }
  if (!p.ready) return;
  switch (m.t) {
    case 's': { // where I am: [x, y, z, yaw], what I am doing
      const q = Array.isArray(m.p) ? m.p : [];
      p.state = [fin(q[0], -WORLD_HALF, WORLD_HALF), fin(q[1], -5, 200), fin(q[2], -WORLD_HALF, WORLD_HALF), fin(q[3], -1000, 1000), int(m.a, 0, 15), int(m.m, -1, 31, -1), int(m.e, 0, 15), int(m.c, -1, 15, -1), fin(m.v, -40, 40)];
      if (p.state[7] >= 0) room.cars.set(p.state[7], { x: p.state[0], z: p.state[2], yaw: p.state[3], by: p.id });
      break;
    }
    case 'car': { // a car left where it stands
      const i = int(m.i, 0, 15);
      room.cars.set(i, { x: fin(m.x, -WORLD_HALF, WORLD_HALF), z: fin(m.z, -WORLD_HALF, WORLD_HALF), yaw: fin(m.yaw, -1000, 1000), by: 0 });
      broadcast(room, { t: 'car', i, ...room.cars.get(i) }, p);
      break;
    }
    case 'chat': {
      const now = Date.now();
      p.chatTokens = Math.min(5, p.chatTokens + (now - p.chatAt) / 900); p.chatAt = now;
      if (p.chatTokens < 1) return sendTo(p, { t: 'note', text: 'Slow down a little.' });
      p.chatTokens -= 1;
      const textOut = clean(m.text, CHAT_MAX);
      if (textOut) broadcast(room, { t: 'chat', id: p.id, name: p.name, text: textOut, at: now });
      break;
    }
    case 'song': { // someone asked for another song: the room's music clock is moved so that it is at `pos` seconds now
      const now = Date.now();
      if (now - room.lastSong < SONG_COOLDOWN_MS) return;
      room.lastSong = now;
      room.epoch = now - Math.round(fin(m.pos, 0, 86400) * 1000);
      broadcast(room, { t: 'song', epoch: room.epoch, now, by: p.name, id: p.id });
      break;
    }
    case 'fw': {
      const now = Date.now();
      if (now - room.lastFireworks < FIREWORKS_COOLDOWN_MS) return sendTo(p, { t: 'note', text: `The next fireworks are ready in ${Math.ceil((room.lastFireworks + FIREWORKS_COOLDOWN_MS - now) / 1000)} s.` });
      room.lastFireworks = now;
      broadcast(room, { t: 'fw', seed: randomBytes(4).readUInt32LE(0), by: p.name, id: p.id });
      break;
    }
    case 'five': broadcast(room, { t: 'five', id: p.id }, p); break;
    case 'ball': {
      const q = Array.isArray(m.p) ? m.p : [], v = Array.isArray(m.v) ? m.v : [];
      room.ball = { p: [fin(q[0], -WORLD_HALF, WORLD_HALF), fin(q[1], 0, 80), fin(q[2], -WORLD_HALF, WORLD_HALF)], v: [fin(v[0], -40, 40), fin(v[1], -40, 40), fin(v[2], -40, 40)], by: p.id };
      const now = Date.now();
      if (now - p.ballAt < 120) return; // at most eight a second from one player
      p.ballAt = now;
      broadcast(room, { t: 'ball', ...room.ball }, p);
      break;
    }
    case 'lap': { // a lap of the block was driven: the room keeps its eight best, one a person
      const time = fin(m.time, 0, 3600), now = Date.now();
      if (time < LAP_MIN_S || now - p.lapAt < LAP_MIN_S * 1000) return;
      p.lapAt = now;
      const mine = room.laps.find((l) => l.id === p.id);
      if (mine) mine.time = Math.min(mine.time, time); else room.laps.push({ id: p.id, name: p.name, time });
      room.laps.sort((a, b) => a.time - b.time);
      room.laps.length = Math.min(room.laps.length, 8);
      broadcast(room, { t: 'lap', id: p.id, name: p.name, time, laps: room.laps });
      break;
    }
    case 'ping': sendTo(p, { t: 'pong', c: fin(m.c, 0, 1e15), now: Date.now() }); break;
    default: break; // unknown kinds are ignored, so that old and new clients can share a room
  }
}

function drop(p, code = 1000, reason = '') {
  if (p.gone) return;
  p.gone = true;
  try { p.socket.write(encodeFrame(Buffer.concat([Buffer.from([code >> 8, code & 255]), Buffer.from(reason)]), 8)); } catch { /* already closed */ }
  p.socket.destroy();
  const room = p.room;
  room.people.delete(p.id);
  peopleCount--;
  if (p.ready) broadcast(room, { t: 'leave', id: p.id });
  for (const [i, c] of room.cars) if (c.by === p.id) c.by = 0;
  if (room.people.size === 0) rooms.delete(room.id);
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const s = [];
    for (const p of room.people.values()) {
      if (now - p.lastSeen > IDLE_MS) { drop(p, 1001, 'idle'); continue; }
      if (p.ready && p.state) s.push([p.id, ...p.state.map((v, i) => (i < 4 || i === 8 ? Math.round(v * 100) / 100 : v))]);
    }
    if (room.people.size) broadcast(room, { t: 'w', now, s });
  }
}, TICK_MS).unref();

// ------------------------------------------------------------------ live: the WebSocket protocol (RFC 6455), text frames only
function encodeFrame(data, opcode = 1) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([head, payload]);
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { /* refused below */ }
  if (pathname !== '/live' || (req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return; }
  // Only pages served by this host may open the live connection (a browser always sends Origin).
  const origin = req.headers.origin;
  if (origin) { let ok = false; try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; } if (!ok) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; } }
  if (peopleCount >= MAX_PEOPLE) { socket.end('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 30\r\nConnection: close\r\n\r\n'); return; }
  const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  const room = pickRoom();
  const p = { id: nextPerson++, socket, room, ready: false, name: '', look: null, state: null, lastSeen: Date.now(), chatTokens: 5, chatAt: Date.now(), ballAt: 0, lapAt: 0, gone: false };
  room.people.set(p.id, p);
  peopleCount++;

  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    if (buf.length > MAX_FRAME * 4) return drop(p, 1009, 'too much');
    for (;;) {
      if (buf.length < 2) return;
      const fin1 = buf[0] & 0x80, opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) return drop(p, 1009, 'too long');
      if (!masked || !fin1 || (buf[0] & 0x70)) return drop(p, 1002, 'protocol'); // clients must mask; no fragments, no extensions
      if (len > MAX_FRAME) return drop(p, 1009, 'too long');
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const payload = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (opcode === 1) onMessage(p, payload.toString('utf8'));
      else if (opcode === 8) return drop(p, 1000);
      else if (opcode === 9) socket.write(encodeFrame(payload, 10));
      else if (opcode === 10) p.lastSeen = Date.now();
      else return drop(p, 1003, 'text only');
      if (p.gone) return;
    }
  });
  socket.on('close', () => drop(p));
  socket.on('error', () => drop(p));
});

server.listen(PORT, () => {
  console.log(`Microsoft Korea walk: http://localhost:${PORT}  (live rooms of ${ROOM_SIZE}${DEV ? '; dev: /tools/cache/ is served' : ''})`);
});
