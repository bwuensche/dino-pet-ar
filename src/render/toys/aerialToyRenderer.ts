/**
 * Three.js visual renderer for aerial & floating interactive toys (`AerialToySim`):
 * - Floating Prehistoric Firefly (independent fluttering fairy wings <= 1.35 Hz + soft PointLight)
 * - Rising Thermal Updraft Wind-Ribbon Column (1-draw-call gossamer shader)
 * - 3-Slot Floating Sky Hoops (Fresnel shimmer shader + pass-burst fade)
 * - Glinting Prehistoric Amber Treasure Stone (talon-fetch + iridescence + soft PointLight)
 *
 * Near-ground PointLights strictly maintain `decay = 1.0` and `intensity <= 0.34` (LEARNINGS §1.5).
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import {
  AerialToySim,
  MAX_SKY_HOOPS,
  SKY_HOOP_PASS_FADE_SEC,
  SKY_HOOP_RADIUS,
  THERMAL_RADIUS,
} from '../../core/sims/aerialToySim.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import {
  applyIridescenceToObject,
  createSkyHoopShaderMaterial,
  createThermalWindRibbonMaterial,
  enableCastShadow,
} from './toyShaders.ts';

interface SkyHoopVisualSlot {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
}

export class AerialToyRenderer {
  private readonly scene: THREE.Scene;
  private readonly sim: AerialToySim;

  // Floating Prehistoric Firefly
  private fireflyMesh: THREE.Object3D | null = null;
  private fireflyWingL: THREE.Object3D | null = null;
  private fireflyWingR: THREE.Object3D | null = null;

  // Rising Thermal Updraft Column
  private readonly thermalGroup = new THREE.Group();
  private readonly thermalColumnMesh: THREE.Mesh;
  private readonly thermalColumnMat: THREE.ShaderMaterial;

  // Floating Sky Hoops (zero-GC 3-slot visual pool)
  private readonly skyHoops: SkyHoopVisualSlot[] = [];

  // Glinting Prehistoric Amber Treasure Stone
  private amberMesh: THREE.Object3D | null = null;

  // Single pooled always-visible accent PointLight shared by Firefly & Amber (intensity = 0 when idle).
  // Keeping `.visible = true` guarantees Three.js `NUM_POINT_LIGHTS` never changes at runtime (zero GLSL recompile hitches!).
  private readonly accentLight: THREE.PointLight;

  constructor(scene: THREE.Scene, sim: AerialToySim = new AerialToySim()) {
    this.scene = scene;
    this.sim = sim;

    // Gentle decay = 1.0 prevents extreme 1/d^2 near-field pure-white wing blowout when a dino walks past!
    this.accentLight = new THREE.PointLight(0xffe478, 0, 1.35, 1.0);
    this.accentLight.visible = true;
    this.scene.add(this.accentLight);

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
      this.skyHoops.push({ group, ringMesh, ringMat });
    }

    // 1-draw-call swirling gossamer Thermal Updraft wind-ribbon column!
    this.thermalGroup.name = 'thermal_updraft_column';
    this.thermalGroup.visible = false;
    const thermalGeo = new THREE.CylinderGeometry(
      THERMAL_RADIUS * 1.08,
      THERMAL_RADIUS * 0.76,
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

  public hideFirefly(): void {
    if (this.fireflyMesh) this.fireflyMesh.visible = false;
    if (!this.sim.isAmberLive()) this.accentLight.intensity = 0;
  }

  public hideThermal(): void {
    this.thermalGroup.visible = false;
  }

  public hideHoops(): void {
    for (let i = 0; i < this.skyHoops.length; i++) {
      this.skyHoops[i].group.visible = false;
    }
  }

  public hideTreasure(): void {
    if (this.amberMesh) this.amberMesh.visible = false;
    if (!this.sim.fireflyActive) this.accentLight.intensity = 0;
  }

  public sync(dt: number): void {
    const sim = this.sim;
    let accentAssigned = false;

    // 1. Floating Firefly
    if (this.fireflyMesh) {
      this.fireflyMesh.visible = sim.fireflyActive;
      if (sim.fireflyActive) {
        this.fireflyMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(sim.fireflyBloomAge)));
        this.fireflyMesh.position.set(
          sim.fireflyPos.x + sim.fireflySwayX,
          sim.fireflyPos.y + sim.fireflyBobY,
          sim.fireflyPos.z,
        );
        this.fireflyMesh.rotation.y += dt * 2.4;
        // Keep rhythmic roll strictly <= 1.2 Hz (well below 3–60 Hz photosensitive hazard band)
        this.fireflyMesh.rotation.z = Math.sin(sim.fireflyClock * 6.2) * 0.1;
        // Independent sculpted fairy-wing flutter (calm <= 1.35 Hz oscillation!)
        if (this.fireflyWingL && this.fireflyWingR) {
          const wingAngle = Math.sin(sim.fireflyClock * 8.4) * 0.42;
          this.fireflyWingL.rotation.z = wingAngle;
          this.fireflyWingR.rotation.z = -wingAngle;
        }
        this.accentLight.color.setHex(0xffe478);
        this.accentLight.intensity = 0.34;
        this.accentLight.distance = 1.35;
        this.accentLight.position.copy(this.fireflyMesh.position);
        accentAssigned = true;
      }
    }

    // 2. Swirling Gossamer Thermal Updraft Wind-Ribbon Column
    this.thermalGroup.visible = sim.thermalActive;
    if (sim.thermalActive) {
      this.thermalGroup.position.set(sim.thermalX, sim.thermalFloorY, sim.thermalZ);
      const lifeFade = Math.min(1, sim.thermalTimer / 1.1) * Math.min(1, sim.thermalClock / 0.35);
      const spanH = Math.max(0.6, sim.thermalTopY - sim.thermalBaseY);
      const bloom = evaluateBloomScale(Math.min(1, sim.thermalClock / 0.42));
      this.thermalColumnMesh.position.y = 0.06;
      this.thermalColumnMesh.scale.set(bloom, spanH * Math.min(1, sim.thermalClock / 0.32), bloom);
      this.thermalColumnMat.uniforms.uTime.value = sim.thermalClock;
      this.thermalColumnMat.uniforms.uOpacity.value = lifeFade;
    }

    // 3. Floating Sky Hoops
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = sim.skyHoops[i];
      const vis = this.skyHoops[i];
      vis.group.visible = s.active;
      if (!s.active) continue;
      vis.group.position.set(s.x, s.y, s.z);
      vis.group.rotation.set(0, s.facingYaw, 0);
      vis.ringMat.uniforms.uTime.value = sim.hoopClock + i * 1.1;
      if (s.passed) {
        const t = Math.min(1, s.passFade / SKY_HOOP_PASS_FADE_SEC);
        const popScale = 1 + Math.sin(t * Math.PI) * 0.24 - t * 0.95;
        vis.group.scale.setScalar(Math.max(0.01, popScale));
        vis.ringMat.uniforms.uPassBlend.value = 1;
        vis.ringMat.uniforms.uOpacity.value = Math.max(0, (1 - t) * 0.95);
      } else {
        const hBloom = evaluateBloomScale(s.bloomAge, i * 0.08);
        vis.group.scale.setScalar(Math.max(0.01, hBloom));
        vis.group.position.y = s.y + Math.sin(sim.hoopClock * 2.4 + i * 1.3) * 0.024;
        vis.ringMat.uniforms.uPassBlend.value = 0;
        vis.ringMat.uniforms.uOpacity.value = 0.95;
      }
    }

    // 4. Glinting Amber Treasure Stone
    if (this.amberMesh) {
      this.amberMesh.visible = sim.amberActive;
      const amberLive = sim.isAmberLive();
      if (sim.amberActive) {
        this.amberMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(sim.amberBloomAge)));
        this.amberMesh.position.set(sim.amberPos.x, sim.amberPos.y, sim.amberPos.z);
        if (sim.amberCarriedByTalons) {
          this.amberMesh.rotation.y += dt * 3.8;
        } else if (!sim.amberHeldByUser) {
          this.amberMesh.rotation.y += dt * 2.1;
        }
        if (amberLive && !accentAssigned) {
          this.accentLight.color.setHex(0xffbf47);
          this.accentLight.intensity = 0.3;
          this.accentLight.distance = 1.2;
          this.accentLight.position.set(sim.amberPos.x, sim.amberPos.y, sim.amberPos.z);
          accentAssigned = true;
        }
      }
    }
    if (!accentAssigned) {
      this.accentLight.intensity = 0;
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideFirefly();
    this.hideThermal();
    this.hideHoops();
    this.hideTreasure();

    this.scene.remove(this.accentLight);
    this.accentLight.dispose();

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
  }
}
