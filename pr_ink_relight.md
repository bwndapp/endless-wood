## What this adds

Two modules that keep enough of a bake to use it in a real-time engine afterwards, plus the small hooks they need in the builder and sculptor. Existing scenes are unchanged unless a bake opts in.

### Relightable bakes — `src/kit/kq-relit.js`

A bake folds the sun, shadows and ambient light into each splat's palette colour, so the light can never change afterwards. With `K.relit.on(B)` set before sculpting, the builder keeps, for every splat shaded on a ramp:

- `W.rel` — eight numbers a splat: ramp id, base step, sun gain, wrap (for foliage's wrapped light), normal, and an ok flag
- `W.ramps` — the ramps by id

`light()` in `sculpt.js` sets this context once per dab, so discs, sticks, foliage, grass blades and fur all carry it. Emissive dabs, glints and painted detail stay plain.

Any sun can then light the bake again, still only in palette colours:

```
t = base + gain * k * sunN + amb      colour = ramp[floor(t * len)]
```

- `K.relit.apply(W, { sun, k, amb, shadow })` recolours a bake in place (for offline renders at another hour)
- `K.relit.shadow(sdf, sun)` marches the field the way the bake does
- `K.relit.oct` / `unoct` pack a normal into 16 bits

The rule is cheap enough to run per splat in a vertex shader. Relit with the bake's own sun and shadows, 99.7% of splats return their baked colour.

### Walkable shape across every bake — `src/kit/kq-solid.js`

The sculptor's field only holds the batch being baked: after a second `S.bake()`, `S.sdf` no longer knows about the first. A scene built in many batches (an island: rock, then each house, then bridges) therefore has nothing whole to collide with.

- `S.onBaked(pos, neg)` (new hook in `S.bake`) shows each batch's solids before they are released.
- `K.solid.collect(S, { res, band, skip })` keeps a sparse signed distance field of every batch: bricks of 8×8×8 one-byte samples, only near surfaces. Carved shapes stay open. Foliage, grass, fur, lamps and see-through solids are left out by default, and batches can be paused.
- Collection is hierarchical: each brick is checked in 4×4×4 blocks against only the solids that can reach them, so only blocks a surface passes through are sampled.
- `col.pack()` returns plain typed arrays that can be posted from a worker as they are.
- `K.solid.query(F)` gives `sdf`, `normal`, `floor` (the first surface going down) and `push` (move a ball out of a wall).

### Context

Built while streaming ink-studio bakes into a three.js engine: an endless procedural forest with floating islands, live day/night relighting with a splat shadow map, and first-person walking on the sculpted shapes. In that engine:

- relit splats pack into the same 32 bytes per splat as before
- the collision field replaced hand-made dome and box approximations, and walking across a bridge went from 11 cm frame-to-frame height jumps to 3 cm

## Tests

- New: `tests/relit.test.js` (5 tests) and `tests/solid.test.js` (5 tests)
- `node cli/ink-studio.js selftest`: all 171 pass
- `node scripts/check.js`: clean
- README has a new "Relighting and walkable shape" section, and both modules are in the module table.

On Windows, `npm test`'s glob (`tests/*.test.js`) isn't expanded by the shell; running the files directly works: `node --test tests/relit.test.js tests/solid.test.js tests/pixel-look.test.js`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
