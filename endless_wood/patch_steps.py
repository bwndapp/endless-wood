import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()
def rep(a, b):
    global s
    assert a in s, a[:90]; s = s.replace(a, b, 1)

# footsteps: a real stride (about 2 steps a second walking, 3.3 sprinting), smooth curves with no corners
rep("""    // head bob: a step every ~0.75 m, side to side at half the rate
    PL.bobA += ((onFoot ? Math.min(1.2, hs / 4.4) : climbing ? Math.min(1, Math.abs(PL.climbV) / 2.8) : 0) - PL.bobA) * Math.min(1, dt * 8);
    PL.bob += dt * (climbing ? Math.abs(PL.climbV) * 2.4 : hs * 4.2);
    const bobY = (climbing ? Math.sin(PL.bob) * 0.05 : -Math.abs(Math.sin(PL.bob)) * 0.06 + 0.03) * PL.bobA;
    const bobX = (climbing ? 0 : Math.sin(PL.bob) * 0.035) * PL.bobA;""",
"""    // head bob: one step is half a turn of the phase; stride lengthens with speed, so the rhythm stays human
    PL.bobA += ((onFoot ? Math.min(1.15, hs / 4.4) : climbing ? Math.min(1, Math.abs(PL.climbV) / 2.8) : 0) - PL.bobA) * Math.min(1, dt * 4);
    PL.bob += dt * Math.PI * (climbing ? Math.abs(PL.climbV) / 0.9 : hs / (1.5 + hs * 0.12));
    const st = Math.sin(PL.bob);
    const bobY = (climbing ? st * 0.04 : -0.5 * (1 - Math.cos(2 * PL.bob)) * 0.045) * PL.bobA;   // dips smoothly as each foot lands
    const bobX = (climbing ? 0 : st * 0.028) * PL.bobA;                                         // weight shifts side to side, once per stride
    const nod = (climbing ? 0 : (1 - Math.cos(2 * PL.bob)) * 0.004) * PL.bobA;
    // the eye glides over the little bumps the feet follow (the ground lattice); in the air it tracks exactly
    if (PL.eyeY === undefined || !onFoot || Math.abs(bodyPos.y - PL.eyeY) > 0.35) PL.eyeY = bodyPos.y;
    else PL.eyeY += (bodyPos.y - PL.eyeY) * (1 - Math.exp(-dt * 16));
    camera.position.y = PL.eyeY;""")
rep("Math.sin(PL.bob) * 0.006 * PL.bobA - PL.roll) * Math.min(1, dt * 7);", "st * 0.004 * PL.bobA - PL.roll) * Math.min(1, dt * 7);")
rep("Math.min(1.55, PL.vPitch + (PL.land * 0.35", "Math.min(1.55, PL.vPitch + (nod + PL.land * 0.35")

# landings: only a real drop counts, not the walk over a hump
rep("  const wasGrounded = grounded;", "  const wasGrounded = grounded;\n  PL.air = grounded ? 0 : PL.air + dt;\n  const airT = PL.air;")
rep("if (grounded && !wasGrounded && PL.fallV < -2.5) {", "if (grounded && !wasGrounded && PL.fallV < -3.5 && airT > 0.2) {")
rep("aim: 0, spread: 3 };", "aim: 0, spread: 3, air: 0 };")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
