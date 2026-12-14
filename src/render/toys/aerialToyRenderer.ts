/**
 * Three.js renderer for aerial & floating interactive toys:
 * - Floating Prehistoric Firefly (independent fluttering fairy wings <= 1.35 Hz + soft PointLight)
 * - Rising Thermal Updraft Wind-Ribbon Column (1-draw-call gossamer shader)
 * - 3-Slot Floating Sky Hoops (Fresnel shimmer shader + pass-burst fade)
 * - Glinting Prehistoric Amber Treasure Stone (talon-fetch + iridescence + soft PointLight)
 *
 * Near-ground PointLights strictly maintain `decay = 1.0` and `intensity <= 0.34` (LEARNINGS §1.5).
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type {
  FireflyStimulus,
  HoopStimulus,
  ThermalStimulus,
  TreasureStimulus,
} from '../../core/brain/petBrain.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import { resolveToyRoomCollision, type ToyBounceResult } from '../../core/sims/toyPhysics.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import {
  applyIridescenceToObject,
  createSkyHoopShaderMaterial,
  createThermalWindRibbonMaterial,
  enableCastShadow,
} from './toyShaders.ts';

const MAX_INDOOR_THROW_SPEED = 4.4;
const GRAVITY = -7.8;
const THERMAL_DURATION_SEC = 8.5;
const MAX_SKY_HOOPS = 3;
const SKY_HOOP_RADIUS = 0.34;

interface SkyHoopSlot {
  id: number;
  active: boolean;
  passed: boolean;
  passFade: number;
  bloomAge: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
}

export interface AerialToyCallbacks {
  onFireflyTrail?: (pos: THREE.Vector3) => void;
  onThermalMote?: (pos: THREE.Vector3) => void;
  onAmberGlint?: (pos: THREE.Vector3) => void;
}

export class AerialToyRenderer {
  private readonly scene: THREE.Scene;

  // Floating Prehistoric Firefly
  private fireflyMesh: THREE.Object3D | null = null;
  private fireflyWingL: THREE.Object3D | null = null;
  private fireflyWingR: THREE.Object3D | null = null;
  private readonly fireflyLight: THREE.PointLight;
  private fireflyActive = false;
  private readonly fireflyPos = new THREE.Vector3();
  private readonly fireflyTarget = new THREE.Vector3();
  private fireflyClock = 0;
  private fireflyBloomAge = 1;
  private trailTimer = 0;

  // Rising Thermal Updraft Column
  private readonly thermalGroup = new THREE.Group();
  private readonly thermalColumnMesh: THREE.Mesh;
  private readonly thermalColumnMat: THREE.ShaderMaterial;
  private thermalActive = false;
  private thermalTimer = 0;
  private thermalClock = 0;
  private thermalMoteTimer = 0;
  private thermalX = 0;
  private thermalZ = 0;
  private thermalBaseY = 0;
  private thermalTopY = 2.0;
  private readonly thermalRadius = 0.56;
  private readonly scratchThermalPos = new THREE.Vector3();

  // Floating Sky Hoops (zero-GC 3-slot pool)
  private readonly skyHoops: SkyHoopSlot[] = [];
  private nextHoopId = 1;
  private hoopClock = 0;
  private readonly hoopStimBuf: HoopStimulus[] = [];
  private readonly hoopStimPool: HoopStimulus[] = Array.from({ length: MAX_SKY_HOOPS }, () => ({
    id: 0,
    x: 0,
    y: 0,
    z: 0,
    nx: 0,
    ny: 0,
    nz: 1,
    radius: SKY_HOOP_RADIUS,
    passed: false,
  }));

  // Glinting Prehistoric Amber Treasure Stone (talon-fetch!)
  private amberMesh: THREE.Object3D | null = null;
  private readonly amberLight: THREE.PointLight;
  private amberActive = false;
  private amberFetchable = false;
  private amberCarriedByTalons = false;
  private amberHeldByUser = false;
  private readonly amberPos = new THREE.Vector3();
  private readonly amberVel = new THREE.Vector3();
  private amberGlintTimer = 0;
  private amberBloomAge = 1;

  // Zero-GC reusable stimulus & bounce scratches
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };
  private readonly scratchFireflyStim: FireflyStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchThermalStim: ThermalStimulus = {
    active: true,
    x: 0,
    z: 0,
    baseY: 0,
    topY: 0,
    radius: 0.56,
  };
  private readonly scratchTreasureStim: TreasureStimulus = {
    active: true,
    carriedByTalons: false,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Gentle decay = 1.0 prevents extreme 1/d^2 near-field pure-white wing blowout when a dino walks past!
    this.fireflyLight = new THREE.PointLight(0xffe478, 0.34, 1.35, 1.0);
    this.fireflyLight.visible = false;
    this.scene.add(this.fireflyLight);

    this.amberLight = new THREE.PointLight(0xffbf47, 0.3, 1.2, 1.0);
    this.amberLight.visible = false;
    this.scene.add(this.amberLight);

    // 3 glowing Floating Sky Hoops (1 Fresnel shimmer shader mesh per hoop!)
    const hoopGeo = new THREE.TorusGeometry(SKY_HOOP_RADIUS, 0.02, 14, 48);
    for (let i = 0; i < MAX_SKY_HOOPS; i++) {
      const group = new THREE.Group();
      group.name = `sky_hoop_${i}`;
      group.visible = false;
      const ringMat = createSkyHoopShaderMaterial();
      const ringMesh = new THREE.Mesh(hoopGeo, ringMat);
      group.add(ringMesh);
      this.scene.add(group);
      this.skyHoops.push({
        id: 0,
        active: false,
        passed: false,
        passFade: 0,
        bloomAge: 1,
        x: 0,
        y: 1.2,
        z: 0,
        nx: 0,
        ny: 0,
        nz: 1,
        group,
        ringMesh,
        ringMat,
      });
    }

    // 1-draw-call swirling gossamer Thermal Updraft wind-ribbon column!
    this.thermalGroup.name = 'thermal_updraft_column';
    this.thermalGroup.visible = false;
    const thermalGeo = new THREE.CylinderGeometry(
      this.thermalRadius * 1.08,
      this.thermalRadius * 0.76,
      1.0,
      32,
      14,
      true,
    );
    thermalGeo.translate(0, 0.5, 0);
    this.thermalColumnMat = createThermalWindRibbonMaterial();
    this.thermalColumnMesh = new THREE.Mesh(thermalGeo, this.thermalColumnMat);
    this.thermalColumnMesh.name = 'thermal_updraft_ribbon';
    this.thermalGroup.add(this.thermalColumnMesh);
    this.scene.add(this.thermalGroup);
  }

  public mountPrototypes(flyProto: THREE.Object3D | undefined, amberProto: THREE.Object3D | undefined): void {
    if (flyProto) {
      this.fireflyMesh = flyProto.clone(true);
      this.fireflyWingL = this.fireflyMesh.getObjectByName('firefly_wing_L') ?? null;
      this.fireflyWingR = this.fireflyMesh.getObjectByName('firefly_wing_R') ?? null;
      this.fireflyMesh.visible = false;
      this.scene.add(this.fireflyMesh);
    }

    if (amberProto) {
      this.amberMesh = amberProto.clone(true);
      applyIridescenceToObject(this.amberMesh, 0.55, 1.48, 200, 460);
    } else {
      this.amberMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032, 0),
        new THREE.MeshStandardMaterial({
          color: 0xf5a623,
          emissive: 0xe88b14,
          emissiveIntensity: 0.6,
          roughness: 0.14,
          metalness: 0.25,
        }),
      );
    }
    enableCastShadow(this.amberMesh);
    this.amberMesh.visible = false;
    this.scene.add(this.amberMesh);
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initialPos?: THREE.Vector3): void {
    if (active && !this.fireflyActive) {
      this.fireflyBloomAge = 0;
    }
    this.fireflyActive = active;
    if (this.fireflyMesh) this.fireflyMesh.visible = active;
    this.fireflyLight.visible = active;
    if (active && initialPos) {
      this.fireflyPos.copy(initialPos);
      this.fireflyTarget.copy(initialPos);
    }
  }

  public setFireflyTarget(worldPos: THREE.Vector3): void {
    if (!this.fireflyActive) return;
    this.fireflyTarget.copy(worldPos);
  }

  public nudgeFireflyPlayfully(area: RoomPlayArea): void {
    if (!this.fireflyActive) return;
    const angle = Math.random() * Math.PI * 2;
    const nx = Math.max(
      area.centerX - area.halfWidth + 0.35,
      Math.min(area.centerX + area.halfWidth - 0.35, this.fireflyTarget.x + Math.cos(angle) * 0.7),
    );
    const nz = Math.max(
      area.centerZ - area.halfDepth + 0.35,
      Math.min(area.centerZ + area.halfDepth - 0.35, this.fireflyTarget.z + Math.sin(angle) * 0.7),
    );
    this.fireflyTarget.set(nx, area.floorY + 0.16, nz);
  }

  public isFireflyActive(): boolean {
    return this.fireflyActive;
  }

  public getFireflyStimulus(): FireflyStimulus | null {
    if (!this.fireflyActive) return null;
    this.scratchFireflyStim.active = true;
    this.scratchFireflyStim.x = this.fireflyPos.x;
    this.scratchFireflyStim.y = this.fireflyPos.y;
    this.scratchFireflyStim.z = this.fireflyPos.z;
    return this.scratchFireflyStim;
  }

  public getFireflyPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.fireflyPos);
  }

  // ---- Bare-Hand Swirling Thermal Updraft Column ----
  public spawnThermal(x: number, z: number, floorY: number): void {
    this.thermalActive = true;
    this.thermalTimer = THERMAL_DURATION_SEC;
    this.thermalClock = 0;
    this.thermalMoteTimer = 0;
    this.thermalX = x;
    this.thermalZ = z;
    this.thermalBaseY = floorY + 0.08;
    this.thermalTopY = floorY + 2.02;
    this.thermalGroup.position.set(x, floorY, z);
    this.thermalGroup.visible = true;
  }

  public clearThermal(): void {
    this.thermalActive = false;
    this.thermalTimer = 0;
    this.thermalGroup.visible = false;
  }

  public isThermalActive(): boolean {
    return this.thermalActive;
  }

  public getThermalStimulus(): ThermalStimulus | null {
    if (!this.thermalActive) return null;
    this.scratchThermalStim.active = true;
    this.scratchThermalStim.x = this.thermalX;
    this.scratchThermalStim.z = this.thermalZ;
    this.scratchThermalStim.baseY = this.thermalBaseY;
    this.scratchThermalStim.topY = this.thermalTopY;
    this.scratchThermalStim.radius = this.thermalRadius;
    return this.scratchThermalStim;
  }

  // ---- Floating Sky Hoops ----
  public spawnHoop(x: number, y: number, z: number, facingYaw: number): number {
    let slot: SkyHoopSlot | null = null;
    for (let i = 0; i < this.skyHoops.length; i++) {
      if (!this.skyHoops[i].active) {
        slot = this.skyHoops[i];
        break;
      }
    }
    if (!slot) {
      for (let i = 0; i < this.skyHoops.length; i++) {
        if (this.skyHoops[i].passed) {
          slot = this.skyHoops[i];
          break;
        }
      }
    }
    if (!slot) slot = this.skyHoops[0];

    slot.id = this.nextHoopId++;
    slot.active = true;
    slot.passed = false;
    slot.passFade = 0;
    slot.bloomAge = 0;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.nx = Math.sin(facingYaw);
    slot.ny = 0;
    slot.nz = Math.cos(facingYaw);
    slot.group.position.set(x, y, z);
    slot.group.rotation.set(0, facingYaw, 0);
    slot.group.scale.setScalar(0.01);
    slot.group.visible = true;
    slot.ringMat.uniforms.uPassBlend.value = 0;
    slot.ringMat.uniforms.uOpacity.value = 0.95;
    return slot.id;
  }

  public spawnHoopCourse(floorY: number): void {
    this.clearHoops();
    this.spawnHoop(-0.92, floorY + 1.12, -0.3, 0.52);
    this.spawnHoop(0.02, floorY + 1.38, -0.78, 0.04);
    this.spawnHoop(0.92, floorY + 1.1, -0.22, -0.58);
  }

  public markHoopPassed(id: number): void {
    for (let i = 0; i < this.skyHoops.length; i++) {
      const slot = this.skyHoops[i];
      if (slot.active && slot.id === id) {
        if (slot.passed) return;
        slot.passed = true;
        slot.passFade = 0;
        slot.ringMat.uniforms.uPassBlend.value = 1;
        return;
      }
    }
  }

  public clearHoops(): void {
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      s.active = false;
      s.passed = false;
      s.passFade = 0;
      s.group.visible = false;
    }
  }

  public hasActiveHoops(): boolean {
    for (let i = 0; i < this.skyHoops.length; i++) {
      if (this.skyHoops[i].active && !this.skyHoops[i].passed) return true;
    }
    return false;
  }

  public getHoopStimuli(): HoopStimulus[] {
    this.hoopStimBuf.length = 0;
    let count = 0;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      const out = this.hoopStimPool[count++];
      out.id = s.id;
      out.x = s.x;
      out.y = s.y;
      out.z = s.z;
      out.nx = s.nx;
      out.ny = s.ny;
      out.nz = s.nz;
      out.radius = SKY_HOOP_RADIUS;
      out.passed = s.passed;
      this.hoopStimBuf.push(out);
    }
    return this.hoopStimBuf;
  }

  // ---- Glinting Prehistoric Amber Treasure Stone ----
  public holdTreasure(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.amberActive;
    if (!wasActive) this.amberBloomAge = 0;
    this.amberActive = true;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = true;
    if (wasActive && dt > 0 && this.amberPos.distanceTo(worldPos) > 0.025) {
      this.amberPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.amberPos.copy(worldPos);
    }
    this.amberVel.set(0, 0, 0);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public throwTreasure(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.amberActive = true;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.copy(origin);
    this.amberVel.copy(velocity);
    if (this.amberVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.amberVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public spawnTreasureInRoom(x: number, floorY: number, z: number): void {
    this.amberActive = true;
    this.amberBloomAge = 0;
    this.amberFetchable = true;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    this.amberPos.set(x, floorY + 0.55, z);
    this.amberVel.set((Math.random() - 0.5) * 0.4, 0.95, (Math.random() - 0.5) * 0.4);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = true;
    this.amberLight.position.copy(this.amberPos);
  }

  public setTreasureCarriedByTalons(carried: boolean): void {
    this.amberCarriedByTalons = carried;
    if (carried) {
      this.amberHeldByUser = false;
      this.amberVel.set(0, 0, 0);
    }
  }

  public deliverTreasureAt(x: number, y: number, z: number, toHand: boolean): void {
    this.amberCarriedByTalons = false;
    this.amberFetchable = false; // Delivered gift rests gleaming in your palm or nest until thrown again!
    this.amberActive = true;
    this.amberPos.set(x, y, z);
    this.amberVel.set(0, toHand ? 0.15 : 0.32, 0);
    if (this.amberMesh) {
      this.amberMesh.visible = true;
      this.amberMesh.position.copy(this.amberPos);
    }
    this.amberLight.visible = false;
  }

  public hideTreasure(): void {
    this.amberActive = false;
    this.amberFetchable = false;
    this.amberCarriedByTalons = false;
    this.amberHeldByUser = false;
    if (this.amberMesh) this.amberMesh.visible = false;
    this.amberLight.visible = false;
  }

  public isTreasureGrabbable(): boolean {
    return this.amberActive && !this.amberCarriedByTalons && !this.amberHeldByUser;
  }

  public hitTestTreasurePoint(worldPoint: THREE.Vector3, radius = 0.2): boolean {
    return this.isTreasureGrabbable() && worldPoint.distanceTo(this.amberPos) <= radius;
  }

  public getTreasurePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.amberPos);
  }

  public getTreasureStimulus(): TreasureStimulus | null {
    if (!this.amberActive || this.amberHeldByUser || (!this.amberFetchable && !this.amberCarriedByTalons)) {
      return null;
    }
    this.scratchTreasureStim.active = this.amberActive;
    this.scratchTreasureStim.carriedByTalons = this.amberCarriedByTalons;
    this.scratchTreasureStim.heldByUser = this.amberHeldByUser;
    this.scratchTreasureStim.x = this.amberPos.x;
    this.scratchTreasureStim.y = this.amberPos.y;
    this.scratchTreasureStim.z = this.amberPos.z;
    return this.scratchTreasureStim;
  }

  public update(
    dt: number,
    area: RoomPlayArea,
    dinoTalonWorld: THREE.Vector3 | undefined,
    callbacks: AerialToyCallbacks,
  ): void {
    // 1. Floating Firefly
    if (this.fireflyActive && this.fireflyMesh) {
      this.fireflyClock += dt;
      if (this.fireflyBloomAge < 1) {
        this.fireflyBloomAge = Math.min(1, this.fireflyBloomAge + dt / 0.32);
      }
      this.fireflyMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.fireflyBloomAge)));
      const follow = 1 - Math.exp(-dt * 6.5);
      this.fireflyPos.lerp(this.fireflyTarget, follow);
      const bobY = Math.sin(this.fireflyClock * 5.2) * 0.022;
      const swayX = Math.cos(this.fireflyClock * 3.8) * 0.016;
      this.fireflyMesh.position.set(this.fireflyPos.x + swayX, this.fireflyPos.y + bobY, this.fireflyPos.z);
      this.fireflyMesh.rotation.y += dt * 2.4;
      // Keep rhythmic roll strictly <= 1.2 Hz (well below 3–60 Hz photosensitive hazard band)
      this.fireflyMesh.rotation.z = Math.sin(this.fireflyClock * 6.2) * 0.1;
      // Independent sculpted fairy-wing flutter (calm <= 1.35 Hz oscillation!)
      if (this.fireflyWingL && this.fireflyWingR) {
        const wingAngle = Math.sin(this.fireflyClock * 8.4) * 0.42;
        this.fireflyWingL.rotation.z = wingAngle;
        this.fireflyWingR.rotation.z = -wingAngle;
      }
      this.fireflyLight.position.copy(this.fireflyMesh.position);

      this.trailTimer += dt;
      if (this.trailTimer >= 0.09) {
        this.trailTimer = 0;
        callbacks.onFireflyTrail?.(this.fireflyMesh.position);
      }
    }

    // 2. Swirling Gossamer Thermal Updraft Wind-Ribbon Column
    if (this.thermalActive) {
      this.thermalTimer -= dt;
      this.thermalClock += dt;
      if (this.thermalTimer <= 0) {
        this.clearThermal();
      } else {
        const lifeFade = Math.min(1, this.thermalTimer / 1.1) * Math.min(1, this.thermalClock / 0.35);
        const spanH = Math.max(0.6, this.thermalTopY - this.thermalBaseY);
        const bloom = evaluateBloomScale(Math.min(1, this.thermalClock / 0.42));
        this.thermalColumnMesh.position.y = 0.06;
        this.thermalColumnMesh.scale.set(bloom, spanH * Math.min(1, this.thermalClock / 0.32), bloom);
        this.thermalColumnMat.uniforms.uTime.value = this.thermalClock;
        this.thermalColumnMat.uniforms.uOpacity.value = lifeFade;

        this.thermalMoteTimer += dt;
        if (this.thermalMoteTimer >= 0.14) {
          this.thermalMoteTimer = 0;
          const ang = this.thermalClock * 3.2;
          const r = this.thermalRadius * (0.45 + Math.random() * 0.55);
          this.scratchThermalPos.set(
            this.thermalX + Math.cos(ang) * r,
            this.thermalBaseY + Math.random() * (spanH * 0.75),
            this.thermalZ + Math.sin(ang) * r,
          );
          callbacks.onThermalMote?.(this.scratchThermalPos);
        }
      }
    }

    // 3. Floating Sky Hoops
    this.hoopClock += dt;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      s.ringMat.uniforms.uTime.value = this.hoopClock + i * 1.1;
      if (s.passed) {
        s.passFade += dt;
        const t = Math.min(1, s.passFade / 0.55);
        const popScale = 1 + Math.sin(t * Math.PI) * 0.24 - t * 0.95;
        s.group.scale.setScalar(Math.max(0.01, popScale));
        s.ringMat.uniforms.uPassBlend.value = 1;
        s.ringMat.uniforms.uOpacity.value = Math.max(0, (1 - t) * 0.95);
        if (t >= 1) {
          s.active = false;
          s.group.visible = false;
        }
      } else {
        if (s.bloomAge < 1) {
          s.bloomAge = Math.min(1, s.bloomAge + dt / 0.36);
        }
        const hBloom = evaluateBloomScale(s.bloomAge, i * 0.08);
        s.group.scale.setScalar(Math.max(0.01, hBloom));
        s.group.position.y = s.y + Math.sin(this.hoopClock * 2.4 + i * 1.3) * 0.024;
      }
    }

    // 4. Glinting Amber Treasure Stone
    if (this.amberActive && this.amberMesh) {
      if (this.amberBloomAge < 1) {
        this.amberBloomAge = Math.min(1, this.amberBloomAge + dt / 0.3);
      }
      this.amberMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.amberBloomAge)));
      if (this.amberCarriedByTalons && dinoTalonWorld) {
        this.amberPos.copy(dinoTalonWorld);
        this.amberMesh.position.copy(this.amberPos);
        this.amberMesh.rotation.y += dt * 3.8;
      } else if (!this.amberHeldByUser) {
        this.amberVel.y += GRAVITY * dt;
        this.amberPos.addScaledVector(this.amberVel, dt);
        const minY = area.floorY + 0.036;
        if (this.amberPos.y < minY) {
          this.amberPos.y = minY;
          const impact = Math.abs(this.amberVel.y);
          if (impact > 0.35) {
            this.amberVel.y = impact * 0.45;
            this.amberVel.x *= 0.72;
            this.amberVel.z *= 0.72;
          } else {
            this.amberVel.set(0, 0, 0);
          }
        }
        resolveToyRoomCollision(this.amberPos, this.amberVel, area, 0.038, 0.55, dt, this.scratchBounce);
        this.amberMesh.position.copy(this.amberPos);
        this.amberMesh.rotation.y += dt * 2.1;
      }
      const amberLive = this.amberFetchable || this.amberCarriedByTalons || this.amberHeldByUser;
      this.amberLight.visible = amberLive;
      if (amberLive) {
        this.amberLight.position.copy(this.amberPos);
        this.amberGlintTimer += dt;
        if (this.amberGlintTimer >= 0.42) {
          this.amberGlintTimer = 0;
          callbacks.onAmberGlint?.(this.amberPos);
        }
      }
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.setFireflyActive(false);
    this.clearThermal();
    this.clearHoops();
    this.hideTreasure();

    this.scene.remove(this.fireflyLight);
    this.fireflyLight.dispose();
    this.scene.remove(this.amberLight);
    this.amberLight.dispose();

    disposeObject3DTree(this.fireflyMesh, { registry, detachFromParent: true });
    this.fireflyMesh = null;
    this.fireflyWingL = null;
    this.fireflyWingR = null;

    disposeObject3DTree(this.amberMesh, { registry, detachFromParent: true });
    this.amberMesh = null;

    disposeObject3DTree(this.thermalGroup, { registry, detachFromParent: true });

    for (let i = 0; i < this.skyHoops.length; i++) {
      disposeObject3DTree(this.skyHoops[i].group, { registry, detachFromParent: true });
    }
    this.hoopStimBuf.length = 0;
  }
}
