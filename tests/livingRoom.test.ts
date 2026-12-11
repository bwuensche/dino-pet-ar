import { describe, expect, it } from 'vitest';
import {
  getLivingRoomAtmosphere,
  getNextTimeOfDay,
  LivingRoomController,
  resolveInitialTimeOfDay,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
} from '../src/core/livingRoom.ts';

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
});
