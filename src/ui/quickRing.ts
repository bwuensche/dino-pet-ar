import * as THREE from 'three';
import type { ToyManager } from '../render/toys.ts';
import type { DinoActor } from '../render/dinoActor.ts';

export type QuickRingAction = 'berry' | 'biscuit' | 'pepper' | 'ball' | 'firefly' | 'trick' | 'wearable';

interface RingSlot {
  kind: QuickRingAction;
  group: THREE.Group;
  halo: THREE.Mesh;
  icon: THREE.Object3D;
  baseLocalPos: THREE.Vector3;
}

const SLOT_ORDER: QuickRingAction[] = ['berry', 'biscuit', 'pepper', 'ball', 'firefly', 'trick', 'wearable'];
const RING_RADIUS = 0.105;

/**
 * Palm-Up 3D Quick Ring for Meta Quest 3 AR (zero reading needed!).
 * Floats ~11cm above the user's upturned palm (or left controller) with 7 glowing
 * miniature 3D icons: Berry, Biscuit, Spicy Pepper, Fetch Ball, Firefly, Tricks Star, and Wearables Crown!
 */
export class QuickRing3D {
  public readonly root = new THREE.Group();
  private readonly slots: RingSlot[] = [];
  private readonly scratchWorld = new THREE.Vector3();
  private openAmount = 0;
  private isOpenTarget = false;
  private clock = 0;
  private hoveredKind: QuickRingAction | null = null;

  constructor(scene: THREE.Scene, toys: ToyManager, dinoActor?: DinoActor) {
    this.root.name = 'palm_quick_ring_3d';
    this.root.visible = false;

    const ringGeo = new THREE.TorusGeometry(RING_RADIUS, 0.0035, 10, 44);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x62d9cb,
      transparent: true,
      opacity: 0.65,
    });
    this.root.add(new THREE.Mesh(ringGeo, ringMat));

    const haloGeo = new THREE.SphereGeometry(0.028, 12, 10);

    SLOT_ORDER.forEach((kind, idx) => {
      const angle = (idx / SLOT_ORDER.length) * Math.PI * 2 - Math.PI * 0.5;
      const lx = Math.cos(angle) * RING_RADIUS;
      const lz = Math.sin(angle) * RING_RADIUS;

      const slotGroup = new THREE.Group();
      slotGroup.position.set(lx, 0.012, lz);

      const haloColor =
        kind === 'pepper'
          ? 0xff7043
          : kind === 'firefly' || kind === 'trick'
            ? 0xffe478
            : kind === 'wearable'
              ? 0xf4a261
              : 0x7be6da;

      const haloMat = new THREE.MeshBasicMaterial({
        color: haloColor,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      slotGroup.add(halo);

      let icon: THREE.Object3D;
      if (kind === 'trick') {
        icon = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.022, 0),
          new THREE.MeshStandardMaterial({
            color: 0xffd84d,
            emissive: 0xd99b1e,
            emissiveIntensity: 0.45,
            roughness: 0.25,
          }),
        );
      } else if (kind === 'wearable') {
        const crown = dinoActor?.cloneWearableIcon('golden_crown');
        icon =
          crown ??
          new THREE.Mesh(
            new THREE.ConeGeometry(0.02, 0.028, 8),
            new THREE.MeshStandardMaterial({ color: 0xf7c948, roughness: 0.3 }),
          );
        icon.scale.setScalar(0.65);
      } else {
        icon = toys.cloneIcon(kind);
        icon.scale.setScalar(kind === 'ball' ? 0.46 : 0.64);
      }
      slotGroup.add(icon);

      this.root.add(slotGroup);
      this.slots.push({
        kind,
        group: slotGroup,
        halo,
        icon,
        baseLocalPos: new THREE.Vector3(lx, 0.012, lz),
      });
    });

    scene.add(this.root);
  }

  public setTargetPose(open: boolean, palmPos?: THREE.Vector3, lookAtPos?: THREE.Vector3): void {
    this.isOpenTarget = open;
    if (open && palmPos) {
      this.root.position.set(palmPos.x, palmPos.y + 0.11, palmPos.z);
      if (lookAtPos) {
        const dx = lookAtPos.x - palmPos.x;
        const dz = lookAtPos.z - palmPos.z;
        this.root.rotation.set(0.28, Math.atan2(dx, dz), 0);
      }
    }
  }

  public isVisible(): boolean {
    return this.openAmount > 0.25;
  }

  public hitTestSlotWithDist(worldPoint: THREE.Vector3): { kind: QuickRingAction; dist: number } | null {
    if (!this.isVisible()) return null;
    let best: QuickRingAction | null = null;
    let bestDist = 0.068;

    for (const slot of this.slots) {
      slot.group.getWorldPosition(this.scratchWorld);
      const d = worldPoint.distanceTo(this.scratchWorld);
      if (d < bestDist) {
        bestDist = d;
        best = slot.kind;
      }
    }
    this.hoveredKind = best;
    return best ? { kind: best, dist: bestDist } : null;
  }

  public hitTestSlot(worldPoint: THREE.Vector3): QuickRingAction | null {
    return this.hitTestSlotWithDist(worldPoint)?.kind ?? null;
  }

  public update(dt: number): void {
    this.clock += dt;
    const target = this.isOpenTarget ? 1 : 0;
    this.openAmount += (target - this.openAmount) * (1 - Math.exp(-dt * 12));

    if (this.openAmount < 0.02) {
      this.root.visible = false;
      this.hoveredKind = null;
      return;
    }

    this.root.visible = true;
    this.root.scale.setScalar(this.openAmount);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const hovered = slot.kind === this.hoveredKind;
      slot.icon.rotation.y = this.clock * 1.6 + i;
      slot.group.position.y = slot.baseLocalPos.y + Math.sin(this.clock * 3.2 + i) * 0.005;
      const targetScale = hovered ? 1.32 : 1.0;
      slot.group.scale.lerp(this.scratchWorld.set(targetScale, targetScale, targetScale), 1 - Math.exp(-dt * 14));
      const mat = slot.halo.material as THREE.MeshBasicMaterial;
      mat.opacity = hovered ? 0.5 : 0.2;
    }
  }
}
