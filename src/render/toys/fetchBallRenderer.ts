/**
 * Three.js visual renderer for the Fetch Ball & Lv 7 Musical Rainbow Fetch Ball (`FetchBallSim`).
 *
 * Architectural invariant (LEARNINGS §1.1):
 * `ballRoot` stays unrotated (owning world position + squash/stretch/bloom/highlight scale),
 * while inner `ballMesh` carries ONLY rolling quaternion rotation so non-uniform squash never
 * twists downward into the floor!
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { FetchBallSim } from '../../core/sims/fetchBallSim.ts';
import { computeGroundedSphereVisualY, FETCH_BALL_RADIUS } from '../../core/sims/toyPhysics.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { rollObjectByVelocity } from './toyShaders.ts';

export class FetchBallRenderer {
  private readonly scene: THREE.Scene;
  private readonly sim: FetchBallSim;
  private readonly ballRoot = new THREE.Group();
  private ballMesh: THREE.Object3D | null = null;
  private ballCoreMat: THREE.MeshStandardMaterial | null = null;
  private ballStripeMat: THREE.MeshStandardMaterial | null = null;
  private readonly ballOrigCoreColor = new THREE.Color(0x3ac2b5);
  private readonly ballOrigCoreEmissive = new THREE.Color(0x2d9b90);
  private readonly ballOrigStripeColor = new THREE.Color(0xffe169);
  private readonly ballOrigStripeEmissive = new THREE.Color(0xffd23f);

  private ballRainbowMode = false;
  private ballRainbowHue = 0;
  private lastBounceNoteIdx = 0;
  private ballHighlighted = false;
  private wasActive = false;
  private readonly ballBaseScale = new THREE.Vector3(1, 1, 1);

  // Zero-GC scratch objects
  private readonly scratchRainbowColor = new THREE.Color();
  private readonly scratchRollAxis = new THREE.Vector3();
  private readonly scratchRollQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();

  constructor(scene: THREE.Scene, sim: FetchBallSim = new FetchBallSim()) {
    this.scene = scene;
    this.sim = sim;
    this.ballRoot.name = 'fetch_ball_root';
    this.ballRoot.visible = false;
  }

  public mountPrototype(ballProto: THREE.Object3D | undefined): void {
    if (!ballProto) return;
    this.ballMesh = ballProto.clone(true);
    this.ballBaseScale.copy(this.ballMesh.scale);
    this.ballMesh.scale.setScalar(1);
    this.ballMesh.position.set(0, 0, 0);
    this.ballMesh.visible = true;
    this.ballCoreMat = null;
    this.ballStripeMat = null;

    this.ballMesh.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => (m instanceof THREE.MeshStandardMaterial ? m.clone() : m));
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
      for (const m of cloned) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        if (!this.ballCoreMat || m.name.includes('teal')) {
          if (m.name.includes('gold') || m.name.includes('stripe')) {
            this.ballStripeMat = m;
            this.ballOrigStripeColor.copy(m.color);
            this.ballOrigStripeEmissive.copy(m.emissive);
          } else {
            this.ballCoreMat = m;
            this.ballOrigCoreColor.copy(m.color);
            this.ballOrigCoreEmissive.copy(m.emissive);
          }
        } else if (!this.ballStripeMat) {
          this.ballStripeMat = m;
          this.ballOrigStripeColor.copy(m.color);
          this.ballOrigStripeEmissive.copy(m.emissive);
        }
      }
    });

    this.ballRoot.clear();
    this.ballRoot.scale.copy(this.ballBaseScale);
    this.ballRoot.visible = false;
    this.ballRoot.add(this.ballMesh);
    if (!this.ballRoot.parent) {
      this.scene.add(this.ballRoot);
    }
  }

  public setBallHighlight(highlighted: boolean): void {
    this.ballHighlighted = highlighted && this.sim.isGrabbable();
  }

  public setMusicalRainbowBallEnabled(enabled: boolean): void {
    this.sim.setRainbowMode(enabled);
    if (this.ballRainbowMode === enabled) return;
    this.ballRainbowMode = enabled;
    if (!enabled) {
      if (this.ballCoreMat) {
        this.ballCoreMat.color.copy(this.ballOrigCoreColor);
        this.ballCoreMat.emissive.copy(this.ballOrigCoreEmissive);
        this.ballCoreMat.emissiveIntensity = 0.25;
      }
      if (this.ballStripeMat) {
        this.ballStripeMat.color.copy(this.ballOrigStripeColor);
        this.ballStripeMat.emissive.copy(this.ballOrigStripeEmissive);
        this.ballStripeMat.emissiveIntensity = 0.65;
      }
    }
  }

  public hideAll(): void {
    this.ballHighlighted = false;
    this.wasActive = false;
    this.ballRoot.visible = false;
  }

  public sync(dt: number): void {
    if (!this.ballMesh) return;
    const sim = this.sim;
    if (!sim.active) {
      if (this.ballRoot.visible) this.ballRoot.visible = false;
      this.wasActive = false;
      this.ballHighlighted = false;
      return;
    }

    if (!this.wasActive) {
      this.wasActive = true;
      this.ballRoot.visible = true;
      this.ballRoot.position.set(sim.pos.x, sim.pos.y, sim.pos.z);
    }
    if (!sim.isGrabbable() && this.ballHighlighted) {
      this.ballHighlighted = false;
    }

    // Exact no-slip world-axis quaternion rolling on INNER `ballMesh` (zero squash twist!)
    if (!sim.carried && !sim.heldByUser) {
      rollObjectByVelocity(
        this.ballMesh,
        sim.vel.x,
        sim.vel.z,
        dt,
        FETCH_BALL_RADIUS,
        this.scratchRollAxis,
        this.scratchRollQuat,
      );
    }

    // Apply elastic bloom, highlight pop, and volume-preserving squash-and-stretch on UNROTATED `ballRoot`!
    const bBloom = evaluateBloomScale(sim.bloomAge);
    const targetMul = (this.ballHighlighted ? 1.15 : 1.0) * bBloom;
    const airStretch = !sim.carried && !sim.heldByUser ? Math.min(0.11, Math.abs(sim.vel.y) * 0.025) : 0;
    const sy = Math.max(0.66, 1 - sim.squash + airStretch);
    const sxz = 1 / Math.sqrt(sy);
    this.scratchScale.set(
      this.ballBaseScale.x * targetMul * sxz,
      this.ballBaseScale.y * targetMul * sy,
      this.ballBaseScale.z * targetMul * sxz,
    );
    this.ballRoot.scale.lerp(this.scratchScale, 1 - Math.exp(-dt * 18));
    const actualBallScaleY = this.ballRoot.scale.y / Math.max(1e-4, this.ballBaseScale.y);
    this.ballRoot.position.set(
      sim.pos.x,
      computeGroundedSphereVisualY(sim.pos.y, sim.lastSupportY, FETCH_BALL_RADIUS, actualBallScaleY),
      sim.pos.z,
    );

    // Lv 7 Musical Rainbow Fetch Ball shimmering color cycle (+ per-bounce hue pop)!
    if (sim.bounceNoteIdx !== this.lastBounceNoteIdx) {
      const delta = Math.max(0, sim.bounceNoteIdx - this.lastBounceNoteIdx);
      this.lastBounceNoteIdx = sim.bounceNoteIdx;
      if (this.ballRainbowMode && delta > 0) {
        this.ballRainbowHue = (this.ballRainbowHue + 0.14 * delta) % 1.0;
      }
    }
    if (this.ballRainbowMode && this.ballCoreMat) {
      this.ballRainbowHue = (this.ballRainbowHue + dt * 0.24) % 1.0;
      this.scratchRainbowColor.setHSL(this.ballRainbowHue, 0.86, 0.56);
      this.ballCoreMat.color.copy(this.scratchRainbowColor);
      this.ballCoreMat.emissive.copy(this.scratchRainbowColor);
      this.ballCoreMat.emissiveIntensity = 0.48;
      if (this.ballStripeMat) {
        this.scratchRainbowColor.setHSL((this.ballRainbowHue + 0.5) % 1.0, 0.92, 0.66);
        this.ballStripeMat.color.copy(this.scratchRainbowColor);
        this.ballStripeMat.emissive.copy(this.scratchRainbowColor);
        this.ballStripeMat.emissiveIntensity = 0.85;
      }
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideAll();
    disposeObject3DTree(this.ballRoot, { registry, detachFromParent: true });
    this.ballMesh = null;
    this.ballCoreMat = null;
    this.ballStripeMat = null;
  }
}
