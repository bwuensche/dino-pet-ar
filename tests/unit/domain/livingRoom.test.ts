import { describe, expect, it } from 'vitest';
import {
  BLOCK_TOWER_WORLD_X,
  BLOCK_TOWER_WORLD_Z,
  createBlockTowerHitResult,
  getLivingRoomAtmosphere,
  getNextRecordTrack,
  getNextTimeOfDay,
  getRecordStepNotes,
  isBlockTowerSpotClearOfDino,
  LivingRoomController,
  RECORD_TRACK_META,
  RECORD_TRACK_ORDER,
  resolveInitialTimeOfDay,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
  testDinoStackedBlockTowerHit,
  testSphereStackedBlockTowerHit,
} from '../../../src/core/gameplay/livingRoom.ts';

describe('3D Living Room Time-of-Day & Interactive Easter Eggs (Pure TS)', () => {
  it('resolves initial Time-of-Day from query flags with clean defaults and aliases', () => {
    expect(resolveInitialTimeOfDay('')).toBe('morning');
    expect(resolveInitialTimeOfDay('?winter=1')).toBe('morning');
    expect(resolveInitialTimeOfDay('?timeOfDay=golden')).toBe('golden');
    expect(resolveInitialTimeOfDay('?timeOfDay=sunset')).toBe('golden');
    expect(resolveInitialTimeOfDay('?timeOfDay=cozy_night')).toBe('cozy_night');
    expect(resolveInitialTimeOfDay('?tod=night')).toBe('cozy_night');
    expect(resolveInitialTimeOfDay('?timeOfDay=invalid')).toBe('morning');
  });

  it('cycles Time-of-Day cleanly through Morning -> Golden Hour -> Cozy Night -> Morning', () => {
    expect(ROOM_TIME_OF_DAY_ORDER).toEqual(['morning', 'golden', 'cozy_night']);
    expect(getNextTimeOfDay('morning')).toBe('golden');
    expect(getNextTimeOfDay('golden')).toBe('cozy_night');
    expect(getNextTimeOfDay('cozy_night')).toBe('morning');
    for (const tod of ROOM_TIME_OF_DAY_ORDER) {
      const meta = ROOM_TIME_OF_DAY_META[tod];
      expect(meta.emoji.length).toBeGreaterThan(0);
      expect(meta.toastIconText.length).toBeGreaterThan(0);
      // Little Explorer icon pills must contain zero ASCII letters
      expect(/[a-zA-Z]/.test(meta.toastIconText)).toBe(false);
    }
  });

  it('produces physically valid lighting, sunbeam, and lamp atmospheres across all modes & lamp states', () => {
    const morning = getLivingRoomAtmosphere('morning', true, false);
    const golden = getLivingRoomAtmosphere('golden', true, false);
    const nightOn = getLivingRoomAtmosphere('cozy_night', true, false);
    const nightOff = getLivingRoomAtmosphere('cozy_night', false, false);
    const winterMorning = getLivingRoomAtmosphere('morning', true, true);

    expect(morning.nightFactor).toBe(0);
    expect(nightOn.nightFactor).toBe(1);
    expect(golden.lighting.warmth).toBeGreaterThan(morning.lighting.warmth);
    expect(nightOn.lampPointIntensity).toBeGreaterThan(morning.lampPointIntensity);
    expect(nightOff.lampPointIntensity).toBe(0);
    expect(nightOff.lampGlow).toBe(0);
    expect(winterMorning.fairyGlow).toBeGreaterThan(morning.fairyGlow);

    for (const atmo of [morning, golden, nightOn, nightOff, winterMorning]) {
      const len = Math.hypot(atmo.lighting.dirX, atmo.lighting.dirY, atmo.lighting.dirZ);
      expect(len).toBeCloseTo(1, 3);
      expect(atmo.lighting.dirY).toBeGreaterThan(0.4);
      expect(atmo.lighting.exposure).toBeGreaterThanOrEqual(0.9);
      expect(atmo.lighting.exposure).toBeLessThanOrEqual(1.2);
    }
  });

  it('handles all 7 interactive Easter Egg hotspots with cooldowns, state changes, and smooth timer decay', () => {
    const ctrl = new LivingRoomController('morning');
    expect(ctrl.lampOn).toBe(true);

    // 1. Floor Lamp toggle + cooldown guard
    const lamp1 = ctrl.handleHotspotTap('lamp', 'left', { nowSec: 1.0, winter: false });
    expect(lamp1).toEqual({ type: 'lamp_toggled', lampOn: false, suggestCozySleep: false });
    expect(ctrl.lampClickTimer).toBeGreaterThan(0);
    expect(ctrl.handleHotspotTap('lamp', 'left', { nowSec: 1.1, winter: false })).toBeNull();

    // 2. Window breeze
    const win = ctrl.handleHotspotTap('window', 'left', { nowSec: 2.0, winter: true });
    expect(win).toEqual({ type: 'window_breeze', winter: true });
    expect(ctrl.breezeTimer).toBeGreaterThan(1.5);

    // 3. Potted plant rustle
    const plant = ctrl.handleHotspotTap('plant', 'right', { nowSec: 3.0, winter: false });
    expect(plant).toEqual({ type: 'plant_rustle' });
    expect(ctrl.plantRustleTimer).toBeGreaterThan(0.5);

    // 4. Sofa throw cushions (independent L/R cooldowns!)
    const cushL = ctrl.handleHotspotTap('cushion', 'left', { nowSec: 4.0, winter: false });
    const cushR = ctrl.handleHotspotTap('cushion', 'right', { nowSec: 4.0, winter: false });
    expect(cushL).toEqual({ type: 'cushion_squish', side: 'left' });
    expect(cushR).toEqual({ type: 'cushion_squish', side: 'right' });
    expect(ctrl.pillowBounceTimerL).toBeGreaterThan(0);
    expect(ctrl.pillowBounceTimerR).toBeGreaterThan(0);

    // 5. Framed dino portraits
    const frameL = ctrl.handleHotspotTap('portrait_frame', 'left', { nowSec: 5.0, winter: false });
    expect(frameL).toEqual({ type: 'portrait_sparkle', side: 'left' });
    expect(ctrl.frameSparkleTimerL).toBeGreaterThan(0);

    // 6. Woven toy basket
    const basket = ctrl.handleHotspotTap('toy_basket', 'right', { nowSec: 6.0, winter: false });
    expect(basket).toEqual({ type: 'basket_rustle' });
    expect(ctrl.basketWiggleTimer).toBeGreaterThan(0);

    // 7. Wall clock cycles Time-of-Day and turns lamp on warmly for Golden Hour & Cozy Night
    const clk1 = ctrl.handleHotspotTap('wall_clock', 'right', { nowSec: 7.0, winter: false });
    expect(clk1).toEqual({ type: 'clock_cycle_time', nextTimeOfDay: 'golden' });
    expect(ctrl.lampOn).toBe(true);

    const clk2 = ctrl.handleHotspotTap('wall_clock', 'right', { nowSec: 8.0, winter: false });
    expect(clk2).toEqual({ type: 'clock_cycle_time', nextTimeOfDay: 'cozy_night' });
    expect(ctrl.lampOn).toBe(true);

    // Turning off lamp during Cozy Night gently suggests cozy sleep!
    const nightLampOff = ctrl.handleHotspotTap('lamp', 'left', { nowSec: 9.0, winter: false });
    expect(nightLampOff).toEqual({ type: 'lamp_toggled', lampOn: false, suggestCozySleep: true });

    // Stepping time decays all spring timers cleanly to 0 and blends nightFactor01 -> 1
    for (let i = 0; i < 60; i++) {
      ctrl.step(0.08, false);
    }
    expect(ctrl.breezeTimer).toBe(0);
    expect(ctrl.plantRustleTimer).toBe(0);
    expect(ctrl.pillowBounceTimerL).toBe(0);
    expect(ctrl.clockChimeTimer).toBe(0);
    expect(ctrl.nightFactor01).toBeGreaterThan(0.95);
    expect(ctrl.lampGlow01).toBeLessThan(0.05);
  });

  it('triggers sympathetic pillow bounces on sofa landings and stomp dances', () => {
    const ctrl = new LivingRoomController('morning');
    expect(ctrl.pillowBounceTimerL).toBe(0);
    expect(ctrl.pillowBounceTimerR).toBe(0);
    ctrl.triggerSympatheticPillowBounce();
    expect(ctrl.pillowBounceTimerL).toBeGreaterThan(0.5);
    expect(ctrl.pillowBounceTimerR).toBeGreaterThan(0.5);
  });

  it('cycles Record Player tracks, schedules acoustic beat notes, and resets cleanly on stopRecordPlayer()', () => {
    expect(RECORD_TRACK_ORDER).toEqual(['off', 'sunny_bossa', 'dino_ragtime', 'cozy_lullaby']);
    expect(getNextRecordTrack('off')).toBe('sunny_bossa');
    expect(getNextRecordTrack('cozy_lullaby')).toBe('off');
    for (const id of RECORD_TRACK_ORDER) {
      const meta = RECORD_TRACK_META[id];
      expect(/[a-zA-Z]/.test(meta.toastIconText)).toBe(false);
    }

    const ctrl = new LivingRoomController('morning');
    const t1 = ctrl.handleHotspotTap('record_player', 'left', { nowSec: 1.0, winter: false });
    expect(t1).toEqual({ type: 'record_player_cycled', track: 'sunny_bossa', playing: true, vibe: 'dance' });
    // Cooldown prevents accidental double-tap
    expect(ctrl.handleHotspotTap('record_player', 'left', { nowSec: 1.1, winter: false })).toBeNull();

    // Advancing steps produces real acoustic notes & spins the vinyl disc + pivots tonearm onto groove
    const firstNotes = ctrl.advanceRecordPlayerStep(0.05, false);
    expect(firstNotes && firstNotes.length).toBeGreaterThan(0);
    const winterStep0 = getRecordStepNotes('sunny_bossa', 0, true);
    const summerStep0 = getRecordStepNotes('sunny_bossa', 0, false);
    expect(winterStep0.length).toBe(summerStep0.length + 1);

    for (let i = 0; i < 20; i++) ctrl.step(0.05, false);
    expect(ctrl.recordArm01).toBeGreaterThan(0.8);
    expect(ctrl.recordDiscAngle).toBeGreaterThan(0);

    const t2 = ctrl.handleHotspotTap('record_player', 'left', { nowSec: 2.0, winter: false });
    expect(t2).toEqual({ type: 'record_player_cycled', track: 'dino_ragtime', playing: true, vibe: 'dance' });
    const t3 = ctrl.handleHotspotTap('record_player', 'left', { nowSec: 3.0, winter: false });
    expect(t3).toEqual({
      type: 'record_player_cycled',
      track: 'cozy_lullaby',
      playing: true,
      vibe: 'lullaby',
    });

    ctrl.stopRecordPlayer();
    expect(ctrl.recordTrack).toBe('off');
    expect(ctrl.advanceRecordPlayerStep(0.05, false)).toBeNull();
  });

  it('handles Starlight Globe, Sunlit Window Bench, Cuckoo Birdie, Kid-Art Corkboard, and Floor Pouf hotspots', () => {
    const ctrl = new LivingRoomController('morning');

    // Starlight Projector Globe toggles on/off and smoothly ramps glow + continuous rotation
    const globeOn = ctrl.handleHotspotTap('star_globe', 'right', { nowSec: 1.0, winter: false });
    expect(globeOn).toEqual({ type: 'star_globe_toggled', projectorOn: true });
    for (let i = 0; i < 30; i++) ctrl.step(0.05, false);
    expect(ctrl.starProjectorGlow01).toBeGreaterThan(0.9);
    expect(ctrl.starGlobeAngle).toBeGreaterThan(0);

    const globeOff = ctrl.handleHotspotTap('star_globe', 'right', { nowSec: 2.0, winter: false });
    expect(globeOff).toEqual({ type: 'star_globe_toggled', projectorOn: false });

    // Cuckoo Clock pops out the carved wooden birdie alongside cycling Time-of-Day
    const clk = ctrl.handleHotspotTap('wall_clock', 'right', { nowSec: 3.0, winter: false });
    expect(clk).toEqual({ type: 'clock_cycle_time', nextTimeOfDay: 'golden' });
    expect(ctrl.clockBirdieTimer).toBeGreaterThan(2.0);

    // Sunlit Window Bench, Kid-Art Corkboard & Knitted Floor Pouf hotspots
    expect(ctrl.handleHotspotTap('window_bench', 'left', { nowSec: 4.0, winter: false })).toEqual({
      type: 'window_bench_hop',
    });
    expect(ctrl.windowBenchBounceTimer).toBeGreaterThan(0.5);

    expect(ctrl.handleHotspotTap('corkboard', 'right', { nowSec: 5.0, winter: false })).toEqual({
      type: 'corkboard_chime',
    });
    expect(ctrl.corkboardWiggleTimer).toBeGreaterThan(0.5);

    expect(ctrl.handleHotspotTap('floor_pouf', 'left', { nowSec: 6.0, winter: false })).toEqual({
      type: 'floor_pouf_squish',
    });
    expect(ctrl.floorPoufSquishTimer).toBeGreaterThan(0.5);
  });

  it('handles Storybook Floor Mirror, Knock-Down Wooden Block Tower (tap & 26s auto-restack), Wind Mobile & autonomous DJ', () => {
    const ctrl = new LivingRoomController('morning');

    // Mirror shimmer
    expect(ctrl.handleHotspotTap('floor_mirror', 'right', { nowSec: 1.0, winter: false })).toEqual({
      type: 'mirror_shimmer',
    });
    expect(ctrl.mirrorShimmerTimer).toBeGreaterThan(1.0);

    // Block tower: stacked -> wobble invite -> manual knock -> multi-bounce physics -> tap restack -> stacked
    expect(ctrl.blockTowerState).toBe('stacked');
    expect(
      ctrl.handleHotspotTap('block_tower', 'left', { nowSec: 1.5, winter: false, inviteDinoToTopple: true }),
    ).toEqual({
      type: 'blocks_wobble_invite',
    });
    expect(ctrl.blockTowerState).toBe('stacked');
    expect(ctrl.blockWobbleTimer).toBeGreaterThan(0.5);

    expect(ctrl.handleHotspotTap('block_tower', 'left', { nowSec: 2.0, winter: false })).toEqual({
      type: 'blocks_knocked',
    });
    expect(ctrl.blockTowerState).toBe('tumbled');
    // Step ballistic physics: crown block pops UP first, bounces, and all 4 settle neatly inside rug bounds!
    let crownPeakedUp = false;
    for (let i = 0; i < 40; i++) {
      ctrl.step(0.05, false);
      if (ctrl.blockScatter[3].dy > 0.04) crownPeakedUp = true;
    }
    expect(crownPeakedUp).toBe(true);
    for (let i = 0; i < 4; i++) {
      const b = ctrl.blockScatter[i];
      expect(b.settled).toBe(true);
      expect(b.dx).toBeGreaterThanOrEqual(-0.37);
      expect(b.dx).toBeLessThanOrEqual(0.49);
      expect(b.dz).toBeGreaterThanOrEqual(-0.45);
      expect(b.dz).toBeLessThanOrEqual(0.53);
    }

    expect(ctrl.handleHotspotTap('block_tower', 'left', { nowSec: 3.0, winter: false })).toEqual({
      type: 'blocks_restacked',
    });
    expect(ctrl.blockTowerState).toBe('restacking');
    // Late restacking (>= 0.42s) allows immediate dino bash without race-condition drop!
    for (let i = 0; i < 10; i++) ctrl.step(0.05, false);
    expect(ctrl.knockDownBlocks(-0.4, 0.2)).toBe(true);
    expect(ctrl.blockTowerState).toBe('tumbled');
    expect(ctrl.restackBlocks()).toBe(true);
    for (let i = 0; i < 20; i++) ctrl.step(0.05, false);
    expect(ctrl.blockTowerState).toBe('stacked');

    // Autonomous knock + 26s auto-tidy restack
    expect(ctrl.knockDownBlocks(1, 0)).toBe(true);
    expect(ctrl.knockDownBlocks(1, 0)).toBe(false); // already tumbled
    for (let i = 0; i < 264; i++) ctrl.step(0.1, false);
    expect(ctrl.blockTowerState).toBe('restacking');
    for (let i = 0; i < 12; i++) ctrl.step(0.1, false);
    expect(ctrl.blockTowerState).toBe('stacked');

    // Hanging wind-chime mobile spins and smoothly damps
    expect(ctrl.handleHotspotTap('wind_mobile', 'left', { nowSec: 4.0, winter: false })).toEqual({
      type: 'mobile_spun',
    });
    const startVel = ctrl.mobileSpinVel;
    expect(startVel).toBeGreaterThan(2.5);
    for (let i = 0; i < 40; i++) ctrl.step(0.05, false);
    expect(ctrl.mobileSpinVel).toBeLessThan(startVel);
    expect(ctrl.mobileSpinAngle).toBeGreaterThan(0);

    // Autonomous Record Player starts a cozy track when off, never overrides an active track
    const started = ctrl.startAutonomousRecordTrack(false);
    expect(started).toBe('sunny_bossa');
    expect(ctrl.startAutonomousRecordTrack(true)).toBeNull();
  });

  it('breaks the stacked block tower on dino/toy contact, kicks tumbled blocks, and delays auto-restack when occupied', () => {
    const ctrl = new LivingRoomController('morning');
    const hit = createBlockTowerHitResult();

    // 1. High-flying pterodactyl clears the 0.48 m tower overhead without breaking it
    expect(
      testDinoStackedBlockTowerHit(
        'ptero_mini',
        BLOCK_TOWER_WORLD_X,
        1.2,
        BLOCK_TOWER_WORLD_Z,
        0,
        1.0,
        true,
        0,
        hit,
      ),
    ).toBe(false);

    // 2. Grounded dino walking into the tower hits and breaks it in the travel direction
    expect(
      testDinoStackedBlockTowerHit(
        'rex_baby',
        BLOCK_TOWER_WORLD_X - 0.16,
        0,
        BLOCK_TOWER_WORLD_Z,
        Math.PI * 0.5,
        1.0,
        false,
        0,
        hit,
      ),
    ).toBe(true);
    expect(hit.dirX).toBeGreaterThan(0.5);
    expect(ctrl.knockDownBlocks(hit.dirX, hit.dirZ)).toBe(true);
    expect(ctrl.blockTowerState).toBe('tumbled');

    // Step until all 4 tumbled blocks settle on the rug
    for (let i = 0; i < 45; i++) ctrl.step(0.05, false, true);
    expect(ctrl.blockScatter.every((b) => b.settled)).toBe(true);

    // 3. Walking dino steps onto a settled block and kicks it out of the way (with audio cooldown)
    const b0 = ctrl.blockScatter[0];
    const origDx = b0.dx;
    const origDz = b0.dz;
    const kickedWithAudio = ctrl.nudgeTumbledBlocks(
      'trike_baby',
      BLOCK_TOWER_WORLD_X + origDx - 0.08,
      0,
      BLOCK_TOWER_WORLD_Z + origDz,
      Math.PI * 0.5,
      1.0,
      false,
      0,
    );
    expect(kickedWithAudio).toBe(true);
    expect(b0.settled).toBe(false);
    expect(Math.hypot(b0.vx, b0.vz)).toBeGreaterThan(0.4);
    for (let i = 0; i < 30; i++) ctrl.step(0.05, false, true);
    expect(Math.hypot(b0.dx - origDx, b0.dz - origDz)).toBeGreaterThan(0.02);

    // 4. Auto-restack waits cleanly while a dino occupies the tower spot, then restacks once clear
    expect(
      isBlockTowerSpotClearOfDino('rex_baby', BLOCK_TOWER_WORLD_X, 0, BLOCK_TOWER_WORLD_Z, 1.0, false, 0),
    ).toBe(false);
    expect(isBlockTowerSpotClearOfDino('rex_baby', 0.2, 0, 0.2, 1.0, false, 0)).toBe(true);
    for (let i = 0; i < 270; i++) ctrl.step(0.1, false, false);
    expect(ctrl.blockTowerState).toBe('tumbled');
    ctrl.step(0.05, false, true);
    expect(ctrl.blockTowerState).toBe('restacking');
    for (let i = 0; i < 20; i++) ctrl.step(0.05, false, true);
    expect(ctrl.blockTowerState).toBe('stacked');

    // 5. Moving thrown ball/melon knocks the stacked tower; stationary ball does not
    expect(
      testSphereStackedBlockTowerHit(
        BLOCK_TOWER_WORLD_X - 0.06,
        0.1,
        BLOCK_TOWER_WORLD_Z,
        0.05,
        0,
        0.053,
        0,
        hit,
      ),
    ).toBe(false);
    expect(
      testSphereStackedBlockTowerHit(
        BLOCK_TOWER_WORLD_X - 0.06,
        0.1,
        BLOCK_TOWER_WORLD_Z,
        1.8,
        0.2,
        0.053,
        0,
        hit,
      ),
    ).toBe(true);
    expect(hit.dirX).toBeGreaterThan(0.9);
  });
});
