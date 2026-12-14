/**
 * Three.js renderer for Baby Brachiosaurus signature toys:
 * - Long-Neck Flower Ring-Toss prop (`toy_flower_ring`)
 * - 1-draw-call `InstancedMesh` expanding pastel starlight floor ripples for Stomp Dance
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type { FlowerRingStimulus } from '../../core/brain/petBrain.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import { resolveToyRoomCollision, type ToyBounceResult } from '../../core/sims/toyPhysics.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { createInstancedStompRippleMaterial, enableCastShadow } from './toyShaders.ts';

const MAX_INDOOR_THROW_SPEED = 4.4;
const FISH_GRAVITY = -4.0;
const MAX_STOMP_RIPPLES = 4;

interface StompRippleSlot {
  active: boolean;
  timer: number;
  x: number;
  y: number;
  z: number;
}

export class BrachioToyRenderer {
  private readonly scene: THREE.Scene;

  // Long-Neck Flower Ring-Toss prop
  private flowerRingMesh: THREE.Object3D | null = null;
  private flowerRingActive = false;
  private flowerRingHeld = false;
  private flowerRingId = 0;
  private nextFlowerRingId = 1;
  private readonly flowerRingPos = new THREE.Vector3();
  private readonly flowerRingVel = new THREE.Vector3();
  private flowerRingAge = 0;
  private flowerRingBloomAge = 1;
  private readonly scratchRingLaunchVel = new THREE.Vector3();
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };
  private readonly scratchFlowerRingStim: FlowerRingStimulus = {
    id: 0,
    active: true,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };

  // 1-draw-call InstancedMesh Stomp Dance starlight floor ripples
  private readonly stompRipples: StompRippleSlot[] = [];
  private readonly stompInstanced: THREE.InstancedMesh;
  private readonly stompMat: THREE.ShaderMaterial;
  private readonly stompProgressAttr: THREE.InstancedBufferAttribute;
  private readonly stompDummy = new THREE.Object3D();
  private readonly stompZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private stompClock = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const stompGeo = new THREE.PlaneGeometry(0.32, 0.32);
    stompGeo.rotateX(-Math.PI * 0.5);
    const progArr = new Float32Array(MAX_STOMP_RIPPLES);
    this.stompProgressAttr = new THREE.InstancedBufferAttribute(progArr, 1);
    this.stompProgressAttr.setUsage(THREE.DynamicDrawUsage);
    stompGeo.setAttribute('aProgress', this.stompProgressAttr);
    this.stompMat = createInstancedStompRippleMaterial();
    this.stompInstanced = new THREE.InstancedMesh(stompGeo, this.stompMat, MAX_STOMP_RIPPLES);
    this.stompInstanced.name = 'stomp_ripples_instanced';
    this.stompInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stompInstanced.frustumCulled = false;
    this.stompInstanced.visible = false;

    const rippleColors = [0x7db3ff, 0xa78bfa, 0xfde047, 0xf472b6];
    const tmpColor = new THREE.Color();
    for (let i = 0; i < MAX_STOMP_RIPPLES; i++) {
      this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
      tmpColor.setHex(rippleColors[i % rippleColors.length]);
      this.stompInstanced.setColorAt(i, tmpColor);
      this.stompRipples.push({ active: false, timer: 0, x: 0, y: 0, z: 0 });
    }
    this.stompInstanced.instanceMatrix.needsUpdate = true;
    if (this.stompInstanced.instanceColor) {
      this.stompInstanced.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.stompInstanced);
  }

  public mountPrototype(ringProto: THREE.Object3D | undefined): void {
    if (ringProto) {
      this.flowerRingMesh = ringProto.clone(true);
    } else {
      this.flowerRingMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.072, 0.012, 10, 28),
        new THREE.MeshStandardMaterial({
          color: 0xff8ec4,
          emissive: 0xff66ae,
          emissiveIntensity: 0.35,
          roughness: 0.32,
        }),
      );
      this.flowerRingMesh.rotation.x = Math.PI * 0.5;
    }
    enableCastShadow(this.flowerRingMesh);
    this.flowerRingMesh.visible = false;
    this.scene.add(this.flowerRingMesh);
  }

  public holdFlowerRing(pos: THREE.Vector3): void {
    this.flowerRingId = this.nextFlowerRingId++;
    this.flowerRingActive = true;
    this.flowerRingHeld = true;
    this.flowerRingAge = 0;
    this.flowerRingBloomAge = 0;
    this.flowerRingPos.copy(pos);
    this.flowerRingVel.set(0, 0, 0);
    if (this.flowerRingMesh) {
      this.flowerRingMesh.visible = true;
      this.flowerRingMesh.position.copy(pos);
    }
  }

  public releaseFlowerRing(pos: THREE.Vector3, velocity: THREE.Vector3): void {
    this.flowerRingId = this.nextFlowerRingId++;
    this.flowerRingActive = true;
    this.flowerRingHeld = false;
    this.flowerRingAge = 0;
    if (this.flowerRingBloomAge >= 1) this.flowerRingBloomAge = 0.25;
    this.flowerRingPos.copy(pos);
    this.flowerRingVel.copy(velocity);
    if (this.flowerRingVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.flowerRingVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.flowerRingMesh) {
      this.flowerRingMesh.visible = true;
      this.flowerRingMesh.position.copy(pos);
    }
  }

  public tossFlowerRingToward(
    origin: THREE.Vector3,
    targetX: number,
    targetY: number,
    targetZ: number,
  ): void {
    const flightTime = 0.72;
    const vx = Math.max(-2.6, Math.min(2.6, (targetX - origin.x) / flightTime));
    const vz = Math.max(-2.6, Math.min(2.6, (targetZ - origin.z) / flightTime));
    const vy = Math.max(
      1.6,
      Math.min(3.4, (targetY - origin.y - 0.5 * FISH_GRAVITY * flightTime * flightTime) / flightTime),
    );
    this.scratchRingLaunchVel.set(vx, vy, vz);
    this.releaseFlowerRing(origin, this.scratchRingLaunchVel);
  }

  public clearFlowerRing(): void {
    this.flowerRingActive = false;
    this.flowerRingHeld = false;
    if (this.flowerRingMesh) this.flowerRingMesh.visible = false;
  }

  public getFlowerRingStimulus(): FlowerRingStimulus | null {
    if (!this.flowerRingActive) return null;
    this.scratchFlowerRingStim.id = this.flowerRingId;
    this.scratchFlowerRingStim.active = true;
    this.scratchFlowerRingStim.heldByUser = this.flowerRingHeld;
    this.scratchFlowerRingStim.x = this.flowerRingPos.x;
    this.scratchFlowerRingStim.y = this.flowerRingPos.y;
    this.scratchFlowerRingStim.z = this.flowerRingPos.z;
    return this.scratchFlowerRingStim;
  }

  public spawnStompRipple(x: number, floorY: number, z: number): void {
    let slot = this.stompRipples[0];
    for (let i = 0; i < this.stompRipples.length; i++) {
      if (!this.stompRipples[i].active) {
        slot = this.stompRipples[i];
        break;
      }
    }
    slot.active = true;
    slot.timer = 0.88;
    slot.x = x;
    slot.y = floorY + 0.012;
    slot.z = z;
  }

  public update(dt: number, area: RoomPlayArea): void {
    // 1. Flower Ring-Toss flight, bloom & spin
    if (this.flowerRingActive && this.flowerRingMesh) {
      if (this.flowerRingBloomAge < 1) {
        this.flowerRingBloomAge = Math.min(1, this.flowerRingBloomAge + dt / 0.3);
      }
      this.flowerRingMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.flowerRingBloomAge)));
      if (!this.flowerRingHeld) {
        this.flowerRingAge += dt;
        this.flowerRingVel.y += FISH_GRAVITY * dt;
        this.flowerRingPos.addScaledVector(this.flowerRingVel, dt);
        const floorStopY = area.floorY + 0.025;
        if (this.flowerRingPos.y <= floorStopY) {
          this.flowerRingPos.y = floorStopY;
          this.flowerRingVel.y = Math.abs(this.flowerRingVel.y) * 0.28;
          this.flowerRingVel.x *= 0.68;
          this.flowerRingVel.z *= 0.68;
          if (Math.abs(this.flowerRingVel.y) < 0.14) this.flowerRingVel.y = 0;
        }
        resolveToyRoomCollision(
          this.flowerRingPos,
          this.flowerRingVel,
          area,
          0.075,
          0.55,
          dt,
          this.scratchBounce,
        );
        this.flowerRingMesh.rotation.y += dt * 4.2;
        if (this.flowerRingAge > 11.0) {
          this.clearFlowerRing();
        }
      }
      this.flowerRingMesh.position.copy(this.flowerRingPos);
    }

    // 2. 1-Draw-Call Instanced Stomp Dance starlight floor ripples
    this.stompClock += dt;
    this.stompMat.uniforms.uTime.value = this.stompClock;
    let anyStomp = false;
    for (let i = 0; i < this.stompRipples.length; i++) {
      const r = this.stompRipples[i];
      if (!r.active) {
        this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
        this.stompProgressAttr.setX(i, 1);
        continue;
      }
      r.timer -= dt;
      if (r.timer <= 0) {
        r.active = false;
        this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
        this.stompProgressAttr.setX(i, 1);
        continue;
      }
      anyStomp = true;
      const u = 1 - r.timer / 0.88;
      const scale = 0.65 + u * 4.4;
      this.stompDummy.position.set(r.x, r.y, r.z);
      this.stompDummy.rotation.set(0, i * 0.78, 0);
      this.stompDummy.scale.set(scale, 1, scale);
      this.stompDummy.updateMatrix();
      this.stompInstanced.setMatrixAt(i, this.stompDummy.matrix);
      this.stompProgressAttr.setX(i, u);
    }
    this.stompInstanced.visible = anyStomp;
    if (anyStomp) {
      this.stompInstanced.instanceMatrix.needsUpdate = true;
      this.stompProgressAttr.needsUpdate = true;
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.clearFlowerRing();
    for (let i = 0; i < this.stompRipples.length; i++) {
      this.stompRipples[i].active = false;
      this.stompRipples[i].timer = 0;
    }
    disposeObject3DTree(this.flowerRingMesh, { registry, detachFromParent: true });
    this.flowerRingMesh = null;
    disposeObject3DTree(this.stompInstanced, { registry, detachFromParent: true });
  }
}
