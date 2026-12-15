import * as THREE from 'three';
import type { RoomPlayArea } from '../../core/navigation/roomGraph.ts';
import { localCornersToWorldBoundsXZ, type SavedRoomScan } from '../../core/persistence/roomScanStore.ts';
import type { StrataOccupancyGrid } from '../../core/spatial/strataGrid.ts';
import {
  collectOcclusionSlabs,
  type CoveredCenterXZ,
  type OcclusionSlabSpec,
  type RoomTier,
} from '../../core/spatial/spatialPolicy.ts';

function createRectLoopGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  y: number,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([minX, y, minZ, maxX, y, minZ, maxX, y, maxZ, minX, y, maxZ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

/**
 * Owns AR depth-mask tabletop/furniture occlusion slabs (`renderOrder = -1`),
 * directional `ShadowMaterial` floor & elevated furniture shadow catchers (`renderOrder = 0`),
 * invisible Photo Playroom & scanned-furniture raycast tops, saved-room Ghost Room alignment
 * preview, and spatial debug wireframe overlays driven directly by `StrataOccupancyGrid`.
 *
 * Pre-allocates scratch transforms & slab buffers for zero steady-state GC churn and ensures
 * every `InstancedMesh`, geometry, and material is properly disposed on rebuild and teardown.
 */
export class RoomOcclusionAndShadows {
  public readonly tabletopOcclusionGroup = new THREE.Group();
  public readonly shadowCatcherGroup = new THREE.Group();
  public readonly furnitureRayGroup = new THREE.Group();
  public readonly debugOverlayGroup = new THREE.Group();
  public readonly savedPreviewGroup = new THREE.Group();

  public readonly occlusionMaterial: THREE.MeshBasicMaterial;
  public readonly wireframeMaterial: THREE.MeshBasicMaterial;
  public readonly tabletopOcclusionInst: THREE.InstancedMesh;

  private readonly furnitureRayMeshes: THREE.Mesh[] = [];
  private readonly scannedRayPool: THREE.Mesh[] = [];
  private readonly scannedRayPlaneGeo: THREE.PlaneGeometry;
  private readonly furnitureHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly surfaceShadowGroup = new THREE.Group();
  private readonly surfaceShadowInst: THREE.InstancedMesh;
  private readonly floorShadowCatcher: THREE.Mesh;
  private readonly shadowCatcherMaterial: THREE.ShadowMaterial;
  private readonly maxInstancedSlabs = 32;

  private savedPreviewSource: SavedRoomScan | null = null;

  // Pre-allocated scratch buffers (zero per-rebuild / per-frame math allocations)
  private readonly instDummy = new THREE.Object3D();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchV0 = new THREE.Vector3();
  private readonly scratchV1 = new THREE.Vector3();
  private readonly scratchIdentityQuat = new THREE.Quaternion();
  private readonly slabsScratch: OcclusionSlabSpec[] = [];
  private readonly coveredCentersScratch: CoveredCenterXZ[] = [];

  constructor() {
    this.tabletopOcclusionGroup.name = 'ar_tabletop_occlusion_slabs';
    this.tabletopOcclusionGroup.visible = false;
    this.shadowCatcherGroup.name = 'ar_shadow_catchers';
    this.shadowCatcherGroup.visible = false;
    this.furnitureRayGroup.name = 'room_furniture_raycast_group';
    this.debugOverlayGroup.name = 'room_debug_overlay';
    this.debugOverlayGroup.visible = false;
    this.savedPreviewGroup.name = 'saved_room_alignment_preview';
    this.savedPreviewGroup.visible = false;

    // Invisible depth-only occlusion material rendered BEFORE dino & toys (renderOrder = -1)
    this.occlusionMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });

    this.wireframeMaterial = new THREE.MeshBasicMaterial({
      color: 0x3ac2b5,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });

    // Transparent directional shadow catcher rendered at renderOrder = 0 (clipped cleanly by renderOrder = -1 occlusion!)
    this.shadowCatcherMaterial = new THREE.ShadowMaterial({
      color: 0x181c24,
      opacity: 0.34,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // Sized tightly to cover max 2.75 m AR shadow frustum radius without wasting 9-tap PCF across distant pixels
    const shadowFloorGeo = new THREE.PlaneGeometry(6.2, 6.2);
    shadowFloorGeo.rotateX(-Math.PI / 2);
    this.floorShadowCatcher = new THREE.Mesh(shadowFloorGeo, this.shadowCatcherMaterial);
    this.floorShadowCatcher.name = 'ar_floor_shadow_catcher';
    this.floorShadowCatcher.receiveShadow = true;
    this.floorShadowCatcher.castShadow = false;
    this.floorShadowCatcher.renderOrder = 0;
    this.floorShadowCatcher.position.set(0, 0.001, 0);

    this.surfaceShadowGroup.name = 'ar_surface_shadow_catchers';
    const unitShadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.scannedRayPlaneGeo = new THREE.PlaneGeometry(1, 1);
    this.scannedRayPlaneGeo.rotateX(-Math.PI / 2);
    unitShadowPlaneGeo.rotateX(-Math.PI / 2);
    this.surfaceShadowInst = new THREE.InstancedMesh(
      unitShadowPlaneGeo,
      this.shadowCatcherMaterial,
      this.maxInstancedSlabs,
    );
    this.surfaceShadowInst.name = 'ar_surface_shadow_catchers_instanced';
    this.surfaceShadowInst.receiveShadow = true;
    this.surfaceShadowInst.castShadow = false;
    this.surfaceShadowInst.renderOrder = 0;
    this.surfaceShadowInst.frustumCulled = false;
    this.surfaceShadowInst.count = 0;
    this.surfaceShadowInst.visible = false;
    this.surfaceShadowGroup.add(this.surfaceShadowInst);
    this.shadowCatcherGroup.add(this.floorShadowCatcher);
    this.shadowCatcherGroup.add(this.surfaceShadowGroup);

    this.tabletopOcclusionInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      this.occlusionMaterial,
      this.maxInstancedSlabs,
    );
    this.tabletopOcclusionInst.name = 'ar_tabletop_occlusion_slabs_instanced';
    this.tabletopOcclusionInst.renderOrder = -1; // CRITICAL: write tabletop depth BEFORE dino renders underneath!
    this.tabletopOcclusionInst.frustumCulled = false;
    this.tabletopOcclusionInst.count = 0;
    this.tabletopOcclusionInst.visible = false;
    this.tabletopOcclusionGroup.add(this.tabletopOcclusionInst);
  }

  public setShadowCatcherEnabled(enabled: boolean): void {
    this.shadowCatcherGroup.visible = enabled;
  }

  public setShadowCatcherStyle(tintHex: number, opacity: number): void {
    this.shadowCatcherMaterial.color.setHex(tintHex);
    this.shadowCatcherMaterial.opacity = Math.max(0.08, Math.min(0.6, opacity));
  }

  public syncShadowCatcherCenter(x: number, floorY: number, z: number, fallbackFloorY: number): void {
    this.floorShadowCatcher.position.set(
      Number.isFinite(x) ? x : 0,
      (Number.isFinite(floorY) ? floorY : fallbackFloorY) + 0.001,
      Number.isFinite(z) ? z : 0,
    );
  }

  /**
   * Builds invisible tabletop-only & solid-furniture depth-mask slabs (`renderOrder = -1`)
   * plus elevated `ShadowMaterial` catchers (`renderOrder = 0`) using zero-GC scratch arrays.
   */
  public rebuildTabletopOcclusionSlabs(
    tier: RoomTier,
    playArea: RoomPlayArea,
    nestAnchorX: number,
    nestAnchorZ: number,
    dinoX?: number,
    dinoZ?: number,
  ): void {
    if (tier === 'desktop_mock_room') {
      this.tabletopOcclusionInst.count = 0;
      this.tabletopOcclusionInst.visible = false;
      this.surfaceShadowInst.count = 0;
      this.surfaceShadowInst.visible = false;
      return;
    }

    const slabCount = collectOcclusionSlabs(
      tier,
      playArea,
      nestAnchorX,
      nestAnchorZ,
      dinoX,
      dinoZ,
      this.slabsScratch,
      this.coveredCentersScratch,
      this.maxInstancedSlabs,
    );

    const dummy = this.instDummy;
    for (let i = 0; i < slabCount; i++) {
      const slab = this.slabsScratch[i];
      dummy.position.set(slab.x, slab.y, slab.z);
      dummy.rotation.set(0, slab.yaw, 0);
      dummy.scale.set(slab.w, slab.h, slab.d);
      dummy.updateMatrix();
      this.tabletopOcclusionInst.setMatrixAt(i, dummy.matrix);
    }

    this.tabletopOcclusionInst.count = slabCount;
    this.tabletopOcclusionInst.visible = slabCount > 0;
    if (slabCount > 0) {
      this.tabletopOcclusionInst.instanceMatrix.needsUpdate = true;
    }

    this.rebuildSurfaceShadowCatchers(tier, playArea);
  }

  /**
   * Builds transparent `ShadowMaterial` shadow catchers on top of every scanned/photo `HopSurface`
   * and `HighRoostSpot` in 1 single InstancedMesh draw call.
   */
  public rebuildSurfaceShadowCatchers(tier: RoomTier, playArea: RoomPlayArea): void {
    if (tier === 'desktop_mock_room') {
      this.surfaceShadowInst.count = 0;
      this.surfaceShadowInst.visible = false;
      return;
    }

    let catcherCount = 0;
    const dummy = this.instDummy;

    for (let i = 0; i < playArea.hopSurfaces.length; i++) {
      if (catcherCount >= this.maxInstancedSlabs) break;
      const surf = playArea.hopSurfaces[i];
      const w = Math.max(0.2, surf.obb ? surf.obb.hx * 2 : surf.maxX - surf.minX);
      const d = Math.max(0.2, surf.obb ? surf.obb.hz * 2 : surf.maxZ - surf.minZ);
      const cx = surf.obb ? surf.obb.cx : (surf.minX + surf.maxX) * 0.5;
      const cz = surf.obb ? surf.obb.cz : (surf.minZ + surf.maxZ) * 0.5;
      dummy.position.set(cx, surf.surfaceY + 0.002, cz);
      dummy.rotation.set(0, surf.obb ? -surf.obb.yaw : 0, 0);
      dummy.scale.set(w, 1, d);
      dummy.updateMatrix();
      this.surfaceShadowInst.setMatrixAt(catcherCount++, dummy.matrix);
    }

    for (let i = 0; i < playArea.highRoosts.length; i++) {
      if (catcherCount >= this.maxInstancedSlabs) break;
      const roost = playArea.highRoosts[i];
      const w = Math.max(0.24, roost.maxX - roost.minX);
      const d = Math.max(0.18, roost.maxZ - roost.minZ);
      dummy.position.set(roost.x, roost.y + 0.002, roost.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(w, 1, d);
      dummy.updateMatrix();
      this.surfaceShadowInst.setMatrixAt(catcherCount++, dummy.matrix);
    }

    this.surfaceShadowInst.count = catcherCount;
    this.surfaceShadowInst.visible = catcherCount > 0;
    if (catcherCount > 0) {
      this.surfaceShadowInst.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Renders a translucent ghost wireframe of a browser-saved room anchored live to the floor
   * placement reticle `(nestX, floorY, nestZ)` & camera facing `nestYaw`.
   */
  public updateSavedRoomPreview(
    scan: SavedRoomScan | null,
    nestX: number,
    floorY: number,
    nestZ: number,
    nestYaw: number,
  ): void {
    if (!scan) {
      this.clearSavedRoomPreview();
      return;
    }

    if (this.savedPreviewSource !== scan) {
      this.disposeSavedPreviewChildren();
      this.savedPreviewSource = scan;

      const furnMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const roostMat = new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.72,
      });

      for (const obs of scan.obstacles) {
        const b = localCornersToWorldBoundsXZ(obs.cornersXZ, 0, 0, 0);
        const w = Math.max(0.16, b.maxX - b.minX);
        const d = Math.max(0.16, b.maxZ - b.minZ);
        const h = Math.max(0.12, obs.height);
        const cx = (b.minX + b.maxX) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const geo = new THREE.BoxGeometry(w, h, d);
        const wire = new THREE.Mesh(geo, furnMat);
        wire.position.set(cx, h * 0.5, cz);
        this.savedPreviewGroup.add(wire);

        const solid = new THREE.Mesh(geo, fillMat);
        solid.position.set(cx, h * 0.5, cz);
        this.savedPreviewGroup.add(solid);
      }

      for (const roost of scan.highRoosts) {
        const b = localCornersToWorldBoundsXZ(roost.cornersXZ, 0, 0, 0);
        const loop = new THREE.LineLoop(
          createRectLoopGeometry(b.minX, b.maxX, b.minZ, b.maxZ, roost.height),
          roostMat,
        );
        this.savedPreviewGroup.add(loop);
      }

      // Subtle nest-center orientation chevron so the player sees which way the saved room faces
      const arrowGeo = new THREE.BufferGeometry();
      arrowGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([-0.18, 0.02, -0.22, 0, 0.02, -0.44, 0.18, 0.02, -0.22]),
          3,
        ),
      );
      const arrow = new THREE.Line(arrowGeo, new THREE.LineBasicMaterial({ color: 0x62f2df }));
      this.savedPreviewGroup.add(arrow);
    }

    this.savedPreviewGroup.visible = true;
    this.savedPreviewGroup.position.set(nestX, floorY, nestZ);
    // Match `nestLocalToWorldXZ`: wx = lx*cos(y) + lz*sin(y), wz = -lx*sin(y) + lz*cos(y) -> Three.js rotation.y = +nestYaw
    this.savedPreviewGroup.rotation.set(0, nestYaw, 0);
  }

  public clearSavedRoomPreview(): void {
    this.savedPreviewGroup.visible = false;
  }

  public disposeSavedPreviewChildren(): void {
    const mats = new Set<THREE.Material>();
    const geos = new Set<THREE.BufferGeometry>();
    while (this.savedPreviewGroup.children.length > 0) {
      const child = this.savedPreviewGroup.children[this.savedPreviewGroup.children.length - 1];
      this.savedPreviewGroup.remove(child);
      if (child instanceof THREE.InstancedMesh) {
        child.dispose();
      }
      if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.LineLoop) {
        geos.add(child.geometry);
        if (Array.isArray(child.material)) child.material.forEach((m) => mats.add(m));
        else mats.add(child.material);
      }
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    this.savedPreviewSource = null;
  }

  private disposeDebugOverlayChildren(): void {
    while (this.debugOverlayGroup.children.length > 0) {
      const child = this.debugOverlayGroup.children[this.debugOverlayGroup.children.length - 1];
      this.debugOverlayGroup.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.LineLoop) {
        if (child instanceof THREE.InstancedMesh) {
          child.dispose();
        }
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  public appendFurnitureRaycastTargets(out: THREE.Object3D[]): void {
    for (let i = 0; i < this.furnitureRayMeshes.length; i++) {
      out.push(this.furnitureRayMeshes[i]);
    }
  }

  public clearFurnitureRayMeshes(): void {
    while (this.furnitureRayMeshes.length > 0) {
      const m = this.furnitureRayMeshes.pop()!;
      this.furnitureRayGroup.remove(m);
      if (m.geometry !== this.scannedRayPlaneGeo) {
        m.geometry.dispose();
      }
    }
    for (let i = 0; i < this.scannedRayPool.length; i++) {
      this.scannedRayPool[i].visible = false;
    }
  }

  /**
   * Builds invisible raycast volumes for Photo Playroom furniture (couches, tables, shelves, walls)
   * so tapping directly on furniture in a room photo commands couch-hops, high roosts, and wall clings.
   */
  public buildPhotoPlayroomRayMeshes(playArea: RoomPlayArea): void {
    this.clearFurnitureRayMeshes();
    for (const surf of playArea.hopSurfaces) {
      const w = Math.max(0.24, surf.maxX - surf.minX);
      const d = Math.max(0.24, surf.maxZ - surf.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.furnitureHitMat);
      mesh.position.set((surf.minX + surf.maxX) * 0.5, surf.surfaceY - 0.02, (surf.minZ + surf.maxZ) * 0.5);
      mesh.name = `photo_hop_${surf.id}`;
      this.furnitureRayGroup.add(mesh);
      this.furnitureRayMeshes.push(mesh);
    }

    for (const roost of playArea.highRoosts) {
      const w = Math.max(0.26, roost.maxX - roost.minX);
      const d = Math.max(0.22, roost.maxZ - roost.minZ);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), this.furnitureHitMat);
      mesh.position.set(roost.x, roost.y - 0.02, roost.z);
      mesh.name = `photo_roost_${roost.id}`;
      this.furnitureRayGroup.add(mesh);
      this.furnitureRayMeshes.push(mesh);
    }

    for (const wc of playArea.wallClings) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.06), this.furnitureHitMat);
      mesh.position.set(wc.x, wc.y, wc.z);
      mesh.rotation.y = Math.atan2(wc.nx, wc.nz);
      mesh.name = `photo_wall_${wc.id}`;
      this.furnitureRayGroup.add(mesh);
      this.furnitureRayMeshes.push(mesh);
    }
  }

  /**
   * Builds oriented invisible raycast tops for scanned/saved AR obstacles so tapping a rotated
   * couch or table commands a hop right onto it. Reuses pooled meshes + one shared unit PlaneGeometry
   * to avoid 4–6 Hz GPU buffer allocate/dispose churn during Android ARCore / Quest room scans.
   */
  public rebuildScannedFurnitureRayMeshes(playArea: RoomPlayArea): void {
    // Dispose any non-pooled Photo Playroom box meshes without touching the scanned plane pool
    for (let i = 0; i < this.furnitureRayMeshes.length; i++) {
      const m = this.furnitureRayMeshes[i];
      if (m.geometry !== this.scannedRayPlaneGeo) {
        this.furnitureRayGroup.remove(m);
        m.geometry.dispose();
      }
    }
    this.furnitureRayMeshes.length = 0;

    let poolIdx = 0;
    for (let i = 0; i < playArea.obstacles.length; i++) {
      const obs = playArea.obstacles[i];
      const h = obs.height ?? 0.45;
      if (h < 0.16 || h > 0.85) continue;
      const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;

      let rayMesh = this.scannedRayPool[poolIdx];
      if (!rayMesh) {
        rayMesh = new THREE.Mesh(this.scannedRayPlaneGeo, this.furnitureHitMat);
        this.scannedRayPool.push(rayMesh);
      }
      if (rayMesh.parent !== this.furnitureRayGroup) {
        this.furnitureRayGroup.add(rayMesh);
      }
      rayMesh.position.set(cx, playArea.floorY + h, cz);
      rayMesh.rotation.set(0, obs.obb ? -obs.obb.yaw : 0, 0);
      rayMesh.scale.set(Math.max(0.05, w), 1, Math.max(0.05, d));
      rayMesh.visible = true;
      rayMesh.updateMatrixWorld(true);
      this.furnitureRayMeshes.push(rayMesh);
      poolIdx++;
    }

    for (let i = poolIdx; i < this.scannedRayPool.length; i++) {
      const unused = this.scannedRayPool[i];
      unused.visible = false;
      if (unused.parent === this.furnitureRayGroup) {
        this.furnitureRayGroup.remove(unused);
      }
    }
  }

  public rebuildDebugOverlay(playArea: RoomPlayArea, strataGrid: StrataOccupancyGrid): void {
    this.disposeDebugOverlayChildren();

    const a = playArea;
    const yFloor = a.floorY + 0.015;

    // 1. Playable floor perimeter (bright green)
    const minX = a.centerX - a.halfWidth + a.margin;
    const maxX = a.centerX + a.halfWidth - a.margin;
    const minZ = a.centerZ - a.halfDepth + a.margin;
    const maxZ = a.centerZ + a.halfDepth - a.margin;
    const floorLoop = new THREE.LineLoop(
      createRectLoopGeometry(minX, maxX, minZ, maxZ, yFloor),
      new THREE.LineBasicMaterial({ color: 0x34d399 }),
    );
    this.debugOverlayGroup.add(floorLoop);

    // 1b. Scanned walkable floor tiles (translucent emerald grid driven by StrataOccupancyGrid FLAG_FLOOR_SEEN!)
    const scannedFloorTiles = strataGrid.exportFloorTiles();
    if (scannedFloorTiles.length > 0) {
      const fGeo = new THREE.PlaneGeometry(0.24, 0.24);
      fGeo.rotateX(-Math.PI / 2);
      const fMat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      const fInst = new THREE.InstancedMesh(fGeo, fMat, scannedFloorTiles.length);
      for (let i = 0; i < scannedFloorTiles.length; i++) {
        this.scratchMat.makeTranslation(scannedFloorTiles[i].x, yFloor + 0.002, scannedFloorTiles[i].z);
        fInst.setMatrixAt(i, this.scratchMat);
      }
      fInst.instanceMatrix.needsUpdate = true;
      this.debugOverlayGroup.add(fInst);
    }

    // 1c. Live 3D scanned obstacle height pillars (glowing teal columns driven by StrataOccupancyGrid!)
    const heightColumns = strataGrid.exportOccupiedHeightColumns();
    if (heightColumns.length > 0) {
      const pillarGeo = new THREE.BoxGeometry(0.13, 1.0, 0.13);
      const pillarMat = new THREE.MeshBasicMaterial({
        color: 0x38d3b4,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const pInst = new THREE.InstancedMesh(pillarGeo, pillarMat, heightColumns.length);
      for (let i = 0; i < heightColumns.length; i++) {
        const c = heightColumns[i];
        const h = Math.max(0.12, Math.min(1.65, c.height));
        this.scratchV0.set(c.x, a.floorY + h * 0.5, c.z);
        this.scratchV1.set(1, h, 1);
        this.scratchMat.compose(this.scratchV0, this.scratchIdentityQuat, this.scratchV1);
        pInst.setMatrixAt(i, this.scratchMat);
      }
      pInst.instanceMatrix.needsUpdate = true;
      this.debugOverlayGroup.add(pInst);
    }

    // 2. Obstacle wireframe boxes (warm orange / violet — oriented along OBB yaw when available!)
    for (const obs of a.obstacles) {
      const w = obs.obb ? obs.obb.hx * 2 : obs.maxX - obs.minX;
      const d = obs.obb ? obs.obb.hz * 2 : obs.maxZ - obs.minZ;
      const h = obs.height ?? 0.5;
      const cx = obs.obb ? obs.obb.cx : (obs.minX + obs.maxX) * 0.5;
      const cz = obs.obb ? obs.obb.cz : (obs.minZ + obs.maxZ) * 0.5;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({
          color: obs.openUnderneath ? 0xa78bfa : 0xf97316,
          wireframe: true,
          transparent: true,
          opacity: 0.6,
        }),
      );
      box.position.set(cx, a.floorY + h * 0.5, cz);
      if (obs.obb) box.rotation.y = -obs.obb.yaw;
      this.debugOverlayGroup.add(box);
    }

    // 2b. BlockedGrid floor occupancy tiles (single InstancedMesh draw call!)
    if (a.blockedGrid) {
      const g = a.blockedGrid;
      let count = 0;
      for (let i = 0; i < g.cells.length; i++) {
        if (g.cells[i]) count++;
      }
      if (count > 0) {
        const tileGeo = new THREE.PlaneGeometry(g.cellSize * 0.88, g.cellSize * 0.88);
        tileGeo.rotateX(-Math.PI / 2);
        const tileMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        });
        const inst = new THREE.InstancedMesh(tileGeo, tileMat, count);
        let idx = 0;
        for (let r = 0; r < g.rows; r++) {
          for (let c = 0; c < g.cols; c++) {
            if (!g.cells[r * g.cols + c]) continue;
            this.scratchMat.makeTranslation(
              g.originX + (c + 0.5) * g.cellSize,
              yFloor + 0.004,
              g.originZ + (r + 0.5) * g.cellSize,
            );
            inst.setMatrixAt(idx++, this.scratchMat);
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        this.debugOverlayGroup.add(inst);
      }
    }

    // 3. Elevated HopSurfaces (bright cyan top rectangle + launch point rings on floor!)
    for (const surf of a.hopSurfaces) {
      const sy = surf.surfaceY + 0.012;
      const loop = new THREE.LineLoop(
        createRectLoopGeometry(surf.minX + 0.1, surf.maxX - 0.1, surf.minZ + 0.1, surf.maxZ - 0.1, sy),
        new THREE.LineBasicMaterial({ color: 0x22d3ee }),
      );
      this.debugOverlayGroup.add(loop);

      for (const lp of surf.launchPoints) {
        const dot = new THREE.Mesh(
          new THREE.RingGeometry(0.05, 0.08, 16),
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide }),
        );
        dot.rotation.x = -Math.PI / 2;
        dot.position.set(lp.x, yFloor + 0.004, lp.z);
        this.debugOverlayGroup.add(dot);
      }
    }

    // 4. High-Altitude Roost Perches (warm gold rectangles > 0.72m!)
    for (const roost of a.highRoosts) {
      const ry = roost.y + 0.012;
      const loop = new THREE.LineLoop(
        createRectLoopGeometry(
          roost.minX + 0.04,
          roost.maxX - 0.04,
          roost.minZ + 0.04,
          roost.maxZ - 0.04,
          ry,
        ),
        new THREE.LineBasicMaterial({ color: 0xfbbf24 }),
      );
      this.debugOverlayGroup.add(loop);
    }

    // 5. Vertical Wing-Claw Wall Cling anchors (magenta vertical rings!)
    for (const wc of a.wallClings) {
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.06, 0.095, 18),
        new THREE.MeshBasicMaterial({ color: 0xe879f9, side: THREE.DoubleSide }),
      );
      marker.position.set(wc.x + wc.nx * 0.02, wc.y, wc.z + wc.nz * 0.02);
      marker.rotation.y = Math.atan2(wc.nx, wc.nz);
      this.debugOverlayGroup.add(marker);
    }

    // 6. Under-Table Hideout Spots (soft violet floor footprint + sneaky peek dots!)
    if (a.hideouts) {
      for (const h of a.hideouts) {
        const hy = yFloor + 0.008;
        const loop = new THREE.LineLoop(
          createRectLoopGeometry(h.minX + 0.06, h.maxX - 0.06, h.minZ + 0.06, h.maxZ - 0.06, hy),
          new THREE.LineBasicMaterial({ color: 0xa78bfa }),
        );
        this.debugOverlayGroup.add(loop);

        for (const ep of h.entryPoints) {
          const dot = new THREE.Mesh(
            new THREE.CircleGeometry(0.045, 14),
            new THREE.MeshBasicMaterial({ color: 0xa78bfa, side: THREE.DoubleSide }),
          );
          dot.rotation.x = -Math.PI / 2;
          dot.position.set(ep.peekX, yFloor + 0.009, ep.peekZ);
          this.debugOverlayGroup.add(dot);
        }
      }
    }
  }

  public dispose(): void {
    this.clearFurnitureRayMeshes();
    this.scannedRayPool.length = 0;
    this.scannedRayPlaneGeo.dispose();
    this.disposeDebugOverlayChildren();
    this.disposeSavedPreviewChildren();

    this.tabletopOcclusionInst.dispose();
    this.tabletopOcclusionInst.geometry.dispose();

    this.surfaceShadowInst.dispose();
    this.surfaceShadowInst.geometry.dispose();

    this.floorShadowCatcher.geometry.dispose();

    this.furnitureHitMat.dispose();
    this.occlusionMaterial.dispose();
    this.shadowCatcherMaterial.dispose();
    this.wireframeMaterial.dispose();
  }
}
