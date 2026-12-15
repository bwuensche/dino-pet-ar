import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import { BowlingSim } from '../../src/core/sims/bowlingSim.ts';
import { BubbleSim } from '../../src/core/sims/bubbleSim.ts';
import { SnowballSim } from '../../src/core/sims/snowballSim.ts';
import {
  computeGroundedSphereVisualY,
  FETCH_BALL_RADIUS,
  resolveToyRoomCollision,
  type ToyBounceResult,
} from '../../src/core/sims/toyPhysics.ts';
import { TreatPoolSim } from '../../src/core/sims/treatPoolSim.ts';
import { sampleTugRopeCurve, TUG_CURVE_SEGMENTS, TugRopeSim } from '../../src/core/sims/tugRopeSim.ts';
import { DinoActor } from '../../src/render/dino/dinoActor.ts';
import { WearableMountController } from '../../src/render/dino/wearableMount.ts';
import { EggNestActor } from '../../src/render/scene/eggNestActor.ts';
import { createGpuDisposalRegistry, type GLTF } from '../../src/render/scene/gltfLoaders.ts';
import { LivingRoomActor } from '../../src/render/scene/livingRoomActor.ts';
import { SharedPrototypeRegistry } from '../../src/render/scene/sharedPrototypeRegistry.ts';
import { BandInstrumentRenderer } from '../../src/render/toys/bandInstrumentRenderer.ts';
import { SnowballRenderer } from '../../src/render/toys/snowballRenderer.ts';
import { ToyManager } from '../../src/render/toys/toyManager.ts';
import { QuickRing3D } from '../../src/render/xrUi/quickRing3D.ts';
import { XrInputAdapter } from '../../src/xr/inputAdapter.ts';
import { RoomWorld, SOLID_OCCLUSION_LABELS } from '../../src/xr/spatial/roomWorld.ts';

interface JointSpec {
  x: number;
  y: number;
  z: number;
  radius?: number;
}

function makeMockXrHandFrame(
  side: 'left' | 'right',
  joints: Record<string, JointSpec>,
): { frame: XRFrame; refSpace: XRReferenceSpace } {
  const jointMap = new Map<string, XRJointSpace>();
  const poseMap = new Map<XRJointSpace, XRJointPose>();
  for (const [name, spec] of Object.entries(joints)) {
    const space = { jointName: name } as unknown as XRJointSpace;
    jointMap.set(name, space);
    poseMap.set(space, {
      transform: {
        position: { x: spec.x, y: spec.y, z: spec.z, w: 1 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      radius: spec.radius ?? 0.009,
    } as unknown as XRJointPose);
  }
  const hand = {
    get: (name: string) => jointMap.get(name),
  } as unknown as XRHand;
  const source = {
    handedness: side,
    hand,
  } as unknown as XRInputSource;
  const frame = {
    session: { inputSources: [source] },
    getJointPose: (space: XRJointSpace) => poseMap.get(space) ?? null,
  } as unknown as XRFrame;
  const refSpace = {} as XRReferenceSpace;
  return { frame, refSpace };
}

describe('QuickRing3D fixed clock angles & non-overlapping capture radii (LEARNINGS §1.3)', () => {
  it('keeps the 8 core slot positions locked across Winter, Xylophone, Playdate & species switches with > 2*captureRadius spacing', () => {
    const scene = new THREE.Scene();
    const prototypes = new SharedPrototypeRegistry();
    const ring = new QuickRing3D(scene, prototypes);

    type InternalSlot = { kind: string; baseLocalPos: THREE.Vector3; group: THREE.Group };
    const allSlots = (ring as unknown as { slots: InternalSlot[] }).slots;
    const coreSlots = allSlots.slice(0, 8);
    expect(coreSlots).toHaveLength(8);

    const baseline = coreSlots.map((s) => s.baseLocalPos.clone());

    // Adjacent core slot chord distance must strictly exceed 2 * HIT_CAPTURE_RADIUS (0.092 m)
    const hitCaptureRadius = 0.046;
    for (let i = 0; i < baseline.length; i++) {
      const next = baseline[(i + 1) % baseline.length];
      expect(baseline[i].distanceTo(next)).toBeGreaterThan(hitCaptureRadius * 2);
    }

    // Toggling seasonal/bonus slots & switching all 4 species must NEVER reflow the 8 core clock angles
    ring.setWinterMode(true);
    ring.setXylophoneUnlocked(true);
    ring.setPlaydateActive(true);
    for (const speciesId of ['ptero_mini', 'trike_baby', 'brachio_baby', 'rex_baby'] as const) {
      ring.setSpeciesMode(speciesId);
      for (let i = 0; i < coreSlots.length; i++) {
        expect(coreSlots[i].baseLocalPos.distanceTo(baseline[i])).toBeLessThan(1e-6);
      }
    }

    // Bonus slots live cleanly on the elevated outer arc (y > 0.05 m), never colliding with core ring y = 0.012 m
    const snowSlot = allSlots.find((s) => s.kind === 'snowball');
    const xyloSlot = allSlots.find((s) => s.kind === 'xylophone');
    expect(snowSlot?.baseLocalPos.y).toBeGreaterThan(0.05);
    expect(xyloSlot?.baseLocalPos.y).toBeGreaterThan(0.05);
  });
});

function makeRightHandJoints(
  pinchDist: number,
  xOffset = 0,
  yOffset = 1.15,
  zOffset = -0.35,
): Record<string, JointSpec> {
  return {
    wrist: { x: xOffset, y: yOffset, z: zOffset + 0.08 },
    'middle-finger-metacarpal': { x: xOffset, y: yOffset, z: zOffset + 0.04 },
    // Index metacarpal to the left (-x) and pinky to the right (+x) for right hand -> palm normal points +Y (up)
    'index-finger-metacarpal': { x: xOffset - 0.03, y: yOffset, z: zOffset + 0.02 },
    'pinky-finger-metacarpal': { x: xOffset + 0.03, y: yOffset, z: zOffset + 0.02 },
    'index-finger-tip': { x: xOffset, y: yOffset + pinchDist * 0.5, z: zOffset },
    'thumb-tip': { x: xOffset, y: yOffset - pinchDist * 0.5, z: zOffset },
  };
}

describe('XrInputAdapter pinch hysteresis, NaN pose rejection & velocity smoothing (LEARNINGS §1.2, §1.3, Sec 2)', () => {
  const headWorld = new THREE.Vector3(0, 1.55, 0);

  it('enforces pinch start (< 0.025m) and release (> 0.040m) hysteresis without mid-band flicker', () => {
    const adapter = new XrInputAdapter();

    // 30 mm separation -> NOT pinching yet
    let mock = makeMockXrHandFrame('right', makeRightHandJoints(0.03));
    adapter.update(mock.frame, mock.refSpace, headWorld, 1 / 72);
    expect(adapter.right.snapshot.tracked).toBe(true);
    expect(adapter.right.snapshot.pinching).toBe(false);

    // 20 mm separation -> latches pinch
    mock = makeMockXrHandFrame('right', makeRightHandJoints(0.02));
    adapter.update(mock.frame, mock.refSpace, headWorld, 1 / 72);
    expect(adapter.right.snapshot.pinching).toBe(true);
    expect(adapter.right.snapshot.pinchJustStarted).toBe(true);

    // 32 mm separation (inside hysteresis band) -> stays pinched!
    mock = makeMockXrHandFrame('right', makeRightHandJoints(0.032));
    adapter.update(mock.frame, mock.refSpace, headWorld, 1 / 72);
    expect(adapter.right.snapshot.pinching).toBe(true);
    expect(adapter.right.snapshot.pinchJustStarted).toBe(false);
    expect(adapter.right.snapshot.pinchJustEnded).toBe(false);

    // 45 mm separation -> releases cleanly
    mock = makeMockXrHandFrame('right', makeRightHandJoints(0.045));
    adapter.update(mock.frame, mock.refSpace, headWorld, 1 / 72);
    expect(adapter.right.snapshot.pinching).toBe(false);
    expect(adapter.right.snapshot.pinchJustEnded).toBe(true);
  });

  it('rejects non-finite XR joint poses without poisoning tipPos or palmPos', () => {
    const adapter = new XrInputAdapter();

    const valid = makeMockXrHandFrame('right', makeRightHandJoints(0.05, 0.2, 1.1, -0.4));
    adapter.update(valid.frame, valid.refSpace, headWorld, 1 / 72);
    const savedTip = adapter.right.snapshot.tipPos.clone();

    const broken = makeMockXrHandFrame('right', {
      ...makeRightHandJoints(0.05),
      'index-finger-tip': { x: Number.NaN, y: 1.1, z: -0.4 },
    });
    adapter.update(broken.frame, broken.refSpace, headWorld, 1 / 72);
    expect(adapter.right.snapshot.tracked).toBe(false);
    expect(Number.isFinite(adapter.right.snapshot.tipPos.x)).toBe(true);
    expect(adapter.right.snapshot.tipPos.distanceTo(savedTip)).toBeLessThan(1e-6);
  });

  it('smooths velocity across the 5-frame rolling window so a 1-frame jitter spike is damped', () => {
    const adapter = new XrInputAdapter();
    const dt = 0.02;
    // Establish 4 steady frames moving at 0.5 m/s along -Z
    for (let i = 0; i < 5; i++) {
      const m = makeMockXrHandFrame('right', makeRightHandJoints(0.02, 0, 1.15, -0.3 - i * 0.01));
      adapter.update(m.frame, m.refSpace, headWorld, dt);
    }
    expect(adapter.right.snapshot.speed).toBeCloseTo(0.5, 2);

    // Inject a single 1-frame 5.0 m/s spike -> rolling average damps it to ~1.4 m/s (<< 5.0 m/s)
    const spike = makeMockXrHandFrame('right', makeRightHandJoints(0.02, 0, 1.15, -0.34 - 0.1));
    adapter.update(spike.frame, spike.refSpace, headWorld, dt);
    expect(adapter.right.snapshot.speed).toBeGreaterThan(1.0);
    expect(adapter.right.snapshot.speed).toBeLessThan(2.0);
  });

  it('disambiguates left-hand palm-up Quick Ring from left-hand falconry perch offer', () => {
    const adapter = new XrInputAdapter();
    // On a left hand held palm-up facing you, index is on the left (-X) and pinky is on the right (+X),
    // so cross(pinky - wrist, index - wrist) points +Y toward the headset!
    const leftPalmUp: Record<string, JointSpec> = {
      wrist: { x: -0.15, y: 1.15, z: -0.25 },
      'middle-finger-metacarpal': { x: -0.15, y: 1.15, z: -0.29 },
      'index-finger-metacarpal': { x: -0.18, y: 1.15, z: -0.31 },
      'pinky-finger-metacarpal': { x: -0.12, y: 1.15, z: -0.31 },
      'index-finger-tip': { x: -0.18, y: 1.17, z: -0.35 },
      'thumb-tip': { x: -0.24, y: 1.15, z: -0.32 },
    };
    for (let i = 0; i < 20; i++) {
      const m = makeMockXrHandFrame('left', leftPalmUp);
      adapter.update(m.frame, m.refSpace, headWorld, 0.025);
    }
    expect(adapter.left.snapshot.palmUpHeld).toBe(true);
    expect(adapter.isQuickRingRequested()).toBe(true);
    expect(adapter.left.snapshot.perchOfferHeld).toBe(false);
  });
});

describe('DinoActor GPU disposal of cloned wearable flex materials (LEARNINGS §1.1)', () => {
  it('disposes body meshes & cloned wearable flex materials headlessly without disposing shared wearable prototypes', () => {
    const scene = new THREE.Scene();
    const actor = new DinoActor(scene);

    const modelRoot = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const bodyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    modelRoot.add(bodyMesh);

    const sharedProtoGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const sharedProtoTex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    const sharedProtoMat = new THREE.MeshStandardMaterial({ map: sharedProtoTex });
    const clonedFlexMat = sharedProtoMat.clone();
    clonedFlexMat.userData.isClonedWearableFlexMat = true;

    const wearableFlexMesh = new THREE.Mesh(sharedProtoGeo, clonedFlexMat);
    wearableFlexMesh.userData.isWearableInstance = true;
    const wearableSharedMesh = new THREE.Mesh(sharedProtoGeo, sharedProtoMat);
    wearableSharedMesh.userData.isWearableInstance = true;
    modelRoot.add(wearableFlexMesh, wearableSharedMesh);

    const bodyGeoDispose = vi.spyOn(bodyGeo, 'dispose');
    const bodyMatDispose = vi.spyOn(bodyMat, 'dispose');
    const bodyTexDispose = vi.spyOn(bodyTex, 'dispose');
    const clonedFlexMatDispose = vi.spyOn(clonedFlexMat, 'dispose');
    const protoGeoDispose = vi.spyOn(sharedProtoGeo, 'dispose');
    const protoMatDispose = vi.spyOn(sharedProtoMat, 'dispose');
    const protoTexDispose = vi.spyOn(sharedProtoTex, 'dispose');

    const internal = actor as unknown as {
      modelRoot: THREE.Object3D | null;
      disposeCurrentModel: () => void;
    };
    internal.modelRoot = modelRoot;
    actor.root.add(modelRoot);
    internal.disposeCurrentModel();

    expect(bodyGeoDispose).toHaveBeenCalledTimes(1);
    expect(bodyMatDispose).toHaveBeenCalledTimes(1);
    expect(bodyTexDispose).toHaveBeenCalledTimes(1);
    expect(clonedFlexMatDispose).toHaveBeenCalledTimes(1);

    expect(protoGeoDispose).not.toHaveBeenCalled();
    expect(protoMatDispose).not.toHaveBeenCalled();
    expect(protoTexDispose).not.toHaveBeenCalled();

    actor.dispose();
  });

  it('WearableMountController skips unmounted sockets before flex cloning and cleans up anchors & cloned flex materials on re-mount', () => {
    const prototypes = new SharedPrototypeRegistry();
    const controller = new WearableMountController(prototypes);

    // Build synthetic wearables scene containing a neck cape (flex shader) and a hat (missing socket in pass 1)
    const wearablesScene = new THREE.Group();
    const capeGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const capeMat = new THREE.MeshStandardMaterial({ color: 0xcc3333 });
    const capeNode = new THREE.Mesh(capeGeo, capeMat);
    capeNode.name = 'wearable_superhero_cape';
    const hatGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const hatMat = new THREE.MeshStandardMaterial({ color: 0x3366cc });
    const hatNode = new THREE.Mesh(hatGeo, hatMat);
    hatNode.name = 'wearable_santa_hat';
    wearablesScene.add(capeNode, hatNode);

    prototypes.registerWearablesFromGltf(wearablesScene, null);

    const actorRoot = new THREE.Group();
    const neckSocket = new THREE.Group();
    actorRoot.add(neckSocket);

    const hatMatCloneSpy = vi.spyOn(hatMat, 'clone');
    const capeGeoDisposeSpy = vi.spyOn(capeGeo, 'dispose');
    const capeMatDisposeSpy = vi.spyOn(capeMat, 'dispose');

    // Pass 1: only socketNeck exists (socketHat is null) -> mountWearables prepares anchors lazily (0 clones yet!)
    controller.mountWearables(actorRoot, 'rex_baby', {
      headBone: null,
      neckBone: null,
      jawBone: null,
      socketMouth: null,
      socketHat: null,
      socketNeck: neckSocket,
    });
    expect(hatMatCloneSpy).not.toHaveBeenCalled();
    expect(neckSocket.children.length).toBe(1);
    expect(neckSocket.children[0].children.length).toBe(0);

    // Equipping superhero_cape lazily clones & flex-patches it; santa_hat still skips because socketHat is null!
    controller.applyWearables('santa_hat', 'superhero_cape', null);
    expect(hatMatCloneSpy).not.toHaveBeenCalled();

    // Find the cloned flex material attached under neckSocket from pass 1
    const firstPassFlexMats: THREE.Material[] = [];
    neckSocket.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
        if (obj.material.userData?.isClonedWearableFlexMat) {
          firstPassFlexMats.push(obj.material);
        }
      }
    });
    expect(firstPassFlexMats.length).toBe(1);
    const firstFlexDisposeSpy = vi.spyOn(firstPassFlexMats[0], 'dispose');

    // Pass 2: re-mounting detaches pass 1's upright anchor and disposes its cloned flex material
    controller.mountWearables(actorRoot, 'rex_baby', {
      headBone: null,
      neckBone: null,
      jawBone: null,
      socketMouth: null,
      socketHat: null,
      socketNeck: neckSocket,
    });
    expect(firstFlexDisposeSpy).toHaveBeenCalledTimes(1);
    expect(neckSocket.children.length).toBe(1);
    controller.applyWearables('santa_hat', 'superhero_cape', null);

    // clearMounted() detaches the pass 2 anchor and disposes its cloned flex material without touching shared prototypes
    const secondPassFlexMats: THREE.Material[] = [];
    neckSocket.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
        if (obj.material.userData?.isClonedWearableFlexMat) {
          secondPassFlexMats.push(obj.material);
        }
      }
    });
    expect(secondPassFlexMats.length).toBe(1);
    const secondFlexDisposeSpy = vi.spyOn(secondPassFlexMats[0], 'dispose');

    controller.dispose();
    expect(secondFlexDisposeSpy).toHaveBeenCalledTimes(1);
    expect(neckSocket.children.length).toBe(0);
    expect(capeGeoDisposeSpy).not.toHaveBeenCalled();
    expect(capeMatDisposeSpy).not.toHaveBeenCalled();

    prototypes.dispose();
    expect(capeGeoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(capeMatDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('disposes freshly loaded GLB resources if DinoActor.dispose() or SharedPrototypeRegistry.dispose() runs while loads are in flight', async () => {
    const scene = new THREE.Scene();

    let resolveModel!: (g: GLTF) => void;
    let resolveWearables!: (g: GLTF) => void;
    let resolveToys!: (g: GLTF) => void;
    const modelPromise = new Promise<GLTF>((res) => {
      resolveModel = res;
    });
    const wearablesPromise = new Promise<GLTF>((res) => {
      resolveWearables = res;
    });
    const toysPromise = new Promise<GLTF>((res) => {
      resolveToys = res;
    });

    const prototypes = new SharedPrototypeRegistry({
      loadGltf: (url) =>
        url.includes('wearables')
          ? wearablesPromise
          : url.includes('toys')
            ? toysPromise
            : Promise.reject(new Error('skip')),
    });
    const actor = new DinoActor(scene, {
      prototypes,
      loadGltf: () => modelPromise,
    });

    const loadTask = actor.load('assets/models/rex_baby.glb', 'rex_baby');
    const protoTask = prototypes.loadAll();

    // Dispose BEFORE the async loads resolve
    actor.dispose();
    prototypes.dispose();

    const bodyGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const bodyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex });
    const modelScene = new THREE.Group();
    modelScene.add(new THREE.Mesh(bodyGeo, bodyMat));

    const hatGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const hatTex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    const hatMat = new THREE.MeshStandardMaterial({ map: hatTex });
    const wearablesScene = new THREE.Group();
    wearablesScene.add(new THREE.Mesh(hatGeo, hatMat));

    const toyGeo = new THREE.SphereGeometry(0.05, 8, 6);
    const toyTex = new THREE.DataTexture(new Uint8Array([0, 255, 0, 255]), 1, 1);
    const toyMat = new THREE.MeshStandardMaterial({ map: toyTex });
    const toysScene = new THREE.Group();
    toysScene.add(new THREE.Mesh(toyGeo, toyMat));

    const spies = [
      vi.spyOn(bodyGeo, 'dispose'),
      vi.spyOn(bodyMat, 'dispose'),
      vi.spyOn(bodyTex, 'dispose'),
      vi.spyOn(hatGeo, 'dispose'),
      vi.spyOn(hatMat, 'dispose'),
      vi.spyOn(hatTex, 'dispose'),
      vi.spyOn(toyGeo, 'dispose'),
      vi.spyOn(toyMat, 'dispose'),
      vi.spyOn(toyTex, 'dispose'),
    ];

    resolveModel({ scene: modelScene, animations: [] } as unknown as GLTF);
    resolveWearables({ scene: wearablesScene, animations: [] } as unknown as GLTF);
    resolveToys({ scene: toysScene, animations: [] } as unknown as GLTF);
    await Promise.all([loadTask, protoTask]);

    expect(actor.isLoadedForSpecies('rex_baby')).toBe(false);
    expect(prototypes.hasWearablesLoaded()).toBe(false);
    expect(prototypes.hasToysLoaded()).toBe(false);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });

  it('disposes freshly loaded band_instruments.glb if BandInstrumentRenderer.dispose() runs while load is in flight', async () => {
    const scene = new THREE.Scene();
    let resolveBand!: (gltf: GLTF) => void;
    const bandPromise = new Promise<GLTF>((res) => {
      resolveBand = res;
    });
    const renderer = new BandInstrumentRenderer(scene, {
      loadGltf: () => bandPromise,
    });

    const loadTask = renderer.ensureBandInstrumentsLoaded('assets/models/band_instruments.glb');

    // Dispose while the GLB load is still in flight
    renderer.dispose(createGpuDisposalRegistry());

    const instGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8);
    const instTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const instMat = new THREE.MeshPhysicalMaterial({ clearcoatNormalMap: instTex });
    const gltfScene = new THREE.Group();
    gltfScene.add(new THREE.Mesh(instGeo, instMat));

    const geoDispose = vi.spyOn(instGeo, 'dispose');
    const matDispose = vi.spyOn(instMat, 'dispose');
    const texDispose = vi.spyOn(instTex, 'dispose');

    resolveBand({ scene: gltfScene, animations: [] } as unknown as GLTF);
    await loadTask;

    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
  });

  it('SharedPrototypeRegistry isolates shared toy/wearable prototypes from consumer dispose() and disposes all owned resources once', async () => {
    const scene = new THREE.Scene();
    const snowballGeo = new THREE.SphereGeometry(0.04, 8, 6);
    const snowballTex = new THREE.DataTexture(new Uint8Array([240, 248, 255, 255]), 1, 1);
    const snowballMat = new THREE.MeshStandardMaterial({ map: snowballTex });
    const snowballNode = new THREE.Mesh(snowballGeo, snowballMat);
    snowballNode.name = 'toy_snowball';

    const crownGeo = new THREE.ConeGeometry(0.03, 0.04, 8);
    const crownTex = new THREE.DataTexture(new Uint8Array([255, 215, 0, 255]), 1, 1);
    const crownMat = new THREE.MeshStandardMaterial({ map: crownTex });
    const crownNode = new THREE.Mesh(crownGeo, crownMat);
    crownNode.name = 'wearable_golden_crown';

    const toysScene = new THREE.Group();
    toysScene.add(snowballNode);
    const wearablesScene = new THREE.Group();
    wearablesScene.add(crownNode);

    const prototypes = new SharedPrototypeRegistry({
      loadGltf: async (url) => {
        if (url.includes('toys')) return { scene: toysScene, animations: [] } as unknown as GLTF;
        if (url.includes('wearables')) return { scene: wearablesScene, animations: [] } as unknown as GLTF;
        throw new Error('skip costumes');
      },
    });
    await prototypes.loadAll();

    const toys = new ToyManager(scene, { prototypes });
    await toys.load();
    const snowRenderer = new SnowballRenderer(scene, prototypes);
    const quickRing = new QuickRing3D(scene, prototypes);

    const protoSpies = [
      vi.spyOn(snowballGeo, 'dispose'),
      vi.spyOn(snowballMat, 'dispose'),
      vi.spyOn(snowballTex, 'dispose'),
      vi.spyOn(crownGeo, 'dispose'),
      vi.spyOn(crownMat, 'dispose'),
      vi.spyOn(crownTex, 'dispose'),
    ];

    // Disposing every consumer must NOT dispose shared prototypes owned by SharedPrototypeRegistry
    toys.dispose();
    snowRenderer.dispose();
    quickRing.dispose();
    for (const spy of protoSpies) expect(spy).not.toHaveBeenCalled();

    // Disposing the registry disposes every prototype GPU resource exactly once (and is idempotent)
    prototypes.dispose();
    for (const spy of protoSpies) expect(spy).toHaveBeenCalledTimes(1);
    prototypes.dispose();
    for (const spy of protoSpies) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('RoomWorld Quest 3 occlusion allowlist, renderOrder & InstancedMesh disposal (LEARNINGS §1.1 & §1.2)', () => {
  it('enforces a strict SOLID_OCCLUSION_LABELS allowlist excluding global mesh, walls, ceiling, floor & other', () => {
    for (const allowed of ['couch', 'sofa', 'bed', 'storage', 'cabinet', 'ottoman', 'bench']) {
      expect(SOLID_OCCLUSION_LABELS.has(allowed)).toBe(true);
    }
    for (const blocked of [
      'global mesh',
      'wall',
      'wall face',
      'ceiling',
      'floor',
      'other',
      'table',
      'desk',
    ]) {
      expect(SOLID_OCCLUSION_LABELS.has(blocked)).toBe(false);
    }
  });

  it('renders tabletop occlusion slabs at renderOrder=-1 and excludes clutter, nest & active dino prisms', () => {
    const scene = new THREE.Scene();
    const room = new RoomWorld(scene);
    room.configureArMode(0, 0, 0);

    // Populate handheld obstacles: 1 valid solid couch, 1 tiny clutter blob, 1 overlapping nest, 1 overlapping dino, 1 open table
    room.playArea.obstacles = [
      {
        id: 'couch_far',
        minX: 1.0,
        maxX: 2.0,
        minZ: -1.5,
        maxZ: -0.5,
        height: 0.65,
        openUnderneath: false,
        obb: { cx: 1.5, cz: -1.0, hx: 0.5, hz: 0.5, yaw: 0, area: 1.0, fillRatio: 0.9 },
      },
      {
        // Too small / low clutter -> must NOT create occluder
        id: 'clutter_tiny',
        minX: -1.2,
        maxX: -0.9,
        minZ: -1.2,
        maxZ: -0.9,
        height: 0.22,
        openUnderneath: false,
        obb: { cx: -1.05, cz: -1.05, hx: 0.15, hz: 0.15, yaw: 0, area: 0.09, fillRatio: 0.9 },
      },
      {
        // Overlaps nest at (0, 0) -> must NOT create occluder
        id: 'nest_overlap',
        minX: -0.5,
        maxX: 0.5,
        minZ: -0.5,
        maxZ: 0.5,
        height: 0.5,
        openUnderneath: false,
        obb: { cx: 0.1, cz: 0.1, hx: 0.4, hz: 0.4, yaw: 0, area: 0.64, fillRatio: 0.9 },
      },
      {
        // Overlaps active dino at (-1.5, 0.8) -> must NOT create occluder
        id: 'dino_overlap',
        minX: -2.0,
        maxX: -1.0,
        minZ: 0.3,
        maxZ: 1.3,
        height: 0.55,
        openUnderneath: false,
        obb: { cx: -1.5, cz: 0.8, hx: 0.5, hz: 0.5, yaw: 0, area: 1.0, fillRatio: 0.9 },
      },
      {
        // Open-underneath table -> gets thin 5 cm tabletop slab
        id: 'open_table',
        minX: -1.6,
        maxX: -0.6,
        minZ: -1.6,
        maxZ: -0.8,
        height: 0.52,
        openUnderneath: true,
        obb: { cx: -1.1, cz: -1.2, hx: 0.5, hz: 0.4, yaw: 0, area: 0.8, fillRatio: 0.9 },
      },
    ];

    const internal = room as unknown as {
      tabletopOcclusionInst: THREE.InstancedMesh;
      occlusionMaterial: THREE.MeshBasicMaterial;
      rebuildTabletopOcclusionSlabs: (dinoX?: number, dinoZ?: number) => void;
    };
    internal.rebuildTabletopOcclusionSlabs(-1.5, 0.8);

    // Exactly 2 slabs: the open-underneath tabletop slab + the clear far solid couch
    expect(internal.tabletopOcclusionInst.count).toBe(2);
    expect(internal.tabletopOcclusionInst.visible).toBe(true);
    expect(internal.tabletopOcclusionInst.renderOrder).toBe(-1);
    expect(internal.occlusionMaterial.colorWrite).toBe(false);
    expect(internal.occlusionMaterial.depthWrite).toBe(true);
  });

  it('calls InstancedMesh.dispose() when rebuilding RoomWorld debug overlay', () => {
    const scene = new THREE.Scene();
    const room = new RoomWorld(scene);
    const internal = room as unknown as {
      debugOverlayGroup: THREE.Group;
      rebuildDebugOverlay: () => void;
    };

    const dummyInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial(),
      2,
    );
    const instDisposeSpy = vi.spyOn(dummyInst, 'dispose');
    internal.debugOverlayGroup.add(dummyInst);

    internal.rebuildDebugOverlay();
    expect(instDisposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Scene actor late-async GLB cancellation guards (EggNestActor & LivingRoomActor)', () => {
  it('disposes late-arriving GLBs if EggNestActor.dispose() or LivingRoomActor.dispose() runs while load is in flight', async () => {
    const scene = new THREE.Scene();
    const pendingResolvers: Array<(gltf: GLTF) => void> = [];
    const loadGltf = () =>
      new Promise<GLTF>((res) => {
        pendingResolvers.push(res);
      });

    const eggNest = new EggNestActor(scene, { loadGltf });
    const livingRoom = new LivingRoomActor({ loadGltf });

    const nestTask = eggNest.load();
    const roomTask = livingRoom.ensureLoaded();
    expect(pendingResolvers.length).toBe(3);

    // Dispose both actors BEFORE their async GLB loads settle
    eggNest.dispose();
    livingRoom.dispose();

    const spies: Array<ReturnType<typeof vi.spyOn>> = [];
    for (const resolveGltf of pendingResolvers) {
      const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
      const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const mat = new THREE.MeshStandardMaterial({ map: tex });
      const root = new THREE.Group();
      root.add(new THREE.Mesh(geo, mat));
      spies.push(vi.spyOn(geo, 'dispose'), vi.spyOn(mat, 'dispose'), vi.spyOn(tex, 'dispose'));
      resolveGltf({ scene: root, animations: [] } as unknown as GLTF);
    }

    await Promise.all([nestTask, roomTask]);
    expect(livingRoom.isLoaded()).toBe(false);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('Pure-TS Simulation NaN & Extreme-dt Fuzz Guardrails (src/core/sims/*)', () => {
  const HOSTILE_DTS = [0, -0.05, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 10] as const;

  it('keeps BubbleSim, SnowballSim, TugRopeSim, BowlingSim, TreatPoolSim & toyPhysics 100% finite across hostile dt and non-finite inputs', () => {
    const area = createDefaultPlaypen(0, 0, 0, 2.0);

    // 1. BubbleSim
    const bubbles = new BubbleSim(() => 0.5);
    bubbles.spawnBubble(0.2, 0.5, -0.3, 0.2, 0.1, -0.1, 'medium');
    bubbles.spawnBubble(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.NaN,
      Number.NaN,
    );
    for (const dt of HOSTILE_DTS) {
      expect(() => bubbles.step(dt, area)).not.toThrow();
    }
    bubbles.step(0.016, area);
    for (const slot of bubbles.getSlots()) {
      expect(Number.isFinite(slot.x)).toBe(true);
      expect(Number.isFinite(slot.y)).toBe(true);
      expect(Number.isFinite(slot.z)).toBe(true);
      expect(Number.isFinite(slot.vx)).toBe(true);
      expect(Number.isFinite(slot.vy)).toBe(true);
      expect(Number.isFinite(slot.vz)).toBe(true);
      expect(Number.isFinite(slot.age)).toBe(true);
    }

    // 2. SnowballSim
    const snow = new SnowballSim();
    snow.throwSnowball(0.1, 0.8, -0.2, 1.2, 0.6, -1.0);
    snow.throwSnowball(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NaN,
    );
    snow.rollSnowballOnFloor(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN);
    const dinos = [
      { speciesId: 'rex_baby' as const, x: 0.4, y: 0, z: -0.4, scale: 1, isFlying: false, hatched: true },
    ];
    for (const dt of HOSTILE_DTS) {
      expect(() =>
        snow.step(dt, area, dinos, { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 }),
      ).not.toThrow();
    }
    snow.step(0.016, area, dinos, { x: 0, y: 1.4, z: 0.6 });
    for (const sb of snow.snowballs) {
      expect(Number.isFinite(sb.x)).toBe(true);
      expect(Number.isFinite(sb.y)).toBe(true);
      expect(Number.isFinite(sb.z)).toBe(true);
      expect(Number.isFinite(sb.vx)).toBe(true);
      expect(Number.isFinite(sb.vy)).toBe(true);
      expect(Number.isFinite(sb.vz)).toBe(true);
      expect(Number.isFinite(sb.radius)).toBe(true);
    }

    // 3. TugRopeSim & sampleTugRopeCurve
    const tug = new TugRopeSim();
    tug.startPlayerInvite(
      { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: Number.NEGATIVE_INFINITY },
      Number.NaN,
    );
    tug.startPlayerTug({ x: 0.1, y: 0.25, z: 0.1 });
    tug.setPlayerAnchor({ x: Number.NaN, y: 0.3, z: Number.POSITIVE_INFINITY }, 0);
    for (const dt of HOSTILE_DTS) {
      expect(() =>
        tug.update(
          dt,
          Number.NaN,
          { x: Number.NaN, y: 0.25, z: 0 },
          { x: 0.3, y: Number.POSITIVE_INFINITY, z: 0 },
        ),
      ).not.toThrow();
    }
    tug.update(0.016, 0, { x: 0.1, y: 0.25, z: 0.1 }, null);
    const snap = tug.getSnapshot();
    for (const val of [
      snap.endA.x,
      snap.endA.y,
      snap.endA.z,
      snap.endB.x,
      snap.endB.y,
      snap.endB.z,
      snap.tension01,
      snap.pullMeter01,
      snap.liftFactor01,
      snap.twangPhase,
    ]) {
      expect(Number.isFinite(val)).toBe(true);
    }
    const curveBuf = new Float32Array((TUG_CURVE_SEGMENTS + 1) * 3);
    sampleTugRopeCurve(
      { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 },
      { x: 0.3, y: Number.NaN, z: Number.NEGATIVE_INFINITY },
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      curveBuf,
    );
    for (let i = 0; i < curveBuf.length; i++) {
      expect(Number.isFinite(curveBuf[i])).toBe(true);
    }

    // 4. BowlingSim
    const bowling = new BowlingSim(() => 0.5);
    bowling.spawnLane(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NEGATIVE_INFINITY, area);
    bowling.nudgeMelon(Number.POSITIVE_INFINITY, Number.NaN);
    for (const dt of HOSTILE_DTS) {
      expect(() => bowling.step(dt, area)).not.toThrow();
    }
    bowling.step(0.016, area);
    expect(Number.isFinite(bowling.melonPos.x)).toBe(true);
    expect(Number.isFinite(bowling.melonPos.y)).toBe(true);
    expect(Number.isFinite(bowling.melonPos.z)).toBe(true);
    expect(Number.isFinite(bowling.melonVel.x)).toBe(true);
    expect(Number.isFinite(bowling.melonVel.y)).toBe(true);
    expect(Number.isFinite(bowling.melonVel.z)).toBe(true);
    for (const pin of bowling.pins) {
      expect(Number.isFinite(pin.pos.x)).toBe(true);
      expect(Number.isFinite(pin.pos.y)).toBe(true);
      expect(Number.isFinite(pin.pos.z)).toBe(true);
    }

    // 5. TreatPoolSim
    const treats = new TreatPoolSim(() => 0.5);
    treats.holdTreat('berry', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN);
    treats.tossTreat(
      'fish',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
    );
    for (const dt of HOSTILE_DTS) {
      expect(() => treats.step(dt, area)).not.toThrow();
    }
    treats.step(0.016, area);
    for (const slot of treats.slots) {
      expect(Number.isFinite(slot.pos.x)).toBe(true);
      expect(Number.isFinite(slot.pos.y)).toBe(true);
      expect(Number.isFinite(slot.pos.z)).toBe(true);
      expect(Number.isFinite(slot.vel.x)).toBe(true);
      expect(Number.isFinite(slot.vel.y)).toBe(true);
      expect(Number.isFinite(slot.vel.z)).toBe(true);
    }

    // 6. toyPhysics (resolveToyRoomCollision & computeGroundedSphereVisualY)
    const bounceOut: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    for (const dt of HOSTILE_DTS) {
      const pos = { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: Number.NEGATIVE_INFINITY };
      const vel = { x: Number.POSITIVE_INFINITY, y: Number.NaN, z: Number.NEGATIVE_INFINITY };
      expect(() =>
        resolveToyRoomCollision(pos, vel, area, FETCH_BALL_RADIUS, 0.65, dt, bounceOut),
      ).not.toThrow();
      expect(Number.isFinite(pos.x)).toBe(true);
      expect(Number.isFinite(pos.y)).toBe(true);
      expect(Number.isFinite(pos.z)).toBe(true);
      expect(Number.isFinite(vel.x)).toBe(true);
      expect(Number.isFinite(vel.y)).toBe(true);
      expect(Number.isFinite(vel.z)).toBe(true);
    }
    expect(
      Number.isFinite(
        computeGroundedSphereVisualY(
          Number.NaN,
          Number.POSITIVE_INFINITY,
          Number.NaN,
          Number.NaN,
          Number.NaN,
        ),
      ),
    ).toBe(true);
  });
});
