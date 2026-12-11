// A visitor that is not a person, for trying the shared walk alone:
//   node tools/bot.mjs [name] [ws://localhost:8092/live] [--car] [--fireworks] [--lap] [--song] [--seconds=60]
// It walks a circle on the plaza in front of the Microsoft sign, dances now and then and says hello in the chat.
// With --car it drives the fourth car up and down the kerb instead. It prints what the server tells it.
const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
const plain = args.filter((a) => !a.startsWith('--'));
const name = plain[0] || 'Robot', url = plain[1] || 'ws://localhost:8092/live';
const seconds = +(args.find((a) => a.startsWith('--seconds=')) || '').split('=')[1] || 60;
if (typeof WebSocket === 'undefined') { console.error('The robot needs Node 22 or newer (for its built-in WebSocket).'); process.exit(1); }
const ws = new WebSocket(url);
const send = (m) => ws.send(JSON.stringify(m));
const seen = {};
let t = 0, timer = null;
ws.onopen = () => send({ t: 'hello', name, look: { jacket: 5, skin: 1, hair: 3, hairColor: 2 } });
ws.onerror = (e) => { console.error('no connection to', url, e.message || ''); process.exit(1); };
ws.onclose = (e) => { console.log('closed', e.code, e.reason); clearInterval(timer); };
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.t === 'w') { seen.w = (seen.w || 0) + 1; seen.others = m.s.length - 1; return; }
  console.log('<', JSON.stringify(m).slice(0, 240));
  if (m.t !== 'welcome') return;
  setTimeout(() => send({ t: 'chat', text: 'Hello from the robot. Lovely ginkgos today.' }), 1500);
  if (flags.has('--fireworks')) setTimeout(() => send({ t: 'fw' }), 4000);
  if (flags.has('--song')) setTimeout(() => send({ t: 'song', pos: 200 }), 6000);
  if (flags.has('--lap')) setTimeout(() => send({ t: 'lap', time: 51.4 }), 8000);
  setTimeout(() => send({ t: 'five' }), 10000);
  timer = setInterval(() => {
    t += 0.1;
    if (flags.has('--car')) { // up and down beside the kerb south of Tower A
      const u = Math.sin(t * 0.35), dir = Math.cos(t * 0.35) >= 0 ? 1 : -1;
      send({ t: 's', p: [8 + u * 9, 0, 39.9 + u * 1.2, dir > 0 ? 1.45 : 1.45 + Math.PI], a: 0, m: -1, e: 0, c: 3, v: Math.abs(Math.cos(t * 0.35)) * 3.2 });
    } else { // a circle of 3 m radius, walking clockwise; a move every twelve seconds
      const round = Math.floor(t / 12), dancing = t % 12 > 8, a = (round * 8 + Math.min(t % 12, 8)) * 0.55;
      send({ t: 's', p: [16 + Math.cos(a) * 3, 0, 31 + Math.sin(a) * 3, a + Math.PI], a: 0, m: dancing ? round % 8 : -1, e: 0, c: -1, v: dancing ? 0 : 1.65 });
    }
    if (t >= seconds) { console.log('seen', JSON.stringify(seen)); ws.close(); }
  }, 100);
};
