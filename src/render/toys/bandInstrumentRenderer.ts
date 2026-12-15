/**
 * Three.js renderer for Playdate 2.0 Dino Tambourine (`toy_tambourine`) and the lazy-loaded
 * 4-Piece Dino Band Orchestra (`band_instruments.glb`), backed by shared musical pulse ring shaders.
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';
import {
  disposeObject3DTree,
  resolveGltfLoader,
  type GpuDisposalRegistry,
  type GltfLoaderAdapter,
  type GltfLoaderInput,
} from '../scene/gltfLoaders.ts';
import { createTambourineRippleMaterial, enableCastShadow } from './toyShaders.ts';

export interface BandInstrumentRendererOptions {
  loadGltf?: GltfLoaderInput;
}

export interface BandInstrumentStageTarget {
  speciesId: SpeciesId;
  slotX: number;
  slotZ: number;
  faceX: number;
  faceZ: number;
  scale: number;
}

export interface BandInstrumentLivePose {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  arrived: boolean;
  mouthWorldPos: THREE.Vector3 | null;
}

interface BandInstrumentEntry {
  speciesId: SpeciesId;
  root: THREE.Group;
  mesh: THREE.Object3D | null;
  rippleMesh: THREE.Mesh;
  rippleMat: THREE.ShaderMaterial;
  active: boolean;
  revealed: boolean;
  pos: THREE.Vector3;
  baseYaw: number;
  scale: number;
  bloomAge: number;
  bounce: number;
  rippleAge: number;
  hitOffsetY: number;
  hitRadius: number;
}

function getBandHitOffsetY(speciesId: SpeciesId): number {
  switch (speciesId) {
    case 'brachio_baby':
      return 0.26;
    case 'trike_baby':
      return 0.16;
    case 'rex_baby':
      return 0.11;
    case 'ptero_mini':
      return 0;
  }
}

function getBandHitRadius(speciesId: SpeciesId): number {
  switch (speciesId) {
    case 'brachio_baby':
      return 0.21;
    case 'ptero_mini':
      return 0.16;
    case 'rex_baby':
    case 'trike_baby':
      return 0.18;
  }
}

export class BandInstrumentRenderer {
  // Playdate 2.0 Prehistoric Amber-Jingle Dino Tambourine (`toy_tambourine`)
  private readonly tambourineRoot = new THREE.Group();
  private tambourineMesh: THREE.Object3D | null = null;
  private tambourineActive = false;
  private tambourineHeld = false;
  private readonly tambourinePos = new THREE.Vector3();
  private tambourineBaseYaw = 0;
  private tambourineBloomAge = 1;
  private tambourineBounce = 0;
  private tambourineClock = 0;
  private tambourineRippleAge = 1;
  private readonly tambourineRippleMesh: THREE.Mesh;
  private readonly tambourineRippleMat: THREE.ShaderMaterial;
  private readonly tambourineHitSphere = new THREE.Sphere(new THREE.Vector3(), 0.16);

  // Playdate 2.0 4-Piece Dino Orchestra (lazy-loaded `band_instruments.glb`, zero-GC!)
  private readonly loader: GltfLoaderAdapter;
  private disposed = false;
  private accessoryShadowsEnabled = true;
  private bandInstrumentsLoaded = false;
  private bandInstrumentsLoadPromise: Promise<void> | null = null;
  private readonly bandInstruments = new Map<SpeciesId, BandInstrumentEntry>();
  private bandInstrumentsClock = 0;
  private readonly scratchBandHitSphere = new THREE.Sphere(new THREE.Vector3(), 0.17);
  private readonly scratchFollowPos = new THREE.Vector3();

  constructor(scene: THREE.Scene, opts?: BandInstrumentRendererOptions) {
    this.loader = resolveGltfLoader(opts?.loadGltf);
    this.tambourineRoot.name = 'playdate_tambourine_root';
    this.tambourineRoot.visible = false;
    scene.add(this.tambourineRoot);

    this.tambourineRippleMat = createTambourineRippleMaterial();
    const tambRingGeo = new THREE.PlaneGeometry(0.56, 0.56);
    tambRingGeo.rotateX(-Math.PI / 2);
    this.tambourineRippleMesh = new THREE.Mesh(tambRingGeo, this.tambourineRippleMat);
    this.tambourineRippleMesh.visible = false;
    this.tambourineRoot.add(this.tambourineRippleMesh);

    // Pre-allocate zero-GC wrappers for all 4 Dino Band Orchestra instruments!
    const bandRingGeo = new THREE.PlaneGeometry(0.46, 0.46);
    bandRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const sid = ALL_SPECIES_IDS[i];
      const root = new THREE.Group();
      root.name = `band_instrument_${sid}`;
      root.visible = false;
      scene.add(root);
      const rippleMat = this.tambourineRippleMat.clone();
      rippleMat.uniforms = { uProgress: { value: 1 } };
      const rippleMesh = new THREE.Mesh(bandRingGeo, rippleMat);
      rippleMesh.position.y = sid === 'ptero_mini' ? 0 : 0.012;
      rippleMesh.visible = false;
      root.add(rippleMesh);
      this.bandInstruments.set(sid, {
        speciesId: sid,
        root,
        mesh: null,
        rippleMesh,
        rippleMat,
        active: false,
        revealed: false,
        pos: new THREE.Vector3(),
        baseYaw: 0,
        scale: 1,
        bloomAge: 1,
        bounce: 0,
        rippleAge: 1,
        hitOffsetY: getBandHitOffsetY(sid),
        hitRadius: getBandHitRadius(sid),
      });
    }
  }

  public setAccessoryShadowsEnabled(enabled: boolean): void {
    if (this.accessoryShadowsEnabled === enabled) return;
    this.accessoryShadowsEnabled = enabled;
    const applyCast = (obj: THREE.Object3D | null): void => {
      if (!obj) return;
      obj.traverse((c) => {
        if (c instanceof THREE.Mesh) c.castShadow = enabled;
      });
    };
    applyCast(this.tambourineMesh);
    for (const entry of this.bandInstruments.values()) {
      applyCast(entry.mesh);
    }
  }

  public mountTambourinePrototype(tambProto: THREE.Object3D | undefined): void {
    if (tambProto) {
      this.tambourineMesh = tambProto.clone(true);
    } else {
      this.tambourineMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.082, 0.082, 0.032, 18),
        new THREE.MeshStandardMaterial({ color: 0xb67c46, roughness: 0.55 }),
      );
    }
    this.tambourineMesh.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = this.accessoryShadowsEnabled;
        c.receiveShadow = false;
      }
    });
    this.tambourineRoot.add(this.tambourineMesh);
  }

  public spawnTambourine(pos: THREE.Vector3, yaw = 0, held = false): void {
    this.tambourineActive = true;
    this.tambourineHeld = held;
    this.tambourinePos.copy(pos);
    this.tambourineBaseYaw = yaw;
    this.tambourineBloomAge = 0;
    this.tambourineBounce = 0.35;
    this.tambourineRippleAge = 0;
    this.tambourineRoot.visible = true;
    this.tambourineRoot.position.copy(pos);
    this.tambourineRoot.rotation.set(0.36, yaw, 0, 'YXZ');
    this.tambourineRippleMesh.visible = true;
  }

  public setTambourinePose(pos: THREE.Vector3, yaw: number): void {
    if (!this.tambourineActive) return;
    this.tambourineHeld = true;
    this.tambourinePos.copy(pos);
    this.tambourineBaseYaw = yaw;
  }

  public hideTambourine(): void {
    this.tambourineActive = false;
    this.tambourineHeld = false;
    this.tambourineRoot.visible = false;
    this.tambourineRippleMesh.visible = false;
  }

  public isTambourineActive(): boolean {
    return this.tambourineActive;
  }

  public getTambourinePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.tambourinePos);
  }

  public hitTestTambourine(ray: THREE.Ray): boolean {
    if (!this.tambourineActive) return false;
    this.tambourineHitSphere.center.copy(this.tambourinePos);
    this.tambourineHitSphere.radius = 0.17;
    return ray.intersectsSphere(this.tambourineHitSphere);
  }

  public triggerTambourineBeat(accent = false): void {
    if (!this.tambourineActive) return;
    this.tambourineBounce = accent ? 0.55 : 0.38;
    this.tambourineRippleAge = 0;
    this.tambourineRippleMesh.visible = true;
  }

  public ensureBandInstrumentsLoaded(url = 'assets/models/band_instruments.glb'): Promise<void> {
    if (this.disposed || this.bandInstrumentsLoaded) return Promise.resolve();
    if (this.bandInstrumentsLoadPromise) return this.bandInstrumentsLoadPromise;
    this.bandInstrumentsLoadPromise = this.loadBandInstrumentsInternal(url);
    return this.bandInstrumentsLoadPromise;
  }

  private async loadBandInstrumentsInternal(url: string): Promise<void> {
    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed) {
        disposeObject3DTree(gltf.scene);
        return;
      }
      for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
        const sid = ALL_SPECIES_IDS[i];
        const entry = this.bandInstruments.get(sid);
        if (!entry || entry.mesh) continue;
        const node = gltf.scene.getObjectByName(getSpeciesConfig(sid).bandInstrumentNode);
        if (node) {
          const mesh = node.clone(true);
          mesh.position.set(0, 0, 0);
          mesh.rotation.set(0, 0, 0);
          mesh.scale.setScalar(1);
          mesh.traverse((c) => {
            if (c instanceof THREE.Mesh) {
              c.castShadow = this.accessoryShadowsEnabled;
              c.receiveShadow = false;
            }
          });
          entry.mesh = mesh;
          entry.root.add(mesh);
        }
      }
      this.bandInstrumentsLoaded = true;
    } catch {
      if (this.disposed) return;
      // Graceful geometric fallback if GLB fails to fetch
      for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
        const sid = ALL_SPECIES_IDS[i];
        const entry = this.bandInstruments.get(sid);
        if (!entry || entry.mesh) continue;
        const fallback = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.065, 0.14, 12),
          new THREE.MeshStandardMaterial({ color: 0xd49c54, roughness: 0.45 }),
        );
        fallback.position.y = sid === 'ptero_mini' ? 0 : 0.07;
        if (this.accessoryShadowsEnabled) {
          enableCastShadow(fallback, false);
        }
        entry.mesh = fallback;
        entry.root.add(fallback);
      }
      this.bandInstrumentsLoaded = true;
    }
  }

  public spawnBandInstruments(targets: readonly BandInstrumentStageTarget[], floorY: number): void {
    this.hideBandInstruments();
    this.bandInstrumentsClock = 0;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const entry = this.bandInstruments.get(t.speciesId);
      if (!entry) continue;
      const yaw = Math.atan2(t.faceX - t.slotX, t.faceZ - t.slotZ);
      entry.active = true;
      entry.scale = t.scale;
      entry.bloomAge = 0;
      entry.bounce = 0.34;
      entry.rippleAge = 0;
      if (t.speciesId === 'ptero_mini') {
        // Wait to reveal Ptero's pan-flute until Ptero arrives at its hover spot (zero floating empty prop!)
        entry.revealed = false;
        entry.root.visible = false;
        entry.rippleMesh.visible = false;
      } else {
        this.computeGroundInstrumentPose(t.speciesId, t.slotX, t.slotZ, yaw, t.scale, floorY, entry.pos);
        entry.baseYaw = this.computeGroundInstrumentYaw(t.speciesId, yaw);
        entry.revealed = true;
        entry.root.position.copy(entry.pos);
        entry.root.rotation.set(0, entry.baseYaw, 0, 'YXZ');
        entry.root.visible = true;
        entry.rippleMesh.visible = true;
      }
    }
  }

  public hideBandInstrumentForSpecies(speciesId: SpeciesId): void {
    const entry = this.bandInstruments.get(speciesId);
    if (!entry) return;
    entry.active = false;
    entry.revealed = false;
    entry.root.visible = false;
    entry.rippleMesh.visible = false;
  }

  public hideBandInstruments(): void {
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const entry = this.bandInstruments.get(ALL_SPECIES_IDS[i]);
      if (!entry) continue;
      entry.active = false;
      entry.revealed = false;
      entry.root.visible = false;
      entry.rippleMesh.visible = false;
    }
  }

  public hasActiveBandInstruments(): boolean {
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      if (this.bandInstruments.get(ALL_SPECIES_IDS[i])?.active) return true;
    }
    return false;
  }

  public pulseBandInstrument(speciesId: SpeciesId | null, accent = false): void {
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const sid = ALL_SPECIES_IDS[i];
      if (speciesId !== null && sid !== speciesId) continue;
      const entry = this.bandInstruments.get(sid);
      if (!entry || !entry.active || !entry.revealed) continue;
      entry.bounce = accent ? 0.56 : 0.34;
      entry.rippleAge = 0;
      entry.rippleMesh.visible = true;
    }
  }

  public getBandInstrumentPosition(speciesId: SpeciesId, out: THREE.Vector3): boolean {
    const entry = this.bandInstruments.get(speciesId);
    if (!entry || !entry.active || !entry.revealed) return false;
    out.set(entry.pos.x, entry.pos.y + entry.hitOffsetY * entry.scale, entry.pos.z);
    return true;
  }

  public hitTestBandInstrument(ray: THREE.Ray): SpeciesId | null {
    let bestSid: SpeciesId | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < ALL_SPECIES_IDS.length; i++) {
      const sid = ALL_SPECIES_IDS[i];
      const entry = this.bandInstruments.get(sid);
      if (!entry || !entry.active || !entry.revealed) continue;
      this.scratchBandHitSphere.center.set(
        entry.pos.x,
        entry.pos.y + entry.hitOffsetY * entry.scale,
        entry.pos.z,
      );
      this.scratchBandHitSphere.radius = entry.hitRadius * Math.max(0.85, entry.scale);
      if (ray.intersectsSphere(this.scratchBandHitSphere)) {
        const dSq = ray.origin.distanceToSquared(this.scratchBandHitSphere.center);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSid = sid;
        }
      }
    }
    return bestSid;
  }

  public syncBandInstruments(dt: number, poses: readonly BandInstrumentLivePose[], floorY: number): void {
    if (!this.hasActiveBandInstruments()) return;
    this.bandInstrumentsClock += dt;
    const groovePhase = this.bandInstrumentsClock * Math.PI * 2; // 1.00 s = 120 BPM matching `band_jam` clips!
    const followBlend = 1 - Math.exp(-dt * 9.0);

    for (let i = 0; i < poses.length; i++) {
      const p = poses[i];
      const entry = this.bandInstruments.get(p.speciesId);
      if (!entry || !entry.active) continue;
      entry.scale = p.scale;

      if (p.speciesId === 'ptero_mini') {
        if (!p.arrived) {
          entry.revealed = false;
          entry.root.visible = false;
          continue;
        }
        if (!entry.revealed) {
          entry.revealed = true;
          entry.bloomAge = 0;
          entry.bounce = 0.36;
          entry.rippleAge = 0;
          entry.root.visible = true;
          entry.rippleMesh.visible = true;
        }
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const rx = fz;
        const rz = -fx;
        const swayAcrossPipes = Math.sin(groovePhase) * 0.022 * p.scale;
        if (p.mouthWorldPos) {
          entry.pos.set(
            p.mouthWorldPos.x + fx * 0.016 * p.scale + rx * swayAcrossPipes,
            p.mouthWorldPos.y - 0.044 * p.scale,
            p.mouthWorldPos.z + fz * 0.016 * p.scale + rz * swayAcrossPipes,
          );
        } else {
          entry.pos.set(
            p.x + fx * 0.16 * p.scale + rx * swayAcrossPipes,
            p.y + 0.15 * p.scale,
            p.z + fz * 0.16 * p.scale + rz * swayAcrossPipes,
          );
        }
        entry.baseYaw = p.yaw;
      } else {
        entry.revealed = true;
        entry.root.visible = true;
        if (p.arrived) {
          this.computeGroundInstrumentPose(
            p.speciesId,
            p.x,
            p.z,
            p.yaw,
            p.scale,
            floorY,
            this.scratchFollowPos,
          );
          entry.pos.lerp(this.scratchFollowPos, followBlend);
          entry.pos.y = floorY;
          const targetYaw = this.computeGroundInstrumentYaw(p.speciesId, p.yaw);
          const dYaw = Math.atan2(Math.sin(targetYaw - entry.baseYaw), Math.cos(targetYaw - entry.baseYaw));
          entry.baseYaw += dYaw * followBlend;
        } else {
          entry.pos.y = floorY;
        }
      }

      if (entry.bloomAge < 0.45) {
        entry.bloomAge = Math.min(0.45, entry.bloomAge + dt);
      }
      if (entry.bounce > 0) {
        entry.bounce = Math.max(0, entry.bounce - dt * 2.5);
      }

      const bloom = Math.max(0.01, evaluateBloomScale(entry.bloomAge / 0.45));
      const groovePulse = p.arrived ? Math.abs(Math.sin(groovePhase)) : 0;
      const bounceWave = Math.sin(entry.bounce * Math.PI * 2.0);
      const sy = Math.max(0.82, Math.min(1.22, 1 - entry.bounce * 0.18 - groovePulse * 0.032));
      const sxz = 1 / Math.sqrt(sy);
      const instScale = Math.max(0.88, Math.min(1.22, p.scale));

      entry.root.position.copy(entry.pos);
      switch (p.speciesId) {
        case 'ptero_mini':
          entry.root.rotation.set(
            0.12 + bounceWave * 0.12,
            entry.baseYaw + Math.sin(groovePhase) * 0.14,
            Math.cos(groovePhase) * 0.12 + bounceWave * 0.14,
            'YXZ',
          );
          break;
        case 'brachio_baby':
          // Subtle chime-tree resonance sway on beat hits (stays planted firmly on floorY!)
          entry.root.rotation.set(
            bounceWave * 0.045,
            entry.baseYaw,
            Math.sin(groovePhase) * (p.arrived ? 0.035 : 0) + bounceWave * 0.06,
            'YXZ',
          );
          break;
        case 'rex_baby':
          // Lively left-right bongo drumming wobble anchored cleanly at floorY!
          entry.root.rotation.set(
            bounceWave * 0.055,
            entry.baseYaw,
            Math.sin(groovePhase * 2) * (p.arrived ? 0.045 : 0) + bounceWave * 0.07,
            'YXZ',
          );
          break;
        case 'trike_baby':
          // Trike tripod tambourine stand — crisp boop kickback rock anchored at floorY!
          entry.root.rotation.set(
            bounceWave * 0.075,
            entry.baseYaw,
            Math.sin(groovePhase) * (p.arrived ? 0.025 : 0) + bounceWave * 0.05,
            'YXZ',
          );
          break;
      }

      if (entry.mesh) {
        entry.mesh.scale.set(bloom * sxz * instScale, bloom * sy * instScale, bloom * sxz * instScale);
      }

      if (entry.rippleAge < 0.56) {
        entry.rippleAge = Math.min(0.56, entry.rippleAge + dt);
        const u = entry.rippleAge / 0.56;
        entry.rippleMat.uniforms.uProgress.value = u;
        entry.rippleMesh.visible = u < 0.99;
      } else if (entry.rippleMesh.visible) {
        entry.rippleMesh.visible = false;
      }
    }
  }

  public update(dt: number): void {
    if (!this.tambourineActive) return;
    this.tambourineClock += dt;
    if (this.tambourineBloomAge < 0.45) {
      this.tambourineBloomAge = Math.min(0.45, this.tambourineBloomAge + dt);
    }
    if (this.tambourineBounce > 0) {
      this.tambourineBounce = Math.max(0, this.tambourineBounce - dt * 2.6);
    }
    const bloom = Math.max(0.01, evaluateBloomScale(this.tambourineBloomAge / 0.45));
    const hoverY = this.tambourineHeld ? 0 : Math.sin(this.tambourineClock * 2.8) * 0.022;
    const bounceWave = Math.sin(this.tambourineBounce * Math.PI * 2.2);
    const sy = Math.max(0.76, Math.min(1.26, 1 - this.tambourineBounce * 0.24));
    const sxz = 1 / Math.sqrt(sy);
    this.tambourineRoot.position.set(
      this.tambourinePos.x,
      this.tambourinePos.y + hoverY + this.tambourineBounce * 0.032,
      this.tambourinePos.z,
    );
    this.tambourineRoot.rotation.set(
      0.34 + bounceWave * 0.22,
      this.tambourineBaseYaw + Math.sin(this.tambourineClock * 1.4) * 0.12,
      bounceWave * 0.18,
      'YXZ',
    );
    if (this.tambourineMesh) {
      this.tambourineMesh.scale.set(bloom * sxz * 0.88, bloom * sy * 0.88, bloom * sxz * 0.88);
    }
    if (this.tambourineRippleAge < 0.58) {
      this.tambourineRippleAge = Math.min(0.58, this.tambourineRippleAge + dt);
      const u = this.tambourineRippleAge / 0.58;
      this.tambourineRippleMat.uniforms.uProgress.value = u;
      this.tambourineRippleMesh.visible = u < 0.99;
    } else if (this.tambourineRippleMesh.visible) {
      this.tambourineRippleMesh.visible = false;
    }
  }

  private computeGroundInstrumentPose(
    speciesId: SpeciesId,
    x: number,
    z: number,
    yaw: number,
    scale: number,
    floorY: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    let fwd = 0.22 * scale;
    let right = 0;
    switch (speciesId) {
      case 'trike_baby':
        fwd = 0.31 * scale;
        break;
      case 'brachio_baby':
        fwd = 0.25 * scale;
        right = 0.045 * scale;
        break;
      case 'rex_baby':
      case 'ptero_mini':
        break;
    }
    return out.set(x + fx * fwd + rx * right, floorY, z + fz * fwd + rz * right);
  }

  private computeGroundInstrumentYaw(speciesId: SpeciesId, dinoYaw: number): number {
    switch (speciesId) {
      case 'trike_baby':
        // Face the +34° tilted tambourine drumhead back toward Trike with a slight stage angle for the camera!
        return dinoYaw + Math.PI - 0.28;
      case 'brachio_baby':
        return dinoYaw + 0.16;
      case 'rex_baby':
      case 'ptero_mini':
        return dinoYaw;
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.disposed = true;
    this.hideTambourine();
    this.hideBandInstruments();
    disposeObject3DTree(this.tambourineRoot, { registry, detachFromParent: true });
    this.tambourineMesh = null;
    for (const entry of this.bandInstruments.values()) {
      disposeObject3DTree(entry.root, { registry, detachFromParent: true });
      entry.mesh = null;
    }
    this.bandInstruments.clear();
    this.bandInstrumentsLoaded = false;
    this.bandInstrumentsLoadPromise = null;
  }
}
