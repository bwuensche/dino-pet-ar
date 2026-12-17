import type { OBB2D } from '../spatial/obb.ts';

export interface Vec2 {
  x: number;
  z: number;
}

export interface SurfaceBlockerRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RectObstacle {
  id: string;
  label?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height in meters above floorY (e.g. 0.44m for a couch). */
  height?: number;
  /** Optional tight Oriented Bounding Box (eliminates AABB overshoot on rotated rooms). */
  obb?: OBB2D;
  /** True for elevated tabletops with verified open clearance underneath (legs live in BlockedGrid). */
  openUnderneath?: boolean;
  /**
   * Optional clear walkable top rectangle when armrests or backrest cushions shrink the usable
   * standing top relative to the furniture's outer floor footprint (e.g. sofa seat vs. arms/back).
   */
  walkableTop?: SurfaceBlockerRect;
  /**
   * Optional solid props resting on top of a hoppable surface (e.g. throw pillows on a couch,
   * mugs/books on a coffee table) that dinos must not land on or walk through.
   */
  surfaceBlockers?: readonly SurfaceBlockerRect[];
}

export interface HopSurface {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** World Y height of the walkable top surface. */
  surfaceY: number;
  /** Walkable floor points right outside the perimeter where the dino launches/lands. */
  launchPoints: Vec2[];
  /** Optional exact oriented footprint for rotated couches/tables. */
  obb?: OBB2D;
  /** Optional narrowed walkable top rectangle (excludes armrests, backrest cushions, etc.). */
  walkBounds?: SurfaceBlockerRect;
  /** Optional solid props resting on top of the surface (pillows, mugs, books) avoided during surface clamping/sampling. */
  blockers?: readonly SurfaceBlockerRect[];
}

/** High-altitude horizontal perch (wall shelf, cabinet top, sofa back, tall table > 0.72m) for flying species! */
export interface HighRoostSpot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional oriented footprint for rotated shelves. */
  obb?: OBB2D;
}

/** Vertical wall / window-frame cling anchor for pterodactyl wing-wrist claw clinging! */
export interface WallClingSpot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  /** Horizontal unit normal pointing INTO the room away from the wall face. */
  nx: number;
  nz: number;
}

export interface HideoutEntry {
  /** Walkable floor spot just outside the table edge (entry & pounce-out landing). */
  outX: number;
  outZ: number;
  /** Sneaky peeking spot tucked right beneath the table edge so eyes/snout peek out! */
  peekX: number;
  peekZ: number;
  /** Facing yaw looking outward from beneath the table. */
  outYaw: number;
}

/** Covered under-table / under-desk hideout where dinos disappear beneath the top and lurk/peek out! */
export interface HideoutSpot {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** World Y height of the tabletop underside clearance. */
  ceilingY: number;
  /** Tucked-in hiding center completely underneath the tabletop. */
  hideX: number;
  hideZ: number;
  /** Candidate entry/peek edges around the table perimeter. */
  entryPoints: HideoutEntry[];
  /** Optional oriented tabletop footprint for rotated tables & inset occlusion slabs. */
  obb?: OBB2D;
}

/** Verified vertical wall segment for wall-aware floor steering & 3D flight avoidance. */
export interface WallPlaneBound {
  /** Inward unit normal pointing INTO the room away from the wall face. */
  nx: number;
  nz: number;
  /** Signed plane offset `nx * cx + nz * cz`. */
  offset: number;
  /** Center XZ of the wall segment. */
  cx: number;
  cz: number;
  /** Half-length along wall tangent `(-nz, nx)` so partial divider walls never slice the whole room. */
  halfSpan: number;
  minY: number;
  maxY: number;
}

/**
 * Circular floor sanctuary footprint of the Cozy Floor Nest so roaming dinos naturally curve
 * around the twig basket, eggshell, ferns, pond, toadstools & Lv 8 vine arch instead of clipping
 * straight through them, while intentional bedtime / hatching hops enter & exit via the open front rim.
 */
export interface NestZone {
  x: number;
  z: number;
  /** Dino-center avoidance radius in meters (`0.40 m` at Lv 1, `0.46 m` at Lv 2–8). */
  radius: number;
  /** Unit vector pointing out of the open front entrance of the nest (`+Z` default: `(0, 1)`). */
  entryDirX?: number;
  entryDirZ?: number;
}

export interface ObstacleClearanceResult {
  /** Signed clearance in meters outside the pet safety margin (`<= 0` = touching/inside obstacle). */
  clearance: number;
  /** Outward unit normal pointing AWAY from the nearest obstacle/wall into open space. */
  nx: number;
  nz: number;
}

export interface FloorPathResult {
  path: Vec2[];
  /** True when the clamped goal cell was actually reached (false when walled off / best-effort fallback). */
  reachable: boolean;
}

/**
 * Dense 2D floor occupancy grid rasterized from real-world Quest 3 `global mesh`
 * triangles, angled furniture, chair legs, and wall planes in the dino's collision height band.
 * Pure TypeScript (zero Three.js / WebXR DOM imports).
 */
export interface BlockedGrid {
  originX: number;
  originZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** 1 = blocked (inflated by `hardRadiusM` / dino core radius), 0 = walkable */
  cells: Uint8Array;
  /** Tight hard collision core radius (meters) used to build `cells` (soft aisle-centering stays in `edtDistSq`). */
  hardRadiusM?: number;
  /** Optional squared Euclidean Distance Transform (meters²) from un-dilated obstacles for aisle-safe A*. */
  edtDistSq?: Float32Array;
  /** Optional observed cell mask (1 = seen by camera/planes/meshes). */
  observedMask?: Uint8Array;
  /** Optional flood-filled connected walkable component from dino/nest anchor (1 = reachable inside room). */
  reachableMask?: Uint8Array;
  /** Optional upper-air obstacle mask (0.92–2.40 m walls/tall shelves) for obstacle-aware flight! */
  airBlockedCells?: Uint8Array;
  /** Optional squared EDT (meters²) for upper-air obstacles so flying species bank cleanly around walls! */
  airEdtDistSq?: Float32Array;
}

export interface RoomPlayArea {
  /** Center of walkable play area on floor (meters). */
  centerX: number;
  centerZ: number;
  /** Half-extents of bounding floor rectangle (meters). */
  halfWidth: number;
  halfDepth: number;
  /** Floor height in world Y meters. */
  floorY: number;
  /** Wall/obstacle safety padding for dino radius (~0.24m). */
  margin: number;
  obstacles: RectObstacle[];
  /** Optional fine-grained occupancy grid from Quest 3 global room mesh & planes. */
  blockedGrid?: BlockedGrid | null;
  /** Verified vertical wall plane segments for wall-aware floor steering & 3D flight containment. */
  wallPlanes?: WallPlaneBound[];
  /** Elevated horizontal surfaces (couches, tables, beds) the dino can hop onto! */
  hopSurfaces: HopSurface[];
  /** High-altitude roost perches (shelves, chair/sofa backs, tall furniture > 0.72m) for flying dinos! */
  highRoosts: HighRoostSpot[];
  /** Vertical wall & window-frame anchors where flying dinos can cling with wing-wrist claws! */
  wallClings: WallClingSpot[];
  /** Covered under-table / under-desk hideouts where dinos can hide beneath and peek out! */
  hideouts?: HideoutSpot[];
  /** Optional circular Cozy Floor Nest sanctuary obstacle (dinos curve around it during normal play). */
  nestZone?: NestZone | null;
}

export const NEST_RADIUS_BASE = 0.38;
export const NEST_RADIUS_UPGRADED = 0.44;
/** Gentle elevation (meters above `floorY`) so dinos sleeping inside the nest rest atop the leaf cushion. */
export const NEST_CUSHION_Y_OFFSET = 0.022;

export const MIN_HOP_HEIGHT = 0.16;
export const MAX_HOP_HEIGHT = 0.82;
export const MIN_HIGH_ROOST_HEIGHT = 0.72;
export const MAX_HIGH_ROOST_HEIGHT = 2.28;
export const MIN_HOP_AREA_M2 = 0.25;
export const MIN_HIDEOUT_HEIGHT = 0.34;
export const MAX_HIDEOUT_HEIGHT = 1.05;

/** Returns the active hard collision radius (tight core when two-tier EDT is active, else `area.margin`). */
export function getEffectiveHardMargin(area: RoomPlayArea): number {
  const hr = area.blockedGrid?.hardRadiusM;
  return hr !== undefined && hr > 0 ? Math.min(area.margin, hr) : area.margin;
}

export function createDefaultPlaypen(centerX = 0, centerZ = 0, floorY = 0, radius = 1.65): RoomPlayArea {
  return {
    centerX,
    centerZ,
    halfWidth: radius,
    halfDepth: radius,
    floorY,
    margin: 0.24,
    obstacles: [],
    blockedGrid: null,
    hopSurfaces: [],
    highRoosts: [],
    wallClings: [],
    hideouts: [],
  };
}
