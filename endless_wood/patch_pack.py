import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

OLD = """// copy rows: [x y z yaw] [sx sy sz phase] [origin, base] [stride grow rampBase vertices] [first chunk]
bool pullCopy(out vec4 iA, out vec4 iB, out vec4 iC, out vec4 iD, out int j) {
  int vid = gl_VertexID, ch = vid >> 8;
  int ii = int(texelFetch(chunkTex, ivec2(ch & 1023, ch >> 10), 0).r);
  iA = texelFetch(instTex, ivec2(0, ii), 0); iB = texelFetch(instTex, ivec2(1, ii), 0);
  iC = texelFetch(instTex, ivec2(2, ii), 0); iD = texelFetch(instTex, ivec2(3, ii), 0);
  j = (ch - int(texelFetch(instTex, ivec2(4, ii), 0).x + 0.5)) * 256 + (vid & 255);
  return j < int(iD.w + 0.5);
}"""
NEW = """// copy rows: [x y z yaw] (with the prefab's own centre already turned and added) [sx sy sz phase] [base stride grow rampBase].
// A chunk's entry is its copy (12 bits), which chunk of that copy it is (12 bits) and how many of its 256 vertices are real (8 bits)
bool pullCopy(out vec4 iA, out vec4 iB, out vec4 iC, out vec4 iD, out int j) {
  int vid = gl_VertexID, ch = vid >> 8, k = vid & 255;
  uint own = texelFetch(chunkTex, ivec2(ch & 1023, ch >> 10), 0).r;
  if (k > int(own >> 24u)) return false;
  int ii = int(own & 4095u);
  iA = texelFetch(instTex, ivec2(0, ii), 0); iB = texelFetch(instTex, ivec2(1, ii), 0); iC = texelFetch(instTex, ivec2(2, ii), 0); iD = vec4(0.0);
  j = int((own >> 12u) & 4095u) * 256 + k;
  return true;
}"""
rep(OLD, NEW, 2)
rep("""float base = iC.w, stride = iD.x, grow = iD.y, rampBase = iD.z; vec3 origin = iC.xyz;   // (the copy's own values stand in for the uniforms)""",
    """float base = iC.x, stride = iC.y, grow = iC.z, rampBase = iC.w; vec3 origin = vec3(0.0);   // (the copy's own values stand in for the uniforms)""")
rep("""float bs = inst > 0.5 ? iC.w : base, sd = inst > 0.5 ? iD.x : stride, gr = inst > 0.5 ? iD.y : grow;""",
    """float bs = inst > 0.5 ? iC.x : base, sd = inst > 0.5 ? iC.y : stride, gr = inst > 0.5 ? iC.z : grow;""")
rep("""vec3 org = inst > 0.5 ? iC.xyz : origin;""", """vec3 org = inst > 0.5 ? vec3(0.0) : origin;""")
rep("""  const q = T.n * 32, R = T.rows;
  R[q] = o.x; R[q + 1] = o.y; R[q + 2] = o.z; R[q + 3] = o.yaw;
  R[q + 4] = o.sx; R[q + 5] = o.sy; R[q + 6] = o.sz; R[q + 7] = o.ph;
  R[q + 8] = pf.origin[0]; R[q + 9] = pf.origin[1]; R[q + 10] = pf.origin[2]; R[q + 11] = pf.at;
  R[q + 12] = stride; R[q + 13] = grow; R[q + 14] = pf.ra.r0 * 16; R[q + 15] = verts;
  R[q + 16] = T.ch;
  T.owner.fill(T.n, T.ch, T.ch + ch);""", """  const q = T.n * 32, R = T.rows, ox = pf.origin[0] * o.sx, oz = pf.origin[2] * o.sz;
  R[q] = o.x + o.c * ox + o.s * oz; R[q + 1] = o.y + pf.origin[1] * o.sy; R[q + 2] = o.z - o.s * ox + o.c * oz; R[q + 3] = o.yaw;
  R[q + 4] = o.sx; R[q + 5] = o.sy; R[q + 6] = o.sz; R[q + 7] = o.ph;
  R[q + 8] = pf.at; R[q + 9] = stride; R[q + 10] = grow; R[q + 11] = pf.ra.r0 * 16;
  for (let c = 0; c < ch; c++) T.owner[T.ch + c] = (T.n | (c << 12) | ((Math.min(256, verts - c * 256) - 1) << 24)) >>> 0;""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("pack ok")
