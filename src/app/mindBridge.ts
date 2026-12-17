/**
 * Zero-GC App Bridge for the Autonomous Dino Mind (`src/app/mindBridge.ts`).
 *
 * Populates `MindEnvironmentSnapshot` from live scene, nest, and idle-toy state each tick,
 * and translates `mind_beat_fx` / `mind_prop_poke` brain events into particles, audio,
 * and gentle playful prop interactions without adding LOC to `playroomLoop.ts` or `brainEventRouter.ts`.
 */

import type * as THREE from 'three';
import type { BrainEvent } from '../core/brain/petBrain.ts';
import { createEmptyContactSignal } from '../core/domain/dinoBody.ts';
import { getPetScale } from '../core/domain/petState.ts';
import type { PlaydateEvent } from '../core/gameplay/playdateDirector.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import {
  BLOCK_TOWER_WORLD_X,
  BLOCK_TOWER_WORLD_Z,
  createBlockTowerHitResult,
  isBlockTowerSpotClearOfDino,
  testDinoStackedBlockTowerHit,
  testSphereStackedBlockTowerHit,
} from '../core/gameplay/livingRoom.ts';
import { TOADSTOOL_NOTE_FREQS_HZ } from '../core/gameplay/nestInteractions.ts';
import type { MindEnvironmentSnapshot } from '../core/mind/types.ts';
import { BOWLING_MELON_RADIUS, FETCH_BALL_RADIUS } from '../core/sims/toyPhysics.ts';
import { handleMindPickBasketToy } from './toyBasketBridge.ts';
import type {
  BandJamPort,
  CompanionPoolPort,
  LivingRoomPort,
  PlayroomActionsPort,
  SessionPort,
  WorldSubsystemsPort,
} from './playroomRuntime.ts';

const MIND_SPARKLE_COLORS: readonly number[] = [0xffe066, 0x7ef2e6, 0xffffff];
const MIRROR_SPARKLE_COLORS: readonly number[] = [0xfff5cc, 0xa5e8ff, 0xffffff];
const BLOCK_SPARKLE_COLORS: readonly number[] = [0xf59e0b, 0x62d9cb, 0xff8577];
const MOBILE_SPARKLE_COLORS: readonly number[] = [0xffe066, 0x8be9fd, 0xff9a8b, 0xffffff];
const BASKET_SPARKLE_COLORS: readonly number[] = [0x62d9cb, 0xf59e0b, 0xff8577];
const PLANT_SPARKLE_COLORS: readonly number[] = [0x74c67a, 0xb7e48a, 0xffe066];
let toadstoolPokeSeq = 0;

export interface MindEnvSourceHost {
  readonly world: Pick<WorldSubsystemsPort, 'roomWorld' | 'toySims' | 'nestPos'>;
  readonly livingRoom: LivingRoomPort;
  readonly session: Pick<SessionPort, 'is3DLivingRoomVisible'>;
}

/**
 * Fills a pre-allocated `MindEnvironmentSnapshot` in-place (zero allocations per frame).
 */
export function populateMindEnvForFrame(
  out: MindEnvironmentSnapshot,
  host: MindEnvSourceHost,
  bondLevel: number,
): MindEnvironmentSnapshot {
  const tod = host.livingRoom.livingRoomController.timeOfDay;
  out.timeOfDay = tod === 'cozy_night' ? 'night' : tod === 'golden' ? 'sunset' : 'morning';

  // Desktop / Touch 3D Living Room sunlit window floor patch & interactive room props
  const floorY = host.world.roomWorld.playArea.floorY;
  const lrVisible = host.session.is3DLivingRoomVisible();
  const lrCtrl = host.livingRoom.livingRoomController;
  out.livingRoomVisible = lrVisible;
  out.livingRoomBlocksStacked = lrVisible && lrCtrl.blockTowerState === 'stacked';
  out.livingRoomRecordPlaying = lrVisible && lrCtrl.recordTrack !== 'off';
  out.livingRoomStarGlobeOn = lrVisible && lrCtrl.starProjectorOn;

  // Portable Toy Basket (active in BOTH 3D Living Room AND AR / Photo Playroom!)
  const basket = host.world.toySims.basket;
  out.toyBasketPlaced = basket ? basket.placed && basket.placementMode !== 'hidden' : false;
  out.toyBasketX = basket?.basketX ?? 0;
  out.toyBasketY = basket?.basketY ?? 0;
  out.toyBasketZ = basket?.basketZ ?? 0;
  out.toyBasketHasActiveToy = basket ? basket.hasActiveToy() : false;

  const showSun = lrVisible && out.timeOfDay !== 'night';
  out.sunbeamActive = showSun;
  if (showSun) {
    out.sunbeamX = -0.68;
    out.sunbeamY = floorY + 0.04;
    out.sunbeamZ = -0.78;
  }

  // Lv 6 unlocks Musical Toadstools, Lv 7 unlocks the Wishing Pond (matches EggNestActor!)
  out.nestToadstoolUnlocked = bondLevel >= 6;
  out.nestPondUnlocked = bondLevel >= 7;

  // Idle resting Fetch Ball on floor (visible, not currently thrown/carried)
  const ball = host.world.toySims.fetchBall;
  const ballSpeedSq = ball.vel.x * ball.vel.x + ball.vel.z * ball.vel.z;
  const idleBall = ball.active && !ball.fetchable && !ball.carried && !ball.heldByUser && ballSpeedSq < 0.04;
  out.idleBallActive = idleBall;
  if (idleBall) {
    out.idleBallX = ball.pos.x;
    out.idleBallY = ball.pos.y;
    out.idleBallZ = ball.pos.z;
  }

  // Idle resting Bowling Melon on floor (only when no active bowling lane pins are standing!)
  const bowling = host.world.toySims.bowling;
  const melonSpeedSq = bowling.melonVel.x * bowling.melonVel.x + bowling.melonVel.z * bowling.melonVel.z;
  const idleMelon =
    bowling.melonActive && !bowling.melonHeldByUser && !bowling.hasStandingPins() && melonSpeedSq < 0.04;
  out.idleMelonActive = idleMelon;
  if (idleMelon) {
    out.idleMelonX = bowling.melonPos.x;
    out.idleMelonY = bowling.melonPos.y;
    out.idleMelonZ = bowling.melonPos.z;
  }

  return out;
}

export interface MindEventTargetHost {
  readonly world: Pick<WorldSubsystemsPort, 'particles' | 'audio' | 'toySims'> & {
    readonly roomWorld?: WorldSubsystemsPort['roomWorld'];
    readonly nestInteractions?: WorldSubsystemsPort['nestInteractions'];
  };
  readonly livingRoom?: LivingRoomPort;
  readonly bandJam?: Pick<BandJamPort, 'isActive'>;
  readonly gimmicks?: Pick<GimmickCoordinator, 'activate'>;
  readonly pool?: Pick<CompanionPoolPort, 'getGimmickCtx'>;
  readonly actions?: Pick<PlayroomActionsPort, 'showBondToast'>;
}

export function handleMindBeatFxEvent(
  ev: Extract<BrainEvent, { type: 'mind_beat_fx' }>,
  host: MindEventTargetHost,
  scratchPos: THREE.Vector3,
): void {
  scratchPos.set(ev.x, ev.y, ev.z);
  switch (ev.style) {
    case 'sparkle':
      host.world.particles.burstSparkles(scratchPos, MIND_SPARKLE_COLORS, 7);
      break;
    case 'heart':
      host.world.particles.burstHearts(scratchPos, 5);
      break;
    case 'music':
      host.world.particles.burstMusicalNotes(scratchPos, 4, true);
      break;
    case 'dust':
      host.world.particles.burstDustPuffs(scratchPos, 5);
      break;
    case 'question':
      host.world.particles.burstQuestionMarks(scratchPos, 2);
      break;
  }
}

export function handleMindPropPokeEvent(
  ev: Extract<BrainEvent, { type: 'mind_prop_poke' }>,
  host: MindEventTargetHost,
  scratchPos: THREE.Vector3,
  speciesId: SpeciesId = 'rex_baby',
): void {
  scratchPos.set(ev.x, ev.y + 0.08, ev.z);
  switch (ev.action) {
    case 'nudge_idle_ball': {
      if (host.world.toySims.fetchBall.nudgeToward(ev.toPlayerX, ev.toPlayerZ)) {
        host.world.audio.toys.playBallBounce(0.65);
        host.world.particles.burstSparkles(scratchPos, MIND_SPARKLE_COLORS, 6);
      }
      break;
    }
    case 'nudge_idle_melon': {
      if (host.world.toySims.bowling.nudgeToward(ev.toPlayerX, ev.toPlayerZ)) {
        host.world.audio.gimmicks.playMelonRollNudge();
        host.world.particles.burstSparkles(scratchPos, MIND_SPARKLE_COLORS, 6);
      }
      break;
    }
    case 'poke_toadstool': {
      const noteIdx = toadstoolPokeSeq % TOADSTOOL_NOTE_FREQS_HZ.length;
      toadstoolPokeSeq = (toadstoolPokeSeq + 1) % TOADSTOOL_NOTE_FREQS_HZ.length;
      if (host.world.nestInteractions) {
        host.world.nestInteractions.mushroomBounceTimers[noteIdx] = 0.55;
      }
      host.world.audio.band.playNestToadstoolNote(TOADSTOOL_NOTE_FREQS_HZ[noteIdx]);
      host.world.particles.burstMusicalNotes(scratchPos, 5, true);
      break;
    }
    case 'pond_ripple': {
      if (host.world.nestInteractions) {
        host.world.nestInteractions.pondSplashTimer = 0.75;
      }
      host.world.audio.world.playNestPondSplash();
      host.world.particles.burstSparkles(scratchPos, MIND_SPARKLE_COLORS, 6);
      break;
    }
    case 'dust_pounce': {
      host.world.particles.burstDustPuffs(scratchPos, 7);
      break;
    }
    case 'mirror_admire': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      host.livingRoom?.livingRoomController.triggerMirrorShimmer();
      host.world.audio.world.playMirrorShimmer();
      host.world.particles.burstSparkles(scratchPos, MIRROR_SPARKLE_COLORS, 14);
      break;
    }
    case 'knock_blocks': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      const ctrl = host.livingRoom?.livingRoomController;
      if (ctrl && ctrl.knockDownBlocks(ev.x - ev.fromX, ev.z - ev.fromZ)) {
        host.world.audio.world.playBlocksTumble();
        host.world.particles.burstDustPuffs(scratchPos, 10);
        host.world.particles.burstSparkles(scratchPos, BLOCK_SPARKLE_COLORS, 16);
      }
      break;
    }
    case 'spin_mobile': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      host.livingRoom?.livingRoomController.spinWindMobile(3.2);
      host.world.audio.world.playMobileChime();
      host.world.particles.burstSparkles(scratchPos, MOBILE_SPARKLE_COLORS, 14);
      host.world.particles.burstMusicalNotes(scratchPos, 4, true);
      break;
    }
    case 'poke_toy_basket': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      host.livingRoom?.livingRoomController.triggerBasketWiggle();
      host.world.toySims.basket?.triggerBasketWiggle();
      host.world.audio.world.playBasketRustle();
      host.world.particles.burstSparkles(scratchPos, BASKET_SPARKLE_COLORS, 12);
      // Activate 'bubbles' through GimmickCoordinator when Band Jam isn't running so dinos actively chase & pop them!
      if (!host.bandJam?.isActive()) {
        if (host.gimmicks && host.pool) {
          host.gimmicks.activate('bubbles', host.pool.getGimmickCtx());
        }
        for (let b = 0; b < 3; b++) {
          host.world.toySims.bubbles.spawnBubble(
            ev.x - 0.04 - b * 0.05,
            ev.y + 0.14 + b * 0.05,
            ev.z - b * 0.05,
            -0.44 - b * 0.07,
            0.34 + b * 0.05,
            -0.18 + (b - 1) * 0.12,
            b === 1 ? 'giant' : 'medium',
            null,
          );
        }
      }
      break;
    }
    case 'pick_basket_toy': {
      handleMindPickBasketToy(host, speciesId, ev.toPlayerX, ev.toPlayerZ, scratchPos);
      break;
    }
    case 'nudge_record_player': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      const ctrl = host.livingRoom?.livingRoomController;
      const muted = typeof host.world.audio.isMuted === 'function' && host.world.audio.isMuted();
      if (ctrl && !muted && !host.bandJam?.isActive() && ctrl.recordTrack === 'off') {
        const started = ctrl.startAutonomousRecordTrack(ctrl.timeOfDay === 'cozy_night');
        if (started) {
          host.world.audio.world.playRecordNeedleDrop(true);
        }
      }
      host.world.particles.burstMusicalNotes(scratchPos, 6, true);
      break;
    }
    case 'squish_pouf': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      host.livingRoom?.livingRoomController.triggerPoufSquish();
      host.world.audio.world.playCushionSquish();
      host.world.particles.burstHearts(scratchPos, 5);
      break;
    }
    case 'sniff_plant': {
      if (host.livingRoom?.livingRoomActor?.root.visible === false) break;
      host.livingRoom?.livingRoomController.triggerPlantRustle();
      host.world.audio.world.playNestFernRustle();
      host.world.particles.burstSparkles(scratchPos, PLANT_SPARKLE_COLORS, 10);
      break;
    }
  }
}

const NOSE_BOOP_SPARKLE_COLORS: readonly number[] = [0xffe37d, 0xffb3c6];

export interface PlaydateToastDescriptor {
  readonly msg: string;
  readonly ms: number;
  readonly opts: { readonly tone: 'action' | 'celebration'; readonly iconText: string };
}

/** Compile-time exhaustive toast lookup over every `PlaydateEvent['type']` (zero per-frame allocations). */
const PLAYDATE_EVENT_TOASTS: Record<PlaydateEvent['type'], PlaydateToastDescriptor | null> = {
  buddy_flyby: {
    msg: '🦅 Low Flyby! Chasing Pterodactyl’s shadow!',
    ms: 2100,
    opts: { tone: 'action', iconText: '🦅 🐾 ✨' },
  },
  buddy_sky_boop: {
    msg: '🦒🦅 Sky-High Nose Boop incoming!',
    ms: 1900,
    opts: { tone: 'action', iconText: '🦒 🦅 ✨' },
  },
  gather_pose_wave: {
    msg: '📸 Everyone’s ready! Say rawr!!',
    ms: 2200,
    opts: { tone: 'celebration', iconText: '📸 🐾 ✨' },
  },
  buddy_greet: null,
  buddy_tag: null,
  buddy_spar: null,
  buddy_cheer: null,
  buddy_parade: null,
  buddy_yawn: null,
  buddy_sneeze_startle: null,
  buddy_highfive: null,
  buddy_pass: null,
  buddy_cuddle_join: null,
  buddy_band_started: null,
  gather_pose_started: null,
  chorus_started: null,
  herd_tier_up: null,
  buddy_story: null,
  buddy_contagion: null,
};

export function getPlaydateEventToast(event: PlaydateEvent | null): PlaydateToastDescriptor | null {
  return event ? PLAYDATE_EVENT_TOASTS[event.type] : null;
}

export function handleDinoContactEvent(
  ev: Extract<BrainEvent, { type: 'dino_contact' }>,
  ctx: {
    readonly host: { readonly world: Pick<WorldSubsystemsPort, 'particles'> };
    readonly slot: { readonly brain: { readonly state: string } };
    readonly scratchPos: THREE.Vector3;
  },
): void {
  if (ev.source === 'dino' && ev.kind === 'nose_boop' && ctx.slot.brain.state !== 'BUDDY_GREET') {
    ctx.scratchPos.set(ev.x, ev.y, ev.z);
    ctx.host.world.particles.burstSparkles(ctx.scratchPos, NOSE_BOOP_SPARKLE_COLORS, 3);
  }
}

const BLOCK_TOWER_HIT_SCRATCH = createBlockTowerHitResult();
const BLOCK_TOWER_CONTACT_SCRATCH = createEmptyContactSignal();

export interface BlockTowerContactHost {
  readonly pool: Pick<CompanionPoolPort, 'activeSlots'>;
  readonly session: Pick<SessionPort, 'shouldHideEntitiesForPlacement' | 'isActivePlay'>;
  readonly livingRoom: LivingRoomPort;
  readonly world: Pick<WorldSubsystemsPort, 'audio' | 'particles' | 'toySims' | 'isWinterSeasonActive'>;
}

/**
 * Returns `false` when any hatched dino is standing on or swooping low over the Wooden Block Tower
 * footprint so the 26 s auto-restack waits cleanly until the rug spot clears.
 */
export function isBlockTowerClearOfActiveDinos(
  activeSlots: CompanionPoolPort['activeSlots'],
  floorY: number,
): boolean {
  for (let i = 0; i < activeSlots.length; i++) {
    const sb = activeSlots[i].brain;
    if (!sb.isHatchedAndReady()) continue;
    if (
      !isBlockTowerSpotClearOfDino(
        activeSlots[i].speciesId,
        sb.x,
        sb.y,
        sb.z,
        getPetScale(sb.profile),
        sb.isFlyingState(),
        floorY,
      )
    ) {
      return false;
    }
  }
  return true;
}

function emitBlockTowerCrashFx(
  host: BlockTowerContactHost,
  scratchPos: THREE.Vector3,
  x: number,
  y: number,
  z: number,
): void {
  const { audio, particles } = host.world;
  audio.pushWorldSource(x, y, z, false);
  try {
    audio.world.playBlocksTumble();
  } finally {
    audio.popWorldSource();
  }
  scratchPos.set(x, y, z);
  particles.burstDustPuffs(scratchPos, 10);
  particles.burstSparkles(scratchPos, BLOCK_SPARKLE_COLORS, 16);
}

/**
 * Zero-GC physical interaction between dinos/toys and the 3D Living Room Wooden Block Tower:
 * - Grounded dinos, low-swooping pterodactyls, and rolling/thrown balls, melons, or snowballs
 *   that collide with the stacked tower dynamically topple it in the exact impact direction.
 * - Walking dinos gently kick settled tumbled wooden blocks aside instead of phasing through them.
 */
export function stepLivingRoomBlockTowerContacts(
  host: BlockTowerContactHost,
  floorY: number,
  scratchPos: THREE.Vector3,
): void {
  if (host.session.shouldHideEntitiesForPlacement() || !host.session.isActivePlay()) return;
  const ctrl = host.livingRoom.livingRoomController;
  const activeSlots = host.pool.activeSlots;
  const { audio, particles, toySims } = host.world;
  const hit = BLOCK_TOWER_HIT_SCRATCH;

  const canKnockTower =
    ctrl.blockTowerState === 'stacked' ||
    (ctrl.blockTowerState === 'restacking' && ctrl.blockTowerTimer >= 0.42);

  if (canKnockTower) {
    // 1. Check hatched dinos colliding with the stacked wooden block tower
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      const sb = slot.brain;
      if (!sb.isHatchedAndReady()) continue;
      // Preserve scripted sneaky glance + `tower_bash` wind-up until its own bash impact fires
      if (sb.getActiveMindActivityId() === 'blocks_cheeky_topple') continue;

      if (
        testDinoStackedBlockTowerHit(
          slot.speciesId,
          sb.x,
          sb.y,
          sb.z,
          sb.yaw,
          getPetScale(sb.profile),
          sb.isFlyingState(),
          floorY,
          hit,
        )
      ) {
        if (ctrl.knockDownBlocks(hit.dirX, hit.dirZ)) {
          emitBlockTowerCrashFx(host, scratchPos, hit.contactX, hit.contactY, hit.contactZ);

          // Subtle directional body-bump overlay + surprised chirp (never interrupts active chases!)
          const sig = BLOCK_TOWER_CONTACT_SCRATCH;
          const sinY = Math.sin(sb.yaw);
          const cosY = Math.cos(sb.yaw);
          const dx = hit.contactX - sb.x;
          const dz = hit.contactZ - sb.z;
          const rawLocalZ = dx * sinY + dz * cosY;
          const rawLocalX = dx * cosY - dz * sinY;
          const localLen = Math.hypot(rawLocalX, rawLocalZ);
          sig.source = 'environment';
          sig.phase = 'enter';
          sig.kind =
            hit.zoneId === 'tail'
              ? 'tail_bump'
              : hit.zoneId === 'head'
                ? 'head_nudge'
                : hit.zoneId === 'wing_left' || hit.zoneId === 'wing_right'
                  ? 'wing_brush'
                  : 'flank_brush';
          sig.myZone = hit.zoneId;
          sig.otherZone = null;
          sig.otherSpeciesId = null;
          sig.localDirX = localLen > 1e-4 ? rawLocalX / localLen : 0;
          sig.localDirZ = localLen > 1e-4 ? rawLocalZ / localLen : 1;
          sig.worldX = hit.contactX;
          sig.worldY = hit.contactY;
          sig.worldZ = hit.contactZ;
          sig.intensity = 0.85;
          sb.receiveBodyContact(sig);

          audio.pushWorldSource(sb.x, sb.y + 0.28, sb.z, false);
          audio.pushSpecies(slot.speciesId);
          try {
            audio.vocals.playChirp(0.84);
          } finally {
            audio.popSpecies();
            audio.popWorldSource();
          }

          if (sb.state === 'WANDER') {
            sb.celebrateHop(false);
          }
          return;
        }
      }
    }

    // 2. Check moving thrown/rolling toys (Fetch Ball, Bowling Melon, Winter Snowballs)
    const ball = toySims.fetchBall;
    if (
      ball.active &&
      !ball.carried &&
      !ball.heldByUser &&
      testSphereStackedBlockTowerHit(
        ball.pos.x,
        ball.pos.y,
        ball.pos.z,
        ball.vel.x,
        ball.vel.z,
        FETCH_BALL_RADIUS,
        floorY,
        hit,
      )
    ) {
      if (ctrl.knockDownBlocks(hit.dirX, hit.dirZ)) {
        ball.vel.x *= 0.72;
        ball.vel.z *= 0.72;
        emitBlockTowerCrashFx(host, scratchPos, hit.contactX, hit.contactY, hit.contactZ);
        return;
      }
    }

    const bowling = toySims.bowling;
    if (
      bowling.melonActive &&
      !bowling.melonHeldByUser &&
      testSphereStackedBlockTowerHit(
        bowling.melonPos.x,
        bowling.melonPos.y,
        bowling.melonPos.z,
        bowling.melonVel.x,
        bowling.melonVel.z,
        BOWLING_MELON_RADIUS,
        floorY,
        hit,
      )
    ) {
      if (ctrl.knockDownBlocks(hit.dirX, hit.dirZ)) {
        bowling.melonVel.x *= 0.75;
        bowling.melonVel.z *= 0.75;
        emitBlockTowerCrashFx(host, scratchPos, hit.contactX, hit.contactY, hit.contactZ);
        return;
      }
    }

    if (host.world.isWinterSeasonActive() && toySims.snowball.hasActiveSnow()) {
      const snowballs = toySims.snowball.snowballs;
      for (let si = 0; si < snowballs.length; si++) {
        const sbSlot = snowballs[si];
        if (!sbSlot.active || sbSlot.mode === 'held' || sbSlot.mode === 'talon_carried') continue;
        if (
          testSphereStackedBlockTowerHit(
            sbSlot.x,
            sbSlot.y,
            sbSlot.z,
            sbSlot.vx,
            sbSlot.vz,
            sbSlot.radius,
            floorY,
            hit,
          )
        ) {
          if (ctrl.knockDownBlocks(hit.dirX, hit.dirZ)) {
            sbSlot.vx *= 0.72;
            sbSlot.vz *= 0.72;
            emitBlockTowerCrashFx(host, scratchPos, hit.contactX, hit.contactY, hit.contactZ);
            return;
          }
        }
      }
    }
    return;
  }

  // 3. When blocks are tumbled on the rug, walking dinos gently kick settled blocks out of their way!
  if (ctrl.blockTowerState === 'tumbled') {
    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      const sb = slot.brain;
      if (!sb.isHatchedAndReady()) continue;
      const kickedWithAudio = ctrl.nudgeTumbledBlocks(
        slot.speciesId,
        sb.x,
        sb.y,
        sb.z,
        sb.yaw,
        getPetScale(sb.profile),
        sb.isFlyingState(),
        floorY,
      );
      if (kickedWithAudio) {
        audio.pushWorldSource(BLOCK_TOWER_WORLD_X, floorY + 0.08, BLOCK_TOWER_WORLD_Z, false);
        try {
          audio.gimmicks.playBowlingBlocksClatter(1);
        } finally {
          audio.popWorldSource();
        }
        scratchPos.set(sb.x, floorY + 0.06, sb.z);
        particles.burstDustPuffs(scratchPos, 3);
      }
    }
  }
}
