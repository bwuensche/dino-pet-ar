/**
 * Three.js visual renderer for the 4-slot Picnic Treat Pool (`TreatPoolSim`).
 * Manages sculpted KTX2 bite-stage meshes (`whole -> bite_1 -> bite_2`), iridescent fish,
 * elastic bloom/bounce squash, and clean GPU disposal.
 */

import * as THREE from 'three';
import type { TreatType } from '../../core/domain/gimmickTypes.ts';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { MAX_ACTIVE_TREATS, TreatPoolSim } from '../../core/sims/treatPoolSim.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { applyIridescenceToObject, enableCastShadow } from './toyShaders.ts';

const ALL_TREAT_TYPES: readonly TreatType[] = ['berry', 'biscuit', 'pepper', 'fish', 'fern', 'leaf_branch'];

const TREAT_BITE_STAGE_NODES: Record<TreatType, readonly string[]> = {
  berry: ['toy_berry_bite_1', 'toy_berry_bite_2'],
  biscuit: ['toy_biscuit_bite_1', 'toy_biscuit_bite_2'],
  pepper: ['toy_pepper_bite_1'],
  fish: ['toy_fish_bite_1'],
  fern: ['toy_fern_bite_1', 'toy_fern_bite_2'],
  leaf_branch: ['toy_leaf_branch_bite_1', 'toy_leaf_branch_bite_2'],
};

interface TreatVisualSlot {
  group: THREE.Group;
  meshes: Map<TreatType, THREE.Object3D>;
  /** Sculpted bite-stage mesh arrays `[whole, bite_1, bite_2?]` per TreatType. */
  biteMeshes: Map<TreatType, THREE.Object3D[]>;
  lastType: TreatType | null;
  lastBiteStage: number;
}

export class TreatRenderer {
  private readonly sim: TreatPoolSim;
  private readonly visuals: TreatVisualSlot[] = [];

  constructor(scene: THREE.Scene, sim: TreatPoolSim = new TreatPoolSim()) {
    this.sim = sim;
    for (let i = 0; i < MAX_ACTIVE_TREATS; i++) {
      const group = new THREE.Group();
      group.name = `treat_slot_${i}`;
      group.visible = false;
      scene.add(group);
      this.visuals.push({
        group,
        meshes: new Map<TreatType, THREE.Object3D>(),
        biteMeshes: new Map<TreatType, THREE.Object3D[]>(),
        lastType: null,
        lastBiteStage: -1,
      });
    }
  }

  public mountPrototypes(
    prototypes: ReadonlyMap<string, THREE.Object3D>,
    extraPrototypes: ReadonlyMap<string, THREE.Object3D>,
  ): void {
    for (let s = 0; s < this.visuals.length; s++) {
      const vis = this.visuals[s];
      vis.lastType = null;
      vis.lastBiteStage = -1;
      for (let ti = 0; ti < ALL_TREAT_TYPES.length; ti++) {
        const t = ALL_TREAT_TYPES[ti];
        const proto = prototypes.get(t);
        if (proto) {
          const clone = proto.clone(true);
          if (t === 'fish') {
            applyIridescenceToObject(clone, 0.72, 1.35, 160, 420);
          }
          enableCastShadow(clone);
          clone.visible = false;
          vis.meshes.set(t, clone);
          vis.group.add(clone);
        } else if (t === 'leaf_branch') {
          const fallbackBranch = new THREE.Mesh(
            new THREE.ConeGeometry(0.036, 0.1, 8),
            new THREE.MeshStandardMaterial({ color: 0x3fc76b, roughness: 0.44 }),
          );
          fallbackBranch.castShadow = true;
          fallbackBranch.visible = false;
          vis.meshes.set('leaf_branch', fallbackBranch);
          vis.group.add(fallbackBranch);
        } else if (t === 'fish') {
          const fallbackFish = new THREE.Mesh(
            new THREE.SphereGeometry(0.036, 12, 8),
            new THREE.MeshStandardMaterial({ color: 0xa6d8ee, metalness: 0.7, roughness: 0.2 }),
          );
          fallbackFish.scale.set(0.55, 0.72, 1.55);
          fallbackFish.castShadow = true;
          fallbackFish.visible = false;
          vis.meshes.set('fish', fallbackFish);
          vis.group.add(fallbackFish);
        } else if (t === 'fern') {
          const fallbackFern = new THREE.Mesh(
            new THREE.ConeGeometry(0.032, 0.085, 8),
            new THREE.MeshStandardMaterial({ color: 0x45b85a, roughness: 0.45 }),
          );
          fallbackFern.castShadow = true;
          fallbackFern.visible = false;
          vis.meshes.set('fern', fallbackFern);
          vis.group.add(fallbackFern);
        }

        // Populate sculpted bite-stage meshes `[whole, bite_1, bite_2?]` sharing the same KTX2 atlas!
        const wholeMesh = vis.meshes.get(t);
        if (wholeMesh) {
          const stages: THREE.Object3D[] = [wholeMesh];
          const biteNames = TREAT_BITE_STAGE_NODES[t];
          for (let b = 0; b < biteNames.length; b++) {
            const biteProto = extraPrototypes.get(biteNames[b]);
            if (biteProto) {
              const biteClone = biteProto.clone(true);
              enableCastShadow(biteClone);
              biteClone.visible = false;
              vis.group.add(biteClone);
              stages.push(biteClone);
            }
          }
          vis.biteMeshes.set(t, stages);
        }
      }
    }
  }

  private syncSlotMeshStage(vis: TreatVisualSlot, type: TreatType, biteStage: number): void {
    if (vis.lastType === type && vis.lastBiteStage === biteStage) return;
    vis.lastType = type;
    vis.lastBiteStage = biteStage;

    for (let ti = 0; ti < ALL_TREAT_TYPES.length; ti++) {
      const t = ALL_TREAT_TYPES[ti];
      const stages = vis.biteMeshes.get(t);
      if (!stages) continue;
      const isType = t === type;
      const clampedStage = Math.max(0, Math.min(stages.length - 1, biteStage));
      for (let s = 0; s < stages.length; s++) {
        stages[s].visible = isType && s === clampedStage;
      }
    }
    if (!vis.biteMeshes.has(type)) {
      for (let ti = 0; ti < ALL_TREAT_TYPES.length; ti++) {
        const t = ALL_TREAT_TYPES[ti];
        const mesh = vis.meshes.get(t);
        if (mesh) {
          mesh.visible = t === type;
        }
      }
    }
  }

  public hideAll(): void {
    for (let i = 0; i < this.visuals.length; i++) {
      this.visuals[i].group.visible = false;
    }
  }

  public sync(): void {
    for (let i = 0; i < this.sim.slots.length; i++) {
      const slot = this.sim.slots[i];
      const vis = this.visuals[i];
      if (!slot.active) {
        if (vis.group.visible) vis.group.visible = false;
        continue;
      }
      vis.group.visible = true;
      this.syncSlotMeshStage(vis, slot.type, slot.biteStage);
      vis.group.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
      const tBloom = evaluateBloomScale(slot.bloomAge);
      const swallowShrink =
        slot.midAirSwallowTimer > 0 && slot.midAirSwallowTimer < 0.12
          ? Math.max(0.08, slot.midAirSwallowTimer / 0.12)
          : 1;
      const bitePulse = (1 + Math.sin(slot.biteBounce * Math.PI) * 0.14) * swallowShrink;
      const sy = Math.max(0.65, 1 - slot.squash);
      const sxz = 1 / Math.sqrt(sy);
      vis.group.scale.set(tBloom * bitePulse * sxz, tBloom * bitePulse * sy, tBloom * bitePulse * sxz);
      vis.group.rotation.set(slot.rot.x, slot.rot.y, slot.rot.z);
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideAll();
    for (let i = 0; i < this.visuals.length; i++) {
      const vis = this.visuals[i];
      disposeObject3DTree(vis.group, { registry, detachFromParent: true });
      vis.meshes.clear();
      vis.biteMeshes.clear();
      vis.lastType = null;
      vis.lastBiteStage = -1;
    }
  }
}
