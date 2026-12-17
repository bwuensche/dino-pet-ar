import * as THREE from 'three';
import {
  createDefaultPlaypen,
  rebuildHopSurfaces,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../../core/navigation/roomGraph.ts';

export interface MockRoomMeshes {
  readonly desktopHopMeshes: THREE.Mesh[];
  readonly desktopRoostMeshes: THREE.Mesh[];
  readonly desktopWallMeshes: THREE.Mesh[];
}

/**
 * Builds the Tier 3 Desktop 4 m × 4 m fallback living room (floor, flush 2 mm rug, walls,
 * sunlit window frame, floating wall shelf, terracotta sofa, and open-underside coffee table).
 */
export function buildDesktopMockRoom(mockRoomGroup: THREE.Group): MockRoomMeshes {
  const desktopHopMeshes: THREE.Mesh[] = [];
  const desktopRoostMeshes: THREE.Mesh[] = [];
  const desktopWallMeshes: THREE.Mesh[] = [];

  const floorMat = new THREE.MeshStandardMaterial({ color: 0xd8be9e, roughness: 0.84, metalness: 0.0 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  mockRoomGroup.add(floor);

  const rugMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.95 });
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.38, 0.002, 48), rugMat);
  rug.position.set(0, 0.001, 0.05);
  rug.receiveShadow = true;
  mockRoomGroup.add(rug);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.92 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 0.08), wallMat);
  backWall.position.set(0, 1.2, -2.2);
  backWall.name = 'wall_cling_back';
  backWall.receiveShadow = true;
  mockRoomGroup.add(backWall);
  desktopWallMeshes.push(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
  leftWall.position.set(-2.2, 1.2, 0);
  leftWall.name = 'wall_cling_left';
  leftWall.receiveShadow = true;
  mockRoomGroup.add(leftWall);
  desktopWallMeshes.push(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.4), wallMat);
  rightWall.position.set(2.2, 1.2, 0);
  rightWall.name = 'wall_cling_right';
  rightWall.receiveShadow = true;
  mockRoomGroup.add(rightWall);
  desktopWallMeshes.push(rightWall);

  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.7 });
  const backTrim = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.1, 0.02), trimMat);
  backTrim.position.set(0, 0.05, -2.15);
  backTrim.receiveShadow = true;
  mockRoomGroup.add(backTrim);

  // Framed sunlit living-room window on left wall (vertical Wing-Claw Wall Cling showcase!)
  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.98),
    new THREE.MeshBasicMaterial({ color: 0xcbe8f5 }),
  );
  windowGlass.rotation.y = Math.PI * 0.5;
  windowGlass.position.set(-2.15, 1.44, -0.35);
  windowGlass.name = 'wall_cling_window';
  mockRoomGroup.add(windowGlass);
  desktopWallMeshes.push(windowGlass);

  const winFrameMat = new THREE.MeshStandardMaterial({ color: 0xf7f3eb, roughness: 0.55 });
  const winTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.26), winFrameMat);
  winTop.position.set(-2.14, 1.94, -0.35);
  const winBot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.28), winFrameMat);
  winBot.position.set(-2.13, 0.94, -0.35);
  const winL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.02, 0.06), winFrameMat);
  winL.position.set(-2.14, 1.44, -0.95);
  const winR = winL.clone();
  winR.position.z = 0.25;
  const winMidV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.98, 0.03), winFrameMat);
  winMidV.position.set(-2.14, 1.44, -0.35);
  mockRoomGroup.add(winTop, winBot, winL, winR, winMidV);

  // High-altitude Floating Wooden Wall Shelf above the sofa (top at y = 1.50m — Pterodactyl High Roost!)
  const shelfWoodMat = new THREE.MeshStandardMaterial({ color: 0x8d623f, roughness: 0.68 });
  const wallShelf = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.045, 0.26), shelfWoodMat);
  wallShelf.position.set(0, 1.478, -2.03);
  wallShelf.name = 'high_roost_mock_wall_shelf';
  wallShelf.castShadow = true;
  wallShelf.receiveShadow = true;
  mockRoomGroup.add(wallShelf);
  desktopRoostMeshes.push(wallShelf);

  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x45494d, roughness: 0.5, metalness: 0.4 });
  for (const bx of [-0.46, 0.46]) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.2), bracketMat);
    br.position.set(bx, 1.39, -2.06);
    br.castShadow = true;
    mockRoomGroup.add(br);
  }

  // Cozy terracotta sofa against back wall (cushion top at y = 0.43m — jumpable HopSurface!)
  const sofaGroup = new THREE.Group();
  const sofaMat = new THREE.MeshStandardMaterial({ color: 0xb97a63, roughness: 0.88 });
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0xc98972, roughness: 0.9 });

  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.24, 0.8), sofaMat);
  sofaBase.position.set(0, 0.16, -1.65);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  sofaGroup.add(sofaBase);

  const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.16, 0.74), cushionMat);
  sofaSeat.position.set(0, 0.35, -1.62);
  sofaSeat.name = 'hop_surface_mock_sofa';
  sofaSeat.castShadow = true;
  sofaSeat.receiveShadow = true;
  sofaGroup.add(sofaSeat);
  desktopHopMeshes.push(sofaSeat);

  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.2), sofaMat);
  sofaBack.position.set(0, 0.56, -1.96);
  sofaBack.name = 'high_roost_mock_sofa_back';
  sofaBack.castShadow = true;
  sofaBack.receiveShadow = true;
  sofaGroup.add(sofaBack);
  desktopRoostMeshes.push(sofaBack);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.8), sofaMat);
  armL.position.set(-0.92, 0.36, -1.65);
  armL.castShadow = true;
  armL.receiveShadow = true;
  sofaGroup.add(armL);

  const armR = armL.clone();
  armR.position.x = 0.92;
  armR.castShadow = true;
  armR.receiveShadow = true;
  sofaGroup.add(armR);

  mockRoomGroup.add(sofaGroup);

  // Warm wooden side/coffee table (top at y = 0.48m — BOTH jumpable HopSurface AND open under-table HideoutSpot!)
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6e49, roughness: 0.72 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.66), woodMat);
  tableTop.position.set(1.44, 0.46, -0.45);
  tableTop.name = 'hop_surface_mock_table';
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  mockRoomGroup.add(tableTop);
  desktopHopMeshes.push(tableTop);

  for (const [lx, lz] of [
    [1.11, -0.73],
    [1.77, -0.73],
    [1.11, -0.17],
    [1.77, -0.17],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.46, 10), woodMat);
    leg.position.set(lx, 0.23, lz);
    leg.castShadow = true;
    mockRoomGroup.add(leg);
  }

  return { desktopHopMeshes, desktopRoostMeshes, desktopWallMeshes };
}

/**
 * Hides fallback primitive visuals once the Cycles-baked `living_room.glb` finishes loading,
 * while keeping desktop hop/roost/wall collider meshes raycastable at zero draw-call cost.
 */
export function setMockRoomFallbackVisualsVisible(
  mockRoomGroup: THREE.Group,
  meshes: MockRoomMeshes,
  visible: boolean,
): void {
  mockRoomGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isRaycastProxy =
      meshes.desktopHopMeshes.includes(obj) ||
      meshes.desktopRoostMeshes.includes(obj) ||
      meshes.desktopWallMeshes.includes(obj);
    if (isRaycastProxy) {
      obj.visible = true;
      obj.castShadow = visible;
      obj.receiveShadow = visible;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        m.visible = visible;
      }
    } else {
      obj.visible = visible;
    }
  });
}

/**
 * Builds the canonical Desktop 3D Living Room `RoomPlayArea` (sofa, coffee table, bench,
 * cabinets, shelf, high roosts, wall clings, and nest sanctuary).
 */
export function buildDesktopMockPlayArea(nestZoneBondLevel: number, nestZoneEnabled: boolean): RoomPlayArea {
  const playArea = createDefaultPlaypen(0, 0, 0, 1.95);
  setPlayAreaNestZone(playArea, 0, 0, nestZoneBondLevel, nestZoneEnabled);
  playArea.obstacles = [
    {
      id: 'mock_sofa',
      label: 'couch',
      minX: -1.02,
      maxX: 1.02,
      minZ: -2.07,
      maxZ: -1.24,
      height: 0.43,
      // Exclude sculpted armrests (|x| > 0.82) & backrest cushions (z < -1.73) from the walkable seat top
      walkableTop: { minX: -0.82, maxX: 0.82, minZ: -1.73, maxZ: -1.24 },
      // Keep dinos clear of both sculpted throw pillows (room_pillow_L & room_pillow_R) on the couch
      surfaceBlockers: [
        { minX: -0.83, maxX: -0.5, minZ: -1.84, maxZ: -1.58 },
        { minX: 0.5, maxX: 0.83, minZ: -1.84, maxZ: -1.58 },
      ],
    },
    {
      id: 'mock_table',
      label: 'table',
      minX: 1.06,
      maxX: 1.82,
      minZ: -0.78,
      maxZ: -0.12,
      height: 0.48,
      // Keep dinos clear of the storybook, ceramic cocoa mug & biscuit saucer on the far right of the tabletop
      surfaceBlockers: [{ minX: 1.5, maxX: 1.82, minZ: -0.78, maxZ: -0.2 }],
    },
    {
      id: 'mock_window_bench',
      label: 'couch',
      minX: -2.15,
      maxX: -1.73,
      minZ: -0.91,
      maxZ: 0.21,
      height: 0.42,
      // Keep dinos clear of the back-end mustard accent pillow (bench_mini_pillow, z in [-0.89, -0.65])
      walkableTop: { minX: -2.15, maxX: -1.73, minZ: -0.64, maxZ: 0.21 },
    },
    {
      id: 'mock_floor_lamp',
      label: 'lamp',
      minX: -2.1,
      maxX: -1.74,
      minZ: -2.1,
      maxZ: -1.74,
      height: 1.88,
    },
    {
      id: 'mock_record_cabinet',
      label: 'cabinet',
      minX: -1.78,
      maxX: -1.16,
      minZ: -2.07,
      maxZ: -1.69,
      height: 0.9,
    },
    {
      id: 'mock_curiosity_shelf',
      label: 'shelf',
      minX: 1.2,
      maxX: 1.88,
      minZ: -2.13,
      maxZ: -1.78,
      height: 1.15,
    },
    {
      id: 'mock_plant_stand',
      label: 'plant',
      minX: 1.72,
      maxX: 2.12,
      minZ: -1.35,
      maxZ: -0.95,
      height: 0.95,
    },
    {
      id: 'mock_toy_basket',
      label: 'basket',
      minX: 1.51,
      maxX: 1.97,
      minZ: 0.21,
      maxZ: 0.67,
      height: 0.35,
    },
    { id: 'mock_floor_pouf', label: 'pouf', minX: -1.98, maxX: -1.54, minZ: 0.6, maxZ: 1.04, height: 0.21 },
    {
      id: 'mock_floor_mirror',
      label: 'mirror',
      minX: 1.82,
      maxX: 2.18,
      minZ: 0.62,
      maxZ: 1.12,
      height: 0.78,
    },
  ];
  playArea.highRoosts = [
    {
      id: 'mock_wall_shelf',
      label: 'wall shelf',
      x: 0.0,
      y: 1.5,
      z: -2.01,
      minX: -0.42,
      maxX: 0.42,
      minZ: -2.14,
      maxZ: -1.9,
    },
    {
      id: 'mock_sofa_back',
      label: 'sofa back',
      x: 0.0,
      y: 0.81,
      z: -1.97,
      minX: -0.78,
      maxX: 0.78,
      minZ: -2.06,
      maxZ: -1.88,
    },
  ];
  playArea.wallClings = [
    {
      id: 'mock_window_frame',
      label: 'window frame',
      x: -2.12,
      y: 1.46,
      z: -0.35,
      nx: 1,
      nz: 0,
    },
    {
      id: 'mock_back_wall',
      label: 'back wall',
      x: -1.28,
      y: 1.48,
      z: -2.14,
      nx: 0,
      nz: 1,
    },
    {
      id: 'mock_right_wall',
      label: 'right wall',
      x: 2.14,
      y: 1.46,
      z: 0.62,
      nx: -1,
      nz: 0,
    },
  ];
  rebuildHopSurfaces(playArea);
  return playArea;
}

/** Disposes all deduplicated geometries and materials owned by the mock room group. */
export function disposeMockRoom(mockRoomGroup: THREE.Group): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  mockRoomGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      geos.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) mats.add(m);
      } else {
        mats.add(obj.material);
      }
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  mockRoomGroup.clear();
}
