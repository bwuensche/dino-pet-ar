/**
 * Situational Mid-Air Fish Catch Choreography Handlers (`src/core/brain/fishCatchHandlers.ts`).
 *
 * Drives `ptero_mini`'s 4 adaptive aerial maneuvers (`dive_stoop`, `sky_leap`, `bank_swoop`,
 * `hover_snatch`) across `AIR_FISH_INTERCEPT` and the post-catch skyward toss-gulp & victory
 * pull-out arc (`AIR_FISH_CELEBRATE`). Zero Three.js/DOM imports, zero-GC per frame.
 */

import { emitFullTummyDecline, grantBond } from './bondAndThoughts.ts';
import { flyToward3D, sampleFlightPointInto } from './locomotion.ts';
import type { StateStepFn, WorldPoint3 } from './types.ts';

const SCRATCH_AIM: WorldPoint3 = { x: 0, y: 0, z: 0 };

export const stepAirFishIntercept: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const treat = ctx.core.activeTreat;
  if (!treat || treat.type !== 'fish') {
    f.flyWaypointsLeft = 2;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
    return;
  }
  if (!treat.airborne && ctx.y <= area.floorY + 0.34) {
    ctx.state = 'SEEK_TREAT';
    ctx.stateTimer = 0;
    return;
  }

  const beakY = ctx.y + 0.14;
  const preDx = treat.x - ctx.x;
  const preDy = treat.y - beakY;
  const preDz = treat.z - ctx.z;
  const actualDist = Math.hypot(preDx, preDy, preDz);

  // Situational intercept speed: falcon dive stoops slice fastest; spring leaps climb explosively!
  const speedMul =
    f.fishInterceptPhase === 'dive_stoop'
      ? 1.98
      : f.fishInterceptPhase === 'lunge_snap'
        ? 1.92
        : f.fishInterceptPhase === 'takeoff_surge'
          ? 1.68
          : 1.86;
  const interceptSpeed = cfg.flightSpeedMps * speedMul;
  const timeToIntercept = actualDist / Math.max(0.6, interceptSpeed);

  // Adaptive phase transitions synced to real-time 3D geometry!
  if (f.fishInterceptPhase === 'takeoff_surge') {
    if (ctx.stateTimer >= 0.22 || actualDist <= 0.64) {
      f.fishInterceptPhase = actualDist <= 0.64 ? 'lunge_snap' : 'bank_pursuit';
      ctx.clipNonce += 1;
    }
  } else if (f.fishInterceptPhase !== 'lunge_snap') {
    if (actualDist <= 0.64 || timeToIntercept <= 0.24) {
      f.fishInterceptPhase = 'lunge_snap';
      ctx.clipNonce += 1;
    } else if (treat.y < ctx.y - 0.15 && ctx.y > area.floorY + 0.42) {
      if (f.fishInterceptPhase !== 'dive_stoop') {
        f.fishInterceptPhase = 'dive_stoop';
        if (f.fishCatchStyle === 'bank_swoop') f.fishCatchStyle = 'dive_stoop';
      }
      if (!f.fishDiveWhooshSent) {
        f.fishDiveWhooshSent = true;
        ctx.pendingEvents.push({ type: 'fish_dive_whoosh' });
      }
    } else if (f.fishInterceptPhase === 'dive_stoop' && treat.y >= ctx.y - 0.04) {
      f.fishInterceptPhase = 'bank_pursuit';
    }
  }

  // Predictive 3D lead target with subtle organic raptor banking curve while far away
  const leadTime = treat.airborne ? Math.min(0.4, timeToIntercept) : 0;
  let aimX = treat.x + (treat.vx ?? 0) * leadTime;
  const aimY = Math.max(
    area.floorY + 0.16,
    treat.y + (treat.vy ?? 0) * leadTime - 0.5 * 4.0 * leadTime * leadTime - 0.1,
  );
  let aimZ = treat.z + (treat.vz ?? 0) * leadTime;

  if (f.fishInterceptPhase === 'bank_pursuit' && actualDist > 0.72) {
    const hLen = Math.hypot(aimX - ctx.x, aimZ - ctx.z);
    if (hLen > 0.25) {
      // Gentle curved approach arc that tightens smoothly to 0 as ptero locks onto the strike line!
      const curveFactor = Math.min(1, (actualDist - 0.72) / 1.1) * 0.28 * f.fishCurveSign;
      const perpX = -(aimZ - ctx.z) / hLen;
      const perpZ = (aimX - ctx.x) / hLen;
      aimX += perpX * curveFactor;
      aimZ += perpZ * curveFactor;
    }
  }

  SCRATCH_AIM.x = aimX;
  SCRATCH_AIM.y = aimY;
  SCRATCH_AIM.z = aimZ;
  flyToward3D(ctx, area, SCRATCH_AIM, interceptSpeed, dt, false);

  // Expressive situational flight attitude polish (sleek stoop dive pitch, crisp climb, or banked curve)
  const attBlend = 1 - Math.exp(-dt * 10);
  if (f.fishInterceptPhase === 'dive_stoop') {
    const stoopPitch = Math.min(0.54, Math.max(0.24, (ctx.y - aimY) * 0.55));
    ctx.pitch += (stoopPitch - ctx.pitch) * attBlend;
  } else if (f.fishInterceptPhase === 'takeoff_surge') {
    ctx.pitch += (-0.36 - ctx.pitch) * attBlend;
  } else if (f.fishInterceptPhase === 'lunge_snap') {
    // Level out cleanly into dramatic hawk air-brake flare on impact!
    ctx.pitch += (-0.12 - ctx.pitch) * attBlend;
    ctx.roll += (0 - ctx.roll) * attBlend;
  }

  const postDx = treat.x - ctx.x;
  const postDy = treat.y - (ctx.y + 0.14);
  const postDz = treat.z - ctx.z;
  const caught =
    (Math.abs(postDy) <= 0.24 && Math.hypot(postDx, postDy * 1.5, postDz) <= 0.4) ||
    (Math.abs(preDy) <= 0.24 && Math.hypot(preDx, preDy * 1.5, preDz) <= 0.4);
  if (caught) {
    const catchX = treat.x;
    const catchY = treat.y;
    const catchZ = treat.z;
    const caughtTreatId = treat.id;
    ctx.core.activeTreat = null;
    ctx.core.treatWasHeld = false;
    if (ctx.profile.bondV3.charges.feed < 1.0 - 1e-6) {
      emitFullTummyDecline(ctx, 'fish', caughtTreatId);
      f.flyWaypointsLeft = 1;
      f.flyGlideMode = true;
      f.flyGlideTimer = 1.6;
      sampleFlightPointInto(ctx, area, f.flyTarget);
      ctx.state = 'FLY_PATROL';
      ctx.stateTimer = 0;
      return;
    }
    ctx.moods.hunger = Math.max(0.05, ctx.moods.hunger - 0.42);
    ctx.moods.playfulness = Math.min(1, ctx.moods.playfulness + 0.22);
    grantBond(ctx, 20, 'feed', { milestoneTrigger: 'first_signature_triumph' });
    f.fishCatchImpactNonce += 1;
    ctx.pendingEvents.push({
      type: 'air_fish_catch',
      x: catchX,
      y: catchY,
      z: catchZ,
      treatId: caughtTreatId,
      style: f.fishCatchStyle,
    });
    ctx.pendingEvents.push({ type: 'treat_consumed', treat: 'fish', treatId: caughtTreatId });
    ctx.pendingEvents.push({ type: 'chirp', energy: 1.0 });

    // Compute a graceful, player-visible victory pull-out arc staying comfortably inside the room!
    const fwdX = Math.sin(ctx.yaw);
    const fwdZ = Math.cos(ctx.yaw);
    const pad = Math.max(area.margin, 0.42);
    const spanX = Math.max(0.35, area.halfWidth - pad);
    const spanZ = Math.max(0.35, area.halfDepth - pad);
    // Curve gently forward AND back toward room center so ptero stays right in view during the gulp!
    const rawTx = catchX * 0.45 + area.centerX * 0.55 + fwdX * 0.55;
    const rawTz = catchZ * 0.45 + area.centerZ * 0.55 + fwdZ * 0.55;
    f.fishCelebrateTarget.x = Math.max(area.centerX - spanX, Math.min(area.centerX + spanX, rawTx));
    f.fishCelebrateTarget.z = Math.max(area.centerZ - spanZ, Math.min(area.centerZ + spanZ, rawTz));
    // Buoyant pull-up height: rises gracefully out of dives while staying below the Living Room top edge!
    const pullUpBonus = f.fishCatchStyle === 'dive_stoop' ? 0.2 : 0.12;
    f.fishCelebrateTarget.y = Math.max(
      area.floorY + 0.46,
      Math.min(area.floorY + 0.86, catchY + pullUpBonus),
    );
    f.fishCelebrateGulpSent = false;
    f.fishCelebrateRollSent = false;
    f.fishCelebrateRollTimer = -1;
    f.fishCelebrateChirpSent = false;
    ctx.clipNonce += 1;
    ctx.state = 'AIR_FISH_CELEBRATE';
    ctx.stateTimer = 0;
  }
};

export const stepAirFishCelebrate: StateStepFn = (ctx, dt, area, _playerPos, cfg) => {
  const f = ctx.flight;
  const CELEBRATE_DURATION = 1.48;

  // Smoothly curve along the celebratory pull-out trajectory (staying framed & buoyant)
  const cruiseSpeed = cfg.flightSpeedMps * (ctx.stateTimer < 0.45 ? 0.88 : 0.96);
  const reached = flyToward3D(ctx, area, f.fishCelebrateTarget, cruiseSpeed, dt, true);
  if (reached) {
    // Gently drift around room center at viewing altitude for the remaining victory beat
    const pad = Math.max(area.margin, 0.45);
    const spanX = Math.max(0.35, area.halfWidth - pad);
    const spanZ = Math.max(0.35, area.halfDepth - pad);
    f.fishCelebrateTarget.x = Math.max(
      area.centerX - spanX,
      Math.min(area.centerX + spanX, area.centerX + Math.sin(ctx.yaw + f.fishCurveSign * 1.1) * 0.72),
    );
    f.fishCelebrateTarget.z = Math.max(
      area.centerZ - spanZ,
      Math.min(area.centerZ + spanZ, area.centerZ + Math.cos(ctx.yaw + f.fishCurveSign * 1.1) * 0.72),
    );
  }

  // Beat 1 (~0.54s, synced to fish_gulp_soar f13-f17 skyward toss-gulp): pop gulp audio & mouth sparkles!
  if (!f.fishCelebrateGulpSent && ctx.stateTimer >= 0.54) {
    f.fishCelebrateGulpSent = true;
    ctx.pendingEvents.push({ type: 'fish_gulp_toss', x: ctx.x, y: ctx.y + 0.2, z: ctx.z });
  }

  // Beat 2 (~0.72s, synced to fish_gulp_soar f18-f28 wing surge): victory chirp + heroic 360° barrel roll on steep dives!
  if (!f.fishCelebrateChirpSent && ctx.stateTimer >= 0.72) {
    f.fishCelebrateChirpSent = true;
    ctx.pendingEvents.push({ type: 'chirp', energy: 0.96 });
    const diveDrop = f.fishInterceptStartY - ctx.y;
    if (f.fishCatchStyle === 'dive_stoop' && diveDrop >= 0.28) {
      f.fishCelebrateRollTimer = 0;
      if (!f.fishCelebrateRollSent) {
        f.fishCelebrateRollSent = true;
        ctx.pendingEvents.push({ type: 'thermal_barrel_roll' });
      }
    }
  }

  // Silky 0.58s ease-in-out celebratory 360° victory barrel roll after heroic dive catches!
  if (f.fishCelebrateRollTimer >= 0) {
    f.fishCelebrateRollTimer += dt;
    const rollP = Math.min(1, f.fishCelebrateRollTimer / 0.58);
    const smoothRoll = rollP * rollP * (3 - 2 * rollP);
    ctx.roll = smoothRoll * Math.PI * 2 * f.fishCurveSign;
    if (rollP >= 1) {
      f.fishCelebrateRollTimer = -1;
      ctx.roll = 0;
    }
  }

  if (ctx.stateTimer >= CELEBRATE_DURATION) {
    f.fishCelebrateRollTimer = -1;
    f.flyWaypointsLeft = 2;
    f.flyGlideMode = true;
    f.flyGlideTimer = 2.0;
    sampleFlightPointInto(ctx, area, f.flyTarget);
    ctx.state = 'FLY_PATROL';
    ctx.stateTimer = 0;
  }
};
