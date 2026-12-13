import * as THREE from 'three';
import {
  AMBIENT_BLINK_SUPPRESSED_CLIPS,
  createFacialMorphState,
  createFacialMorphWeights,
  isBlissTouchBrainState,
  isCalmMoodBrainState,
  resetFacialMorphState,
  stepFacialMorphs,
  stepWingFoldDrape,
} from '../../core/brain/facialMorphSolver.ts';
import {
  computeUnderFurnitureCrouch,
  SLOW_CHEW_ANIM_SCALE,
  type BrainSnapshot,
  type DinoClipName,
  type PetZone,
} from '../../core/brain/petBrain.ts';
import { getWearableHatClearanceM, type WearableId } from '../../core/domain/petState.ts';
import { getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';
import { createConfiguredGltfLoader } from '../scene/gltfLoaders.ts';
import { enhanceSpeciesMaterials } from './skinShader.ts';
import { SmoothClipBlender } from './smoothClipBlender.ts';
import {
  BIOLOGICAL_SKIN_PROFILES,
  COMMON_TOUCH_ZONES,
  getSpeciesRenderProfile,
  type BiologicalSkinProfile,
  type SpeciesTouchZoneSpec,
} from './speciesRenderProfiles.ts';
import {
  disposeMaterialTextures,
  disposeObjectGpuResources,
  WearableMountController,
  type WearableMountBones,
} from './wearableMount.ts';

export { AMBIENT_BLINK_SUPPRESSED_CLIPS, BIOLOGICAL_SKIN_PROFILES, type BiologicalSkinProfile };

export interface DinoSockets {
  mouth: THREE.Object3D | null;
  hat: THREE.Object3D | null;
  neck: THREE.Object3D | null;
}

export const LOOPING_CLIPS = new Set<DinoClipName>([
  'idle',
  'walk',
  'run',
  'pet_purr',
  'tickle_squirm',
  'stalk_crouch',
  'sleep_loop',
  'fly_flap',
  'fly_glide',
  'hand_perch',
  'spar_paw',
  'frill_groom',
  'neck_hug',
  'table_peek',
  'stomp_dance',
  'band_jam',
  'buddy_cheer',
  'parade_march',
  'cuddle_nuzzle',
  'sky_boop_hover',
  'tug_pull',
]);

/**
 * Loads and animates playable dinosaur `.glb` rigs (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`).
 * Public presentation facade over `SmoothClipBlender`, `facialMorphSolver`, `skinShader`,
 * `speciesRenderProfiles`, and `WearableMountController`.
 */
export class DinoActor {
  public readonly root = new THREE.Group();
  public readonly hitTarget: THREE.Mesh;

  private modelRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly clipBlender = new SmoothClipBlender();
  private readonly wearables = new WearableMountController();
  private readonly loader = createConfiguredGltfLoader();
  private readonly shadowMesh: THREE.Mesh;

  private headBone: THREE.Object3D | null = null;
  private neckBone: THREE.Object3D | null = null;
  private neck2Bone: THREE.Object3D | null = null;
  private neck3Bone: THREE.Object3D | null = null;
  private jawBone: THREE.Object3D | null = null;
  private spineBone: THREE.Object3D | null = null;
  private tailBone1: THREE.Object3D | null = null;
  private tailBone2: THREE.Object3D | null = null;
  private wingUpperL: THREE.Object3D | null = null;
  private wingUpperR: THREE.Object3D | null = null;
  private wingForearmL: THREE.Object3D | null = null;
  private wingForearmR: THREE.Object3D | null = null;
  private wingHandL: THREE.Object3D | null = null;
  private wingHandR: THREE.Object3D | null = null;
  private footL: THREE.Object3D | null = null;
  private footR: THREE.Object3D | null = null;
  private readonly wingBonesScratch: Array<THREE.Object3D | null> = [null, null, null, null];
  private morphMeshes: Array<{
    mesh: THREE.Mesh;
    smileIdx: number;
    blinkIdx: number;
    puffIdx: number;
    fierceIdx: number;
    drapeIdx: number;
  }> = [];
  private sockets: DinoSockets = { mouth: null, hat: null, neck: null };
  private currentSpeciesId: SpeciesId = 'rex_baby';

  // Scratch math objects reused every frame (zero GC)
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchHeadWorld = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchZone = new THREE.Vector3();
  private readonly scratchFootR = new THREE.Vector3();
  private readonly scratchSphere = new THREE.Sphere();
  private readonly scratchLookQuat = new THREE.Quaternion();
  private readonly scratchLookEuler = new THREE.Euler();

  // Saved post-mixer (pre-overlay) bone quaternions so procedural overlays never accumulate drift
  // WITHOUT fighting Three.js PropertyMixer's dirty-check cache (resetting to T-pose restQuat before
  // mixer.update() causes 1-frame 123-deg T-pose snaps whenever an animation holds a constant keyframe!).
  private readonly neckAnimQuat = new THREE.Quaternion();
  private readonly neck2AnimQuat = new THREE.Quaternion();
  private readonly neck3AnimQuat = new THREE.Quaternion();
  private readonly headAnimQuat = new THREE.Quaternion();
  private readonly jawAnimQuat = new THREE.Quaternion();
  private readonly tail1AnimQuat = new THREE.Quaternion();
  private readonly tail2AnimQuat = new THREE.Quaternion();
  private readonly wingUpperLAnimQuat = new THREE.Quaternion();
  private readonly wingUpperRAnimQuat = new THREE.Quaternion();
  private readonly wingForearmLAnimQuat = new THREE.Quaternion();
  private readonly wingForearmRAnimQuat = new THREE.Quaternion();
  private readonly wingHandLRestQuat = new THREE.Quaternion();
  private readonly wingHandRRestQuat = new THREE.Quaternion();
  private hasRestQuats = false;

  // Deterministic internal simulation clock (zero `performance.now()` leaks in `update()`)
  private elapsedSec = 0;
  private readonly morphState = createFacialMorphState();
  private readonly morphWeights = createFacialMorphWeights();

  private serenadeClock = 0;
  private lastXyloNoteNonce = 0;
  private xyloPeckTimer = 0;
  private lastBandBeatNonce = 0;
  private bandBounceTimer = 0;
  private arriveBloomTimer = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private groomBlend = 0;
  private groomClock = 0;
  private wallClingBlend = 0;
  private wallClingClock = 0;
  private visualScale = -1;
  private levelUpBounceTimer = 0;
  private moodCheerTimer = 0;
  private readonly moodCheerDuration = 0.62;
  private cheerHaloTimer = 0;
  private readonly cheerHaloDuration = 0.72;
  private focusRingTimer = 0;
  private readonly focusRingDuration = 1.2;
  private hiddenByRoster = false;
  private disposed = false;

  private readonly cheerHaloMesh: THREE.Mesh;
  private readonly cheerHaloMat: THREE.MeshBasicMaterial;
  private readonly focusRingMesh: THREE.Mesh;
  private readonly focusRingMat: THREE.MeshBasicMaterial;
  private readonly highFiveRingMesh: THREE.Mesh;
  private readonly highFiveRingMat: THREE.MeshBasicMaterial;
  private readonly unlockRevealGroup = new THREE.Group();
  private unlockRevealTimer = 0;
  private readonly unlockRevealDuration = 3.0;
  private unlockRevealChild: THREE.Object3D | null = null;
  private unlockRevealOwnsFallback = false;

  constructor(scene: THREE.Scene) {
    this.root.name = 'rex_baby_actor_root';
    this.shadowMesh = this.createContactShadow();
    this.root.add(this.shadowMesh);

    const haloGeo = new THREE.TorusGeometry(0.11, 0.011, 10, 32);
    haloGeo.rotateX(Math.PI / 2);
    this.cheerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.cheerHaloMesh = new THREE.Mesh(haloGeo, this.cheerHaloMat);
    this.cheerHaloMesh.name = 'mood_cheer_halo_3d';
    this.cheerHaloMesh.visible = false;
    this.root.add(this.cheerHaloMesh);

    const focusGeo = new THREE.RingGeometry(0.18, 0.23, 36);
    focusGeo.rotateX(-Math.PI / 2);
    this.focusRingMat = new THREE.MeshBasicMaterial({
      color: 0x62d9cb,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.focusRingMesh = new THREE.Mesh(focusGeo, this.focusRingMat);
    this.focusRingMesh.name = 'lead_dino_focus_ring_3d';
    this.focusRingMesh.position.set(0, 0.008, 0);
    this.focusRingMesh.visible = false;
    this.root.add(this.focusRingMesh);

    const hiFiveGeo = new THREE.RingGeometry(0.042, 0.064, 28);
    this.highFiveRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.highFiveRingMesh = new THREE.Mesh(hiFiveGeo, this.highFiveRingMat);
    this.highFiveRingMesh.name = 'high_five_paw_cue_3d';
    this.highFiveRingMesh.visible = false;
    this.root.add(this.highFiveRingMesh);

    this.unlockRevealGroup.name = 'bond_unlock_reveal_3d';
    this.unlockRevealGroup.visible = false;
    this.root.add(this.unlockRevealGroup);

    const hitGeo = new THREE.CapsuleGeometry(0.14, 0.24, 6, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitTarget = new THREE.Mesh(hitGeo, hitMat);
    this.hitTarget.position.set(0, 0.21, 0);
    this.hitTarget.name = 'dino_tap_collider';
    this.root.add(this.hitTarget);

    scene.add(this.root);
  }

  private createContactShadow(): THREE.Mesh {
    let tex: THREE.Texture | null = null;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Subtle feet-grounding contact AO complementing the real directional PCF cast shadow
        const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
        grad.addColorStop(0.0, 'rgba(14, 22, 26, 0.28)');
        grad.addColorStop(0.55, 'rgba(14, 22, 26, 0.12)');
        grad.addColorStop(1.0, 'rgba(14, 22, 26, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 128);
      }
      tex = new THREE.CanvasTexture(canvas);
    }
    const geo = new THREE.PlaneGeometry(0.36, 0.42);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.003, -0.02);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.name = 'dino_contact_shadow';
    return mesh;
  }

  private getMountBones(): WearableMountBones {
    return {
      headBone: this.headBone,
      neckBone: this.neckBone,
      jawBone: this.jawBone,
      socketMouth: this.sockets.mouth,
      socketHat: this.sockets.hat,
      socketNeck: this.sockets.neck,
    };
  }

  public async load(url = 'assets/models/rex_baby.glb', speciesId: SpeciesId = 'rex_baby'): Promise<void> {
    if (this.disposed) return;
    // Load the new .glb FIRST before disposing the current model so a transient network/Wi-Fi error
    // on Quest 3 can NEVER delete your active dino and leave modelRoot = null!
    const gltf = await this.loader.loadAsync(url);
    if (this.disposed) {
      disposeObjectGpuResources(
        gltf.scene,
        new Set<THREE.BufferGeometry>(),
        new Set<THREE.Material>(),
        new Set<THREE.Texture>(),
      );
      return;
    }
    this.disposeCurrentModel();
    this.currentSpeciesId = speciesId;
    this.modelRoot = gltf.scene;
    this.root.add(this.modelRoot);

    const speciesRender = getSpeciesRenderProfile(speciesId);
    this.modelRoot.traverse((obj) => {
      if (obj.name === 'head') this.headBone = obj;
      if (obj.name === 'neck') this.neckBone = obj;
      if (obj.name === 'neck_02') this.neck2Bone = obj;
      if (obj.name === 'neck_03') this.neck3Bone = obj;
      if (obj.name === 'jaw') this.jawBone = obj;
      if (obj.name === 'spine') this.spineBone = obj;
      if (obj.name === 'tail_01' || obj.name === 'tail1') this.tailBone1 = obj;
      if (obj.name === 'tail_02' || obj.name === 'tail2') this.tailBone2 = obj;
      if (obj.name === 'wing_upper_L') this.wingUpperL = obj;
      if (obj.name === 'wing_upper_R') this.wingUpperR = obj;
      if (obj.name === 'wing_forearm_L') this.wingForearmL = obj;
      if (obj.name === 'wing_forearm_R') this.wingForearmR = obj;
      if (obj.name === 'wing_hand_L') this.wingHandL = obj;
      if (obj.name === 'wing_hand_R') this.wingHandR = obj;
      if (obj.name === 'foot_L') this.footL = obj;
      if (obj.name === 'foot_R') this.footR = obj;
      if (obj.name === 'socket_mouth') this.sockets.mouth = obj;
      if (obj.name === 'socket_hat') this.sockets.hat = obj;
      if (obj.name === 'socket_neck') this.sockets.neck = obj;
      if (obj instanceof THREE.Mesh) {
        if (obj instanceof THREE.SkinnedMesh) {
          obj.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.32, 0), speciesRender.cullRadiusM);
          obj.frustumCulled = true;
        } else {
          obj.frustumCulled = false;
        }
        obj.castShadow = true;
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          const dict = obj.morphTargetDictionary;
          const smileIdx = dict['happy_smile'] ?? -1;
          const blinkIdx = dict['blink_crescent'] ?? -1;
          const puffIdx = dict['puff_cheeks'] ?? -1;
          const fierceIdx = dict['brow_fierce'] ?? -1;
          const drapeIdx = dict['wing_fold_drape'] ?? -1;
          if (smileIdx >= 0 || blinkIdx >= 0 || puffIdx >= 0 || fierceIdx >= 0 || drapeIdx >= 0) {
            this.morphMeshes.push({ mesh: obj, smileIdx, blinkIdx, puffIdx, fierceIdx, drapeIdx });
          }
        }
        const lowerName = obj.name.toLowerCase();
        const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isEyeballMat = matList.some((m) => {
          const mn = (m?.name ?? '').toLowerCase();
          return (
            (mn.includes('eye') && !mn.includes('eyelid')) || mn.includes('cornea') || mn.includes('pupil')
          );
        });
        // Zero-thickness DoubleSide wing membranes cast real wing shadows onto the room/floor,
        // but skip self-shadow receiving so grazing window light never causes self-shadow acne flicker!
        const isThinMembraneMat = matList.some((m) => (m?.name ?? '').toLowerCase().includes('membrane'));
        obj.receiveShadow =
          !isEyeballMat &&
          !isThinMembraneMat &&
          !(lowerName.includes('eye') && !lowerName.includes('eyelid')) &&
          !lowerName.includes('cornea') &&
          !lowerName.includes('pupil');
      }
    });

    this.wingBonesScratch[0] = this.wingUpperL;
    this.wingBonesScratch[1] = this.wingUpperR;
    this.wingBonesScratch[2] = this.wingForearmL;
    this.wingBonesScratch[3] = this.wingForearmR;

    enhanceSpeciesMaterials(this.modelRoot, speciesId);

    // Capture initial rest-pose quaternions BEFORE playing animations!
    this.snapshotPostMixerQuats();
    if (this.wingHandL) this.wingHandLRestQuat.copy(this.wingHandL.quaternion);
    if (this.wingHandR) this.wingHandRRestQuat.copy(this.wingHandR.quaternion);
    resetFacialMorphState(this.morphState);
    this.hasRestQuats = true;
    this.lookYaw = 0;
    this.lookPitch = 0;

    // Fit tap/raycast collider to species silhouette (especially tall Brachiosaurus!)
    const hitCollider = speciesRender.hitCollider;
    this.hitTarget.scale.set(hitCollider.scale[0], hitCollider.scale[1], hitCollider.scale[2]);
    this.hitTarget.position.set(0, hitCollider.yOffset, 0);

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      const isLoop = LOOPING_CLIPS.has(clip.name as DinoClipName);
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      action.clampWhenFinished = !isLoop;
      this.actions.set(clip.name, action);
    }
    this.clipBlender.bind(this.actions);

    // Re-mount already-loaded wearables & winter/ring props onto the newly loaded species sockets!
    const bones = this.getMountBones();
    if (this.wearables.hasWearablesLoaded()) {
      this.wearables.mountWearables(this.root, speciesId, bones);
    }
    this.wearables.mountWinterSnowProps(this.root, speciesId, bones);

    this.playClip('idle', 0);
  }

  public async reloadSpecies(
    speciesId: SpeciesId,
    equippedHat: string | null,
    equippedNeck: string | null,
    equippedFace: string | null = null,
  ): Promise<void> {
    if (this.disposed) return;
    const cfg = getSpeciesConfig(speciesId);
    await this.load(cfg.modelPath, speciesId);
    if (this.disposed) return;
    this.applyWearables(equippedHat, equippedNeck, equippedFace);
  }

  public getSpeciesId(): SpeciesId {
    return this.currentSpeciesId;
  }

  private disposeCurrentModel(): void {
    if (this.mixer && this.modelRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.modelRoot);
    }
    this.mixer = null;
    this.actions.clear();
    this.clipBlender.clear();
    this.headBone = null;
    this.neckBone = null;
    this.neck2Bone = null;
    this.neck3Bone = null;
    this.jawBone = null;
    this.spineBone = null;
    this.tailBone1 = null;
    this.tailBone2 = null;
    this.wingUpperL = null;
    this.wingUpperR = null;
    this.wingForearmL = null;
    this.wingForearmR = null;
    this.wingHandL = null;
    this.wingHandR = null;
    this.footL = null;
    this.footR = null;
    this.wingBonesScratch[0] = null;
    this.wingBonesScratch[1] = null;
    this.wingBonesScratch[2] = null;
    this.wingBonesScratch[3] = null;
    this.morphMeshes = [];
    resetFacialMorphState(this.morphState);
    this.groomBlend = 0;
    this.wallClingBlend = 0;
    this.sockets = { mouth: null, hat: null, neck: null };
    this.wearables.clearMounted();
    this.hasRestQuats = false;

    if (this.modelRoot) {
      this.root.remove(this.modelRoot);
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      const disposedTexs = new Set<THREE.Texture>();
      this.modelRoot.traverse((obj) => {
        if (obj.userData?.isWearableInstance) {
          // Dispose ONLY per-species cloned flex materials (shared prototype geometries & KTX2 textures stay intact!)
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (let i = 0; i < mats.length; i++) {
              const m = mats[i];
              if (m && m.userData?.isClonedWearableFlexMat && !disposedMats.has(m)) {
                disposedMats.add(m);
                m.dispose();
              }
            }
          }
          return;
        }
        if (obj.userData?.isSharedPropInstance) {
          // Shared prop clones from `toys.glb` — never dispose `ToyManager`'s shared GPU resources!
          return;
        }
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (let i = 0; i < mats.length; i++) {
            const m = mats[i];
            if (!m || disposedMats.has(m)) continue;
            disposedMats.add(m);
            disposeMaterialTextures(m, disposedTexs);
            m.dispose();
          }
        }
      });
      this.modelRoot = null;
    }
  }

  /**
   * Disposes all GPU geometries, materials, textures, and owned prototypes created by this actor.
   * Idempotent and safe to call on Playdate companions sharing prototypes from the lead actor.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeCurrentModel();
    this.wearables.disposeOwnedPrototypes();
    this.disposeUnlockRevealChild();

    this.shadowMesh.geometry.dispose();
    const shadowMat = this.shadowMesh.material as THREE.MeshBasicMaterial;
    if (shadowMat.map) shadowMat.map.dispose();
    shadowMat.dispose();

    this.cheerHaloMesh.geometry.dispose();
    this.cheerHaloMat.dispose();
    this.focusRingMesh.geometry.dispose();
    this.focusRingMat.dispose();
    this.highFiveRingMesh.geometry.dispose();
    this.highFiveRingMat.dispose();
    this.hitTarget.geometry.dispose();
    const hitMat = this.hitTarget.material;
    if (Array.isArray(hitMat)) {
      for (let i = 0; i < hitMat.length; i++) hitMat[i].dispose();
    } else {
      hitMat.dispose();
    }
    this.root.removeFromParent();
  }

  private disposeUnlockRevealChild(): void {
    if (!this.unlockRevealChild) return;
    this.unlockRevealGroup.remove(this.unlockRevealChild);
    if (this.unlockRevealOwnsFallback && this.unlockRevealChild instanceof THREE.Mesh) {
      this.unlockRevealChild.geometry.dispose();
      const mat = this.unlockRevealChild.material;
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) mat[i].dispose();
      } else {
        mat.dispose();
      }
    }
    this.unlockRevealChild = null;
    this.unlockRevealOwnsFallback = false;
  }

  /**
   * Loads `wearables.glb` and `species_costumes.glb` in parallel and mounts each accessory
   * onto an upright counter-rotated anchor inside socket_hat, socket_neck, head, or jaw.
   */
  public async loadWearables(
    url = 'assets/models/wearables.glb',
    costumesUrl = 'assets/models/species_costumes.glb',
  ): Promise<void> {
    if (this.disposed) return;
    const [gltf, costumesGltf] = await Promise.all([
      this.loader.loadAsync(url),
      this.loader.loadAsync(costumesUrl).catch(() => null),
    ]);
    if (this.disposed) {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      const disposedTexs = new Set<THREE.Texture>();
      disposeObjectGpuResources(gltf.scene, disposedGeos, disposedMats, disposedTexs);
      if (costumesGltf) {
        disposeObjectGpuResources(costumesGltf.scene, disposedGeos, disposedMats, disposedTexs);
      }
      return;
    }
    this.wearables.extractFromGltf(gltf.scene, costumesGltf?.scene ?? null);
    if (this.modelRoot) {
      this.wearables.mountWearables(this.root, this.currentSpeciesId, this.getMountBones());
    }
  }

  /** Registers Cycles-baked prop prototypes from `toys.glb` for snout/horn/neck snow & Brachio flower rings. */
  public setPropMeshPrototypes(protos: Map<string, THREE.Object3D>): void {
    this.wearables.setPropMeshPrototypes(protos);
    if (this.modelRoot) {
      this.wearables.mountWinterSnowProps(this.root, this.currentSpeciesId, this.getMountBones());
    }
  }

  /** Shares already-loaded wearables.glb & prop prototypes across Playdate Mode companions (zero extra fetches!). */
  public shareWearablesFrom(other: DinoActor): void {
    this.wearables.shareFrom(other.wearables);
    if (this.modelRoot) {
      const bones = this.getMountBones();
      this.wearables.mountWearables(this.root, this.currentSpeciesId, bones);
      this.wearables.mountWinterSnowProps(this.root, this.currentSpeciesId, bones);
    }
  }

  public hasWearablesLoaded(): boolean {
    return this.wearables.hasWearablesLoaded();
  }

  public triggerArriveBloom(): void {
    this.arriveBloomTimer = 0.34;
  }

  /** Briefly pulses a soft species-tinted floor halo (1.2s) when switching Lead Dino in Playdate Mode! */
  public pulseLeadFocusHalo(accentHex: string): void {
    this.focusRingMat.color.set(accentHex);
    this.focusRingTimer = this.focusRingDuration;
    this.focusRingMesh.visible = true;
  }

  public setHiddenByRoster(hidden: boolean): void {
    this.hiddenByRoster = hidden;
    if (hidden) {
      this.root.visible = false;
    }
  }

  public isLoadedForSpecies(speciesId: SpeciesId): boolean {
    return this.modelRoot !== null && this.currentSpeciesId === speciesId;
  }

  public applyWearables(
    equippedHat: string | null,
    equippedNeck: string | null,
    equippedFace: string | null = null,
  ): void {
    this.wearables.applyWearables(equippedHat, equippedNeck, equippedFace);
  }

  public cloneWearableIcon(id: WearableId): THREE.Object3D | null {
    return this.wearables.cloneWearableIcon(id);
  }

  public getSockets(): DinoSockets {
    return this.sockets;
  }

  public getMouthWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.sockets.mouth) {
      this.sockets.mouth.getWorldPosition(out);
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.28 * this.root.scale.y,
      this.root.position.z,
    );
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.headBone) {
      this.headBone.getWorldPosition(out);
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.32 * this.root.scale.y,
      this.root.position.z,
    );
  }

  /**
   * Computes vertical clearance (meters) above headBone origin so ThoughtBubble3D floats
   * cleanly above tall species anatomy (Trike frill, Brachio dome, Ptero crest) AND tall hats!
   */
  public getThoughtBubbleClearanceMeters(dinoScale: number): number {
    const s = Math.max(0.82, dinoScale);
    const speciesBase = getSpeciesRenderProfile(this.currentSpeciesId).thoughtBubbleBaseY;
    const hatExtra = getWearableHatClearanceM(this.wearables.getEquippedHatId());
    return (speciesBase + hatExtra) * s;
  }

  /** World-space midpoint directly beneath grasping hind talons (used for Pterodactyl amber-stone carrying!). */
  public getTalonWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.footL && this.footR) {
      this.footL.getWorldPosition(out);
      this.footR.getWorldPosition(this.scratchFootR);
      out.add(this.scratchFootR).multiplyScalar(0.5);
      out.y -= 0.025 * this.root.scale.y;
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.04 * this.root.scale.y,
      this.root.position.z,
    );
  }

  public getForwardDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y)).normalize();
  }

  private resolveTouchBone(key: SpeciesTouchZoneSpec['bone']): THREE.Object3D | null {
    switch (key) {
      case 'head':
        return this.headBone;
      case 'neck':
        return this.neckBone;
      case 'jaw':
        return this.jawBone;
      case 'spine':
        return this.spineBone;
      case 'wings':
        return null;
    }
  }

  private testTouchZoneList(
    zones: readonly SpeciesTouchZoneSpec[],
    scale: number,
    sinYaw: number,
    cosYaw: number,
    worldPoint: THREE.Vector3 | null,
    ray: THREE.Ray | null,
  ): PetZone | null {
    for (let i = 0; i < zones.length; i++) {
      const spec = zones[i];
      const radius = (worldPoint ? spec.pointRadius : spec.rayRadius) * scale;
      if (spec.bone === 'wings') {
        for (let w = 0; w < this.wingBonesScratch.length; w++) {
          const wb = this.wingBonesScratch[w];
          if (!wb) continue;
          wb.getWorldPosition(this.scratchZone);
          if (worldPoint) {
            if (worldPoint.distanceTo(this.scratchZone) < radius) return spec.zone;
          } else if (ray) {
            this.scratchSphere.set(this.scratchZone, radius);
            if (ray.intersectsSphere(this.scratchSphere)) return spec.zone;
          }
        }
        continue;
      }
      const bone = this.resolveTouchBone(spec.bone);
      if (!bone) continue;
      bone.getWorldPosition(this.scratchZone);
      if (spec.yOffset !== 0) {
        this.scratchZone.y += spec.yOffset * scale;
      }
      if (spec.forwardOffset !== 0) {
        this.scratchZone.x += sinYaw * spec.forwardOffset * scale;
        this.scratchZone.z += cosYaw * spec.forwardOffset * scale;
      }
      if (worldPoint) {
        if (worldPoint.distanceTo(this.scratchZone) < radius) return spec.zone;
      } else if (ray) {
        this.scratchSphere.set(this.scratchZone, radius);
        if (ray.intersectsSphere(this.scratchSphere)) return spec.zone;
      }
    }
    return null;
  }

  /** Tests a bare hand or controller point against species & common bone-bound tactile zones. */
  public hitTestPointZone(worldPoint: THREE.Vector3): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;
    const sinYaw = Math.sin(this.root.rotation.y);
    const cosYaw = Math.cos(this.root.rotation.y);
    const speciesZones = getSpeciesRenderProfile(this.currentSpeciesId).groomZones;
    return (
      this.testTouchZoneList(speciesZones, scale, sinYaw, cosYaw, worldPoint, null) ??
      this.testTouchZoneList(COMMON_TOUCH_ZONES, scale, sinYaw, cosYaw, worldPoint, null)
    );
  }

  /** Desktop/tablet raycast check against species & common bone-bound tactile zones (with Head/Chin/Belly parity!). */
  public raycastPetZone(ray: THREE.Ray): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;
    const sinYaw = Math.sin(this.root.rotation.y);
    const cosYaw = Math.cos(this.root.rotation.y);
    const speciesZones = getSpeciesRenderProfile(this.currentSpeciesId).groomZones;
    return (
      this.testTouchZoneList(speciesZones, scale, sinYaw, cosYaw, null, ray) ??
      this.testTouchZoneList(COMMON_TOUCH_ZONES, scale, sinYaw, cosYaw, null, ray)
    );
  }

  public playClip(name: DinoClipName, fadeSec = 0.18, clipNonce = -1, forceLoop = false): void {
    if (!this.mixer) return;
    const shouldLoop = forceLoop || LOOPING_CLIPS.has(name);
    this.clipBlender.play(name, fadeSec, shouldLoop, clipNonce);
  }

  /**
   * Plays an elastic growth pop and floats a spinning 3D preview of a newly unlocked
   * wearable (or golden star) above the dino.
   */
  public triggerLevelUpReveal(unlockedWearable?: WearableId): void {
    this.levelUpBounceTimer = 0.85;
    this.disposeUnlockRevealChild();
    const preview = unlockedWearable ? this.cloneWearableIcon(unlockedWearable) : null;
    if (preview) {
      preview.scale.setScalar(1.35);
      this.unlockRevealChild = preview;
      this.unlockRevealOwnsFallback = false;
    } else {
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffd84d,
          emissive: 0xd99b1e,
          emissiveIntensity: 0.55,
          roughness: 0.22,
        }),
      );
      this.unlockRevealChild = star;
      this.unlockRevealOwnsFallback = true;
    }
    this.unlockRevealGroup.add(this.unlockRevealChild);
    this.unlockRevealGroup.visible = true;
    this.unlockRevealTimer = this.unlockRevealDuration;
  }

  /** Short (~0.62s) non-interrupting procedural cheer reaction for Mood-Match XP. */
  public triggerMoodCheer(): void {
    this.moodCheerTimer = this.moodCheerDuration;
    this.cheerHaloTimer = this.cheerHaloDuration;
    this.cheerHaloMesh.visible = true;
  }

  public resetVisualScale(): void {
    this.visualScale = -1;
    this.levelUpBounceTimer = 0;
    this.moodCheerTimer = 0;
    this.cheerHaloTimer = 0;
    this.cheerHaloMesh.visible = false;
  }

  private restorePreOverlayQuats(): void {
    if (!this.hasRestQuats) return;
    if (this.neckBone) this.neckBone.quaternion.copy(this.neckAnimQuat);
    if (this.neck2Bone) this.neck2Bone.quaternion.copy(this.neck2AnimQuat);
    if (this.neck3Bone) this.neck3Bone.quaternion.copy(this.neck3AnimQuat);
    if (this.headBone) this.headBone.quaternion.copy(this.headAnimQuat);
    if (this.jawBone) this.jawBone.quaternion.copy(this.jawAnimQuat);
    if (this.tailBone1) this.tailBone1.quaternion.copy(this.tail1AnimQuat);
    if (this.tailBone2) this.tailBone2.quaternion.copy(this.tail2AnimQuat);
    if (this.wingUpperL) this.wingUpperL.quaternion.copy(this.wingUpperLAnimQuat);
    if (this.wingUpperR) this.wingUpperR.quaternion.copy(this.wingUpperRAnimQuat);
    if (this.wingForearmL) this.wingForearmL.quaternion.copy(this.wingForearmLAnimQuat);
    if (this.wingForearmR) this.wingForearmR.quaternion.copy(this.wingForearmRAnimQuat);
  }

  private snapshotPostMixerQuats(): void {
    if (this.neckBone) this.neckAnimQuat.copy(this.neckBone.quaternion);
    if (this.neck2Bone) this.neck2AnimQuat.copy(this.neck2Bone.quaternion);
    if (this.neck3Bone) this.neck3AnimQuat.copy(this.neck3Bone.quaternion);
    if (this.headBone) this.headAnimQuat.copy(this.headBone.quaternion);
    if (this.jawBone) this.jawAnimQuat.copy(this.jawBone.quaternion);
    if (this.tailBone1) this.tail1AnimQuat.copy(this.tailBone1.quaternion);
    if (this.tailBone2) this.tail2AnimQuat.copy(this.tailBone2.quaternion);
    if (this.wingUpperL) this.wingUpperLAnimQuat.copy(this.wingUpperL.quaternion);
    if (this.wingUpperR) this.wingUpperRAnimQuat.copy(this.wingUpperR.quaternion);
    if (this.wingForearmL) this.wingForearmLAnimQuat.copy(this.wingForearmL.quaternion);
    if (this.wingForearmR) this.wingForearmRAnimQuat.copy(this.wingForearmR.quaternion);
  }

  private getCurrentWingFoldRad(): number | undefined {
    if (this.currentSpeciesId !== 'ptero_mini' || !this.wingHandL || !this.wingHandR) {
      return undefined;
    }
    const foldL = this.wingHandLRestQuat.angleTo(this.wingHandL.quaternion);
    const foldR = this.wingHandRRestQuat.angleTo(this.wingHandR.quaternion);
    return Math.min(foldL, foldR);
  }

  private applyBoneOverlay(
    bone: THREE.Object3D | null,
    rx: number,
    ry: number,
    rz: number,
    order: THREE.EulerOrder,
    normalize = false,
  ): void {
    if (!bone) return;
    this.scratchLookEuler.set(rx, ry, rz, order);
    this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
    bone.quaternion.multiply(this.scratchLookQuat);
    if (normalize) bone.quaternion.normalize();
  }

  private stepLookAtAngles(
    targetWorld: THREE.Vector3 | null,
    actorYaw: number,
    maxYaw: number,
    minPitch: number,
    maxPitch: number,
    minHorizDist: number,
    dt: number,
    speed: number,
  ): void {
    let targetYaw = 0;
    let targetPitch = 0;
    if (targetWorld && this.headBone) {
      this.headBone.getWorldPosition(this.scratchHeadWorld);
      this.scratchDir.subVectors(targetWorld, this.scratchHeadWorld);
      const horizDist = Math.hypot(this.scratchDir.x, this.scratchDir.z);
      if (horizDist > minHorizDist) {
        let relYaw = Math.atan2(this.scratchDir.x, this.scratchDir.z) - actorYaw;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        targetYaw = Math.max(-maxYaw, Math.min(maxYaw, relYaw));
        targetPitch = Math.max(minPitch, Math.min(maxPitch, Math.atan2(this.scratchDir.y, horizDist)));
      }
    }
    const blend = 1 - Math.exp(-dt * speed);
    if (!Number.isFinite(this.lookYaw)) this.lookYaw = 0;
    if (!Number.isFinite(this.lookPitch)) this.lookPitch = 0;
    this.lookYaw += (targetYaw - this.lookYaw) * blend;
    this.lookPitch += (targetPitch - this.lookPitch) * blend;
  }

  public update(dt: number, snapshot: BrainSnapshot, playerHeadWorld: THREE.Vector3): void {
    const isVisible = !this.hiddenByRoster && snapshot.state !== 'EGG_IDLE';
    this.root.visible = isVisible;
    if (!isVisible) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsedSec += safeDt;
    const speciesRender = getSpeciesRenderProfile(this.currentSpeciesId);

    // Guard against any non-finite pose values so the SkinnedMesh matrix can never collapse to NaN!
    const safeX = Number.isFinite(snapshot.x) ? snapshot.x : 0;
    const safeY = Number.isFinite(snapshot.y) ? snapshot.y : 0;
    const safeZ = Number.isFinite(snapshot.z) ? snapshot.z : 0;
    const safePitch = Number.isFinite(snapshot.pitch) ? snapshot.pitch : 0;
    const safeYaw = Number.isFinite(snapshot.yaw) ? snapshot.yaw : 0;
    const safeRoll = Number.isFinite(snapshot.roll) ? snapshot.roll : 0;
    const safeScale = Number.isFinite(snapshot.scale) && snapshot.scale > 0.1 ? snapshot.scale : 1;

    // Smooth scale growth lerp + joyful elastic bounce on Bond level-up!
    if (this.visualScale <= 0) {
      this.visualScale = safeScale;
    } else {
      this.visualScale += (safeScale - this.visualScale) * (1 - Math.exp(-safeDt * 4.5));
    }
    let bounceMult = 1;
    if (this.levelUpBounceTimer > 0) {
      this.levelUpBounceTimer = Math.max(0, this.levelUpBounceTimer - safeDt);
      const u = 1 - this.levelUpBounceTimer / 0.85;
      bounceMult = 1 + Math.sin(u * Math.PI * 2.5) * 0.12 * (1 - u);
    }

    // Crisp Mood-Match procedural cheer: squash-and-stretch mini-hop + playful 2-beat wiggle!
    let cheerLiftY = 0;
    let cheerRoll = 0;
    let cheerScaleY = 1;
    let cheerScaleXZ = 1;
    let cheerPhase = 0;
    let cheerEnv = 0;
    if (this.moodCheerTimer > 0) {
      this.moodCheerTimer = Math.max(0, this.moodCheerTimer - safeDt);
      cheerPhase = 1 - this.moodCheerTimer / this.moodCheerDuration;
      cheerEnv = Math.sin(cheerPhase * Math.PI);
      const canLift = !snapshot.isFlying && !snapshot.isHandPerched && !snapshot.isWallClinging;
      cheerLiftY = canLift ? cheerEnv * 0.048 * this.visualScale : 0;
      cheerRoll = Math.sin(cheerPhase * Math.PI * 4) * 0.11 * (1 - cheerPhase * 0.65);
      cheerScaleY = 1 + Math.sin(cheerPhase * Math.PI * 2) * 0.12 * (1 - cheerPhase * 0.45);
      cheerScaleXZ = 1 / Math.sqrt(Math.max(0.75, cheerScaleY));
    }

    const hideCrouch = Number.isFinite(snapshot.underTableCrouch)
      ? Math.max(0, Math.min(1, snapshot.underTableCrouch))
      : 0;
    const isHidingOrPeeking =
      snapshot.state === 'UNDER_HIDE' ||
      snapshot.state === 'UNDER_PEEK' ||
      snapshot.state === 'HIDE_APPROACH';
    const crouchFit = computeUnderFurnitureCrouch(
      this.currentSpeciesId,
      snapshot.clip,
      this.visualScale,
      hideCrouch,
      snapshot.overheadCeilingY,
      safeY,
      this.wearables.getEquippedHatId(),
      isHidingOrPeeking,
    );
    const effectiveBounce = crouchFit.suppressVerticalBounce ? 1 : bounceMult;
    const effectiveCheerLiftY = crouchFit.suppressVerticalBounce ? 0 : cheerLiftY;
    const effectiveCheerScaleY = crouchFit.suppressVerticalBounce ? 1 : cheerScaleY;
    const effectiveCheerScaleXZ = crouchFit.suppressVerticalBounce ? 1 : cheerScaleXZ;
    if (this.arriveBloomTimer > 0) {
      this.arriveBloomTimer = Math.max(0, this.arriveBloomTimer - safeDt);
    }
    const arriveMult =
      this.arriveBloomTimer > 0
        ? Math.max(
            0.05,
            1 -
              Math.exp(-8.5 * (1 - this.arriveBloomTimer / 0.34)) *
                Math.cos((1 - this.arriveBloomTimer / 0.34) * Math.PI * 2.2),
          )
        : 1;
    const farewellP = snapshot.buddyFarewellProgress01;
    const farewellMult = farewellP > 0.65 ? Math.max(0.02, 1 - (farewellP - 0.65) / 0.35) : 1;

    if (snapshot.bandBeatNonce !== this.lastBandBeatNonce) {
      this.lastBandBeatNonce = snapshot.bandBeatNonce;
      if (snapshot.state === 'BUDDY_BAND_JAM') {
        this.bandBounceTimer = 0.28;
      }
    }
    let bandScaleY = 1;
    let bandScaleXZ = 1;
    if (this.bandBounceTimer > 0) {
      this.bandBounceTimer = Math.max(0, this.bandBounceTimer - safeDt);
      const bp = 1 - this.bandBounceTimer / 0.28;
      bandScaleY = 1 + Math.sin(bp * Math.PI) * 0.085;
      bandScaleXZ = 1 / Math.sqrt(bandScaleY);
    }

    const baseScale = this.visualScale * effectiveBounce * arriveMult * farewellMult;
    const tugLiftY = snapshot.tugLift01 * 0.024;
    const tugLiftPitch = -snapshot.tugLift01 * 0.16;
    this.root.position.set(safeX, safeY + effectiveCheerLiftY + tugLiftY, safeZ);
    this.root.rotation.set(safePitch + tugLiftPitch, safeYaw, safeRoll + cheerRoll, 'YXZ');
    this.root.scale.set(
      baseScale * effectiveCheerScaleXZ * crouchFit.scaleXZ * bandScaleXZ,
      baseScale * effectiveCheerScaleY * crouchFit.scaleY * bandScaleY,
      baseScale * effectiveCheerScaleXZ * crouchFit.scaleXZ * bandScaleXZ,
    );

    if (this.focusRingTimer > 0) {
      this.focusRingTimer = Math.max(0, this.focusRingTimer - safeDt);
      const u = 1 - this.focusRingTimer / this.focusRingDuration;
      const pulse = 0.92 + u * 0.22;
      this.focusRingMesh.scale.set(pulse, 1, pulse);
      this.focusRingMat.opacity = Math.sin(Math.min(1, u) * Math.PI) * 0.65;
      this.focusRingMesh.visible = this.focusRingTimer > 0;
    } else if (this.focusRingMesh.visible) {
      this.focusRingMesh.visible = false;
    }

    if (this.cheerHaloTimer > 0) {
      this.cheerHaloTimer = Math.max(0, this.cheerHaloTimer - safeDt);
      const t = 1 - this.cheerHaloTimer / this.cheerHaloDuration;
      this.cheerHaloMesh.position.set(0, speciesRender.cheerHaloBaseY + t * 0.14, 0);
      this.cheerHaloMesh.scale.setScalar(0.42 + t * 1.15);
      this.cheerHaloMat.opacity = Math.sin(t * Math.PI) * 0.85;
      if (this.cheerHaloTimer <= 0) {
        this.cheerHaloMesh.visible = false;
      }
    }

    if (this.unlockRevealTimer > 0) {
      this.unlockRevealTimer = Math.max(0, this.unlockRevealTimer - safeDt);
      const elapsed = this.unlockRevealDuration - this.unlockRevealTimer;
      const fadeIn = Math.min(1, elapsed / 0.25);
      const fadeOut = Math.min(1, this.unlockRevealTimer / 0.45);
      const popScale = Math.max(0.001, fadeIn * fadeOut);
      this.unlockRevealGroup.position.set(
        0,
        speciesRender.unlockRevealBaseY + Math.sin(elapsed * 4.2) * 0.025 + elapsed * 0.02,
        0,
      );
      this.unlockRevealGroup.rotation.y = elapsed * 2.8;
      this.unlockRevealGroup.scale.setScalar(popScale);
      if (this.unlockRevealTimer <= 0) {
        this.unlockRevealGroup.visible = false;
      }
    }

    // Grounded Contact AO disc complements the real directional shadow right under the toes
    const contactFade = Math.max(0, 1 - Math.max(0, snapshot.airborneHeight) / 0.26);
    const showContactAo = !snapshot.isHandPerched && !snapshot.isWallClinging && contactFade > 0.02;
    this.shadowMesh.visible = showContactAo;
    if (showContactAo) {
      const sleepStretch = snapshot.state === 'SLEEPING' ? 1.15 : 1.0;
      this.shadowMesh.scale.setScalar(
        speciesRender.contactShadowScale * sleepStretch * (0.85 + 0.15 * contactFade),
      );
      this.shadowMesh.position.y = 0.003;
      const shadowMat = this.shadowMesh.material as THREE.MeshBasicMaterial;
      shadowMat.opacity = contactFade;
    }

    // Loop happy_dance seamlessly during Lv 6 trick_serenade (2.35s)
    const forceLoopSerenade = snapshot.activeTrick === 'trick_serenade' && snapshot.clip === 'happy_dance';
    const clipFadeSec = snapshot.clip === 'hatch_pop' ? 0.0 : speciesRender.clipFadeSec;
    this.playClip(snapshot.clip, clipFadeSec, snapshot.clipNonce, forceLoopSerenade);

    // Restore ONLY previous frame's post-mixer (pre-overlay) quaternions before mixer.update()
    this.restorePreOverlayQuats();

    if (this.mixer) {
      const animDt = snapshot.isSlowChewing ? safeDt * SLOW_CHEW_ANIM_SCALE : safeDt;
      this.clipBlender.step(animDt);
      this.mixer.update(animDt);
    }

    // Snapshot post-mixer animated quaternions BEFORE layering procedural overlays
    if (this.hasRestQuats) {
      this.snapshotPostMixerQuats();
    }

    // Solve procedural facial morphs + ptero_mini `wing_fold_drape` via pure-TS zero-GC solver
    const minWingFoldRad = this.getCurrentWingFoldRad();
    stepFacialMorphs(this.morphState, this.morphWeights, snapshot, safeDt, this.elapsedSec, minWingFoldRad);
    for (let i = 0; i < this.morphMeshes.length; i++) {
      const entry = this.morphMeshes[i];
      const inf = entry.mesh.morphTargetInfluences;
      if (!inf) continue;
      if (entry.smileIdx >= 0)
        inf[entry.smileIdx] = Math.max(inf[entry.smileIdx], this.morphWeights.happy_smile);
      if (entry.blinkIdx >= 0)
        inf[entry.blinkIdx] = Math.max(inf[entry.blinkIdx], this.morphWeights.blink_crescent);
      if (entry.puffIdx >= 0)
        inf[entry.puffIdx] = Math.max(inf[entry.puffIdx], this.morphWeights.puff_cheeks);
      if (entry.fierceIdx >= 0)
        inf[entry.fierceIdx] = Math.max(inf[entry.fierceIdx], this.morphWeights.brow_fierce);
      if (minWingFoldRad !== undefined && entry.drapeIdx >= 0) {
        inf[entry.drapeIdx] = this.morphWeights.wing_fold_drape;
      }
    }

    const isCalmMoodState = isCalmMoodBrainState(snapshot.state);
    const isBlissTouch = isBlissTouchBrainState(snapshot.state);

    // Mood-, anticipation-, & Playdate-sync procedural tail-wag tells (layered cleanly after mixer; <= 1.46 Hz safe!)
    if (this.tailBone1 && snapshot.state !== 'SLEEPING') {
      const isPlaydateSyncWag =
        snapshot.state === 'BUDDY_GREET' ||
        snapshot.state === 'BUDDY_CUDDLE_JOIN' ||
        snapshot.state === 'BUDDY_BAND_JAM' ||
        snapshot.state === 'BUDDY_CHEER' ||
        snapshot.state === 'BUDDY_PARADE' ||
        snapshot.state === 'BUDDY_GATHER_POSE';
      const isCalmCuddle = snapshot.state === 'BUDDY_CUDDLE_JOIN' && snapshot.slowPetCalm01 > 0.15;
      const wagSpeed = isCalmCuddle
        ? 3.2
        : isPlaydateSyncWag
          ? 7.6
          : isBlissTouch || snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat
            ? 9.2
            : snapshot.mood === 'playful'
              ? 6.8
              : snapshot.mood === 'affectionate'
                ? 4.6
                : snapshot.mood === 'sleepy'
                  ? 1.5
                  : 2.6;
      const wagAmp = isCalmCuddle
        ? 0.1
        : isPlaydateSyncWag
          ? 0.14
          : isBlissTouch || snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat
            ? 0.22
            : snapshot.mood === 'playful'
              ? 0.16
              : snapshot.mood === 'affectionate'
                ? 0.14
                : snapshot.mood === 'sleepy'
                  ? 0.03
                  : 0.06;
      const wag = Math.sin(this.elapsedSec * wagSpeed) * wagAmp;
      this.applyBoneOverlay(this.tailBone1, 0, wag, 0, 'YXZ');
      this.applyBoneOverlay(this.tailBone2, 0, wag * 0.75, 0, 'YXZ');
    }

    // Subtle hungry lip-lick / sniff jaw pulse OR eager held-treat beg bob!
    if (isCalmMoodState && snapshot.mood === 'hungry' && this.jawBone && !snapshot.isSlowChewing) {
      const sniffCycle = Math.sin(this.elapsedSec * 2.1);
      if (sniffCycle > 0.78) {
        this.applyBoneOverlay(this.jawBone, (sniffCycle - 0.78) * 0.45, 0, 0, 'XYZ');
      }
    }
    if (
      (snapshot.waitingForHeldTreat || snapshot.menuAnticipationActive) &&
      !crouchFit.suppressVerticalBounce
    ) {
      this.root.position.y += Math.abs(Math.sin(this.elapsedSec * 8.5)) * 0.016 * this.visualScale;
    }

    // Additive procedural head/neck lookAt (tracks treats, ball, firefly, or player's eyes!)
    if (this.headBone) {
      const hasWorldFocus = snapshot.lookAtWorldPoint !== null;
      const allowTrickLook =
        snapshot.state !== 'TRICK' ||
        snapshot.activeTrick === 'trick_highfive' ||
        snapshot.activeTrick === 'curious_tilt';
      const shouldLook =
        (hasWorldFocus || snapshot.lookAtPlayer) &&
        snapshot.state !== 'SNEEZING' &&
        snapshot.state !== 'SLEEPING' &&
        allowTrickLook &&
        snapshot.state !== 'SURPRISE_EMOTE';

      let lookTarget: THREE.Vector3 | null = null;
      if (shouldLook) {
        if (snapshot.lookAtWorldPoint) {
          this.scratchTarget.set(
            snapshot.lookAtWorldPoint.x,
            snapshot.lookAtWorldPoint.y,
            snapshot.lookAtWorldPoint.z,
          );
        } else {
          this.scratchTarget.copy(playerHeadWorld);
        }
        lookTarget = this.scratchTarget;
      }
      this.stepLookAtAngles(lookTarget, safeYaw, 0.55, -0.22, crouchFit.maxLookUpPitchRad, 0.08, safeDt, 7.0);

      let moodHeadPitch = 0;
      let moodHeadRoll = 0;
      if (isCalmMoodState && snapshot.state !== 'TRICK') {
        switch (snapshot.mood) {
          case 'sleepy':
            moodHeadPitch = 0.14 * snapshot.moodIntensity;
            break;
          case 'curious':
            moodHeadRoll = Math.sin(this.elapsedSec * 0.85) * 0.12;
            break;
          case 'affectionate':
            moodHeadRoll = Math.sin(this.elapsedSec * 1.4) * 0.09;
            break;
          case 'hungry':
            moodHeadPitch = 0.06 + Math.sin(this.elapsedSec * 2.4) * 0.04;
            break;
          case 'playful':
            break;
        }
      }
      const hasLongNeck = Boolean(this.neck2Bone && this.neck3Bone);
      const poseLookDamp = snapshot.clip === 'photo_pose' ? 0.42 : 1.0;
      const headWeight = (hasLongNeck ? 0.35 : 0.65) * poseLookDamp;
      const w1 = (hasLongNeck ? 0.18 : 0.35) * poseLookDamp;
      this.applyBoneOverlay(
        this.headBone,
        -this.lookPitch * headWeight + crouchFit.headDuckPitchRad * 0.55 + moodHeadPitch,
        this.lookYaw * headWeight,
        moodHeadRoll,
        'YXZ',
        true,
      );
      this.applyBoneOverlay(
        this.neckBone,
        -this.lookPitch * w1 + crouchFit.headDuckPitchRad * 0.45,
        this.lookYaw * w1,
        0,
        'YXZ',
        true,
      );
      this.applyBoneOverlay(
        this.neck2Bone,
        -this.lookPitch * 0.22 * poseLookDamp,
        this.lookYaw * 0.22 * poseLookDamp,
        0,
        'YXZ',
        true,
      );
      this.applyBoneOverlay(
        this.neck3Bone,
        -this.lookPitch * 0.25 * poseLookDamp,
        this.lookYaw * 0.25 * poseLookDamp,
        0,
        'YXZ',
        true,
      );
    }

    // Smooth damped procedural beak/snout-peck during Lv 8 XYLOPHONE_PLAY
    if (snapshot.xylophoneNoteNonce !== this.lastXyloNoteNonce) {
      this.lastXyloNoteNonce = snapshot.xylophoneNoteNonce;
      if (snapshot.state === 'XYLOPHONE_PLAY') {
        this.xyloPeckTimer = 0.26;
      }
    }
    if (this.xyloPeckTimer > 0) {
      this.xyloPeckTimer = Math.max(0, this.xyloPeckTimer - safeDt);
      const peckPitch = Math.sin((1 - this.xyloPeckTimer / 0.26) * Math.PI) * speciesRender.xyloPeckPitchRad;
      this.applyBoneOverlay(this.neckBone, peckPitch * 0.55, 0, 0, 'XYZ', true);
      this.applyBoneOverlay(this.headBone, peckPitch * 0.45, 0, 0, 'XYZ', true);
    }

    // Playdate 2.0: Gentle damped musical head-nod during Dino Band Jam & calm ~0.4 Hz lullaby sway!
    if (this.bandBounceTimer > 0) {
      const bp = 1 - this.bandBounceTimer / 0.28;
      const s = Math.sin(bp * Math.PI);
      this.applyBoneOverlay(this.headBone, s * 0.24, 0, s * 0.08, 'XYZ', true);
    } else if (snapshot.slowPetCalm01 > 0.15) {
      const sway = Math.sin(this.elapsedSec * 2.5) * 0.09 * snapshot.slowPetCalm01;
      this.applyBoneOverlay(this.headBone, 0.08 * snapshot.slowPetCalm01, 0, sway, 'XYZ', true);
    }

    // Cold brain-freeze shiver & wet-dog snow shake-off overlays (strictly <= 1.45 Hz!)
    if (
      snapshot.state === 'SNOW_REACT' &&
      ((snapshot.snowReactKind === 'brain_freeze' && snapshot.snowReactPhase === 1) ||
        snapshot.snowReactKind === 'buddy_shake')
    ) {
      const isFreeze = snapshot.snowReactKind === 'brain_freeze';
      const wave = Math.sin(this.elapsedSec * (isFreeze ? 8.8 : 8.6)) * (isFreeze ? 0.22 : 0.34);
      this.applyBoneOverlay(this.headBone, isFreeze ? -0.14 : 0.04, wave * 0.7, wave, 'YXZ', true);
      this.applyBoneOverlay(this.neckBone, 0, -wave * 0.35, -wave * 0.45, 'YXZ', true);
    }

    // Procedural Wing-Stretch & Crest-Display Grooming overlay for Mini Pterodactyl!
    const wantGroom = snapshot.state === 'GROOMING_PREEN' && this.currentSpeciesId === 'ptero_mini';
    this.groomBlend += ((wantGroom ? 1 : 0) - this.groomBlend) * (1 - Math.exp(-safeDt * 6.5));
    if (this.groomBlend > 0.01) {
      this.groomClock += safeDt;
      const g = this.groomBlend;
      const isWing = snapshot.groomZone === 'wing';
      this.applyBoneOverlay(
        this.headBone,
        (isWing ? 0.14 : -0.22) * g,
        Math.sin(this.groomClock * 2.2) * 0.18 * g,
        Math.cos(this.groomClock * 2.2) * 0.24 * g,
        'YXZ',
      );
      const flare = (isWing ? 0.48 : 0.3) * g + Math.sin(this.groomClock * 3.4) * 0.07 * g;
      this.applyBoneOverlay(this.wingUpperL, flare * 0.72, 0, -flare * 0.68, 'XYZ');
      this.applyBoneOverlay(this.wingUpperR, flare * 0.72, 0, flare * 0.68, 'XYZ');
      this.applyBoneOverlay(this.wingForearmL, flare * 0.28, 0, -flare * 0.45, 'XYZ');
      this.applyBoneOverlay(this.wingForearmR, flare * 0.28, 0, flare * 0.45, 'XYZ');
    }

    // Procedural Wing-Claw Wall-Clinging Pose for Mini Pterodactyl
    const wantWallCling = snapshot.isWallClinging && this.currentSpeciesId === 'ptero_mini';
    this.wallClingBlend += ((wantWallCling ? 1 : 0) - this.wallClingBlend) * (1 - Math.exp(-safeDt * 8.0));
    if (this.wallClingBlend > 0.01) {
      this.wallClingClock += safeDt;
      const w = this.wallClingBlend;
      const scan = Math.sin(this.wallClingClock * 1.9) * 0.04 * w;
      this.applyBoneOverlay(this.wingUpperL, 0.56 * w + scan, 0.14 * w, -0.42 * w, 'XYZ');
      this.applyBoneOverlay(this.wingUpperR, 0.56 * w + scan, -0.14 * w, 0.42 * w, 'XYZ');
      this.applyBoneOverlay(this.wingForearmL, 0.32 * w, 0, -0.26 * w, 'XYZ');
      this.applyBoneOverlay(this.wingForearmR, 0.32 * w, 0, 0.26 * w, 'XYZ');
    }

    // Lv 6 Dino Sing-Along / Serenade rhythmic upward head-sway & melodic jaw singing pulse!
    if (snapshot.activeTrick === 'trick_serenade') {
      this.serenadeClock += safeDt;
      const sway = Math.sin(this.serenadeClock * 5.2);
      const mouthOpen = Math.max(0, Math.sin(this.serenadeClock * 11.2));
      this.applyBoneOverlay(this.headBone, -0.24 - mouthOpen * 0.08, sway * 0.16, sway * 0.18, 'YXZ', true);
      this.applyBoneOverlay(this.jawBone, 0.08 + mouthOpen * 0.38, 0, 0, 'XYZ', true);
    } else {
      this.serenadeClock = 0;
    }

    // Short celebratory head-bob + Pterodactyl happy wing-flutter during Mood-Match cheer!
    if (cheerEnv > 0.01) {
      const bob = Math.sin(cheerPhase * Math.PI * 4) * 0.16 * cheerEnv;
      this.applyBoneOverlay(this.headBone, -0.14 * cheerEnv + bob * 0.5, 0, bob, 'YXZ');
      if (
        this.currentSpeciesId === 'ptero_mini' &&
        !snapshot.isFlying &&
        !snapshot.isWallClinging &&
        this.groomBlend < 0.2
      ) {
        const flutter = (0.26 + Math.sin(cheerPhase * Math.PI * 4) * 0.24) * cheerEnv;
        this.applyBoneOverlay(this.wingUpperL, flutter * 0.65, 0, -flutter * 0.72, 'XYZ');
        this.applyBoneOverlay(this.wingUpperR, flutter * 0.65, 0, flutter * 0.72, 'XYZ');
      }
    }

    // Diegetic 3D High-Five paw-glow invite ring
    if (snapshot.awaitingHighFive) {
      this.highFiveRingMesh.visible = true;
      const paw = speciesRender.highFivePawOffset;
      this.highFiveRingMesh.position.set(0.06, paw.y, paw.z);
      const pulse = 1.0 + Math.sin(this.elapsedSec * 6.8) * 0.14;
      this.highFiveRingMesh.scale.setScalar(pulse);
      this.highFiveRingMat.opacity = 0.56 + Math.sin(this.elapsedSec * 6.8) * 0.24;
    } else if (this.highFiveRingMesh.visible) {
      this.highFiveRingMesh.visible = false;
      this.highFiveRingMat.opacity = 0;
    }

    // Non-clipping wearable secondary motion, elastic equip blooms, winter snow & Brachio rings!
    this.wearables.update(safeDt, this.elapsedSec, snapshot);
  }

  // ============================================================================
  // LIVE ANIMATION REVIEW STUDIO HELPERS (`?animReview=species:clip`)
  // ============================================================================

  public getAvailableClipNames(): string[] {
    return Array.from(this.actions.keys());
  }

  public getClipDuration(clipName: string): number {
    return this.actions.get(clipName)?.getClip().duration ?? 0;
  }

  public getCurrentReviewClip(): string {
    return this.clipBlender.getCurrentClip() ?? 'idle';
  }

  public setReviewClip(clipName: string, fadeSec: number, forceLoop: boolean, nonce = -1): void {
    if (!this.actions.has(clipName)) return;
    const shouldLoop = forceLoop || LOOPING_CLIPS.has(clipName as DinoClipName);
    this.clipBlender.play(clipName, fadeSec, shouldLoop, nonce);
  }

  /**
   * Advances or scrubs the real `DinoActor` rig inside `?animReview=` while preserving
   * `SmoothClipBlender` crossfades, `PropertyMixer`-safe procedural overlays, `ptero_mini`'s
   * live `wing_fold_drape` wrist lock, and wearable secondary cloth flex.
   */
  public stepReviewPlayback(
    dt: number,
    options: {
      scrubTimeSec?: number | null;
      lockWingDrape?: boolean;
      lookAtWorldPoint?: THREE.Vector3 | null;
      enableAmbientBlink?: boolean;
    } = {},
  ): {
    clipName: string;
    timeSec: number;
    durationSec: number;
    isLoop: boolean;
    activeWeights: Array<{ clip: string; weight: number }>;
    morphs: Record<string, number>;
  } {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsedSec += safeDt;

    this.root.visible = true;
    this.shadowMesh.visible = true;
    this.shadowMesh.position.y = 0.003;

    // Undo previous frame's procedural overlays before mixer.update() (never reset to T-pose!)
    this.restorePreOverlayQuats();

    const activeClip = this.clipBlender.getCurrentClip() ?? 'idle';
    const activeAction = this.actions.get(activeClip);
    const isScrubbing = options.scrubTimeSec !== undefined && options.scrubTimeSec !== null;

    if (this.mixer) {
      if (isScrubbing && activeAction) {
        activeAction.time = Math.max(0, Math.min(activeAction.getClip().duration, options.scrubTimeSec!));
        this.mixer.update(0);
      } else {
        this.clipBlender.step(safeDt);
        this.mixer.update(safeDt);
      }
    }

    if (this.hasRestQuats) {
      this.snapshotPostMixerQuats();
    }

    // Optional ambient blink check (honors AMBIENT_BLINK_SUPPRESSED_CLIPS!)
    if (options.enableAmbientBlink && !AMBIENT_BLINK_SUPPRESSED_CLIPS.has(activeClip as DinoClipName)) {
      this.morphState.blinkTimer -= safeDt;
      if (this.morphState.blinkTimer <= 0) {
        this.morphState.blinkProgress += safeDt / 0.16;
        if (this.morphState.blinkProgress >= 1) {
          this.morphState.blinkProgress = 0;
          this.morphState.blinkTimer = 2.6 + (Math.sin(this.elapsedSec * 13.7) * 0.5 + 0.5) * 2.4;
        }
      }
      const blinkCurve =
        this.morphState.blinkTimer <= 0 ? Math.sin(this.morphState.blinkProgress * Math.PI) : 0;
      if (blinkCurve > 0.001) {
        for (let i = 0; i < this.morphMeshes.length; i++) {
          const entry = this.morphMeshes[i];
          const inf = entry.mesh.morphTargetInfluences;
          if (inf && entry.blinkIdx >= 0) {
            inf[entry.blinkIdx] = Math.max(inf[entry.blinkIdx], blinkCurve);
          }
        }
      }
    }

    // Optional procedural camera lookAt overlay check
    if (options.lookAtWorldPoint && this.headBone) {
      const damp = activeClip === 'photo_pose' ? 0.42 : 1.0;
      this.stepLookAtAngles(
        options.lookAtWorldPoint,
        this.root.rotation.y,
        0.52,
        -0.28,
        0.45,
        0.06,
        Math.max(safeDt, 0.016),
        8.0,
      );
      this.applyBoneOverlay(
        this.headBone,
        -this.lookPitch * 0.55 * damp,
        this.lookYaw * 0.65 * damp,
        0,
        'YXZ',
        true,
      );
      this.applyBoneOverlay(
        this.neckBone,
        -this.lookPitch * 0.35 * damp,
        this.lookYaw * 0.35 * damp,
        0,
        'YXZ',
        true,
      );
    } else {
      this.lookYaw = 0;
      this.lookPitch = 0;
    }

    // Keep ptero_mini `wing_fold_drape` locked to live wrist angle via shared pure-TS helper
    if (options.lockWingDrape !== false) {
      const minWingFoldRad = this.getCurrentWingFoldRad();
      if (minWingFoldRad !== undefined) {
        const drape = stepWingFoldDrape(
          this.morphState,
          minWingFoldRad,
          Math.max(safeDt, 0.016),
          isScrubbing,
        );
        for (let i = 0; i < this.morphMeshes.length; i++) {
          const entry = this.morphMeshes[i];
          const inf = entry.mesh.morphTargetInfluences;
          if (inf && entry.drapeIdx >= 0) {
            inf[entry.drapeIdx] = drape;
          }
        }
      }
    }

    // Gentle idle cloth flex on any previewed wearables
    this.wearables.stepReviewFlex(safeDt);

    const morphs: Record<string, number> = {};
    for (let i = 0; i < this.morphMeshes.length; i++) {
      const entry = this.morphMeshes[i];
      const inf = entry.mesh.morphTargetInfluences;
      if (!inf) continue;
      if (entry.smileIdx >= 0)
        morphs.happy_smile = Math.max(morphs.happy_smile ?? 0, inf[entry.smileIdx] ?? 0);
      if (entry.blinkIdx >= 0)
        morphs.blink_crescent = Math.max(morphs.blink_crescent ?? 0, inf[entry.blinkIdx] ?? 0);
      if (entry.puffIdx >= 0) morphs.puff_cheeks = Math.max(morphs.puff_cheeks ?? 0, inf[entry.puffIdx] ?? 0);
      if (entry.fierceIdx >= 0)
        morphs.brow_fierce = Math.max(morphs.brow_fierce ?? 0, inf[entry.fierceIdx] ?? 0);
      if (entry.drapeIdx >= 0)
        morphs.wing_fold_drape = Math.max(morphs.wing_fold_drape ?? 0, inf[entry.drapeIdx] ?? 0);
    }

    return {
      clipName: activeClip,
      timeSec: activeAction?.time ?? 0,
      durationSec: activeAction?.getClip().duration ?? 0,
      isLoop: LOOPING_CLIPS.has(activeClip as DinoClipName),
      activeWeights: this.clipBlender.getActiveWeights(),
      morphs,
    };
  }
}
