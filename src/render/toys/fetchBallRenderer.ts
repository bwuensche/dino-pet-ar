/**
 * Three.js renderer & room-bouncing physics for the Fetch Ball + Lv 7 Musical Rainbow Fetch Ball.
 *
 * Architectural invariant (LEARNINGS §1.1):
 * `ballRoot` stays unrotated (owning world position + squash/stretch/bloom/highlight scale),
 * while inner `ballMesh` carries ONLY rolling quaternion rotation so non-uniform squash never
 * twists downward into the floor!
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type { BallStimulus } from '../../core/brain/petBrain.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import {
  computeGroundedSphereVisualY,
  FETCH_BALL_RADIUS,
  resolveToyRoomCollision,
  type ToyBounceResult,
} from '../../core/sims/toyPhysics.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { rollObjectByVelocity, type BallBounceCallback } from './toyShaders.ts';

export type { BallBounceCallback };

const MAX_INDOOR_THROW_SPEED = 4.4;
const GRAVITY = -7.8;

export class FetchBallRenderer {
  private readonly scene: THREE.Scene;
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
  private ballBounceNoteIdx = 0;
  private readonly ballBaseScale = new THREE.Vector3(1, 1, 1);
  private ballActive = false;
  private ballFetchable = false;
  private ballCarried = false;
  private ballHeldByUser = false;
  private ballHighlighted = false;
  private ballBloomAge = 1;
  private ballSquash = 0;
  private readonly ballPos = new THREE.Vector3();
  private readonly ballVel = new THREE.Vector3();
  private readonly ballRadius = FETCH_BALL_RADIUS;

  // Zero-GC scratch objects
  private readonly scratchRainbowColor = new THREE.Color();
  private readonly scratchRollAxis = new THREE.Vector3();
  private readonly scratchRollQuat = new THREE.Quaternion();
  private readonly scratchRayDiff = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchPassPos = new THREE.Vector3();
  private readonly scratchPassVel = new THREE.Vector3();
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };
  private readonly scratchBallStim: BallStimulus = {
    active: true,
    carried: false,
    x: 0,
    y: 0,
    z: 0,
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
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

  public holdBall(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.ballActive;
    if (!wasActive) {
      this.ballBloomAge = 0;
      this.ballSquash = 0;
    }
    this.ballActive = true;
    this.ballFetchable = false;
    this.ballCarried = false;
    this.ballHeldByUser = true;
    this.ballHighlighted = false;
    if (wasActive && dt > 0 && this.ballPos.distanceTo(worldPos) > 0.025) {
      this.ballPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.ballPos.copy(worldPos);
    }
    this.ballVel.set(0, 0, 0);
    if (this.ballMesh) {
      this.ballRoot.visible = true;
      this.ballRoot.position.copy(this.ballPos);
    }
  }

  public launchBuddyPassBall(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toZ: number,
    passStyle: 'bat' | 'nudge' | 'arc' | 'aerial',
  ): void {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const horizDist = Math.max(0.35, Math.hypot(dx, dz));
    const baseTime = Math.max(0.46, Math.min(0.84, horizDist / 2.15));

    let flightTime: number;
    let vy: number;
    switch (passStyle) {
      case 'nudge':
        flightTime = baseTime * 0.88;
        vy = 0.95;
        break;
      case 'arc':
        flightTime = baseTime * 1.15;
        vy = Math.min(3.2, 0.5 * Math.abs(GRAVITY) * flightTime * 0.95);
        break;
      case 'aerial':
        flightTime = baseTime * 0.96;
        vy = 2.15;
        break;
      case 'bat':
        flightTime = baseTime;
        vy = Math.min(2.6, 0.5 * Math.abs(GRAVITY) * flightTime * 0.78);
        break;
    }

    const vx = dx / flightTime;
    const vz = dz / flightTime;
    this.scratchPassPos.set(fromX, fromY + (passStyle === 'arc' ? 0.28 : 0.14), fromZ);
    this.scratchPassVel.set(vx, vy, vz);
    const speed = Math.hypot(vx, vz);
    if (speed > 2.95) {
      const mul = 2.95 / speed;
      this.scratchPassVel.x *= mul;
      this.scratchPassVel.z *= mul;
    }
    this.throwBall(this.scratchPassPos, this.scratchPassVel);
    this.ballSquash = 0.24;
  }

  public isBallGrabbable(): boolean {
    return this.ballActive && !this.ballCarried && !this.ballHeldByUser;
  }

  public getBallPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.ballPos);
  }

  public hitTestBallPoint(worldPoint: THREE.Vector3, radius = 0.22): boolean {
    return this.isBallGrabbable() && worldPoint.distanceTo(this.ballPos) <= radius;
  }

  public hitTestBallRay(ray: THREE.Ray, radius = 0.18): boolean {
    if (!this.isBallGrabbable()) return false;
    this.scratchRayDiff.subVectors(this.ballPos, ray.origin);
    if (this.scratchRayDiff.dot(ray.direction) <= 0) return false;
    return ray.distanceToPoint(this.ballPos) <= radius;
  }

  public setBallHighlight(highlighted: boolean): void {
    this.ballHighlighted = highlighted && this.isBallGrabbable();
  }

  public throwBall(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    if (!this.ballActive) this.ballBloomAge = 0;
    this.ballSquash = 0;
    this.ballActive = true;
    this.ballFetchable = true;
    this.ballCarried = false;
    this.ballHeldByUser = false;
    this.ballPos.copy(origin);
    this.ballVel.copy(velocity);
    if (this.ballVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.ballVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    if (this.ballMesh) {
      this.ballRoot.visible = true;
      this.ballRoot.position.copy(this.ballPos);
    }
  }

  public setBallCarriedByDino(carried: boolean): void {
    this.ballCarried = carried;
    if (carried) {
      this.ballHeldByUser = false;
      this.ballVel.set(0, 0, 0);
    }
  }

  public dropBallAt(x: number, floorY: number, z: number): void {
    this.ballCarried = false;
    this.ballFetchable = false; // Ball rests visibly at player's feet until thrown again!
    this.ballActive = true;
    this.ballPos.set(x, floorY + 0.14, z);
    this.ballVel.set((Math.random() - 0.5) * 0.25, 0.4, (Math.random() - 0.5) * 0.25);
  }

  public hideBall(): void {
    this.ballActive = false;
    this.ballFetchable = false;
    this.ballCarried = false;
    this.ballHeldByUser = false;
    this.ballRoot.visible = false;
  }

  public getBallStimulus(): BallStimulus | null {
    if (!this.ballActive || this.ballHeldByUser || (!this.ballFetchable && !this.ballCarried)) return null;
    this.scratchBallStim.active = this.ballActive;
    this.scratchBallStim.carried = this.ballCarried;
    this.scratchBallStim.x = this.ballPos.x;
    this.scratchBallStim.y = this.ballPos.y;
    this.scratchBallStim.z = this.ballPos.z;
    return this.scratchBallStim;
  }

  public isBallActive(): boolean {
    return this.ballActive;
  }

  public setMusicalRainbowBallEnabled(enabled: boolean): void {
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

  public isMusicalRainbowBallEnabled(): boolean {
    return this.ballRainbowMode;
  }

  private emitBallBounce(intensity: number, onBallBounce?: BallBounceCallback): void {
    if (this.ballRainbowMode) {
      const note = this.ballBounceNoteIdx++;
      this.ballRainbowHue = (this.ballRainbowHue + 0.14) % 1.0;
      onBallBounce?.(intensity, note, this.ballPos);
    } else {
      onBallBounce?.(intensity, undefined, this.ballPos);
    }
  }

  public update(
    dt: number,
    area: RoomPlayArea,
    dinoMouthWorld: THREE.Vector3,
    onBallBounce?: BallBounceCallback,
  ): void {
    if (!this.ballActive || !this.ballMesh) return;

    if (this.ballBloomAge < 1) {
      this.ballBloomAge = Math.min(1, this.ballBloomAge + dt / 0.3);
    }
    if (this.ballSquash > 0.001) {
      this.ballSquash *= Math.exp(-dt * 13);
    } else {
      this.ballSquash = 0;
    }

    let ballSupportY = area.floorY;
    if (this.ballCarried) {
      this.ballPos.copy(dinoMouthWorld);
    } else if (!this.ballHeldByUser) {
      this.ballVel.y += GRAVITY * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);

      // Floor bounce with volume-preserving world-space squash!
      const minY = area.floorY + this.ballRadius;
      if (this.ballPos.y < minY) {
        this.ballPos.y = minY;
        const impact = Math.abs(this.ballVel.y);
        if (impact > 0.45) {
          this.ballSquash = Math.min(0.32, impact * 0.085);
          this.ballVel.y = impact * 0.68;
          this.ballVel.x *= 0.88;
          this.ballVel.z *= 0.88;
          this.emitBallBounce(Math.min(1, impact / 3.5), onBallBounce);
        } else {
          this.ballVel.y = 0;
          const rollDrag = Math.exp(-dt * 2.2);
          this.ballVel.x *= rollDrag;
          this.ballVel.z *= rollDrag;
          if (Math.hypot(this.ballVel.x, this.ballVel.z) < 0.035) {
            this.ballVel.x = 0;
            this.ballVel.z = 0;
          }
        }
      }

      // Wall & obstacle bounce!
      const wallRes = resolveToyRoomCollision(
        this.ballPos,
        this.ballVel,
        area,
        this.ballRadius,
        0.76,
        dt,
        this.scratchBounce,
      );
      if (wallRes.bounced && wallRes.impactSpeed > 0.4) {
        this.emitBallBounce(Math.min(1, wallRes.impactSpeed / 3.5), onBallBounce);
      }
      if (this.scratchBounce.onSurfaceTop) {
        ballSupportY = this.ballPos.y - this.ballRadius;
      }

      // Exact no-slip world-axis quaternion rolling on INNER `ballMesh` (zero squash twist!)
      rollObjectByVelocity(
        this.ballMesh,
        this.ballVel.x,
        this.ballVel.z,
        dt,
        this.ballRadius,
        this.scratchRollAxis,
        this.scratchRollQuat,
      );
    }

    // Apply elastic bloom, highlight pop, and volume-preserving squash-and-stretch on UNROTATED `ballRoot`!
    const bBloom = evaluateBloomScale(this.ballBloomAge);
    const targetMul = (this.ballHighlighted ? 1.15 : 1.0) * bBloom;
    const airStretch =
      !this.ballCarried && !this.ballHeldByUser ? Math.min(0.11, Math.abs(this.ballVel.y) * 0.025) : 0;
    const sy = Math.max(0.66, 1 - this.ballSquash + airStretch);
    const sxz = 1 / Math.sqrt(sy);
    this.scratchScale.set(
      this.ballBaseScale.x * targetMul * sxz,
      this.ballBaseScale.y * targetMul * sy,
      this.ballBaseScale.z * targetMul * sxz,
    );
    this.ballRoot.scale.lerp(this.scratchScale, 1 - Math.exp(-dt * 18));
    const actualBallScaleY = this.ballRoot.scale.y / Math.max(1e-4, this.ballBaseScale.y);
    this.ballRoot.position.set(
      this.ballPos.x,
      computeGroundedSphereVisualY(this.ballPos.y, ballSupportY, this.ballRadius, actualBallScaleY),
      this.ballPos.z,
    );

    // Lv 7 Musical Rainbow Fetch Ball shimmering color cycle!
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
    this.hideBall();
    disposeObject3DTree(this.ballRoot, { registry, detachFromParent: true });
    this.ballMesh = null;
    this.ballCoreMat = null;
    this.ballStripeMat = null;
  }
}
