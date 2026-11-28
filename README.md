# The Endless Wood

An endless pixel-ink forest you can walk, fly through and blow apart, shared with everyone else playing.

**Play:** https://endlesswood.bwnd.app/

![The Endless Wood](endless_wood/explorer/og.jpg)

## What it is

- **An endless wood** of floating islands and overgrown, ruined cities, grown from a seed as you walk. Everything is drawn as
  pixel-art gaussian splats in the browser (WebGL2, three.js), with live day and night.
- **A multi-tool** with five kinds of ammo, picked from the bar at the bottom (1-5 or Q/E):
  Rocket, Drill, Big Bang (a thrown grenade that bounces and rolls), Builder (lumps of rock you can stand on) and Repair.
  Craters are ragged and solid: what they cut through shows its insides.
- **Multiplayer:** open the page and you are in one shared wood with everyone else. Craters, lumps and repairs are shared and
  saved, so the world keeps its scars. Add `?solo` to the address for a private wood of your own.

Controls: WASD walk, mouse look, click fire (hold for more), Space jump, Shift run, F fly, 1-5 / Q / E ammo, N rename,
T stop time, `,` `.` wind the hour.

## Run it yourself

The game is static files in `endless_wood/explorer/`; the shared world is a small FastAPI WebSocket server in `server/`.

```sh
pip install fastapi uvicorn websockets
python server/app.py          # http://localhost:8000/
```

Without the server (any static file server, or `node endless_wood/explorer/server.js`) the game plays alone.

## Layout

- `endless_wood/explorer/forest/` the game: `main.js` (rendering, walking, the tool, physics, multiplayer client),
  `world.js` / `terrain.js` / `splatkit.js` (the wood, baked in web workers)
- `endless_wood/explorer/ink.bundle.js` the ink-studio toolkit, built
- `server/mp.py` the multiplayer server (players, shots, numbered edits)
- the rest of `endless_wood/` is development material: screenshots, probes and scratch scripts

## Credits

Built on [ink-studio](https://github.com/siliconjungle/shapeshift-labs-ink-studio) by siliconjungle (MIT).

## License

MIT, see [LICENSE](LICENSE). Third-party notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
