import { describe, expect, it } from 'vitest';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import {
  KeepsakeToySim,
  WELCOME_GIFT_FADE_SEC,
  WELCOME_GIFT_FLOOR_TTL_SEC,
  XYLO_BAR_COOLDOWN_SEC,
  XYLO_BAR_GLOW_SEC,
  XYLO_IDLE_TTL_SEC,
} from '../../../src/core/sims/keepsakeToySim.ts';

describe('KeepsakeToySim (Lv 8 Floor Mini-Xylophone & Lv 7+ Welcome-Home Gift)', () => {
  it('clamps xylophone inside playArea, enforces 0.14s bar cooldowns + 0.42s glow timers, and auto-clears after 45s idle', () => {
    const area = createDefaultPlaypen(0, 0, 0, 1.5);
    const sim = new KeepsakeToySim();

    sim.placeXylophone(5.0, -5.0, 0.4, area);
    expect(sim.isXylophoneActive()).toBe(true);
    expect(Math.abs(sim.xyloPos.x)).toBeLessThanOrEqual(area.halfWidth);
    expect(Math.abs(sim.xyloPos.z)).toBeLessThanOrEqual(area.halfDepth);

    const stim1 = sim.getXylophoneStimulus();
    const stim2 = sim.getXylophoneStimulus();
    expect(stim1).not.toBeNull();
    expect(stim1).toBe(stim2);

    // Strike bar 2 -> succeeds, sets cooldown & glow, blocks rapid repeat until 0.14s passes
    expect(sim.strikeXylophoneBar(2)).toBe(2);
    expect(sim.xyloBarCooldowns[2]).toBeCloseTo(XYLO_BAR_COOLDOWN_SEC, 4);
    expect(sim.xyloBarGlowTimers[2]).toBeCloseTo(XYLO_BAR_GLOW_SEC, 4);
    expect(sim.strikeXylophoneBar(2)).toBeNull();

    // Out-of-range bar index clamps to [0..5]
    expect(sim.strikeXylophoneBar(99)).toBe(5);
    expect(sim.strikeXylophoneBar(-3)).toBe(0);

    // Step 0.16s -> cooldown cleared, can strike bar 2 again & resets idle timer
    for (let i = 0; i < 4; i++) sim.step(0.04);
    expect(sim.strikeXylophoneBar(2)).toBe(2);
    expect(sim.xyloIdleTimer).toBe(0);

    // Leave idle > 45s -> auto-clears cleanly
    const idleSteps = Math.ceil((XYLO_IDLE_TTL_SEC + 0.5) / 0.05);
    for (let i = 0; i < idleSteps; i++) sim.step(0.05);
    expect(sim.isXylophoneActive()).toBe(false);
    expect(sim.getXylophoneStimulus()).toBeNull();
  });

  it('runs Welcome-Home Gift hidden -> carried -> floor FSM with flying/ground anchor, 14s TTL + 1.2s shrink-fade, and point/ray collection', () => {
    const sim = new KeepsakeToySim();
    expect(sim.welcomeGiftState).toBe('hidden');
    expect(sim.getWelcomeGiftFadeScale()).toBe(0);

    // Flying carrier tracks talon; ground carrier tracks mouth
    sim.showWelcomeGiftCarried('sky_feather', true);
    expect(sim.welcomeGiftState).toBe('carried');
    sim.step(0.05, { x: 1, y: 0.3, z: 1 }, { x: -0.4, y: 1.2, z: -0.5 });
    expect(sim.welcomeGiftPos).toEqual({ x: -0.4, y: 1.2, z: -0.5 });

    sim.showWelcomeGiftCarried('star_pebble', false);
    sim.step(0.05, { x: 0.3, y: 0.25, z: 0.2 }, { x: -0.4, y: 1.2, z: -0.5 });
    expect(sim.welcomeGiftPos).toEqual({ x: 0.3, y: 0.25, z: 0.2 });

    // Drop on floor -> point collect works within 0.24m
    sim.dropWelcomeGiftAt(0.5, 0, -0.6);
    expect(sim.welcomeGiftState).toBe('floor');
    const out = { x: 0, y: 0, z: 0 };
    expect(sim.tryCollectWelcomeGiftPoint(2.0, 0.04, -0.6, out)).toBe(false);
    expect(sim.tryCollectWelcomeGiftPoint(0.55, 0.04, -0.6, out)).toBe(true);
    expect(out.x).toBeCloseTo(0.5, 4);
    expect(sim.welcomeGiftState).toBe('hidden');

    // Drop again -> ray collect works forward within 0.16m and rejects backward rays
    sim.dropWelcomeGiftAt(0.0, 0, -1.0);
    expect(sim.tryCollectWelcomeGiftRay(0, 0.04, 0, 0, 0, 1, out)).toBe(false);
    expect(sim.tryCollectWelcomeGiftRay(0, 0.04, 0, 0, 0, -1, out)).toBe(true);
    expect(out.z).toBeCloseTo(-1.0, 4);
    expect(sim.welcomeGiftState).toBe('hidden');

    // Uncollected floor gift shrinks during final 1.2s and expires after 14.0s
    sim.dropWelcomeGiftAt(0.1, 0, -0.2);
    const fadeStartSteps = Math.floor((WELCOME_GIFT_FLOOR_TTL_SEC - WELCOME_GIFT_FADE_SEC * 0.5) / 0.05);
    for (let i = 0; i < fadeStartSteps; i++) sim.step(0.05);
    expect(sim.welcomeGiftState).toBe('floor');
    expect(sim.getWelcomeGiftFadeScale()).toBeLessThan(0.7);
    expect(sim.getWelcomeGiftFadeScale()).toBeGreaterThan(0.05);

    for (let i = 0; i < 30; i++) sim.step(0.05);
    expect(sim.welcomeGiftState).toBe('hidden');
  });
});
