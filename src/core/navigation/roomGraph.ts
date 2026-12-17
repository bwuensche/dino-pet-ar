/**
 * Pure-TS Room Navigation Barrel (`src/core/navigation/roomGraph.ts`).
 *
 * Re-exports all public navigation types, constants, occupancy/reachability helpers,
 * clearance & wall-sliding math, furniture spot builders, binary-heap A* pathfinding,
 * and 3D aerial airspace steering from the strictly acyclic `src/core/navigation/*` modules.
 */

export {
  createDefaultPlaypen,
  getEffectiveHardMargin,
  MAX_HIDEOUT_HEIGHT,
  MAX_HIGH_ROOST_HEIGHT,
  MAX_HOP_HEIGHT,
  MIN_HIDEOUT_HEIGHT,
  MIN_HIGH_ROOST_HEIGHT,
  MIN_HOP_AREA_M2,
  MIN_HOP_HEIGHT,
  NEST_CUSHION_Y_OFFSET,
  NEST_RADIUS_BASE,
  NEST_RADIUS_UPGRADED,
  type BlockedGrid,
  type FloorPathResult,
  type HideoutEntry,
  type HideoutSpot,
  type HighRoostSpot,
  type HopSurface,
  type NestZone,
  type ObstacleClearanceResult,
  type RectObstacle,
  type RoomPlayArea,
  type SurfaceBlockerRect,
  type Vec2,
  type WallClingSpot,
  type WallPlaneBound,
} from './types.ts';

export {
  buildBlockedGridFromMask,
  computeReachableMask,
  isPointBlockedByWallPlanes,
  isPointInBlockedGrid,
  isPointReachable,
  isPointWalkable,
} from './blockedGrid.ts';

export {
  clampToPlayArea,
  expandPlayAreaToInclude,
  getObstacleClearanceAndNormal,
  hasClearFloorLine,
  stepFloorSafe,
} from './clearanceAndSliding.ts';

export {
  clampToHighRoost,
  clampToHopSurface,
  findHighRoostAt,
  findHopSurfaceAt,
  findNearestWallCling,
  findTargetHopSurface,
  getBodyOverheadClearanceY,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getNestFrontEntryPoint,
  getNestObstacleRadius,
  getOverheadClearanceY,
  isPointInNestZone,
  isPointOnHighRoost,
  isPointOnHopSurface,
  nearestLaunchPoint,
  pickHideoutEntryFacing,
  pickNearestHideoutEntry,
  rebuildHideoutSpots,
  rebuildHopSurfaces,
  resolveBrachioSurfaceEdgeGoal,
  sampleHopSurfacePoint,
  setPlayAreaNestZone,
} from './furnitureSpots.ts';

export { findFloorPath, findFloorPathDetailed, sampleWanderPoint } from './floorPathfinder.ts';

export { getAirspaceSteerPush, isAirspaceClear } from './airspace.ts';
