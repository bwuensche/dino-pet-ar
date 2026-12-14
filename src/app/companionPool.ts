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
 *  - Group moments (`triggerPartyChorus`, `triggerPicnicScatter`, `triggerGatherPose`, `captureGroupPhoto`)
 *  - Cozy Nest bond visual sync, Bedtime tuck-in, Off-screen Peek-a-Boo recall, and zero-GC
 *    ray/point companion hit queries (`findByPetRay`, `findByHitRay`, `findByPoint`).
 */

import * as THREE from 'three';
import type { BondPillar } from '../core/domain/bondingV3.ts';
import type { GimmickCoordinator, GimmickTransitionContext } from '../core/gameplay/gimmickCoordinator.ts';
import { PetBrain } from '../core/brain/petBrain.ts';
import {
  getBondProgress,
  isMusicalRainbowBallUnlocked,
  isXylophoneUnlocked,
} from '../core/domain/bondProgression.ts';
import {
  createInitialProfileForSpecies,
  getPetDisplayName,
  sanitizePetNickname,
} from '../core/domain/petState.ts';
import { getEffectiveOutfit } from '../core/domain/wearables.ts';
import type { PlaydateMember } from '../core/gameplay/playdateDirector.ts';
import {
  canActivatePlaydate,
  getActiveCompanionIds,
  getHatchedSpeciesIds,
  getPlaydateSelectionState,
  setPlaydateAll,
  setPlaydateSolo,
  togglePlaydateMember,
} from '../core/gameplay/playdateRoster.ts';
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
} from '../core/persistence/saveStore.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot, computeScreenFramedFishThrow } from '../core/input/tabletGestures.ts';
import { DinoActor } from '../render/dino/dinoActor.ts';
import type { SharedPrototypeRegistry } from '../render/scene/sharedPrototypeRegistry.ts';
import { ThoughtBubble3D } from '../render/xrUi/thoughtBubble3D.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import type { StampCardModal } from '../ui/stampCardModal.ts';
import {
  createScratchCameraBasis,
  fillPerspectiveCameraBasis,
  type ArHardwarePort,
  type CompanionPoolPort,
  type CompanionSlot,
  type CompanionZoneHit,
  type LivingRoomPort,
  type PlayroomActionsPort,
  type RenderContextPort,
  type ScreenOverlaysPort,
  type SessionPort,
  type WorldSubsystemsPort,
  type XrInteractionsPort,
} from './playroomRuntime.ts';

const EMPTY_STAMPS: readonly BondPillar[] = [];

const SPECIES_SWITCH_SPARKLES: Record<SpeciesId, number[]> = {
  rex_baby: [0x45b7aa, 0xffe37d, 0xffffff],
  ptero_mini: [0xd69e2e, 0xc98b44, 0xffffff],
  trike_baby: [0xd86e46, 0xf0c975, 0xffffff],
  brachio_baby: [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff],
};

export interface CompanionPoolHost {
  readonly render: Pick<RenderContextPort, 'scene' | 'renderer' | 'camera' | 'controls' | 'storage'>;
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'eggNest'
    | 'nestInteractions'
    | 'toys'
    | 'toySims'
    | 'particles'
    | 'audio'
    | 'playdateDirector'
    | 'playerHeadWorld'
    | 'nestPos'
    | 'isWinterSeasonActive'
  >;
  readonly livingRoom: Pick<LivingRoomPort, 'livingRoomActor'>;
  readonly ar: Pick<ArHardwarePort, 'quickRing' | 'cameraAr' | 'photoPlayroom'>;
  readonly overlays: Pick<ScreenOverlaysPort, 'triggerPhotoFlash'>;
  readonly gimmicks: GimmickCoordinator;
  readonly session: Pick<
    SessionPort,
    | 'isMenuShowcaseActive'
    | 'isWebXrActive'
    | 'isCameraArActive'
    | 'isPhotoPlayroomActive'
    | 'isDesktopPhotoBackdropActive'
    | 'isHandheldOverlayActive'
    | 'isArNestPlaced'
    | 'getActiveTabletCamera'
    | 'getActiveCameraBasis'
    | 'syncScreenPerchOffer'
    | 'handleShowcaseSpeciesChanged'
    | 'triggerMenuShowcaseGreet'
  >;
  readonly actions: Pick<PlayroomActionsPort, 'showBondToast' | 'updateHintForState' | 'updateTabletHint'>;
  readonly xr: Pick<XrInteractionsPort, 'clearHeldItem'>;
  readonly entryScreen: Pick<
    EntryScreen,
    'setActiveSpecies' | 'syncRoster' | 'syncPlaydateState' | 'syncPlayerProfiles'
  >;
  readonly hud: Pick<
    PlayroomHud,
    | 'setActiveSpecies'
    | 'setActiveTool'
    | 'getActiveTool'
    | 'setHandPerchOffered'
    | 'setScreenPerchActive'
    | 'syncRosterNames'
    | 'syncPlaydateState'
    | 'syncProfileUnlocks'
  >;
  readonly stampCard: Pick<StampCardModal, 'refreshIfOpen'>;
}

export interface CompanionPoolOptions {
  readonly profilesState: PlayerProfilesSave;
  readonly qaBondLevelOverride: number | null;
  readonly initialSlot: CompanionSlot;
  readonly prototypes: SharedPrototypeRegistry;
  readonly warmUpShaders: (targetObj: THREE.Object3D) => Promise<void>;
  /** Optional factory override for headless Vitest unit tests (avoids loading real .glb files). */
  readonly createSlotFactory?: (
    sid: SpeciesId,
    profile: PetRosterSave['profiles'][SpeciesId],
  ) => Promise<CompanionSlot>;
}

export class CompanionPool implements CompanionPoolPort {
  public roster: PetRosterSave;
  public brain: PetBrain;
  public actor: DinoActor;
  public readonly companions = new Map<SpeciesId, CompanionSlot>();
  public activeSlots: CompanionSlot[];
  public activeMembers: PlaydateMember[];

  private isSwitchingSpecies = false;
  private readonly farewellTimers = new Map<SpeciesId, ReturnType<typeof setTimeout>>();

  // Primitive dirty-check cache for zero-GC steady-state syncBondVisuals()
  private lastBondSyncLead: SpeciesId | null = null;
  private lastBondSyncSlotCount = -1;
  private lastBondSyncHatchedMask = -1;
  private lastBondSyncTotalXp = -1;
  private lastBondSyncTotalStamps = -1;
  private lastBondSyncReunionBank = -1;
  private lastBondSyncShowcase: boolean | null = null;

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

  constructor(
    private readonly host: CompanionPoolHost,
    private readonly opts: CompanionPoolOptions,
  ) {
    this.roster = getActivePlayerProfile(opts.profilesState).roster;
    this.brain = opts.initialSlot.brain;
    this.actor = opts.initialSlot.actor;
    this.companions.set(opts.initialSlot.speciesId, opts.initialSlot);
    this.activeSlots = [opts.initialSlot];
    this.activeMembers = [{ speciesId: opts.initialSlot.speciesId, brain: opts.initialSlot.brain }];
    this.gimmickCtxScratch = {
      activeBrains: this.gimmickActiveBrainsScratch,
      activeSpeciesIds: this.gimmickActiveSpeciesScratch,
      leadSpeciesId: this.roster.activeSpeciesId,
      isPlaydateActive: false,
    };
  }

  public dispose(): void {
    for (const tid of this.farewellTimers.values()) {
      clearTimeout(tid);
    }
    this.farewellTimers.clear();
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
    return !this.host.session.isMenuShowcaseActive() && this.activeSlots.length > 1;
  }

  public persistActiveRoster(): void {
    for (const [sid, slot] of this.companions.entries()) {
      this.roster.profiles[sid] = slot.brain.profile;
    }
    this.roster.profiles[this.roster.activeSpeciesId] = this.brain.profile;
    getActivePlayerProfile(this.opts.profilesState).roster = this.roster;
    if (this.opts.qaBondLevelOverride === null) {
      savePlayerProfiles(this.host.render.storage, this.opts.profilesState);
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
    this.host.livingRoom.livingRoomActor.setPortraitSpecies(leadId, otherHatched ?? fallbackBuddy);
  }

  public syncBondVisuals(): void {
    const { host, scratchPos } = this;
    const leadId = this.roster.activeSpeciesId;
    const showcaseActive = host.session.isMenuShowcaseActive();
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
    const bloomRes = host.world.nestInteractions.syncProgression(
      anyHatched,
      bestNestLevel,
      bestNestKeepsake,
      false,
    );
    host.world.eggNest.setBondVisuals(
      anyHatched,
      bestNestLevel,
      bestNestProgress,
      bestNestKeepsake,
      leadV3?.stampsToday ?? EMPTY_STAMPS,
      reunionBank > 0,
    );
    if (bloomRes.newlyBloomedTier !== null && !showcaseActive) {
      host.world.audio.world.playNestBloomFanfare();
      scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.14, host.world.nestPos.z);
      host.world.particles.burstSparkles(scratchPos, [0xffe066, 0x62d9cb, 0xff9a8b, 0xc084fc], 24);
      host.world.particles.burstGoldenHearts(scratchPos, 8);
      for (let i = 0; i < this.activeSlots.length; i++) {
        this.activeSlots[i].brain.reactToNestInteraction('bloom', host.world.roomWorld.playArea);
      }
      host.actions.showBondToast(`🌿 Cozy Nest bloomed to Lv ${bloomRes.newlyBloomedTier}!`, 3200, {
        tone: 'celebration',
        iconText: '🌿 🪺 ✨',
      });
    } else if (bloomRes.newlyBloomedCharm && !showcaseActive) {
      host.world.audio.world.playNestKeepsakeChime();
      host.world.eggNest.getHotspotWorldPosition('keepsake_nook', 0, scratchPos);
      host.world.particles.burstSparkles(scratchPos, [0xffe066, 0x67e8f9, 0xffffff], 14);
    }
    host.ar.quickRing.setBondProgress(p.level, p.progress01);
    host.ar.quickRing.setXylophoneUnlocked(isXylophoneUnlocked(p.level));
    host.world.toys.setMusicalRainbowBallEnabled(isMusicalRainbowBallUnlocked(p.level));
    host.stampCard.refreshIfOpen(this.brain.profile, this.roster);
  }

  public syncPlaydateUi(): void {
    const sel = getPlaydateSelectionState(this.roster);
    const active = sel.isMulti && this.brain.profile.hatched;
    this.host.entryScreen.syncPlaydateState(
      active,
      sel.hatchedIds.length,
      sel.activeIds,
      sel.hatchedIds,
      sel.leadId,
    );
    this.host.hud.syncPlaydateState(active, sel.hatchedIds.length, sel.activeIds, sel.hatchedIds, sel.leadId);
    this.host.ar.quickRing.setPlaydateActive(active);
    this.host.ar.quickRing.setPlaydateRosterState(sel.hatchedIds, sel.activeIds);
  }

  public async ensureSlot(sid: SpeciesId): Promise<CompanionSlot> {
    const { host } = this;
    const existing = this.companions.get(sid);
    const prof = this.roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
    this.roster.profiles[sid] = prof;
    const winter = host.world.isWinterSeasonActive();

    const outfit = getEffectiveOutfit(prof, winter);
    if (existing) {
      if (!existing.actor.isLoadedForSpecies(sid)) {
        await existing.actor.reloadSpecies(sid, outfit.hat, outfit.neck, outfit.face);
        await this.opts.warmUpShaders(existing.actor.root);
      }
      existing.actor.applyWearables(outfit.hat, outfit.neck, outfit.face);
      return existing;
    }

    if (this.opts.createSlotFactory) {
      const slot = await this.opts.createSlotFactory(sid, prof);
      this.companions.set(sid, slot);
      return slot;
    }

    const cfg = getSpeciesConfig(sid);
    const newActor = new DinoActor(host.render.scene, { prototypes: this.opts.prototypes });
    await newActor.load(cfg.modelPath, sid);
    newActor.applyWearables(outfit.hat, outfit.neck, outfit.face);
    await this.opts.warmUpShaders(newActor.root);
    const newThought = new ThoughtBubble3D(host.render.scene);
    const newBrain = new PetBrain(
      prof,
      { x: host.world.nestPos.x, z: host.world.nestPos.z },
      host.world.roomWorld.playArea.floorY,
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
    host.world.audio.setSpecies(sid);
    host.ar.quickRing.setSpeciesMode(sid);
    host.world.eggNest.setSpeciesTint(cfg.eggTintHex);
    if (changed) {
      host.world.nestInteractions.resetForSpeciesSwitch();
    }
    host.world.eggNest.setHatchedImmediate(this.brain.profile.hatched || this.isPlaydateActive());
    host.entryScreen.setActiveSpecies(sid);
    host.hud.setActiveSpecies(sid);
    if (changed && pulseHalo && this.isPlaydateActive()) {
      slot.actor.pulseLeadFocusHalo(cfg.accentHex);
    }
    this.syncPlaydateUi();
    this.syncBondVisuals();
    this.persistActiveRoster();
  }

  public async syncActiveCompanions(): Promise<void> {
    const { host } = this;
    const desiredIds = host.session.isMenuShowcaseActive()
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
          host.world.roomWorld.playArea,
          host.world.nestPos.x + Math.cos(ang) * offR,
          host.world.nestPos.z + Math.sin(ang) * offR,
        );
        slot.brain.setNestPosition(
          host.world.nestPos.x,
          host.world.roomWorld.playArea.floorY,
          host.world.nestPos.z,
        );
        slot.brain.x = clamped.x;
        slot.brain.z = clamped.z;
        slot.brain.y = host.world.roomWorld.playArea.floorY;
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
    host.world.playdateDirector.syncNapOffsets(this.activeMembers);
    this.focusLeadSpecies(this.roster.activeSpeciesId, false);
    host.entryScreen.syncRoster(this.roster);
    host.hud.syncRosterNames(this.roster);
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
    if (!this.isPlaydateActive()) {
      host.gimmicks.activate('trick', this.getGimmickCtx());
      this.brain.performTrick('happy_dance');
      return;
    }
    host.gimmicks.activate('party_chorus', this.getGimmickCtx());
    const joined = host.world.playdateDirector.triggerCopycatTricks(
      this.activeMembers,
      'happy_dance',
      this.roster.activeSpeciesId,
    ).joined;
    if (joined > 0) {
      host.actions.showBondToast(`🎉 Party Dance! All ${joined} dinos dancing together!`, 2400, {
        tone: 'celebration',
        iconText: '🎉 🐾 🎶',
      });
      this.persistActiveRoster();
    }
  }

  public triggerPicnicScatter(originOverride?: THREE.Vector3): void {
    const { host, scratchPos, scratchDir } = this;
    if (!this.isPlaydateActive()) return;
    host.gimmicks.activate('treat', this.getGimmickCtx(), {
      phase: 'active',
      uses: Math.max(1, this.activeSlots.length),
    });

    const activeCam = host.session.getActiveTabletCamera();
    if (originOverride) {
      scratchPos.copy(originOverride);
    } else {
      activeCam.getWorldPosition(scratchPos);
      scratchPos.y = Math.max(host.world.roomWorld.playArea.floorY + 0.85, scratchPos.y - 0.15);
    }
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const activeIds = this.activeSlots.filter((s) => s.brain.isHatchedAndReady()).map((s) => s.speciesId);
    let fishOverride: {
      origin: { x: number; y: number; z: number };
      velocity: { x: number; y: number; z: number };
    } | null = null;
    if (
      !originOverride &&
      activeIds.includes('ptero_mini') &&
      (!host.session.isWebXrActive() || host.session.isHandheldOverlayActive())
    ) {
      const { scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const camBasis = fillPerspectiveCameraBasis(
        activeCam,
        scratchCamPos,
        scratchCamFwd,
        scratchCamRight,
        scratchCamUp,
        createScratchCameraBasis(),
      );
      const framed = computeScreenFramedFishThrow({
        camera: camBasis,
        floorY: host.world.roomWorld.playArea.floorY,
        roomBounds: host.world.roomWorld.tier === 'ar_playpen' ? null : host.world.roomWorld.playArea,
      });
      fishOverride = { origin: framed.origin, velocity: framed.velocity };
    }
    const spawned = host.world.toySims.treats.spawnPicnicScatter(
      scratchPos.x,
      scratchPos.y,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      activeIds,
      host.world.roomWorld.playArea,
      fishOverride,
    );
    if (spawned > 0) {
      host.gimmicks.activate('treat', this.getGimmickCtx(), { phase: 'active', uses: spawned });
      host.world.audio.toys.playPicnicScatter();
      host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0x7ef2e4, 0x8ce076, 0xff9ec4], 20);
      host.actions.showBondToast(
        `🧺 Picnic Time! Favorite snacks scattered for all ${spawned} dinos!`,
        2600,
        {
          tone: 'action',
          iconText: '🧺 🫐 🐟',
        },
      );
      host.actions.updateHintForState();
      if (host.session.isHandheldOverlayActive()) host.actions.updateTabletHint();
    }
  }

  public triggerGatherPose(): void {
    const { host, scratchPos, scratchDir, scratchCarryPos } = this;
    if (!this.isPlaydateActive()) return;
    host.gimmicks.activate('gather_pose', this.getGimmickCtx());

    const activeCam = host.session.getActiveTabletCamera();
    activeCam.getWorldPosition(scratchPos);
    activeCam.getWorldDirection(scratchDir);
    scratchDir.y = 0;
    if (scratchDir.lengthSq() < 1e-4) scratchDir.set(0, 0, -1);
    else scratchDir.normalize();

    const slots = host.world.playdateDirector.triggerGatherPose(
      this.activeMembers,
      scratchPos.x,
      scratchPos.z,
      scratchDir.x,
      scratchDir.z,
      host.world.roomWorld.playArea,
      7.2,
    );
    if (slots.length > 0) {
      host.world.audio.gimmicks.playClapSound();
      const midX = slots.reduce((acc, s) => acc + s.x, 0) / slots.length;
      const midZ = slots.reduce((acc, s) => acc + s.z, 0) / slots.length;
      scratchCarryPos.set(midX, host.world.roomWorld.playArea.floorY + 0.35, midZ);
      host.world.particles.burstSparkles(scratchCarryPos, [0xffd84d, 0x9bf6ff, 0xff9ec4, 0xffffff], 22);
      host.actions.showBondToast(
        `📸 Gather Pose! Calling all ${slots.length} dinos for a group photo!`,
        2600,
        {
          tone: 'action',
          iconText: '📸 🐾 ✨',
        },
      );
      host.actions.updateHintForState();
      if (host.session.isHandheldOverlayActive()) host.actions.updateTabletHint();
    }
  }

  public captureGroupPhoto(): void {
    const { host } = this;
    host.world.audio.world.playPhotoShutter();

    host.overlays.triggerPhotoFlash();

    try {
      const activeCam = host.session.getActiveTabletCamera();
      host.render.renderer.render(host.render.scene, activeCam);
      const glCanvas = host.render.renderer.domElement;
      const outW = glCanvas.width || window.innerWidth;
      const outH = glCanvas.height || window.innerHeight;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return;

      const camVideo = host.session.isCameraArActive() ? host.ar.cameraAr.getVideoElement() : null;
      const roomImg =
        host.session.isPhotoPlayroomActive() || host.session.isDesktopPhotoBackdropActive()
          ? host.ar.photoPlayroom.getImageElement()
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
        host.livingRoom.livingRoomActor.setCapturedPhotoSnapshot(outCanvas.toDataURL('image/jpeg', 0.85));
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
        host.actions.showBondToast('📷 Group Photo saved!!', 2200, {
          tone: 'celebration',
          iconText: '📷 ✨ 💛',
        });
      }, 'image/png');
    } catch {
      host.actions.showBondToast('📷 Say cheese!!', 1800, { tone: 'action', iconText: '📷 ✨' });
    }
  }

  // ---- Playdate Roster Toggles ----

  public async togglePlaydateMemberInRoom(speciesId: SpeciesId): Promise<void> {
    const { host, scratchPos } = this;
    if (!this.roster.profiles[speciesId]?.hatched) {
      host.actions.showBondToast('🥚 Hatch that egg first to invite them!', 2200, { iconText: '🥚 🐾' });
      return;
    }
    const prevTimer = this.farewellTimers.get(speciesId);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
      this.farewellTimers.delete(speciesId);
    }

    const res = togglePlaydateMember(this.roster, speciesId);
    if (!res.changed) {
      host.actions.showBondToast('🐾 Keep at least 1 dino in your room!', 1900, { iconText: '🐾 💛' });
      return;
    }

    if (res.removed && !host.session.isMenuShowcaseActive()) {
      const removedId = res.removed;
      const remainingBrains = this.activeSlots.filter((s) => s.speciesId !== removedId).map((s) => s.brain);
      const remainingIds = this.activeSlots.filter((s) => s.speciesId !== removedId).map((s) => s.speciesId);
      host.gimmicks.transition('playdate_member_removed', {
        activeBrains: this.activeSlots.map((s) => s.brain),
        activeSpeciesIds: remainingIds,
        leadSpeciesId: this.roster.activeSpeciesId,
        isPlaydateActive: remainingBrains.length > 1,
        removedSpeciesId: removedId,
      });
      host.world.toys.hideBandInstrumentForSpecies(removedId);
      const departing = this.companions.get(removedId);
      if (departing) {
        departing.brain.startBuddyFarewell(host.world.playerHeadWorld.x, host.world.playerHeadWorld.z, 0.82);
        host.world.audio.vocals.playWaveHello();
        host.actions.showBondToast(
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
          host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x9bf6ff, 0xffffff], 14);
          void this.syncActiveCompanions();
        }, 820);
        this.farewellTimers.set(removedId, tid);
        return;
      }
    }

    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (res.invited && !host.session.isMenuShowcaseActive()) {
      const arrived = this.companions.get(res.invited);
      if (arrived) {
        arrived.actor.getHeadWorldPosition(scratchPos);
        host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 20);
        const cfg = getSpeciesConfig(res.invited);
        host.world.audio.pushSpecies(res.invited);
        try {
          host.world.audio.vocals.playChirp(0.95);
        } finally {
          host.world.audio.popSpecies();
        }
        host.actions.showBondToast(
          `🐾 ${getPetDisplayName(arrived.brain.profile, true)} joined the Playdate! (${res.activeIds.length})`,
          2200,
          { tone: 'celebration', iconText: `🐾 ${cfg.emoji} ✨` },
        );
      }
    }
    host.actions.updateHintForState();
    if (host.session.isHandheldOverlayActive()) host.actions.updateTabletHint();
  }

  public async inviteAllPlaydateFriends(): Promise<void> {
    const { host, scratchPos } = this;
    if (!canActivatePlaydate(this.roster)) {
      const count = getHatchedSpeciesIds(this.roster).length;
      host.actions.showBondToast(
        `🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`,
        2600,
        {
          iconText: '🥚 🥚 🐾',
        },
      );
      return;
    }
    for (const tid of this.farewellTimers.values()) clearTimeout(tid);
    this.farewellTimers.clear();
    setPlaydateAll(this.roster);
    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (!host.session.isMenuShowcaseActive()) {
      scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.35, host.world.nestPos.z);
      host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xd86e46, 0xffffff], 28);
      host.actions.showBondToast(`🐾 Playdate Party! All ${this.activeSlots.length} dinos together!`, 2400, {
        tone: 'celebration',
        iconText: '🐾 ✨ 💛',
      });
    }
    host.actions.updateHintForState();
    if (host.session.isHandheldOverlayActive()) host.actions.updateTabletHint();
  }

  public async setSoloPlaydateMode(): Promise<void> {
    const { host } = this;
    for (const tid of this.farewellTimers.values()) clearTimeout(tid);
    this.farewellTimers.clear();
    host.gimmicks.transition('playdate_solo_exit', {
      activeBrains: this.activeSlots.map((s) => s.brain),
      activeSpeciesIds: [this.roster.activeSpeciesId],
      leadSpeciesId: this.roster.activeSpeciesId,
      isPlaydateActive: false,
    });
    setPlaydateSolo(this.roster, this.roster.activeSpeciesId);
    await this.syncActiveCompanions();
    this.persistActiveRoster();
    if (!host.session.isMenuShowcaseActive()) {
      host.actions.showBondToast(
        `Single Dino Mode — ${getSpeciesConfig(this.roster.activeSpeciesId).shortName}`,
        2000,
        {
          tone: 'info',
          iconText: '🦖 ✨',
        },
      );
    }
    host.actions.updateHintForState();
    if (host.session.isHandheldOverlayActive()) host.actions.updateTabletHint();
  }

  public async togglePlaydateMode(): Promise<boolean> {
    const { host } = this;
    if (!canActivatePlaydate(this.roster)) {
      const count = getHatchedSpeciesIds(this.roster).length;
      host.actions.showBondToast(
        `🥚 Hatch 2+ eggs for Playdate! (${count}/${ALL_SPECIES_IDS.length})`,
        2800,
        {
          iconText: '🥚 🥚 🐾',
        },
      );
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
        host.gimmicks.transition('playdate_focus_switch', this.getGimmickCtx());
        if (host.hud.getActiveTool() !== 'bubbles') host.hud.setActiveTool('hand');
        const slot = this.companions.get(nextId);
        if (slot) {
          slot.actor.getHeadWorldPosition(scratchPos);
          host.world.particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 12);
          host.world.audio.vocals.playChirp(0.9);
        }
        host.actions.updateHintForState();
        return;
      }

      const targetSlot = await this.ensureSlot(nextId);
      targetSlot.actor.resetVisualScale();

      host.gimmicks.transition('species_switch', this.getGimmickCtx());
      host.xr.clearHeldItem();
      if (this.roster.displayMode === 'custom') {
        this.roster.displayMode = 'single';
        this.roster.playdateMembers = [nextId];
      }

      this.roster.activeSpeciesId = nextId;
      this.roster.profiles[nextId] = nextProfile;

      const nestFloorY = Number.isFinite(host.world.nestPos.y)
        ? host.world.nestPos.y
        : host.world.roomWorld.playArea.floorY;
      targetSlot.brain.setNestPosition(host.world.nestPos.x, nestFloorY, host.world.nestPos.z);
      let sparkleX = host.world.nestPos.x;
      let sparkleY = nestFloorY;
      let sparkleZ = host.world.nestPos.z;
      if (
        nextProfile.hatched &&
        (host.session.isWebXrActive() || host.session.isCameraArActive()) &&
        Math.hypot(
          host.world.playerHeadWorld.x - host.world.nestPos.x,
          host.world.playerHeadWorld.z - host.world.nestPos.z,
        ) > 1.8
      ) {
        const cam = host.session.isWebXrActive() ? host.render.renderer.xr.getCamera() : host.render.camera;
        cam.getWorldDirection(scratchDir);
        const hLen = Math.hypot(scratchDir.x, scratchDir.z);
        const fx = hLen > 0.05 ? scratchDir.x / hLen : 0;
        const fz = hLen > 0.05 ? scratchDir.z / hLen : -1;
        const clampedSpawn = clampToPlayArea(
          host.world.roomWorld.playArea,
          host.world.playerHeadWorld.x + fx * 1.05,
          host.world.playerHeadWorld.z + fz * 1.05,
        );
        targetSlot.brain.x = clampedSpawn.x;
        targetSlot.brain.y = host.world.roomWorld.playArea.floorY;
        targetSlot.brain.z = clampedSpawn.z;
        sparkleX = clampedSpawn.x;
        sparkleY = host.world.roomWorld.playArea.floorY;
        sparkleZ = clampedSpawn.z;
      }

      if (nextProfile.hatched && targetSlot.brain.state === 'EGG_IDLE') {
        targetSlot.brain.state = 'HAPPY_HOP';
      }
      await this.syncActiveCompanions();

      const hud = host.hud;
      hud.setHandPerchOffered('right', false);
      hud.setHandPerchOffered('left', false);
      hud.setActiveTool('hand');
      host.session.syncScreenPerchOffer(false);
      this.persistActiveRoster();

      if (host.session.isMenuShowcaseActive()) {
        host.session.handleShowcaseSpeciesChanged();
      } else {
        scratchPos.set(sparkleX, sparkleY + 0.28, sparkleZ);
        host.world.particles.burstSparkles(scratchPos, SPECIES_SWITCH_SPARKLES[nextId], 24);
        host.world.audio.pushSpecies(nextId);
        try {
          host.world.audio.vocals.playChirp(0.95);
        } finally {
          host.world.audio.popSpecies();
        }
      }
      host.actions.updateHintForState();
    } catch (err) {
      console.error('Failed to switch dinosaur species:', err);
    } finally {
      this.isSwitchingSpecies = false;
    }
  }

  public async applyActivePlayerProfile(): Promise<void> {
    const { host } = this;
    host.gimmicks.transition('profile_reset', this.getGimmickCtx());
    host.xr.clearHeldItem();

    const activeKid = getActivePlayerProfile(this.opts.profilesState);
    this.roster = activeKid.roster;
    const winter = host.world.isWinterSeasonActive();

    for (const [sid, slot] of this.companions.entries()) {
      const kidPet = this.roster.profiles[sid] ?? createInitialProfileForSpecies(sid);
      this.roster.profiles[sid] = kidPet;
      slot.brain = new PetBrain(
        kidPet,
        { x: host.world.nestPos.x, z: host.world.nestPos.z },
        host.world.roomWorld.playArea.floorY,
      );
      slot.lastSnapshot = null;
      slot.thoughtBubble.root.visible = false;
      slot.actor.resetVisualScale();
      const outfit = getEffectiveOutfit(kidPet, winter);
      slot.actor.applyWearables(outfit.hat, outfit.neck, outfit.face);
    }

    await this.ensureSlot(this.roster.activeSpeciesId);
    await this.syncActiveCompanions();

    const hud = host.hud;
    hud.setHandPerchOffered('right', false);
    hud.setHandPerchOffered('left', false);
    hud.setScreenPerchActive(false);
    hud.setActiveTool('hand');
    host.entryScreen.syncPlayerProfiles(this.opts.profilesState);
    host.entryScreen.syncRoster(this.roster);
    hud.syncRosterNames(this.roster);
    this.syncPlaydateUi();
    host.actions.updateHintForState();

    if (host.session.isMenuShowcaseActive()) {
      host.session.handleShowcaseSpeciesChanged();
    }
  }

  public async switchPlayerProfile(profileId: string): Promise<void> {
    if (profileId === this.opts.profilesState.activeProfileId) return;
    this.persistActiveRoster();
    if (!setActivePlayerProfile(this.opts.profilesState, profileId)) return;
    savePlayerProfiles(this.host.render.storage, this.opts.profilesState);
    await this.applyActivePlayerProfile();
  }

  public async handleCreateProfile(input: {
    name: string;
    avatar: ProfileAvatarId;
    colorHex: string;
  }): Promise<void> {
    this.persistActiveRoster();
    const created = createPlayerProfile(this.opts.profilesState, input);
    if (!created) return;
    savePlayerProfiles(this.host.render.storage, this.opts.profilesState);
    await this.applyActivePlayerProfile();
  }

  public handleUpdateProfile(
    profileId: string,
    patch: { name: string; avatar: ProfileAvatarId; colorHex: string },
  ): void {
    if (!updatePlayerProfile(this.opts.profilesState, profileId, patch)) return;
    savePlayerProfiles(this.host.render.storage, this.opts.profilesState);
    this.host.entryScreen.syncPlayerProfiles(this.opts.profilesState);
  }

  public async handleDeleteProfile(profileId: string): Promise<boolean> {
    this.persistActiveRoster();
    const wasActive = profileId === this.opts.profilesState.activeProfileId;
    const deleted = deletePlayerProfile(this.opts.profilesState, profileId);
    if (!deleted) return false;
    savePlayerProfiles(this.host.render.storage, this.opts.profilesState);
    if (wasActive) {
      await this.applyActivePlayerProfile();
    } else {
      this.host.entryScreen.syncPlayerProfiles(this.opts.profilesState);
    }
    return true;
  }

  public handleRenamePet(speciesId: SpeciesId, nickname: string | null): void {
    const { host } = this;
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
    host.entryScreen.syncRoster(this.roster);
    host.hud.syncRosterNames(this.roster);
    host.actions.updateHintForState();
    host.world.audio.pushSpecies(speciesId);
    try {
      host.world.audio.vocals.playChirp(0.95);
    } finally {
      host.world.audio.popSpecies();
    }
    if (host.session.isMenuShowcaseActive() && speciesId === this.roster.activeSpeciesId) {
      host.session.triggerMenuShowcaseGreet(false);
    }
  }

  /** Calls the lead dino (and all active Playdate buddies into cuddle-pile slots) to sleep in the Cozy Nest. */
  public callDinosToBedtime(): void {
    const { host } = this;
    host.gimmicks.transition('bedtime', this.getGimmickCtx());
    host.xr.clearHeldItem();
    if (host.hud.getActiveTool() !== 'hand') host.hud.setActiveTool('hand');
    if (this.isPlaydateActive()) {
      host.world.playdateDirector.notifyContagiousYawn(this.activeMembers, this.roster.activeSpeciesId, true);
      if (this.brain.state !== 'SLEEPING') {
        this.brain.toggleNap(host.world.roomWorld.playArea);
      }
      for (let i = 0; i < this.activeSlots.length; i++) {
        const sb = this.activeSlots[i].brain;
        if (sb.profile.hatched && !sb.isHeadingToSleep()) {
          sb.toggleNap(host.world.roomWorld.playArea);
        }
      }
    } else if (this.brain.state !== 'SLEEPING') {
      this.brain.toggleNap(host.world.roomWorld.playArea);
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
      targetSlot.brain.resetToEgg({ x: host.world.nestPos.x, z: host.world.nestPos.z }, host.world.nestPos.y);
      targetSlot.actor.applyWearables(null, null, null);
      targetSlot.actor.resetVisualScale();
      targetSlot.thoughtBubble.root.visible = false;
      targetSlot.lastSnapshot = null;
    }

    if (isLeadTarget) {
      Object.assign(this.brain.profile, fresh);
      this.brain.resetToEgg({ x: host.world.nestPos.x, z: host.world.nestPos.z }, host.world.nestPos.y);
      this.actor.applyWearables(null, null, null);
      this.actor.resetVisualScale();
      host.gimmicks.transition('egg_reset', this.getGimmickCtx());
      host.xr.clearHeldItem();
      host.world.nestInteractions.resetForSpeciesSwitch();
      host.world.eggNest.setHatchedImmediate(false);
      host.hud.setActiveTool('hand');
    }

    if (!canActivatePlaydate(this.roster)) {
      this.roster.displayMode = 'single';
    }

    this.persistActiveRoster();
    void this.syncActiveCompanions();
    host.entryScreen.syncRoster(this.roster);
    host.hud.syncRosterNames(this.roster);
    this.syncPlaydateUi();
    this.syncBondVisuals();

    if (isLeadTarget) {
      scratchPos.copy(host.world.eggNest.root.position);
      scratchPos.y += 0.16;
      host.world.particles.burstSparkles(scratchPos, [0xffe49e, 0x8ef5e8, 0xffffff], 18);
      host.world.audio.world.playEggTap(0.2);
    }

    host.actions.updateHintForState();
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
    const slot = this.getActiveSlotBySpecies(sid) ?? this.companions.get(sid);
    if (!slot) return;
    const sb = slot.brain;
    const cfg = getSpeciesConfig(sid);
    const petName = getPetDisplayName(sb.profile, true);

    if (this.isPlaydateActive() && sb.isHatchedAndReady()) {
      this.focusLeadSpecies(sid, true);
    }

    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const floorY = host.world.roomWorld.playArea.floorY;
    const front = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, floorY, 1.05);
    host.world.roomWorld.ensureArPlaypenIncludes(front.x, front.z, sb.x, sb.z);

    host.world.audio.pushSpeciesAndWorldSource(sid, sb.x, sb.y + 0.25, sb.z, false);
    try {
      host.world.audio.vocals.playChirp(0.98);
    } finally {
      host.world.audio.popSpeciesAndWorldSource();
    }

    const inLiveAr = host.session.isWebXrActive() || host.session.isCameraArActive();
    if (sb.state === 'EGG_IDLE') {
      if (inLiveAr && !host.session.isArNestPlaced()) {
        host.world.nestPos.x = front.x;
        host.world.nestPos.y = floorY;
        host.world.nestPos.z = front.z;
        host.world.eggNest.setPosition(front.x, floorY, front.z);
        sb.setNestPosition(front.x, floorY, front.z);
      } else if (!inLiveAr) {
        host.render.controls.target.set(
          host.world.nestPos.x,
          host.world.nestPos.y + 0.24,
          host.world.nestPos.z,
        );
      }
      scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.24, host.world.nestPos.z);
      host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
      host.actions.showBondToast(
        inLiveAr && host.session.isArNestPlaced()
          ? `🥚 ${petName}'s egg is waiting in your Cozy Nest!`
          : `🥚 Here's ${petName}'s egg! Tap to hatch!`,
        2200,
        { tone: 'info', iconText: '🥚 👆' },
      );
      return;
    }

    if (cfg.locomotionMode === 'flying') {
      const hoverY = Math.max(floorY + 0.65, Math.min(floorY + 1.45, scratchCamPos.y - 0.12));
      sb.triggerClapRecall(host.world.roomWorld.playArea, { x: front.x, z: front.z }, hoverY);
    } else {
      sb.beckonTo(host.world.roomWorld.playArea, front.x, front.z);
    }

    scratchPos.set(front.x, floorY + 0.18, front.z);
    host.world.particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb, 0xffffff], 14);
    host.world.audio.world.playUiPop(1.1);
    host.actions.showBondToast(`✨ Calling ${petName} over!`, 1800, { tone: 'info', iconText: '🐾 ✨' });
  }
}
