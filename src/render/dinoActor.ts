import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BrainSnapshot, DinoClipName, PetZone } from '../core/petBrain.ts';
import { WEARABLE_CATALOG, type WearableId } from '../core/petState.ts';

export interface DinoSockets {
  mouth: THREE.Object3D | null;
  hat: THREE.Object3D | null;
  neck: THREE.Object3D | null;
}

const LOOPING_CLIPS = new Set<DinoClipName>([
  'idle',
  'walk',
  'run',
  'pet_purr',
  'tickle_squirm',
  'stalk_crouch',
  'sleep_loop',
]);

/**
 * Loads and animates public/assets/models/rex_baby.glb.
 * Supports all 12 M1+M2 clips, bone-bound Head/Chin/Belly touch zones for petting & tickling,
 * socket_mouth/hat/neck access, soft contact shadow, and zero-allocation procedural lookAt.
 */
export class DinoActor {
  public readonly root = new THREE.Group();
  public readonly hitTarget: THREE.Mesh;

  private modelRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentClip: DinoClipName | null = null;
  private currentClipNonce = -1;
  private shadowMesh: THREE.Mesh;

  private headBone: THREE.Object3D | null = null;
  private neckBone: THREE.Object3D | null = null;
  private jawBone: THREE.Object3D | null = null;
  private spineBone: THREE.Object3D | null = null;
  private sockets: DinoSockets = { mouth: null, hat: null, neck: null };
  private wearableMeshes = new Map<WearableId, THREE.Object3D>();
  private wearablePrototypes = new Map<WearableId, THREE.Object3D>();

  // Scratch math objects reused every frame (zero GC)
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchHeadWorld = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchZone = new THREE.Vector3();
  private readonly scratchSphere = new THREE.Sphere();
  private readonly neckRestQuat = new THREE.Quaternion();
  private readonly headRestQuat = new THREE.Quaternion();
  private readonly scratchLookQuat = new THREE.Quaternion();
  private readonly scratchLookEuler = new THREE.Euler();
  private hasRestQuats = false;
  private lookYaw = 0;
  private lookPitch = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = 'rex_baby_actor_root';
    this.shadowMesh = this.createContactShadow();
    this.root.add(this.shadowMesh);

    const hitGeo = new THREE.CapsuleGeometry(0.14, 0.24, 6, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitTarget = new THREE.Mesh(hitGeo, hitMat);
    this.hitTarget.position.set(0, 0.21, 0);
    this.hitTarget.name = 'dino_tap_collider';
    this.root.add(this.hitTarget);

    scene.add(this.root);
  }

  private createContactShadow(): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
      grad.addColorStop(0.0, 'rgba(12, 24, 26, 0.42)');
      grad.addColorStop(0.55, 'rgba(12, 24, 26, 0.18)');
      grad.addColorStop(1.0, 'rgba(12, 24, 26, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(0.42, 0.48);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.003, -0.02);
    mesh.name = 'dino_contact_shadow';
    return mesh;
  }

  public async load(url = '/assets/models/rex_baby.glb'): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    this.modelRoot = gltf.scene;
    this.root.add(this.modelRoot);

    this.modelRoot.traverse((obj) => {
      if (obj.name === 'head') this.headBone = obj;
      if (obj.name === 'neck') this.neckBone = obj;
      if (obj.name === 'jaw') this.jawBone = obj;
      if (obj.name === 'spine') this.spineBone = obj;
      if (obj.name === 'socket_mouth') this.sockets.mouth = obj;
      if (obj.name === 'socket_hat') this.sockets.hat = obj;
      if (obj.name === 'socket_neck') this.sockets.neck = obj;
      if (obj instanceof THREE.Mesh) {
        obj.frustumCulled = false;
      }
    });

    // Capture exact rest-pose quaternions BEFORE playing animations so additive lookAt never drifts!
    if (this.neckBone) this.neckRestQuat.copy(this.neckBone.quaternion);
    if (this.headBone) this.headRestQuat.copy(this.headBone.quaternion);
    this.hasRestQuats = true;

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      const isLoop = LOOPING_CLIPS.has(clip.name as DinoClipName);
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      action.clampWhenFinished = !isLoop;
      this.actions.set(clip.name, action);
    }

    this.playClip('idle', 0);
  }

  /**
   * Loads wearables.glb and mounts each accessory onto an upright counter-rotated anchor
   * inside socket_hat or socket_neck so hats & scarves follow every animation cleanly
   * regardless of Blender bone roll.
   */
  public async loadWearables(url = '/assets/models/wearables.glb'): Promise<void> {
    if (!this.modelRoot) return;
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    // Ensure rest pose matrices are current before computing bone inverse quaternions
    this.root.updateMatrixWorld(true);

    const mountSocketAnchor = (bone: THREE.Object3D | null): THREE.Group | null => {
      if (!bone) return null;
      const anchor = new THREE.Group();
      anchor.name = `${bone.name}_upright_anchor`;
      const restQuat = new THREE.Quaternion();
      bone.getWorldQuaternion(restQuat);
      // Remove parent actor root rotation if any, then invert bone's rest rotation
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      anchor.quaternion.copy(restQuat).invert();
      bone.add(anchor);
      return anchor;
    };

    const hatAnchor = mountSocketAnchor(this.sockets.hat);
    const neckAnchor = mountSocketAnchor(this.sockets.neck);

    for (const meta of WEARABLE_CATALOG) {
      const node = gltf.scene.getObjectByName(meta.nodeName);
      if (!node) continue;
      this.wearablePrototypes.set(meta.id, node.clone(true));
      const mounted = node.clone(true);
      mounted.visible = false;
      const parent = meta.slot === 'hat' ? hatAnchor : neckAnchor;
      if (parent) {
        parent.add(mounted);
        this.wearableMeshes.set(meta.id, mounted);
      }
    }
  }

  public applyWearables(equippedHat: string | null, equippedNeck: string | null): void {
    for (const [id, mesh] of this.wearableMeshes.entries()) {
      mesh.visible = id === equippedHat || id === equippedNeck;
    }
  }

  public cloneWearableIcon(id: WearableId): THREE.Object3D | null {
    const proto = this.wearablePrototypes.get(id);
    return proto ? proto.clone(true) : null;
  }

  public getSockets(): DinoSockets {
    return this.sockets;
  }

  public getMouthWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.sockets.mouth) {
      this.sockets.mouth.getWorldPosition(out);
      return out;
    }
    return out.set(this.root.position.x, this.root.position.y + 0.28 * this.root.scale.y, this.root.position.z);
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.headBone) {
      this.headBone.getWorldPosition(out);
      return out;
    }
    return out.set(this.root.position.x, this.root.position.y + 0.32 * this.root.scale.y, this.root.position.z);
  }

  public getForwardDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y)).normalize();
  }

  /**
   * Tests a bare hand or controller point against bone-bound Head, Chin, and Belly spheres.
   */
  public hitTestPointZone(worldPoint: THREE.Vector3): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;

    // 1. Head pat zone (top/snout)
    if (this.headBone) {
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.03 * scale;
      if (worldPoint.distanceTo(this.scratchZone) < 0.14 * scale) {
        return 'head';
      }
    }

    // 2. Chin rub zone
    if (this.jawBone) {
      this.jawBone.getWorldPosition(this.scratchZone);
      if (worldPoint.distanceTo(this.scratchZone) < 0.10 * scale) {
        return 'chin';
      }
    }

    // 3. Belly tickle zone
    if (this.spineBone) {
      this.spineBone.getWorldPosition(this.scratchZone);
      if (worldPoint.distanceTo(this.scratchZone) < 0.14 * scale) {
        return 'belly';
      }
    }

    return null;
  }

  /**
   * Desktop raycast check against Head/Chin/Belly spheres so desktop users can both pet head & tickle belly!
   */
  public raycastPetZone(ray: THREE.Ray): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;

    if (this.headBone) {
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.03 * scale;
      this.scratchSphere.set(this.scratchZone, 0.125 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'head';
    }
    if (this.spineBone) {
      this.spineBone.getWorldPosition(this.scratchZone);
      this.scratchSphere.set(this.scratchZone, 0.125 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'belly';
    }
    return null;
  }

  public playClip(name: DinoClipName, fadeSec = 0.18, clipNonce = -1): void {
    if (!this.mixer) return;
    // Never restart an already-playing clip on subsequent frames unless its one-shot nonce explicitly bumped!
    if (this.currentClip === name && (LOOPING_CLIPS.has(name) || this.currentClipNonce === clipNonce)) {
      return;
    }

    const next = this.actions.get(name);
    if (!next) return;

    const prev = this.currentClip ? this.actions.get(this.currentClip) : null;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prev && prev !== next && fadeSec > 0) {
      prev.crossFadeTo(next, fadeSec, false);
    } else if (prev && prev !== next) {
      prev.stop();
    }
    this.currentClip = name;
    this.currentClipNonce = clipNonce;
  }

  public update(dt: number, snapshot: BrainSnapshot, playerHeadWorld: THREE.Vector3): void {
    const isVisible = snapshot.state !== 'EGG_IDLE';
    this.root.visible = isVisible;
    if (!isVisible) return;

    this.root.position.set(snapshot.x, snapshot.y, snapshot.z);
    this.root.rotation.set(0, snapshot.yaw, 0);
    this.root.scale.setScalar(snapshot.scale);

    const airborne =
      snapshot.state === 'HAPPY_HOP' ||
      snapshot.state === 'EGG_HATCHING' ||
      snapshot.state === 'FIREFLY_POUNCE' ||
      snapshot.state === 'HOP_UP' ||
      snapshot.state === 'HOP_DOWN';
    const airFactor = Math.max(0.45, 1.0 - snapshot.airborneHeight * 0.9);
    const shadowScale = airborne ? Math.min(0.86, airFactor) : snapshot.state === 'SLEEPING' ? 1.15 : 1.0;
    this.shadowMesh.scale.setScalar(shadowScale);
    const shadowMat = this.shadowMesh.material as THREE.MeshBasicMaterial;
    shadowMat.opacity = airborne ? Math.max(0.28, airFactor) : 1.0;

    this.playClip(snapshot.clip, snapshot.clip === 'hatch_pop' ? 0.0 : 0.16, snapshot.clipNonce);

    // Reset neck/head to rest pose BEFORE AnimationMixer updates so unkeyframed bones never accumulate drift!
    if (this.hasRestQuats) {
      if (this.neckBone) this.neckBone.quaternion.copy(this.neckRestQuat);
      if (this.headBone) this.headBone.quaternion.copy(this.headRestQuat);
    }

    if (this.mixer) {
      this.mixer.update(dt);
    }

    // Additive procedural head/neck lookAt (tracks treats, ball, firefly, or player's eyes!)
    if (this.headBone) {
      let targetYaw = 0;
      let targetPitch = 0;
      const hasWorldFocus = snapshot.lookAtWorldPoint !== null;
      const shouldLook =
        (hasWorldFocus || snapshot.lookAtPlayer) &&
        snapshot.state !== 'SNEEZING' &&
        snapshot.state !== 'SLEEPING' &&
        snapshot.state !== 'TRICK';

      if (shouldLook) {
        this.headBone.getWorldPosition(this.scratchHeadWorld);
        if (snapshot.lookAtWorldPoint) {
          this.scratchTarget.set(
            snapshot.lookAtWorldPoint.x,
            snapshot.lookAtWorldPoint.y,
            snapshot.lookAtWorldPoint.z,
          );
        } else {
          this.scratchTarget.copy(playerHeadWorld);
        }

        this.scratchDir.subVectors(this.scratchTarget, this.scratchHeadWorld);
        const horizDist = Math.hypot(this.scratchDir.x, this.scratchDir.z);

        if (horizDist > 0.08) {
          const worldYaw = Math.atan2(this.scratchDir.x, this.scratchDir.z);
          let relYaw = worldYaw - snapshot.yaw;
          while (relYaw > Math.PI) relYaw -= Math.PI * 2;
          while (relYaw < -Math.PI) relYaw += Math.PI * 2;

          const relPitch = Math.atan2(this.scratchDir.y, horizDist);
          targetYaw = Math.max(-0.55, Math.min(0.55, relYaw));
          targetPitch = Math.max(-0.22, Math.min(0.32, relPitch));
        }
      }

      const blend = 1 - Math.exp(-dt * 7.0);
      this.lookYaw += (targetYaw - this.lookYaw) * blend;
      this.lookPitch += (targetPitch - this.lookPitch) * blend;

      // Apply clean bounded additive quaternion relative to current clip pose
      this.scratchLookEuler.set(-this.lookPitch * 0.65, this.lookYaw * 0.65, 0, 'YXZ');
      this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
      this.headBone.quaternion.multiply(this.scratchLookQuat);

      if (this.neckBone) {
        this.scratchLookEuler.set(-this.lookPitch * 0.35, this.lookYaw * 0.35, 0, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neckBone.quaternion.multiply(this.scratchLookQuat);
      }
    }
  }
}
