import { clampLightDirection, type EstimatedRoomLighting } from './lightEstimation.ts';

/**
 * Pure TypeScript 3D Living Room Time-of-Day & Interactive Easter Eggs Controller.
 * Zero Three.js or DOM imports so it stays 100% Vitest-testable and Godot-portable.
 */

export type RoomTimeOfDay = 'morning' | 'golden' | 'cozy_night';

export const ROOM_TIME_OF_DAY_ORDER: readonly RoomTimeOfDay[] = ['morning', 'golden', 'cozy_night'] as const;

/**
 * Fixed world-space bounds & orthographic shadow frustum for the 3D Living Room diorama (`living_room.glb`).
 * Covers all 8 corners of `[-2.38, +2.38] × [0.00, 2.45] × [-2.38, +2.38]` across every Time-of-Day sun
 * angle so moving dinos never shift/resize the shadow map or clip frustum edges across the static walls.
 */
export const LIVING_ROOM_SHADOW_BOUNDS = {
  minX: -2.38,
  maxX: 2.38,
  minY: 0.0,
  maxY: 2.45,
  minZ: -2.38,
  maxZ: 2.38,
  centerX: 0.0,
  centerY: 1.2,
  centerZ: 0.0,
  halfExtent: 3.35,
} as const;

export interface RoomTimeOfDayMeta {
  id: RoomTimeOfDay;
  emoji: string;
  label: string;
  toastText: string;
  toastIconText: string;
}

export const ROOM_TIME_OF_DAY_META: Record<RoomTimeOfDay, RoomTimeOfDayMeta> = {
  morning: {
    id: 'morning',
    emoji: '☀️',
    label: 'Morning Sun',
    toastText: '☀️ Sunny Morning in the living room!',
    toastIconText: '☀️ 🏠',
  },
  golden: {
    id: 'golden',
    emoji: '🌅',
    label: 'Golden Hour',
    toastText: '🌅 Warm Golden Hour sunset glow!',
    toastIconText: '🌅 🏠',
  },
  cozy_night: {
    id: 'cozy_night',
    emoji: '🌙',
    label: 'Cozy Night',
    toastText: '🌙 Starry Cozy Night — tap the lamp or nest!',
    toastIconText: '🌙 ✨ 🏠',
  },
};

export interface LivingRoomAtmosphere {
  timeOfDay: RoomTimeOfDay;
  lighting: EstimatedRoomLighting;
  /** Backdrop color outside the cutaway diorama shell (0xRRGGBB). */
  bgColorHex: number;
  /** PMREM room reflection strength multiplier. */
  envIntensity: number;
  /** Window sky zenith color (0xRRGGBB). */
  skyTopHex: number;
  /** Window sky horizon glow color (0xRRGGBB). */
  skyHorizonHex: number;
  /** Window distant meadow/hills silhouette tint (0xRRGGBB). */
  skyHillsHex: number;
  /** Sun or crescent moon disc color (0xRRGGBB). */
  celestialHex: number;
  /** Vertical normalized height [0..1] of the sun/moon in the window pane. */
  celestialElevation: number;
  /** 0 = sun, 1 = crescent moon & twinkling stars. */
  nightFactor: number;
  /** Volumetric window sunbeam/moonbeam intensity [0..1]. */
  sunbeamOpacity: number;
  /** Volumetric sunbeam tint (0xRRGGBB). */
  sunbeamHex: number;
  /** Warm floor-lamp & fairy-light glow factor [0..1]. */
  lampGlow: number;
  /** Fairy string-light twinkle intensity [0..1]. */
  fairyGlow: number;
  /** Floating sunlit dust-mote visibility [0..1]. */
  dustOpacity: number;
  /** Warmth of the floor lamp point light (intensity in Three.js units). */
  lampPointIntensity: number;
}

export type LivingRoomHotspotKind =
  | 'lamp'
  | 'window'
  | 'plant'
  | 'cushion'
  | 'portrait_frame'
  | 'toy_basket'
  | 'wall_clock';

export interface LivingRoomTapContext {
  nowSec: number;
  winter: boolean;
}

export type LivingRoomInteractionOutcome =
  | { type: 'lamp_toggled'; lampOn: boolean; suggestCozySleep: boolean }
  | { type: 'window_breeze'; winter: boolean }
  | { type: 'plant_rustle' }
  | { type: 'cushion_squish'; side: 'left' | 'right' }
  | { type: 'portrait_sparkle'; side: 'left' | 'right' }
  | { type: 'basket_rustle' }
  | { type: 'clock_cycle_time'; nextTimeOfDay: RoomTimeOfDay };

/**
 * Resolves the initial 3D Living Room Time-of-Day, honoring `?timeOfDay=morning|golden|cozy_night`
 * (or short aliases `sunset` / `night`) for deterministic QA & previews, defaulting to `'morning'`.
 */
export function resolveInitialTimeOfDay(search = ''): RoomTimeOfDay {
  if (search) {
    const cleaned = search.startsWith('?') ? search.slice(1) : search;
    for (const pair of cleaned.split('&')) {
      const [rawK, rawV = ''] = pair.split('=');
      if (rawK === 'timeOfDay' || rawK === 'tod') {
        const v = decodeURIComponent(rawV).trim().toLowerCase();
        if (v === 'morning' || v === 'day' || v === 'sun') return 'morning';
        if (v === 'golden' || v === 'sunset' || v === 'evening') return 'golden';
        if (v === 'cozy_night' || v === 'night' || v === 'moon') return 'cozy_night';
      }
    }
  }
  return 'morning';
}

export function getNextTimeOfDay(current: RoomTimeOfDay): RoomTimeOfDay {
  const idx = ROOM_TIME_OF_DAY_ORDER.indexOf(current);
  return ROOM_TIME_OF_DAY_ORDER[(idx + 1) % ROOM_TIME_OF_DAY_ORDER.length];
}

/**
 * Computes physically harmonized directional shadows, skylight, sunbeams, and cozy lamp warmth
 * for the 3D Living Room across Morning, Golden Hour, and Cozy Night (with Winter adjustments).
 */
export function getLivingRoomAtmosphere(
  timeOfDay: RoomTimeOfDay,
  lampOn: boolean,
  winter: boolean,
): LivingRoomAtmosphere {
  if (timeOfDay === 'golden') {
    const dir = clampLightDirection(-0.82, 0.56, 0.24);
    const lampBoost = lampOn ? 1.0 : 0.0;
    return {
      timeOfDay,
      lighting: {
        source: 'default_mock_room',
        dirX: dir.x,
        dirY: dir.y,
        dirZ: dir.z,
        keyHex: 0xffc88a,
        keyIntensity: 1.72 + lampBoost * 0.08,
        hemiSkyHex: 0xffe0c4,
        hemiGroundHex: 0x7b5d4e,
        hemiIntensity: 0.78 + lampBoost * 0.08,
        exposure: 1.06,
        warmth: 0.68,
        shadowStrength: 0.42,
        shadowSoftness: 2.8,
        shadowTintHex: 0x261a2e,
        directness: 0.74,
      },
      bgColorHex: 0xd9c2b2,
      envIntensity: 0.44,
      skyTopHex: 0x7b8ec4,
      skyHorizonHex: 0xffb372,
      skyHillsHex: winter ? 0x9aa4be : 0x5c7560,
      celestialHex: 0xffdf96,
      celestialElevation: 0.34,
      nightFactor: 0.0,
      sunbeamOpacity: 0.13,
      sunbeamHex: 0xffc670,
      lampGlow: lampOn ? 0.82 : 0.0,
      fairyGlow: lampOn ? (winter ? 0.9 : 0.68) : winter ? 0.35 : 0.12,
      dustOpacity: 0.54,
      lampPointIntensity: lampOn ? 1.55 : 0.0,
    };
  }

  if (timeOfDay === 'cozy_night') {
    const dir = clampLightDirection(-0.68, 0.66, 0.34);
    return {
      timeOfDay,
      lighting: {
        source: 'default_mock_room',
        dirX: dir.x,
        dirY: dir.y,
        dirZ: dir.z,
        keyHex: lampOn ? 0xc4d4ff : 0x99b8f8,
        keyIntensity: lampOn ? 0.68 : 0.52,
        hemiSkyHex: lampOn ? 0x5c6ea4 : 0x3b4e82,
        hemiGroundHex: lampOn ? 0x6b4b32 : 0x262e46,
        hemiIntensity: lampOn ? 0.58 : 0.44,
        exposure: lampOn ? 1.0 : 0.93,
        warmth: lampOn ? 0.25 : -0.58,
        shadowStrength: 0.3,
        shadowSoftness: 3.6,
        shadowTintHex: 0x0b1024,
        directness: 0.44,
      },
      bgColorHex: 0x161d32,
      envIntensity: lampOn ? 0.24 : 0.18,
      skyTopHex: 0x0d152e,
      skyHorizonHex: 0x273c6a,
      skyHillsHex: winter ? 0x3f506e : 0x192738,
      celestialHex: 0xfff6d6,
      celestialElevation: 0.72,
      nightFactor: 1.0,
      sunbeamOpacity: 0.065,
      sunbeamHex: 0xa8caff,
      lampGlow: lampOn ? 1.0 : 0.0,
      fairyGlow: lampOn ? 1.0 : winter ? 0.55 : 0.35,
      dustOpacity: lampOn ? 0.36 : 0.2,
      lampPointIntensity: lampOn ? 2.85 : 0.0,
    };
  }

  // Default: 'morning' — bright, airy Pixar storybook sunlight pouring through the left window!
  const dir = clampLightDirection(-0.72, 0.63, 0.29);
  return {
    timeOfDay: 'morning',
    lighting: {
      source: 'default_mock_room',
      dirX: dir.x,
      dirY: dir.y,
      dirZ: dir.z,
      keyHex: winter ? 0xf6f6ff : 0xfff4df,
      keyIntensity: 1.85,
      hemiSkyHex: winter ? 0xf0f6ff : 0xfffaf0,
      hemiGroundHex: 0x8d8274,
      hemiIntensity: 0.88,
      exposure: 1.08,
      warmth: winter ? -0.04 : 0.16,
      shadowStrength: 0.42,
      shadowSoftness: 2.3,
      shadowTintHex: 0x161c2a,
      directness: 0.68,
    },
    bgColorHex: winter ? 0xd2e1eb : 0xdbe8e6,
    envIntensity: 0.5,
    skyTopHex: winter ? 0x7cb2dc : 0x6cb8eb,
    skyHorizonHex: winter ? 0xe4f0f8 : 0xeaf6fb,
    skyHillsHex: winter ? 0xc8d9e8 : 0x7eb078,
    celestialHex: 0xfff9dd,
    celestialElevation: 0.68,
    nightFactor: 0.0,
    sunbeamOpacity: winter ? 0.08 : 0.1,
    sunbeamHex: winter ? 0xedf6ff : 0xfff2c8,
    lampGlow: lampOn ? 0.22 : 0.0,
    fairyGlow: winter ? 0.48 : 0.0,
    dustOpacity: 0.42,
    lampPointIntensity: lampOn ? 0.35 : 0.0,
  };
}

/**
 * Zero-GC pure-TS state machine for 3D Living Room Time-of-Day & tactile Easter Egg animations.
 */
export class LivingRoomController {
  public timeOfDay: RoomTimeOfDay;
  public lampOn = true;

  // Interactive spring animation timers (seconds remaining, >= 0)
  public lampClickTimer = 0;
  public breezeTimer = 0;
  public plantRustleTimer = 0;
  public pillowBounceTimerL = 0;
  public pillowBounceTimerR = 0;
  public frameSparkleTimerL = 0;
  public frameSparkleTimerR = 0;
  public basketWiggleTimer = 0;
  public clockChimeTimer = 0;

  // Smooth visual blend scalars
  public lampGlow01 = 0.22;
  public nightFactor01 = 0;

  private readonly lastTriggerSec: Record<string, number> = {};

  constructor(initialTimeOfDay: RoomTimeOfDay = 'morning') {
    this.timeOfDay = initialTimeOfDay;
    this.nightFactor01 = initialTimeOfDay === 'cozy_night' ? 1 : 0;
    this.lampGlow01 = initialTimeOfDay === 'cozy_night' ? 1 : initialTimeOfDay === 'golden' ? 0.78 : 0.22;
  }

  public setTimeOfDay(next: RoomTimeOfDay): void {
    this.timeOfDay = next;
    // Automatically welcome Cozy Night & Golden Hour with the warm corner lamp turned on!
    if (next === 'cozy_night' || next === 'golden') {
      this.lampOn = true;
    }
    this.clockChimeTimer = Math.max(this.clockChimeTimer, 0.7);
  }

  public cycleTimeOfDay(): RoomTimeOfDay {
    const next = getNextTimeOfDay(this.timeOfDay);
    this.setTimeOfDay(next);
    return next;
  }

  /** Called automatically when a dino hops onto the sofa or Brachio does a Stomp Dance! */
  public triggerSympatheticPillowBounce(): void {
    this.pillowBounceTimerL = Math.max(this.pillowBounceTimerL, 0.72);
    this.pillowBounceTimerR = Math.max(this.pillowBounceTimerR, 0.65);
  }

  public handleHotspotTap(
    kind: LivingRoomHotspotKind,
    variant: 'left' | 'right' = 'left',
    ctx: LivingRoomTapContext,
  ): LivingRoomInteractionOutcome | null {
    const now = ctx.nowSec;
    switch (kind) {
      case 'lamp': {
        if (!this.consumeCooldown('lamp', now, 0.38)) return null;
        this.lampOn = !this.lampOn;
        this.lampClickTimer = 0.65;
        return {
          type: 'lamp_toggled',
          lampOn: this.lampOn,
          suggestCozySleep: !this.lampOn && this.timeOfDay === 'cozy_night',
        };
      }
      case 'window': {
        if (!this.consumeCooldown('window', now, 0.75)) return null;
        this.breezeTimer = 2.4;
        return { type: 'window_breeze', winter: ctx.winter };
      }
      case 'plant': {
        if (!this.consumeCooldown('plant', now, 0.55)) return null;
        this.plantRustleTimer = 1.15;
        return { type: 'plant_rustle' };
      }
      case 'cushion': {
        const key = `cushion_${variant}`;
        if (!this.consumeCooldown(key, now, 0.45)) return null;
        if (variant === 'left') {
          this.pillowBounceTimerL = 0.8;
        } else {
          this.pillowBounceTimerR = 0.8;
        }
        return { type: 'cushion_squish', side: variant };
      }
      case 'portrait_frame': {
        const key = `frame_${variant}`;
        if (!this.consumeCooldown(key, now, 0.55)) return null;
        if (variant === 'left') {
          this.frameSparkleTimerL = 0.95;
        } else {
          this.frameSparkleTimerR = 0.95;
        }
        return { type: 'portrait_sparkle', side: variant };
      }
      case 'toy_basket': {
        if (!this.consumeCooldown('toy_basket', now, 0.55)) return null;
        this.basketWiggleTimer = 0.85;
        return { type: 'basket_rustle' };
      }
      case 'wall_clock': {
        if (!this.consumeCooldown('wall_clock', now, 0.55)) return null;
        const nextTimeOfDay = this.cycleTimeOfDay();
        this.clockChimeTimer = 0.95;
        return { type: 'clock_cycle_time', nextTimeOfDay };
      }
    }
    return null;
  }

  public step(dt: number, winter: boolean): void {
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    if (this.lampClickTimer > 0) this.lampClickTimer = Math.max(0, this.lampClickTimer - safeDt);
    if (this.breezeTimer > 0) this.breezeTimer = Math.max(0, this.breezeTimer - safeDt);
    if (this.plantRustleTimer > 0) this.plantRustleTimer = Math.max(0, this.plantRustleTimer - safeDt);
    if (this.pillowBounceTimerL > 0) this.pillowBounceTimerL = Math.max(0, this.pillowBounceTimerL - safeDt);
    if (this.pillowBounceTimerR > 0) this.pillowBounceTimerR = Math.max(0, this.pillowBounceTimerR - safeDt);
    if (this.frameSparkleTimerL > 0) this.frameSparkleTimerL = Math.max(0, this.frameSparkleTimerL - safeDt);
    if (this.frameSparkleTimerR > 0) this.frameSparkleTimerR = Math.max(0, this.frameSparkleTimerR - safeDt);
    if (this.basketWiggleTimer > 0) this.basketWiggleTimer = Math.max(0, this.basketWiggleTimer - safeDt);
    if (this.clockChimeTimer > 0) this.clockChimeTimer = Math.max(0, this.clockChimeTimer - safeDt);

    const targetAtmo = getLivingRoomAtmosphere(this.timeOfDay, this.lampOn, winter);
    const blend = 1 - Math.exp(-safeDt * 4.5);
    this.lampGlow01 += (targetAtmo.lampGlow - this.lampGlow01) * blend;
    this.nightFactor01 += (targetAtmo.nightFactor - this.nightFactor01) * blend;
  }

  private consumeCooldown(key: string, nowSec: number, cooldownSec: number): boolean {
    const prev = this.lastTriggerSec[key] ?? -999;
    if (nowSec - prev < cooldownSec) return false;
    this.lastTriggerSec[key] = nowSec;
    return true;
  }
}
