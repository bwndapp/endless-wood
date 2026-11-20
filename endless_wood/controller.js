  camera.rotation.set(pitch, yaw, 0);
  let mf = driven ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = driven ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (sticks.L) { mf -= Math.max(-1, Math.min(1, sticks.L.dy)); mr += Math.max(-1, Math.min(1, sticks.L.dx)); }
  const fast = keys.ShiftLeft || keys.ShiftRight, crouchKey = !fly && !climbing && (keys.ControlLeft || keys.KeyC);
  PL.crouch += ((crouchKey ? 1 : 0) - PL.crouch) * Math.min(1, dt * 12);
  const wasGrounded = grounded;
  if (fly) {
    // flying: eases up to speed and drifts to a stop
    camera.getWorldDirection(fwd);
    const sp = fast ? 40 : 10, up = (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0), k = 1 - Math.exp(-dt * 5);
    const tx = (fwd.x * mf + Math.cos(yaw) * mr) * sp, ty = (fwd.y * mf + up) * sp, tz = (fwd.z * mf - Math.sin(yaw) * mr) * sp;
    PL.vx += (tx - PL.vx) * k; PL.fy += (ty - PL.fy) * k; PL.vz += (tz - PL.vz) * k;
    camera.position.x += PL.vx * dt; camera.position.y += PL.fy * dt; camera.position.z += PL.vz * dt;
    camera.position.y = Math.max(camera.position.y, groundH(seed, camera.position.x, camera.position.z) + 0.6);
    grounded = false;
  } else if (climbing) {
    // on a vine or ladder: up and down, held close to it
    const c = climbing, up = (keys.KeyW || keys.Space ? 1 : 0) - (keys.KeyS ? 1 : 0);
    let ox = camera.position.x - c[0], oz = camera.position.z - c[1];
    const ol = Math.hypot(ox, oz) || 1;
    camera.position.x += (c[0] + (ox / ol) * 0.9 - camera.position.x) * Math.min(1, dt * 10);
    camera.position.z += (c[1] + (oz / ol) * 0.9 - camera.position.z) * Math.min(1, dt * 10);
    PL.climbV += (up * (fast ? 5 : 2.8) - PL.climbV) * Math.min(1, dt * 8);
    camera.position.y += PL.climbV * dt;
    PL.vx = PL.vz = 0;
    const feet = camera.position.y - EYE;
    if (feet >= c[3] - 0.25) {
      // over the top: step onto whatever is there, inward from the edge
      let best = null, bd = 1e9;
      nearIsles(c[0], c[1], w => { for (const i of w.islands) { const d = Math.hypot(i[0] - c[0], i[1] - c[1]) - i[2]; if (d < bd) { bd = d; best = i; } } });
      if (best) { const dx = best[0] - c[0], dz = best[1] - c[1], d = Math.hypot(dx, dz) || 1; camera.position.x = c[0] + (dx / d) * 1.8; camera.position.z = c[1] + (dz / d) * 1.8; }
      camera.position.y = c[3] + EYE + 0.1; vy = 0; climbing = null; grounded = true; PL.landV -= 0.6;
    } else if (feet <= c[2] + 0.05 && up < 0) { climbing = null; vy = 0; }
    else if (PL.jumpBuf > 0) { climbing = null; PL.jumpBuf = 0; vy = 4.5; PL.vx = -ox / ol * 3; PL.vz = -oz / ol * 3; }   // jump off backwards
  } else {
    // walking: momentum, with less grip in the air
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let wx = fx * mf + rx * mr, wz = fz * mf + rz * mr;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const maxSp = PL.crouch > 0.5 ? 2.2 : fast ? 8.2 : 4.4;
    const dvx = wx * maxSp - PL.vx, dvz = wz * maxSp - PL.vz, dl = Math.hypot(dvx, dvz);
    const rate = (wl > 0.01 ? (grounded ? 42 : 10) : (grounded ? 30 : 1.5)) * dt;
    if (dl > rate) { PL.vx += (dvx / dl) * rate; PL.vz += (dvz / dl) * rate; } else { PL.vx += dvx; PL.vz += dvz; }
    const x0 = camera.position.x, z0 = camera.position.z;
    camera.position.x += PL.vx * dt; camera.position.z += PL.vz * dt;
    const feet0 = camera.position.y - EYE, mx = camera.position.x, mz = camera.position.z;
    if (feet0 < groundH(seed, camera.position.x, camera.position.z) + 3) bumpTrees();   // (trunks are on the forest floor, not up on an island)
    else bumpSolids();
    // what an obstacle pushed back is taken off the velocity, so you slide along it rather than sticking
    const px = camera.position.x - mx, pz = camera.position.z - mz, pl = Math.hypot(px, pz);
    if (pl > 1e-5) { const nx = px / pl, nz = pz / pl, vn = PL.vx * nx + PL.vz * nz; if (vn < 0) { PL.vx -= nx * vn; PL.vz -= nz * vn; } }
    // jumping: a moment's grace after walking off an edge, and a press just before landing still counts
    PL.coyote = grounded ? 0.12 : PL.coyote - dt;
    if (PL.jumpBuf > 0 && (grounded || PL.coyote > 0) && !driven) { vy = 6.6; grounded = false; PL.coyote = 0; PL.jumpBuf = 0; PL.landV += 0.35; }
    if (!driven) vy -= (vy > 0 && !keys.Space ? 34 : 19) * dt;   // let go of jump early for a short hop
    vy = Math.max(vy, -45);
    PL.fallV = vy;
    camera.position.y += vy * dt;
    const floor = floorAt(camera.position.x, camera.position.z, feet0) + EYE;
    const gap = floor - camera.position.y;
    if (gap >= 0) {   // below the ground: small steps are climbed smoothly, anything bigger is a landing
      camera.position.y = gap < 0.9 && grounded ? camera.position.y + gap * Math.min(1, dt * 16) : floor;
      vy = 0; grounded = true;
    } else if (grounded && vy <= 0 && gap > -0.45) {   // just above it, walking downhill: follow it down
      camera.position.y += gap * Math.min(1, dt * 16);
      vy = 0;
    } else grounded = false;
    if (grounded && !wasGrounded && PL.fallV < -2.5) {   // landed: the knees give, harder falls shake
      PL.landV -= Math.min(2.2, -PL.fallV * 0.09);
      PL.trauma = Math.min(1, PL.trauma + Math.max(0, (-PL.fallV - 7) / 16));
    }
    if (!driven && mf > 0) { const g = grabNear(camera.position.y - EYE); if (g) { climbing = g; vy = 0; PL.climbV = 0; } }
  }
  PL.jumpBuf = Math.max(0, PL.jumpBuf - dt);
