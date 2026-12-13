/**
 * Three.js visual renderer for the 4-slot Picnic Treat Pool (`TreatPoolSim`).
 * Manages sculpted KTX2 bite-stage meshes (`whole -> bite_1 -> bite_2`), iridescent fish,
 * elastic bloom/bounce squash, mouth-anchor syncing, and clean GPU disposal.
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type { TreatStimulus, TreatType } from '../../core/brain/petBrain.ts';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { MAX_ACTIVE_TREATS, TreatPoolSim, type TreatSlotState } from '../../core/sims/treatPoolSim.ts';
import {
  applyIridescenceToObject,
  disposeObject3DTree,
  enableCastShadow,
  type ToyGpuDisposalRegistry,
} from '../toyShaders.ts';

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
}

export class TreatRenderer {
  private readonly sim = new TreatPoolSim();
  private readonly visuals: TreatVisualSlot[] = [];
  private readonly scratchFishTrailPos = new THREE.Vector3();
  private activeFishTrailCb: ((pos: THREE.Vector3) => void) | undefined;

  // Hoisted zero-GC callback passed to `TreatPoolSim.step()`
  private readonly handleFishTrail = (slot: TreatSlotState): void => {
    if (!this.activeFishTrailCb) return;
    this.scratchFishTrailPos.set(slot.pos.x, slot.pos.y, slot.pos.z);
    this.activeFishTrailCb(this.scratchFishTrailPos);
  };

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < MAX_ACTIVE_TREATS; i++) {
      const group = new THREE.Group();
      group.name = `treat_slot_${i}`;
      group.visible = false;
      scene.add(group);
      this.visuals.push({
        group,
        meshes: new Map<TreatType, THREE.Object3D>(),
        biteMeshes: new Map<TreatType, THREE.Object3D[]>(),
      });
    }
  }

  public mountPrototypes(
    prototypes: ReadonlyMap<string, THREE.Object3D>,
    extraPrototypes: ReadonlyMap<string, THREE.Object3D>,
  ): void {
    for (let s = 0; s < this.visuals.length; s++) {
      const vis = this.visuals[s];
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

  private syncAllVisibilities(): void {
    for (let i = 0; i < this.sim.slots.length; i++) {
      this.syncSlotVisibility(i);
    }
  }

  private syncSlotVisibility(index: number): void {
    const slot = this.sim.slots[index];
    const vis = this.visuals[index];
    vis.group.visible = slot.active;
    if (!slot.active) return;

    for (let ti = 0; ti < ALL_TREAT_TYPES.length; ti++) {
      const t = ALL_TREAT_TYPES[ti];
      const stages = vis.biteMeshes.get(t);
      if (!stages) continue;
      const isType = t === slot.type;
      const clampedStage = Math.max(0, Math.min(stages.length - 1, slot.biteStage));
      for (let s = 0; s < stages.length; s++) {
        stages[s].visible = isType && s === clampedStage;
      }
    }
    if (!vis.biteMeshes.has(slot.type)) {
      for (let ti = 0; ti < ALL_TREAT_TYPES.length; ti++) {
        const t = ALL_TREAT_TYPES[ti];
        const mesh = vis.meshes.get(t);
        if (mesh) {
          mesh.visible = t === slot.type;
        }
      }
    }
    vis.group.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
  }

  private indexOfSlot(slot: TreatSlotState): number {
    for (let i = 0; i < this.sim.slots.length; i++) {
      if (this.sim.slots[i] === slot) return i;
    }
    return -1;
  }

  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    this.sim.holdTreat(type, worldPos.x, worldPos.y, worldPos.z, dt);
    this.syncAllVisibilities();
  }

  public isTreatGrabbable(): boolean {
    return this.sim.isTreatGrabbable();
  }

  public getActiveTreatType(): TreatType {
    return this.sim.getActiveTreatType();
  }

  public getTreatPosition(out: THREE.Vector3): THREE.Vector3 {
    const p = this.sim.slots[0].pos;
    return out.set(p.x, p.y, p.z);
  }

  public hitTestTreatPoint(worldPoint: THREE.Vector3, radius = 0.18): boolean {
    return this.sim.hitTestTreatPoint(worldPoint.x, worldPoint.y, worldPoint.z, radius);
  }

  public tossTreat(type: TreatType, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.sim.tossTreat(type, origin.x, origin.y, origin.z, velocity.x, velocity.y, velocity.z);
    this.syncAllVisibilities();
  }

  public launchFishArc(origin: THREE.Vector3, target: THREE.Vector3): void {
    this.sim.launchFishArc(origin.x, origin.y, origin.z, target.x, target.y, target.z);
    this.syncAllVisibilities();
  }

  public spawnTreatOnFloor(type: TreatType, targetX: number, floorY: number, targetZ: number): void {
    this.sim.spawnTreatOnFloor(type, targetX, floorY, targetZ);
    this.syncAllVisibilities();
  }

  public spawnPicnicScatter(
    origin: THREE.Vector3,
    forwardXZ: THREE.Vector3,
    speciesIds: readonly SpeciesId[],
    area: RoomPlayArea,
  ): number {
    const count = this.sim.spawnPicnicScatter(
      origin.x,
      origin.y,
      origin.z,
      forwardXZ.x,
      forwardXZ.z,
      speciesIds,
      area,
    );
    this.syncAllVisibilities();
    return count;
  }

  public claimTreatForEating(treatId: number | undefined, speciesId: SpeciesId, keepHeld = false): boolean {
    const slot = this.sim.claimTreatForEating(treatId, speciesId, keepHeld);
    if (!slot) return false;
    const idx = this.indexOfSlot(slot);
    if (idx >= 0) this.syncSlotVisibility(idx);
    return true;
  }

  public advanceTreatBite(treatId: number | undefined, biteStage: number, attachToMouth: boolean): boolean {
    const existing = this.sim.findSlot(treatId);
    if (!existing || !existing.active) return false;
    const idx = this.indexOfSlot(existing);
    const stages = idx >= 0 ? this.visuals[idx].biteMeshes.get(existing.type) : undefined;
    const maxStage = stages ? Math.max(0, stages.length - 1) : 0;
    const updated = this.sim.advanceTreatBite(treatId, biteStage, maxStage, attachToMouth);
    if (!updated) return false;
    if (idx >= 0) this.syncSlotVisibility(idx);
    return true;
  }

  public startMidAirFishSwallow(treatId: number | undefined, speciesId: SpeciesId): boolean {
    const slot = this.sim.startMidAirFishSwallow(treatId, speciesId);
    if (!slot) return false;
    const idx = this.indexOfSlot(slot);
    if (idx >= 0) this.syncSlotVisibility(idx);
    return true;
  }

  public syncEatenTreatMouthAnchor(
    speciesId: SpeciesId,
    mouthPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dt: number,
  ): void {
    this.sim.syncEatenTreatMouthAnchor(
      speciesId,
      mouthPos.x,
      mouthPos.y,
      mouthPos.z,
      forwardDir.x,
      forwardDir.y,
      forwardDir.z,
      dt,
    );
    for (let i = 0; i < this.sim.slots.length; i++) {
      const slot = this.sim.slots[i];
      const vis = this.visuals[i];
      if (!slot.active) {
        if (vis.group.visible) vis.group.visible = false;
        continue;
      }
      if (slot.beingEatenBy === speciesId && slot.eatenAttachedToMouth && !slot.held) {
        vis.group.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
        vis.group.rotation.set(slot.rot.x, slot.rot.y, slot.rot.z);
      }
    }
  }

  public finishEatenTreatsBy(speciesId: SpeciesId, includeMidAirSwallow = false): void {
    this.sim.finishEatenTreatsBy(speciesId, includeMidAirSwallow);
    this.syncAllVisibilities();
  }

  public consumeTreat(treatId?: number): void {
    this.sim.consumeTreat(treatId);
    this.syncAllVisibilities();
  }

  public getActiveTreatCount(): number {
    return this.sim.getActiveTreatCount();
  }

  public getTreatStimulus(): TreatStimulus | null {
    return this.sim.getTreatStimulus();
  }

  public getTreatStimulusForSpecies(speciesId: SpeciesId): TreatStimulus | null {
    return this.sim.getTreatStimulusForSpecies(speciesId);
  }

  public update(dt: number, area: RoomPlayArea, onFishTrail?: (pos: THREE.Vector3) => void): void {
    this.activeFishTrailCb = onFishTrail;
    this.sim.step(dt, area, this.handleFishTrail);
    this.activeFishTrailCb = undefined;

    for (let i = 0; i < this.sim.slots.length; i++) {
      const slot = this.sim.slots[i];
      const vis = this.visuals[i];
      if (!slot.active) {
        if (vis.group.visible) vis.group.visible = false;
        continue;
      }
      vis.group.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
      const tBloom = evaluateBloomScale(slot.bloomAge);
      const bitePulse = 1 + Math.sin(slot.biteBounce * Math.PI) * 0.14;
      const sy = Math.max(0.65, 1 - slot.squash);
      const sxz = 1 / Math.sqrt(sy);
      vis.group.scale.set(tBloom * bitePulse * sxz, tBloom * bitePulse * sy, tBloom * bitePulse * sxz);
      if (!slot.eatenAttachedToMouth) {
        vis.group.rotation.set(slot.rot.x, slot.rot.y, slot.rot.z);
      }
    }
  }

  public dispose(registry: ToyGpuDisposalRegistry): void {
    this.sim.clearAll();
    for (let i = 0; i < this.visuals.length; i++) {
      const vis = this.visuals[i];
      disposeObject3DTree(vis.group, registry, true);
      vis.meshes.clear();
      vis.biteMeshes.clear();
    }
  }
}
