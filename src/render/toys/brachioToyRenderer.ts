/**
 * Three.js visual renderer for Baby Brachiosaurus signature toys (`FlowerRingSim`):
 * - Long-Neck Flower Ring-Toss prop (`toy_flower_ring`)
 * - 1-draw-call `InstancedMesh` expanding pastel starlight floor ripples for Stomp Dance
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { FlowerRingSim } from '../../core/sims/flowerRingSim.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { createInstancedStompRippleMaterial, enableCastShadow } from './toyShaders.ts';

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
  private readonly sim: FlowerRingSim;

  // Long-Neck Flower Ring-Toss prop
  private flowerRingMesh: THREE.Object3D | null = null;

  // 1-draw-call InstancedMesh Stomp Dance starlight floor ripples
  private readonly stompRipples: StompRippleSlot[] = [];
  private readonly stompInstanced: THREE.InstancedMesh;
  private readonly stompMat: THREE.ShaderMaterial;
  private readonly stompProgressAttr: THREE.InstancedBufferAttribute;
  private readonly stompDummy = new THREE.Object3D();
  private readonly stompZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private stompClock = 0;

  constructor(scene: THREE.Scene, sim: FlowerRingSim = new FlowerRingSim()) {
    this.scene = scene;
    this.sim = sim;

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

  public hideFlowerRing(): void {
    if (this.flowerRingMesh) this.flowerRingMesh.visible = false;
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

  public sync(dt: number): void {
    // 1. Flower Ring-Toss visual transform, bloom & spin
    if (this.flowerRingMesh) {
      this.flowerRingMesh.visible = this.sim.active;
      if (this.sim.active) {
        this.flowerRingMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.sim.bloomAge)));
        this.flowerRingMesh.position.set(this.sim.pos.x, this.sim.pos.y, this.sim.pos.z);
        this.flowerRingMesh.rotation.y = this.sim.spinYaw;
      }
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
    this.hideFlowerRing();
    for (let i = 0; i < this.stompRipples.length; i++) {
      this.stompRipples[i].active = false;
      this.stompRipples[i].timer = 0;
    }
    disposeObject3DTree(this.flowerRingMesh, { registry, detachFromParent: true });
    this.flowerRingMesh = null;
    disposeObject3DTree(this.stompInstanced, { registry, detachFromParent: true });
  }
}
