/**
 * Pure-TS Room Navigation Barrel (`src/core/roomGraph.ts`).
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
  type Vec2,
  type WallClingSpot,
  type WallPlaneBound,
} from './navigation/types.ts';

export {
  buildBlockedGridFromMask,
  buildBlockedGridFromPoints,
  computeReachableMask,
  isPointBlockedByWallPlanes,
  isPointInBlockedGrid,
  isPointReachable,
  isPointWalkable,
  sampleFilledPolygonXZ,
} from './navigation/blockedGrid.ts';

export {
  clampToPlayArea,
  expandPlayAreaToInclude,
  getObstacleClearanceAndNormal,
  hasClearFloorLine,
  stepFloorSafe,
} from './navigation/clearanceAndSliding.ts';

export {
  clampToHighRoost,
  clampToHopSurface,
  findHighRoostAt,
  findHopSurfaceAt,
  findNearestWallCling,
  getBodyOverheadClearanceY,
  getHideoutById,
  getHighRoostById,
  getHopSurfaceById,
  getNestFrontEntryPoint,
  getNestObstacleRadius,
  getOverheadClearanceY,
  isPointInNestZone,
  isPointOnHopSurface,
  nearestLaunchPoint,
  pickHideoutEntryFacing,
  pickNearestHideoutEntry,
  rebuildHideoutSpots,
  rebuildHopSurfaces,
  sampleHopSurfacePoint,
  setPlayAreaNestZone,
} from './navigation/furnitureSpots.ts';

export { findFloorPath, findFloorPathDetailed, sampleWanderPoint } from './navigation/floorPathfinder.ts';

export { getAirspaceSteerPush, isAirspaceClear } from './navigation/airspace.ts';
