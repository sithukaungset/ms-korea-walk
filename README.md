# The K Twin Towers · Microsoft Korea walk

A fan-made walk around The K Twin Towers in Gwanghwamun, Seoul, where Microsoft Korea has its offices. You can walk the streets at full scale in the browser, go into Tower A's lobby, and ride the lift to a made-up floor 12.

This is not an official Microsoft product. Microsoft and the Microsoft logo are trademarks of the Microsoft group of companies. The towers belong to their owners.

## Live

The walk is published at https://sithukaungset.github.io/ms-korea-walk/

That page is the static walk. Other people in the same place, chat, and the shared DJ need the Node server below.

## Run it

You need Node.js 18 or newer. No packages to install.

```bash
npm start
```

Then open http://localhost:8092.

`npm run dev` is the same server, and it also serves `tools/cache/` (the plan drawings).

## Walk

Arrow keys or W A S D walk and turn. Shift runs. Space jumps. Drag to look around. On a phone, use the stick.

Walk up to the plaza door of Tower A and go in. Stand by the lift and press E. The ride goes to floor 12, about 44 m up. The windows look north toward Gyeongbokgung, the Blue House, and Bugaksan. Turn around and walk back past the lift for two meeting rooms and an Xbox lounge. Press E at the lift to ride back down.

## How it is built

The page is HTML, CSS, and JavaScript modules. The 3D view is [three.js](https://threejs.org/) r187 (copied into `vendor/`, MIT license), drawing with WebGL. There is no bundler and no UI framework. `server.mjs` is a small Node server: it sends the static files, and a WebSocket on `/live` lets people on the same server see each other, chat, and share the DJ.

The city is prepared before the page loads.

1. `tools/fetch_osm.mjs` saves an OpenStreetMap extract, and `tools/fetch_elevation.mjs` saves a height lattice. Both writes go to `tools/cache/`.
2. `npm run data` (`tools/build_data.mjs`) turns that cache into `data/kr_game_data.json`. Coordinates become metres around the middle of Tower A: x east, y up, z south.
3. The browser loads that pack once. `src/world.js` builds the streets and buildings. `src/landmarks.js` adds the towers, Gwanghwamun, the palace hall, and the pieces drawn by hand.

After that, each frame reads the keyboard, moves the walker, and checks walls. A wall is a flat segment with a bottom and a top, so the floor 12 rooms block you upstairs and leave the lobby free.

## What is mapped, and what is a guess

OpenStreetMap supplies the outlines, the heights that are actually tagged, the streets, and the palace buildings that fall inside the extract.

Guessed: most building heights, facades, doors, and the roofs of traditional buildings.

Drawn for this walk, and not from a floor plan: Tower A's lobby, the lift, floor 12, the meeting rooms, and the Xbox lounge. The Blue House, the pavilion of Gyeonghoeru, and the shapes of Bugaksan and Inwangsan are placed from published coordinates and drawn by eye. They sit outside the mapped extract.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Serve the walk at http://localhost:8092 |
| `npm run dev` | Same, and also serve `tools/cache/` |
| `npm run data` | Rebuild `data/kr_game_data.json` from the cache |
| `npm run data:fetch` | Download a fresh OpenStreetMap extract and elevation |
| `npm run check` | Parse the scripts and check that the pack still lines up |

## Credits

Map data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright). three.js is © 2010–2026 three.js authors, MIT, in `vendor/`.
