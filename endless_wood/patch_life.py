import io
D = "C:\\Users\\User\\Documents\\_ink\\explorer\\forest\\"
p = D + "main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# ---- shader: a creature mode, and two new motions (fireflies that blink, lamps that flicker)
rep("const VS = (solid, pts) => /* glsl */ `", "const VS = (solid, pts, creature) => /* glsl */ `")
rep("uniform vec2 camXZ; uniform vec3 fogColor, origin;",
    "uniform vec2 camXZ; uniform vec3 fogColor, origin;\n${creature ? 'uniform vec3 wpos; uniform float yaw, phase, gait, headDown, walker, flap, tailPh, scaleC; uniform vec3 pivots[8];' : ''}")
rep("void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }",
    "void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }\nvec3 rotX(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a)); }\nvec3 rotY(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x * cos(a) + q.z * sin(a), q.y, -q.x * sin(a) + q.z * cos(a)); }\nvec3 rotZ(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z); }")
rep("  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;` : `",
"""  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;
  ${creature ? `
  // pose the part this splat belongs to, then turn and place the whole animal
  float part = floor(ex + 0.5); vec3 pv = pivots[int(part)];
  if (walker > 0.5) {
    if (part >= 1.0 && part <= 4.0) p = rotX(p, pv, gait * 0.55 * sin(phase + ((part == 1.0 || part == 4.0) ? 0.0 : 3.14159)));
    else if (part == 5.0) p = rotX(p, pv, headDown * 0.9 + 0.05 * gait * sin(phase * 2.0));
    else if (part == 6.0) p = rotY(p, pv, 0.35 * sin(tailPh));
    p.y += gait * 0.05 * abs(sin(phase));
  } else {
    if (part == 1.0) p = rotZ(p, pv, flap); else if (part == 2.0) p = rotZ(p, pv, -flap);
  }
  p *= scaleC;
  float cyw = cos(yaw), syw = sin(yaw);
  p = vec3(cyw * p.x + syw * p.z, p.y, -syw * p.x + cyw * p.z) + wpos;
  mat3 Ry = mat3(cyw, 0.0, -syw, 0.0, 1.0, 0.0, syw, 0.0, cyw);
  kind = 0.0;` : ''}` : `""")
rep("  else if (kind == 11.0) { float x0 = p.x;",
    "  else if (kind == 12.0) { float x0 = p.x; p.x += rg * sin(tt * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(tt * sp * 1.3 + x0 * 1.1 + ph); al *= smoothstep(-0.3, 0.5, sin(tt * sp * 0.9 + ph * 7.0)); }   // a firefly: drifts, and blinks\n  else if (kind == 13.0) add = 0.1 * sin(tt * sp + ph) + 0.06 * sin(tt * sp * 2.3 + ph * 1.7);   // a lamp: flickers\n  else if (kind == 11.0) { float x0 = p.x;")
rep("  mat3 Sg = mat3(d1.x, d1.y, d1.z, d1.y, d2.x, d2.y, d1.z, d2.y, d2.z) * K;",
    "  mat3 Sg = mat3(d1.x, d1.y, d1.z, d1.y, d2.x, d2.y, d1.z, d2.y, d2.z) * K;\n  ${creature ? 'Sg = Ry * Sg * transpose(Ry) * scaleC * scaleC;' : ''}")

# ---- the life section goes after the islands section
sec = io.open(r"C:\Users\User\Documents\_ink\life_section.js", encoding="utf-8").read()
rep("// ------------------------------------------------------------------ walking (and flying)", sec + "\n// ------------------------------------------------------------------ walking (and flying)")
# ask for the creatures once the sky is in, take them when they come
rep("    w.postMessage({ job: 'warm', seed });\n    return;", "    w.postMessage({ job: 'warm', seed });\n    w.postMessage({ job: 'creatures', seed });\n    return;")
rep("  if (m.type === 'warm') { warm++; lastCam = ''; }", "  if (m.type === 'creatures') { receiveCreatures(m.lib); return; }\n  if (m.type === 'warm') { warm++; lastCam = ''; }")
# squares bring their animals and take them away
rep("      c.trees = m.trees;\n      pending.add(c);", "      c.trees = m.trees;\n      pending.add(c);\n      spawnLife(c);")
rep("function evict(k) { const c = cells.get(k); if (c) { pending.delete(c);", "function evict(k) { const c = cells.get(k); if (c) { despawnLife(c); pending.delete(c);")
rep("  for (const k of [...cells.keys()]) evict(k);\n  if (skyBlock)", "  for (const k of [...cells.keys()]) evict(k);\n  creLib = null;\n  if (skyBlock)")
rep("  manageIsles();\n  placeSome(", "  manageIsles();\n  updateLife(dt, t);\n  placeSome(")
io.open(p, "w", encoding="utf-8").write(s)

# ---- island lanterns flicker: the islands worker marks warm glowing splats with motion kind 13
ib = io.open(D + "isles_builder.js", encoding="utf-8").read()
a = "    if (Math.round(out[at * 16 + 11]) % 16 === 14) out[at * 16 + 15] += ISLE_ALT;   // sway pivots go up too"
assert a in ib
ib = ib.replace(a, a + """
    const kr = Math.round(out[at * 16 + 11]), pk = Math.round(out[at * 16 + 7]), r = pk & 255, g = (pk >> 8) & 255, b = pk >> 16;
    if (kr & 32 && r > 220 && g > 150 && b < 170 && kr % 16 === 0) { out[at * 16 + 11] = kr + 13; out[at * 16 + 12] = Math.random() * 6.28; out[at * 16 + 13] = 7 + Math.random() * 6; }""")
io.open(D + "isles_builder.js", "w", encoding="utf-8").write(ib)
print("ok")
