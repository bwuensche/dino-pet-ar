import type { RoomPlayArea } from '../navigation/roomGraph.ts';
import type { SpeciesId } from '../domain/species.ts';

export type BubbleSizeTier = 'small' | 'medium' | 'giant';

export interface BubbleSlot {
  id: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  sizeTier: BubbleSizeTier;
  age: number;
  maxAge: number;
  phase: number;
  swayFreq: number;
  swayAmp: number;
  hueOffset: number;
  claimedBy: SpeciesId | null;
  spawnedBy: SpeciesId | null;
}

export interface BubblePopEvent {
  id: number;
  x: number;
  y: number;
  z: number;
  sizeTier: BubbleSizeTier;
  radius: number;
  byPlayer: boolean;
  bySpecies: SpeciesId | null;
}

const EMPTY_BUBBLE_POPS: readonly BubblePopEvent[] = Object.freeze([]);

export interface BubbleTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  sizeTier: BubbleSizeTier;
  spawnedBy?: SpeciesId | null;
}

export const MAX_SOAP_BUBBLES = 16;

const TIER_PARAMS: Record<
  BubbleSizeTier,
  { radius: number; buoyancy: number; maxAgeMin: number; maxAgeSpan: number }
> = {
  small: { radius: 0.038, buoyancy: 0.16, maxAgeMin: 6.5, maxAgeSpan: 3.0 },
  medium: { radius: 0.054, buoyancy: 0.105, maxAgeMin: 7.5, maxAgeSpan: 3.5 },
  giant: { radius: 0.075, buoyancy: 0.055, maxAgeMin: 8.5, maxAgeSpan: 3.5 },
};

/**
 * Pure-TypeScript, zero-GC-per-frame floating soap bubble simulation.
 * Pre-allocates 16 slots with cozy buoyancy, sinusoidal air sway, room wall/ceiling bounds,
 * direct player fingertip/tap popping, and species-aware target claiming for multi-dino play!
 */
export class BubbleSim {
  private readonly slots: BubbleSlot[] = [];
  private readonly popQueue: BubblePopEvent[] = [];
  private nextId = 1;
  private cursor = 0;
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    for (let i = 0; i < MAX_SOAP_BUBBLES; i++) {
      this.slots.push({
        id: 0,
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 0.054,
        sizeTier: 'medium',
        age: 0,
        maxAge: 8,
        phase: 0,
        swayFreq: 1.8,
        swayAmp: 0.08,
        hueOffset: 0,
        claimedBy: null,
        spawnedBy: null,
      });
    }
  }

  public getSlots(): readonly BubbleSlot[] {
    return this.slots;
  }

  public getActiveCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].active) n++;
    }
    return n;
  }

  public clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.active = false;
      s.claimedBy = null;
      s.spawnedBy = null;
      s.y = -10;
    }
    this.popQueue.length = 0;
  }

  private pickSlot(): BubbleSlot {
    // Prefer an inactive slot; otherwise recycle the oldest active bubble
    for (let i = 0; i < this.slots.length; i++) {
      const idx = (this.cursor + i) % this.slots.length;
      if (!this.slots[idx].active) {
        this.cursor = (idx + 1) % this.slots.length;
        return this.slots[idx];
      }
    }
    let oldest = this.slots[0];
    for (let i = 1; i < this.slots.length; i++) {
      if (this.slots[i].age > oldest.age) {
        oldest = this.slots[i];
      }
    }
    return oldest;
  }

  private pickRandomTier(): BubbleSizeTier {
    const r = this.rng();
    if (r < 0.34) return 'small';
    if (r < 0.74) return 'medium';
    return 'giant';
  }

  public spawnBubble(
    x: number,
    y: number,
    z: number,
    vx = 0,
    vy = 0.14,
    vz = 0,
    sizeTier?: BubbleSizeTier,
    spawnedBy: SpeciesId | null = null,
  ): BubbleSlot {
    const tier = sizeTier ?? this.pickRandomTier();
    const spec = TIER_PARAMS[tier];
    const slot = this.pickSlot();
    slot.id = this.nextId++;
    slot.active = true;
    slot.x = Number.isFinite(x) ? x : 0;
    slot.y = Number.isFinite(y) ? y : 0.4;
    slot.z = Number.isFinite(z) ? z : 0;
    slot.vx = Number.isFinite(vx) ? vx : 0;
    slot.vy = Number.isFinite(vy) ? vy : 0.14;
    slot.vz = Number.isFinite(vz) ? vz : 0;
    slot.radius = spec.radius * (0.92 + this.rng() * 0.16);
    slot.sizeTier = tier;
    slot.age = 0;
    slot.maxAge = spec.maxAgeMin + this.rng() * spec.maxAgeSpan;
    slot.phase = this.rng() * Math.PI * 2;
    slot.swayFreq = 1.4 + this.rng() * 1.4;
    slot.swayAmp = 0.06 + this.rng() * 0.08;
    slot.hueOffset = this.rng();
    slot.claimedBy = null;
    slot.spawnedBy = spawnedBy;
    return slot;
  }

  public spawnBurst(
    originX: number,
    originY: number,
    originZ: number,
    count = 5,
    baseDirX = 0,
    baseDirY = 0.18,
    baseDirZ = 0,
  ): void {
    const safeCount = Math.max(1, Math.min(8, count));
    for (let i = 0; i < safeCount; i++) {
      const ang = (i / safeCount) * Math.PI * 2 + this.rng() * 0.65;
      const spread = 0.18 + this.rng() * 0.32;
      const tier: BubbleSizeTier = i === 0 ? 'giant' : i % 2 === 0 ? 'medium' : this.pickRandomTier();
      const ox = originX + Math.cos(ang) * 0.05;
      const oy = originY + (this.rng() - 0.3) * 0.06;
      const oz = originZ + Math.sin(ang) * 0.05;
      const vx = baseDirX + Math.cos(ang) * spread;
      const vy = baseDirY + 0.08 + this.rng() * 0.22;
      const vz = baseDirZ + Math.sin(ang) * spread;
      this.spawnBubble(ox, oy, oz, vx, vy, vz, tier);
    }
  }

  public step(dt: number, area: RoomPlayArea): number {
    if (!Number.isFinite(dt) || dt <= 0) {
      return this.getActiveCount();
    }
    const clampedDt = Math.min(dt, 0.05);
    const minX = area.centerX - Math.max(0.5, area.halfWidth - 0.12);
    const maxX = area.centerX + Math.max(0.5, area.halfWidth - 0.12);
    const minZ = area.centerZ - Math.max(0.5, area.halfDepth - 0.12);
    const maxZ = area.centerZ + Math.max(0.5, area.halfDepth - 0.12);
    const floorCeiling = area.floorY + 2.32;
    const minFloorY = area.floorY + 0.14;
    const drag = Math.exp(-clampedDt * 2.4);

    let activeCount = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.age += clampedDt;
      if (s.age >= s.maxAge) {
        this.recordPop(s, false, null);
        continue;
      }

      const spec = TIER_PARAMS[s.sizeTier];
      // Gentle air resistance damping launch impulse toward cozy buoyant drift
      s.vx *= drag;
      s.vz *= drag;
      const targetVy = spec.buoyancy;
      s.vy += (targetVy - s.vy) * (1 - Math.exp(-clampedDt * 2.2));

      const swayX = Math.cos(s.age * s.swayFreq + s.phase) * s.swayAmp;
      const swayZ = Math.sin(s.age * s.swayFreq * 0.87 + s.phase) * s.swayAmp;

      s.x += (s.vx + swayX) * clampedDt;
      s.y += s.vy * clampedDt;
      s.z += (s.vz + swayZ) * clampedDt;

      // Soft wall bounces keep bubbles dancing inside the living room
      if (s.x < minX) {
        s.x = minX;
        s.vx = Math.abs(s.vx) * 0.55 + 0.08;
      } else if (s.x > maxX) {
        s.x = maxX;
        s.vx = -Math.abs(s.vx) * 0.55 - 0.08;
      }
      if (s.z < minZ) {
        s.z = minZ;
        s.vz = Math.abs(s.vz) * 0.55 + 0.08;
      } else if (s.z > maxZ) {
        s.z = maxZ;
        s.vz = -Math.abs(s.vz) * 0.55 - 0.08;
      }

      if (s.y < minFloorY) {
        s.y = minFloorY;
        s.vy = Math.max(0.08, Math.abs(s.vy) * 0.5);
      } else if (s.y >= floorCeiling) {
        this.recordPop(s, false, null);
        continue;
      }

      activeCount++;
    }
    return activeCount;
  }

  public popNearPoint(
    x: number,
    y: number,
    z: number,
    touchRadius = 0.055,
    byPlayer = true,
    bySpecies: SpeciesId | null = null,
  ): BubblePopEvent | null {
    let best: BubbleSlot | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      const dx = s.x - x;
      const dy = s.y - y;
      const dz = s.z - z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const hitR = s.radius + touchRadius;
      if (distSq <= hitR * hitR && distSq < bestDistSq) {
        bestDistSq = distSq;
        best = s;
      }
    }
    if (!best) return null;
    return this.recordPop(best, byPlayer, bySpecies);
  }

  public popById(id: number, byPlayer = false, bySpecies: SpeciesId | null = null): BubblePopEvent | null {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.active && s.id === id) {
        return this.recordPop(s, byPlayer, bySpecies);
      }
    }
    return null;
  }

  public findBubbleById(id: number): BubbleSlot | null {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.active && s.id === id) return s;
    }
    return null;
  }

  /**
   * Selects the best reachable floating bubble for a given species, preferring unclaimed bubbles
   * (or one already claimed by this species) inside the species' natural reach height band!
   */
  public findTargetForSpecies(
    speciesId: SpeciesId,
    dinoX: number,
    dinoY: number,
    dinoZ: number,
    floorY: number,
  ): BubbleTarget | null {
    const isFlyer = speciesId === 'ptero_mini';
    const isTrike = speciesId === 'trike_baby';
    const isBrachio = speciesId === 'brachio_baby';
    const minRelY = isFlyer ? 0.45 : isBrachio ? 0.16 : 0.04;
    const maxRelY = isFlyer ? 2.25 : isBrachio ? 0.94 : isTrike ? 0.64 : 0.78;

    let best: BubbleSlot | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      if (s.claimedBy && s.claimedBy !== speciesId) continue;
      // Never chase bubbles puffed by this same species (prevents Brachiosaurus infinite puff-chase loops!)
      if (s.spawnedBy === speciesId) continue;

      const relY = s.y - floorY;
      if (relY < minRelY || relY > maxRelY) continue;

      const dx = s.x - dinoX;
      const dy = isFlyer ? s.y - Math.max(dinoY, floorY + 0.6) : 0;
      const dz = s.z - dinoZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 3.6) continue;

      // Keep chasing an already-claimed bubble unless much farther away; Trike loves giant bubbles!
      let score = dist;
      if (s.claimedBy === speciesId) score -= 0.45;
      if (isTrike && s.sizeTier === 'giant') score -= 0.3;
      if (isBrachio && relY >= 0.45) score -= 0.28;
      if (isFlyer && relY >= 0.8) score -= 0.2;

      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }

    if (!best) {
      this.releaseClaimsFor(speciesId);
      return null;
    }
    // Release any stale claims on other bubbles (e.g. ones that floated above ground reach)
    // so Playdate buddies like ptero_mini can immediately chase them!
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s !== best && s.claimedBy === speciesId) {
        s.claimedBy = null;
      }
    }
    best.claimedBy = speciesId;
    return {
      id: best.id,
      x: best.x,
      y: best.y,
      z: best.z,
      radius: best.radius,
      sizeTier: best.sizeTier,
      spawnedBy: best.spawnedBy,
    };
  }

  public releaseClaimsFor(speciesId: SpeciesId): void {
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].claimedBy === speciesId) {
        this.slots[i].claimedBy = null;
      }
    }
  }

  public drainPopEvents(): readonly BubblePopEvent[] {
    if (this.popQueue.length === 0) return EMPTY_BUBBLE_POPS;
    const copy = this.popQueue.slice();
    this.popQueue.length = 0;
    return copy;
  }

  private recordPop(slot: BubbleSlot, byPlayer: boolean, bySpecies: SpeciesId | null): BubblePopEvent {
    const ev: BubblePopEvent = {
      id: slot.id,
      x: slot.x,
      y: slot.y,
      z: slot.z,
      sizeTier: slot.sizeTier,
      radius: slot.radius,
      byPlayer,
      bySpecies,
    };
    slot.active = false;
    slot.claimedBy = null;
    slot.spawnedBy = null;
    slot.y = -10;
    this.popQueue.push(ev);
    return ev;
  }
}
