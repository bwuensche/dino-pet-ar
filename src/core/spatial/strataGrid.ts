/**
 * Zero-GC 12-Strata 2.5D Bayesian Log-Odds Occupancy Grid with Amanatides-Woo 2D DDA
 * free-space ray carving, 5-sample median+MAD surface height filtering, analytical 2D
 * barycentric triangle rasterization, Solid-Unless-Carved-Underneath hideout separation,
 * Schmitt-trigger temporal hysteresis, and leg-preserving isolated-speckle removal.
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

export const NBINS = 12;

// Log-odds quantized by x16 into Int8Array ([-127..+127] represents [-7.94..+7.94])
export const L_MIN_Q = -40; // -2.50
export const L_MAX_Q = 72; // +4.50
export const L_FREE_Q = -6; // -0.375
export const L_DEPTH_OCC_Q = 14; // +0.875
export const L_PLANE_OCC_Q = 19; // +1.1875
export const L_POINT_OCC_Q = 7; // +0.4375
export const L_GLOBAL_MESH_Q = 14; // +0.875
export const L_SOLID_PRIOR_Q = 29; // +1.8125 (carveable if furniture moves)
export const L_WALL_PRIOR_Q = 35; // +2.1875

// Hysteresis & classification thresholds (quantized x16)
const BLOCK_ON_Q = 21; // +1.3125 (p > 0.79 — filters isolated speculars while keeping real furniture crisp)
const BLOCK_OFF_Q = -6; // -0.375 (p < 0.40)
const LOW_BODY_OCC_Q = 15; // +0.9375
const ROOF_OCC_Q = 15; // +0.9375
const UNDER_CARVED_Q = -6; // -0.375
const LEG_PRESERVE_Q = 28; // +1.75 (~3+ consistent hits)

export const FLAG_HYST_BLOCKED = 1;
export const FLAG_HIDEOUT = 2;
export const FLAG_FLOOR_SEEN = 4;
export const FLAG_OBSERVED = 8;
export const FLAG_SEMANTIC_OPEN_UNDER = 16;

export interface ExclusionCircleXZ {
  x: number;
  z: number;
  radius: number;
}

export interface StrataFloorTile {
  x: number;
  z: number;
}

export interface StrataHeightColumn {
  x: number;
  height: number;
  z: number;
}

export interface StrataGridBakeResult {
  /** Crisp un-dilated floor obstacle mask (1 = blocked, 0 = walkable). */
  blockedMask: Uint8Array;
  /** Upper-air obstacle mask (0.56–2.40 m walls, pillars & tall shelves) for flying species! */
  airBlockedMask: Uint8Array;
  /** Covered under-table / under-desk hideout cells (1 = walkable hideout roof overhead). */
  hideoutMask: Uint8Array;
  /** Hoppable horizontal surface cells (0.16–0.85 m). */
  hopMask: Uint8Array;
  /** High-altitude perch surface cells (0.72–2.40 m). */
  highPerchMask: Uint8Array;
  /** Cells that have been observed by at least one ray/plane/mesh. */
  observedMask: Uint8Array;
  blockedCount: number;
  hideoutCount: number;
  floorCount: number;
}

function pairBoost(a: number, b: number): number {
  return a > 0 && b > 0 ? Math.max(a, b, Math.round((a + b) * 0.72)) : Math.max(a, b);
}

export class StrataOccupancyGrid {
  public readonly n: number;
  public readonly res: number;
  public readonly invRes: number;
  public readonly originX: number;
  public readonly originZ: number;
  public floorAnchorY = 0;
  /** True once the user/device has explicitly locked the real floor height (prevents furniture planes from sinking floorY!). */
  public floorAnchorLocked = false;

  // Flat zero-GC storage (all Ymm heights stored in millimeters relative to floorAnchorY)
  public readonly logOdds: Int8Array;
  public readonly floorYmm: Int16Array;
  public readonly hopTopYmm: Int16Array;
  public readonly highYmm: Int16Array;
  public readonly flags: Uint8Array;

  // Baked output masks (reused every bake() call — zero GC)
  public readonly blockedMask: Uint8Array;
  public readonly airBlockedMask: Uint8Array;
  public readonly hideoutMask: Uint8Array;
  public readonly hopMask: Uint8Array;
  public readonly highPerchMask: Uint8Array;
  public readonly observedMask: Uint8Array;

  // Preallocated 5-sample median/MAD ring buffer for hoppable surfaces (0.16–0.85 m)
  private readonly ringYmm: Int16Array;
  private readonly ringPtr: Uint8Array;
  private readonly ringCnt: Uint8Array;
  private readonly scratch5 = new Int16Array(5);
  private readonly rawBlockedTmp: Uint8Array;
  private readonly rawAirTmp: Uint8Array;
  private readonly cclVisited: Uint8Array;
  private readonly cclQueue: Int32Array;
  private readonly cclCells: Int32Array;

  // Cached macro-block counts (invalidated on grid mutation/bake — O(1) steady-state reads)
  private hasFloorSeenCells = false;
  private hasObservedCells = false;
  private floorSeenVersion = 0;
  private occupiedVersion = 0;
  private readonly floorCountCache = { version: -1, step: 0, max: 0, count: 0 };
  private readonly occupiedCountCache = { version: -1, step: 0, max: 0, count: 0 };

  constructor(worldSizeM = 10.0, resM = 0.05) {
    this.res = resM;
    this.invRes = 1.0 / resM;
    this.n = Math.round(worldSizeM / resM);
    this.originX = -0.5 * worldSizeM;
    this.originZ = -0.5 * worldSizeM;
    const cells = this.n * this.n;
    this.logOdds = new Int8Array(NBINS * cells);
    this.floorYmm = new Int16Array(cells);
    this.hopTopYmm = new Int16Array(cells);
    this.highYmm = new Int16Array(cells);
    this.flags = new Uint8Array(cells);
    this.blockedMask = new Uint8Array(cells);
    this.airBlockedMask = new Uint8Array(cells);
    this.hideoutMask = new Uint8Array(cells);
    this.hopMask = new Uint8Array(cells);
    this.highPerchMask = new Uint8Array(cells);
    this.observedMask = new Uint8Array(cells);
    this.ringYmm = new Int16Array(cells * 5);
    this.ringPtr = new Uint8Array(cells);
    this.ringCnt = new Uint8Array(cells);
    this.rawBlockedTmp = new Uint8Array(cells);
    this.rawAirTmp = new Uint8Array(cells);
    this.cclVisited = new Uint8Array(cells);
    this.cclQueue = new Int32Array(cells);
    this.cclCells = new Int32Array(cells);
  }

  public clear(): void {
    this.logOdds.fill(0);
    this.floorYmm.fill(0);
    this.hopTopYmm.fill(0);
    this.highYmm.fill(0);
    this.flags.fill(0);
    this.blockedMask.fill(0);
    this.airBlockedMask.fill(0);
    this.hideoutMask.fill(0);
    this.hopMask.fill(0);
    this.highPerchMask.fill(0);
    this.observedMask.fill(0);
    this.ringYmm.fill(0);
    this.ringPtr.fill(0);
    this.ringCnt.fill(0);
    this.floorAnchorY = 0;
    this.floorAnchorLocked = false;
    this.hasFloorSeenCells = false;
    this.hasObservedCells = false;
    this.floorSeenVersion++;
    this.occupiedVersion++;
    this.floorCountCache.version = -1;
    this.occupiedCountCache.version = -1;
  }

  /** Maps relative height above `floorAnchorY` to vertical stratum index `[0..11]`, or `-1` if out of range. */
  public yToBin(relY: number): number {
    if (relY < -0.08) return -1;
    if (relY < 0.08) return 0;
    if (relY < 1.28) return 1 + (((relY - 0.08) * (1.0 / 0.12)) | 0);
    if (relY < 2.4) return 11;
    return -1;
  }

  public worldToCellX(wx: number): number {
    return Math.floor((wx - this.originX) * this.invRes);
  }

  public worldToCellZ(wz: number): number {
    return Math.floor((wz - this.originZ) * this.invRes);
  }

  public cellCenterX(gx: number): number {
    return this.originX + (gx + 0.5) * this.res;
  }

  public cellCenterZ(gz: number): number {
    return this.originZ + (gz + 0.5) * this.res;
  }

  /**
   * Smoothly re-baselines `floorAnchorY` when SLAM floor drift exceeds `2.5 cm`.
   * Because all strata and heights are stored relative to `floorAnchorY`, existing geometry
   * stays valid with zero map wipe!
   */
  public rebaselineFloorY(targetFloorY: number, deadbandM = 0.025, blend = 1.0): boolean {
    if (!Number.isFinite(targetFloorY)) return false;
    const diff = targetFloorY - this.floorAnchorY;
    if (Math.abs(diff) <= deadbandM) return false;
    this.floorAnchorY += diff * Math.max(0.1, Math.min(1.0, blend));
    return true;
  }

  /**
   * Zero-allocation ray integration:
   * 1. Amanatides-Woo 2D DDA free-space carving along `[0.20 m, distM - 0.10 m]` with ±2.5 cm vertical grazing guard.
   * 2. Clamped log-odds endpoint update + median/MAD hoppable surface tracking.
   */
  public integrateRay(
    camX: number,
    camY: number,
    camZ: number,
    dx: number,
    dy: number,
    dz: number,
    distM: number,
    occDeltaQ = L_DEPTH_OCC_Q,
    excludeX?: number,
    excludeZ?: number,
    excludeRadius = 0,
    extraExcludes?: ReadonlyArray<ExclusionCircleXZ>,
  ): void {
    const n = this.n;
    const cells = n * n;
    const res = this.res;
    const invRes = this.invRes;
    const ox = this.originX;
    const oz = this.originZ;
    const floorY = this.floorAnchorY;

    // 1. Amanatides-Woo 2D DDA free-space carving up to distM - 0.10m
    const tStart = 0.2;
    const tEnd = distM - 0.1;
    if (tEnd > tStart) {
      const x0 = camX + dx * tStart;
      const z0 = camZ + dz * tStart;
      const x1 = camX + dx * tEnd;
      const z1 = camZ + dz * tEnd;
      let gx = Math.floor((x0 - ox) * invRes);
      let gz = Math.floor((z0 - oz) * invRes);
      const tx = Math.floor((x1 - ox) * invRes);
      const tz = Math.floor((z1 - oz) * invRes);

      const rdx = x1 - x0;
      const rdz = z1 - z0;
      const stepX = rdx > 0 ? 1 : rdx < 0 ? -1 : 0;
      const stepZ = rdz > 0 ? 1 : rdz < 0 ? -1 : 0;
      const tDeltaX = Math.abs(rdx) > 1e-8 ? Math.abs(res / rdx) : 1e30;
      const tDeltaZ = Math.abs(rdz) > 1e-8 ? Math.abs(res / rdz) : 1e30;
      const nextX = ox + (gx + (stepX > 0 ? 1 : 0)) * res;
      const nextZ = oz + (gz + (stepZ > 0 ? 1 : 0)) * res;
      let tMaxX = Math.abs(rdx) > 1e-8 ? (nextX - x0) / rdx : 1e30;
      let tMaxZ = Math.abs(rdz) > 1e-8 ? (nextZ - z0) / rdz : 1e30;

      let tPrev = 0.0;
      const span = tEnd - tStart;
      let carved = false;
      for (let step = 0; step < 140; step++) {
        const tNext = tMaxX < tMaxZ ? (tMaxX < 1.0 ? tMaxX : 1.0) : tMaxZ < 1.0 ? tMaxZ : 1.0;
        const relY = camY + dy * (tStart + 0.5 * (tPrev + tNext) * span) - floorY;

        if (gx >= 0 && gx < n && gz >= 0 && gz < n) {
          const cIdx = gz * n + gx;
          this.flags[cIdx] |= FLAG_OBSERVED;
          this.hasObservedCells = true;
          const b = this.yToBin(relY);
          if (b >= 1 && b <= 10) {
            const binLo = 0.08 + (b - 1) * 0.12;
            // ±2.5 cm vertical grazing guard + never carve a bin from a ray skimming ABOVE a
            // multi-hit confirmed horizontal surface (1-hit specular outliers are NOT protected!)
            const hopMm = this.ringCnt[cIdx] >= 2 ? this.hopTopYmm[cIdx] : 0;
            const aboveSurfaceTop = hopMm > 0 && relY > hopMm * 0.001 - 0.035;
            if (!aboveSurfaceTop && relY >= binLo + 0.025 && relY <= binLo + 0.095) {
              const off = b * cells + cIdx;
              const nv = this.logOdds[off] + L_FREE_Q;
              const clamped = nv < L_MIN_Q ? L_MIN_Q : nv;
              if (clamped !== this.logOdds[off]) {
                this.logOdds[off] = clamped;
                carved = true;
              }
            }
          }
        }
        if (gx === tx && gz === tz) break;
        if (tMaxX < tMaxZ) {
          tPrev = tMaxX;
          tMaxX += tDeltaX;
          gx += stepX;
        } else {
          tPrev = tMaxZ;
          tMaxZ += tDeltaZ;
          gz += stepZ;
        }
      }
      if (carved) this.occupiedVersion++;
    }

    // 2. Mark occupied bin at hit endpoint
    const hx = camX + dx * distM;
    const hy = camY + dy * distM - floorY;
    const hz = camZ + dz * distM;
    if (
      excludeX !== undefined &&
      excludeZ !== undefined &&
      excludeRadius > 0 &&
      Math.hypot(hx - excludeX, hz - excludeZ) < excludeRadius
    ) {
      return;
    }
    if (extraExcludes && extraExcludes.length > 0) {
      for (let i = 0; i < extraExcludes.length; i++) {
        const ex = extraExcludes[i];
        if (Math.hypot(hx - ex.x, hz - ex.z) < ex.radius) {
          return;
        }
      }
    }

    const hgx = Math.floor((hx - ox) * invRes);
    const hgz = Math.floor((hz - oz) * invRes);
    if (hgx < 0 || hgx >= n || hgz < 0 || hgz >= n) return;

    const b = this.yToBin(hy);
    if (b < 0) return;
    const cIdx = hgz * n + hgx;
    this.flags[cIdx] |= FLAG_OBSERVED;
    this.hasObservedCells = true;
    this.occupiedVersion++;

    const off = b * cells + cIdx;
    const nv = this.logOdds[off] + occDeltaQ;
    this.logOdds[off] = nv > L_MAX_Q ? L_MAX_Q : nv;

    const mm = Math.round(hy * 1000);
    if (b === 0) {
      this.floorYmm[cIdx] = mm;
      if ((this.flags[cIdx] & FLAG_FLOOR_SEEN) === 0) {
        this.flags[cIdx] |= FLAG_FLOOR_SEEN;
        this.hasFloorSeenCells = true;
        this.floorSeenVersion++;
      }
      // Direct floor observation verifies open air directly above the floor (Bins 1 & 2: 0.08–0.32 m),
      // wiping out floor-level specular outliers and accelerating under-table hideout carving!
      const b1Off = cells + cIdx;
      const b1 = this.logOdds[b1Off] + L_FREE_Q;
      this.logOdds[b1Off] = b1 < L_MIN_Q ? L_MIN_Q : b1;
      const b2Off = 2 * cells + cIdx;
      const b2 = this.logOdds[b2Off] + L_FREE_Q;
      this.logOdds[b2Off] = b2 < L_MIN_Q ? L_MIN_Q : b2;
    }
    if (hy >= 0.16 && hy <= 0.85) {
      this.pushRobustHopHeight(cIdx, mm);
    }
    if (hy >= 0.72 && hy <= 2.4) {
      this.highYmm[cIdx] = this.highYmm[cIdx] === 0 ? mm : (this.highYmm[cIdx] * 3 + mm) >> 2;
    }
  }

  /**
   * Directly stamps an occupied point `(wx, worldY, wz)` with quantized log-odds increment `deltaQ`
   * (used by semantic planes, bounded meshes, and analytical triangle rasterization).
   */
  public stampWorldPoint(
    wx: number,
    worldY: number,
    wz: number,
    deltaQ: number,
    recordSurfaceHeight = true,
  ): void {
    const gx = Math.floor((wx - this.originX) * this.invRes);
    const gz = Math.floor((wz - this.originZ) * this.invRes);
    if (gx < 0 || gx >= this.n || gz < 0 || gz >= this.n) return;

    const relY = worldY - this.floorAnchorY;
    const b = this.yToBin(relY);
    if (b < 0) return;

    const cells = this.n * this.n;
    const cIdx = gz * this.n + gx;
    this.flags[cIdx] |= FLAG_OBSERVED;
    this.hasObservedCells = true;
    this.occupiedVersion++;
    const off = b * cells + cIdx;
    const nv = this.logOdds[off] + deltaQ;
    this.logOdds[off] = nv > L_MAX_Q ? L_MAX_Q : nv < L_MIN_Q ? L_MIN_Q : nv;

    const mm = Math.round(relY * 1000);
    if (b === 0 && deltaQ > 0) {
      this.floorYmm[cIdx] = mm;
      // Note: Do NOT set FLAG_FLOOR_SEEN here — convex-hull ARCore/Quest floor planes extend
      // blindly underneath solid couches! Only actual camera rays (`integrateRay` / carved low bins)
      // prove real under-table clearance.
    }
    if (recordSurfaceHeight && deltaQ > 0) {
      if (relY >= 0.16 && relY <= 0.85) {
        this.pushRobustHopHeight(cIdx, mm);
      }
      if (relY >= 0.72 && relY <= 2.4) {
        this.highYmm[cIdx] = this.highYmm[cIdx] === 0 ? mm : (this.highYmm[cIdx] * 3 + mm) >> 2;
      }
    }
  }

  /**
   * Stamps a solid vertical column `[minRelY, maxRelY]` at cell `(gx, gz)` with clamped prior `priorQ`
   * (never exceeds `priorQ`, so moderate priors remain carveable by live depth rays if furniture moves).
   */
  public stampColumnPrior(gx: number, gz: number, minRelY: number, maxRelY: number, priorQ: number): void {
    if (gx < 0 || gx >= this.n || gz < 0 || gz >= this.n) return;
    const bMin = Math.max(1, this.yToBin(Math.max(0.085, minRelY)));
    const bMax = Math.min(NBINS - 1, this.yToBin(Math.min(2.38, maxRelY)));
    if (bMin < 0 || bMax < bMin) return;

    const cells = this.n * this.n;
    const cIdx = gz * this.n + gx;
    this.flags[cIdx] |= FLAG_OBSERVED;
    this.hasObservedCells = true;
    this.occupiedVersion++;
    for (let b = bMin; b <= bMax; b++) {
      const off = b * cells + cIdx;
      if (this.logOdds[off] < priorQ) {
        this.logOdds[off] = priorQ;
      }
    }
    const topMm = Math.round(maxRelY * 1000);
    if (maxRelY >= 0.16 && maxRelY <= 0.85) {
      this.pushRobustHopHeight(cIdx, topMm);
    }
    if (maxRelY >= 0.72 && maxRelY <= 2.4) {
      this.highYmm[cIdx] = this.highYmm[cIdx] === 0 ? topMm : (this.highYmm[cIdx] * 3 + topMm) >> 2;
    }
  }

  /**
   * Analytical 2D barycentric rasterization of an upward-facing horizontal triangle into the 12-strata grid.
   * Gives 100% surface coverage on heavily decimated Quest 3 tabletops/couches (vs. 0.62% for vertex-only sampling!).
   */
  public rasterizeHorizontalTriangle(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    occQ = L_GLOBAL_MESH_Q,
    recordHeight = true,
    markSemanticOpenUnder = false,
  ): void {
    const minX = Math.min(x0, x1, x2);
    const maxX = Math.max(x0, x1, x2);
    const minZ = Math.min(z0, z1, z2);
    const maxZ = Math.max(z0, z1, z2);

    const gx0 = Math.max(0, Math.floor((minX - this.originX) * this.invRes));
    const gx1 = Math.min(this.n - 1, Math.floor((maxX - this.originX) * this.invRes));
    const gz0 = Math.max(0, Math.floor((minZ - this.originZ) * this.invRes));
    const gz1 = Math.min(this.n - 1, Math.floor((maxZ - this.originZ) * this.invRes));
    if (gx0 > gx1 || gz0 > gz1) return;

    const denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
    if (Math.abs(denom) < 1e-7) return;
    const invDenom = 1.0 / denom;

    const cells = this.n * this.n;
    const floorY = this.floorAnchorY;
    let touched = false;

    for (let gz = gz0; gz <= gz1; gz++) {
      const cz = this.originZ + (gz + 0.5) * this.res;
      for (let gx = gx0; gx <= gx1; gx++) {
        const cx = this.originX + (gx + 0.5) * this.res;
        const a = ((z1 - z2) * (cx - x2) + (x2 - x1) * (cz - z2)) * invDenom;
        const b = ((z2 - z0) * (cx - x2) + (x0 - x2) * (cz - z2)) * invDenom;
        const g = 1.0 - a - b;
        if (a < -1e-4 || b < -1e-4 || g < -1e-4) continue;

        const wy = a * y0 + b * y1 + g * y2;
        const relY = wy - floorY;
        const bin = this.yToBin(relY);
        if (bin < 0) continue;

        const cIdx = gz * this.n + gx;
        this.flags[cIdx] |= FLAG_OBSERVED;
        touched = true;
        if (markSemanticOpenUnder) {
          this.flags[cIdx] |= FLAG_SEMANTIC_OPEN_UNDER;
        }
        const off = bin * cells + cIdx;
        if (this.logOdds[off] < occQ) {
          this.logOdds[off] = occQ;
        }
        const mm = Math.round(relY * 1000);
        if (bin === 0) {
          this.floorYmm[cIdx] = mm;
          // Convex-hull floor planes extend under solid couches; require direct rays or carved low bins
          // (FLAG_FLOOR_SEEN is set exclusively by integrateRay) to confirm under-table clearance!
        }
        if (recordHeight) {
          if (relY >= 0.16 && relY <= 0.85) {
            this.pushRobustHopHeight(cIdx, mm);
          }
          if (relY >= 0.72 && relY <= 2.4) {
            this.highYmm[cIdx] = this.highYmm[cIdx] === 0 ? mm : (this.highYmm[cIdx] * 3 + mm) >> 2;
          }
        }
      }
    }
    if (touched) {
      this.hasObservedCells = true;
      this.occupiedVersion++;
    }
  }

  /**
   * Samples a vertical/sloped triangle's edges & interior slice inside `[floorAnchorY + 0.08, floorAnchorY + 1.28]`
   * into the appropriate 12 cm strata so walls, sofa fronts, and chair legs never leave pass-through gaps.
   */
  public rasterizeVerticalTriangle(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    occQ = L_GLOBAL_MESH_Q,
    maxRelY = 1.28,
  ): void {
    const floorY = this.floorAnchorY;
    const minY = Math.min(y0, y1, y2) - floorY;
    const maxY = Math.max(y0, y1, y2) - floorY;
    if (maxY < 0.08 || minY > maxRelY) return;

    let touched = false;
    const sampleSeg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
      const dist = Math.hypot(bx - ax, by - ay, bz - az);
      const steps = Math.max(1, Math.min(48, Math.ceil(dist / (this.res * 0.85))));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const sy = ay + (by - ay) * t;
        const relY = sy - floorY;
        if (relY < 0.08 || relY > maxRelY) continue;
        const sx = ax + (bx - ax) * t;
        const sz = az + (bz - az) * t;
        const gx = Math.floor((sx - this.originX) * this.invRes);
        const gz = Math.floor((sz - this.originZ) * this.invRes);
        if (gx < 0 || gx >= this.n || gz < 0 || gz >= this.n) continue;
        const bin = this.yToBin(relY);
        if (bin < 1) continue;
        const cIdx = gz * this.n + gx;
        this.flags[cIdx] |= FLAG_OBSERVED;
        touched = true;
        const off = bin * this.n * this.n + cIdx;
        if (this.logOdds[off] < occQ) {
          this.logOdds[off] = occQ;
        }
      }
    };

    sampleSeg(x0, y0, z0, x1, y1, z1);
    sampleSeg(x1, y1, z1, x2, y2, z2);
    sampleSeg(x2, y2, z2, x0, y0, z0);

    // Also sample triangle interior horizontal scanlines for wide vertical walls/furniture sides
    const spanXZ = Math.max(
      Math.hypot(x1 - x0, z1 - z0),
      Math.hypot(x2 - x1, z2 - z1),
      Math.hypot(x0 - x2, z0 - z2),
    );
    if (spanXZ > this.res * 1.6) {
      const uSteps = Math.min(20, Math.ceil(spanXZ / (this.res * 1.1)));
      for (let i = 1; i < uSteps; i++) {
        const u = i / uSteps;
        const px = x0 + (x1 - x0) * u;
        const py = y0 + (y1 - y0) * u;
        const pz = z0 + (z1 - z0) * u;
        const qx = x0 + (x2 - x0) * u;
        const qy = y0 + (y2 - y0) * u;
        const qz = z0 + (z2 - z0) * u;
        sampleSeg(px, py, pz, qx, qy, qz);
      }
    }
    if (touched) {
      this.hasObservedCells = true;
      this.occupiedVersion++;
    }
  }

  /**
   * Clears any obstacle evidence within `radius` meters of `(cx, cz)` (e.g. nest clear zone).
   */
  public clearNear(cx: number, cz: number, radius: number): void {
    const rCells = Math.ceil(radius * this.invRes);
    const gxC = this.worldToCellX(cx);
    const gzC = this.worldToCellZ(cz);
    const r2 = radius * radius;
    const cells = this.n * this.n;
    let cleared = false;
    for (let dz = -rCells; dz <= rCells; dz++) {
      const gz = gzC + dz;
      if (gz < 0 || gz >= this.n) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        const gx = gxC + dx;
        if (gx < 0 || gx >= this.n) continue;
        const wx = this.cellCenterX(gx);
        const wz = this.cellCenterZ(gz);
        if ((wx - cx) * (wx - cx) + (wz - cz) * (wz - cz) > r2) continue;
        const cIdx = gz * this.n + gx;
        for (let b = 1; b < NBINS; b++) {
          this.logOdds[b * cells + cIdx] = L_MIN_Q;
        }
        this.hopTopYmm[cIdx] = 0;
        this.highYmm[cIdx] = 0;
        this.ringCnt[cIdx] = 0;
        this.flags[cIdx] &= ~(FLAG_HYST_BLOCKED | FLAG_HIDEOUT);
        cleared = true;
      }
    }
    if (cleared) this.occupiedVersion++;
  }

  /**
   * 5–10 Hz bake pass:
   * - Solid-Unless-Carved-Underneath classification (distinguishes solid couches from walkable under-table hideouts)
   * - Schmitt-trigger temporal hysteresis (`L > +1.10` ON, `L < -0.40` OFF)
   * - Leg-preserving isolated-speckle removal (drops 1-cell outliers with <2 neighbors unless `max(L[1..3]) >= +1.80`)
   */
  public bake(): StrataGridBakeResult {
    const n = this.n;
    const cells = n * n;
    const lo = this.logOdds;
    const flags = this.flags;
    const rawBlocked = this.rawBlockedTmp;
    const rawAir = this.rawAirTmp;
    const blocked = this.blockedMask;
    const airBlocked = this.airBlockedMask;
    const hideout = this.hideoutMask;
    const hopMask = this.hopMask;
    const highMask = this.highPerchMask;
    const obsMask = this.observedMask;

    rawBlocked.fill(0);
    rawAir.fill(0);
    blocked.fill(0);
    airBlocked.fill(0);
    hideout.fill(0);
    hopMask.fill(0);
    highMask.fill(0);
    obsMask.fill(0);

    let floorCount = 0;

    for (let cIdx = 0; cIdx < cells; cIdx++) {
      const fl = flags[cIdx];
      if ((fl & FLAG_OBSERVED) !== 0) obsMask[cIdx] = 1;
      if ((fl & FLAG_FLOOR_SEEN) !== 0) floorCount++;

      const l1 = lo[cells + cIdx];
      const l2 = lo[2 * cells + cIdx];
      const l3 = lo[3 * cells + cIdx];
      const l4 = lo[4 * cells + cIdx];
      const l5 = lo[5 * cells + cIdx];
      const l6 = lo[6 * cells + cIdx];
      const l7 = lo[7 * cells + cIdx];
      const l8 = lo[8 * cells + cIdx];
      const l9 = lo[9 * cells + cIdx];
      const l10 = lo[10 * cells + cIdx];
      const l11 = lo[11 * cells + cIdx];

      // Ignore isolated floor-hugging clutter (Bin 1 only: 0.08–0.20 m — shoes, cables, slippers, flat toys)
      // unless backed by Bin 2+ furniture mass (>= 0.20 m) so small ground items never block navigation!
      const maxLow = Math.max(l2, l3, l2 > 0 ? pairBoost(l1, l2) : 0, pairBoost(l2, l3));
      const maxSeat = Math.max(pairBoost(l3, l4), pairBoost(l4, l5));
      const maxTable = Math.max(pairBoost(l5, l6), pairBoost(l6, l7), pairBoost(l7, l8));
      const maxMidRoof = Math.max(maxSeat, maxTable);

      const hopMmRaw = this.hopTopYmm[cIdx];
      // For low coffee tables (0.34–0.52 m), the tabletop itself overlaps Bin 3 (0.32–0.44 m),
      // so under-table obstruction checks strictly below the tabletop (Bins 1–2: 0.08–0.32 m),
      // while still requiring strong visual proof (direct floor ray OR >=2 carved low bins) so
      // solid couches/ottomans never lose recall!
      const isLowTableRoof = hopMmRaw >= 340 && hopMmRaw < 520;
      const underBodyMax = isLowTableRoof ? Math.max(l2, l2 > 0 ? pairBoost(l1, l2) : 0) : maxLow;
      let carvedLowBins = 0;
      if (l1 <= UNDER_CARVED_Q) carvedLowBins++;
      if (l2 <= UNDER_CARVED_Q) carvedLowBins++;
      if (!isLowTableRoof && l3 <= UNDER_CARVED_Q) carvedLowBins++;
      const underClear =
        underBodyMax < LOW_BODY_OCC_Q &&
        ((fl & FLAG_FLOOR_SEEN) !== 0 || carvedLowBins >= 2 || (fl & FLAG_SEMANTIC_OPEN_UNDER) !== 0);

      // Compute effective blocking log-odds for Schmitt-trigger hysteresis
      const isHideoutRoof = maxMidRoof >= ROOF_OCC_Q && underClear && hopMmRaw >= 340;
      const effectiveBlockQ = isHideoutRoof ? underBodyMax : Math.max(maxLow, maxMidRoof);

      const wasBlocked = (fl & FLAG_HYST_BLOCKED) !== 0;
      let isBlocked = wasBlocked;
      if (wasBlocked) {
        if (effectiveBlockQ <= BLOCK_OFF_Q || isHideoutRoof) {
          isBlocked = false;
        }
      } else if (effectiveBlockQ >= BLOCK_ON_Q) {
        isBlocked = true;
      }

      if (isBlocked) {
        rawBlocked[cIdx] = 1;
      }

      // Covered under-table hideout candidate (roof in 0.34–1.05 m, not blocked underneath, underClear)
      if (!isBlocked && underClear && (maxMidRoof >= ROOF_OCC_Q || maxTable >= ROOF_OCC_Q)) {
        const roofMm = this.hopTopYmm[cIdx] || this.highYmm[cIdx];
        if (roofMm >= 340 && roofMm <= 1050) {
          hideout[cIdx] = 1;
          flags[cIdx] |= FLAG_HIDEOUT;
        } else {
          flags[cIdx] &= ~FLAG_HIDEOUT;
        }
      } else {
        flags[cIdx] &= ~FLAG_HIDEOUT;
      }

      // Hoppable surface cell (0.16–0.85 m) — uses adjacent-bin pairBoost so surfaces straddling
      // a 12cm stratum seam (e.g. 0.45m couch across 0.44m boundary) stay solid and continuous!
      const hopMm = this.hopTopYmm[cIdx];
      if (hopMm >= 160 && hopMm <= 850) {
        const hopBin = this.yToBin(hopMm * 0.001);
        if (hopBin >= 1 && hopBin <= 8) {
          const hopSelf = lo[hopBin * cells + cIdx];
          const hopBelow = hopBin > 1 ? lo[(hopBin - 1) * cells + cIdx] : 0;
          const hopAbove = hopBin < 8 ? lo[(hopBin + 1) * cells + cIdx] : 0;
          const hopEvidence = Math.max(pairBoost(hopBelow, hopSelf), pairBoost(hopSelf, hopAbove));
          if (hopEvidence >= LOW_BODY_OCC_Q) {
            // Reject vertical walls / tall obstructions rising high above the horizontal top while
            // ignoring tabletop clutter (mugs, books, bowls <= ~28 cm tall sitting on a table!):
            // require evidence reaching at least `hopBin + 3` (~32+ cm above surface) or 2+ upper bins
            // extending into `hopBin + 3..11`.
            let upperHits = 0;
            let reachedHigh = false;
            let wallAbove = false;
            for (let ub = hopBin + 2; ub < NBINS; ub++) {
              const v = lo[ub * cells + cIdx];
              if (ub >= hopBin + 3 && v >= BLOCK_ON_Q) {
                wallAbove = true;
                break;
              }
              if (v >= LOW_BODY_OCC_Q) {
                upperHits++;
                if (ub >= hopBin + 3) reachedHigh = true;
                if (upperHits >= 2 && reachedHigh) {
                  wallAbove = true;
                  break;
                }
              }
            }
            if (!wallAbove) {
              hopMask[cIdx] = 1;
            }
          }
        }
      }

      // High-altitude perch cell (0.72–2.40 m)
      const highMm = this.highYmm[cIdx];
      if (highMm >= 720 && highMm <= 2400) {
        const maxHigh = Math.max(l6, l7, l8, l9, l10, l11);
        if (maxHigh >= LOW_BODY_OCC_Q) {
          const hb = this.yToBin(highMm * 0.001);
          const wallAbove =
            hb >= 6 && hb <= 9 && lo[(hb + 1) * cells + cIdx] >= BLOCK_ON_Q && l11 >= BLOCK_ON_Q;
          if (!wallAbove) {
            highMask[cIdx] = 1;
          }
        }
      }

      // Upper-air flight obstacle candidate (0.92–2.40 m: walls, pillars & tall cabinets — flies freely OVER couches & dining tables!)
      const maxUpperAir = Math.max(pairBoost(l8, l9), pairBoost(l9, l10), pairBoost(l10, l11));
      if (maxUpperAir >= BLOCK_ON_Q) {
        rawAir[cIdx] = 1;
      }
    }

    // Leg-preserving isolated-speckle filter:
    // Drop isolated blocked cells (<2 blocked 8-neighbors) ONLY when max(L[1..3]) < LEG_PRESERVE_Q
    // Also drop weak 2-cell boundary noise on far-field depth (<3 neighbors and max(L[1..8]) < LEG_PRESERVE_Q)
    let blockedCount = 0;
    let hideoutCount = 0;
    for (let gz = 0; gz < n; gz++) {
      for (let gx = 0; gx < n; gx++) {
        const cIdx = gz * n + gx;
        if (hideout[cIdx]) hideoutCount++;
        if (rawAir[cIdx]) {
          let airN = 0;
          for (let dz = -1; dz <= 1; dz++) {
            const nz = gz + dz;
            if (nz < 0 || nz >= n) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dz === 0) continue;
              const nx = gx + dx;
              if (nx < 0 || nx >= n) continue;
              if (rawAir[nz * n + nx]) airN++;
            }
          }
          if (airN >= 2) {
            airBlocked[cIdx] = 1;
          }
        }
        if (!rawBlocked[cIdx]) {
          flags[cIdx] &= ~FLAG_HYST_BLOCKED;
          continue;
        }
        let neighbors = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = gz + dz;
          if (nz < 0 || nz >= n) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nx = gx + dx;
            if (nx < 0 || nx >= n) continue;
            if (rawBlocked[nz * n + nx]) neighbors++;
          }
        }
        if (neighbors < 2) {
          const maxLow = Math.max(lo[cells + cIdx], lo[2 * cells + cIdx], lo[3 * cells + cIdx]);
          if (maxLow < LEG_PRESERVE_Q) {
            flags[cIdx] &= ~FLAG_HYST_BLOCKED;
            continue;
          }
        }
        blocked[cIdx] = 1;
        flags[cIdx] |= FLAG_HYST_BLOCKED;
        blockedCount++;
      }
    }

    // Interior pinhole & tabletop-clutter hole closing:
    // - blockedMask: closes 1-cell sparse-depth pinholes (>= 6 of 8 neighbors) without expanding edges
    // - hopMask: 2-pass interior closing (>= 5 of 8 neighbors) heals small holes caused by mugs/books/bowls
    //   sitting on a table and interpolates the lowest neighbor tabletop height!
    const hopCopy = this.rawBlockedTmp;
    for (let gz = 1; gz < n - 1; gz++) {
      for (let gx = 1; gx < n - 1; gx++) {
        const cIdx = gz * n + gx;
        if (!blocked[cIdx] && !hideout[cIdx]) {
          const bN =
            blocked[cIdx - n - 1] +
            blocked[cIdx - n] +
            blocked[cIdx - n + 1] +
            blocked[cIdx - 1] +
            blocked[cIdx + 1] +
            blocked[cIdx + n - 1] +
            blocked[cIdx + n] +
            blocked[cIdx + n + 1];
          if (bN >= 6) {
            blocked[cIdx] = 1;
            blockedCount++;
          }
        }
      }
    }

    for (let pass = 0; pass < 2; pass++) {
      hopCopy.set(hopMask);
      for (let gz = 1; gz < n - 1; gz++) {
        for (let gx = 1; gx < n - 1; gx++) {
          const cIdx = gz * n + gx;
          if (!hopCopy[cIdx]) {
            const hN =
              hopCopy[cIdx - n - 1] +
              hopCopy[cIdx - n] +
              hopCopy[cIdx - n + 1] +
              hopCopy[cIdx - 1] +
              hopCopy[cIdx + 1] +
              hopCopy[cIdx + n - 1] +
              hopCopy[cIdx + n] +
              hopCopy[cIdx + n + 1];
            if (hN >= 5) {
              hopMask[cIdx] = 1;
              // Use the minimum positive neighbor height so tabletop clutter holes snap to the flat tabletop!
              let minNeighborMm = 0;
              const n0 = this.hopTopYmm[cIdx - 1];
              const n1 = this.hopTopYmm[cIdx + 1];
              const n2 = this.hopTopYmm[cIdx - n];
              const n3 = this.hopTopYmm[cIdx + n];
              if (n0 > 0 && (minNeighborMm === 0 || n0 < minNeighborMm)) minNeighborMm = n0;
              if (n1 > 0 && (minNeighborMm === 0 || n1 < minNeighborMm)) minNeighborMm = n1;
              if (n2 > 0 && (minNeighborMm === 0 || n2 < minNeighborMm)) minNeighborMm = n2;
              if (n3 > 0 && (minNeighborMm === 0 || n3 < minNeighborMm)) minNeighborMm = n3;
              if (
                minNeighborMm > 0 &&
                (this.hopTopYmm[cIdx] === 0 || this.hopTopYmm[cIdx] > minNeighborMm + 60)
              ) {
                this.hopTopYmm[cIdx] = minNeighborMm;
              }
            }
          }
        }
      }
    }

    // Furniture-Only 4-CCL Floor-Clutter Filter (zero GC):
    // Drops small low floor clutter components (< 0.20 m² footprint AND < 0.44 m tall AND not supporting a
    // tabletop/hideout roof — e.g. shoes, slippers, toys, backpacks, pillows, pet bowls) BEFORE EDT inflation
    // so tiny items on the floor never inflate into 45–50 cm navigation craters!
    const visited = this.cclVisited;
    const queue = this.cclQueue;
    const compCells = this.cclCells;
    visited.fill(0);
    const cellArea = this.res * this.res;

    for (let start = 0; start < cells; start++) {
      if (!blocked[start] || visited[start]) continue;
      let qHead = 0;
      let qTail = 0;
      let compLen = 0;
      let hasTall = false;
      let nearTableRoof = false;
      let maxTallQ = -127;

      visited[start] = 1;
      queue[qTail++] = start;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        compCells[compLen++] = cur;

        if (!hasTall) {
          for (let b = 4; b < NBINS; b++) {
            const qv = lo[b * cells + cur];
            if (qv > maxTallQ) maxTallQ = qv;
            if (qv >= LOW_BODY_OCC_Q) {
              hasTall = true;
            }
          }
        }

        const gz = (cur / n) | 0;
        const gx = cur - gz * n;

        if (!nearTableRoof) {
          if (hideout[cur] || (hopMask[cur] && this.hopTopYmm[cur] >= 360)) {
            nearTableRoof = true;
          } else {
            for (let dz = -1; dz <= 1 && !nearTableRoof; dz++) {
              const nz = gz + dz;
              if (nz < 0 || nz >= n) continue;
              const rowOff = nz * n;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = gx + dx;
                if (nx < 0 || nx >= n) continue;
                const nk = rowOff + nx;
                if (hideout[nk] || (hopMask[nk] && this.hopTopYmm[nk] >= 360)) {
                  nearTableRoof = true;
                  break;
                }
              }
            }
          }
        }

        if (gx > 0 && blocked[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          queue[qTail++] = cur - 1;
        }
        if (gx + 1 < n && blocked[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          queue[qTail++] = cur + 1;
        }
        if (gz > 0 && blocked[cur - n] && !visited[cur - n]) {
          visited[cur - n] = 1;
          queue[qTail++] = cur - n;
        }
        if (gz + 1 < n && blocked[cur + n] && !visited[cur + n]) {
          visited[cur + n] = 1;
          queue[qTail++] = cur + n;
        }
      }

      const areaM2 = compLen * cellArea;
      const isSmallFloorClutter = areaM2 < 0.2 && !hasTall && !nearTableRoof;
      const isWeakTinySpike = compLen <= 2 && !nearTableRoof && maxTallQ < LEG_PRESERVE_Q;
      if (isSmallFloorClutter || isWeakTinySpike) {
        for (let i = 0; i < compLen; i++) {
          const ci = compCells[i];
          blocked[ci] = 0;
          flags[ci] &= ~FLAG_HYST_BLOCKED;
        }
        blockedCount -= compLen;
      }
    }

    this.occupiedVersion++;
    return {
      blockedMask: blocked,
      airBlockedMask: airBlocked,
      hideoutMask: hideout,
      hopMask,
      highPerchMask: highMask,
      observedMask: obsMask,
      blockedCount,
      hideoutCount,
      floorCount,
    };
  }

  /**
   * Stamps a saved height-column cell (`[wx, heightAboveFloor, wz]`) as a solid prior footprint
   * matching a ~16 cm pillar so restored `SavedRoomScan.depthCells` survive speckle filtering.
   */
  public stampSavedHeightColumn(wx: number, heightAboveFloor: number, wz: number, halfSpanM = 0.08): boolean {
    if (
      !Number.isFinite(wx) ||
      !Number.isFinite(heightAboveFloor) ||
      !Number.isFinite(wz) ||
      heightAboveFloor < 0.1 ||
      heightAboveFloor > 1.7
    ) {
      return false;
    }
    const gx0 = Math.max(0, this.worldToCellX(wx - halfSpanM));
    const gx1 = Math.min(this.n - 1, this.worldToCellX(wx + halfSpanM));
    const gz0 = Math.max(0, this.worldToCellZ(wz - halfSpanM));
    const gz1 = Math.min(this.n - 1, this.worldToCellZ(wz + halfSpanM));
    if (gx0 > gx1 || gz0 > gz1) return false;
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        this.stampColumnPrior(gx, gz, 0.1, heightAboveFloor, L_SOLID_PRIOR_Q);
      }
    }
    return true;
  }

  private sampleCellOccupiedHeightM(cIdx: number): number {
    if ((this.flags[cIdx] & FLAG_OBSERVED) === 0 && this.blockedMask[cIdx] === 0) return 0;
    const cells = this.n * this.n;
    const lo = this.logOdds;
    let maxQ = -127;
    let topBin = -1;
    for (let b = 1; b < NBINS; b++) {
      const q = lo[b * cells + cIdx];
      if (q > maxQ) maxQ = q;
      if (q >= LOW_BODY_OCC_Q) topBin = b;
    }
    if (this.blockedMask[cIdx] === 0 && maxQ < BLOCK_ON_Q) return 0;
    let h = topBin >= 1 ? (topBin === 11 ? 1.65 : 0.08 + (topBin - 0.5) * 0.12) : 0;
    const hopM = this.hopTopYmm[cIdx] * 0.001;
    if (hopM >= 0.1 && hopM > h) h = hopM;
    const highM = this.highYmm[cIdx] * 0.001;
    if (highM >= 0.72 && highM <= 1.7 && highM > h) h = highM;
    return h >= 0.1 ? Math.min(1.7, h) : 0;
  }

  private scanMacroBlocks(
    blockSizeM: number,
    maxBlocks: number,
    mode: 'floor' | 'height',
    outFloor?: StrataFloorTile[],
    outHeight?: StrataHeightColumn[],
  ): number {
    const step = Math.max(1, Math.round(blockSizeM * this.invRes));
    const n = this.n;
    const flags = this.flags;
    const blocked = this.blockedMask;
    const breakOnFirst = mode === 'floor' || !outHeight;
    let count = 0;
    for (let gz0 = 0; gz0 < n && count < maxBlocks; gz0 += step) {
      const gz1 = Math.min(n, gz0 + step);
      for (let gx0 = 0; gx0 < n && count < maxBlocks; gx0 += step) {
        const gx1 = Math.min(n, gx0 + step);
        let value = 0;
        for (let gz = gz0; gz < gz1; gz++) {
          const row = gz * n;
          for (let gx = gx0; gx < gx1; gx++) {
            const cIdx = row + gx;
            if (mode === 'floor') {
              if ((flags[cIdx] & FLAG_FLOOR_SEEN) !== 0) {
                value = 1;
                break;
              }
            } else {
              if ((flags[cIdx] & FLAG_OBSERVED) === 0 && blocked[cIdx] === 0) continue;
              const h = this.sampleCellOccupiedHeightM(cIdx);
              if (h > value) {
                value = h;
                if (breakOnFirst) break;
              }
            }
          }
          if (breakOnFirst && value > 0) break;
        }
        if (value > 0) {
          count++;
          if (outFloor || outHeight) {
            const x = this.originX + (gx0 + (gx1 - gx0) * 0.5) * this.res;
            const z = this.originZ + (gz0 + (gz1 - gz0) * 0.5) * this.res;
            if (outFloor) outFloor.push({ x, z });
            else if (outHeight) outHeight.push({ x, height: value, z });
          }
        }
      }
    }
    return count;
  }

  private cachedMacroCount(
    cache: { version: number; step: number; max: number; count: number },
    version: number,
    blockSizeM: number,
    maxBlocks: number,
    mode: 'floor' | 'height',
  ): number {
    const step = Math.max(1, Math.round(blockSizeM * this.invRes));
    if (cache.version === version && cache.step === step && cache.max === maxBlocks) return cache.count;
    cache.count = this.scanMacroBlocks(blockSizeM, maxBlocks, mode);
    cache.version = version;
    cache.step = step;
    cache.max = maxBlocks;
    return cache.count;
  }

  public getFloorTileCount(tileSizeM = 0.24, maxTiles = 280): number {
    return this.hasFloorSeenCells
      ? this.cachedMacroCount(this.floorCountCache, this.floorSeenVersion, tileSizeM, maxTiles, 'floor')
      : 0;
  }

  public exportFloorTiles(tileSizeM = 0.24, maxTiles = 280): StrataFloorTile[] {
    if (!this.hasFloorSeenCells) return [];
    const out: StrataFloorTile[] = [];
    this.scanMacroBlocks(tileSizeM, maxTiles, 'floor', out);
    return out;
  }

  public exportOccupiedHeightColumns(pillarSizeM = 0.16, maxColumns = 640): StrataHeightColumn[] {
    if (!this.hasObservedCells) return [];
    const out: StrataHeightColumn[] = [];
    this.scanMacroBlocks(pillarSizeM, maxColumns, 'height', undefined, out);
    return out;
  }

  public getOccupiedColumnCount(pillarSizeM = 0.16, maxColumns = 640): number {
    return this.hasObservedCells
      ? this.cachedMacroCount(
          this.occupiedCountCache,
          this.occupiedVersion,
          pillarSizeM,
          maxColumns,
          'height',
        )
      : 0;
  }

  /** Exact 5-sample median + MAD outlier guard (zero GC, in-place insertion sort). */
  private pushRobustHopHeight(cIdx: number, newMm: number): void {
    const base = cIdx * 5;
    const cnt = this.ringCnt[cIdx];
    if (cnt >= 3) {
      const med = this.hopTopYmm[cIdx];
      const s = this.scratch5;
      for (let i = 0; i < cnt; i++) {
        s[i] = Math.abs(this.ringYmm[base + i] - med);
      }
      this.sortSmall(s, cnt);
      const mad = s[cnt >> 1];
      const thresh = Math.max(50, Math.round(3.0 * 1.4826 * mad));
      if (Math.abs(newMm - med) > thresh) return; // reject stray hand/outlier spike
    }
    const p = this.ringPtr[cIdx];
    this.ringYmm[base + p] = newMm;
    this.ringPtr[cIdx] = p === 4 ? 0 : p + 1;
    const nextCnt = cnt < 5 ? cnt + 1 : 5;
    this.ringCnt[cIdx] = nextCnt;

    const s = this.scratch5;
    for (let i = 0; i < nextCnt; i++) {
      s[i] = this.ringYmm[base + i];
    }
    this.sortSmall(s, nextCnt);
    this.hopTopYmm[cIdx] = s[nextCnt >> 1];
  }

  private sortSmall(a: Int16Array, len: number): void {
    for (let i = 1; i < len; i++) {
      const v = a[i];
      let j = i - 1;
      while (j >= 0 && a[j] > v) {
        a[j + 1] = a[j];
        j--;
      }
      a[j + 1] = v;
    }
  }
}
