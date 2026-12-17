/**
 * Reusable Room Interest Catalog (`src/core/mind/roomInterestCatalog.ts`).
 *
 * Turns spatial room geometry (`RoomPlayArea`), interactive Cozy Floor Nest props,
 * sunlight/time-of-day cues, resting toys, and player presence into typed `RoomInterest`
 * affordances that work gracefully across Desktop 3D Room, Photo Playroom, Android AR,
 * and Meta Quest 3.
 */

import { clampToPlayArea } from '../navigation/roomGraph.ts';
import type { RoomPlayArea } from '../navigation/types.ts';
import {
  MAX_ROOM_INTERESTS,
  type MindEnvironmentSnapshot,
  type RoomInterest,
  type RoomInterestKind,
  type RoomInterestPool,
} from './types.ts';

export function createRoomInterestPool(): RoomInterestPool {
  const items: RoomInterest[] = [];
  for (let i = 0; i < MAX_ROOM_INTERESTS; i++) {
    items.push({
      id: '',
      kind: 'open_floor',
      x: 0,
      y: 0,
      z: 0,
      approachX: 0,
      approachZ: 0,
      label: '',
      salience: 0,
      surfaceId: null,
      hideoutId: null,
      roostId: null,
    });
  }
  return { items, count: 0 };
}

function pushInterest(
  pool: RoomInterestPool,
  id: string,
  kind: RoomInterestKind,
  x: number,
  y: number,
  z: number,
  approachX: number,
  approachZ: number,
  label: string,
  salience: number,
  surfaceId: string | null = null,
  hideoutId: string | null = null,
  roostId: string | null = null,
): void {
  if (pool.count >= pool.items.length) return;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    !Number.isFinite(approachX) ||
    !Number.isFinite(approachZ)
  ) {
    return;
  }
  const slot = pool.items[pool.count++];
  slot.id = id;
  slot.kind = kind;
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.approachX = approachX;
  slot.approachZ = approachZ;
  slot.label = label;
  slot.salience = Math.max(0, Math.min(1, salience));
  slot.surfaceId = surfaceId;
  slot.hideoutId = hideoutId;
  slot.roostId = roostId;
}

/**
 * Rebuilds the room's current points of interest into the pre-allocated pool.
 */
export function populateRoomInterests(
  pool: RoomInterestPool,
  area: RoomPlayArea,
  env: MindEnvironmentSnapshot,
  dinoX: number,
  dinoZ: number,
  playerX: number,
  playerZ: number,
  nestX: number,
  nestZ: number,
  effectivePlayerIdleSec = env.playerIdleSec,
): RoomInterestPool {
  pool.count = 0;
  const floorY = area.floorY;

  // 1. Player vantage zone (comfortable proxemic conversation spot facing the kid)
  const pDx = dinoX - playerX;
  const pDz = dinoZ - playerZ;
  const pDist = Math.hypot(pDx, pDz);
  const ux = pDist > 1e-4 ? pDx / pDist : 0;
  const uz = pDist > 1e-4 ? pDz / pDist : 1;
  const playerSpot = clampToPlayArea(area, playerX + ux * 0.85, playerZ + uz * 0.85);
  pushInterest(
    pool,
    'player_vantage',
    'player',
    playerX,
    floorY + 0.95,
    playerZ,
    playerSpot.x,
    playerSpot.z,
    'Player',
    effectivePlayerIdleSec >= 8 ? 0.92 : 0.68,
  );

  // 2. Warm sunlit window patch (strongest in morning/afternoon/sunset, muted at night)
  if (env.sunbeamActive && env.timeOfDay !== 'night') {
    const sunApproach = clampToPlayArea(area, env.sunbeamX, env.sunbeamZ);
    const sunSalience = env.timeOfDay === 'sunset' ? 0.95 : env.timeOfDay === 'afternoon' ? 0.86 : 0.78;
    pushInterest(
      pool,
      'room_sunbeam',
      'sunbeam',
      env.sunbeamX,
      Math.max(floorY + 0.05, env.sunbeamY),
      env.sunbeamZ,
      sunApproach.x,
      sunApproach.z,
      'Sunbeam',
      sunSalience,
    );
  }

  // 3. Resting idle floor toys (ball / melon waiting to be cheekily nudged!)
  if (env.idleBallActive) {
    const ballSpot = clampToPlayArea(area, env.idleBallX, env.idleBallZ);
    pushInterest(
      pool,
      'idle_ball',
      'idle_ball',
      env.idleBallX,
      Math.max(floorY + 0.05, env.idleBallY),
      env.idleBallZ,
      ballSpot.x,
      ballSpot.z,
      'Resting Ball',
      0.9,
    );
  }
  if (env.idleMelonActive) {
    const melonSpot = clampToPlayArea(area, env.idleMelonX, env.idleMelonZ);
    pushInterest(
      pool,
      'idle_melon',
      'idle_melon',
      env.idleMelonX,
      Math.max(floorY + 0.07, env.idleMelonY),
      env.idleMelonZ,
      melonSpot.x,
      melonSpot.z,
      'Resting Melon',
      0.88,
    );
  }

  // 4. Furniture edges (up to 4 nearest hoppable surfaces: couch, coffee table, bench)
  const surfLimit = Math.min(4, area.hopSurfaces.length);
  for (let i = 0; i < surfLimit; i++) {
    const surf = area.hopSurfaces[i];
    const cx = (surf.minX + surf.maxX) * 0.5;
    const cz = (surf.minZ + surf.maxZ) * 0.5;
    let bestX = cx;
    let bestZ = cz;
    let bestD = Infinity;
    for (let j = 0; j < surf.launchPoints.length; j++) {
      const lp = surf.launchPoints[j];
      const d = Math.hypot(lp.x - dinoX, lp.z - dinoZ);
      if (d < bestD) {
        bestD = d;
        bestX = lp.x;
        bestZ = lp.z;
      }
    }
    const safeApproach = clampToPlayArea(area, bestX, bestZ);
    pushInterest(
      pool,
      `furn_${surf.id}`,
      'furniture_edge',
      cx,
      surf.surfaceY,
      cz,
      safeApproach.x,
      safeApproach.z,
      surf.label || 'Furniture',
      0.76,
      surf.id,
    );
  }

  // 5. Under-table hideouts (up to 2)
  const hideouts = area.hideouts ?? [];
  const hideLimit = Math.min(2, hideouts.length);
  for (let i = 0; i < hideLimit; i++) {
    const h = hideouts[i];
    const entry = h.entryPoints[0];
    if (!entry) continue;
    const safeEntry = clampToPlayArea(area, entry.outX, entry.outZ);
    pushInterest(
      pool,
      `hide_${h.id}`,
      'hideout',
      h.hideX,
      floorY + 0.14,
      h.hideZ,
      safeEntry.x,
      safeEntry.z,
      h.label || 'Hideout',
      0.78,
      null,
      h.id,
    );
  }

  // 6. High roosts & wall clings (for aerial scouting species!)
  const roosts = area.highRoosts ?? [];
  const roostLimit = Math.min(2, roosts.length);
  for (let i = 0; i < roostLimit; i++) {
    const r = roosts[i];
    const safeFloor = clampToPlayArea(area, r.x, r.z);
    pushInterest(
      pool,
      `roost_${r.id}`,
      'high_roost',
      r.x,
      r.y,
      r.z,
      safeFloor.x,
      safeFloor.z,
      r.label || 'High Shelf',
      0.8,
      null,
      null,
      r.id,
    );
  }

  const wallClings = area.wallClings ?? [];
  const wallLimit = Math.min(2, wallClings.length);
  for (let i = 0; i < wallLimit; i++) {
    const w = wallClings[i];
    const safeFloor = clampToPlayArea(area, w.x + w.nx * 0.45, w.z + w.nz * 0.45);
    pushInterest(
      pool,
      `wall_${w.id}`,
      'wall_cling',
      w.x,
      w.y,
      w.z,
      safeFloor.x,
      safeFloor.z,
      w.label || 'Wall Perch',
      0.74,
    );
  }

  // 7. Cozy Floor Nest affordances (always clear of NestZone radius!)
  const nestClearRadius = (area.nestZone?.radius ?? 0.42) + 0.14;
  const nestCushionSpot = clampToPlayArea(area, nestX, nestZ + nestClearRadius);
  pushInterest(
    pool,
    'nest_cushion',
    'nest_cushion',
    nestX,
    floorY + 0.12,
    nestZ,
    nestCushionSpot.x,
    nestCushionSpot.z,
    'Cozy Nest',
    0.66,
  );
  if (env.nestPondUnlocked) {
    const pondSpot = clampToPlayArea(area, nestX + nestClearRadius * 0.85, nestZ + nestClearRadius * 0.65);
    pushInterest(
      pool,
      'nest_pond',
      'nest_pond',
      nestX + 0.34,
      floorY + 0.08,
      nestZ + 0.24,
      pondSpot.x,
      pondSpot.z,
      'Wishing Pond',
      0.84,
    );
  }
  if (env.nestToadstoolUnlocked) {
    const toadSpot = clampToPlayArea(area, nestX - nestClearRadius * 0.85, nestZ + nestClearRadius * 0.65);
    pushInterest(
      pool,
      'nest_toadstool',
      'nest_toadstool',
      nestX - 0.34,
      floorY + 0.16,
      nestZ + 0.22,
      toadSpot.x,
      toadSpot.z,
      'Musical Toadstools',
      0.86,
    );
  }

  // 8. 3D Living Room interactive toybox props (strictly gated on env.livingRoomVisible so AR stays clean!)
  if (env.livingRoomVisible) {
    // Approach sits squarely along the camera-angled mirror's outward normal (-0.945, +0.313) at 0.56 m
    const mirrorSpot = clampToPlayArea(area, 1.46, 0.98);
    pushInterest(
      pool,
      'room_mirror',
      'room_mirror',
      2.0,
      floorY + 0.38,
      0.86,
      mirrorSpot.x,
      mirrorSpot.z,
      'Storybook Mirror',
      0.88,
    );

    if (env.livingRoomBlocksStacked) {
      const blocksSpot = clampToPlayArea(area, -0.73, 0.72);
      pushInterest(
        pool,
        'room_blocks',
        'room_blocks',
        -1.05,
        floorY + 0.24,
        0.76,
        blocksSpot.x,
        blocksSpot.z,
        'Wooden Block Tower',
        0.95,
      );
    }

    const mobileSpot = clampToPlayArea(area, -1.18, 0.16);
    pushInterest(
      pool,
      'room_mobile',
      'room_mobile',
      -1.34,
      floorY + 1.06,
      0.1,
      mobileSpot.x,
      mobileSpot.z,
      'Starlight Wind-Chime Mobile',
      0.93,
    );

    const recordSpot = clampToPlayArea(area, -1.34, -1.36);
    pushInterest(
      pool,
      'room_record_player',
      'room_record_player',
      -1.46,
      floorY + 0.68,
      -1.86,
      recordSpot.x,
      recordSpot.z,
      'Vintage Record Player',
      env.livingRoomRecordPlaying ? 0.9 : 0.78,
    );

    const poufSpot = clampToPlayArea(area, -1.42, 0.82);
    pushInterest(
      pool,
      'room_pouf',
      'room_pouf',
      -1.76,
      floorY + 0.16,
      0.82,
      poufSpot.x,
      poufSpot.z,
      'Knitted Floor Pouf',
      0.76,
    );

    const plantSpot = clampToPlayArea(area, 1.52, -1.04);
    pushInterest(
      pool,
      'room_plant',
      'room_plant',
      1.9,
      floorY + 0.48,
      -1.12,
      plantSpot.x,
      plantSpot.z,
      'Potted Monstera',
      0.74,
    );

    if (env.livingRoomStarGlobeOn) {
      const globeSpot = clampToPlayArea(area, 1.12, -1.16);
      pushInterest(
        pool,
        'room_star_globe',
        'room_star_globe',
        1.6,
        floorY + 1.12,
        -1.94,
        globeSpot.x,
        globeSpot.z,
        'Starlight Globe',
        0.88,
      );
    }
  }

  // 8b. Portable Woven Toy Basket (works in BOTH 3D Living Room AND AR / Photo Playroom, only when no basket toy is out!)
  if ((env.toyBasketPlaced || env.livingRoomVisible) && !env.toyBasketHasActiveToy) {
    const bx = env.toyBasketPlaced ? env.toyBasketX : 1.74;
    const by = env.toyBasketPlaced ? env.toyBasketY : floorY;
    const bz = env.toyBasketPlaced ? env.toyBasketZ : 0.44;
    const toCenterX = area.centerX - bx;
    const toCenterZ = area.centerZ - bz;
    const distC = Math.hypot(toCenterX, toCenterZ);
    const appDirX = distC > 0.08 ? toCenterX / distC : -1;
    const appDirZ = distC > 0.08 ? toCenterZ / distC : 0;
    const basketSpot = clampToPlayArea(area, bx + appDirX * 0.48, bz + appDirZ * 0.48);
    pushInterest(
      pool,
      'room_toy_basket',
      'room_toy_basket',
      bx,
      by + 0.24,
      bz,
      basketSpot.x,
      basketSpot.z,
      'Woven Toy Basket',
      0.94,
    );
  }

  // 9. Guaranteed open-floor curiosity spot (ensures every room, even an empty playpen, has affordances)
  const openX = area.centerX + (dinoX >= area.centerX ? -0.45 : 0.45);
  const openZ = area.centerZ + (dinoZ >= area.centerZ ? -0.35 : 0.35);
  const openSpot = clampToPlayArea(area, openX, openZ);
  pushInterest(
    pool,
    'open_floor_spot',
    'open_floor',
    openSpot.x,
    floorY + 0.04,
    openSpot.z,
    openSpot.x,
    openSpot.z,
    'Open Floor',
    0.48,
  );

  return pool;
}

/**
 * Finds the highest-salience interest matching `kind` inside the pre-allocated pool.
 */
export function findBestInterestByKind(
  pool: RoomInterestPool,
  kind: RoomInterestKind,
  dinoX: number,
  dinoZ: number,
): RoomInterest | null {
  let best: RoomInterest | null = null;
  let bestRank = -Infinity;
  for (let i = 0; i < pool.count; i++) {
    const item = pool.items[i];
    if (item.kind !== kind) continue;
    const dist = Math.hypot(item.approachX - dinoX, item.approachZ - dinoZ);
    // Prefer salient spots within a pleasant walking range (avoid trivial 0cm self-spots on furniture)
    const distFit = dist < 0.2 ? 0.65 : dist <= 2.4 ? 1.0 : Math.max(0.45, 1.0 - (dist - 2.4) * 0.2);
    const rank = item.salience * distFit;
    if (rank > bestRank) {
      bestRank = rank;
      best = item;
    }
  }
  return best;
}
