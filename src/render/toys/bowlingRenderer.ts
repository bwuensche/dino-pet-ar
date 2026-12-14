/**
 * Three.js visual renderer for Baby Triceratops Prehistoric Melon Bowling (`BowlingSim`).
 *
 * Architectural invariant (LEARNINGS §1.1):
 * `melonRoot` stays unrotated (world-space position + squash/bloom scale) while inner
 * `melonMesh` carries ONLY rolling quaternion rotation so squash never clips into the floor!
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { BowlingSim, MAX_BOWLING_PINS } from '../../core/sims/bowlingSim.ts';
import { BOWLING_MELON_RADIUS, computeGroundedSphereVisualY } from '../../core/sims/toyPhysics.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { enableCastShadow, rollObjectByVelocity } from './toyShaders.ts';

interface BowlingPinVisual {
  mesh: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
}

export class BowlingRenderer {
  private readonly scene: THREE.Scene;
  private readonly sim: BowlingSim;
  private readonly melonRoot = new THREE.Group();
  private melonMesh: THREE.Object3D | null = null;
  private readonly pinVisuals: BowlingPinVisual[] = [];
  private lastLaneNonce = -1;

  // Zero-GC scratch math
  private readonly scratchRollAxis = new THREE.Vector3();
  private readonly scratchRollQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene, sim: BowlingSim = new BowlingSim()) {
    this.scene = scene;
    this.sim = sim;
    this.melonRoot.name = 'bowling_melon_root';
    this.melonRoot.visible = false;

    // Build zero-GC pool of 3 Soft Prehistoric Bowling Blocks (upgraded to sculpted `toy_bowling_pin` on load)
    const blockGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.145, 10);
    const blockColors = [0xe8b96a, 0xd97a54, 0x89c47f];
    for (let i = 0; i < MAX_BOWLING_PINS; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: blockColors[i % blockColors.length],
        roughness: 0.56,
        metalness: 0.04,
        transparent: false,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(blockGeo, mat);
      mesh.name = `bowling_block_${i}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.scene.add(mesh);
      this.pinVisuals.push({ mesh, materials: [mat] });
    }
  }

  public mountPrototypes(melonProto: THREE.Object3D | undefined, pinProto: THREE.Object3D | undefined): void {
    if (melonProto) {
      this.melonMesh = melonProto.clone(true);
    } else {
      this.melonMesh = new THREE.Mesh(
        new THREE.SphereGeometry(BOWLING_MELON_RADIUS, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0x388e4a, roughness: 0.36 }),
      );
    }
    enableCastShadow(this.melonMesh);
    this.melonMesh.position.set(0, 0, 0);
    this.melonMesh.scale.setScalar(1);
    this.melonMesh.visible = true;
    this.melonRoot.clear();
    this.melonRoot.visible = false;
    this.melonRoot.add(this.melonMesh);
    if (!this.melonRoot.parent) {
      this.scene.add(this.melonRoot);
    }

    // Upgrade bowling pins from fallback cylinders to sculpted Cycles-baked `toy_bowling_pin`!
    if (pinProto) {
      let fallbackGeoDisposed = false;
      for (let i = 0; i < this.pinVisuals.length; i++) {
        const vis = this.pinVisuals[i];
        this.scene.remove(vis.mesh);
        if (vis.mesh instanceof THREE.Mesh && !fallbackGeoDisposed) {
          vis.mesh.geometry.dispose();
          fallbackGeoDisposed = true;
        }
        for (let m = 0; m < vis.materials.length; m++) {
          vis.materials[m].dispose();
        }

        const pin = pinProto.clone(true);
        pin.name = `bowling_block_${i}`;
        pin.visible = false;
        const mats: THREE.MeshStandardMaterial[] = [];
        pin.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            const clonedMat = obj.material.clone();
            clonedMat.transparent = false;
            clonedMat.opacity = 1;
            obj.material = clonedMat;
            mats.push(clonedMat);
          } else if (Array.isArray(obj.material)) {
            const arr = obj.material.map((m) => {
              if (m instanceof THREE.MeshStandardMaterial) {
                const cm = m.clone();
                cm.transparent = false;
                cm.opacity = 1;
                mats.push(cm);
                return cm;
              }
              return m;
            });
            obj.material = arr;
          }
        });
        this.scene.add(pin);
        vis.mesh = pin;
        vis.materials = mats;
      }
    }
  }

  public hideAll(): void {
    this.melonRoot.visible = false;
    for (let i = 0; i < this.pinVisuals.length; i++) {
      this.pinVisuals[i].mesh.visible = false;
    }
  }

  public sync(dt: number): void {
    const sim = this.sim;

    if (sim.laneNonce !== this.lastLaneNonce) {
      this.lastLaneNonce = sim.laneNonce;
      if (this.melonMesh) {
        this.melonMesh.quaternion.identity();
      }
    }

    // Sync melon transform (unrotated `melonRoot` owns scale/position; inner `melonMesh` rolls!)
    if (this.melonMesh) {
      this.melonRoot.visible = sim.melonActive;
      if (sim.melonActive) {
        if (!sim.melonHeldByUser) {
          rollObjectByVelocity(
            this.melonMesh,
            sim.melonVel.x,
            sim.melonVel.z,
            dt,
            BOWLING_MELON_RADIUS,
            this.scratchRollAxis,
            this.scratchRollQuat,
          );
        }
        const mBloom = evaluateBloomScale(sim.melonBloomAge);
        const mSy = Math.max(0.72, 1 - sim.melonSquash);
        const mSxz = 1 / Math.sqrt(mSy);
        const melonScaleY = mBloom * mSy;
        this.melonRoot.scale.set(mBloom * mSxz, melonScaleY, mBloom * mSxz);
        this.melonRoot.position.set(
          sim.melonPos.x,
          computeGroundedSphereVisualY(
            sim.melonPos.y,
            sim.lastMelonSupportY,
            BOWLING_MELON_RADIUS,
            melonScaleY,
          ),
          sim.melonPos.z,
        );
      }
    }

    // Sync bowling pins
    for (let i = 0; i < sim.pins.length; i++) {
      const pin = sim.pins[i];
      const vis = this.pinVisuals[i];
      if (!pin.active) {
        if (vis.mesh.visible) vis.mesh.visible = false;
        continue;
      }
      vis.mesh.visible = true;
      vis.mesh.position.set(pin.pos.x, pin.pos.y, pin.pos.z);
      vis.mesh.rotation.set(pin.rot.x, pin.rot.y, pin.rot.z);
      if (pin.bloomAge < 1) {
        const s = evaluateBloomScale(pin.bloomAge, pin.bloomDelay);
        vis.mesh.scale.setScalar(Math.max(0.01, s));
      } else {
        vis.mesh.scale.setScalar(1);
      }
      const needFade = pin.opacity < 1;
      for (let m = 0; m < vis.materials.length; m++) {
        const mat = vis.materials[m];
        if (mat.transparent !== needFade) mat.transparent = needFade;
        if (mat.opacity !== pin.opacity) mat.opacity = pin.opacity;
      }
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideAll();
    disposeObject3DTree(this.melonRoot, { registry, detachFromParent: true });
    this.melonMesh = null;
    for (let i = 0; i < this.pinVisuals.length; i++) {
      disposeObject3DTree(this.pinVisuals[i].mesh, { registry, detachFromParent: true });
      this.pinVisuals[i].materials.length = 0;
    }
  }
}
