/**
 * Companion Pool, Multi-Kid Profile & Multi-Dino Playdate Orchestrator (`src/app/companionPool.ts`).
 *
 * Deep module owning:
 *  - Active companion slots (`companions`, `activeSlots`, `activeMembers`, lead `brain` & `actor`)
 *  - Multi-kid profile persistence (`profilesState`, `roster`, `persistActiveRoster`,
 *    `applyActivePlayerProfile`, `switchPlayerProfile`, create/update/delete profile, `handleRenamePet`)
 *  - Multi-species roster switching (`ensureSlot`, `focusLeadSpecies`, `syncActiveCompanions`,
 *    `switchSpecies`, `resetEgg`)
 *  - Multi-Dino Playdate lifecycle (`isPlaydateActive`, `syncPlaydateUi`, `togglePlaydateMemberInRoom`,
 *    `inviteAllPlaydateFriends`, `setSoloPlaydateMode`, `togglePlaydateMode`, farewell timers)
 *  - Group moments & Band Jam (`triggerPartyChorus`, `triggerPicnicScatter`, `triggerGatherPose`,
 *    `captureGroupPhoto`, `triggerBandJam`, `stopBandJamMusic`, `hitBandJamBeat`, `stepBandJamMusic`)
 *  - Cozy Nest bond visual sync, Bedtime tuck-in, Off-screen Peek-a-Boo recall, and zero-GC
 *    ray/point companion hit queries (`findByPetRay`, `findByHitRay`, `findByPoint`).
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BandJamSequencer } from '../core/audio/bandJamSequencer.ts';
import { getHerdFamiliarityLabel, type BondPillar } from '../core/domain/bondingV3.ts';
import type { GimmickCoordinator, GimmickTransitionContext } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions } from '../core/hud/kidMenu.ts';
import type { LivingRoomController } from '../core/gameplay/livingRoom.ts';
import { PetBrain, type BrainSnapshot } from '../core/brain/petBrain.ts';
import {
  createInitialProfileForSpecies,
  getBondProgress,
  getPetDisplayName,
  getPetScale,
  isMusicalRainbowBallUnlocked,
  isXylophoneUnlocked,
  sanitizePetNickname,
} from '../core/domain/petState.ts';
import {
  canActivatePlaydate,
  getActiveCompanionIds,
  getHatchedSpeciesIds,
  getPlaydateSelectionState,
  recordHerdCoopMoment,
  setPlaydateAll,
  setPlaydateSolo,
  togglePlaydateMember,
  type PlaydateDirector,
  type PlaydateMember,
} from '../core/gameplay/playdateDirector.ts';
import { clampToPlayArea } from '../core/navigation/roomGraph.ts';
import {
  createPlayerProfile,
  deletePlayerProfile,
  getActivePlayerProfile,
  savePlayerProfiles,
  setActivePlayerProfile,
  updatePlayerProfile,
  type PetRosterSave,
  type PlayerProfilesSave,
  type ProfileAvatarId,
  type StorageLike,
} from '../core/persistence/saveStore.ts';
import { getEffectiveEquippedWearable } from '../core/domain/seasons.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot } from '../core/input/tabletGestures.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { LivingRoomActor } from '../render/scene/livingRoomActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type {
  BandInstrumentLivePose,
  BandInstrumentStageTarget,
  ToyManager,
} from '../render/toys/toyManager.ts';
import type { QuickRing3D } from '../render/xrUi/quickRing3D.ts';
import { ThoughtBubble3D } from '../render/xrUi/thoughtBubble3D.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import type { StampCardModal } from '../ui/stampCardModal.ts';
import type { CameraArSession } from '../xr/sessions/cameraArSession.ts';
import type { PhotoPlayroomSession } from '../xr/sessions/photoPlayroomSession.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';
import type { CompanionSlotView, CompanionZoneHit } from './xrInteractionController.ts';

const EMPTY_STAMPS: readonly BondPillar[] = [];

const SPECIES_SWITCH_SPARKLES: Record<SpeciesId, number[]> = {
  rex_baby: [0x45b7aa, 0xffe37d, 0xffffff],
  ptero_mini: [0xd69e2e, 0xc98b44, 0xffffff],
  trike_baby: [0xd86e46, 0xf0c975, 0xffffff],
  brachio_baby: [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff],
};

export interface CompanionSlot extends CompanionSlotView {
  speciesId: SpeciesId;
  brain: PetBrain;
  actor: DinoActor;
  thoughtBubble: ThoughtBubble3D;
  lastSnapshot: BrainSnapshot | null;
}

export interface CompanionPoolHost {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly container: HTMLElement;
  readonly storage: StorageLike | null;
  readonly profilesState: PlayerProfilesSave;
  readonly qaBondLevelOverride: number | null;
  readonly initialSlot: CompanionSlot;
  readonly wearableSourceActor: DinoActor;
  readonly roomWorld: RoomWorld;
  readonly livingRoomActor: LivingRoomActor;
  readonly livingRoomController: LivingRoomController;
  readonly eggNest: EggNestActor;
  readonly toys: ToyManager;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly quickRing: QuickRing3D;
  readonly getEntryScreen: () => EntryScreen;
  readonly getDesktopHud: () => PlayroomHud;
  readonly getHandheldHud: () => PlayroomHud;
  readonly getStampCard: () => StampCardModal;
  readonly cameraAr: CameraArSession;
  readonly photoPlayroom: PhotoPlayroomSession;
  readonly playdateDirector: PlaydateDirector;
  readonly playerHeadWorld: THREE.Vector3;
  readonly nestPos: { x: number; y: number; z: number };

  readonly getGimmicks: () => GimmickCoordinator;
  readonly clearHeldItem: () => void;
  readonly clearTabletScreenPerchOffer: () => void;
  readonly isMenuShowcaseActive: () => boolean;
  readonly isArActive: () => boolean;
  readonly isCameraArActive: () => boolean;
  readonly isPhotoPlayroomActive: () => boolean;
  readonly isDesktopPhotoBackdropActive: () => boolean;
  readonly isTabletOverlayActive: () => boolean;
  readonly isArNestPlaced: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly getActiveTabletCamera: () => THREE.PerspectiveCamera;
  readonly getActiveCameraBasis: (
    outPos: THREE.Vector3,
    outFwd: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ) => void;
  readonly warmUpShaders: (targetObj: THREE.Object3D) => Promise<void>;
  readonly onShowcaseSpeciesChanged: () => void;
  readonly triggerMenuShowcaseGreet: (withSound: boolean) => void;
  readonly showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  readonly updateHintForState: () => void;
  readonly updateTabletHint: () => void;

  /** Optional factory override for headless Vitest unit tests (avoids loading real .glb files). */
  readonly createSlotFactory?: (
    sid: SpeciesId,
    profile: PetRosterSave['profiles'][SpeciesId],
  ) => Promise<CompanionSlot>;
  readonly nowMs?: () => number;
}

export class CompanionPool {
  public roster: PetRosterSave;
  public brain: PetBrain;
  public actor: DinoActor;
  public readonly companions = new Map<SpeciesId, CompanionSlot>();
  public activeSlots: CompanionSlot[];
  public activeMembers: PlaydateMember[];

  private isSwitchingSpecies = false;
  private readonly farewellTimers = new Map<SpeciesId, ReturnType<typeof setTimeout>>();
  private photoFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly photoFlashEl: HTMLDivElement | null = null;

  // Primitive dirty-check cache for zero-GC steady-state syncBondVisuals()
  private lastBondSyncLead: SpeciesId | null = null;
  private lastBondSyncSlotCount = -1;
  private lastBondSyncHatchedMask = -1;
  private lastBondSyncTotalXp = -1;
  private lastBondSyncTotalStamps = -1;
  private lastBondSyncReunionBank = -1;
  private lastBondSyncShowcase: boolean | null = null;

  // Band Jam sequencer & zero-GC scratch pools
  public readonly bandJamSequencer = new BandJamSequencer();
  private readonly bandJamFinaleSpeciesScratch: SpeciesId[] = [];
  private readonly bandStageTargetsPool: BandInstrumentStageTarget[] = [];
  private readonly bandLivePosePool: BandInstrumentLivePose[] = [
    { speciesId: 'rex_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'ptero_mini', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'trike_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
    { speciesId: 'brachio_baby', x: 0, y: 0, z: 0, yaw: 0, scale: 1, arrived: false, mouthWorldPos: null },
  ];
  private readonly activeBandLivePoses: BandInstrumentLivePose[] = [];
  private readonly bandMouthPosScratch = new THREE.Vector3();

  // Pre-allocated zero-GC GimmickCoordinator context & scratch math
  private readonly gimmickActiveBrainsScratch: PetBrain[] = [];
  private readonly gimmickActiveSpeciesScratch: SpeciesId[] = [];
  private readonly gimmickCtxScratch: {
    activeBrains: readonly PetBrain[];
    activeSpeciesIds: readonly SpeciesId[];
    leadSpeciesId: SpeciesId;
    isPlaydateActive: boolean;
  };
  private readonly hitBuf: THREE.Intersection[] = [];
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();

  constructor(private readonly host: CompanionPoolHost) {
    this.roster = getActivePlayerProfile(host.profilesState).roster;
    this.brain = host.initialSlot.brain;
    this.actor = host.initialSlot.actor;
    this.companions.set(host.initialSlot.speciesId, host.initialSlot);
    this.activeSlots = [host.initialSlot];
    this.activeMembers = [{ speciesId: host.initialSlot.speciesId, brain: host.initialSlot.brain }];
    this.gimmickCtxScratch = {
      activeBrains: this.gimmickActiveBrainsScratch,
      activeSpeciesIds: this.gimmickActiveSpeciesScratch,
      leadSpeciesId: this.roster.activeSpeciesId,
      isPlaydateActive: false,
    };

    if (typeof document !== 'undefined' && host.container?.appendChild) {
      this.photoFlashEl = document.createElement('div');
      this.photoFlashEl.className = 'photo-flash-overlay';
      host.container.appendChild(this.photoFlashEl);
    }
  }

  private getNowMs(): number {
    return this.host.nowMs ? this.host.nowMs() : performance.now();
  }

  public dispose(): void {
    this.bandJamSequencer.stop();
    for (const tid of this.farewellTimers.values()) {
      clearTimeout(tid);
    }
    this.farewellTimers.clear();
    if (this.photoFlashTimer !== null) {
      clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = null;
    }
    this.photoFlashEl?.remove();
  }

  public getGimmickCtx(): GimmickTransitionContext {
    this.gimmickActiveBrainsScratch.length = 0;
    this.gimmickActiveSpeciesScratch.length = 0;
    for (let i = 0; i < this.activeSlots.length; i++) {
      this.gimmickActiveBrainsScratch.push(this.activeSlots[i].brain);
      this.gimmickActiveSpeciesScratch.push(this.activeSlots[i].speciesId);
    }
    this.gimmickCtxScratch.leadSpeciesId = this.roster.activeSpeciesId;
    this.gimmickCtxScratch.isPlaydateActive = this.isPlaydateActive();
    return this.gimmickCtxScratch;
  }

  public isPlaydateActive(): boolean {
    return !this.host.isMenuShowcaseActive() && this.activeSlots.length > 1;
  }

  public persistActiveRoster(): void {
    for (const [sid, slot] of this.companions.entries()) {
      this.roster.profiles[sid] = slot.brain.profile;
    }
    this.roster.profiles[this.roster.activeSpeciesId] = this.brain.profile;
    getActivePlayerProfile(this.host.profilesState).roster = this.roster;
    if (this.host.qaBondLevelOverride === null) {
      savePlayerProfiles(this.host.storage, this.host.profilesState);
    }
  }

  public syncLivingRoomPortraits(): void {
    const leadId = this.roster.activeSpeciesId;
    let otherHatched: SpeciesId | null = null;
    let leadIdx = 0;
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const sid = ALL_SPECIES_IDS[i];
      if (sid === leadId) {
        leadIdx = i;
        continue;
      }
      if (otherHatched === null && this.roster.profiles[sid]?.hatched) {
        otherHatched = sid;
      }
    }
    const fallbackBuddy = ALL_SPECIES_IDS[(leadIdx + 1) % ALL_SPECIES_IDS.length];
    this.host.livingRoomActor.setPortraitSpecies(leadId, otherHatched ?? fallbackBuddy);
  }

  public syncBondVisuals(): void {
    const { host, scratchPos } = this;
    const leadId = this.roster.activeSpeciesId;
    const showcaseActive = host.isMenuShowcaseActive();
    let hatchedMask = 0;
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      if (this.roster.profiles[ALL_SPECIES_IDS[i]]?.hatched) {
        hatchedMask |= 1 << i;
      }
    }
    let totalXp = this.brain.profile.bondXp;
    for (let i = 0; i < this.activeSlots.length; i++) {
      const sp = this.activeSlots[i].brain.profile;
      totalXp += sp.bondXp;
    }
    const leadV3 = this.brain.profile.bondV3;
    const totalStamps = leadV3?.stampsToday?.length ?? 0;
    const reunionBank = leadV3?.reunionBank ?? 0;
    if (
      leadId === this.lastBondSyncLead &&
      this.activeSlots.length === this.lastBondSyncSlotCount &&
      hatchedMask === this.lastBondSyncHatchedMask &&
      totalXp === this.lastBondSyncTotalXp &&
      totalStamps === this.lastBondSyncTotalStamps &&
      reunionBank === this.lastBondSyncReunionBank &&
      showcaseActive === this.lastBondSyncShowcase
    ) {
      return;
    }
    this.lastBondSyncLead = leadId;
    this.lastBondSyncSlotCount = this.activeSlots.length;
    this.lastBondSyncHatchedMask = hatchedMask;
    this.lastBondSyncTotalXp = totalXp;
    this.lastBondSyncTotalStamps = totalStamps;
    this.lastBondSyncReunionBank = reunionBank;
    this.lastBondSyncShowcase = showcaseActive;

    this.syncLivingRoomPortraits();
    const p = getBondProgress(this.brain.profile);
    // In Playdate Mode, evolve the shared Cozy Floor Nest to match the highest Bond Level in the room!
    let bestNestLevel = p.level;
    let bestNestProgress = p.progress01;
    let bestNestKeepsake = p.keepsakeTier;
    let anyHatched = this.brain.profile.hatched;
    for (let i = 0; i < this.activeSlots.length; i++) {
      const sp = this.activeSlots[i].brain.profile;
      if (!sp.hatched) continue;
      anyHatched = true;
      const prog = getBondProgress(sp);
      if (
        prog.level > bestNestLevel ||
        (prog.level === bestNestLevel && prog.keepsakeTier > bestNestKeepsake) ||
        (prog.level === bestNestLevel &&
          prog.keepsakeTier === bestNestKeepsake &&
          prog.progress01 > bestNestProgress)
      ) {
        bestNestLevel = prog.level;
        bestNestProgress = prog.progress01;
        bestNestKeepsake = prog.keepsakeTier;
      }
    }
    const bloomRes = host.eggNest.setBondVisuals(
      anyHatched,
      bestNestLevel,
      bestNestProgress,
      bestNestKeepsake,
      leadV3?.stampsToday ?? EMPTY_STAMPS,
      reunionBank > 0,
    );
    if (bloomRes.newlyBloomedTier !== null && !showcaseActive) {
      host.audio.playNestBloomFanfare();
      scratchPos.set(host.nestPos.x, host.nestPos.y + 0.14, host.nestPos.z);
      host.particles.burstSparkles(scratchPos, [0xffe066, 0x62d9cb, 0xff9a8b, 0xc084fc], 24);
      host.particles.burstGoldenHearts(scratchPos, 8);
      for (let i = 0; i < this.activeSlots.length; i++) {
        this.activeSlots[i].brain.reactToNestInteraction('bloom', host.roomWorld.playArea);
      }
      host.showBondToast(`🌿 Cozy Nest bloomed to Lv ${bloomRes.newlyBloomedTier}!`, 3200, {
        tone: 'celebration',
        iconText: '🌿 🪺 ✨',
      });
    } else if (bloomRes.newlyBloomedCharm && !showcaseActive) {
      host.audio.playNestKeepsakeChime();
      host.eggNest.getHotspotWorldPosition('keepsake_nook', 0, scratchPos);
      host.particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xffffff], 14);
    }
    host.quickRing.setBondProgress(p.level, p.progress01);
    host.quickRing.setXylophoneUnlocked(isXylophoneUnlocked(p.level));
    host.toys.setMusicalRainbowBallEnabled(isMusicalRainbowBallUnlocked(p.level));
    host.getStampCard().refreshIfOpen(this.brain.profile, this.roster);
  }

  public syncPlaydateUi(): void {
    const sel = getPlaydateSelectionState(this.roster);
    const active = sel.isMulti && this.brain.profile.hatched;
    this.host
      .getEntryScreen()
      .syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    this.host
      .getDesktopHud()
      .syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    this.host
      .getHandheldHud()
      .syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    this.host.quickRing.setPlaydateActive(active);
    this.host.quickRing.setPlaydateRosterState(sel.hatchedIds, sel.activeIds);
  }

  public async ensureSlot(sid: SpeciesId): Promise<CompanionSlot> {
    const { host } = this;
    const existing = this.companions.get(sid);
    const prof = this.roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
    this.roster.profiles[sid] = prof;
    const winter = host.isWinterSeasonActive();

    if (existing) {
      if (!existing.actor.isLoadedForSpecies(sid)) {
        await existing.actor.reloadSpecies(
          sid,
          getEffectiveEquippedWearable(prof.equippedHat, winter),
          getEffectiveEquippedWearable(prof.equippedNeck, winter),
          getEffectiveEquippedWearable(prof.equippedFace, winter),
        );
        await host.warmUpShaders(existing.actor.root);
      }
      if (!existing.actor.hasWearablesLoaded()) {
        existing.actor.shareWearablesFrom(host.wearableSourceActor);
      }
      existing.actor.applyWearables(
        getEffectiveEquippedWearable(prof.equippedHat, winter),
        getEffectiveEquippedWearable(prof.equippedNeck, winter),
        getEffectiveEquippedWearable(prof.equippedFace, winter),
      );
      return existing;
    }

    if (host.createSlotFactory) {
      const slot = await host.createSlotFactory(sid, prof);
      this.companions.set(sid, slot);
      return slot;
    }

    const cfg = getSpeciesConfig(sid);
    const newActor = new DinoActor(host.scene);
    await newActor.load(cfg.modelPath, sid);
    newActor.shareWearablesFrom(host.wearableSourceActor);
    newActor.applyWearables(
      getEffectiveEquippedWearable(prof.equippedHat, winter),
      getEffectiveEquippedWearable(prof.equippedNeck, winter),
      getEffectiveEquippedWearable(prof.equippedFace, winter),
    );
    await host.warmUpShaders(newActor.root);
    const newThought = new ThoughtBubble3D(host.scene);
    const newBrain = new PetBrain(
      prof,
      { x: host.nestPos.x, z: host.nestPos.z },
      host.roomWorld.playArea.floorY,
    );
    const slot: CompanionSlot = {
      speciesId: sid,
      brain: newBrain,
      actor: newActor,
      thoughtBubble: newThought,
      lastSnapshot: null,
    };
    this.companions.set(sid, slot);
    return slot;
  }

  public focusLeadSpecies(sid: SpeciesId, pulseHalo = false): void {
    const slot = this.companions.get(sid);
    if (!slot) return;
    const { host } = this;
    const cfg = getSpeciesConfig(sid);
    const changed =
      this.roster.activeSpeciesId !== sid || this.brain !== slot.brain || this.actor !== slot.actor;
    this.roster.activeSpeciesId = sid;
    this.brain = slot.brain;
    this.actor = slot.actor;
    host.audio.setSpecies(sid);
    host.quickRing.setSpeciesMode(sid);
    host.eggNest.setSpeciesTint(cfg.eggTintHex);
    if (changed) {
      host.eggNest.interactions.resetForSpeciesSwitch();
    }
    host.eggNest.setHatchedImmediate(this.brain.profile.hatched || this.isPlaydateActive());
    host.getEntryScreen().setActiveSpecies(sid);
    host.getDesktopHud().setActiveSpecies(sid);
    host.getHandheldHud().setActiveSpecies(sid);
    if (changed && pulseHalo && this.isPlaydateActive()) {
      slot.actor.pulseLeadFocusHalo(cfg.accentHex);
    }
    this.syncPlaydateUi();
    this.syncBondVisuals();
    this.persistActiveRoster();
  }

  public async syncActiveCompanions(): Promise<void> {
    const { host } = this;
    const desiredIds = host.isMenuShowcaseActive()
      ? [this.roster.activeSpeciesId]
      : getActiveCompanionIds(this.roster);
    const nextSlots: CompanionSlot[] = [];
    const nextMembers: PlaydateMember[] = [];

    for (let i = 0; i < desiredIds.length; i++) {
      const sid = desiredIds[i];
      const wasActive = this.activeSlots.some((s) => s.speciesId === sid);
      const slot = await this.ensureSlot(sid);
      slot.actor.setHiddenByRoster(false);

      // Spread newly arriving Playdate buddies neatly outside the nest rim so they never clip on spawn!
      if (!wasActive && desiredIds.length > 1) {
        const ang = (i / desiredIds.length) * Math.PI * 2 + 0.35;
        const offR = 0.58;
        const clamped = clampToPlayArea(
          host.roomWorld.playArea,
          host.nestPos.x + Math.cos(ang) * offR,
          host.nestPos.z + Math.sin(ang) * offR,
        );
        slot.brain.setNestPosition(host.nestPos.x, host.roomWorld.playArea.floorY, host.nestPos.z);
        slot.brain.x = clamped.x;
        slot.brain.z = clamped.z;
        slot.brain.y = host.roomWorld.playArea.floorY;
        slot.brain.state = 'HAPPY_HOP';
        slot.actor.triggerArriveBloom();
        const leadSlot = this.companions.get(this.roster.activeSpeciesId);
        if (leadSlot && leadSlot !== slot && leadSlot.brain.isHatchedAndReady()) {
          slot.brain.startBuddyGreet(
            leadSlot.speciesId,
            leadSlot.brain.x,
            leadSlot.brain.z,
            1.88,
            false,
            leadSlot.brain.y,
          );
        }
      }
      nextSlots.push(slot);
      nextMembers.push({ speciesId: sid, brain: slot.brain });
    }

    for (const [sid, slot] of this.companions.entries()) {
      if (!desiredIds.includes(sid)) {
        slot.actor.setHiddenByRoster(true);
        slot.thoughtBubble.root.visible = false;
      }
    }

    this.activeSlots = nextSlots;
    this.activeMembers = nextMembers;
    host.playdateDirector.syncNapOffsets(this.activeMembers);
    this.focusLeadSpecies(this.roster.activeSpeciesId, false);
    host.getEntryScreen().syncRoster(this.roster);
    host.getDesktopHud().syncRosterNames(this.roster);
    this.syncPlaydateUi();
  }

  // ---- Zero-GC Companion Ray & Proximity Lookups ----

  public findByPetRay(rc: THREE.Raycaster, out?: CompanionZoneHit): CompanionZoneHit | null {
    const ray = rc.ray;
    const leadZone = this.actor.raycastPetZone(ray);
    const leadSlot = this.companions.get(this.roster.activeSpeciesId);
    if (leadZone && leadSlot && this.activeSlots.includes(leadSlot)) {
      if (out) {
        out.slot = leadSlot;
        out.zone = leadZone;
        return out;
      }
      return { slot: leadSlot, zone: leadZone };
    }
    for (let i = 0; i < this.activeSlots.length; i++) {
      const slot = this.activeSlots[i];
      if (slot === leadSlot || !slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.raycastPetZone(ray);
      if (z) {
        if (out) {
          out.slot = slot;
          out.zone = z;
          return out;
        }
        return { slot, zone: z };
      }
    }
    let bestSlot: CompanionSlot | null = null;
    let bestDist = Infinity;
    let bestHitY = 0;
    for (let i = 0; i < this.activeSlots.length; i++) {
      const slot = this.activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      this.hitBuf.length = 0;
      rc.intersectObject(slot.actor.hitTarget, false, this.hitBuf);
      if (this.hitBuf.length > 0 && this.hitBuf[0].distance < bestDist) {
        bestDist = this.hitBuf[0].distance;
        bestSlot = slot;
        bestHitY = this.hitBuf[0].point.y;
      }
    }
    if (bestSlot) {
      const scale = bestSlot.actor.root.scale.y;
      const fallbackZone = bestHitY > bestSlot.brain.y + 0.22 * scale ? 'head' : 'belly';
      if (out) {
        out.slot = bestSlot;
        out.zone = fallbackZone;
        return out;
      }
      return { slot: bestSlot, zone: fallbackZone };
    }
    return null;
  }

  public findByHitRay(rc: THREE.Raycaster): CompanionSlot | null {
    let best: CompanionSlot | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.activeSlots.length; i++) {
      const slot = this.activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      this.hitBuf.length = 0;
      rc.intersectObject(slot.actor.hitTarget, false, this.hitBuf);
      if (this.hitBuf.length > 0 && this.hitBuf[0].distance < bestDist) {
        bestDist = this.hitBuf[0].distance;
        best = slot;
      }
    }
    return best;
  }

  public findByPoint(worldPoint: THREE.Vector3, out?: CompanionZoneHit): CompanionZoneHit | null {
    for (let i = 0; i < this.activeSlots.length; i++) {
      const slot = this.activeSlots[i];
      if (!slot.brain.isHatchedAndReady()) continue;
      const z = slot.actor.hitTestPointZone(worldPoint);
      if (z) {
        if (out) {
          out.slot = slot;
          out.zone = z;
          return out;
        }
        return { slot, zone: z };
      }
    }
    return null;
  }

  public getActiveSlotBySpecies(sid: SpeciesId): CompanionSlot | null {
    for (let i = 0; i < this.activeSlots.length; i++) {
      if (this.activeSlots[i].speciesId === sid) return this.activeSlots[i];
    }
    return null;
  }

  // ---- Playdate Group Moments & Band Jam ----

  public triggerPartyChorus(): void {
    const { host } = this;
    host.audio.unlock();
    if (!this.isPlaydateActive()) {
      host.getGimmicks().activate('trick', this.getGimmickCtx());
      this.brain.performTrick('happy_dance');
      return;
    }
    host.getGimmicks().activate('party_chorus', this.getGimmickCtx());
    const joined = host.playdateDirector.triggerGroupChorus(
      this.activeMembers,
      'happy_dance',
      this.roster.activeSpeciesId,
    );
    if (joined > 0) {
      host.showBondToast(`🎉 Party Dance! All ${joined} dinos dancing together!`, 2400, {
        tone: 'celebration',
        iconText: '🎉 🐾 🎶',
      });
      this.persistActiveRoster();
    }
  }

  public triggerPicnicScatter(originOverride?: THREE.Vector3): void {
    const { host, scratchPos, scratchDir } = this;
    host.audio.unlock();
    if (!this.isPlaydateActive()) return;
    host.getGimmicks().activate('treat', this.getGimmickCtx(), {
      phase: 'active',
      uses: Math.max(1, this.activeSlots.length),
    });

    const activeCam = host.getActiveTabletCamera();
    if (originOverride) {
      scratchPos.copy(originOverride);
    } else {
      activeCam.getWorldPosition(scratchPos);
      scratchPos.y = Math.max(host.roomWorld.playArea.floorY + 0.85, scratchPos.y - 0.15);
    }
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const activeIds = this.activeSlots.filter((s) => s.brain.isHatchedAndReady()).map((s) => s.speciesId);
    const spawned = host.toys.spawnPicnicScatter(scratchPos, scratchDir, activeIds, host.roomWorld.playArea);
    if (spawned > 0) {
      host.getGimmicks().activate('treat', this.getGimmickCtx(), { phase: 'active', uses: spawned });
      host.audio.playPicnicScatter();
      host.particles.burstSparkles(scratchPos, [0xffe37d, 0x7ef2e4, 0x8ce076, 0xff9ec4], 20);
      host.showBondToast(`🧺 Picnic Time! Favorite snacks scattered for all ${spawned} dinos!`, 2600, {
        tone: 'action',
        iconText: '🧺 🫐 🐟',
      });
      host.updateHintForState();
      if (host.isTabletOverlayActive()) host.updateTabletHint();
    }
  }

  public triggerGatherPose(): void {
    const { host, scratchPos, scratchDir, scratchCarryPos } = this;
    host.audio.unlock();
    if (!this.isPlaydateActive()) return;
    host.getGimmicks().activate('gather_pose', this.getGimmickCtx());

    const activeCam = host.getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = host.playdateDirector.triggerGatherPose(
      this.activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      host.roomWorld.playArea,
      7.2,
    );
    if (slots.length > 0) {
      host.audio.playClapSound();
      const midX = slots.reduce((acc, s) => acc + s.x, 0) / slots.length;
      const midZ = slots.reduce((acc, s) => acc + s.z, 0) / slots.length;
      scratchCarryPos.set(midX, host.roomWorld.playArea.floorY + 0.35, midZ);
      host.particles.burstSparkles(scratchCarryPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 22);
      host.showBondToast(`📸 Gather Pose! Calling all ${slots.length} dinos for a group photo!`, 2600, {
        tone: 'action',
        iconText: '📸 🐾 ✨',
      });
      host.updateHintForState();
      if (host.isTabletOverlayActive()) host.updateTabletHint();
    }
  }

  public captureGroupPhoto(): void {
    const { host } = this;
    host.audio.unlock();
    host.audio.playPhotoShutter();

    if (this.photoFlashEl) {
      this.photoFlashEl.classList.add('flash');
      void this.photoFlashEl.offsetWidth;
      if (this.photoFlashTimer !== null) clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = globalThis.setTimeout(() => {
        this.photoFlashEl?.classList.remove('flash');
        this.photoFlashTimer = null;
      }, 60);
    }

    try {
      const activeCam = host.getActiveTabletCamera();
      host.renderer.render(host.scene, activeCam);
      const glCanvas = host.renderer.domElement;
      const outW = glCanvas.width || window.innerWidth;
      const outH = glCanvas.height || window.innerHeight;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return;

      const camVideo = host.isCameraArActive() ? host.cameraAr.getVideoElement() : null;
      const roomImg =
        host.isPhotoPlayroomActive() || host.isDesktopPhotoBackdropActive()
          ? host.photoPlayroom.getImageElement()
          : null;
      if (camVideo && camVideo.videoWidth > 0 && camVideo.videoHeight > 0) {
        const vw = camVideo.videoWidth;
        const vh = camVideo.videoHeight;
        const scale = Math.max(outW / vw, outH / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.drawImage(camVideo, (outW - dw) * 0.5, (outH - dh) * 0.5, dw, dh);
      } else if (roomImg && roomImg.naturalWidth > 0 && roomImg.naturalHeight > 0) {
        const iw = roomImg.naturalWidth;
        const ih = roomImg.naturalHeight;
        const scale = Math.max(outW / iw, outH / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(roomImg, (outW - dw) * 0.5, (outH - dh) * 0.5, dw, dh);
      }
      ctx.drawImage(glCanvas, 0, 0, outW, outH);

      try {
        host.livingRoomActor.setCapturedPhotoSnapshot(outCanvas.toDataURL('image/jpeg', 0.85));
      } catch {
        // Ignore if tainted canvas
      }

      outCanvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        a.href = url;
        a.download = `ar-dino-playdate-${ts}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        host.showBondToast('📷 Group Photo saved!!', 2200, { tone: 'celebration', iconText: '📷 ✨ 💛' });
      }, 'image/png');
    } catch {
      host.showBondToast('📷 Say cheese!!', 1800, { tone: 'action', iconText: '📷 ✨' });
    }
  }

  public stopBandJamMusic(playFinale: boolean): void {
    const wasActive = this.bandJamSequencer.stop();
    if (playFinale && wasActive) {
      this.bandJamFinaleSpeciesScratch.length = 0;
      for (let i = 0; i < this.activeSlots.length; i++) {
        this.bandJamFinaleSpeciesScratch.push(this.activeSlots[i].speciesId);
      }
      this.host.audio.playBandFinaleCadence(this.bandJamFinaleSpeciesScratch);
    }
  }

  public triggerBandJam(holdPositionOverride?: THREE.Vector3): void {
    const { host, scratchPos, scratchDir, scratchCarryPos } = this;
    host.audio.unlock();
    if (!this.isPlaydateActive()) {
      host.showBondToast('🐾 Invite 2+ dinos for Dino Band Jam!', 2200, { iconText: '🥁 🐾' });
      return;
    }
    if (
      (host.toys.hasActiveBandInstruments() || host.toys.isTambourineActive()) &&
      host.playdateDirector.isBandJamActive(this.activeMembers)
    ) {
      host.getGimmicks().dismiss('band_jam', 'manual_toggle', this.getGimmickCtx());
      host.showBondToast('🥁 Band Jam finale! Great music!!', 2000, { tone: 'info', iconText: '🥁 🎶 ✨' });
      host.updateHintForState();
      if (host.isTabletOverlayActive()) host.updateTabletHint();
      return;
    }
    host.getGimmicks().activate('band_jam', this.getGimmickCtx(), { durationSec: 17.5 });

    const activeCam = host.getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = host.playdateDirector.triggerBandJam(
      this.activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      host.roomWorld.playArea,
      16.5,
    );
    if (slots.length > 0) {
      host.livingRoomController.stopRecordPlayer();
      this.bandJamSequencer.start();

      this.bandStageTargetsPool.length = 0;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        cx += s.x;
        cz += s.z;
        const prof = this.roster.profiles[s.speciesId];
        this.bandStageTargetsPool.push({
          speciesId: s.speciesId,
          slotX: s.x,
          slotZ: s.z,
          faceX: s.faceX,
          faceZ: s.faceZ,
          scale: prof ? getPetScale(prof) : 1,
        });
      }
      const targetsSnapshot = this.bandStageTargetsPool.slice();
      const stageFloorY = host.roomWorld.playArea.floorY;
      void host.toys.ensureBandInstrumentsLoaded().then(() => {
        if (host.playdateDirector.isBandJamActive(this.activeMembers)) {
          host.toys.spawnBandInstruments(targetsSnapshot, stageFloorY);
        }
      });

      if (holdPositionOverride) {
        const yaw = Math.atan2(scratchPos.x - holdPositionOverride.x, scratchPos.z - holdPositionOverride.z);
        host.toys.spawnTambourine(holdPositionOverride, yaw, true);
      }

      scratchCarryPos.set(cx / slots.length, stageFloorY + 0.34, cz / slots.length);
      host.audio.playBandCountIn();
      host.particles.burstMusicalNotes(scratchCarryPos, 8, true);
      host.showBondToast('🥁 Dino Band Jam! Tap any dino or instrument for a Solo Riff!', 2800, {
        tone: 'celebration',
        iconText: '🥁 🐾 🎶',
      });
      host.updateHintForState();
      if (host.isTabletOverlayActive()) host.updateTabletHint();
    }
  }

  public hitBandJamBeat(soloSpeciesId: SpeciesId | null = null): void {
    const { host, scratchPos } = this;
    if (!this.bandJamSequencer.triggerBeat(this.getNowMs(), soloSpeciesId)) return;
    host.audio.unlock();
    const beatNum = host.playdateDirector.getBandBeatCount() + 1;
    const isAccent = soloSpeciesId !== null || beatNum % 4 === 0;
    if (host.toys.isTambourineActive()) {
      host.toys.triggerTambourineBeat(isAccent);
      host.toys.getTambourinePosition(scratchPos);
      host.particles.burstMusicalNotes(scratchPos, isAccent ? 6 : 3, true);
    }
    if (host.toys.hasActiveBandInstruments()) {
      host.toys.pulseBandInstrument(soloSpeciesId, isAccent);
      if (soloSpeciesId !== null) {
        if (host.toys.getBandInstrumentPosition(soloSpeciesId, scratchPos)) {
          host.particles.burstMusicalNotes(scratchPos, 7, true);
        }
      } else {
        for (let i = 0; i < this.activeSlots.length; i++) {
          if (host.toys.getBandInstrumentPosition(this.activeSlots[i].speciesId, scratchPos)) {
            host.particles.burstMusicalNotes(scratchPos, isAccent ? 4 : 2, true);
          }
        }
      }
    }
    if (soloSpeciesId === null) {
      host.audio.playBandConductorAccent(beatNum);
    }
    host.playdateDirector.triggerBandBeat(this.activeMembers, soloSpeciesId);
    if (beatNum > 0 && beatNum % 4 === 0 && this.activeMembers.length >= 2) {
      const res = recordHerdCoopMoment(
        this.roster,
        this.activeMembers[0].speciesId,
        this.activeMembers[1].speciesId,
      );
      if (res.tierUp) {
        const tierLabel = getHerdFamiliarityLabel(res.tier);
        scratchPos.set(host.nestPos.x, host.nestPos.y + 0.45, host.nestPos.z);
        host.particles.burstGoldenHearts(scratchPos, 10);
        host.showBondToast(`💛 Herd Bond Up! ${tierLabel}!`, 2600, {
          tone: 'celebration',
          iconText: '💛 🐾 ✨',
        });
      }
      this.persistActiveRoster();
    }
  }

  private readonly onBandJamStep = (
    p: BandInstrumentLivePose,
    stepEv: Parameters<AudioEngine['playBandStep']>[0],
    curStep: number,
  ): void => {
    const { host, scratchPos } = this;
    host.audio.withWorldSource(p.x, p.y + 0.24, p.z, false, () => {
      host.audio.playBandStep(stepEv);
    });
    if (stepEv.accent && curStep % 4 === 0) {
      host.toys.pulseBandInstrument(p.speciesId, false);
    }
    if (curStep % 8 === 0 && host.toys.getBandInstrumentPosition(p.speciesId, scratchPos)) {
      host.particles.burstMusicalNotes(scratchPos, 2, true);
    }
    if (p.speciesId === 'brachio_baby' && stepEv.bassHz && curStep % 8 === 0) {
      host.toys.spawnStompRipple(p.x, host.roomWorld.playArea.floorY, p.z);
    }
  };

  /** Zero-GC per-frame Band Jam instrument pose & 120 BPM sequencer sync. */
  public stepBandJamFrame(dt: number): void {
    const { host, activeBandLivePoses, bandLivePosePool, bandMouthPosScratch } = this;
    if (!host.toys.hasActiveBandInstruments()) return;

    activeBandLivePoses.length = 0;
    for (let i = 0; i < this.activeSlots.length && i < bandLivePosePool.length; i++) {
      const s = this.activeSlots[i];
      const snapS = s.lastSnapshot;
      if (
        !snapS ||
        (snapS.state !== 'BUDDY_BAND_JAM' && !(s.speciesId === 'ptero_mini' && snapS.state === 'TAKEOFF'))
      ) {
        continue;
      }
      const pose = bandLivePosePool[i];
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
        s.actor.getMouthWorldPosition(bandMouthPosScratch);
        pose.mouthWorldPos = bandMouthPosScratch;
      } else {
        pose.mouthWorldPos = null;
      }
      activeBandLivePoses.push(pose);
    }

    host.toys.syncBandInstruments(dt, activeBandLivePoses, host.roomWorld.playArea.floorY);
    this.bandJamSequencer.step(dt, activeBandLivePoses, this.onBandJamStep);
  }

  // ---- Playdate Roster Toggles ----

  public async togglePlaydateMemberInRoom(speciesId: SpeciesId): Promise<void> {
    const { host, scratchPos } = this;
    host.audio.unlock();
    if (!this.roster.profiles[speciesId]?.hatched) {
      host.showBondToast('🥚 Hatch that egg first to invite them!', 2200, { iconText: '🥚 🐾' });
      return;
    }
    const prevTimer = this.farewellTimers.get(speciesId);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
      this.farewellTimers.delete(speciesId);
    }

    const res = togglePlaydateMember(this.roster, speciesId);
    if (!res.changed) {
      host.showBondToast('🐾 Keep at least 1 dino in your room!', 1900, { iconText: '🐾 💛' });
      return;
    }

    if (res.removed && !host.isMenuShowcaseActive()) {
      const removedId = res.removed;
      const remainingBrains = this.activeSlots.filter((s) => s.speciesId !== removedId).map((s) => s.brain);
      const remainingIds = this.activeSlots.filter((s) => s.speciesId !== removedId).map((s) => s.speciesId);
      host.getGimmicks().transition('playdate_member_removed', {
        activeBrains: this.activeSlots.map((s) => s.brain),
        activeSpeciesIds: remainingIds,
        leadSpeciesId: this.roster.activeSpeciesId,
        isPlaydateActive: remainingBrains.length > 1,
        removedSpeciesId: removedId,
      });
      host.toys.hideBandInstrumentForSpecies(removedId);
      const departing = this.companions.get(removedId);
      if (departing) {
        departing.brain.startBuddyFarewell(host.playerHeadWorld.x, host.playerHeadWorld.z, 0.82);
        host.audio.playWaveHello();
        host.showBondToast(
          `👋 ${getPetDisplayName(departing.brain.profile, true)} waved bye for now!`,
          2000,
          {
            tone: 'info',
            iconText: `👋 ${getSpeciesConfig(removedId).emoji}`,
          },
        );
        this.focusLeadSpecies(this.roster.activeSpeciesId, false);
        this.syncPlaydateUi();
        this.persistActiveRoster();
        const tid = globalThis.setTimeout(() => {
          this.farewellTimers.delete(removedId);
          departing.actor.getHeadWorldPosition(scratchPos);
          host.particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xffffff], 14);
          void this.syncActiveCompanions();
        }, 820);
        this.farewellTimers.set(removedId, tid);
        return;
      }
    }

    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (res.invited && !host.isMenuShowcaseActive()) {
      const arrived = this.companions.get(res.invited);
      if (arrived) {
        arrived.actor.getHeadWorldPosition(scratchPos);
        host.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 20);
        const cfg = getSpeciesConfig(res.invited);
        host.audio.withSpeciesVoice(cfg.voicePitchMultiplier, res.invited === 'ptero_mini', () =>
          host.audio.playChirp(0.95),
        );
        host.showBondToast(
          `🐾 ${getPetDisplayName(arrived.brain.profile, true)} joined the Playdate! (${res.activeIds.length})`,
          2200,
          { tone: 'celebration', iconText: `🐾 ${cfg.emoji} ✨` },
        );
      }
    }
    host.updateHintForState();
    if (host.isTabletOverlayActive()) host.updateTabletHint();
  }

  public async inviteAllPlaydateFriends(): Promise<void> {
    const { host, scratchPos } = this;
    host.audio.unlock();
    if (!canActivatePlaydate(this.roster)) {
      const count = getHatchedSpeciesIds(this.roster).length;
      host.showBondToast(`🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`, 2600, {
        iconText: '🥚 🥚 🐾',
      });
      return;
    }
    for (const tid of this.farewellTimers.values()) clearTimeout(tid);
    this.farewellTimers.clear();
    setPlaydateAll(this.roster);
    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (!host.isMenuShowcaseActive()) {
      scratchPos.set(host.nestPos.x, host.nestPos.y + 0.35, host.nestPos.z);
      host.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 28);
      host.showBondToast(`🐾 Playdate Party! All ${this.activeSlots.length} dinos together!`, 2400, {
        tone: 'celebration',
        iconText: '🐾 ✨ 💛',
      });
    }
    host.updateHintForState();
    if (host.isTabletOverlayActive()) host.updateTabletHint();
  }

  public async setSoloPlaydateMode(): Promise<void> {
    const { host } = this;
    host.audio.unlock();
    for (const tid of this.farewellTimers.values()) clearTimeout(tid);
    this.farewellTimers.clear();
    host.getGimmicks().transition('playdate_solo_exit', {
      activeBrains: this.activeSlots.map((s) => s.brain),
      activeSpeciesIds: [this.roster.activeSpeciesId],
      leadSpeciesId: this.roster.activeSpeciesId,
      isPlaydateActive: false,
    });
    setPlaydateSolo(this.roster, this.roster.activeSpeciesId);
    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (!host.isMenuShowcaseActive()) {
      host.showBondToast(
        `Single Dino Mode — ${getSpeciesConfig(this.roster.activeSpeciesId).shortName}`,
        2000,
        {
          tone: 'info',
          iconText: '🦖 ✨',
        },
      );
    }
    host.updateHintForState();
    if (host.isTabletOverlayActive()) host.updateTabletHint();
  }

  public async togglePlaydateMode(): Promise<boolean> {
    const { host } = this;
    host.audio.unlock();
    if (!canActivatePlaydate(this.roster)) {
      const count = getHatchedSpeciesIds(this.roster).length;
      host.showBondToast(`🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`, 2800, {
        iconText: '🥚 🥚 🐾',
      });
      this.syncPlaydateUi();
      return false;
    }

    const sel = getPlaydateSelectionState(this.roster);
    if (sel.isMulti) {
      await this.setSoloPlaydateMode();
      return false;
    }
    await this.inviteAllPlaydateFriends();
    return this.isPlaydateActive();
  }

  // ---- Species Switching, Multi-Kid Profiles, Egg Reset, Bedtime & Offscreen Recall ----

  public async switchSpecies(nextId: SpeciesId): Promise<void> {
    if (this.isSwitchingSpecies) return;
    if (nextId === this.roster.activeSpeciesId && this.activeSlots.some((s) => s.speciesId === nextId)) {
      return;
    }
    const { host, scratchPos, scratchDir } = this;
    this.isSwitchingSpecies = true;
    try {
      this.persistActiveRoster();
      const nextProfile = this.roster.profiles[nextId] ?? createInitialProfileForSpecies(nextId);

      // In Playdate Mode, tapping a dino ALREADY in the room focuses it as Lead Dino!
      if (
        this.isPlaydateActive() &&
        nextProfile.hatched &&
        this.activeSlots.some((s) => s.speciesId === nextId)
      ) {
        await this.ensureSlot(nextId);
        this.focusLeadSpecies(nextId, true);
        host.getGimmicks().transition('playdate_focus_switch', this.getGimmickCtx());
        if (host.getDesktopHud().getActiveTool() !== 'bubbles') host.getDesktopHud().setActiveTool('hand');
        if (host.getHandheldHud().getActiveTool() !== 'bubbles') host.getHandheldHud().setActiveTool('hand');
        const slot = this.companions.get(nextId);
        if (slot) {
          slot.actor.getHeadWorldPosition(scratchPos);
          host.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 12);
          host.audio.playChirp(0.9);
        }
        host.updateHintForState();
        return;
      }

      const targetSlot = await this.ensureSlot(nextId);
      targetSlot.actor.resetVisualScale();

      host.getGimmicks().transition('species_switch', this.getGimmickCtx());
      host.clearHeldItem();
      if (this.roster.displayMode === 'custom') {
        this.roster.displayMode = 'single';
        this.roster.playdateMembers = [nextId];
      }

      this.roster.activeSpeciesId = nextId;
      this.roster.profiles[nextId] = nextProfile;

      const nestFloorY = Number.isFinite(host.nestPos.y) ? host.nestPos.y : host.roomWorld.playArea.floorY;
      targetSlot.brain.setNestPosition(host.nestPos.x, nestFloorY, host.nestPos.z);
      let sparkleX = host.nestPos.x;
      let sparkleY = nestFloorY;
      let sparkleZ = host.nestPos.z;
      if (
        nextProfile.hatched &&
        (host.isArActive() || host.isCameraArActive()) &&
        Math.hypot(host.playerHeadWorld.x - host.nestPos.x, host.playerHeadWorld.z - host.nestPos.z) > 1.8
      ) {
        const cam = host.isArActive() ? host.renderer.xr.getCamera() : host.camera;
        cam.getWorldDirection(scratchDir);
        const hLen = Math.hypot(scratchDir.x, scratchDir.z);
        const fx = hLen > 0.05 ? scratchDir.x / hLen : 0;
        const fz = hLen > 0.05 ? scratchDir.z / hLen : -1;
        const clampedSpawn = clampToPlayArea(
          host.roomWorld.playArea,
          host.playerHeadWorld.x + fx * 1.05,
          host.playerHeadWorld.z + fz * 1.05,
        );
        targetSlot.brain.x = clampedSpawn.x;
        targetSlot.brain.y = host.roomWorld.playArea.floorY;
        targetSlot.brain.z = clampedSpawn.z;
        sparkleX = clampedSpawn.x;
        sparkleY = host.roomWorld.playArea.floorY;
        sparkleZ = clampedSpawn.z;
      }

      if (nextProfile.hatched && targetSlot.brain.state === 'EGG_IDLE') {
        targetSlot.brain.state = 'HAPPY_HOP';
      }
      await this.syncActiveCompanions();

      host.getDesktopHud().setHandPerchOffered('right', false);
      host.getDesktopHud().setHandPerchOffered('left', false);
      host.getDesktopHud().setActiveTool('hand');
      host.clearTabletScreenPerchOffer();
      host.getHandheldHud().setActiveTool('hand');
      this.persistActiveRoster();

      if (host.isMenuShowcaseActive()) {
        host.onShowcaseSpeciesChanged();
      } else {
        scratchPos.set(sparkleX, sparkleY + 0.28, sparkleZ);
        host.particles.burstSparkles(scratchPos, SPECIES_SWITCH_SPARKLES[nextId], 24);
        host.audio.withSpecies(nextId, () => {
          host.audio.playChirp(0.95);
        });
      }
      host.updateHintForState();
    } catch (err) {
      console.error('Failed to switch dinosaur species:', err);
    } finally {
      this.isSwitchingSpecies = false;
    }
  }

  public async applyActivePlayerProfile(): Promise<void> {
    const { host } = this;
    host.getGimmicks().transition('profile_reset', this.getGimmickCtx());
    host.clearHeldItem();

    const activeKid = getActivePlayerProfile(host.profilesState);
    this.roster = activeKid.roster;
    const winter = host.isWinterSeasonActive();

    for (const [sid, slot] of this.companions.entries()) {
      const kidPet = this.roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
      this.roster.profiles[sid] = kidPet;
      slot.brain = new PetBrain(
        kidPet,
        { x: host.nestPos.x, z: host.nestPos.z },
        host.roomWorld.playArea.floorY,
      );
      slot.lastSnapshot = null;
      slot.thoughtBubble.root.visible = false;
      slot.actor.resetVisualScale();
      slot.actor.applyWearables(
        getEffectiveEquippedWearable(kidPet.equippedHat, winter),
        getEffectiveEquippedWearable(kidPet.equippedNeck, winter),
        getEffectiveEquippedWearable(kidPet.equippedFace, winter),
      );
    }

    await this.ensureSlot(this.roster.activeSpeciesId);
    await this.syncActiveCompanions();

    host.getDesktopHud().setHandPerchOffered('right', false);
    host.getDesktopHud().setHandPerchOffered('left', false);
    host.getDesktopHud().setActiveTool('hand');
    host.getHandheldHud().setScreenPerchActive(false);
    host.getHandheldHud().setActiveTool('hand');
    host.getEntryScreen().syncPlayerProfiles(host.profilesState);
    host.getEntryScreen().syncRoster(this.roster);
    host.getDesktopHud().syncRosterNames(this.roster);
    this.syncPlaydateUi();
    host.updateHintForState();

    if (host.isMenuShowcaseActive()) {
      host.onShowcaseSpeciesChanged();
    }
  }

  public async switchPlayerProfile(profileId: string): Promise<void> {
    this.host.audio.unlock();
    if (profileId === this.host.profilesState.activeProfileId) return;
    this.persistActiveRoster();
    if (!setActivePlayerProfile(this.host.profilesState, profileId)) return;
    savePlayerProfiles(this.host.storage, this.host.profilesState);
    await this.applyActivePlayerProfile();
  }

  public async handleCreateProfile(input: {
    name: string;
    avatar: ProfileAvatarId;
    colorHex: string;
  }): Promise<void> {
    this.host.audio.unlock();
    this.persistActiveRoster();
    const created = createPlayerProfile(this.host.profilesState, input);
    if (!created) return;
    savePlayerProfiles(this.host.storage, this.host.profilesState);
    await this.applyActivePlayerProfile();
  }

  public handleUpdateProfile(
    profileId: string,
    patch: { name: string; avatar: ProfileAvatarId; colorHex: string },
  ): void {
    this.host.audio.unlock();
    if (!updatePlayerProfile(this.host.profilesState, profileId, patch)) return;
    savePlayerProfiles(this.host.storage, this.host.profilesState);
    this.host.getEntryScreen().syncPlayerProfiles(this.host.profilesState);
  }

  public async handleDeleteProfile(profileId: string): Promise<boolean> {
    this.host.audio.unlock();
    this.persistActiveRoster();
    const wasActive = profileId === this.host.profilesState.activeProfileId;
    const deleted = deletePlayerProfile(this.host.profilesState, profileId);
    if (!deleted) return false;
    savePlayerProfiles(this.host.storage, this.host.profilesState);
    if (wasActive) {
      await this.applyActivePlayerProfile();
    } else {
      this.host.getEntryScreen().syncPlayerProfiles(this.host.profilesState);
    }
    return true;
  }

  public handleRenamePet(speciesId: SpeciesId, nickname: string | null): void {
    const { host } = this;
    host.audio.unlock();
    const clean = sanitizePetNickname(nickname);
    const prof = this.roster.profiles[speciesId] ?? createInitialProfileForSpecies(speciesId);
    prof.nickname = clean;
    this.roster.profiles[speciesId] = prof;
    const slot = this.companions.get(speciesId);
    if (slot) {
      slot.brain.profile.nickname = clean;
    }
    if (speciesId === this.roster.activeSpeciesId) {
      this.brain.profile.nickname = clean;
    }
    this.persistActiveRoster();
    host.getEntryScreen().syncRoster(this.roster);
    host.getDesktopHud().syncRosterNames(this.roster);
    host.updateHintForState();
    host.audio.withSpecies(speciesId, () => {
      host.audio.playChirp(0.95);
    });
    if (host.isMenuShowcaseActive() && speciesId === this.roster.activeSpeciesId) {
      host.triggerMenuShowcaseGreet(false);
    }
  }

  /** Calls the lead dino (and all active Playdate buddies into cuddle-pile slots) to sleep in the Cozy Nest. */
  public callDinosToBedtime(): void {
    const { host } = this;
    host.getGimmicks().transition('bedtime', this.getGimmickCtx());
    host.clearHeldItem();
    if (host.getDesktopHud().getActiveTool() !== 'hand') host.getDesktopHud().setActiveTool('hand');
    if (host.getHandheldHud().getActiveTool() !== 'hand') host.getHandheldHud().setActiveTool('hand');
    if (this.isPlaydateActive()) {
      host.playdateDirector.syncNapOffsets(this.activeMembers);
      if (this.brain.state !== 'SLEEPING') {
        this.brain.toggleNap(host.roomWorld.playArea);
      }
      host.playdateDirector.notifyContagiousYawn(this.activeMembers, this.roster.activeSpeciesId, true);
      for (let i = 0; i < this.activeSlots.length; i++) {
        const sb = this.activeSlots[i].brain;
        if (sb.profile.hatched && !sb.isHeadingToSleep()) {
          sb.toggleNap(host.roomWorld.playArea);
        }
      }
    } else if (this.brain.state !== 'SLEEPING') {
      this.brain.toggleNap(host.roomWorld.playArea);
    }
  }

  public resetEgg(targetSpeciesId?: SpeciesId): void {
    const { host, scratchPos } = this;
    const targetSid = targetSpeciesId ?? this.roster.activeSpeciesId;
    const isLeadTarget = targetSid === this.roster.activeSpeciesId;
    const fresh = createInitialProfileForSpecies(targetSid);
    this.roster.profiles[targetSid] = fresh;

    const targetSlot = this.companions.get(targetSid);
    if (targetSlot) {
      Object.assign(targetSlot.brain.profile, fresh);
      targetSlot.brain.resetToEgg({ x: host.nestPos.x, z: host.nestPos.z }, host.nestPos.y);
      targetSlot.actor.applyWearables(null, null, null);
      targetSlot.actor.resetVisualScale();
      targetSlot.thoughtBubble.root.visible = false;
      targetSlot.lastSnapshot = null;
    }

    if (isLeadTarget) {
      Object.assign(this.brain.profile, fresh);
      this.brain.resetToEgg({ x: host.nestPos.x, z: host.nestPos.z }, host.nestPos.y);
      this.actor.applyWearables(null, null, null);
      this.actor.resetVisualScale();
      host.getGimmicks().transition('egg_reset', this.getGimmickCtx());
      host.clearHeldItem();
      host.eggNest.interactions.resetForSpeciesSwitch();
      host.eggNest.setHatchedImmediate(false);
      host.getDesktopHud().setActiveTool('hand');
      host.getHandheldHud().setActiveTool('hand');
    }

    if (!canActivatePlaydate(this.roster)) {
      this.roster.displayMode = 'single';
    }

    this.persistActiveRoster();
    void this.syncActiveCompanions();
    host.getEntryScreen().syncRoster(this.roster);
    host.getDesktopHud().syncRosterNames(this.roster);
    this.syncPlaydateUi();
    this.syncBondVisuals();

    if (isLeadTarget) {
      scratchPos.copy(host.eggNest.root.position);
      scratchPos.y += 0.16;
      host.particles.burstSparkles(scratchPos, [0xffe49e, 0x8ef5e8, 0xffffff], 18);
      host.audio.playEggTap(0.2);
    }

    host.updateHintForState();
  }

  public syncCalendarNow(now: Date = new Date()): void {
    for (const slot of this.companions.values()) {
      slot.brain.syncCalendarNow(now);
    }
    this.persistActiveRoster();
    this.syncBondVisuals();
  }

  public callDinoFromOffscreenBubble(sid: SpeciesId): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    host.audio.unlock();
    const slot = this.getActiveSlotBySpecies(sid) ?? this.companions.get(sid);
    if (!slot) return;
    const sb = slot.brain;
    const cfg = getSpeciesConfig(sid);
    const petName = getPetDisplayName(sb.profile, true);

    if (this.isPlaydateActive() && sb.isHatchedAndReady()) {
      this.focusLeadSpecies(sid, true);
    }

    host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const floorY = host.roomWorld.playArea.floorY;
    const front = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, floorY, 1.05);
    host.roomWorld.ensureArPlaypenIncludes(front.x, front.z, sb.x, sb.z);

    host.audio.withSpeciesAndPosition(sid, sb.x, sb.y + 0.25, sb.z, false, () => {
      host.audio.playChirp(0.98);
    });

    const inLiveAr = host.isArActive() || host.isCameraArActive();
    if (sb.state === 'EGG_IDLE') {
      if (inLiveAr && !host.isArNestPlaced()) {
        host.nestPos.x = front.x;
        host.nestPos.y = floorY;
        host.nestPos.z = front.z;
        host.eggNest.setPosition(front.x, floorY, front.z);
        sb.setNestPosition(front.x, floorY, front.z);
      } else if (!inLiveAr) {
        host.controls.target.set(host.nestPos.x, host.nestPos.y + 0.24, host.nestPos.z);
      }
      scratchPos.set(host.nestPos.x, host.nestPos.y + 0.24, host.nestPos.z);
      host.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
      host.showBondToast(
        inLiveAr && host.isArNestPlaced()
          ? `🥚 ${petName}'s egg is waiting in your Cozy Nest!`
          : `🥚 Here's ${petName}'s egg! Tap to hatch!`,
        2200,
        { tone: 'info', iconText: '🥚 👆' },
      );
      return;
    }

    if (cfg.locomotionMode === 'flying') {
      const hoverY = Math.max(floorY + 0.65, Math.min(floorY + 1.45, scratchCamPos.y - 0.12));
      sb.triggerClapRecall(host.roomWorld.playArea, { x: front.x, z: front.z }, hoverY);
    } else {
      sb.beckonTo(host.roomWorld.playArea, front.x, front.z);
    }

    scratchPos.set(front.x, floorY + 0.18, front.z);
    host.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
    host.audio.playUiPop(1.1);
    host.showBondToast(`✨ Calling ${petName} over!`, 1800, { tone: 'info', iconText: '🐾 ✨' });
  }

  /** Pre-bound companion pool port shared by InputDirector, XrInteractionController, BrainEventRouter & WorldHotspots. */
  public getBindings() {
    return {
      getRoster: () => this.roster,
      getLeadBrain: () => this.brain,
      getLeadActor: () => this.actor,
      getActiveSlots: () => this.activeSlots,
      getActiveMembers: () => this.activeMembers,
      getCompanionBySpecies: (sid: SpeciesId) => this.companions.get(sid),
      getActiveSlotBySpecies: (sid: SpeciesId) => this.getActiveSlotBySpecies(sid),
      findActiveCompanionByPoint: (worldPoint: THREE.Vector3, out?: CompanionZoneHit) =>
        this.findByPoint(worldPoint, out),
      findActiveCompanionByPetRay: (rc: THREE.Raycaster, out?: CompanionZoneHit) =>
        this.findByPetRay(rc, out),
      findActiveCompanionByHitRay: (rc: THREE.Raycaster) => this.findByHitRay(rc),
      isPlaydateActive: () => this.isPlaydateActive(),
      isBandJamMusicActive: () => this.bandJamSequencer.isActive(),
      getGimmickCtx: () => this.getGimmickCtx(),
      focusLeadSpecies: (sid: SpeciesId, pulseHalo?: boolean) => this.focusLeadSpecies(sid, pulseHalo),
      switchSpecies: (sid: SpeciesId) => this.switchSpecies(sid),
      togglePlaydateMode: () => this.togglePlaydateMode(),
      togglePlaydateMemberInRoom: (sid: SpeciesId) => this.togglePlaydateMemberInRoom(sid),
      triggerPicnicScatter: (originOverride?: THREE.Vector3) => this.triggerPicnicScatter(originOverride),
      triggerGatherPose: () => this.triggerGatherPose(),
      triggerBandJam: (holdPositionOverride?: THREE.Vector3) => this.triggerBandJam(holdPositionOverride),
      hitBandJamBeat: (soloSpeciesId?: SpeciesId | null) => this.hitBandJamBeat(soloSpeciesId),
      stopBandJamMusic: (playFinale: boolean) => this.stopBandJamMusic(playFinale),
      callDinosToBedtime: () => this.callDinosToBedtime(),
      syncPlaydateUi: () => this.syncPlaydateUi(),
      persistActiveRoster: () => this.persistActiveRoster(),
    };
  }
}
