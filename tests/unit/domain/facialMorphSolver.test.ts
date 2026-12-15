import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BRAIN_STATE_PRIORITY, type BrainState } from '../../../src/core/brain/petBrain.ts';
import {
  AMBIENT_BLINK_SUPPRESSED_CLIPS,
  computeWingFoldDrapeTarget,
  createFacialMorphState,
  createFacialMorphWeights,
  stepAmbientBlink,
  stepFacialMorphs,
  stepWingFoldDrape,
  WING_FOLD_DRAPE_MAX_RAD,
  WING_FOLD_DRAPE_MIN_RAD,
} from '../../../src/core/brain/facialMorphSolver.ts';
import { PetBrain } from '../../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { WEARABLE_CATALOG } from '../../../src/core/domain/wearables.ts';
import { createDefaultPlaypen } from '../../../src/core/navigation/roomGraph.ts';
import { ALL_SPECIES_IDS } from '../../../src/core/domain/species.ts';
import { DinoActor } from '../../../src/render/dino/dinoActor.ts';
import { SharedPrototypeRegistry } from '../../../src/render/scene/sharedPrototypeRegistry.ts';
import { SnowballRenderer } from '../../../src/render/toys/snowballRenderer.ts';
import {
  applyDinoShadowDetail,
  buildBiologicalSkinSnippet,
  enhanceSpeciesMaterials,
  MEMBRANE_BACK_STRENGTH_MAX,
  MEMBRANE_SSS_STRENGTH_MAX,
  resolveBiologicalSkinUniformValues,
  stripZeroDeltaMorphTargets,
} from '../../../src/render/dino/skinShader.ts';
import { BIOLOGICAL_SKIN_PROFILES } from '../../../src/render/dino/speciesRenderProfiles.ts';
import {
  createUprightBoneAnchor,
  MOUNTED_PROP_ANIM_FREQ_HZ,
  WEARABLE_MAX_OSC_FREQ_HZ,
  WEARABLE_RENDER_PROFILES,
  WearableMountController,
} from '../../../src/render/dino/wearableMount.ts';

const ALL_BRAIN_STATES = Object.keys(BRAIN_STATE_PRIORITY) as BrainState[];

function makeBaseSnapshot(speciesId: (typeof ALL_SPECIES_IDS)[number]) {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
  const area = createDefaultPlaypen();
  brain.state = 'IDLE';
  return brain.getSnapshot(area);
}

describe('Pure-TS Facial Morph & Wing-Fold Drape Solver (src/core/brain/facialMorphSolver.ts)', () => {
  it('produces finite [0, 1] weights with zero-GC in-place mutation across all 81 BrainStates x 4 species', () => {
    expect(ALL_BRAIN_STATES.length).toBe(81);

    for (const speciesId of ALL_SPECIES_IDS) {
      const snap = makeBaseSnapshot(speciesId);
      const state = createFacialMorphState();
      const out = createFacialMorphWeights();

      for (let i = 0; i < ALL_BRAIN_STATES.length; i++) {
        snap.state = ALL_BRAIN_STATES[i];
        const returned = stepFacialMorphs(state, out, snap, 0.05, i * 0.05, 1.55);
        expect(returned).toBe(out);
        for (const v of [
          out.happy_smile,
          out.blink_crescent,
          out.puff_cheeks,
          out.brow_fierce,
          out.wing_fold_drape,
        ]) {
          expect(Number.isFinite(v), `${speciesId}:${snap.state} non-finite morph weight`).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }

      // Guard against NaN / negative dt and NaN snapshot scalars
      snap.state = 'TUG_PULL';
      snap.tugTension01 = Number.NaN;
      snap.moodIntensity = Number.NaN;
      snap.slowPetCalm01 = Number.NaN;
      stepFacialMorphs(state, out, snap, Number.NaN, Number.NaN, Number.NaN);
      expect(Number.isFinite(out.happy_smile)).toBe(true);
      expect(Number.isFinite(out.blink_crescent)).toBe(true);
      expect(Number.isFinite(out.puff_cheeks)).toBe(true);
      expect(Number.isFinite(out.brow_fierce)).toBe(true);
      expect(Number.isFinite(out.wing_fold_drape)).toBe(true);
    }
  });

  it('puffs cheeks strictly during sneeze inhale and deflates cleanly after sneeze blast', () => {
    const snap = makeBaseSnapshot('rex_baby');
    const state = createFacialMorphState();
    const out = createFacialMorphWeights();

    snap.state = 'SNEEZING';
    snap.sneezeInhaling = true;
    for (let i = 0; i < 20; i++) {
      stepFacialMorphs(state, out, snap, 0.05, i * 0.05);
    }
    expect(out.puff_cheeks).toBeGreaterThan(0.75);

    // Blast happens -> sneezeInhaling flips false -> cheeks deflate toward 0
    snap.sneezeInhaling = false;
    for (let i = 0; i < 20; i++) {
      stepFacialMorphs(state, out, snap, 0.05, 1.0 + i * 0.05);
    }
    expect(out.puff_cheeks).toBeLessThan(0.05);
  });

  it('drives distinct happy, fierce, eating, full-tummy, and bliss-touch morph profiles', () => {
    const state = createFacialMorphState();
    const out = createFacialMorphWeights();

    // Full-tummy decline
    const snap = makeBaseSnapshot('rex_baby');
    snap.fullTummyDeclineActive = true;
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, i * 0.05);
    expect(out.puff_cheeks).toBeGreaterThan(0.85);
    expect(out.happy_smile).toBeGreaterThan(0.5);

    // Fierce Tug Pull
    snap.fullTummyDeclineActive = false;
    snap.state = 'TUG_PULL';
    snap.tugTension01 = 0.8;
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, 1 + i * 0.05);
    expect(out.brow_fierce).toBeGreaterThan(0.8);

    // Blissful petting + Slow-Pet Lullaby
    snap.state = 'PETTED';
    snap.slowPetCalm01 = 0.9;
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, 2 + i * 0.05);
    expect(out.happy_smile).toBeGreaterThan(0.75);
    expect(out.blink_crescent).toBeGreaterThan(0.75);
    expect(out.brow_fierce).toBeLessThan(0.05);

    // Spicy pepper realization beat
    snap.state = 'EATING';
    snap.slowPetCalm01 = 0;
    snap.eatingTreatType = 'pepper';
    snap.eatingBiteStage = 1;
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, 3 + i * 0.05);
    expect(out.brow_fierce).toBeGreaterThan(0.4);
    expect(out.puff_cheeks).toBeGreaterThan(0.3);
  });

  it('runs organic blinking in calm idle, pauses while SLEEPING, and suppresses blinks on wink/comedy clips', () => {
    const snap = makeBaseSnapshot('rex_baby');
    snap.state = 'IDLE';
    snap.clip = 'idle';
    snap.mood = 'curious';
    const state = createFacialMorphState();
    const out = createFacialMorphWeights();

    // Advance past initial 2.6s timer until blink peaks
    let peakBlink = 0;
    for (let i = 0; i < 120; i++) {
      stepFacialMorphs(state, out, snap, 0.03, i * 0.03);
      if (out.blink_crescent > peakBlink) peakBlink = out.blink_crescent;
    }
    expect(peakBlink).toBeGreaterThan(0.5);

    // Suppressed clips never trigger ambient blink even when blinkTimer hits 0
    for (const clip of AMBIENT_BLINK_SUPPRESSED_CLIPS) {
      const s = createFacialMorphState();
      s.blinkTimer = 0.01;
      const w = createFacialMorphWeights();
      snap.state = 'IDLE';
      snap.clip = clip;
      let maxSuppressedBlink = 0;
      for (let i = 0; i < 15; i++) {
        stepFacialMorphs(s, w, snap, 0.02, i * 0.02);
        if (w.blink_crescent > maxSuppressedBlink) maxSuppressedBlink = w.blink_crescent;
      }
      expect(maxSuppressedBlink, `Clip "${clip}" must suppress ambient blink`).toBeLessThan(1e-6);
    }

    // SLEEPING pauses ambient blink countdown
    const sleepState = createFacialMorphState();
    sleepState.blinkTimer = 0.05;
    snap.state = 'SLEEPING';
    snap.clip = 'sleep_loop';
    stepFacialMorphs(sleepState, out, snap, 0.1, 0.1);
    expect(sleepState.blinkTimer).toBe(0.05);
    expect(sleepState.blinkProgress).toBe(0);

    // Direct stepAmbientBlink() contract: exact 0.17s sine curve + pause when suppressed
    const blinkState = createFacialMorphState();
    blinkState.blinkTimer = 0.01;
    expect(stepAmbientBlink(blinkState, 0.02, 1.0, false)).toBe(0);
    expect(blinkState.blinkProgress).toBe(0.01);
    const midBlink = stepAmbientBlink(blinkState, 0.085, 1.085, false);
    expect(midBlink).toBeCloseTo(Math.sin((0.01 + 0.085 / 0.17) * Math.PI), 6);
    const pausedProg = blinkState.blinkProgress;
    expect(stepAmbientBlink(blinkState, 0.05, 1.135, true)).toBe(0);
    expect(blinkState.blinkProgress).toBe(pausedProg);
  });

  it('computes ptero_mini wing_fold_drape smoothstep(68..110 deg) accurately and supports snap vs damped stepping', () => {
    expect(computeWingFoldDrapeTarget(0)).toBe(0);
    expect(computeWingFoldDrapeTarget(WING_FOLD_DRAPE_MIN_RAD)).toBe(0);
    const mid = (WING_FOLD_DRAPE_MIN_RAD + WING_FOLD_DRAPE_MAX_RAD) * 0.5;
    expect(computeWingFoldDrapeTarget(mid)).toBeCloseTo(0.5, 5);
    expect(computeWingFoldDrapeTarget(WING_FOLD_DRAPE_MAX_RAD)).toBe(1);
    expect(computeWingFoldDrapeTarget(2.5)).toBe(1);
    expect(computeWingFoldDrapeTarget(Number.NaN)).toBe(1);

    const state = createFacialMorphState();
    // Snap mode immediately jumps to target (used for scrub review)
    expect(stepWingFoldDrape(state, 0.5, 0.016, true)).toBe(0);
    // Damped mode converges smoothly toward 1.0
    const afterOneStep = stepWingFoldDrape(state, WING_FOLD_DRAPE_MAX_RAD, 0.016, false);
    expect(afterOneStep).toBeGreaterThan(0.2);
    expect(afterOneStep).toBeLessThan(0.6);
  });

  it('drives Brachio bubble_puff_inhale cheek inflation and giant-bubble bubble_surprise grin/blink morphs', () => {
    const snap = makeBaseSnapshot('brachio_baby');
    snap.state = 'BUBBLE_POP';
    snap.clip = 'neck_stretch';
    snap.playFlourish = 'bubble_puff_inhale';
    const state = createFacialMorphState();
    const out = createFacialMorphWeights();
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, i * 0.05);
    expect(out.puff_cheeks).toBeGreaterThan(0.8);
    expect(out.blink_crescent).toBeGreaterThan(0.25);

    snap.clip = 'startle_giggle';
    snap.playFlourish = 'bubble_surprise';
    for (let i = 0; i < 20; i++) stepFacialMorphs(state, out, snap, 0.05, 1 + i * 0.05);
    expect(out.happy_smile).toBeGreaterThan(0.75);
    expect(out.puff_cheeks).toBeLessThan(0.15);
  });
});

describe('WEARABLE_RENDER_PROFILES, createUprightBoneAnchor & Biological Skin Shader', () => {
  it('exhaustively covers every WearableId in WEARABLE_CATALOG with photosensitive-safe frequencies <= 1.5 Hz', () => {
    expect(Object.keys(WEARABLE_RENDER_PROFILES)).toHaveLength(WEARABLE_CATALOG.length);

    const idleFreqChecks: Array<{ id: string; idleFreqHz: number }> = [];
    for (const meta of WEARABLE_CATALOG) {
      const profile = WEARABLE_RENDER_PROFILES[meta.id];
      expect(profile, `Missing WEARABLE_RENDER_PROFILES entry for "${meta.id}"`).toBeDefined();
      const motion = profile.secondaryMotion;
      expect(motion.activeFreqHz, `${meta.id} activeFreqHz must be > 0`).toBeGreaterThan(0);
      expect(
        motion.activeFreqHz,
        `${meta.id} activeFreqHz (${motion.activeFreqHz} Hz) exceeds 1.5 Hz photosensitive safety cap`,
      ).toBeLessThanOrEqual(WEARABLE_MAX_OSC_FREQ_HZ);
      if ('idleFreqHz' in motion) {
        idleFreqChecks.push({ id: meta.id, idleFreqHz: motion.idleFreqHz });
      }
    }
    expect(idleFreqChecks.length).toBeGreaterThan(0);
    for (const entry of idleFreqChecks) {
      expect(entry.idleFreqHz, `${entry.id} idleFreqHz must be > 0`).toBeGreaterThan(0);
      expect(entry.idleFreqHz).toBeLessThanOrEqual(WEARABLE_MAX_OSC_FREQ_HZ);
    }

    for (const [name, hz] of Object.entries(MOUNTED_PROP_ANIM_FREQ_HZ)) {
      expect(hz, `Mounted prop "${name}" frequency (${hz} Hz) exceeds 1.5 Hz cap`).toBeLessThanOrEqual(
        WEARABLE_MAX_OSC_FREQ_HZ,
      );
    }
  });

  it('createUprightBoneAnchor counter-rotates arbitrary bone roll back to actorRoot upright orientation', () => {
    const actorRoot = new THREE.Group();
    actorRoot.rotation.set(0, 0.7, 0);
    const parentBone = new THREE.Group();
    parentBone.rotation.set(0.85, -0.42, 1.15);
    actorRoot.add(parentBone);
    actorRoot.updateMatrixWorld(true);

    const anchor = createUprightBoneAnchor(parentBone, actorRoot, 'test_upright_anchor', 0.9);
    actorRoot.updateMatrixWorld(true);

    const anchorWorldQuat = new THREE.Quaternion();
    const rootWorldQuat = new THREE.Quaternion();
    anchor.getWorldQuaternion(anchorWorldQuat);
    actorRoot.getWorldQuaternion(rootWorldQuat);
    expect(anchorWorldQuat.angleTo(rootWorldQuat)).toBeLessThan(1e-5);
    expect(anchor.scale.x).toBeCloseTo(0.9, 6);
  });

  it('isolates per-species wearable fit transforms inside a dedicated fitGroup so blooms never clobber calibration', () => {
    const actorRoot = new THREE.Group();
    const hatBone = new THREE.Group();
    hatBone.name = 'socket_hat';
    actorRoot.add(hatBone);

    const wearablesScene = new THREE.Group();
    const santaHatMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.05, 0.1, 8),
      new THREE.MeshStandardMaterial({ color: 0xcc2222 }),
    );
    santaHatMesh.name = 'wearable_santa_hat';
    wearablesScene.add(santaHatMesh);

    const prototypes = new SharedPrototypeRegistry();
    prototypes.registerWearablesFromGltf(wearablesScene, null);
    const mount = new WearableMountController(prototypes);
    mount.mountWearables(actorRoot, 'ptero_mini', {
      headBone: null,
      neckBone: null,
      jawBone: null,
      socketMouth: null,
      socketHat: hatBone,
      socketNeck: null,
    });
    mount.applyWearables('santa_hat', null, null);

    const fitGroup = hatBone.getObjectByName('santa_hat_species_fit');
    expect(fitGroup).toBeDefined();
    expect(fitGroup!.scale.x).toBeCloseTo(0.9, 5);
    const mountedHat = fitGroup!.children[0];
    expect(mountedHat.visible).toBe(true);
    // Runtime bloom starts at 0.01 on mounted mesh while parent fitGroup preserves species calibration!
    expect(mountedHat.scale.x).toBeCloseTo(0.01, 5);
    expect(fitGroup!.scale.x).toBeCloseTo(0.9, 5);

    mount.dispose();
    prototypes.dispose();
  });

  it('clamps thin-membrane biological SSS/backlit strengths, shares compiled skin programs across species, and binds clearcoat maps', () => {
    const overBudget = {
      ...BIOLOGICAL_SKIN_PROFILES.ptero_mini,
      membraneSssStrength: 0.95,
      membraneBackStrength: 0.99,
    };
    const uniforms = resolveBiologicalSkinUniformValues(overBudget, 'membrane');
    expect(uniforms.sssStrength).toBe(MEMBRANE_SSS_STRENGTH_MAX);
    expect(uniforms.backStrength).toBe(MEMBRANE_BACK_STRENGTH_MAX);

    const snippet = buildBiologicalSkinSnippet(overBudget, 'membrane');
    expect(snippet).toContain('material.diffuseContribution');
    expect(snippet).toContain('abs( dot( geometryNormal, bioKeyDir ) )');
    expect(snippet).toContain('uBioSssStrength');
    expect(snippet).toContain('uBioBackStrength');

    const root = new THREE.Group();
    const normalTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const roughTex = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1);
    const mat = new THREE.MeshPhysicalMaterial({
      name: 'mat_rex_hero_skin',
      normalMap: normalTex,
      roughnessMap: roughTex,
      clearcoat: 0.25,
    });
    root.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), mat));

    enhanceSpeciesMaterials(root, 'rex_baby');
    expect(normalTex.anisotropy).toBe(4);
    expect(roughTex.anisotropy).toBe(4);
    expect(mat.clearcoatNormalMap).toBe(normalTex);
    expect(mat.clearcoatRoughnessMap).toBe(roughTex);
    expect(mat.customProgramCacheKey()).toBe('bio_skin_sss_v3');
  });
});

describe('DinoActor Headless Construction, Deterministic Clock & Complete GPU Disposal', () => {
  it('constructs and updates in headless Node without monkey-patching globalThis.document or using performance.now()', () => {
    expect(typeof globalThis.document).toBe('undefined');
    const scene = new THREE.Scene();
    const actor = new DinoActor(scene);
    const snap = makeBaseSnapshot('rex_baby');
    const playerHead = new THREE.Vector3(0, 1.5, 1.5);

    // Deterministic frames + NaN dt resilience
    actor.update(0.016, snap, playerHead);
    actor.update(Number.NaN, snap, playerHead);
    expect(actor.root.visible).toBe(true);
    expect(Number.isFinite(actor.root.position.x)).toBe(true);
    expect(Number.isFinite(actor.root.position.y)).toBe(true);
    expect(Number.isFinite(actor.root.scale.x)).toBe(true);

    actor.dispose();
    expect(actor.root.parent).toBeNull();
    // Double-dispose is idempotent
    expect(() => actor.dispose()).not.toThrow();
  });

  it('disposes every material GPU texture slot exactly once (even shared packed ORM/clearcoat maps) without touching shared props', () => {
    const scene = new THREE.Scene();
    const actor = new DinoActor(scene);

    const modelRoot = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const colorTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const normalTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const ormTex = new THREE.DataTexture(new Uint8Array([255, 180, 0, 255]), 1, 1);
    const emissiveTex = new THREE.DataTexture(new Uint8Array([10, 20, 30, 255]), 1, 1);
    const alphaTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const bumpTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: colorTex,
      normalMap: normalTex,
      clearcoatNormalMap: normalTex, // shared with normalMap -> must dispose ONLY once!
      roughnessMap: ormTex,
      metalnessMap: ormTex, // shared packed ORM -> must dispose ONLY once!
      aoMap: ormTex,
      clearcoatRoughnessMap: ormTex,
      emissiveMap: emissiveTex,
      alphaMap: alphaTex,
      bumpMap: bumpTex,
    });
    modelRoot.add(new THREE.Mesh(bodyGeo, bodyMat));

    // Shared prop clone from toys.glb must NEVER be disposed when switching species
    const sharedPropGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    const sharedPropTex = new THREE.DataTexture(new Uint8Array([200, 220, 255, 255]), 1, 1);
    const sharedPropMat = new THREE.MeshStandardMaterial({ map: sharedPropTex });
    const sharedPropMesh = new THREE.Mesh(sharedPropGeo, sharedPropMat);
    sharedPropMesh.userData.isSharedPropInstance = true;
    modelRoot.add(sharedPropMesh);

    const spies = {
      bodyGeo: vi.spyOn(bodyGeo, 'dispose'),
      bodyMat: vi.spyOn(bodyMat, 'dispose'),
      colorTex: vi.spyOn(colorTex, 'dispose'),
      normalTex: vi.spyOn(normalTex, 'dispose'),
      ormTex: vi.spyOn(ormTex, 'dispose'),
      emissiveTex: vi.spyOn(emissiveTex, 'dispose'),
      alphaTex: vi.spyOn(alphaTex, 'dispose'),
      bumpTex: vi.spyOn(bumpTex, 'dispose'),
      sharedPropGeo: vi.spyOn(sharedPropGeo, 'dispose'),
      sharedPropMat: vi.spyOn(sharedPropMat, 'dispose'),
      sharedPropTex: vi.spyOn(sharedPropTex, 'dispose'),
    };

    const internal = actor as unknown as {
      modelRoot: THREE.Object3D | null;
      disposeCurrentModel: () => void;
    };
    internal.modelRoot = modelRoot;
    actor.root.add(modelRoot);
    internal.disposeCurrentModel();

    expect(spies.bodyGeo).toHaveBeenCalledTimes(1);
    expect(spies.bodyMat).toHaveBeenCalledTimes(1);
    expect(spies.colorTex).toHaveBeenCalledTimes(1);
    expect(spies.normalTex).toHaveBeenCalledTimes(1);
    expect(spies.ormTex).toHaveBeenCalledTimes(1);
    expect(spies.emissiveTex).toHaveBeenCalledTimes(1);
    expect(spies.alphaTex).toHaveBeenCalledTimes(1);
    expect(spies.bumpTex).toHaveBeenCalledTimes(1);

    expect(spies.sharedPropGeo).not.toHaveBeenCalled();
    expect(spies.sharedPropMat).not.toHaveBeenCalled();
    expect(spies.sharedPropTex).not.toHaveBeenCalled();

    actor.dispose();
  });

  it('supports shared bone-bound touch zone detection (including chin parity in raycastPetZone)', () => {
    const scene = new THREE.Scene();
    const actor = new DinoActor(scene);
    const head = new THREE.Group();
    head.position.set(0, 0.35, 0.05);
    const jaw = new THREE.Group();
    jaw.position.set(0, 0.16, 0.12);
    const spine = new THREE.Group();
    spine.position.set(0, 0.15, -0.15);
    actor.root.add(head, jaw, spine);
    actor.root.updateMatrixWorld(true);

    const internal = actor as unknown as {
      headBone: THREE.Object3D | null;
      jawBone: THREE.Object3D | null;
      spineBone: THREE.Object3D | null;
    };
    internal.headBone = head;
    internal.jawBone = jaw;
    internal.spineBone = spine;

    expect(actor.hitTestPointZone(new THREE.Vector3(0, 0.38, 0.05))).toBe('head');
    expect(actor.hitTestPointZone(new THREE.Vector3(0, 0.16, 0.12))).toBe('chin');
    expect(actor.hitTestPointZone(new THREE.Vector3(0, 0.15, -0.15))).toBe('belly');

    const chinRay = new THREE.Ray(new THREE.Vector3(0, 0.16, 1.0), new THREE.Vector3(0, 0, -1));
    expect(actor.raycastPetZone(chinRay)).toBe('chin');

    actor.dispose();
  });

  it('distributes lookAt across brachio_baby neck_02/neck_03 bones and runs shared ambient blink in stepReviewPlayback', () => {
    const scene = new THREE.Scene();
    const actor = new DinoActor(scene);
    const neck = new THREE.Group();
    const neck2 = new THREE.Group();
    const neck3 = new THREE.Group();
    const head = new THREE.Group();
    head.position.set(0, 0.5, 0);
    actor.root.add(neck, neck2, neck3, head);
    actor.root.updateMatrixWorld(true);

    const morphMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
    morphMesh.morphTargetDictionary = { blink_crescent: 0 };
    morphMesh.morphTargetInfluences = [0];
    actor.root.add(morphMesh);

    const internal = actor as unknown as {
      neckBone: THREE.Object3D | null;
      neck2Bone: THREE.Object3D | null;
      neck3Bone: THREE.Object3D | null;
      headBone: THREE.Object3D | null;
      hasRestQuats: boolean;
      morphMeshes: Array<{
        mesh: THREE.Mesh;
        smileIdx: number;
        blinkIdx: number;
        puffIdx: number;
        fierceIdx: number;
        drapeIdx: number;
      }>;
      morphState: { blinkTimer: number; blinkProgress: number };
      snapshotPostMixerQuats: () => void;
    };
    internal.neckBone = neck;
    internal.neck2Bone = neck2;
    internal.neck3Bone = neck3;
    internal.headBone = head;
    internal.hasRestQuats = true;
    internal.snapshotPostMixerQuats();
    internal.morphMeshes.push({
      mesh: morphMesh,
      smileIdx: -1,
      blinkIdx: 0,
      puffIdx: -1,
      fierceIdx: -1,
      drapeIdx: -1,
    });
    internal.morphState.blinkTimer = 0.01;

    const target = new THREE.Vector3(0.8, 0.7, 1.0);
    actor.stepReviewPlayback(0.02, { lookAtWorldPoint: target, enableAmbientBlink: true });
    const res = actor.stepReviewPlayback(0.085, { lookAtWorldPoint: target, enableAmbientBlink: true });

    expect(neck2.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.01);
    expect(neck3.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.01);
    expect(res.morphs.blink_crescent).toBeGreaterThan(0.9);

    actor.dispose();
  });

  it('stripZeroDeltaMorphTargets strips dummy zero-delta sub-mesh morphs while preserving real skin morphs', () => {
    const root = new THREE.Group();

    const skinGeo = new THREE.BufferGeometry();
    skinGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    skinGeo.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0.05, 0, 0, 0, 0, 0, 0, 0], 3)];
    const skinMesh = new THREE.Mesh(skinGeo, new THREE.MeshStandardMaterial());
    skinMesh.name = 'rex_skin_0';
    skinMesh.morphTargetDictionary = { happy_smile: 0 };
    skinMesh.morphTargetInfluences = [0];

    const teethGeo = new THREE.BufferGeometry();
    teethGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    teethGeo.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)];
    const teethMesh = new THREE.Mesh(teethGeo, new THREE.MeshStandardMaterial());
    teethMesh.name = 'rex_teeth_5';
    teethMesh.morphTargetDictionary = { happy_smile: 0 };
    teethMesh.morphTargetInfluences = [0];

    const normalOnlyGeo = new THREE.BufferGeometry();
    normalOnlyGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    normalOnlyGeo.morphAttributes.position = [
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3),
    ];
    normalOnlyGeo.morphAttributes.normal = [
      new THREE.Float32BufferAttribute([0, 0.25, 0, 0, 0, 0, 0, 0, 0], 3),
    ];
    const normalOnlyMesh = new THREE.Mesh(normalOnlyGeo, new THREE.MeshStandardMaterial());
    normalOnlyMesh.name = 'rex_norm_only';
    normalOnlyMesh.morphTargetDictionary = { happy_smile: 0 };
    normalOnlyMesh.morphTargetInfluences = [0];

    const unnamedGeo = new THREE.BufferGeometry();
    unnamedGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    unnamedGeo.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)];
    const unnamedMesh = new THREE.Mesh(unnamedGeo, new THREE.MeshStandardMaterial());
    unnamedMesh.morphTargetDictionary = { happy_smile: 0 };
    unnamedMesh.morphTargetInfluences = [0];

    root.add(skinMesh, teethMesh, normalOnlyMesh, unnamedMesh);
    const clip = new THREE.AnimationClip('idle', 1, [
      new THREE.NumberKeyframeTrack('rex_skin_0.morphTargetInfluences', [0, 1], [0, 1]),
      new THREE.NumberKeyframeTrack('rex_teeth_5.morphTargetInfluences', [0, 1], [0, 1]),
      new THREE.NumberKeyframeTrack('rex_norm_only.morphTargetInfluences', [0, 1], [0, 1]),
      new THREE.NumberKeyframeTrack(`${unnamedMesh.uuid}.morphTargetInfluences`, [0, 1], [0, 1]),
    ]);

    const stripped = stripZeroDeltaMorphTargets(root, [clip]);
    expect(stripped).toBe(2);
    expect(skinMesh.morphTargetInfluences).toEqual([0]);
    expect(skinGeo.morphAttributes.position).toHaveLength(1);
    expect(normalOnlyMesh.morphTargetInfluences).toEqual([0]);
    expect(teethMesh.morphTargetInfluences).toBeUndefined();
    expect(teethGeo.morphAttributes.position).toBeUndefined();
    expect(unnamedMesh.morphTargetInfluences).toBeUndefined();
    expect(clip.tracks.map((t) => t.name)).toEqual([
      'rex_skin_0.morphTargetInfluences',
      'rex_norm_only.morphTargetInfluences',
    ]);
  });

  it('mobileBalanced biological skin skips secondary clearcoat maps/sheen and clamps anisotropy to 2 while keeping SSS', () => {
    const bodyMatName = BIOLOGICAL_SKIN_PROFILES.rex_baby.bodyMaterials[0];
    const root = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({
      name: bodyMatName,
      clearcoat: 0.45,
      sheen: 0.35,
    });
    mat.map = new THREE.Texture();
    mat.normalMap = new THREE.Texture();
    mat.roughnessMap = new THREE.Texture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    root.add(mesh);

    enhanceSpeciesMaterials(root, 'rex_baby', { mobileBalanced: true });
    expect(mat.clearcoatNormalMap).toBeNull();
    expect(mat.clearcoatRoughnessMap).toBeNull();
    expect(mat.sheen).toBe(0);
    expect(mat.map.anisotropy).toBe(2);
    expect(mat.normalMap.anisotropy).toBe(2);
    expect(mat.customProgramCacheKey()).toBe('bio_skin_sss_v3');

    // Default (Desktop / Quest 3) keeps full clearcoat normal/roughness & 4x anisotropy
    const desktopMat = new THREE.MeshPhysicalMaterial({
      name: bodyMatName,
      clearcoat: 0.45,
      sheen: 0.35,
    });
    desktopMat.normalMap = new THREE.Texture();
    desktopMat.roughnessMap = new THREE.Texture();
    const desktopRoot = new THREE.Group();
    desktopRoot.add(new THREE.Mesh(new THREE.BoxGeometry(), desktopMat));
    enhanceSpeciesMaterials(desktopRoot, 'rex_baby');
    expect(desktopMat.clearcoatNormalMap).toBe(desktopMat.normalMap);
    expect(desktopMat.clearcoatRoughnessMap).toBe(desktopMat.roughnessMap);
    expect(desktopMat.sheen).toBe(0.35);
    expect(desktopMat.normalMap.anisotropy).toBe(4);
  });

  it('applyDinoShadowDetail uses real glTF material lists (drops mat_rex_oral, mat_rex_deep_teal, mat_ptero_dark_scales)', () => {
    const rexRoot = new THREE.Group();
    const rexSkin = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: BIOLOGICAL_SKIN_PROFILES.rex_baby.bodyMaterials[0] }),
    );
    const rexOral = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: 'mat_rex_oral' }),
    );
    const rexDeepTeal = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: 'mat_rex_deep_teal' }),
    );
    rexRoot.add(rexSkin, rexOral, rexDeepTeal);

    applyDinoShadowDetail(rexRoot, 'rex_baby', false);
    expect(rexSkin.castShadow).toBe(true);
    expect(rexOral.castShadow).toBe(false);
    expect(rexDeepTeal.castShadow).toBe(true);

    applyDinoShadowDetail(rexRoot, 'rex_baby', true);
    expect(rexSkin.castShadow).toBe(true);
    expect(rexOral.castShadow).toBe(false);
    expect(rexDeepTeal.castShadow).toBe(false);

    const pteroRoot = new THREE.Group();
    const pteroBody = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: BIOLOGICAL_SKIN_PROFILES.ptero_mini.bodyMaterials[0] }),
    );
    const pteroMembrane = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: BIOLOGICAL_SKIN_PROFILES.ptero_mini.membraneMaterials![0] }),
    );
    const pteroDarkScales = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ name: 'mat_ptero_dark_scales' }),
    );
    pteroRoot.add(pteroBody, pteroMembrane, pteroDarkScales);

    applyDinoShadowDetail(pteroRoot, 'ptero_mini', true);
    expect(pteroBody.castShadow).toBe(true);
    expect(pteroMembrane.castShadow).toBe(true);
    expect(pteroDarkScales.castShadow).toBe(false);
  });

  it('SharedPrototypeRegistry hydrates deferred toy icons and skips holders released on consumer dispose', () => {
    const registry = new SharedPrototypeRegistry();
    const liveHolder = registry.cloneToyIcon('berry');
    const deadHolder = registry.cloneToyIcon('berry');
    expect(liveHolder.name).toBe('deferred_toy_icon_berry');
    liveHolder.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });

    // Simulate consumer disposal before toys.glb finishes loading
    registry.releaseDeferredToyIcons(deadHolder);
    deadHolder.clear();

    const toysScene = new THREE.Group();
    const realBerry = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.03, 1),
      new THREE.MeshStandardMaterial(),
    );
    realBerry.name = 'toy_berry';
    toysScene.add(realBerry);
    registry.registerToysFromGltf(toysScene, true);

    expect(liveHolder.children).toHaveLength(1);
    expect(liveHolder.children[0].name).toBe('toy_berry');
    expect((liveHolder.children[0] as THREE.Mesh).castShadow).toBe(true);
    expect(deadHolder.children).toHaveLength(0);
    registry.dispose();
  });

  it('upgradeWinterSnowPrototypes preserves equipped wearables & rest-pose anchors mid-animation and SnowballRenderer honors accessory shadows', () => {
    const registry = new SharedPrototypeRegistry();
    const wearablesScene = new THREE.Group();
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshStandardMaterial());
    crown.name = 'wearable_golden_crown';
    wearablesScene.add(crown);
    registry.registerWearablesFromGltf(wearablesScene, null, true);

    const actorRoot = new THREE.Group();
    const headBone = new THREE.Bone();
    const socketHat = new THREE.Bone();
    const socketMouth = new THREE.Bone();
    headBone.add(socketHat, socketMouth);
    actorRoot.add(headBone);

    const mount = new WearableMountController(registry);
    const bones = {
      headBone,
      neckBone: null,
      jawBone: null,
      socketHat,
      socketNeck: null,
      socketMouth,
    };
    mount.mountWearables(actorRoot, 'rex_baby', bones);
    mount.mountWinterSnowProps(actorRoot, 'rex_baby', bones);
    mount.applyWearables('golden_crown', null, null);
    expect(mount.getEquippedHatId()).toBe('golden_crown');

    // Rotate head mid-animation, then register deferred toys.glb & upgrade snow props in place
    headBone.rotation.set(0.6, 0.4, -0.3);
    actorRoot.updateMatrixWorld(true);
    const hatAnchorBefore = socketHat.children[0];
    const hatQuatBefore = hatAnchorBefore.quaternion.clone();

    const toysScene = new THREE.Group();
    for (const n of ['prop_snout_snow', 'snowman_stage_1', 'snowman_stage_2', 'snowman_stage_3']) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.04), new THREE.MeshStandardMaterial());
      m.name = n;
      toysScene.add(m);
    }
    registry.registerToysFromGltf(toysScene, true);
    mount.upgradeWinterSnowPrototypes();

    // Equipped crown & rest-pose upright anchor must remain completely intact!
    expect(mount.getEquippedHatId()).toBe('golden_crown');
    expect(socketHat.children[0]).toBe(hatAnchorBefore);
    expect(hatAnchorBefore.quaternion.angleTo(hatQuatBefore)).toBeLessThan(1e-6);

    // SnowballRenderer.mountPrototypes() honors setAccessoryShadowsEnabled(false)
    const scene = new THREE.Scene();
    const snowReg = new SharedPrototypeRegistry();
    const snowScene = new THREE.Group();
    for (const n of ['snowman_stage_1', 'snowman_stage_2', 'snowman_stage_3']) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
      m.name = n;
      snowScene.add(m);
    }
    const snowRenderer = new SnowballRenderer(scene, snowReg, null);
    snowRenderer.setAccessoryShadowsEnabled(false);
    snowReg.registerToysFromGltf(snowScene, true);
    snowRenderer.mountPrototypes();
    const castingMeshes: THREE.Mesh[] = [];
    snowRenderer.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o.castShadow) castingMeshes.push(o);
    });
    expect(castingMeshes).toHaveLength(0);

    snowRenderer.dispose();
    snowReg.dispose();
    mount.dispose();
    registry.dispose();
  });
});
