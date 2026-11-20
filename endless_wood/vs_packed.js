const VS = (solid, pts) => /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
${pts ? 'in float idx;' : 'in vec2 corner; in float idx;'}
uniform sampler2D softTex; uniform usampler2D solidTex; uniform int texW; uniform mat4 V, Pm;
uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, camY, base, stride, grow, isSky;
uniform vec2 camXZ; uniform vec3 fogColor, origin;
${pts ? 'out vec3 vk; out vec4 vcol; out float vsz;' : 'out vec2 vd; out vec3 vk; out vec4 vcol;'}
void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);
  vec3 p, d1, d2, col; float al, kind, ph, sp, rg, ex; bool noFog;
  ${solid ? `
  // a solid splat: 8 numbers in two texels (half-float position from its square's centre, alpha, colour, kind, half-float shape and motion)
  int t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y);
  p = origin + vec3(h0, h1.x); al = h1.y;
  if (isSky > 0.5) p.xz += camXZ;
  col = vec3(float(A.z & 255u), float((A.z >> 8) & 255u), float((A.z >> 16) & 255u)) / 255.0;
  kind = float((A.z >> 24) & 15u); noFog = ((A.z >> 28) & 1u) == 1u;
  vec2 q0 = unpackHalf2x16(A.w), q1 = unpackHalf2x16(B.x), q2 = unpackHalf2x16(B.y);
  d1 = vec3(q0, q1.x); d2 = vec3(q1.y, q2);
  vec2 m0 = unpackHalf2x16(B.z), m1 = unpackHalf2x16(B.w);
  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;` : `
  // a soft splat: the 16 floats as ink-studio wrote them, from the small soft store
  int t = i * 4;
  vec4 t0 = texelFetch(softTex, ivec2(t % texW, t / texW), 0), t1 = texelFetch(softTex, ivec2((t + 1) % texW, (t + 1) / texW), 0);
  vec4 t2 = texelFetch(softTex, ivec2((t + 2) % texW, (t + 2) / texW), 0), t3 = texelFetch(softTex, ivec2((t + 3) % texW, (t + 3) / texW), 0);
  p = t0.xyz; al = t0.w;
  float kraw = floor(t2.w + 0.5), flags = floor(kraw / 16.0);
  kind = mod(kraw, 16.0); noFog = mod(floor(flags / 2.0), 2.0) >= 0.5;
  d1 = t1.xyz; d2 = t2.xyz;
  float pk = t1.w;
  col = vec3(mod(pk, 256.0), mod(floor(pk / 256.0), 256.0), floor(pk / 65536.0)) / 255.0;
  ph = t3.x; sp = t3.y; rg = t3.z; ex = t3.w;`}
  float sc = 1.0, add = 0.0, tt = time;
  if (kind == 1.0) al *= 0.62 + 0.38 * sin(tt * sp + ph);
  else if (kind == 2.0 && rg > 0.0) { float pr = fract(tt * sp / rg + ph); p.y -= pr * rg; al *= 1.0 - pr * pr; sc *= 1.0 + pr * ex; }
  else if (kind == 6.0) p.y += sin(tt * sp + ph) * rg;
  else if (kind == 7.0) al *= 0.82 + 0.18 * sin(tt * sp + ph);
  else if (kind == 11.0) { float x0 = p.x; p.x += rg * sin(tt * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(tt * sp * 1.3 + x0 * 1.1 + ph); }
  else if (kind == 14.0) { float hg = max(0.0, p.y - ex); float g = sin(tt * 0.37 + p.x * 0.05) * 0.5 + 0.8;   // gusts roll through
    p.x += rg * hg * g * sin(tt * sp + ph + p.x * 0.3); p.z += rg * 0.6 * hg * g * sin(tt * sp * 0.73 + ph * 1.7 + p.z * 0.3); }
  vec4 c = V * vec4(p, 1.0);
  if (c.z > -nearZ || al <= 0.0) { cull(); return; }
  float iz = -1.0 / c.z, limx = 1.3 * 0.5 * Wpx / focal, limy = 1.3 * 0.5 * Hpx / focal;
  float tx = clamp(c.x * iz, -limx, limx) / iz, ty = clamp(c.y * iz, -limy, limy) / iz;
  float j00 = focal * iz, j02 = focal * tx * iz * iz, j12 = focal * ty * iz * iz;
  vec3 r0 = vec3(V[0][0], V[1][0], V[2][0]), r1 = vec3(V[0][1], V[1][1], V[2][1]), r2 = vec3(V[0][2], V[1][2], V[2][2]);
  vec3 a = j00 * r0 + j02 * r2, b = j00 * r1 + j12 * r2;
  ${solid ? 'float K = sc * sc * fat * grow;' : 'float K = sc * sc; float sig = sqrt(max(d1.x, max(d2.x, d2.z))); al *= smoothstep(1.5 * sig, 5.0 * sig, -c.z); if (al < 0.01) { cull(); return; }'}
  mat3 Sg = mat3(d1.x, d1.y, d1.z, d1.y, d2.x, d2.y, d1.z, d2.y, d2.z) * K;
  vec3 u = Sg * a, w = Sg * b;
  float A2 = dot(a, u) + 0.15, Bq = dot(b, u), C2 = dot(b, w) + 0.15, det = A2 * C2 - Bq * Bq;
  if (det <= 0.0) { cull(); return; }
  vk = vec3(C2 / det, -Bq / det, A2 / det);
  vec2 e = vec2(min(3.0 * sqrt(A2), 600.0), min(3.0 * sqrt(C2), 600.0));
  vec2 ndc = vec2(tp / asp * c.x / -c.z, tp * c.y / -c.z);
  if (abs(ndc.x) - e.x * 2.0 / Wpx > 1.0 || abs(ndc.y) - e.y * 2.0 / Hpx > 1.0) { cull(); return; }
  float wq = -c.z, zc = Pm[2][2] * c.z + Pm[3][2];
  ${pts ? `float sz = min(2.0 * max(e.x, e.y), ${MAXPT.toFixed(1)});   // past the cap (wider than the screen, right against the eye) the fragment still cuts the true ellipse
  vsz = sz; gl_PointSize = sz;
  gl_Position = vec4(ndc * wq, zc, wq);` : `vd = corner * e;
  gl_Position = vec4((ndc + vd * 2.0 / vec2(Wpx, Hpx)) * wq, zc, wq);`}
  col += add;
  float fd = -c.z * (1.0 - 0.8 * clamp((p.y - camY) / max(-c.z, 1.0), 0.0, 1.0));
  if (!noFog) col = mix(col, fogColor, smoothstep(fogNear, fogFar, fd) * fogMax);
  vcol = vec4(min(col, vec3(1.0)), al);
}`;
