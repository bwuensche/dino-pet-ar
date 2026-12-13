/**
 * Three.js visual renderer for Baby Triceratops Prehistoric Melon Bowling (`BowlingSim`).
 *
 * Architectural invariant (LEARNINGS §1.1):
 * `melonRoot` stays unrotated (world-space position + squash/bloom scale) while inner
 * `melonMesh` carries ONLY rolling quaternion rotation so squash never clips into the floor!
 */

import * as THREE from 'three';
import { BowlingSim, MAX_BOWLING_PINS, type BowlingStepResult } from '../../core/bowlingSim.ts';
import { evaluateBloomScale } from '../../core/nestInteractions.ts';
import type { MelonStimulus } from '../../core/petBrain.ts';
import type { RoomPlayArea } from '../../core/roomGraph.ts';
import { BOWLING_MELON_RADIUS, computeGroundedSphereVisualY } from '../../core/toyPhysics.ts';
import {
  disposeObject3DTree,
  enableCastShadow,
  rollObjectByVelocity,
  type ToyGpuDisposalRegistry,
} from '../toyShaders.ts';
import type { BallBounceCallback } from './fetchBallRenderer.ts';

interface BowlingPinVisual {
  mesh: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
}

export class BowlingRenderer {
  private readonly scene: THREE.Scene;
  private readonly sim = new BowlingSim();
  private readonly melonRoot = new THREE.Group();
  private melonMesh: THREE.Object3D | null = null;
  private readonly pinVisuals: BowlingPinVisual[] = [];

  // Zero-GC scratch math
  private readonly scratchRollAxis = new THREE.Vector3();
  private readonly scratchRollQuat = new THREE.Quaternion();
  private readonly scratchBlockHitPos = new THREE.Vector3();
  private readonly scratchStepResult: BowlingStepResult = {
    melonSupportY: 0,
    melonBounced: false,
    melonBounceIntensity: 0,
    strikeKnockedCount: 0,
    strikePosX: 0,
    strikePosY: 0,
    strikePosZ: 0,
    autoCleared: false,
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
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

  private syncAllPinsImmediate(): void {
    for (let i = 0; i < this.sim.pins.length; i++) {
      const slot = this.sim.pins[i];
      const vis = this.pinVisuals[i];
      vis.mesh.visible = slot.active;
      if (!slot.active) continue;
      vis.mesh.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
      vis.mesh.rotation.set(slot.rot.x, slot.rot.y, slot.rot.z);
      vis.mesh.scale.setScalar(slot.bloomAge < 1 ? 0.01 : 1);
      for (let m = 0; m < vis.materials.length; m++) {
        vis.materials[m].transparent = false;
        vis.materials[m].opacity = 1;
      }
    }
  }

  public holdMelon(worldPos: THREE.Vector3): void {
    this.sim.holdMelon(worldPos.x, worldPos.y, worldPos.z);
    if (this.melonMesh) {
      this.melonRoot.visible = true;
      this.melonRoot.position.copy(worldPos);
    }
  }

  public throwMelon(origin: THREE.Vector3, velocity: THREE.Vector3, area: RoomPlayArea): void {
    const hadStanding = this.sim.hasStandingPins();
    this.sim.throwMelon(origin.x, origin.y, origin.z, velocity.x, velocity.y, velocity.z, area);
    if (this.melonMesh) {
      this.melonRoot.visible = true;
      this.melonRoot.position.copy(origin);
    }
    if (!hadStanding) {
      this.syncAllPinsImmediate();
    }
  }

  public spawnMelonBowlingLane(dinoPos: THREE.Vector3, forwardDir: THREE.Vector3, area: RoomPlayArea): void {
    this.sim.spawnLane(dinoPos.x, dinoPos.z, forwardDir.x, forwardDir.z, area);
    if (this.melonMesh) {
      this.melonRoot.visible = true;
      this.melonRoot.position.set(this.sim.melonPos.x, this.sim.melonPos.y, this.sim.melonPos.z);
      this.melonRoot.scale.setScalar(0.01);
      this.melonMesh.quaternion.identity();
    }
    this.syncAllPinsImmediate();
  }

  public nudgeMelon(dirX: number, dirZ: number): void {
    this.sim.nudgeMelon(dirX, dirZ);
  }

  public clearMelonBowling(): void {
    this.sim.clear();
    this.melonRoot.visible = false;
    for (let i = 0; i < this.pinVisuals.length; i++) {
      this.pinVisuals[i].mesh.visible = false;
    }
  }

  public isMelonActive(): boolean {
    return this.sim.isMelonActive();
  }

  public hasStandingBowlingBlocks(): boolean {
    return this.sim.hasStandingPins();
  }

  public getMelonStimulus(): MelonStimulus | null {
    return this.sim.getMelonStimulus();
  }

  public update(
    dt: number,
    area: RoomPlayArea,
    onBallBounce?: BallBounceCallback,
    onMelonBlockStrike?: (pinsKnocked: number, pos: THREE.Vector3) => void,
  ): void {
    const res = this.sim.step(dt, area, this.scratchStepResult);

    if (res.autoCleared) {
      this.melonRoot.visible = false;
      for (let i = 0; i < this.pinVisuals.length; i++) {
        this.pinVisuals[i].mesh.visible = false;
      }
    }

    if (res.melonBounced) {
      onBallBounce?.(res.melonBounceIntensity);
    }

    if (res.strikeKnockedCount > 0) {
      this.scratchBlockHitPos.set(res.strikePosX, res.strikePosY, res.strikePosZ);
      onMelonBlockStrike?.(res.strikeKnockedCount, this.scratchBlockHitPos);
    }

    // Sync melon transform (unrotated `melonRoot` owns scale/position; inner `melonMesh` rolls!)
    if (this.sim.melonActive && this.melonMesh) {
      if (!this.sim.melonHeldByUser) {
        rollObjectByVelocity(
          this.melonMesh,
          this.sim.melonVel.x,
          this.sim.melonVel.z,
          dt,
          BOWLING_MELON_RADIUS,
          this.scratchRollAxis,
          this.scratchRollQuat,
        );
      }
      const mBloom = evaluateBloomScale(this.sim.melonBloomAge);
      const mSy = Math.max(0.72, 1 - this.sim.melonSquash);
      const mSxz = 1 / Math.sqrt(mSy);
      const melonScaleY = mBloom * mSy;
      this.melonRoot.scale.set(mBloom * mSxz, melonScaleY, mBloom * mSxz);
      this.melonRoot.position.set(
        this.sim.melonPos.x,
        computeGroundedSphereVisualY(
          this.sim.melonPos.y,
          res.melonSupportY,
          BOWLING_MELON_RADIUS,
          melonScaleY,
        ),
        this.sim.melonPos.z,
      );
    }

    // Sync bowling pins
    for (let i = 0; i < this.sim.pins.length; i++) {
      const pin = this.sim.pins[i];
      const vis = this.pinVisuals[i];
      if (!pin.active) {
        if (vis.mesh.visible) vis.mesh.visible = false;
        continue;
      }
      vis.mesh.visible = true;
      if (pin.bloomAge < 1) {
        const s = evaluateBloomScale(pin.bloomAge, pin.bloomDelay);
        vis.mesh.scale.setScalar(Math.max(0.01, s));
      } else {
        vis.mesh.scale.setScalar(1);
      }
      if (pin.knocked) {
        vis.mesh.position.set(pin.pos.x, pin.pos.y, pin.pos.z);
        vis.mesh.rotation.set(pin.rot.x, pin.rot.y, pin.rot.z);
        if (pin.opacity < 1) {
          for (let m = 0; m < vis.materials.length; m++) {
            vis.materials[m].transparent = true;
            vis.materials[m].opacity = pin.opacity;
          }
        }
      }
    }
  }

  public dispose(registry: ToyGpuDisposalRegistry): void {
    this.clearMelonBowling();
    disposeObject3DTree(this.melonRoot, registry, true);
    this.melonMesh = null;
    for (let i = 0; i < this.pinVisuals.length; i++) {
      disposeObject3DTree(this.pinVisuals[i].mesh, registry, true);
      this.pinVisuals[i].materials.length = 0;
    }
  }
}
