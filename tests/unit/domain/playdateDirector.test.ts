import { describe, expect, it } from 'vitest';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { getFavoriteTreatForSpecies } from '../../../src/core/domain/species.ts';
import { PlaydateBallRally } from '../../../src/core/gameplay/playdateBallRally.ts';
import {
  computeCuddleNapOffset,
  computeGroupPoseSlots,
  PlaydateDirector,
} from '../../../src/core/gameplay/playdateDirector.ts';
import {
  canActivatePlaydate,
  getActiveCompanionIds,
  getHerdFamiliarityBetween,
  getPlaydateSelectionState,
  recordHerdCoopMoment,
  setPlaydateAll,
  setPlaydateSolo,
  togglePlaydateMember,
} from '../../../src/core/gameplay/playdateRoster.ts';
import { createDefaultPlaypen, NEST_RADIUS_UPGRADED } from '../../../src/core/navigation/roomGraph.ts';
import {
  createInitialPlayerProfiles,
  createInitialRoster,
  getActivePlayerProfile,
  loadPlayerProfiles,
  savePlayerProfiles,
  type StorageLike,
} from '../../../src/core/persistence/saveStore.ts';

describe('PlaydateDirector (Multi-Dino Room Party & Chemistry)', () => {
  it('activates Playdate Mode only when 2+ species are hatched and active species is hatched', () => {
    const roster = createInitialRoster('rex_baby');
    roster.displayMode = 'all';
    expect(canActivatePlaydate(roster)).toBe(false);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby']);

    roster.profiles.rex_baby.hatched = true;
    expect(canActivatePlaydate(roster)).toBe(false);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby']);

    roster.profiles.trike_baby.hatched = true;
    expect(canActivatePlaydate(roster)).toBe(true);
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby', 'trike_baby']);

    // Selecting unhatched Pterodactyl switches back to just its egg until hatched!
    roster.activeSpeciesId = 'ptero_mini';
    expect(getActiveCompanionIds(roster)).toEqual(['ptero_mini']);

    // Once hatched, all 3 roam together!
    roster.profiles.ptero_mini.hatched = true;
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby', 'ptero_mini', 'trike_baby']);
  });

  it('gently separates overlapping ground dinos and triggers BUDDY_GREET when close', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: 0, z: 0 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.15, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Step past initial greet cooldown and verify separation + greeting!
    let greeted = false;
    for (let i = 0; i < 160; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_greet') greeted = true;
    }

    expect(Math.hypot(trike.x - rex.x, trike.z - rex.z)).toBeGreaterThan(0.32);
    expect(greeted).toBe(true);
    const rexSnap = rex.getSnapshot(area);
    const trikeSnap = trike.getSnapshot(area);
    expect(rexSnap.state).toBe('BUDDY_GREET');
    expect(trikeSnap.state).toBe('BUDDY_GREET');
    expect(rexSnap.clip).toBe('buddy_boop');
    expect(trikeSnap.clip).toBe('buddy_boop');
    expect(rexSnap.lookAtWorldPoint?.y).toBeCloseTo(trike.y + 0.34 * 0.72, 2);
    expect(trikeSnap.lookAtWorldPoint?.y).toBeCloseTo(rex.y + 0.4 * 0.72, 2);
  });

  it('arbitrates Fetch Ball cleanly and runs staggered 3-dino Group Chorus dances', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.6, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0, z: -0.4 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.7, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Ball tossed near Trike -> Trike claims the fetch!
    expect(director.pickBallChaser(members, 0.9, 0.1, 'rex_baby')).toBe('trike_baby');

    // Group Chorus triggers staggered happy_dance across all 3 companions
    const joined = director.triggerCopycatTricks(members, 'happy_dance', 'rex_baby').joined;
    expect(joined).toBe(3);
    expect(rex.state).toBe('TRICK');
    expect(rex.getActiveClip()).toBe('happy_dance');

    // Step 0.4s so staggered buddies join the chorus!
    for (let i = 0; i < 10; i++) {
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      trike.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(ptero.state).toBe('TRICK');
    expect(trike.state).toBe('TRICK');

    // Distinct cuddle-pile nap offsets for 3 dinos
    const off0 = computeCuddleNapOffset(0, 3);
    const off1 = computeCuddleNapOffset(1, 3);
    expect(Math.hypot(off1.x - off0.x, off1.z - off0.z)).toBeGreaterThan(0.35);
  });

  it('triggers T-Rex <-> Triceratops Play-Spar Duel and emits buddy_spar_boop safely', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    // Place T-Rex and Triceratops cleanly in Play-Spar range (1.10m apart)
    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.55, z: 0 }, 0, () => 0.3);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.55, z: 0 }, 0, () => 0.3);
    rex.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.3);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    let sparStarted = false;
    let boopEmitted = false;
    for (let i = 0; i < 180; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_spar') {
        sparStarted = true;
        break;
      }
    }
    expect(sparStarted).toBe(true);

    // Run the 3-phase Play-Spar duel through the dash & boop!
    for (let i = 0; i < 60; i++) {
      director.step(0.05, members, area);
      rex.update(0.05, area, { x: 0, z: 1.8 });
      trike.update(0.05, area, { x: 0, z: 1.8 });
      for (const e of [...rex.drainEvents(), ...trike.drainEvents()]) {
        if (e.type === 'buddy_spar_boop') boopEmitted = true;
      }
      if (boopEmitted) break;
    }

    expect(boopEmitted).toBe(true);
    // Mesh-safe separation maintained even at peak boop!
    expect(Math.hypot(trike.x - rex.x, trike.z - rex.z)).toBeGreaterThan(0.42);
  });

  it('triggers Mini Pterodactyl Low Flyby & ground dino shadow chase', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('ptero_mini');
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.rex_baby.hatched = true;

    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: -0.8, z: -0.2 }, 0, () => 0.4);
    const rex = new PetBrain(roster.profiles.rex_baby, { x: 0.2, z: -0.2 }, 0, () => 0.4);
    ptero.state = 'IDLE';
    rex.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.4);
    const members = [
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'rex_baby' as const, brain: rex },
    ];

    let flybyStarted = false;
    for (let i = 0; i < 220; i++) {
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'buddy_flyby') {
        flybyStarted = true;
        break;
      }
    }

    expect(flybyStarted).toBe(true);
    const pteroState = ptero.getSnapshot(area).state;
    expect(pteroState === 'TAKEOFF' || pteroState === 'BUDDY_FLYBY').toBe(true);
    expect(rex.getSnapshot(area).state).toBe('BUDDY_PLAY');
    expect(rex.getSnapshot(area).lookAtWorldPoint).not.toBeNull();
  });

  it('runs Melon Bowling Cheer Squad, Follow-the-Leader Parade, Contagious Yawn & Pepper Sneeze chain', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.7, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.1, z: -0.5 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.7, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // 1. Melon Bowling Cheer Squad + Strike celebration
    expect(director.notifyBuddyCheerSquad(members, 'trike_baby', 0.9, 0.2)).toBe(1);
    expect(rex.state).toBe('BUDDY_CHEER');
    expect(rex.getActiveClip()).toBe('buddy_cheer');
    expect(director.notifyMelonStrike(members, 'trike_baby')).toBeGreaterThanOrEqual(1);

    // 2. Follow-the-Leader Parade
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyLeaderMove(members, 'rex_baby', 0.8, 0.8, area)).toBe(2);
    expect(trike.getSnapshot(area).state).toBe('BUDDY_PARADE');
    expect(trike.getActiveClip()).toBe('parade_march');
    const pteroParadeState = ptero.getSnapshot(area).state;
    expect(pteroParadeState === 'TAKEOFF' || pteroParadeState === 'BUDDY_PARADE').toBe(true);

    // 3. Spicy Pepper Sneeze Chain Reaction
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyPepperSneeze(members, 'rex_baby')).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 12; i++) {
      trike.update(0.05, area, { x: 0, z: 1.8 });
    }
    expect(trike.state).toBe('TRICK');
    expect(trike.getActiveClip()).toBe('startle_giggle');

    // 4. Contagious Yawn -> Cuddle-Pile Nap (and anti-loop cooldown!)
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    expect(director.notifyContagiousYawn(members, 'rex_baby', true)).toBeGreaterThanOrEqual(1);
    // Non-nap yawn is throttled by yawnChainCooldown so buddies never loop endlessly
    expect(director.notifyContagiousYawn(members, 'trike_baby', false)).toBe(0);
    for (let i = 0; i < 40; i++) {
      trike.update(0.05, area, { x: 0, z: 1.8 });
    }
    const trikeNapState = trike.getSnapshot(area).state;
    expect(trikeNapState === 'TRICK' || trikeNapState === 'WANDER' || trikeNapState === 'SLEEPING').toBe(
      true,
    );
  });

  it('triggers Buddy High-Five, Picnic favorites, and Gather & Group Pose tiered formation', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.35, z: 0 }, 0, () => 0.5);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.0, z: -0.6 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.35, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    ptero.state = 'IDLE';
    trike.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
    ];

    // Favorite Picnic treats per species
    expect(getFavoriteTreatForSpecies('rex_baby')).toBe('berry');
    expect(getFavoriteTreatForSpecies('ptero_mini')).toBe('fish');
    expect(getFavoriteTreatForSpecies('trike_baby')).toBe('fern');
    expect(getFavoriteTreatForSpecies('brachio_baby')).toBe('leaf_branch');

    // Buddy High-Five between nearby ground dinos!
    const hf = director.triggerCopycatTricks(members, 'trick_highfive', 'rex_baby');
    expect(hf.buddyHighFive).toBe(true);
    expect(hf.joined).toBe(3);

    let hfConnected = false;
    for (let i = 0; i < 20; i++) {
      rex.update(0.05, area, { x: 0, z: 1.8 });
      trike.update(0.05, area, { x: 0, z: 1.8 });
      for (const e of [...rex.drainEvents(), ...trike.drainEvents()]) {
        if (e.type === 'buddy_highfive_connect') hfConnected = true;
      }
    }
    expect(hfConnected).toBe(true);

    // Gather & Group Pose tiered semicircle formation!
    const slots = computeGroupPoseSlots(members, 0, 1.5, 0, -1, area);
    expect(slots).toHaveLength(3);
    const pteroSlot = slots.find((s) => s.speciesId === 'ptero_mini')!;
    const rexSlot = slots.find((s) => s.speciesId === 'rex_baby')!;
    const trikeSlot = slots.find((s) => s.speciesId === 'trike_baby')!;
    expect(pteroSlot.y).toBeGreaterThan(area.floorY + 0.5);
    expect(Math.hypot(trikeSlot.x - rexSlot.x, trikeSlot.z - rexSlot.z)).toBeGreaterThan(0.5);

    director.triggerGatherPose(members, 0, 1.5, 0, -1, area, 6.0);
    expect(director.isGatherPoseActive(members)).toBe(true);
    let waveFired = false;
    for (let i = 0; i < 120; i++) {
      rex.update(0.05, area, { x: 0, z: 1.5 });
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      trike.update(0.05, area, { x: 0, z: 1.5 });
      const ev = director.step(0.05, members, area);
      if (ev?.type === 'gather_pose_wave') {
        waveFired = true;
        break;
      }
    }
    expect(director.isGatherPoseReady(members)).toBe(true);
    expect(waveFired).toBe(true);
    // Advance slightly past stagger delay so both ground dinos and hovering Ptero strike signature photo_pose!
    for (let i = 0; i < 8; i++) {
      rex.update(0.05, area, { x: 0, z: 1.5 });
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      trike.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(rex.getActiveClip()).toBe('photo_pose');
    expect(ptero.getActiveClip()).toBe('photo_pose');
    expect(trike.getActiveClip()).toBe('photo_pose');

    // 4-dino Gather & Group Pose places tall brachio_baby cleanly in the center-back slot
    roster.profiles.brachio_baby.hatched = true;
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.1, z: -0.5 }, 0, () => 0.5);
    brachio.state = 'IDLE';
    const fourMembers = [...members, { speciesId: 'brachio_baby' as const, brain: brachio }];
    const fourSlots = computeGroupPoseSlots(fourMembers, 0, 1.5, 0, -1, area);
    expect(fourSlots).toHaveLength(4);
    const brachioSlot = fourSlots.find((s) => s.speciesId === 'brachio_baby')!;
    const rex4Slot = fourSlots.find((s) => s.speciesId === 'rex_baby')!;
    expect(brachioSlot.z).toBeLessThan(rex4Slot.z);
  });

  it('places Playdate cuddle-pile sleepers cleanly inside center bowl (slot 0) and along a clear outer front arc (slots 1..3)', () => {
    for (const total of [2, 3, 4]) {
      const slots = Array.from({ length: total }, (_, idx) => computeCuddleNapOffset(idx, total));
      // Slot 0 always curls up in the center leaf bed
      expect(slots[0]).toEqual({ x: 0, z: 0 });
      for (let i = 1; i < total; i++) {
        // Outer buddies sit completely clear of the Lv 2–8 nest rim, pond, nook & back vine arch
        expect(Math.hypot(slots[i].x, slots[i].z)).toBeGreaterThan(NEST_RADIUS_UPGRADED + 0.1);
        expect(slots[i].z).toBeGreaterThan(0.3);
        for (let j = i + 1; j < total; j++) {
          expect(Math.hypot(slots[j].x - slots[i].x, slots[j].z - slots[i].z)).toBeGreaterThan(0.48);
        }
      }
    }
  });

  it('supports Choose-Your-Herd custom 2/3-dino Playdate subsets and persists them cleanly', () => {
    const store = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
      removeItem: (k) => {
        store.delete(k);
      },
    };
    const profilesState = createInitialPlayerProfiles();
    const roster = getActivePlayerProfile(profilesState).roster;
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = false;

    // Invite just Brachiosaurus alongside T-Rex (2 of 3 hatched -> custom mode!)
    const inv1 = togglePlaydateMember(roster, 'brachio_baby');
    expect(inv1.changed).toBe(true);
    expect(inv1.invited).toBe('brachio_baby');
    expect(roster.displayMode).toBe('custom');
    expect(getActiveCompanionIds(roster)).toEqual(['rex_baby', 'brachio_baby']);
    expect(getPlaydateSelectionState(roster).mode).toBe('custom');

    // Unhatched ptero_mini cannot be invited yet
    expect(togglePlaydateMember(roster, 'ptero_mini').changed).toBe(false);

    // Pairwise herd familiarity helpers
    expect(getHerdFamiliarityBetween(roster, 'rex_baby', 'brachio_baby')).toEqual({
      count: 0,
      tier: 'curious_playmates',
    });
    recordHerdCoopMoment(roster, 'rex_baby', 'brachio_baby');
    recordHerdCoopMoment(roster, 'brachio_baby', 'rex_baby');
    const tierUp = recordHerdCoopMoment(roster, 'rex_baby', 'brachio_baby');
    expect(tierUp.tierUp).toBe(true);
    expect(getHerdFamiliarityBetween(roster, 'brachio_baby', 'rex_baby')).toEqual({
      count: 3,
      tier: 'best_buddies',
    });

    // Persists custom playdateMembers & displayMode cleanly across reload
    savePlayerProfiles(storage, profilesState);
    const reloaded = getActivePlayerProfile(loadPlayerProfiles(storage)).roster;
    expect(reloaded.displayMode).toBe('custom');
    expect(getActiveCompanionIds(reloaded)).toEqual(['rex_baby', 'brachio_baby']);
    expect(getHerdFamiliarityBetween(reloaded, 'rex_baby', 'brachio_baby').count).toBe(3);

    // Isolated PlaydateBallRally claim/pass/clear seam
    const rally = new PlaydateBallRally();
    const fakeRex = {
      speciesId: 'rex_baby' as const,
      brain: {
        state: 'IDLE',
        x: 0,
        z: 0,
        perchedOnHand: false,
        currentSurfaceId: null,
        carryingBall: false,
        isHatchedAndReady: () => true,
        isFlyingSpecies: () => false,
        isCalmForPlaydate: () => true,
        isBallDropCoolingDown: () => false,
      },
    };
    const fakeTrike = {
      speciesId: 'trike_baby' as const,
      brain: {
        ...fakeRex.brain,
        x: 1.4,
        z: 0,
      },
    };
    const rallyMembers = [fakeRex, fakeTrike];
    expect(rally.pickChaser(rallyMembers, 1.3, 0, 'rex_baby')).toBe('trike_baby');
    rally.callPassToBuddy('rex_baby');
    const pass = rally.pickPassReceiver(rallyMembers, 'trike_baby');
    expect(pass?.receiver.speciesId).toBe('rex_baby');
    expect(rally.getPassRallyCount()).toBe(1);
    // Receiver stays locked while passLockTimer is active
    expect(rally.pickChaser(rallyMembers, 1.3, 0, 'trike_baby')).toBe('rex_baby');
    rally.step(4.0);
    rally.clear();
    expect(rally.getPassRallyCount()).toBe(0);

    // Dismissing the current Lead shifts Lead cleanly to the remaining buddy and collapses to solo
    const remLead = togglePlaydateMember(reloaded, 'rex_baby');
    expect(remLead.changed).toBe(true);
    expect(remLead.removed).toBe('rex_baby');
    expect(reloaded.activeSpeciesId).toBe('brachio_baby');
    expect(reloaded.displayMode).toBe('single');
    expect(getActiveCompanionIds(reloaded)).toEqual(['brachio_baby']);

    // Guard: cannot dismiss the last remaining dino
    expect(togglePlaydateMember(reloaded, 'brachio_baby').changed).toBe(false);

    // 1-tap All and Solo helpers
    expect(setPlaydateAll(reloaded)).toEqual(['rex_baby', 'trike_baby', 'brachio_baby']);
    expect(reloaded.displayMode).toBe('all');
    expect(setPlaydateSolo(reloaded, 'trike_baby')).toEqual(['trike_baby']);
    expect(reloaded.displayMode).toBe('single');
  });

  it('orchestrates Dino Pass-Around Fetch with tap-to-call buddy targeting and buddy_ball_pass events', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.7, z: 0 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.7, z: 0.1 }, 0, () => 0.5);
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.0, z: -0.9 }, 0, () => 0.5);
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    rex.carryingBall = true;

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
      { speciesId: 'brachio_baby' as const, brain: brachio },
    ];

    // Player taps Brachiosaurus mid-rally -> pass is directed specifically to Brachio!
    director.callPassToBuddy('brachio_baby');
    const pick = director.pickBallPassReceiver(members, 'rex_baby');
    expect(pick?.receiver.speciesId).toBe('brachio_baby');
    expect(pick?.rallyStep).toBe(1);
    expect(rex.startBuddyPass('brachio_baby', brachio.x, brachio.z)).toBe(true);
    expect(rex.state).toBe('BUDDY_PASS');
    expect(rex.getActiveClip()).toBe('pass_toss');

    let passEmitted = false;
    for (let i = 0; i < 20; i++) {
      rex.update(0.05, area, { x: 0, z: 1.5 });
      const evs = rex.drainEvents();
      if (evs.some((e) => e.type === 'buddy_ball_pass' && e.receiverId === 'brachio_baby')) {
        passEmitted = true;
      }
    }
    expect(passEmitted).toBe(true);
    expect(rex.carryingBall).toBe(false);
  });

  it('triggers Group Cuddle Chain, Slow-Pet Lullaby, Dino Band Jam, Brachio↔Ptero Sky Boop & player jump-ins', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.5, z: 0 }, 0, () => 0.25);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.55, z: 0 }, 0, () => 0.25);
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.1, z: -0.7 }, 0, () => 0.25);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.2, z: -1.4 }, 0, () => 0.25);
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    ptero.state = 'FLY_PATROL';
    ptero.y = area.floorY + 1.0;

    const director = new PlaydateDirector(() => 0.25);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
      { speciesId: 'brachio_baby' as const, brain: brachio },
      { speciesId: 'ptero_mini' as const, brain: ptero },
    ];

    // 1. Group Cuddle Chain pulls nearby ground buddies beside the petted dino
    const joined = director.notifyBuddyPetting(members, 'rex_baby', 0, 1.5, area);
    expect(joined.length).toBeGreaterThanOrEqual(1);
    const cuddleJoiner = joined[0] === 'trike_baby' ? trike : brachio;
    expect(cuddleJoiner.getSnapshot(area).state).toBe('BUDDY_CUDDLE_JOIN');
    for (let i = 0; i < 45; i++) {
      cuddleJoiner.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(cuddleJoiner.getSnapshot(area).clip).toBe('cuddle_nuzzle');

    // 2. Slow-Pet Lullaby triggers after ~2.6s of calm petting (< 0.45 m/s)
    let lullabyFired = false;
    for (let i = 0; i < 65; i++) {
      rex.applyPetting('head', 0.05, 0.01);
      rex.update(0.05, area, { x: 0, z: 1.5 });
      const evs = rex.drainEvents();
      if (evs.some((e) => e.type === 'slow_pet_lullaby')) lullabyFired = true;
    }
    expect(lullabyFired).toBe(true);

    // 3. Player-Conducted Dino Band Jam gathers all 4 and fires species beats + Solo Riff
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    const bandSlots = director.triggerBandJam(members, 0, 1.5, 0, -1, area, 12.0);
    expect(bandSlots).toHaveLength(4);
    expect(director.isBandJamActive(members)).toBe(true);
    // Advance until all 4 arrive at their stage spots and verify each plays its custom `band_jam` clip!
    for (let i = 0; i < 60; i++) {
      for (const m of members) {
        m.brain.update(0.05, area, { x: 0, z: 1.5 });
      }
    }
    expect(rex.getSnapshot(area).clip).toBe('band_jam');
    expect(trike.getSnapshot(area).clip).toBe('band_jam');
    expect(brachio.getSnapshot(area).clip).toBe('band_jam');
    expect(ptero.getSnapshot(area).clip).toBe('band_jam');
    const answered = director.triggerBandBeat(members, 'brachio_baby');
    expect(answered).toBeGreaterThanOrEqual(1);
    expect(brachio.getSnapshot(area).bandBeatNonce).toBeGreaterThanOrEqual(1);
    expect(brachio.getSnapshot(area).clip).toBe('stomp_dance');
    // Normal band beat keeps non-solo buddies smoothly on their custom `band_jam` clip!
    expect(rex.getSnapshot(area).clip).toBe('band_jam');
    director.stopBandJam(members);
    expect(director.isBandJamActive(members)).toBe(false);

    // 4. Brachio ↔ Ptero Sky-High Nose Boop connects cleanly!
    brachio.state = 'IDLE';
    ptero.state = 'FLY_PATROL';
    expect(ptero.startBuddySkyBoop('brachio_baby', brachio.x, area.floorY + 0.56, brachio.z, area)).toBe(
      true,
    );
    expect(brachio.startBuddySkyBoop('ptero_mini', ptero.x, area.floorY + 0.56, ptero.z, area)).toBe(true);
    let skyBoopConnected = false;
    let sawSkyBoopHover = false;
    for (let i = 0; i < 60; i++) {
      ptero.update(0.05, area, { x: 0, z: 1.5 });
      const evP = ptero.drainEvents();
      brachio.update(0.05, area, { x: 0, z: 1.5 });
      if (evP.some((e) => e.type === 'buddy_sky_boop_connect')) skyBoopConnected = true;
      if (ptero.getActiveClip() === 'sky_boop_hover') sawSkyBoopHover = true;
    }
    expect(skyBoopConnected).toBe(true);
    expect(sawSkyBoopHover).toBe(true);

    // 5. Player Jump-Ins: Play-Spar 3-Way High-Five & Ptero Flyby Turbo Boost
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    expect(rex.startBuddySpar('trike_baby', trike.x, trike.z, area)).toBe(true);
    expect(trike.startBuddySpar('rex_baby', rex.x, rex.z, area)).toBe(true);
    expect(director.trySparPlayerJumpIn(members, 0, 1.5)).toBe(true);
    expect(rex.state).toBe('TRICK');
    expect(trike.state).toBe('TRICK');

    ptero.state = 'FLY_PATROL';
    expect(ptero.startBuddyFlyby('rex_baby', rex.x, rex.z, 1.0, 0.5, area)).toBe(true);
    expect(director.tryFlybyPlayerJumpIn(members)).toBe(true);
    ptero.update(0.05, area, { x: 0, z: 1.5 });
    const turboEvs = ptero.drainEvents();
    expect(turboEvs.some((e) => e.type === 'buddy_flyby_turbo')).toBe(true);
  });

  it('tucks huddled BUDDY_CUDDLE_JOIN buddies and flying ptero_mini into a Cuddle-Pile Nap on Slow-Pet Lullaby', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.4, z: 0 }, 0, () => 0.3);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.45, z: 0 }, 0, () => 0.3);
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.05, z: -0.6 }, 0, () => 0.3);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.1, z: -0.8 }, 0, () => 0.3);
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    ptero.state = 'FLY_PATROL';
    ptero.y = area.floorY + 1.05;

    const director = new PlaydateDirector(() => 0.3);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
      { speciesId: 'brachio_baby' as const, brain: brachio },
      { speciesId: 'ptero_mini' as const, brain: ptero },
    ];

    // Petting rex pulls trike & brachio into BUDDY_CUDDLE_JOIN (5.0s)
    const huddled = director.notifyBuddyPetting(members, 'rex_baby', 0, 1.5, area);
    expect(huddled.length).toBe(2);
    expect(trike.state).toBe('BUDDY_CUDDLE_JOIN');
    expect(brachio.state).toBe('BUDDY_CUDDLE_JOIN');

    // Slow-Pet Lullaby fires while buddies are STILL in BUDDY_CUDDLE_JOIN & Ptero is in FLY_PATROL
    director.syncNapOffsets(members);
    const caught = director.notifyContagiousYawn(members, 'rex_baby', true);
    expect(caught).toBe(3);

    // Step past the staggered 1.0–1.8s reaction delays (still < 5.0s cuddle duration)
    for (let i = 0; i < 60; i++) {
      trike.update(0.05, area, { x: 0, z: 1.5 });
      brachio.update(0.05, area, { x: 0, z: 1.5 });
      ptero.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(trike.isHeadingToSleep()).toBe(true);
    expect(brachio.isHeadingToSleep()).toBe(true);
    expect(ptero.isHeadingToSleep()).toBe(true);
    // If Ptero is still airborne when yawn_nap fires, it flies straight down to the nest (never mid-air TRICK!)
    const airbornePtero = new PetBrain(roster.profiles.ptero_mini, { x: 0.2, z: -0.9 }, 0, () => 0.3);
    airbornePtero.state = 'FLY_PATROL';
    airbornePtero.y = area.floorY + 1.1;
    expect(airbornePtero.queueDelayedReaction('yawn_nap', 0.1)).toBe(true);
    for (let i = 0; i < 5; i++) {
      airbornePtero.update(0.05, area, { x: 0, z: 1.5 });
    }
    const airborneState = airbornePtero.getSnapshot(area).state;
    expect(airborneState).not.toBe('TRICK');
    expect(airbornePtero.isHeadingToSleep()).toBe(true);
    expect(
      airborneState === 'FLY_TO_TARGET' || airborneState === 'LANDING' || airborneState === 'SLEEPING',
    ).toBe(true);
  });

  it('preserves Pass-Around Fetch receiver claim across telegraph and launch without passer reclaiming ball', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.2);
    const roster = createInitialRoster('rex_baby');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.7, z: 0 }, 0, () => 0.5);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: -0.1, z: 0 }, 0, () => 0.5);
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.9, z: 0 }, 0, () => 0.5);
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    rex.carryingBall = true;

    const director = new PlaydateDirector(() => 0.5);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'trike_baby' as const, brain: trike },
      { speciesId: 'brachio_baby' as const, brain: brachio },
    ];

    // Player explicitly calls pass to far Brachio (even though Trike is much closer to Rex!)
    director.callPassToBuddy('brachio_baby');
    const pick = director.pickBallPassReceiver(members, 'rex_baby');
    expect(pick?.receiver.speciesId).toBe('brachio_baby');
    expect(rex.startBuddyPass('brachio_baby', brachio.x, brachio.z)).toBe(true);

    // Frame-by-frame during 0.42s telegraph AND right after launch at Rex's mouth: claim MUST stay on brachio_baby!
    for (let i = 0; i < 16; i++) {
      director.step(0.05, members, area);
      const chaser = director.pickBallChaser(members, rex.x, rex.z, 'rex_baby');
      expect(chaser).toBe('brachio_baby');
      rex.update(0.05, area, { x: 0, z: 1.5 });
    }
    expect(rex.isBallDropCoolingDown()).toBe(true);
  });

  it('protects Ptero Low Flyby Turbo Barrel-Roll from Thermal & Bubble state hijacking and resets latch cleanly', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('ptero_mini');
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.rex_baby.hatched = true;

    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: -0.8, z: -0.2 }, 0, () => 0.4);
    const rex = new PetBrain(roster.profiles.rex_baby, { x: 0.2, z: -0.2 }, 0, () => 0.4);
    ptero.state = 'FLY_PATROL';
    ptero.y = area.floorY + 1.0;
    rex.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.4);
    const members = [
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'rex_baby' as const, brain: rex },
    ];

    expect(ptero.startBuddyFlyby('rex_baby', rex.x, rex.z, 1.0, 0.5, area)).toBe(true);
    expect(director.tryFlybyPlayerJumpIn(members)).toBe(true);

    // Feed active Thermal AND Soap Bubble right after jump-in -> MUST stay in BUDDY_FLYBY!
    ptero.setThermalStimulus({ active: true, x: 0, z: 0, baseY: 0.08, topY: 2.0, radius: 0.56 });
    ptero.setBubbleStimulus({
      id: 7,
      x: 0.1,
      y: 0.9,
      z: 0.1,
      radius: 0.06,
      sizeTier: 'medium',
      spawnedBy: null,
    });
    expect(ptero.state).toBe('BUDDY_FLYBY');

    // Even if a fresh flyby starts later, buddyFlybyTurboActive resets cleanly so jump-in triggers again!
    ptero.state = 'FLY_PATROL';
    expect(ptero.startBuddyFlyby('rex_baby', rex.x, rex.z, 1.0, 0.5, area)).toBe(true);
    expect(director.tryFlybyPlayerJumpIn(members)).toBe(true);
  });

  it('lets flying ptero_mini join Follow-the-Leader Parade, pairs ground Buddy High-Five when Ptero is Lead, and rotates pair chemistry & targets fairly', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.4);
    const roster = createInitialRoster('ptero_mini');
    roster.profiles.rex_baby.hatched = true;
    roster.profiles.ptero_mini.hatched = true;
    roster.profiles.trike_baby.hatched = true;
    roster.profiles.brachio_baby.hatched = true;

    const rex = new PetBrain(roster.profiles.rex_baby, { x: -0.45, z: 0 }, 0, () => 0.1);
    const ptero = new PetBrain(roster.profiles.ptero_mini, { x: 0.0, z: -0.9 }, 0, () => 0.1);
    const trike = new PetBrain(roster.profiles.trike_baby, { x: 0.45, z: 0 }, 0, () => 0.1);
    const brachio = new PetBrain(roster.profiles.brachio_baby, { x: 0.1, z: -0.25 }, 0, () => 0.1);
    rex.state = 'IDLE';
    ptero.state = 'FLY_PATROL';
    ptero.y = area.floorY + 1.05;
    trike.state = 'IDLE';
    brachio.state = 'IDLE';

    const director = new PlaydateDirector(() => 0.1);
    const members = [
      { speciesId: 'rex_baby' as const, brain: rex },
      { speciesId: 'ptero_mini' as const, brain: ptero },
      { speciesId: 'trike_baby' as const, brain: trike },
      { speciesId: 'brachio_baby' as const, brain: brachio },
    ];

    // 1. Flying Ptero in FLY_PATROL joins Follow-the-Leader Parade!
    const paradeJoined = director.notifyLeaderMove(members, 'rex_baby', 1.0, 0.9, area);
    expect(paradeJoined).toBe(3);
    expect(ptero.state).toBe('BUDDY_PARADE');

    // 2. Triggering trick_highfive with flying ptero_mini as Lead STILL pairs grounded Rex + Trike/Brachio!
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    ptero.state = 'IDLE';
    const hf = director.triggerCopycatTricks(members, 'trick_highfive', 'ptero_mini');
    expect(hf.buddyHighFive).toBe(true);
    expect(hf.joined).toBe(4);

    // 3. Pair chemistry rotates fairly across spar / sky_boop / flyby without flyby starving the others!
    const seenChemistry = new Set<string>();
    for (let round = 0; round < 3; round++) {
      rex.state = 'IDLE';
      trike.state = 'IDLE';
      brachio.state = 'IDLE';
      ptero.state = 'FLY_PATROL';
      rex.x = -0.45;
      rex.z = 0;
      trike.x = 0.45;
      trike.z = 0;
      brachio.x = 0.1;
      brachio.z = -0.25;
      ptero.x = 0.0;
      ptero.z = -0.9;
      for (let i = 0; i < 700; i++) {
        const ev = director.step(0.05, members, area);
        if (ev && (ev.type === 'buddy_spar' || ev.type === 'buddy_sky_boop' || ev.type === 'buddy_flyby')) {
          seenChemistry.add(ev.type);
          break;
        }
      }
    }
    expect(seenChemistry.size).toBeGreaterThanOrEqual(2);

    // 4. Amber Buddy Gifting & Snowball Bomber rotate cleanly across ground buddies!
    rex.state = 'IDLE';
    trike.state = 'IDLE';
    brachio.state = 'IDLE';
    const gift1 = director.pickAmberBuddyTarget(members, 'ptero_mini', area);
    const gift2 = director.pickAmberBuddyTarget(members, 'ptero_mini', area);
    expect(gift1).not.toBeNull();
    expect(gift2).not.toBeNull();
    expect(gift2!.partnerId).not.toBe(gift1!.partnerId);

    const bomb1 = director.pickSnowBomberBuddyTarget(members, 'ptero_mini');
    director.advanceSnowBomberTarget(members.length);
    const bomb2 = director.pickSnowBomberBuddyTarget(members, 'ptero_mini');
    expect(bomb1).not.toBeNull();
    expect(bomb2).not.toBeNull();
    expect(bomb2!.partnerId).not.toBe(bomb1!.partnerId);
  });
});
