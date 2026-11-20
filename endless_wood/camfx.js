  // ---- what the eye sees: the body's position and aim, eased and given weight (none of this touches where you really are)
  const bodyPos = camera.position.clone();
  {
    const k = 1 - Math.exp(-dt * LOOK_EASE);
    let dy = yaw - PL.vYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    PL.vYaw += dy * k; PL.vPitch += (pitch - PL.vPitch) * k;
    const hs = Math.hypot(PL.vx, PL.vz), onFoot = grounded && !fly && !climbing;
    // head bob: a step every ~0.75 m, side to side at half the rate
    PL.bobA += ((onFoot ? Math.min(1.2, hs / 4.4) : climbing ? Math.min(1, Math.abs(PL.climbV) / 2.8) : 0) - PL.bobA) * Math.min(1, dt * 8);
    PL.bob += dt * (climbing ? Math.abs(PL.climbV) * 2.4 : hs * 4.2);
    const bobY = (climbing ? Math.sin(PL.bob) * 0.05 : -Math.abs(Math.sin(PL.bob)) * 0.06 + 0.03) * PL.bobA;
    const bobX = (climbing ? 0 : Math.sin(PL.bob) * 0.035) * PL.bobA;
    // the knees: a spring the landings push down
    PL.landV += (-160 * PL.land - 2 * 0.62 * Math.sqrt(160) * PL.landV) * dt; PL.land += PL.landV * dt;
    // lean into strafing, a little roll with each step
    const rightV = PL.vx * Math.cos(PL.vYaw) - PL.vz * Math.sin(PL.vYaw);
    PL.roll += ((fly ? -rightV * 0.006 : -rightV * 0.009) + Math.sin(PL.bob) * 0.006 * PL.bobA - PL.roll) * Math.min(1, dt * 7);
    // shake: trauma squared, smooth noise, fading
    PL.trauma = Math.max(0, PL.trauma - dt * 1.3);
    const sh = PL.trauma * PL.trauma, n = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.13 + b * 1.7) * 0.4;
    // sprinting (and fast flying) widens the view a touch
    const wantFov = FOVY + (onFoot && fast && hs > 6 ? 7 : 0) + (fly && fast && Math.hypot(PL.vx, PL.vz, PL.fy) > 20 ? 9 : 0);
    if (Math.abs(wantFov - PL.fov) > 0.01) setFov(PL.fov + (wantFov - PL.fov) * Math.min(1, dt * 6));
    const r = PL.vYaw;
    camera.position.x += Math.cos(r) * bobX + sh * 0.06 * n(19, 1);
    camera.position.z -= Math.sin(r) * bobX;
    camera.position.y += bobY + PL.land * 0.32 - PL.crouch * 0.6 + sh * 0.05 * n(23, 4);
    camera.rotation.set(Math.max(-1.55, Math.min(1.55, PL.vPitch + PL.land * 0.05 + sh * 0.045 * n(27, 7))), PL.vYaw + sh * 0.04 * n(21, 2), PL.roll + sh * 0.06 * n(17, 9));
  }
