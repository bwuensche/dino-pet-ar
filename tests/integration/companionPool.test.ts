import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BandJamController } from '../../src/app/bandJamController.ts';
import { CompanionPool, type CompanionPoolHost } from '../../src/app/companionPool.ts';
import type { CompanionSlot } from '../../src/app/playroomRuntime.ts';
import {
  ALL_GIMMICK_IDS,
  GimmickCoordinator,
  type DismissReason,
  type GimmickId,
} from '../../src/core/gameplay/gimmickCoordinator.ts';
import { LivingRoomController } from '../../src/core/gameplay/livingRoom.ts';
import { PetBrain, type PetZone } from '../../src/core/brain/petBrain.ts';
import { PlaydateDirector } from '../../src/core/gameplay/playdateDirector.ts';
import { PlayroomToySims } from '../../src/core/sims/playroomToysSim.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import {
  getActivePlayerProfile,
  loadPlayerProfiles,
  type PetRosterSave,
  type StorageLike,
} from '../../src/core/persistence/saveStore.ts';
import {
  createPairOverlapResult,
  evaluateDinoPairOverlap,
  type PeerDinoBody,
} from '../../src/core/domain/dinoBody.ts';
import { getPetScale } from '../../src/core/domain/petState.ts';
import type { SpeciesId } from '../../src/core/domain/species.ts';
import { SharedPrototypeRegistry } from '../../src/render/scene/sharedPrototypeRegistry.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

interface StubActorRecord {
  pulseHaloCount: number;
  resetVisualScaleCount: number;
  appliedWearables: Array<[string | null, string | null, string | null]>;
  nextPetZone: PetZone | null;
}

function createStubSlot(
  speciesId: SpeciesId,
  profile: PetRosterSave['profiles'][SpeciesId],
  nestPos: { x: number; y: number; z: number },
  records: Map<SpeciesId, StubActorRecord>,
  opts?: { petZone?: PetZone | null; hitY?: number },
): CompanionSlot {
  const brain = new PetBrain(profile, { x: nestPos.x, z: nestPos.z }, nestPos.y, () => 0.4);
  const root = new THREE.Group();
  root.scale.setScalar(1);
  const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.4), new THREE.MeshBasicMaterial());
  hitMesh.position.set(0, opts?.hitY ?? 0.3, 0);
  hitMesh.updateMatrixWorld(true);

  const rec: StubActorRecord = {
    pulseHaloCount: 0,
    resetVisualScaleCount: 0,
    appliedWearables: [],
    nextPetZone: opts?.petZone ?? null,
  };
  records.set(speciesId, rec);

  const actor = {
    root,
    hitTarget: hitMesh,
    isLoadedForSpecies: (sid: SpeciesId) => sid === speciesId,
    reloadSpecies: async () => {},
    applyWearables: (hat: string | null, neck: string | null, face: string | null) => {
      rec.appliedWearables.push([hat, neck, face]);
    },
    resetVisualScale: () => {
      rec.resetVisualScaleCount++;
    },
    pulseLeadFocusHalo: () => {
      rec.pulseHaloCount++;
    },
    setHiddenByRoster: () => {},
    triggerArriveBloom: () => {},
    getHeadWorldPosition: (out: THREE.Vector3) => out.set(brain.x, brain.y + 0.3, brain.z),
    getMouthWorldPosition: (out: THREE.Vector3) => out.set(brain.x, brain.y + 0.28, brain.z),
    raycastPetZone: () => rec.nextPetZone,
    hitTestPointZone: () => rec.nextPetZone,
    dispose: () => {},
  } as unknown as CompanionSlot['actor'];

  const thoughtBubble = {
    root: new THREE.Group(),
  } as unknown as CompanionSlot['thoughtBubble'];

  return {
    speciesId,
    brain,
    actor,
    thoughtBubble,
    lastSnapshot: null,
  };
}

function createPoolHarness(opts?: {
  hatchedSpecies?: SpeciesId[];
  menuShowcaseActive?: boolean;
  arNestPlaced?: boolean;
  petZoneBySpecies?: Partial<Record<SpeciesId, PetZone | null>>;
  hitYBySpecies?: Partial<Record<SpeciesId, number>>;
}) {
  const storage = createMemoryStorage();
  const profilesState = loadPlayerProfiles(storage);
  const roster = getActivePlayerProfile(profilesState).roster;
  for (const sid of opts?.hatchedSpecies ?? ['rex_baby', 'trike_baby', 'ptero_mini']) {
    roster.profiles[sid].hatched = true;
  }

  const nestPos = { x: 0.4, y: 0, z: -0.6 };
  const area = createDefaultPlaypen();
  const playdateDirector = new PlaydateDirector();
  const actorRecords = new Map<SpeciesId, StubActorRecord>();
  const dismissedGimmicks: Array<{ id: GimmickId; reason: DismissReason }> = [];
  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = (reason) => {
      dismissedGimmicks.push({ id, reason });
    };
  }
  const gimmicks = new GimmickCoordinator({ teardown });

  const initialSlot = createStubSlot(
    roster.activeSpeciesId,
    roster.profiles[roster.activeSpeciesId],
    nestPos,
    actorRecords,
    {
      petZone: opts?.petZoneBySpecies?.[roster.activeSpeciesId] ?? null,
      hitY: opts?.hitYBySpecies?.[roster.activeSpeciesId],
    },
  );

  const menuShowcaseActive = opts?.menuShowcaseActive ?? false;
  const arNestPlaced = opts?.arNestPlaced ?? true;
  const toasts: string[] = [];
  const audioSpeciesCalls: SpeciesId[] = [];
  const quickRingSpeciesCalls: SpeciesId[] = [];
  const eggHatchedImmediateCalls: boolean[] = [];
  let setBondVisualsCalls = 0;

  const audio = {
    setSpecies: (sid: SpeciesId) => {
      audioSpeciesCalls.push(sid);
    },
    pushSpecies: () => {},
    popSpecies: () => {},
    pushSpeciesAndWorldSource: () => {},
    popSpeciesAndWorldSource: () => {},
    vocals: {
      playChirp: () => {},
      playWaveHello: () => {},
    },
    world: {
      playUiPop: () => {},
      playEggTap: () => {},
      playNestBloomFanfare: () => {},
      playNestKeepsakeChime: () => {},
      playPhotoShutter: () => {},
    },
    toys: {
      playPicnicScatter: () => {},
    },
    gimmicks: {
      playClapSound: () => {},
    },
  };

  const entryScreen = {
    setActiveSpecies: () => {},
    syncRoster: () => {},
    syncPlaydateState: () => {},
    syncPlayerProfiles: () => {},
  };

  const hud = {
    setActiveSpecies: () => {},
    setActiveTool: () => {},
    getActiveTool: () => 'hand' as const,
    setHandPerchOffered: () => {},
    setScreenPerchActive: () => {},
    syncRosterNames: () => {},
    syncPlaydateState: () => {},
    syncProfileUnlocks: () => {},
  };

  const quickRing = {
    setSpeciesMode: (sid: SpeciesId) => {
      quickRingSpeciesCalls.push(sid);
    },
    setXylophoneUnlocked: () => {},
    setPlaydateActive: () => {},
    setPlaydateRosterState: () => {},
    setBondProgress: () => {},
  };

  const eggNest = {
    root: new THREE.Group(),
    setSpeciesTint: () => {},
    setHatchedImmediate: (hatched: boolean) => {
      eggHatchedImmediateCalls.push(hatched);
    },
    setBondVisuals: () => {
      setBondVisualsCalls++;
    },
    getHotspotWorldPosition: () => {},
  };

  const nestInteractions = {
    resetForSpeciesSwitch: () => {},
    syncProgression: () => ({ newlyBloomedTier: null, newlyBloomedCharm: false }),
  };

  const toys = {
    setMusicalRainbowBallEnabled: () => {},
    hideBandInstrumentForSpecies: () => {},
    hasActiveBandInstruments: () => false,
    spawnStompRipple: () => {},
    syncBandInstruments: () => {},
    spawnBandInstruments: () => {},
  };

  const particles = {
    burstSparkles: () => {},
    burstMusicalNotes: () => {},
  };

  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 30);
  camera.position.set(0, 1.0, 2.0);
  camera.lookAt(0, 0.3, 0);
  camera.updateMatrixWorld(true);

  const triggerPhotoFlash = vi.fn<() => void>();
  const livingRoomController = new LivingRoomController('morning');
  const host: CompanionPoolHost = {
    render: {
      scene: new THREE.Scene(),
      renderer: { domElement: {} } as unknown as CompanionPoolHost['render']['renderer'],
      camera,
      controls: { target: new THREE.Vector3() } as unknown as CompanionPoolHost['render']['controls'],
      storage,
    },
    world: {
      roomWorld: {
        playArea: area,
        syncNestZone: () => {},
        ensureArPlaypenIncludes: () => {},
      } as unknown as CompanionPoolHost['world']['roomWorld'],
      eggNest: eggNest as unknown as CompanionPoolHost['world']['eggNest'],
      nestInteractions: nestInteractions as unknown as CompanionPoolHost['world']['nestInteractions'],
      toys: toys as unknown as CompanionPoolHost['world']['toys'],
      toySims: new PlayroomToySims(),
      particles: particles as unknown as CompanionPoolHost['world']['particles'],
      audio: audio as unknown as CompanionPoolHost['world']['audio'],
      playdateDirector,
      playerHeadWorld: new THREE.Vector3(0, 1.3, 1.5),
      nestPos,
      isWinterSeasonActive: () => false,
    },
    livingRoom: {
      livingRoomActor: {
        setEarnedDailyStampCount: () => {},
        setPortraitSpecies: () => {},
      } as unknown as CompanionPoolHost['livingRoom']['livingRoomActor'],
    },
    ar: {
      quickRing: quickRing as unknown as CompanionPoolHost['ar']['quickRing'],
      cameraAr: { getVideoElement: () => null } as unknown as CompanionPoolHost['ar']['cameraAr'],
      photoPlayroom: { getImageElement: () => null } as unknown as CompanionPoolHost['ar']['photoPlayroom'],
    },
    overlays: { triggerPhotoFlash },
    gimmicks,
    session: {
      isMenuShowcaseActive: () => menuShowcaseActive,
      isWebXrActive: () => false,
      isCameraArActive: () => false,
      isPhotoPlayroomActive: () => false,
      isDesktopPhotoBackdropActive: () => false,
      isHandheldOverlayActive: () => false,
      isArNestPlaced: () => arNestPlaced,
      getActiveTabletCamera: () => camera,
      getActiveCameraBasis: (p, f, r, u) => {
        p.set(0, 1.0, 2.0);
        f.set(0, 0, -1);
        r.set(1, 0, 0);
        u.set(0, 1, 0);
      },
      syncScreenPerchOffer: () => {},
      handleShowcaseSpeciesChanged: () => {},
      triggerMenuShowcaseGreet: () => {},
    },
    actions: {
      showBondToast: (msg) => {
        toasts.push(msg);
      },
      updateHintForState: () => {},
      updateTabletHint: () => {},
    },
    xr: { clearHeldItem: () => {} },
    entryScreen,
    hud,
    stampCard: {
      isOpen: () => false,
      refreshIfOpen: () => {},
    } as unknown as CompanionPoolHost['stampCard'],
  };

  const pool = new CompanionPool(host, {
    profilesState,
    qaBondLevelOverride: null,
    initialSlot,
    prototypes: new SharedPrototypeRegistry(),
    warmUpShaders: async () => {},
    createSlotFactory: async (sid, profile) =>
      createStubSlot(sid, profile, nestPos, actorRecords, {
        petZone: opts?.petZoneBySpecies?.[sid] ?? null,
        hitY: opts?.hitYBySpecies?.[sid],
      }),
  });
  const bandJam = new BandJamController({
    world: host.world,
    livingRoom: { livingRoomController },
    gimmicks,
    pool,
    session: host.session,
    actions: host.actions,
  });
  return {
    pool,
    bandJam,
    storage,
    profilesState,
    nestPos,
    gimmicks,
    dismissedGimmicks,
    actorRecords,
    audioSpeciesCalls,
    quickRingSpeciesCalls,
    eggHatchedImmediateCalls,
    getSetBondVisualsCalls: () => setBondVisualsCalls,
    toasts,
  };
}

describe('CompanionPool behavioral contract', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('switchSpecies updates lead species, preserves AR nestPos, transitions gimmicks, and persists', async () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby', 'trike_baby'], arNestPlaced: true });
    h.gimmicks.activate('firefly', h.pool.getGimmickCtx());

    await h.pool.switchSpecies('trike_baby');

    expect(h.pool.roster.activeSpeciesId).toBe('trike_baby');
    expect(h.pool.brain.profile.speciesId).toBe('trike_baby');
    expect(h.nestPos).toEqual({ x: 0.4, y: 0, z: -0.6 });
    expect(h.audioSpeciesCalls).toContain('trike_baby');
    expect(h.quickRingSpeciesCalls).toContain('trike_baby');
    expect(h.dismissedGimmicks.some((d) => d.id === 'firefly')).toBe(true);
    expect(h.storage.store.size).toBeGreaterThan(0);
  });

  it('manages Playdate lifecycle: inviteAllPlaydateFriends, focusLeadSpecies, togglePlaydateMemberInRoom (with farewell cancel), and setSoloPlaydateMode', async () => {
    vi.useFakeTimers();
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby', 'trike_baby', 'ptero_mini'] });

    await h.pool.inviteAllPlaydateFriends();
    expect(h.pool.isPlaydateActive()).toBe(true);
    expect(new Set(h.pool.activeSlots.map((s) => s.speciesId))).toEqual(
      new Set(['ptero_mini', 'rex_baby', 'trike_baby']),
    );
    expect(h.pool.activeMembers).toHaveLength(3);

    h.pool.focusLeadSpecies('ptero_mini', true);
    expect(h.pool.roster.activeSpeciesId).toBe('ptero_mini');
    expect(h.pool.brain.profile.speciesId).toBe('ptero_mini');
    expect(h.actorRecords.get('ptero_mini')?.pulseHaloCount).toBe(1);

    // Dismissing trike_baby starts farewell timer; re-inviting before 820ms cancels farewell cleanly
    await h.pool.togglePlaydateMemberInRoom('trike_baby');
    const trikeSlot = h.pool.companions.get('trike_baby')!;
    expect(trikeSlot.brain.state).toBe('BUDDY_FAREWELL');

    await h.pool.togglePlaydateMemberInRoom('trike_baby');
    vi.advanceTimersByTime(1000);
    expect(h.pool.activeSlots.some((s) => s.speciesId === 'trike_baby')).toBe(true);

    // Return to solo mode collapses activeSlots to just the lead species
    await h.pool.setSoloPlaydateMode();
    expect(h.pool.isPlaydateActive()).toBe(false);
    expect(h.pool.activeSlots).toHaveLength(1);
    expect(h.pool.activeSlots[0].speciesId).toBe('ptero_mini');
  });

  it('callDinosToBedtime clears active gimmicks and tucks in both ground and flying Playdate buddies', async () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby', 'ptero_mini'] });
    await h.pool.inviteAllPlaydateFriends();
    h.gimmicks.activate('bubbles', h.pool.getGimmickCtx());

    const pteroBrain = h.pool.getActiveSlotBySpecies('ptero_mini')!.brain;
    pteroBrain.state = 'FLY_PATROL';

    h.pool.callDinosToBedtime();

    expect(h.dismissedGimmicks.some((d) => d.id === 'bubbles' && d.reason === 'bedtime')).toBe(true);
    expect(h.pool.brain.isHeadingToSleep()).toBe(true);
    expect(pteroBrain.isHeadingToSleep()).toBe(true);
  });

  it('resetEgg resets target profile to egg, clears wearables/scale, and exits Playdate when < 2 hatched', async () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby', 'trike_baby'] });
    await h.pool.inviteAllPlaydateFriends();
    expect(h.pool.isPlaydateActive()).toBe(true);

    h.pool.resetEgg('rex_baby');

    expect(h.pool.roster.profiles.rex_baby.hatched).toBe(false);
    expect(h.pool.brain.state).toBe('EGG_IDLE');
    expect(h.actorRecords.get('rex_baby')?.appliedWearables).toContainEqual([null, null, null]);
    expect(h.actorRecords.get('rex_baby')?.resetVisualScaleCount).toBeGreaterThan(0);
    expect(h.pool.roster.displayMode).toBe('single');
    expect(h.eggHatchedImmediateCalls).toContain(false);
  });

  it('handleRenamePet sanitizes nickname and persists across reloads', () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby'] });
    h.pool.handleRenamePet('rex_baby', '   Chompy!   ');
    expect(h.pool.roster.profiles.rex_baby.nickname).toBe('Chompy!');

    const reloaded = loadPlayerProfiles(h.storage);
    expect(getActivePlayerProfile(reloaded).roster.profiles.rex_baby.nickname).toBe('Chompy!');
  });

  it('supports multi-kid profile create, switch, update, and delete cleanly', async () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby'] });
    const initialId = h.profilesState.activeProfileId;

    await h.pool.handleCreateProfile({ name: 'Maya', avatar: 'star', colorHex: '#f59e0b' });
    const mayaId = h.profilesState.activeProfileId;
    expect(mayaId).not.toBe(initialId);
    expect(h.profilesState.profiles).toHaveLength(2);

    h.pool.handleUpdateProfile(mayaId, { name: 'Maya S', avatar: 'rainbow', colorHex: '#10b981' });
    expect(getActivePlayerProfile(h.profilesState).name).toBe('Maya S');

    await h.pool.switchPlayerProfile(initialId);
    expect(h.profilesState.activeProfileId).toBe(initialId);
    expect(h.pool.roster.profiles.rex_baby.hatched).toBe(true);

    const deleted = await h.pool.handleDeleteProfile(mayaId);
    expect(deleted).toBe(true);
    expect(h.profilesState.profiles).toHaveLength(1);
  });

  it('findByPetRay prioritizes direct raycastPetZone and falls back cleanly to hitTarget height zone', () => {
    const h = createPoolHarness({
      hatchedSpecies: ['rex_baby'],
      petZoneBySpecies: { rex_baby: null },
      hitYBySpecies: { rex_baby: 0.32 },
    });

    // Ray aiming straight at hitMesh center (0, 0.32, 0) from (0, 0.32, 2)
    const rc = new THREE.Raycaster(new THREE.Vector3(0, 0.32, 2), new THREE.Vector3(0, 0, -1));
    const hitFallback = h.pool.findByPetRay(rc);
    expect(hitFallback).not.toBeNull();
    expect(hitFallback?.slot.speciesId).toBe('rex_baby');
    expect(hitFallback?.zone).toBe('head');

    // When raycastPetZone returns an explicit zone (e.g. 'chin'), it wins immediately
    h.actorRecords.get('rex_baby')!.nextPetZone = 'chin';
    const out = { slot: h.pool.activeSlots[0], zone: 'belly' as PetZone };
    const hitDirect = h.pool.findByPetRay(rc, out);
    expect(hitDirect).toBe(out);
    expect(hitDirect?.zone).toBe('chin');
  });

  it('syncBondVisuals short-circuits unchanged steady-state frames and dispose() stops BandJamSequencer', () => {
    const h = createPoolHarness({ hatchedSpecies: ['rex_baby'] });
    const before = h.getSetBondVisualsCalls();

    h.pool.syncBondVisuals();
    const afterFirst = h.getSetBondVisualsCalls();
    expect(afterFirst).toBe(before + 1);

    // Repeated calls with unchanged bond state do zero work
    h.pool.syncBondVisuals();
    h.pool.syncBondVisuals();
    expect(h.getSetBondVisualsCalls()).toBe(afterFirst);

    // Changing bondXp invalidates the dirty key and re-syncs
    h.pool.brain.profile.bondXp += 25;
    h.pool.syncBondVisuals();
    expect(h.getSetBondVisualsCalls()).toBe(afterFirst + 1);

    // BandJamController.dispose() stops active BandJamSequencer cleanly
    h.bandJam.sequencer.start();
    expect(h.bandJam.isActive()).toBe(true);
    h.bandJam.dispose();
    expect(h.bandJam.isActive()).toBe(false);
    h.pool.dispose();
  });

  it('spawns Playdate companions clear of a solo brachio_baby that appears later in species order', async () => {
    const h = createPoolHarness({
      hatchedSpecies: ['rex_baby', 'ptero_mini', 'trike_baby', 'brachio_baby'],
    });
    await h.pool.switchSpecies('brachio_baby');
    expect(h.pool.activeSlots).toHaveLength(1);
    const brachio = h.pool.activeSlots[0];
    // Place solo brachio_baby right onto the nest front-right spawn arc where earlier species try to spawn
    brachio.brain.x = 0.88;
    brachio.brain.y = 0;
    brachio.brain.z = -0.35;
    brachio.brain.yaw = 0.2;

    await h.pool.inviteAllPlaydateFriends();
    expect(h.pool.activeSlots).toHaveLength(4);

    const bodies: PeerDinoBody[] = h.pool.activeSlots.map((slot) => ({
      speciesId: slot.speciesId,
      x: slot.brain.x,
      y: slot.brain.y,
      z: slot.brain.z,
      yaw: slot.brain.yaw,
      scale: getPetScale(slot.brain.profile),
      isFlying: slot.brain.isFlyingState(),
      crouchScaleY: 1,
      mobility: 1,
    }));
    const overlap = createPairOverlapResult();
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const res = evaluateDinoPairOverlap(bodies[i], bodies[j], 0, overlap);
        expect(
          res.overlapping
            ? `${bodies[i].speciesId}-${bodies[j].speciesId}:${res.penetration.toFixed(3)}`
            : '',
        ).toBe('');
      }
    }
    h.pool.dispose();
  });
});
