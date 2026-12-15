import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  buildBlockedGridFromMask,
  createDefaultPlaypen,
  setPlayAreaNestZone,
  type RoomPlayArea,
} from '../../../src/core/navigation/roomGraph.ts';
import {
  BOWLING_MELON_RADIUS,
  computeGroundedSphereVisualY,
  FETCH_BALL_RADIUS,
  resolveToyRoomCollision,
  type ToyBounceResult,
} from '../../../src/core/sims/toyPhysics.ts';
import { createGpuDisposalRegistry, disposeObject3DTree } from '../../../src/render/scene/gltfLoaders.ts';
import { PlayroomToySims } from '../../../src/core/sims/playroomToysSim.ts';
import { ToyManager } from '../../../src/render/toys/toyManager.ts';
import { buildDesktopMockPlayArea } from '../../../src/xr/spatial/mockRoomBuilder.ts';

function buildGridWithSolidWallAtX(wallX: number, inflateRadiusM = 0.22) {
  const res = 0.06;
  const cols = 60;
  const rows = 60;
  const originX = -1.8;
  const originZ = -1.8;
  const raw = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = originX + (c + 0.5) * res;
      if (wx >= wallX) {
        raw[r * cols + c] = 1;
      }
    }
  }
  return buildBlockedGridFromMask(originX, originZ, cols, rows, res, raw, inflateRadiusM);
}

describe('Toy ground physics & anti-flicker stability', () => {
  it('keeps an item rock-solid when placed in the dino-inflated BlockedGrid halo outside true solid geometry', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    // True solid obstacle starts at x = 0.80m; dino-inflated BlockedGrid extends to x = 0.58m.
    area.blockedGrid = buildGridWithSolidWallAtX(0.8, 0.22);

    // Place a fetch ball at x = 0.66m (14cm from wall -> inside dino halo, well clear of solid wall)
    const pos = { x: 0.66, y: 0.048, z: 0.0 };
    const vel = { x: 0.015, y: 0, z: -0.01 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    const dt = 1 / 72;

    let maxStepDelta = 0;
    let signFlips = 0;
    let prevVxSign = Math.sign(vel.x);

    for (let f = 0; f < 120; f++) {
      const prevX = pos.x;
      const prevZ = pos.z;
      const drag = Math.exp(-dt * 2.2);
      vel.x *= drag;
      vel.z *= drag;
      if (Math.hypot(vel.x, vel.z) < 0.035) {
        vel.x = 0;
        vel.z = 0;
      }
      pos.x += vel.x * dt;
      pos.z += vel.z * dt;
      resolveToyRoomCollision(pos, vel, area, 0.048, 0.76, dt, out);

      const stepDelta = Math.hypot(pos.x - prevX, pos.z - prevZ);
      if (stepDelta > maxStepDelta) maxStepDelta = stepDelta;
      const vxSign = Math.sign(vel.x);
      if (vxSign !== 0 && prevVxSign !== 0 && vxSign !== prevVxSign) signFlips += 1;
      if (vxSign !== 0) prevVxSign = vxSign;
    }

    expect(signFlips).toBe(0);
    expect(maxStepDelta).toBeLessThan(0.002);
    expect(pos.x).toBeCloseTo(0.66, 3);
    expect(vel.x).toBe(0);
    expect(vel.z).toBe(0);
  });

  it('bounces cleanly out of a true solid BlockedGrid cell and settles with zero 90Hz ping-pong flicker', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    area.blockedGrid = buildGridWithSolidWallAtX(0.8, 0.22);

    // Toss a treat right into the solid wall face at x = 0.78m
    const pos = { x: 0.78, y: 0.036, z: 0.1 };
    const vel = { x: 0.55, y: 0, z: 0.08 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    const dt = 1 / 90;

    let lateMaxDelta = 0;
    for (let f = 0; f < 180; f++) {
      const prevX = pos.x;
      const prevZ = pos.z;
      const drag = Math.exp(-dt * 2.8);
      vel.x *= drag;
      vel.z *= drag;
      if (Math.hypot(vel.x, vel.z) < 0.035) {
        vel.x = 0;
        vel.z = 0;
      }
      pos.x += vel.x * dt;
      pos.z += vel.z * dt;
      resolveToyRoomCollision(pos, vel, area, 0.036, 0.5, dt, out);

      if (f >= 60) {
        lateMaxDelta = Math.max(lateMaxDelta, Math.hypot(pos.x - prevX, pos.z - prevZ));
      }
    }

    // Should have reflected away from wall (x < 0.78) and come to complete flicker-free rest!
    expect(pos.x).toBeLessThan(0.76);
    expect(lateMaxDelta).toBeLessThan(0.0005);
    expect(vel.x).toBe(0);
    expect(vel.z).toBe(0);
  });

  it('does not vibrate items resting inside a legacy BlockedGrid without edtDistSq', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    const grid = buildGridWithSolidWallAtX(0.2, 0.22);
    delete grid.edtDistSq;
    area.blockedGrid = grid;

    const pos = { x: 0.35, y: 0.048, z: 0.0 };
    const vel = { x: 0.06, y: 0, z: -0.05 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };

    let maxStepDelta = 0;
    for (let f = 0; f < 90; f++) {
      const prevX = pos.x;
      const prevZ = pos.z;
      pos.x += vel.x * (1 / 72);
      pos.z += vel.z * (1 / 72);
      resolveToyRoomCollision(pos, vel, area, 0.048, 0.76, 1 / 72, out);
      maxStepDelta = Math.max(maxStepDelta, Math.hypot(pos.x - prevX, pos.z - prevZ));
    }

    expect(vel.x).toBe(0);
    expect(vel.z).toBe(0);
    expect(maxStepDelta).toBeLessThan(0.002);
  });

  it('lets items rest calmly on top of a low sofa/table (< 0.58m) without BlockedGrid horizontal jitter', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    area.obstacles = [
      {
        id: 'low_sofa',
        label: 'couch',
        minX: -0.5,
        maxX: 0.5,
        minZ: -1.2,
        maxZ: -0.4,
        height: 0.44,
        obb: { cx: 0, cz: -0.8, hx: 0.5, hz: 0.4, yaw: 0, area: 0.8, fillRatio: 1 },
      },
    ];
    // Mark the sofa footprint solid in BlockedGrid too (just like real Quest/ARCore scans)
    const res = 0.06;
    const cols = 60;
    const rows = 60;
    const originX = -1.8;
    const originZ = -1.8;
    const raw = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = originX + (c + 0.5) * res;
        const wz = originZ + (r + 0.5) * res;
        if (wx >= -0.5 && wx <= 0.5 && wz >= -1.2 && wz <= -0.4) {
          raw[r * cols + c] = 1;
        }
      }
    }
    area.blockedGrid = buildBlockedGridFromMask(originX, originZ, cols, rows, res, raw, 0.2);

    const pos = { x: 0.0, y: 0.44 + 0.036, z: -0.8 };
    const vel = { x: 0.12, y: -0.1, z: -0.05 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    const dt = 1 / 72;

    let lateMaxDelta = 0;
    for (let f = 0; f < 120; f++) {
      const prevX = pos.x;
      const prevY = pos.y;
      const prevZ = pos.z;
      vel.y += -7.8 * dt;
      pos.x += vel.x * dt;
      pos.y += vel.y * dt;
      pos.z += vel.z * dt;
      resolveToyRoomCollision(pos, vel, area, 0.036, 0.5, dt, out);
      if (f >= 45) {
        lateMaxDelta = Math.max(lateMaxDelta, Math.hypot(pos.x - prevX, pos.y - prevY, pos.z - prevZ));
      }
    }

    expect(out.onSurfaceTop).toBe(true);
    expect(pos.y).toBeCloseTo(0.44 + 0.036, 4);
    expect(lateMaxDelta).toBeLessThan(0.0005);
    expect(vel.x).toBe(0);
    expect(vel.z).toBe(0);
  });

  it('allows items to rest and roll underneath an openUnderneath table without being ejected', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    area.obstacles = [
      {
        id: 'coffee_table',
        label: 'table',
        minX: -0.45,
        maxX: 0.45,
        minZ: -0.35,
        maxZ: 0.35,
        height: 0.48,
        openUnderneath: true,
        obb: { cx: 0, cz: 0, hx: 0.45, hz: 0.35, yaw: 0, area: 0.63, fillRatio: 1 },
      },
    ];

    const pos = { x: 0.05, y: 0.048, z: -0.02 };
    const vel = { x: 0, y: 0, z: 0 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };

    for (let f = 0; f < 60; f++) {
      resolveToyRoomCollision(pos, vel, area, 0.048, 0.76, 1 / 72, out);
    }

    expect(out.bounced).toBe(false);
    expect(pos.x).toBeCloseTo(0.05, 5);
    expect(pos.z).toBeCloseTo(-0.02, 5);
  });

  it('uses rotated OBB footprint instead of inflated AABB corners so items on open floor beside rotated furniture stay still', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 1.8);
    const yaw = Math.PI / 4; // 45-degree rotated sofa
    // Centered at (0, 0) with hx=0.7, hz=0.25; AABB spans ~[-0.67, 0.67] on both axes,
    // so (0.55, -0.55) is INSIDE the AABB but well OUTSIDE the rotated OBB!
    area.obstacles = [
      {
        id: 'rot_sofa',
        label: 'couch',
        minX: -0.68,
        maxX: 0.68,
        minZ: -0.68,
        maxZ: 0.68,
        height: 0.46,
        obb: { cx: 0, cz: 0, hx: 0.7, hz: 0.25, yaw, area: 0.7, fillRatio: 1 },
      },
    ];

    const pos = { x: 0.55, y: 0.036, z: -0.55 };
    const vel = { x: 0, y: 0, z: 0 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };

    resolveToyRoomCollision(pos, vel, area, 0.036, 0.5, 1 / 72, out);
    expect(out.bounced).toBe(false);
    expect(pos.x).toBeCloseTo(0.55, 5);
    expect(pos.z).toBeCloseTo(-0.55, 5);
  });

  it('deflects low rolling balls off the Cozy Floor Nest rim while letting high arcs fly cleanly over it', () => {
    const area: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 2.0);
    setPlayAreaNestZone(area, 0, 0, 8, true);

    // 1. Low rolling fetch ball hitting the twig rim bounces radially outward!
    const pos = { x: 0.0, y: 0.06, z: 0.32 };
    const vel = { x: 0.0, y: 0.0, z: -1.4 };
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    resolveToyRoomCollision(pos, vel, area, 0.06, 0.76, 1 / 72, out);
    expect(out.bounced).toBe(true);
    expect(pos.z).toBeGreaterThanOrEqual(0.39);
    expect(vel.z).toBeGreaterThan(0.5);

    // 2. High-arcing airborne throw clears the nest unobstructed
    const airPos = { x: 0.0, y: 0.48, z: 0.05 };
    const airVel = { x: 0.0, y: 0.2, z: -1.4 };
    const airOut: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };
    resolveToyRoomCollision(airPos, airVel, area, 0.06, 0.76, 1 / 72, airOut);
    expect(airOut.bounced).toBe(false);
    expect(airPos.z).toBeCloseTo(0.05, 5);
  });

  it('keeps rolled + squashed/highlighted/bloomed balls cleanly above the floor across all 3D roll orientations', () => {
    const floorY = 0;
    const outerWrapper = new THREE.Group();
    const innerBall = new THREE.Object3D();
    outerWrapper.add(innerBall);

    // Sample 26 points on the sphere of radius FETCH_BALL_RADIUS (poles, equatorial belt, diagonals)
    const spherePts: THREE.Vector3[] = [];
    for (let xi = -1; xi <= 1; xi++) {
      for (let yi = -1; yi <= 1; yi++) {
        for (let zi = -1; zi <= 1; zi++) {
          if (xi === 0 && yi === 0 && zi === 0) continue;
          spherePts.push(new THREE.Vector3(xi, yi, zi).normalize().multiplyScalar(FETCH_BALL_RADIUS));
        }
      }
    }

    // Test impact squash (0.68), normal rest (1.0), bloom overshoot (1.12), hover highlight (1.15), and bounce stretch
    const testCases: Array<{ centerY: number; scaleY: number; mul: number }> = [
      { centerY: floorY + FETCH_BALL_RADIUS, scaleY: 0.68, mul: 1.0 },
      { centerY: floorY + FETCH_BALL_RADIUS, scaleY: 1.0, mul: 1.0 },
      { centerY: floorY + FETCH_BALL_RADIUS, scaleY: 1.0, mul: 1.15 },
      { centerY: floorY + FETCH_BALL_RADIUS, scaleY: 1.0, mul: 1.12 },
      { centerY: floorY + FETCH_BALL_RADIUS + 0.002, scaleY: 1.11, mul: 1.0 },
      { centerY: floorY + FETCH_BALL_RADIUS * 0.5, scaleY: 1.0, mul: 1.0 }, // low hand / carried near floor
    ];
    const rollAngles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI];

    const worldPt = new THREE.Vector3();
    const invQ = new THREE.Quaternion();
    const localSouthPole = new THREE.Vector3();
    let worstMinWorldY = Infinity;
    let worstSquashGap = 0;
    for (const tc of testCases) {
      const sy = tc.scaleY;
      const sxz = 1 / Math.sqrt(sy);
      const effectiveScaleY = tc.mul * sy;
      outerWrapper.scale.set(tc.mul * sxz, effectiveScaleY, tc.mul * sxz);
      const visualY = computeGroundedSphereVisualY(tc.centerY, floorY, FETCH_BALL_RADIUS, effectiveScaleY);
      outerWrapper.position.set(0, visualY, 0);

      for (const rx of rollAngles) {
        for (const rz of rollAngles) {
          innerBall.rotation.set(rx, 0.37, rz);
          outerWrapper.updateMatrixWorld(true);
          // Exact geometric lowest point on the continuous rotated sphere + all 26 discrete sample points
          invQ.copy(innerBall.quaternion).invert();
          localSouthPole.set(0, -FETCH_BALL_RADIUS, 0).applyQuaternion(invQ);
          let minWorldY = worldPt.copy(localSouthPole).applyMatrix4(innerBall.matrixWorld).y;
          for (const p of spherePts) {
            worldPt.copy(p).applyMatrix4(innerBall.matrixWorld);
            if (worldPt.y < minWorldY) minWorldY = worldPt.y;
          }
          if (minWorldY < worstMinWorldY) worstMinWorldY = minWorldY;
          // On floor impact squash, underside stays glued to floor (no floating gap!)
          if (tc.centerY <= floorY + FETCH_BALL_RADIUS + 1e-5 && tc.scaleY < 1) {
            worstSquashGap = Math.max(worstSquashGap, minWorldY - floorY);
          }
        }
      }
    }

    // Every vertex of the rolled, squashed, or highlighted ball must stay >= floorY!
    expect(worstMinWorldY).toBeGreaterThanOrEqual(floorY - 1e-5);
    expect(worstSquashGap).toBeLessThanOrEqual(1e-4);

    // Also verify bowling melon radius constant is sane
    expect(BOWLING_MELON_RADIUS).toBeGreaterThanOrEqual(0.07);
  });

  it('ToyManager.dispose() cleanly disposes all GPU geometries, materials, InstancedMesh buffers & scene nodes headlessly', () => {
    const scene = new THREE.Scene();
    const toySims = new PlayroomToySims();
    const toys = new ToyManager(scene, { toySims });

    // Activate several subsystems & run a frame without loading a GLB or monkey-patching DOM
    const area = createDefaultPlaypen(0, 0, 0, 2.0);
    const mouth = new THREE.Vector3(0, 0.3, 0);
    toySims.aerial.spawnHoopCourse(0);
    toySims.aerial.spawnThermal(0.2, -0.3, 0);
    toys.spawnStompRipple(0, 0, 0);
    toys.spawnTambourine(new THREE.Vector3(0, 0.5, 0));
    toySims.tugRope.startPlayerInvite({ x: 0, y: 0.4, z: 0 }, 0);
    toySims.step(1 / 60, area, { carrierMouth: mouth, stepTugRope: true, rexMouth: mouth });
    toys.sync(1 / 60, area.floorY, mouth, 0);

    expect(scene.children.length).toBeGreaterThan(0);

    // Collect every unique geometry, material, and InstancedMesh currently mounted in the scene
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const instMeshes = new Set<THREE.InstancedMesh>();
    scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        instMeshes.add(obj);
      }
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) mats.add(m);
        } else if (obj.material) {
          mats.add(obj.material);
        }
      }
    });

    expect(geos.size).toBeGreaterThan(5);
    expect(mats.size).toBeGreaterThan(5);
    expect(instMeshes.size).toBeGreaterThanOrEqual(1);

    const geoSpies = [...geos].map((g) => vi.spyOn(g, 'dispose'));
    const matSpies = [...mats].map((m) => vi.spyOn(m, 'dispose'));
    const instSpies = [...instMeshes].map((im) => vi.spyOn(im, 'dispose'));

    toys.dispose();

    // Every single scene node is detached cleanly and every GPU resource is disposed once
    expect(scene.children.length).toBe(0);
    for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of instSpies) expect(spy).toHaveBeenCalledTimes(1);

    // Idempotent second call must not throw or double-dispose
    expect(() => toys.dispose()).not.toThrow();
    for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
  });

  it('disposeObject3DTree() disposes all 15 PBR material texture slots, Points, Line, and respects detachFromParent & skip predicates', () => {
    const sharedOrm = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const mapTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const normalTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const emissiveTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const clearcoatTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const clearcoatNormalTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const clearcoatRoughnessTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const alphaTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const bumpTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const sheenColorTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const sheenRoughTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const envTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const specTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);

    const mat = new THREE.MeshPhysicalMaterial({
      map: mapTex,
      normalMap: normalTex,
      roughnessMap: sharedOrm,
      metalnessMap: sharedOrm,
      aoMap: sharedOrm,
      emissiveMap: emissiveTex,
      clearcoatMap: clearcoatTex,
      clearcoatNormalMap: clearcoatNormalTex,
      clearcoatRoughnessMap: clearcoatRoughnessTex,
      alphaMap: alphaTex,
      bumpMap: bumpTex,
      sheenColorMap: sheenColorTex,
      sheenRoughnessMap: sheenRoughTex,
      envMap: envTex,
    });
    const specMat = new THREE.MeshPhongMaterial({ specularMap: specTex });
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const ptsGeo = new THREE.BufferGeometry();
    const ptsMat = new THREE.PointsMaterial();
    const lineGeo = new THREE.BufferGeometry();
    const lineMat = new THREE.LineBasicMaterial();
    const skippedGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    const skippedMat = new THREE.MeshBasicMaterial();
    const skippedMesh = new THREE.Mesh(skippedGeo, skippedMat);
    skippedMesh.userData.keepAlive = true;

    const parent = new THREE.Group();
    const root = new THREE.Group();
    root.add(
      new THREE.Mesh(geo, [mat, specMat]),
      new THREE.Points(ptsGeo, ptsMat),
      new THREE.Line(lineGeo, lineMat),
      skippedMesh,
    );
    parent.add(root);

    const allTex = [
      sharedOrm,
      mapTex,
      normalTex,
      emissiveTex,
      clearcoatTex,
      clearcoatNormalTex,
      clearcoatRoughnessTex,
      alphaTex,
      bumpTex,
      sheenColorTex,
      sheenRoughTex,
      envTex,
      specTex,
    ];
    const texSpies = allTex.map((t) => vi.spyOn(t, 'dispose'));
    const ptsGeoSpy = vi.spyOn(ptsGeo, 'dispose');
    const ptsMatSpy = vi.spyOn(ptsMat, 'dispose');
    const lineGeoSpy = vi.spyOn(lineGeo, 'dispose');
    const lineMatSpy = vi.spyOn(lineMat, 'dispose');
    const skippedGeoSpy = vi.spyOn(skippedGeo, 'dispose');
    const skippedMatSpy = vi.spyOn(skippedMat, 'dispose');

    disposeObject3DTree(root, {
      registry: createGpuDisposalRegistry(),
      detachFromParent: true,
      shouldSkipObject: (obj) => Boolean(obj.userData?.keepAlive),
    });

    expect(root.parent).toBeNull();
    for (const spy of texSpies) expect(spy).toHaveBeenCalledTimes(1);
    expect(ptsGeoSpy).toHaveBeenCalledTimes(1);
    expect(ptsMatSpy).toHaveBeenCalledTimes(1);
    expect(lineGeoSpy).toHaveBeenCalledTimes(1);
    expect(lineMatSpy).toHaveBeenCalledTimes(1);
    expect(skippedGeoSpy).not.toHaveBeenCalled();
    expect(skippedMatSpy).not.toHaveBeenCalled();
  });

  it('seals unwalkable wall-pinch cracks behind mock_table while preserving exact tabletop resting', () => {
    const area = buildDesktopMockPlayArea(1, true);
    const out: ToyBounceResult = { bounced: false, impactSpeed: 0, onSurfaceTop: false };

    // 1. A floor fetch ball rolling toward the 13 cm dead zone behind mock_table (x = 1.88, z moving into [-0.78, -0.12])
    //    must bounce back into open reachable floor instead of wedging between mock_table and the right wall.
    const pos = { x: 1.88, y: FETCH_BALL_RADIUS, z: -0.08 };
    const vel = { x: 0.0, y: 0.0, z: -1.2 };
    resolveToyRoomCollision(pos, vel, area, FETCH_BALL_RADIUS, 0.76, 1 / 60, out);
    expect(out.bounced).toBe(true);
    expect(pos.z).toBeGreaterThanOrEqual(-0.12 + FETCH_BALL_RADIUS - 1e-4);
    expect(vel.z).toBeGreaterThan(0.5);

    // 2. A ball placed directly inside the narrow wall crack (x = 1.88, z = -0.45) is ejected into open floor (z),
    //    never pushed deeper into the right wall.
    const trappedPos = { x: 1.88, y: FETCH_BALL_RADIUS, z: -0.45 };
    const trappedVel = { x: 0.0, y: 0.0, z: 0.0 };
    resolveToyRoomCollision(trappedPos, trappedVel, area, FETCH_BALL_RADIUS, 0.76, 1 / 60, out);
    expect(
      trappedPos.z <= -0.78 - FETCH_BALL_RADIUS + 1e-4 || trappedPos.z >= -0.12 + FETCH_BALL_RADIUS - 1e-4,
    ).toBe(true);

    // 3. A ball landing cleanly on top of mock_table (y = 0.48 + r) still settles calmly on the tabletop!
    const topPos = { x: 1.44, y: 0.48 + FETCH_BALL_RADIUS, z: -0.45 };
    const topVel = { x: 0.0, y: -0.1, z: 0.0 };
    resolveToyRoomCollision(topPos, topVel, area, FETCH_BALL_RADIUS, 0.76, 1 / 60, out);
    expect(out.onSurfaceTop).toBe(true);
    expect(topPos.y).toBeCloseTo(0.48 + FETCH_BALL_RADIUS, 4);
  });
});
