/**
 * Playdate 2.0 Dino Band Jam Orchestrator (`src/app/bandJamController.ts`).
 *
 * Extracted from `CompanionPool` into a focused single-responsibility controller owning:
 *  - The pure-TS 120 BPM `BandJamSequencer`
 *  - Stage target layout, 3D instrument spawning, tambourine conductor cues & solo riffs
 *  - Zero-GC per-frame live pose pooling and rhythmic groove callbacks (`stepFrame`)
 *  - Finale cadence and clean `dispose()`.
 */

import * as THREE from 'three';
import { BandJamSequencer } from '../core/audio/bandJamSequencer.ts';
import { getHerdFamiliarityLabel } from '../core/domain/bondingV3.ts';
import { getPetScale } from '../core/domain/petState.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import { recordHerdCoopMoment } from '../core/gameplay/playdateDirector.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { BandInstrumentLivePose, BandInstrumentStageTarget } from '../render/toys/toyManager.ts';
import type {
  BandJamPort,
  CompanionPoolPort,
  LivingRoomPort,
  PlayroomActionsPort,
  SessionPort,
  WorldSubsystemsPort,
} from './playroomRuntime.ts';

export interface BandJamHost {
  readonly world: Pick<
    WorldSubsystemsPort,
    'roomWorld' | 'toys' | 'particles' | 'audio' | 'playdateDirector' | 'nestPos'
  >;
  readonly livingRoom: Pick<LivingRoomPort, 'livingRoomController'>;
  readonly gimmicks: GimmickCoordinator;
  readonly pool: Pick<
    CompanionPoolPort,
    'roster' | 'activeSlots' | 'activeMembers' | 'isPlaydateActive' | 'getGimmickCtx' | 'persistActiveRoster'
  >;
  readonly session: Pick<SessionPort, 'getActiveTabletCamera' | 'isHandheldOverlayActive'>;
  readonly actions: Pick<PlayroomActionsPort, 'showBondToast' | 'updateHintForState' | 'updateTabletHint'>;
  readonly nowMs?: () => number;
}

export class BandJamController implements BandJamPort {
  public readonly sequencer = new BandJamSequencer();

  private readonly finaleSpeciesScratch: SpeciesId[] = [];
  private readonly stageTargetsPool: BandInstrumentStageTarget[] = [];
  private readonly livePosePool: BandInstrumentLivePose[] = [
    { speciesId: 'rex_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'ptero_mini', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'trike_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'brachio_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
  ];
  private readonly activeLivePoses: BandInstrumentLivePose[] = [];
  private readonly mouthPosScratch = new THREE.Vector3();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();

  constructor(private readonly host: BandJamHost) {}

  private getNowMs(): number {
    return this.host.nowMs ? this.host.nowMs() : performance.now();
  }

  public isActive(): boolean {
    return this.sequencer.isActive();
  }

  public dispose(): void {
    this.sequencer.stop();
  }

  public stop(playFinale: boolean): void {
    const wasActive = this.sequencer.stop();
    if (playFinale && wasActive) {
      const { activeSlots } = this.host.pool;
      this.finaleSpeciesScratch.length = 0;
      for (let i = 0; i < activeSlots.length; i++) {
        this.finaleSpeciesScratch.push(activeSlots[i].speciesId);
      }
      this.host.world.audio.playBandFinaleCadence(this.finaleSpeciesScratch);
    }
  }

  public trigger(holdPositionOverride?: THREE.Vector3): void {
    const { host, scratchPos, scratchDir, scratchCarryPos } = this;
    const { world, livingRoom, gimmicks, pool, session, actions } = host;

    world.audio.unlock();
    if (!pool.isPlaydateActive()) {
      actions.showBondToast('🐾 Invite 2+ dinos for Dino Band Jam!', 2200, { iconText: '🥁 🐾' });
      return;
    }
    if (
      (world.toys.hasActiveBandInstruments() || world.toys.isTambourineActive()) &&
      world.playdateDirector.isBandJamActive(pool.activeMembers)
    ) {
      gimmicks.dismiss('band_jam', 'manual_toggle', pool.getGimmickCtx());
      actions.showBondToast('🥁 Band Jam finale! Great music!!', 2000, {
        tone: 'info',
        iconText: '🥁 🎶 ✨',
      });
      actions.updateHintForState();
      if (session.isHandheldOverlayActive()) actions.updateTabletHint();
      return;
    }
    gimmicks.activate('band_jam', pool.getGimmickCtx(), { durationSec: 17.5 });

    const activeCam = session.getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = world.playdateDirector.triggerBandJam(
      pool.activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      world.roomWorld.playArea,
      16.5,
    );
    if (slots.length > 0) {
      livingRoom.livingRoomController.stopRecordPlayer();
      this.sequencer.start();

      this.stageTargetsPool.length = 0;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        cx += s.x;
        cz += s.z;
        const prof = pool.roster.profiles[s.speciesId];
        this.stageTargetsPool.push({
          speciesId: s.speciesId,
          slotX: s.x,
          slotZ: s.z,
          faceX: s.faceX,
          faceZ: s.faceZ,
          scale: prof ? getPetScale(prof) : 1,
        });
      }
      const targetsSnapshot = this.stageTargetsPool.slice();
      const stageFloorY = world.roomWorld.playArea.floorY;
      void world.toys.ensureBandInstrumentsLoaded().then(() => {
        if (world.playdateDirector.isBandJamActive(pool.activeMembers)) {
          world.toys.spawnBandInstruments(targetsSnapshot, stageFloorY);
        }
      });

      if (holdPositionOverride) {
        const yaw = Math.atan2(scratchPos.x - holdPositionOverride.x, scratchPos.z - holdPositionOverride.z);
        world.toys.spawnTambourine(holdPositionOverride, yaw, true);
      }

      scratchCarryPos.set(cx / slots.length, stageFloorY + 0.34, cz / slots.length);
      world.audio.playBandCountIn();
      world.particles.burstMusicalNotes(scratchCarryPos, 8, true);
      actions.showBondToast('🥁 Dino Band Jam! Tap any dino or instrument for a Solo Riff!', 2800, {
        tone: 'celebration',
        iconText: '🥁 🐾 🎶',
      });
      actions.updateHintForState();
      if (session.isHandheldOverlayActive()) actions.updateTabletHint();
    }
  }

  public hitBeat(soloSpeciesId: SpeciesId | null = null): void {
    const { host, scratchPos } = this;
    const { world, pool, actions } = host;

    if (!this.sequencer.triggerBeat(this.getNowMs(), soloSpeciesId)) return;
    world.audio.unlock();
    const beatNum = world.playdateDirector.getBandBeatCount() + 1;
    const isAccent = soloSpeciesId !== null || beatNum % 4 === 0;
    if (world.toys.isTambourineActive()) {
      world.toys.triggerTambourineBeat(isAccent);
      world.toys.getTambourinePosition(scratchPos);
      world.particles.burstMusicalNotes(scratchPos, isAccent ? 6 : 3, true);
    }
    if (world.toys.hasActiveBandInstruments()) {
      world.toys.pulseBandInstrument(soloSpeciesId, isAccent);
      if (soloSpeciesId !== null) {
        if (world.toys.getBandInstrumentPosition(soloSpeciesId, scratchPos)) {
          world.particles.burstMusicalNotes(scratchPos, 7, true);
        }
      } else {
        for (let i = 0; i < pool.activeSlots.length; i++) {
          if (world.toys.getBandInstrumentPosition(pool.activeSlots[i].speciesId, scratchPos)) {
            world.particles.burstMusicalNotes(scratchPos, isAccent ? 4 : 2, true);
          }
        }
      }
    }
    if (soloSpeciesId === null) {
      world.audio.playBandConductorAccent(beatNum);
    }
    world.playdateDirector.triggerBandBeat(pool.activeMembers, soloSpeciesId);
    if (beatNum > 0 && beatNum % 4 === 0 && pool.activeMembers.length >= 2) {
      const res = recordHerdCoopMoment(
        pool.roster,
        pool.activeMembers[0].speciesId,
        pool.activeMembers[1].speciesId,
      );
      if (res.tierUp) {
        const tierLabel = getHerdFamiliarityLabel(res.tier);
        scratchPos.set(world.nestPos.x, world.nestPos.y + 0.45, world.nestPos.z);
        world.particles.burstGoldenHearts(scratchPos, 10);
        actions.showBondToast(`💛 Herd Bond Up! ${tierLabel}!`, 2600, {
          tone: 'celebration',
          iconText: '💛 🐾 ✨',
        });
      }
      pool.persistActiveRoster();
    }
  }

  private readonly onBandJamStep = (
    p: BandInstrumentLivePose,
    stepEv: Parameters<AudioEngine['playBandStep']>[0],
    curStep: number,
  ): void => {
    const { world } = this.host;
    const { scratchPos } = this;
    world.audio.withWorldSource(p.x, p.y + 0.24, p.z, false, () => {
      world.audio.playBandStep(stepEv);
    });
    if (stepEv.accent && curStep % 4 === 0) {
      world.toys.pulseBandInstrument(p.speciesId, false);
    }
    if (curStep % 8 === 0 && world.toys.getBandInstrumentPosition(p.speciesId, scratchPos)) {
      world.particles.burstMusicalNotes(scratchPos, 2, true);
    }
    if (p.speciesId === 'brachio_baby' && stepEv.bassHz && curStep % 8 === 0) {
      world.toys.spawnStompRipple(p.x, world.roomWorld.playArea.floorY, p.z);
    }
  };

  /** Zero-GC per-frame Band Jam instrument pose & 120 BPM sequencer sync. */
  public stepFrame(dt: number): void {
    const { host, activeLivePoses, livePosePool, mouthPosScratch } = this;
    const { world, pool } = host;
    if (!world.toys.hasActiveBandInstruments()) return;

    const { activeSlots } = pool;
    activeLivePoses.length = 0;
    for (let i = 0; i < activeSlots.length && i < livePosePool.length; i++) {
      const s = activeSlots[i];
      const snapS = s.lastSnapshot;
      if (
        !snapS ||
        (snapS.state !== 'BUDDY_BAND_JAM' && !(s.speciesId === 'ptero_mini' && snapS.state === 'TAKEOFF'))
      ) {
        continue;
      }
      const pose = livePosePool[i];
      pose.speciesId = s.speciesId;
      pose.x = snapS.x;
      pose.y = snapS.y;
      pose.z = snapS.z;
      pose.yaw = snapS.yaw;
      pose.scale = snapS.scale;
      pose.arrived =
        snapS.state === 'BUDDY_BAND_JAM' &&
        snapS.clip !== 'walk' &&
        snapS.clip !== 'run' &&
        snapS.clip !== 'fly_flap';
      if (s.speciesId === 'ptero_mini') {
        s.actor.getMouthWorldPosition(mouthPosScratch);
        pose.mouthWorldPos = mouthPosScratch;
      } else {
        pose.mouthWorldPos = null;
      }
      activeLivePoses.push(pose);
    }

    world.toys.syncBandInstruments(dt, activeLivePoses, world.roomWorld.playArea.floorY);
    this.sequencer.step(dt, activeLivePoses, this.onBandJamStep);
  }
}
