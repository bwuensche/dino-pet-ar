import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BallStimulus, FireflyStimulus, TreatStimulus, TreatType } from '../core/petBrain.ts';
import { isPointInBlockedGrid, type RoomPlayArea } from '../core/roomGraph.ts';

export type ToyIconKind = 'berry' | 'biscuit' | 'pepper' | 'ball' | 'firefly';

const NODE_BY_KIND: Record<ToyIconKind, string> = {
  berry: 'toy_berry',
  biscuit: 'toy_biscuit',
  pepper: 'toy_pepper',
  ball: 'toy_ball',
  firefly: 'toy_firefly',
};

const MAX_INDOOR_THROW_SPEED = 4.4;
const GRAVITY = -7.8;

/**
 * Loads public/assets/models/toys.glb and simulates active treats, room-bouncing fetch ball,
 * and floating prehistoric firefly with zero per-frame allocations.
 */
export class ToyManager {
  private readonly scene: THREE.Scene;
  private readonly prototypes = new Map<ToyIconKind, THREE.Object3D>();

  // Active treat instance
  private treatGroup = new THREE.Group();
  private treatMeshes = new Map<TreatType, THREE.Object3D>();
  private treatActive = false;
  private treatHeld = false;
  private treatType: TreatType = 'berry';
  private treatPos = new THREE.Vector3();
  private treatVel = new THREE.Vector3();

  // Active fetch ball instance
  private ballMesh: THREE.Object3D | null = null;
  private ballBaseScale = new THREE.Vector3(1, 1, 1);
  private ballActive = false;
  private ballFetchable = false;
  private ballCarried = false;
  private ballHeldByUser = false;
  private ballHighlighted = false;
  private ballPos = new THREE.Vector3();
  private ballVel = new THREE.Vector3();
  private readonly ballRadius = 0.048;
  private readonly scratchRayDiff = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();

  // Active floating firefly instance
  private fireflyMesh: THREE.Object3D | null = null;
  private fireflyLight: THREE.PointLight;
  private fireflyActive = false;
  private fireflyPos = new THREE.Vector3();
  private fireflyTarget = new THREE.Vector3();
  private fireflyClock = 0;
  private trailTimer = 0;

  // Callbacks
  public onBallBounce?: (intensity: number) => void;
  public onFireflyTrail?: (pos: THREE.Vector3) => void;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.treatGroup.visible = false;
    this.scene.add(this.treatGroup);

    this.fireflyLight = new THREE.PointLight(0xffe478, 0.9, 1.4, 2);
    this.fireflyLight.visible = false;
    this.scene.add(this.fireflyLight);
  }

  public async load(url = '/assets/models/toys.glb'): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    for (const [kind, nodeName] of Object.entries(NODE_BY_KIND) as Array<[ToyIconKind, string]>) {
      const found = gltf.scene.getObjectByName(nodeName);
      if (found) {
        this.prototypes.set(kind, found);
      }
    }

    for (const t of ['berry', 'biscuit', 'pepper'] as TreatType[]) {
      const proto = this.prototypes.get(t);
      if (proto) {
        const clone = proto.clone(true);
        clone.visible = false;
        this.treatMeshes.set(t, clone);
        this.treatGroup.add(clone);
      }
    }

    const ballProto = this.prototypes.get('ball');
    if (ballProto) {
      this.ballMesh = ballProto.clone(true);
      this.ballBaseScale.copy(this.ballMesh.scale);
      this.ballMesh.visible = false;
      this.scene.add(this.ballMesh);
    }

    const flyProto = this.prototypes.get('firefly');
    if (flyProto) {
      this.fireflyMesh = flyProto.clone(true);
      this.fireflyMesh.visible = false;
      this.scene.add(this.fireflyMesh);
    }
  }

  public cloneIcon(kind: ToyIconKind): THREE.Object3D {
    const proto = this.prototypes.get(kind);
    if (proto) {
      return proto.clone(true);
    }
    return new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x45b7aa }),
    );
  }

  // ---- Treats (Berry, Dino-Biscuit, Spicy Volcano Pepper) ----
  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    const wasActiveAndSame = this.treatActive && this.treatType === type;
    this.treatType = type;
    this.treatActive = true;
    this.treatHeld = true;
    if (wasActiveAndSame && dt > 0 && this.treatPos.distanceTo(worldPos) > 0.025) {
      this.treatPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.treatPos.copy(worldPos);
    }
    this.treatVel.set(0, 0, 0);
    this.syncTreatMeshVisibility();
  }

  public isTreatGrabbable(): boolean {
    return this.treatActive && !this.treatHeld;
  }

  public getActiveTreatType(): TreatType {
    return this.treatType;
  }

  public getTreatPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.treatPos);
  }

  public hitTestTreatPoint(worldPoint: THREE.Vector3, radius = 0.18): boolean {
    return this.isTreatGrabbable() && worldPoint.distanceTo(this.treatPos) <= radius;
  }

  public tossTreat(type: TreatType, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.treatType = type;
    this.treatActive = true;
    this.treatHeld = false;
    this.treatPos.copy(origin);
    this.treatVel.copy(velocity);
    if (this.treatVel.length() > MAX_INDOOR_THROW_SPEED) {
      this.treatVel.setLength(MAX_INDOOR_THROW_SPEED);
    }
    this.syncTreatMeshVisibility();
  }

  public spawnTreatOnFloor(type: TreatType, targetX: number, floorY: number, targetZ: number): void {
    // Toss in a cute short arc from slightly above the target spot so it bounces happily onto the floor
    this.treatType = type;
    this.treatActive = true;
    this.treatHeld = false;
    this.treatPos.set(targetX, floorY + 0.42, targetZ);
    this.treatVel.set((Math.random() - 0.5) * 0.25, 0.85, (Math.random() - 0.5) * 0.25);
    this.syncTreatMeshVisibility();
  }

  public consumeTreat(): void {
    this.treatActive = false;
    this.treatHeld = false;
    this.treatGroup.visible = false;
  }

  private syncTreatMeshVisibility(): void {
    this.treatGroup.visible = this.treatActive;
    for (const [t, mesh] of this.treatMeshes.entries()) {
      mesh.visible = t === this.treatType;
    }
    this.treatGroup.position.copy(this.treatPos);
  }

  public getTreatStimulus(): TreatStimulus | null {
    if (!this.treatActive) return null;
    return {
      type: this.treatType,
      x: this.treatPos.x,
      y: this.treatPos.y,
      z: this.treatPos.z,
      held: this.treatHeld,
    };
  }

  // ---- Room-Bouncing Fetch Ball ----
  public holdBall(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.ballActive;
    this.ballActive = true;
    this.ballFetchable = false;
    this.ballCarried = false;
    this.ballHeldByUser = true;
    this.ballHighlighted = false;
    // Smooth magnetic zip-in when grabbed from the floor!
    if (wasActive && dt > 0 && this.ballPos.distanceTo(worldPos) > 0.025) {
      this.ballPos.lerp(worldPos, 1 - Math.exp(-dt * 24));
    } else {
      this.ballPos.copy(worldPos);
    }
    this.ballVel.set(0, 0, 0);
    if (this.ballMesh) {
      this.ballMesh.visible = true;
      this.ballMesh.position.copy(this.ballPos);
    }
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
      this.ballMesh.visible = true;
      this.ballMesh.position.copy(this.ballPos);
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
    if (this.ballMesh) this.ballMesh.visible = false;
  }

  public getBallStimulus(): BallStimulus | null {
    if (!this.ballActive || this.ballHeldByUser || (!this.ballFetchable && !this.ballCarried)) return null;
    return {
      active: this.ballActive,
      carried: this.ballCarried,
      x: this.ballPos.x,
      y: this.ballPos.y,
      z: this.ballPos.z,
    };
  }

  public isBallActive(): boolean {
    return this.ballActive;
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initialPos?: THREE.Vector3): void {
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
    // Zip cheerfully a short distance away when pounced on!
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
    return {
      active: true,
      x: this.fireflyPos.x,
      y: this.fireflyPos.y,
      z: this.fireflyPos.z,
    };
  }

  public getFireflyPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.fireflyPos);
  }

  public update(dt: number, area: RoomPlayArea, dinoMouthWorld: THREE.Vector3): void {
    // 1. Update Treat physics
    if (this.treatActive) {
      if (!this.treatHeld) {
        this.treatVel.y += GRAVITY * dt;
        this.treatPos.addScaledVector(this.treatVel, dt);
        const minY = area.floorY + 0.032;
        if (this.treatPos.y < minY) {
          this.treatPos.y = minY;
          if (Math.abs(this.treatVel.y) > 0.35) {
            this.treatVel.y = -this.treatVel.y * 0.42;
            this.treatVel.x *= 0.72;
            this.treatVel.z *= 0.72;
          } else {
            this.treatVel.set(0, 0, 0);
          }
        }
        this.bounceAgainstRoomWalls(this.treatPos, this.treatVel, area, 0.035, 0.5, false);
      }
      this.treatGroup.position.copy(this.treatPos);
      this.treatGroup.rotation.y += dt * 1.8;
    }

    // 2. Update Fetch Ball physics (or lock to socket_mouth while carried!)
    if (this.ballActive && this.ballMesh) {
      if (this.ballCarried) {
        this.ballPos.copy(dinoMouthWorld);
        this.ballMesh.position.copy(this.ballPos);
      } else if (!this.ballHeldByUser) {
        this.ballVel.y += GRAVITY * dt;
        this.ballPos.addScaledVector(this.ballVel, dt);

        // Floor bounce
        const minY = area.floorY + this.ballRadius;
        if (this.ballPos.y < minY) {
          this.ballPos.y = minY;
          const impact = Math.abs(this.ballVel.y);
          if (impact > 0.45) {
            this.ballVel.y = impact * 0.68;
            this.ballVel.x *= 0.88;
            this.ballVel.z *= 0.88;
            this.onBallBounce?.(Math.min(1, impact / 3.5));
          } else {
            this.ballVel.y = 0;
            const rollDrag = Math.exp(-dt * 2.2);
            this.ballVel.x *= rollDrag;
            this.ballVel.z *= rollDrag;
          }
        }

        // Wall & obstacle bounce!
        this.bounceAgainstRoomWalls(this.ballPos, this.ballVel, area, this.ballRadius, 0.76, true);

        // Visual spin proportional to horizontal velocity
        this.ballMesh.rotation.x += this.ballVel.z * dt * 14;
        this.ballMesh.rotation.z -= this.ballVel.x * dt * 14;
        this.ballMesh.position.copy(this.ballPos);
      }

      // Subtle inviting scale pop when user's hand or ray targets the floor ball!
      const targetMul = this.ballHighlighted ? 1.15 : 1.0;
      this.scratchScale.copy(this.ballBaseScale).multiplyScalar(targetMul);
      this.ballMesh.scale.lerp(this.scratchScale, 1 - Math.exp(-dt * 14));
    }

    // 3. Update Floating Firefly
    if (this.fireflyActive && this.fireflyMesh) {
      this.fireflyClock += dt;
      const follow = 1 - Math.exp(-dt * 6.5);
      this.fireflyPos.lerp(this.fireflyTarget, follow);
      const bobY = Math.sin(this.fireflyClock * 6.5) * 0.022;
      const swayX = Math.cos(this.fireflyClock * 4.2) * 0.016;
      this.fireflyMesh.position.set(this.fireflyPos.x + swayX, this.fireflyPos.y + bobY, this.fireflyPos.z);
      this.fireflyMesh.rotation.y += dt * 3.5;
      this.fireflyMesh.rotation.z = Math.sin(this.fireflyClock * 24) * 0.14;
      this.fireflyLight.position.copy(this.fireflyMesh.position);

      this.trailTimer += dt;
      if (this.trailTimer >= 0.09) {
        this.trailTimer = 0;
        this.onFireflyTrail?.(this.fireflyMesh.position);
      }
    }
  }

  private bounceAgainstRoomWalls(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    area: RoomPlayArea,
    radius: number,
    restitution: number,
    emitSound: boolean,
  ): void {
    const minX = area.centerX - area.halfWidth + radius;
    const maxX = area.centerX + area.halfWidth - radius;
    const minZ = area.centerZ - area.halfDepth + radius;
    const maxZ = area.centerZ + area.halfDepth - radius;

    let bounced = false;
    let speed = 0;

    if (pos.x < minX) {
      pos.x = minX;
      speed = Math.max(speed, Math.abs(vel.x));
      vel.x = Math.abs(vel.x) * restitution;
      bounced = true;
    } else if (pos.x > maxX) {
      pos.x = maxX;
      speed = Math.max(speed, Math.abs(vel.x));
      vel.x = -Math.abs(vel.x) * restitution;
      bounced = true;
    }

    if (pos.z < minZ) {
      pos.z = minZ;
      speed = Math.max(speed, Math.abs(vel.z));
      vel.z = Math.abs(vel.z) * restitution;
      bounced = true;
    } else if (pos.z > maxZ) {
      pos.z = maxZ;
      speed = Math.max(speed, Math.abs(vel.z));
      vel.z = -Math.abs(vel.z) * restitution;
      bounced = true;
    }

    // Bounce off furniture AABBs (sofa, table): bounce vertically off top cushion OR horizontally off sides!
    for (const obs of area.obstacles) {
      const obsTop = area.floorY + (obs.height ?? 0.6);
      if (
        pos.x > obs.minX - radius &&
        pos.x < obs.maxX + radius &&
        pos.z > obs.minZ - radius &&
        pos.z < obs.maxZ + radius
      ) {
        if (pos.y - radius >= obsTop - 0.09 && pos.y - radius <= obsTop + 0.04 && vel.y <= 0) {
          pos.y = obsTop + radius;
          const impact = Math.abs(vel.y);
          if (impact > 0.35) {
            vel.y = impact * 0.62;
            speed = Math.max(speed, impact);
            bounced = true;
          } else {
            vel.y = 0;
          }
          continue;
        }
        if (pos.y - radius > obsTop) continue;
        const dLeft = Math.abs(pos.x - (obs.minX - radius));
        const dRight = Math.abs(obs.maxX + radius - pos.x);
        const dNear = Math.abs(pos.z - (obs.minZ - radius));
        const dFar = Math.abs(obs.maxZ + radius - pos.z);
        const m = Math.min(dLeft, dRight, dNear, dFar);
        if (m === dLeft) {
          pos.x = obs.minX - radius;
          speed = Math.max(speed, Math.abs(vel.x));
          vel.x = -Math.abs(vel.x) * restitution;
        } else if (m === dRight) {
          pos.x = obs.maxX + radius;
          speed = Math.max(speed, Math.abs(vel.x));
          vel.x = Math.abs(vel.x) * restitution;
        } else if (m === dNear) {
          pos.z = obs.minZ - radius;
          speed = Math.max(speed, Math.abs(vel.z));
          vel.z = -Math.abs(vel.z) * restitution;
        } else {
          pos.z = obs.maxZ + radius;
          speed = Math.max(speed, Math.abs(vel.z));
          vel.z = Math.abs(vel.z) * restitution;
        }
        bounced = true;
      }
    }

    // Also bounce cleanly off Quest 3 BlockedGrid walls & furniture cells!
    if (
      area.blockedGrid &&
      pos.y - radius < area.floorY + 0.58 &&
      isPointInBlockedGrid(area.blockedGrid, pos.x, pos.z)
    ) {
      const g = area.blockedGrid;
      const step = g.cellSize;
      const hitX = isPointInBlockedGrid(g, pos.x + Math.sign(vel.x || 1) * step, pos.z);
      const hitZ = isPointInBlockedGrid(g, pos.x, pos.z + Math.sign(vel.z || 1) * step);
      speed = Math.max(speed, Math.hypot(vel.x, vel.z));
      if (hitX || !hitZ) {
        vel.x = -vel.x * restitution;
        pos.x += Math.sign(vel.x) * step * 0.45;
      }
      if (hitZ || !hitX) {
        vel.z = -vel.z * restitution;
        pos.z += Math.sign(vel.z) * step * 0.45;
      }
      bounced = true;
    }

    if (bounced && emitSound && speed > 0.4) {
      this.onBallBounce?.(Math.min(1, speed / 3.5));
    }
  }
}
