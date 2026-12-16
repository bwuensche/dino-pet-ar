/**
 * "Saturday Morning Cartoon" Playdate Story Director & Curiosity Contagion
 * (`src/core/gameplay/playdateStories.ts`).
 *
 * Pure TypeScript, zero-GC, and 100% role/capability-driven (zero hardcoded species `if`s,
 * so any future 5th+ species automatically casts into stories!).
 */

import type { PetBrain } from '../brain/petBrain.ts';
import { getSpeciesConfig, type SpeciesId } from '../domain/species.ts';
import { computeMemberSafeGap } from './dinoContactSolver.ts';
import type { RoomInterest } from '../mind/types.ts';
import { clampToPlayArea, isPointInNestZone, type RoomPlayArea } from '../navigation/roomGraph.ts';
import {
  matchesStoryRole,
  PLAYDATE_STORY_ACTIVITIES,
  STORY_AMBUSH_SEEKER_SPEC,
  STORY_BUDDY_CHECK_IN_SPEC,
  STORY_CONTAGION_JOIN_SPEC,
  STORY_LOOK_BUDDY_SPEC,
  STORY_LOOK_SCOUT_SPEC,
  STORY_PET_ME_TOO_SPEC,
  STORY_ROAR_INSTIGATOR_SPEC,
  STORY_ROAR_RESPONDER_SPEC,
  STORY_SKY_TEASE_FLYER_SPEC,
  STORY_SKY_TEASE_GROUND_SPEC,
  type PlaydateStoryId,
  type StoryRoleTrait,
} from './playdateStoryCatalog.ts';

export { matchesStoryRole, PLAYDATE_STORY_ACTIVITIES, type PlaydateStoryId, type StoryRoleTrait };

export interface StoryMemberView {
  readonly speciesId: SpeciesId;
  readonly brain: PetBrain;
}

export interface PlaydateStoryEvent {
  readonly kind: 'story_started' | 'contagion_started';
  readonly storyId: PlaydateStoryId;
  readonly a: SpeciesId;
  readonly b?: SpeciesId;
}

export interface PlaydateStoryTrace {
  activeStoryId: PlaydateStoryId | null;
  elapsedSec: number;
  castCount: number;
  castSpecies0: SpeciesId | null;
  castSpecies1: SpeciesId | null;
  castSpecies2: SpeciesId | null;
  lastStoryId: PlaydateStoryId | null;
}

interface ActiveCastSlot {
  active: boolean;
  speciesId: SpeciesId;
  mode: 'beat' | 'hide';
  expectedActivityId: string | null;
}

const INTEREST_SCRATCH: RoomInterest = {
  id: 'story_spot',
  kind: 'open_floor',
  x: 0,
  y: 0,
  z: 0,
  approachX: 0,
  approachZ: 0,
  label: 'Buddy Spot',
  salience: 0.9,
  surfaceId: null,
  hideoutId: null,
  roostId: null,
};

function setStoryInterest(
  x: number,
  y: number,
  z: number,
  approachX: number,
  approachZ: number,
  label: string,
): RoomInterest {
  INTEREST_SCRATCH.x = x;
  INTEREST_SCRATCH.y = y;
  INTEREST_SCRATCH.z = z;
  INTEREST_SCRATCH.approachX = approachX;
  INTEREST_SCRATCH.approachZ = approachZ;
  INTEREST_SCRATCH.label = label;
  return INTEREST_SCRATCH;
}

function clampClearOfNest(area: RoomPlayArea, rawX: number, rawZ: number): { x: number; z: number } {
  let x = rawX;
  let z = rawZ;
  const nz = area.nestZone;
  if (nz && isPointInNestZone(nz, x, z, 0.08)) {
    const dx = x - nz.x;
    const dz = z - nz.z;
    const d = Math.hypot(dx, dz);
    const ux = d > 1e-4 ? dx / d : (nz.entryDirX ?? 0);
    const uz = d > 1e-4 ? dz / d : (nz.entryDirZ ?? 1);
    const pushR = nz.radius + 0.14;
    x = nz.x + ux * pushR;
    z = nz.z + uz * pushR;
  }
  return clampToPlayArea(area, x, z);
}

function computeClearSideOffset(
  originX: number,
  originZ: number,
  fromX: number,
  fromZ: number,
  radiusM: number,
  sideSign: number,
  area: RoomPlayArea,
): { x: number; z: number } {
  const dx = fromX - originX;
  const dz = fromZ - originZ;
  const d = Math.hypot(dx, dz);
  const ux = d > 1e-4 ? dx / d : 0;
  const uz = d > 1e-4 ? dz / d : 1;
  const px = -uz * sideSign;
  const pz = ux * sideSign;
  const rawX = originX + (ux * 0.65 + px * 0.75) * radiusM;
  const rawZ = originZ + (uz * 0.65 + pz * 0.75) * radiusM;
  return clampClearOfNest(area, rawX, rawZ);
}

function findMember(members: readonly StoryMemberView[], speciesId: SpeciesId): StoryMemberView | null {
  for (let i = 0; i < members.length; i++) {
    if (members[i].speciesId === speciesId) return members[i];
  }
  return null;
}

function isCalmGrounded(m: StoryMemberView): boolean {
  return (
    m.brain.isHatchedAndReady() &&
    m.brain.isCalmForPairChemistry() &&
    !m.brain.isFlyingState() &&
    !m.brain.perchedOnHand &&
    m.brain.currentSurfaceId === null &&
    m.brain.currentRoostId === null &&
    m.brain.state !== 'WALL_CLINGING'
  );
}

function isCastMemberStillInStory(m: StoryMemberView, slot: ActiveCastSlot): boolean {
  if (slot.mode === 'beat') {
    return (
      m.brain.state === 'AUTONOMOUS_BEAT' && m.brain.getActiveMindActivityId() === slot.expectedActivityId
    );
  }
  const st = m.brain.state;
  return st === 'HIDE_APPROACH' || st === 'UNDER_HIDE' || st === 'UNDER_PEEK' || st === 'HIDE_POUNCE_OUT';
}

export class PlaydateStoryDirector {
  private storyCooldown = 11.0;
  private contagionCooldown = 9.0;
  private empathyCooldown = 0;
  private petMeTooCooldown = 0;
  private activeStoryId: PlaydateStoryId | null = null;
  private activeElapsedSec = 0;
  private ambushPounceTriggered = false;
  private lastStoryId: PlaydateStoryId | null = null;
  private readonly castSlots: readonly ActiveCastSlot[] = [
    { active: false, speciesId: 'rex_baby', mode: 'beat', expectedActivityId: null },
    { active: false, speciesId: 'trike_baby', mode: 'beat', expectedActivityId: null },
    { active: false, speciesId: 'brachio_baby', mode: 'beat', expectedActivityId: null },
  ];
  private readonly trace: PlaydateStoryTrace = {
    activeStoryId: null,
    elapsedSec: 0,
    castCount: 0,
    castSpecies0: null,
    castSpecies1: null,
    castSpecies2: null,
    lastStoryId: null,
  };
  private readonly storyCandidates: PlaydateStoryId[] = [];
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public isStoryActive(): boolean {
    return this.activeStoryId !== null;
  }

  public getTrace(): Readonly<PlaydateStoryTrace> {
    return this.trace;
  }

  private syncTrace(): void {
    let count = 0;
    for (let i = 0; i < this.castSlots.length; i++) {
      if (this.castSlots[i].active) count += 1;
    }
    this.trace.activeStoryId = this.activeStoryId;
    this.trace.elapsedSec = this.activeElapsedSec;
    this.trace.castCount = count;
    this.trace.castSpecies0 = this.castSlots[0].active ? this.castSlots[0].speciesId : null;
    this.trace.castSpecies1 = this.castSlots[1].active ? this.castSlots[1].speciesId : null;
    this.trace.castSpecies2 = this.castSlots[2].active ? this.castSlots[2].speciesId : null;
    this.trace.lastStoryId = this.lastStoryId;
  }

  private clearCastSlots(): void {
    for (let i = 0; i < this.castSlots.length; i++) {
      this.castSlots[i].active = false;
      this.castSlots[i].expectedActivityId = null;
    }
    this.activeStoryId = null;
    this.activeElapsedSec = 0;
    this.ambushPounceTriggered = false;
    this.syncTrace();
  }

  private setCastSlot(
    idx: number,
    speciesId: SpeciesId,
    mode: 'beat' | 'hide',
    expectedActivityId: string | null,
  ): void {
    const slot = this.castSlots[idx];
    slot.active = true;
    slot.speciesId = speciesId;
    slot.mode = mode;
    slot.expectedActivityId = expectedActivityId;
  }

  private beginActiveStory(storyId: PlaydateStoryId): void {
    this.activeStoryId = storyId;
    this.lastStoryId = storyId;
    this.activeElapsedSec = 0;
    this.ambushPounceTriggered = false;
    this.syncTrace();
  }

  /**
   * Releases all remaining cast members immediately (zero-orphan guarantee whenever a player interrupts
   * any actor mid-story). When `openDoorCheer` is true (player petted/tickled a cast member), released
   * buddies do a warm celebratory hop to join the moment!
   */
  public releaseAllCast(
    members: readonly StoryMemberView[],
    area?: RoomPlayArea,
    openDoorCheer = false,
  ): void {
    for (let i = 0; i < this.castSlots.length; i++) {
      const slot = this.castSlots[i];
      if (!slot.active) continue;
      const m = findMember(members, slot.speciesId);
      if (!m) continue;
      if (slot.mode === 'beat' && m.brain.getActiveMindActivityId() === slot.expectedActivityId) {
        m.brain.abortDirectedBeat();
        if (openDoorCheer && m.brain.state === 'IDLE') {
          m.brain.celebrateHop(false);
        }
      } else if (slot.mode === 'hide') {
        if (m.brain.state === 'UNDER_HIDE' || m.brain.state === 'UNDER_PEEK') {
          m.brain.triggerPeekabooPounceOut(area);
        } else if (m.brain.state === 'HIDE_APPROACH') {
          m.brain.clearGimmick('table_hide');
        }
      }
    }
    this.clearCastSlots();
  }

  /**
   * Vignette #5 ("Hey, Pet Me Too!"): When the player steadily pets one dino, a cheeky/sociable
   * calm ground buddy trots up beside them with a playful bow & heart bubble asking for pets too.
   */
  public tryStartPetMeToo(
    members: readonly StoryMemberView[],
    pettedId: SpeciesId,
    playerX: number,
    playerZ: number,
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    if (this.petMeTooCooldown > 0 || this.activeStoryId !== null || members.length < 2) return null;
    const petted = findMember(members, pettedId);
    if (!petted) return null;

    let chosen: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === pettedId || !isCalmGrounded(m)) continue;
      const d = Math.hypot(m.brain.x - petted.brain.x, m.brain.z - petted.brain.z);
      if (d < 0.42 || d > 2.6) continue;
      if (matchesStoryRole(m.speciesId, 'mischievous') || matchesStoryRole(m.speciesId, 'gentle')) {
        chosen = m;
        break;
      }
    }
    if (!chosen) return null;

    const safeGap = computeMemberSafeGap(petted, chosen, 0.62, 0.04);
    const spot = computeClearSideOffset(petted.brain.x, petted.brain.z, playerX, playerZ, safeGap, 1, area);
    const interest = setStoryInterest(playerX, area.floorY + 0.9, playerZ, spot.x, spot.z, 'Pet Me Too');
    if (!chosen.brain.startDirectedBeatActivity(STORY_PET_ME_TOO_SPEC, interest, area)) return null;

    this.petMeTooCooldown = 22.0;
    this.setCastSlot(0, chosen.speciesId, 'beat', STORY_PET_ME_TOO_SPEC.id);
    this.beginActiveStory('pet_me_too');
    return { kind: 'story_started', storyId: 'pet_me_too', a: chosen.speciesId, b: pettedId };
  }

  /**
   * Vignette #6 ("Buddy Check-In"): When one dino sneezes a Spicy Pepper or tumbles in Tug-of-War,
   * a nearby gentle/sociable buddy trots over with a warm nuzzle & heart!
   */
  public tryStartEmpathyCheckIn(
    members: readonly StoryMemberView[],
    distressedId: SpeciesId,
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    if (this.empathyCooldown > 0 || this.activeStoryId !== null || members.length < 2) return null;
    const distressed = findMember(members, distressedId);
    if (!distressed) return null;

    let comforter: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === distressedId || !isCalmGrounded(m)) continue;
      const d = Math.hypot(m.brain.x - distressed.brain.x, m.brain.z - distressed.brain.z);
      if (d < 0.42 || d > 2.6) continue;
      if (matchesStoryRole(m.speciesId, 'gentle')) {
        comforter = m;
        break;
      }
      if (!comforter) comforter = m;
    }
    if (!comforter) return null;

    const safeGap = computeMemberSafeGap(distressed, comforter, 0.62, 0.04);
    const spot = computeClearSideOffset(
      distressed.brain.x,
      distressed.brain.z,
      comforter.brain.x,
      comforter.brain.z,
      safeGap,
      1,
      area,
    );
    const interest = setStoryInterest(
      distressed.brain.x,
      distressed.brain.y + 0.28,
      distressed.brain.z,
      spot.x,
      spot.z,
      'Buddy Check-In',
    );
    if (!comforter.brain.startDirectedBeatActivity(STORY_BUDDY_CHECK_IN_SPEC, interest, area)) return null;

    this.empathyCooldown = 22.0;
    this.setCastSlot(0, comforter.speciesId, 'beat', STORY_BUDDY_CHECK_IN_SPEC.id);
    this.beginActiveStory('buddy_check_in');
    return { kind: 'story_started', storyId: 'buddy_check_in', a: comforter.speciesId, b: distressedId };
  }

  public step(
    dt: number,
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    if (members.length < 2) {
      if (this.activeStoryId !== null) this.releaseAllCast(members, area);
      return null;
    }

    if (this.storyCooldown > 0) this.storyCooldown = Math.max(0, this.storyCooldown - dt);
    if (this.contagionCooldown > 0) this.contagionCooldown = Math.max(0, this.contagionCooldown - dt);
    if (this.empathyCooldown > 0) this.empathyCooldown = Math.max(0, this.empathyCooldown - dt);
    if (this.petMeTooCooldown > 0) this.petMeTooCooldown = Math.max(0, this.petMeTooCooldown - dt);

    // 1. Monitor active cast for completion, synchronized ambush pounce, or player interruption
    if (this.activeStoryId !== null) {
      this.activeElapsedSec += dt;
      if (this.activeElapsedSec >= 14.0) {
        this.releaseAllCast(members, area);
        return null;
      }

      let activeMembers = 0;
      let interrupted = false;
      let openDoorCheer = false;
      for (let i = 0; i < this.castSlots.length; i++) {
        const slot = this.castSlots[i];
        if (!slot.active) continue;
        const found = findMember(members, slot.speciesId);
        if (!found) {
          interrupted = true;
          break;
        }
        if (isCastMemberStillInStory(found, slot)) {
          activeMembers += 1;
        } else if (found.brain.state !== 'IDLE' && found.brain.state !== 'HAPPY_HOP') {
          interrupted = true;
          if (found.brain.state === 'PETTED' || found.brain.state === 'TICKLED') {
            openDoorCheer = true;
          }
          break;
        }
      }

      // Synchronized Sneaky Peek-a-Boo Ambush pounce during Seeker's puzzled beat (beat 1) right before startle_giggle!
      if (
        !interrupted &&
        this.activeStoryId === 'peekaboo_ambush' &&
        !this.ambushPounceTriggered &&
        this.castSlots[0].active &&
        this.castSlots[1].active
      ) {
        const hider = findMember(members, this.castSlots[0].speciesId);
        const seeker = findMember(members, this.castSlots[1].speciesId);
        if (
          hider &&
          seeker &&
          (hider.brain.state === 'UNDER_HIDE' || hider.brain.state === 'UNDER_PEEK') &&
          seeker.brain.getMindDecisionTrace().beatIndex >= 1
        ) {
          this.ambushPounceTriggered = true;
          hider.brain.triggerPeekabooPounceOut(area);
        }
      }

      if (interrupted) {
        this.releaseAllCast(members, area, openDoorCheer);
        this.storyCooldown = Math.max(this.storyCooldown, 8.0);
        return null;
      }
      if (activeMembers === 0) {
        this.clearCastSlots();
        return null;
      }
      this.syncTrace();
      return null;
    }

    // 2. Emergent Curiosity Contagion Blackboard: if a dino is fascinated by something, a calm buddy joins!
    if (this.contagionCooldown <= 0) {
      for (let i = 0; i < members.length; i++) {
        const scout = members[i];
        const sig = scout.brain.getActiveContagionSignal();
        if (!sig) continue;
        for (let j = 0; j < members.length; j++) {
          if (i === j) continue;
          const buddy = members[j];
          if (!isCalmGrounded(buddy)) continue;
          const d = Math.hypot(buddy.brain.x - sig.x, buddy.brain.z - sig.z);
          if (d < 0.55 || d > 2.4) continue;
          const safeGap = computeMemberSafeGap(scout, buddy, 0.62, 0.04);
          const spot = computeClearSideOffset(sig.x, sig.z, buddy.brain.x, buddy.brain.z, safeGap, 1, area);
          const interest = setStoryInterest(sig.x, sig.y, sig.z, spot.x, spot.z, sig.label);
          if (buddy.brain.startDirectedBeatActivity(STORY_CONTAGION_JOIN_SPEC, interest, area)) {
            this.contagionCooldown = 20.0 + this.rng() * 8.0;
            this.setCastSlot(0, buddy.speciesId, 'beat', STORY_CONTAGION_JOIN_SPEC.id);
            this.beginActiveStory('curiosity_contagion');
            return {
              kind: 'contagion_started',
              storyId: 'curiosity_contagion',
              a: buddy.speciesId,
              b: scout.speciesId,
            };
          }
        }
      }
    }

    // 3. Autonomous Role-Based Cartoon Vignette Casting
    if (this.storyCooldown > 0) return null;
    return this.tryCastAutonomousVignette(members, area);
  }

  private tryCastAutonomousVignette(
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    this.storyCandidates.length = 0;

    const hideouts = area.hideouts ?? [];
    let groundCalmCount = 0;
    let flyerCalm: StoryMemberView | null = null;
    let boldCalm: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (isCalmGrounded(m)) {
        groundCalmCount += 1;
        if (!boldCalm && matchesStoryRole(m.speciesId, 'bold')) boldCalm = m;
        if (!flyerCalm && matchesStoryRole(m.speciesId, 'can_fly')) flyerCalm = m;
      }
    }

    if (hideouts.length > 0 && groundCalmCount >= 2) this.storyCandidates.push('peekaboo_ambush');
    if (flyerCalm && groundCalmCount >= 2) this.storyCandidates.push('sky_tease');
    if (groundCalmCount >= 2) this.storyCandidates.push('look_what_i_found');
    if (boldCalm && groundCalmCount >= 2) this.storyCandidates.push('tiny_roar_oops');

    if (this.storyCandidates.length === 0) return null;
    if (this.storyCandidates.length >= 2 && this.lastStoryId !== null) {
      const lastIdx = this.storyCandidates.indexOf(this.lastStoryId);
      if (lastIdx >= 0) this.storyCandidates.splice(lastIdx, 1);
    }

    const pickIdx = Math.min(
      this.storyCandidates.length - 1,
      Math.floor(this.rng() * this.storyCandidates.length),
    );
    const chosen = this.storyCandidates[pickIdx];

    if (chosen === 'tiny_roar_oops' && boldCalm) return this.launchTinyRoarOops(boldCalm, members, area);
    if (chosen === 'sky_tease' && flyerCalm) return this.launchSkyTease(flyerCalm, members, area);
    if (chosen === 'peekaboo_ambush' && hideouts.length > 0) return this.launchPeekabooAmbush(members, area);
    if (chosen === 'look_what_i_found') return this.launchLookWhatIFound(members, area);
    return null;
  }

  private launchTinyRoarOops(
    instigator: StoryMemberView,
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    let responder: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === instigator.speciesId || !isCalmGrounded(m)) continue;
      if (Math.hypot(m.brain.x - instigator.brain.x, m.brain.z - instigator.brain.z) <= 2.3) {
        responder = m;
        break;
      }
    }
    if (!responder) return null;

    const instInterest = setStoryInterest(
      responder.brain.x,
      responder.brain.y + 0.3,
      responder.brain.z,
      instigator.brain.x,
      instigator.brain.z,
      'Buddy',
    );
    const okA = instigator.brain.startDirectedBeatActivity(STORY_ROAR_INSTIGATOR_SPEC, instInterest, area);
    const respInterest = setStoryInterest(
      instigator.brain.x,
      instigator.brain.y + 0.3,
      instigator.brain.z,
      responder.brain.x,
      responder.brain.z,
      'Buddy',
    );
    const okB = responder.brain.startDirectedBeatActivity(STORY_ROAR_RESPONDER_SPEC, respInterest, area);
    if (!okA || !okB) {
      if (okA) instigator.brain.abortDirectedBeat();
      if (okB) responder.brain.abortDirectedBeat();
      return null;
    }
    this.storyCooldown = 24.0 + this.rng() * 10.0;
    this.setCastSlot(0, instigator.speciesId, 'beat', STORY_ROAR_INSTIGATOR_SPEC.id);
    this.setCastSlot(1, responder.speciesId, 'beat', STORY_ROAR_RESPONDER_SPEC.id);
    this.beginActiveStory('tiny_roar_oops');
    return {
      kind: 'story_started',
      storyId: 'tiny_roar_oops',
      a: instigator.speciesId,
      b: responder.speciesId,
    };
  }

  private launchSkyTease(
    flyer: StoryMemberView,
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    let groundBuddy: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (m.speciesId === flyer.speciesId || !isCalmGrounded(m)) continue;
      if (matchesStoryRole(m.speciesId, 'bold') || matchesStoryRole(m.speciesId, 'mischievous')) {
        groundBuddy = m;
        break;
      }
      if (!groundBuddy) groundBuddy = m;
    }
    if (!groundBuddy) return null;

    const fInterest = setStoryInterest(
      groundBuddy.brain.x,
      groundBuddy.brain.y + 0.3,
      groundBuddy.brain.z,
      flyer.brain.x,
      flyer.brain.z,
      'Buddy',
    );
    const okFly = flyer.brain.startDirectedBeatActivity(STORY_SKY_TEASE_FLYER_SPEC, fInterest, area);
    const gInterest = setStoryInterest(
      flyer.brain.x,
      flyer.brain.y + 0.45,
      flyer.brain.z,
      groundBuddy.brain.x,
      groundBuddy.brain.z,
      'Sky Buddy',
    );
    const okGround = groundBuddy.brain.startDirectedBeatActivity(
      STORY_SKY_TEASE_GROUND_SPEC,
      gInterest,
      area,
    );
    if (!okFly || !okGround) {
      if (okFly) flyer.brain.abortDirectedBeat();
      if (okGround) groundBuddy.brain.abortDirectedBeat();
      return null;
    }
    this.storyCooldown = 25.0 + this.rng() * 10.0;
    this.setCastSlot(0, flyer.speciesId, 'beat', STORY_SKY_TEASE_FLYER_SPEC.id);
    this.setCastSlot(1, groundBuddy.speciesId, 'beat', STORY_SKY_TEASE_GROUND_SPEC.id);
    this.beginActiveStory('sky_tease');
    return { kind: 'story_started', storyId: 'sky_tease', a: flyer.speciesId, b: groundBuddy.speciesId };
  }

  private launchPeekabooAmbush(
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    const hideout = area.hideouts?.[0];
    if (!hideout || hideout.entryPoints.length === 0) return null;

    let hider: StoryMemberView | null = null;
    let seeker: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (!isCalmGrounded(m)) continue;
      if (
        !hider &&
        matchesStoryRole(m.speciesId, 'grounded') &&
        getSpeciesConfig(m.speciesId).playdateRow === 'front'
      ) {
        hider = m;
      } else if (!seeker) {
        seeker = m;
      }
    }
    if (!hider || !seeker) return null;

    const entry = hideout.entryPoints[0];
    const okHide = hider.brain.hideUnderTable(area, { x: seeker.brain.x, z: seeker.brain.z }, hideout.id);
    if (!okHide) return null;

    const seekSpot = clampClearOfNest(
      area,
      entry.outX + Math.sin(entry.outYaw) * 0.45,
      entry.outZ + Math.cos(entry.outYaw) * 0.45,
    );
    const interest = setStoryInterest(
      hideout.hideX,
      area.floorY + 0.16,
      hideout.hideZ,
      seekSpot.x,
      seekSpot.z,
      hideout.label,
    );
    const okSeek = seeker.brain.startDirectedBeatActivity(STORY_AMBUSH_SEEKER_SPEC, interest, area);
    if (!okSeek) {
      hider.brain.clearGimmick('table_hide');
      return null;
    }

    this.storyCooldown = 28.0 + this.rng() * 12.0;
    this.setCastSlot(0, hider.speciesId, 'hide', null);
    this.setCastSlot(1, seeker.speciesId, 'beat', STORY_AMBUSH_SEEKER_SPEC.id);
    this.beginActiveStory('peekaboo_ambush');
    return { kind: 'story_started', storyId: 'peekaboo_ambush', a: hider.speciesId, b: seeker.speciesId };
  }

  private launchLookWhatIFound(
    members: readonly StoryMemberView[],
    area: RoomPlayArea,
  ): PlaydateStoryEvent | null {
    let scout: StoryMemberView | null = null;
    let buddy1: StoryMemberView | null = null;
    let buddy2: StoryMemberView | null = null;
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      if (!isCalmGrounded(m)) continue;
      if (!scout && matchesStoryRole(m.speciesId, 'curious')) {
        scout = m;
      } else if (!buddy1) {
        buddy1 = m;
      } else if (!buddy2) {
        buddy2 = m;
      }
    }
    if (!scout && buddy1 && buddy2) {
      scout = buddy1;
      buddy1 = buddy2;
      buddy2 = null;
    }
    if (!scout || !buddy1) return null;

    const spotX = scout.brain.x;
    const spotZ = scout.brain.z;
    const scoutInterest = setStoryInterest(spotX, area.floorY + 0.1, spotZ, spotX, spotZ, 'Discovery');
    const okScout = scout.brain.startDirectedBeatActivity(STORY_LOOK_SCOUT_SPEC, scoutInterest, area);
    if (!okScout) return null;

    const b1Gap = computeMemberSafeGap(scout, buddy1, 0.64, 0.04);
    const b1Spot = computeClearSideOffset(spotX, spotZ, buddy1.brain.x, buddy1.brain.z, b1Gap, 1, area);
    const b1Interest = setStoryInterest(spotX, area.floorY + 0.1, spotZ, b1Spot.x, b1Spot.z, 'Discovery');
    const okB1 = buddy1.brain.startDirectedBeatActivity(STORY_LOOK_BUDDY_SPEC, b1Interest, area);
    if (!okB1) {
      scout.brain.abortDirectedBeat();
      return null;
    }

    this.setCastSlot(0, scout.speciesId, 'beat', STORY_LOOK_SCOUT_SPEC.id);
    this.setCastSlot(1, buddy1.speciesId, 'beat', STORY_LOOK_BUDDY_SPEC.id);
    if (buddy2) {
      const b2Gap = computeMemberSafeGap(scout, buddy2, 0.66, 0.06);
      const b2Spot = computeClearSideOffset(spotX, spotZ, buddy2.brain.x, buddy2.brain.z, b2Gap, -1, area);
      const b2Interest = setStoryInterest(spotX, area.floorY + 0.1, spotZ, b2Spot.x, b2Spot.z, 'Discovery');
      if (buddy2.brain.startDirectedBeatActivity(STORY_LOOK_BUDDY_SPEC, b2Interest, area)) {
        this.setCastSlot(2, buddy2.speciesId, 'beat', STORY_LOOK_BUDDY_SPEC.id);
      }
    }

    this.storyCooldown = 24.0 + this.rng() * 10.0;
    this.beginActiveStory('look_what_i_found');
    return { kind: 'story_started', storyId: 'look_what_i_found', a: scout.speciesId, b: buddy1.speciesId };
  }
}
