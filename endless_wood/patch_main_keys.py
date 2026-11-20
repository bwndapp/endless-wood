import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read()
a = "  if (e.code === 'KeyO') P.outline.value = 1 - P.outline.value;"
assert s.count(a) == 1
s = s.replace(a, a + """
  if (e.code === 'KeyT') TOD.run = !TOD.run;   // the hour: T stops and starts it, comma and full stop wind it back and on
  if (e.code === 'Comma') TOD.t = (TOD.t + 0.98) % 1;
  if (e.code === 'Period') TOD.t = (TOD.t + 0.02) % 1;""")
a2 = "${fly ? 'flying' : climbing ? 'climbing' : 'walking'}   seed ${seed}"
assert s.count(a2) == 1
s = s.replace(a2, "${fly ? 'flying' : climbing ? 'climbing' : 'walking'}   ${todLabel()}   seed ${seed}")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("keys ok")
