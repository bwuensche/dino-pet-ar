/**
 * Zero-GC App Bridge for the Autonomous Dino Mind (`src/app/mindBridge.ts`).
 *
 * Populates `MindEnvironmentSnapshot` from live scene, nest, and idle-toy state each tick,
 * and translates `mind_beat_fx` / `mind_prop_poke` brain events into particles, audio,
 * and gentle playful prop interactions without adding LOC to `playroomLoop.ts` or `brainEventRouter.ts`.
 */

import type * as THREE from 'three';
import type { BrainEvent } from '../core/brain/petBrain.ts';
import { TOADSTOOL_NOTE_FREQS_HZ } from '../core/gameplay/nestInteractions.ts';
import type { MindEnvironmentSnapshot } from '../core/mind/types.ts';
import type { LivingRoomPort, SessionPort, WorldSubsystemsPort } from './playroomRuntime.ts';

const MIND_SPARKLE_COLORS: readonly number[] = [0xffe066, 0x7ef2e6, 0xffffff];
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

  // Desktop / Touch 3D Living Room sunlit window floor patch near the window wall
  const floorY = host.world.roomWorld.playArea.floorY;
  const showSun = host.session.is3DLivingRoomVisible() && out.timeOfDay !== 'night';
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
    readonly nestInteractions?: WorldSubsystemsPort['nestInteractions'];
  };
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
  }
}
