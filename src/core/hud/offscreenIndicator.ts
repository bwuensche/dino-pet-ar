/**
 * Pure TypeScript 3D -> 2D & Quest 3 peripheral off-screen indicator math.
 * Zero Three.js or DOM imports so it stays 100% unit-testable and portable.
 */
import { getThoughtBubbleEmoji } from './kidMenu.ts';
import type { PetMood, ThoughtBubbleKind, ThoughtBubbleSource } from '../domain/petState.ts';
import type { SpeciesId } from '../domain/species.ts';

export interface OffscreenDinoTarget {
  speciesId: SpeciesId;
  worldX: number;
  worldY: number;
  worldZ: number;
  hatched: boolean;
  /** Optional kid-chosen nickname (omitted when null so the bubble stays ultra-clean). */
  nickname: string | null;
  /** Optional tiny activity charm sticker (e.g. '💤', '⚾', '💎', '🪽', '❤️', '🙈'). */
  charmEmoji: string | null;
  /** True when dino currently has an active Golden Desire or Milestone waiting! */
  hasGoldenDesire?: boolean;
  /** True when dino is doing something lively (carrying ball/gem, hopping, soaring). */
  lively: boolean;
  /** Suppress bubble when dino is perched right on hand or screen. */
  suppressed: boolean;
}

export interface OffscreenCharmInfo {
  charmEmoji?: string;
  hasGoldenDesire: boolean;
}

/**
 * Derives a clear zero-text activity/desire charm emoji for off-screen Peek-a-Boo bubbles
 * across both 2D Tablet/Desktop HUD and Quest 3 stereo 3D peripheral bubbles.
 */
export function deriveOffscreenCharm(params: {
  hatched: boolean;
  state: string;
  mood: PetMood;
  carryingBall: boolean;
  carryingTreasure: boolean;
  isFlying: boolean;
  roostLabel: string | null;
  isWallClinging: boolean;
  thoughtBubble: ThoughtBubbleKind | null;
  thoughtBubbleSource: ThoughtBubbleSource | null;
}): OffscreenCharmInfo {
  if (!params.hatched) {
    return { charmEmoji: undefined, hasGoldenDesire: false };
  }
  const hasGoldenDesire =
    params.thoughtBubble !== null &&
    (params.thoughtBubbleSource === 'desire' || params.thoughtBubbleSource === 'milestone');

  if (params.state === 'SLEEPING') {
    return { charmEmoji: '💤', hasGoldenDesire: false };
  }
  if (params.state === 'GIFT_BRING') {
    return { charmEmoji: '🎁', hasGoldenDesire: true };
  }
  if (params.state === 'UNDER_HIDE' || params.state === 'UNDER_PEEK') {
    return { charmEmoji: '🙈', hasGoldenDesire };
  }
  if (params.state === 'TABLE_PEEK') {
    return { charmEmoji: '👀', hasGoldenDesire };
  }
  if (hasGoldenDesire && params.thoughtBubble) {
    return { charmEmoji: getThoughtBubbleEmoji(params.thoughtBubble), hasGoldenDesire: true };
  }
  if (params.carryingBall) {
    return { charmEmoji: '🎾', hasGoldenDesire: false };
  }
  if (params.carryingTreasure) {
    return { charmEmoji: '💎', hasGoldenDesire: false };
  }
  if (params.isFlying || params.roostLabel !== null || params.isWallClinging) {
    return { charmEmoji: '🪽', hasGoldenDesire: false };
  }
  if (params.mood === 'hungry') {
    return { charmEmoji: '🫐', hasGoldenDesire: false };
  }
  if (params.mood === 'affectionate') {
    return { charmEmoji: '❤️', hasGoldenDesire: false };
  }
  return { charmEmoji: undefined, hasGoldenDesire: false };
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface CameraBasis {
  pos: Vec3Like;
  forward: Vec3Like;
  right: Vec3Like;
  up: Vec3Like;
  /** tan(vfov / 2) — equals 1 / projectionMatrix[5]. */
  tanHalfFovY: number;
  /** tan(hfov / 2) — equals 1 / projectionMatrix[0]. */
  tanHalfFovX: number;
}

export interface ViewportSafeInsets {
  width: number;
  height: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface OffscreenIndicatorResult {
  visible: boolean;
  /** Clamped screen X in CSS pixels (0 = left). */
  screenX: number;
  /** Clamped screen Y in CSS pixels (0 = top). */
  screenY: number;
  /** Pointer tail angle in screen space radians (0 = right, +PI/2 = down, -PI/2 = up, PI = left). */
  pointerAngleRad: number;
  /** True when the dino is behind the camera plane (show cute turn-around cue). */
  isBehind: boolean;
  /** World-space distance from camera to dino in meters. */
  distanceMeters: number;
  /** Subtle kid-friendly proximity scale (0.88 far -> 1.08 near). */
  proximityScale: number;
}

export interface BubbleScreenSlot {
  id: string;
  screenX: number;
  screenY: number;
  pointerAngleRad: number;
}

export interface QuestPeripheralResult {
  visible: boolean;
  /** World-space position of the floating 3D peripheral bubble (~0.85m in front of HMD). */
  worldX: number;
  worldY: number;
  worldZ: number;
  /** Pointer angle in the billboard's local XY plane (0 = right, +PI/2 = up, -PI/2 = down). */
  pointerAngleRad: number;
  /** Off-axis angle from HMD forward in radians. */
  offAxisRad: number;
  isBehind: boolean;
  distanceMeters: number;
  /** Unit direction in the billboard's local 2D plane (useful for Playdate angular separation). */
  ringDirX: number;
  ringDirY: number;
}

const SHOW_NDC_X = 0.96;
const SHOW_NDC_Y = 0.94;
const HIDE_NDC_X = 0.86;
const HIDE_NDC_Y = 0.84;

const QUEST_SHOW_RAD = (38 * Math.PI) / 180;
const QUEST_HIDE_RAD = (31 * Math.PI) / 180;
const QUEST_RING_DEPTH_M = 0.86;
const QUEST_RING_TAN_X = Math.tan((22.5 * Math.PI) / 180);
const QUEST_RING_TAN_Y = Math.tan((17.5 * Math.PI) / 180);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function isFiniteVec(v: Vec3Like): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/**
 * Computes whether a world target is off-screen and, if so, where its cute bubble
 * should sit along the HUD safe-area perimeter with a smooth pointer angle.
 *
 * Uses explicit camera-basis dot products so targets behind the camera NEVER suffer
 * from perspective division sign-flip bugs.
 */
export function computeOffscreenIndicator(
  targetWorld: Vec3Like,
  cam: CameraBasis,
  viewport: ViewportSafeInsets,
  prevVisible: boolean,
  fallbackSideSign = 1,
): OffscreenIndicatorResult {
  const cx = viewport.width * 0.5;
  const cy = viewport.height * 0.5;
  const hiddenDefault: OffscreenIndicatorResult = {
    visible: false,
    screenX: cx,
    screenY: cy,
    pointerAngleRad: 0,
    isBehind: false,
    distanceMeters: 0,
    proximityScale: 1,
  };

  if (
    !isFiniteVec(targetWorld) ||
    !isFiniteVec(cam.pos) ||
    !isFiniteVec(cam.forward) ||
    !isFiniteVec(cam.right) ||
    !isFiniteVec(cam.up) ||
    viewport.width <= 1 ||
    viewport.height <= 1 ||
    !Number.isFinite(cam.tanHalfFovX) ||
    !Number.isFinite(cam.tanHalfFovY) ||
    cam.tanHalfFovX <= 1e-4 ||
    cam.tanHalfFovY <= 1e-4
  ) {
    return hiddenDefault;
  }

  const dx = targetWorld.x - cam.pos.x;
  const dy = targetWorld.y - cam.pos.y;
  const dz = targetWorld.z - cam.pos.z;
  const distanceMeters = Math.hypot(dx, dy, dz);

  // Express target relative to camera axes (+localRight right, +localUp up, +localFwd in front)
  const localX = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const localY = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  const localFwd = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;

  const isBehind = localFwd <= 0.05;
  const safeDepth = Math.max(0.08, Math.abs(localFwd));
  const rawNdcX = localX / (safeDepth * cam.tanHalfFovX);
  const rawNdcY = localY / (safeDepth * cam.tanHalfFovY);

  // Hysteresis check so bubbles never flicker near viewport borders
  const limX = prevVisible ? HIDE_NDC_X : SHOW_NDC_X;
  const limY = prevVisible ? HIDE_NDC_Y : SHOW_NDC_Y;
  const onScreen = !isBehind && Math.abs(rawNdcX) <= limX && Math.abs(rawNdcY) <= limY;
  if (onScreen) {
    return {
      ...hiddenDefault,
      distanceMeters,
    };
  }

  // Safe pixel rectangle inside HUD bars & mobile notches
  const minX = Math.min(cx, Math.max(24, viewport.left));
  const maxX = Math.max(cx, Math.min(viewport.width - 24, viewport.width - viewport.right));
  const minY = Math.min(cy, Math.max(24, viewport.top));
  const maxY = Math.max(cy, Math.min(viewport.height - 24, viewport.height - viewport.bottom));
  const safeCx = (minX + maxX) * 0.5;
  const safeCy = (minY + maxY) * 0.5;
  const halfW = Math.max(12, (maxX - minX) * 0.5);
  const halfH = Math.max(12, (maxY - minY) * 0.5);

  // Direction vector in screen-space coordinates (+sx right, +sy down)
  let dirX = rawNdcX;
  let dirY = -rawNdcY;

  if (isBehind) {
    // When behind the camera, project horizontal/vertical offset smoothly to the perimeter.
    // Bias slightly downward if dead-center 180° behind so the bubble never snaps unpredictably.
    const mag = Math.hypot(localX, localY);
    if (mag < 0.04) {
      dirX = fallbackSideSign >= 0 ? 0.82 : -0.82;
      dirY = 0.56;
    } else {
      dirX = localX / cam.tanHalfFovX;
      dirY = -localY / cam.tanHalfFovY;
      // Gently favor left/right edges when behind so kids instinctively turn left or right!
      if (Math.abs(dirX) < 0.25 && Math.abs(dirY) > 0.1) {
        dirX = (localX >= 0 ? 1 : -1) * Math.max(0.45, Math.abs(dirX));
      }
    }
  }

  // Normalize ray to hit the safe rectangle perimeter cleanly
  const absX = Math.abs(dirX);
  const absY = Math.abs(dirY);
  let screenX = safeCx;
  let screenY = safeCy;
  if (absX > 1e-5 || absY > 1e-5) {
    const scaleX = absX > 1e-5 ? halfW / absX : Number.POSITIVE_INFINITY;
    const scaleY = absY > 1e-5 ? halfH / absY : Number.POSITIVE_INFINITY;
    const t = Math.min(scaleX, scaleY);
    screenX = clamp(safeCx + dirX * t, minX, maxX);
    screenY = clamp(safeCy + dirY * t, minY, maxY);
  } else {
    screenX = maxX;
    screenY = safeCy;
  }

  // Softly pull sharp corners inward along a cozy rounded-corner radius
  const cornerR = Math.min(26, halfW * 0.22, halfH * 0.22);
  const innerMinX = minX + cornerR;
  const innerMaxX = maxX - cornerR;
  const innerMinY = minY + cornerR;
  const innerMaxY = maxY - cornerR;
  if (innerMaxX > innerMinX && innerMaxY > innerMinY) {
    const cornerCx = clamp(screenX, innerMinX, innerMaxX);
    const cornerCy = clamp(screenY, innerMinY, innerMaxY);
    const cdx = screenX - cornerCx;
    const cdy = screenY - cornerCy;
    const cDist = Math.hypot(cdx, cdy);
    if (cDist > cornerR) {
      screenX = cornerCx + (cdx / cDist) * cornerR;
      screenY = cornerCy + (cdy / cDist) * cornerR;
    }
  }

  const pointerAngleRad = Math.atan2(dirY, dirX);
  // Proximity breathing: close off-screen (~0.8m) = 1.08x, far (~4.5m+) = 0.88x
  const proximity01 = clamp(1 - (distanceMeters - 0.8) / 3.6, 0, 1);
  const proximityScale = 0.88 + proximity01 * 0.2;

  return {
    visible: true,
    screenX,
    screenY,
    pointerAngleRad,
    isBehind,
    distanceMeters,
    proximityScale,
  };
}

/**
 * Separates overlapping Playdate off-screen bubbles along the screen edge so up to 3
 * dinos remain cleanly visible and individually tappable.
 */
export function separateIndicatorBubbles(
  items: BubbleScreenSlot[],
  minGapPx: number,
  viewport: ViewportSafeInsets,
): void {
  if (items.length <= 1) return;
  const minX = Math.max(24, viewport.left);
  const maxX = Math.max(minX, viewport.width - viewport.right);
  const minY = Math.max(24, viewport.top);
  const maxY = Math.max(minY, viewport.height - viewport.bottom);
  const safeCx = (minX + maxX) * 0.5;
  const safeCy = (minY + maxY) * 0.5;

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const dx = b.screenX - a.screenX;
        const dy = b.screenY - a.screenY;
        const dist = Math.hypot(dx, dy);
        if (dist >= minGapPx) continue;

        const overlap = (minGapPx - dist) * 0.52;
        let nx = 0;
        let ny = 0;
        if (dist > 1e-3) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          // Tangent to the screen edge (perpendicular to radial from center)
          const rx = a.screenX - safeCx;
          const ry = a.screenY - safeCy;
          const rLen = Math.hypot(rx, ry);
          if (rLen > 1e-3) {
            nx = -ry / rLen;
            ny = rx / rLen;
          } else {
            nx = 0;
            ny = 1;
          }
        }

        a.screenX = clamp(a.screenX - nx * overlap, minX, maxX);
        a.screenY = clamp(a.screenY - ny * overlap, minY, maxY);
        b.screenX = clamp(b.screenX + nx * overlap, minX, maxX);
        b.screenY = clamp(b.screenY + ny * overlap, minY, maxY);
      }
    }
  }
}

/**
 * Computes a comfortable head-locked peripheral 3D bubble pose for Meta Quest 3 stereo AR.
 * Only activates when the dino is outside central comfortable gaze (>38°, hides <31°).
 */
export function computeQuestPeripheralBubblePose(
  targetWorld: Vec3Like,
  cam: Pick<CameraBasis, 'pos' | 'forward' | 'right' | 'up'>,
  prevVisible: boolean,
  angularOffsetRad = 0,
): QuestPeripheralResult {
  const hidden: QuestPeripheralResult = {
    visible: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    pointerAngleRad: 0,
    offAxisRad: 0,
    isBehind: false,
    distanceMeters: 0,
    ringDirX: 1,
    ringDirY: 0,
  };

  if (
    !isFiniteVec(targetWorld) ||
    !isFiniteVec(cam.pos) ||
    !isFiniteVec(cam.forward) ||
    !isFiniteVec(cam.right) ||
    !isFiniteVec(cam.up)
  ) {
    return hidden;
  }

  const dx = targetWorld.x - cam.pos.x;
  const dy = targetWorld.y - cam.pos.y;
  const dz = targetWorld.z - cam.pos.z;
  const distanceMeters = Math.hypot(dx, dy, dz);
  if (distanceMeters < 0.05) return hidden;

  const localX = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const localY = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  const localFwd = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;

  const cosAng = clamp(localFwd / distanceMeters, -1, 1);
  const offAxisRad = Math.acos(cosAng);
  const threshold = prevVisible ? QUEST_HIDE_RAD : QUEST_SHOW_RAD;
  if (offAxisRad < threshold) {
    return { ...hidden, offAxisRad, distanceMeters };
  }

  const isBehind = localFwd < 0;
  let planeMag = Math.hypot(localX, localY);
  let rx = 1;
  let ry = 0;
  if (planeMag > 1e-4) {
    rx = localX / planeMag;
    ry = localY / planeMag;
  } else {
    // Directly behind head: place gently to the right-lower peripheral rim
    rx = 0.92;
    ry = -0.39;
    planeMag = 1;
  }

  // Optional Playdate angular spread along the peripheral oval ring
  if (angularOffsetRad !== 0) {
    const c = Math.cos(angularOffsetRad);
    const s = Math.sin(angularOffsetRad);
    const nrx = rx * c - ry * s;
    const nry = rx * s + ry * c;
    rx = nrx;
    ry = nry;
  }

  const offRight = rx * QUEST_RING_DEPTH_M * QUEST_RING_TAN_X;
  const offUp = ry * QUEST_RING_DEPTH_M * QUEST_RING_TAN_Y;

  const worldX = cam.pos.x + cam.forward.x * QUEST_RING_DEPTH_M + cam.right.x * offRight + cam.up.x * offUp;
  const worldY = cam.pos.y + cam.forward.y * QUEST_RING_DEPTH_M + cam.right.y * offRight + cam.up.y * offUp;
  const worldZ = cam.pos.z + cam.forward.z * QUEST_RING_DEPTH_M + cam.right.z * offRight + cam.up.z * offUp;

  return {
    visible: true,
    worldX,
    worldY,
    worldZ,
    pointerAngleRad: Math.atan2(ry, rx),
    offAxisRad,
    isBehind,
    distanceMeters,
    ringDirX: rx,
    ringDirY: ry,
  };
}
