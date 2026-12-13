/**
 * Interactive Local Spatial Test Ground (`?testground=1`).
 * Visualizes ground-truth synthetic rooms (or real `.ardtrace` / `.ardtrace.gz` captures from
 * Meta Quest 3 & Android tablets) side-by-side with live 12-strata 2.5D occupancy slices,
 * Rotating Calipers OBBs, hoppable surfaces, under-table hideouts, high perches, camera frustum,
 * canonical A* paths, and real-time quantitative QA metrics!
 */

import * as THREE from 'three';
import { createDefaultPlaypen, findFloorPath, type RoomPlayArea } from '../core/navigation/roomGraph.ts';
import { SpatialMapper } from '../core/spatial/spatialMapper.ts';
import type { SpatialSensorFrame } from '../core/spatial/sensorFrame.ts';
import { ALL_SENSOR_PROFILES, simulateRoomScan, type SensorProfileId } from '../sim/sensorSim.ts';
import { evaluateSpatialAccuracy, type SpatialBenchmarkReport } from '../sim/spatialMetrics.ts';
import {
  ALL_SYNTHETIC_ROOM_IDS,
  createSyntheticRoom,
  getBoxStateAtTime,
  type SyntheticRoomId,
  type SyntheticRoomSpec,
} from '../sim/syntheticRooms.ts';
import { decodeTraceFileBytes } from '../xr/spatial/traceRecorder.ts';

type StrataViewMode =
  | 'blocked'
  | 'hideouts'
  | 'hop'
  | 'floor'
  | 'low_body'
  | 'seat_mid'
  | 'tabletop'
  | 'high';

const PROFILE_LABELS: Record<SensorProfileId, string> = {
  arcore_raw: 'Android ARCore (Raw CPU Depth + Planes)',
  arcore_smooth: 'Android ARCore (Smooth Depth + Parallax Gate)',
  arcore_hittest_only: 'Android ARCore (Legacy 3×3 Hit-Test Only)',
  quest3_mesh_depth: 'Meta Quest 3 (Semantic + Global Mesh + Depth Hit)',
};

function disposeGroup(grp: THREE.Group): void {
  while (grp.children.length > 0) {
    const child = grp.children.pop()!;
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.LineLoop) {
      if (child instanceof THREE.InstancedMesh) {
        child.dispose();
      }
      child.geometry.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  }
}

function metricBadgeStyle(ok: boolean): string {
  return ok ? 'color:#34d399;font-weight:700;' : 'color:#fb7185;font-weight:700;';
}

export function launchSpatialTestGround(): void {
  document.title = 'AR Dino Pet — Local Spatial Test Ground';
  document.body.innerHTML = '';
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#0f172a';
  document.body.style.fontFamily =
    'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  document.body.style.color = '#e2e8f0';

  // Fullscreen WebGL canvas
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x0f172a, 1);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 50);

  // Orbit state (lightweight zero-dependency orbital camera)
  let orbitYaw = 0.55;
  let orbitPitch = 0.72;
  let orbitDist = 7.4;
  const orbitTarget = new THREE.Vector3(0, 0.35, 0);
  const updateCamera = (): void => {
    const cp = Math.cos(orbitPitch);
    camera.position.set(
      orbitTarget.x + Math.sin(orbitYaw) * cp * orbitDist,
      orbitTarget.y + Math.sin(orbitPitch) * orbitDist,
      orbitTarget.z + Math.cos(orbitYaw) * cp * orbitDist,
    );
    camera.lookAt(orbitTarget);
  };
  updateCamera();

  let dragging = false;
  let lastPx = 0;
  let lastPy = 0;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastPx = e.clientX;
    lastPy = e.clientY;
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastPx;
    const dy = e.clientY - lastPy;
    lastPx = e.clientX;
    lastPy = e.clientY;
    orbitYaw -= dx * 0.007;
    orbitPitch = Math.max(0.15, Math.min(1.48, orbitPitch + dy * 0.007));
    updateCamera();
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
  });
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      orbitDist = Math.max(2.2, Math.min(16, orbitDist + e.deltaY * 0.006));
      updateCamera();
    },
    { passive: false },
  );

  // Lighting & reference grid
  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const dirLight = new THREE.DirectionalLight(0xfff5e4, 0.9);
  dirLight.position.set(4, 8, 5);
  scene.add(dirLight);
  const floorGrid = new THREE.GridHelper(10, 20, 0x334155, 0x1e293b);
  floorGrid.position.y = -0.002;
  scene.add(floorGrid);

  // Scene groups
  const groundTruthGroup = new THREE.Group();
  const strataGroup = new THREE.Group();
  const extractedGroup = new THREE.Group();
  const pathsGroup = new THREE.Group();
  const sensorRigGroup = new THREE.Group();
  scene.add(groundTruthGroup, strataGroup, extractedGroup, pathsGroup, sensorRigGroup);

  // Camera frustum indicator mesh
  const camBody = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.3, 4),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true }),
  );
  camBody.rotation.x = Math.PI * 0.5;
  camBody.rotation.y = Math.PI * 0.25;
  sensorRigGroup.add(camBody);

  // State
  let currentRoomId: SyntheticRoomId = 'living_rotated_35';
  let currentProfile: SensorProfileId = 'arcore_raw';
  let currentRoom: SyntheticRoomSpec | null = createSyntheticRoom(currentRoomId);
  let loadedTraceName: string | null = null;
  let frames: SpatialSensorFrame[] = [];
  let frameIndex = 0;
  let playing = true;
  let strataView: StrataViewMode = 'blocked';
  let showGroundTruth = true;
  let showOBBs = true;
  let showPaths = true;

  const mapper = new SpatialMapper({ worldSizeM: 8.0, resM: 0.05, petRadiusM: 0.15 });
  let playArea: RoomPlayArea = createDefaultPlaypen(0, 0, 0, 3.2);
  let ingestTimings: number[] = [];

  // Build Control & Metrics HUD
  const ui = document.createElement('div');
  ui.style.cssText =
    'position:fixed;top:12px;left:12px;width:330px;max-height:calc(100vh - 24px);overflow-y:auto;' +
    'background:rgba(15,23,42,0.9);backdrop-filter:blur(10px);border:1px solid rgba(148,163,184,0.25);' +
    'border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px;font-size:12.5px;z-index:20;';
  document.body.appendChild(ui);

  const metricsPanel = document.createElement('div');
  metricsPanel.style.cssText =
    'position:fixed;top:12px;right:12px;width:270px;' +
    'background:rgba(15,23,42,0.9);backdrop-filter:blur(10px);border:1px solid rgba(148,163,184,0.25);' +
    'border-radius:14px;padding:14px;font-size:12.5px;z-index:20;display:flex;flex-direction:column;gap:6px;';
  document.body.appendChild(metricsPanel);

  ui.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <strong style="font-size:14px;color:#5eead4;">🧪 Spatial Room-Scan Lab</strong>
      <a href="./" style="color:#94a3b8;text-decoration:none;font-size:11.5px;border:1px solid #334155;padding:3px 8px;border-radius:8px;">← App</a>
    </div>
    <label style="display:flex;flex-direction:column;gap:4px;">
      <span style="color:#94a3b8;font-size:11px;">SYNTHETIC ROOM</span>
      <select id="tg-room" style="background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:6px;"></select>
    </label>
    <label style="display:flex;flex-direction:column;gap:4px;">
      <span style="color:#94a3b8;font-size:11px;">SENSOR PROFILE</span>
      <select id="tg-profile" style="background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:6px;"></select>
    </label>
    <label style="display:flex;flex-direction:column;gap:4px;">
      <span style="color:#94a3b8;font-size:11px;">2.5D STRATA LAYER VIEW</span>
      <select id="tg-layer" style="background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:6px;">
        <option value="blocked">Baked Walkable Obstacles (Red)</option>
        <option value="hideouts">Under-Table Hideouts (Violet)</option>
        <option value="hop">Hoppable Tops 0.16–0.85m (Cyan)</option>
        <option value="floor">Bin 0: Floor Seen (Emerald)</option>
        <option value="low_body">Bins 1–3: Low Body 0.08–0.44m</option>
        <option value="seat_mid">Bins 4–5: Seat/Mid 0.44–0.68m</option>
        <option value="tabletop">Bins 6–8: Tabletop 0.68–1.04m</option>
        <option value="high">Bin 11: High Perch 1.28–2.40m</option>
      </select>
    </label>
    <div style="display:flex;gap:6px;">
      <button id="tg-play" style="flex:1;background:#0d9488;color:#fff;border:none;border-radius:8px;padding:7px;font-weight:600;cursor:pointer;">⏸ Pause</button>
      <button id="tg-step" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:7px 10px;cursor:pointer;">+1</button>
      <button id="tg-reset" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:7px 10px;cursor:pointer;">↺</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:3px;">
      <div style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;">
        <span>TIMELINE</span>
        <span id="tg-frame-label">0 / 150 (0.0s)</span>
      </div>
      <input id="tg-scrub" type="range" min="0" max="149" value="0" style="width:100%;accent-color:#14b8a6;" />
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:11.5px;">
      <label><input id="tg-show-gt" type="checkbox" checked /> Ground Truth</label>
      <label><input id="tg-show-obb" type="checkbox" checked /> OBBs / Surfaces</label>
      <label><input id="tg-show-paths" type="checkbox" checked /> A* Paths</label>
    </div>
    <label style="display:block;text-align:center;background:#1e293b;border:1px dashed #475569;border-radius:8px;padding:7px;cursor:pointer;font-size:11.5px;color:#cbd5e1;">
      📂 Load Real .ardtrace / .ardtrace.gz
      <input id="tg-file" type="file" accept=".ardtrace,.gz" style="display:none;" />
    </label>
    <div id="tg-desc" style="color:#94a3b8;font-size:11px;line-height:1.4;"></div>
  `;

  const roomSelect = ui.querySelector<HTMLSelectElement>('#tg-room')!;
  for (const id of ALL_SYNTHETIC_ROOM_IDS) {
    const r = createSyntheticRoom(id);
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = r.title;
    roomSelect.appendChild(opt);
  }

  const profileSelect = ui.querySelector<HTMLSelectElement>('#tg-profile')!;
  for (const pid of ALL_SENSOR_PROFILES) {
    const opt = document.createElement('option');
    opt.value = pid;
    opt.textContent = PROFILE_LABELS[pid];
    profileSelect.appendChild(opt);
  }

  const layerSelect = ui.querySelector<HTMLSelectElement>('#tg-layer')!;
  const playBtn = ui.querySelector<HTMLButtonElement>('#tg-play')!;
  const stepBtn = ui.querySelector<HTMLButtonElement>('#tg-step')!;
  const resetBtn = ui.querySelector<HTMLButtonElement>('#tg-reset')!;
  const scrubInput = ui.querySelector<HTMLInputElement>('#tg-scrub')!;
  const frameLabel = ui.querySelector<HTMLSpanElement>('#tg-frame-label')!;
  const descEl = ui.querySelector<HTMLDivElement>('#tg-desc')!;
  const showGtCb = ui.querySelector<HTMLInputElement>('#tg-show-gt')!;
  const showObbCb = ui.querySelector<HTMLInputElement>('#tg-show-obb')!;
  const showPathsCb = ui.querySelector<HTMLInputElement>('#tg-show-paths')!;
  const fileInput = ui.querySelector<HTMLInputElement>('#tg-file')!;

  const renderGroundTruth = (timeSec: number): void => {
    disposeGroup(groundTruthGroup);
    groundTruthGroup.visible = showGroundTruth && currentRoom !== null;
    if (!currentRoom || !showGroundTruth) return;

    for (const b of currentRoom.boxes) {
      const st = getBoxStateAtTime(b, timeSec);
      if (!st.active) continue;
      const w = b.hx * 2;
      const h = Math.max(0.02, b.maxY - b.minY);
      const d = b.hz * 2;
      const color =
        b.kind === 'wall'
          ? 0x475569
          : b.kind === 'solid'
            ? 0xfb923c
            : b.kind === 'tabletop'
              ? 0xa78bfa
              : b.kind === 'perch'
                ? 0xfbbf24
                : b.kind === 'transient'
                  ? 0xf43f5e
                  : b.kind === 'clutter'
                    ? 0x38bdf8
                    : 0x94a3b8;
      const opacity =
        b.kind === 'wall' ? 0.14 : b.kind === 'transient' ? 0.55 : b.kind === 'clutter' ? 0.34 : 0.22;
      const mat = new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(st.cx, b.minY + h * 0.5, st.cz);
      mesh.rotation.y = -b.yaw;
      groundTruthGroup.add(mesh);
    }
  };

  const renderStrataAndOBBs = (): void => {
    disposeGroup(strataGroup);
    disposeGroup(extractedGroup);
    disposeGroup(pathsGroup);

    const g = mapper.grid;
    const baked = mapper.getLastBakeResult();
    if (!baked) return;

    // 1. Render chosen 2.5D strata layer as a single fast InstancedMesh!
    const n = g.n;
    const cells = n * n;
    const activeIndices: number[] = [];
    let tileColor = 0xef4444;
    let tileY = g.floorAnchorY + 0.015;

    for (let cIdx = 0; cIdx < cells; cIdx++) {
      let on = false;
      switch (strataView) {
        case 'blocked':
          on = baked.blockedMask[cIdx] !== 0;
          tileColor = 0xef4444;
          tileY = g.floorAnchorY + 0.015;
          break;
        case 'hideouts':
          on = baked.hideoutMask[cIdx] !== 0;
          tileColor = 0xa78bfa;
          tileY = g.floorAnchorY + 0.02;
          break;
        case 'hop':
          on = baked.hopMask[cIdx] !== 0;
          tileColor = 0x22d3ee;
          tileY = g.floorAnchorY + 0.025;
          break;
        case 'floor':
          on = (g.flags[cIdx] & 4) !== 0;
          tileColor = 0x34d399;
          tileY = g.floorAnchorY + 0.01;
          break;
        case 'low_body':
          on =
            Math.max(g.logOdds[cells + cIdx], g.logOdds[2 * cells + cIdx], g.logOdds[3 * cells + cIdx]) >= 14;
          tileColor = 0xf97316;
          tileY = g.floorAnchorY + 0.24;
          break;
        case 'seat_mid':
          on = Math.max(g.logOdds[4 * cells + cIdx], g.logOdds[5 * cells + cIdx]) >= 14;
          tileColor = 0x38bdf8;
          tileY = g.floorAnchorY + 0.52;
          break;
        case 'tabletop':
          on =
            Math.max(g.logOdds[6 * cells + cIdx], g.logOdds[7 * cells + cIdx], g.logOdds[8 * cells + cIdx]) >=
            14;
          tileColor = 0xc084fc;
          tileY = g.floorAnchorY + 0.74;
          break;
        case 'high':
          on = g.logOdds[11 * cells + cIdx] >= 14;
          tileColor = 0xfbbf24;
          tileY = g.floorAnchorY + 1.45;
          break;
      }
      if (on) activeIndices.push(cIdx);
    }

    if (activeIndices.length > 0) {
      const geo = new THREE.PlaneGeometry(g.res * 0.9, g.res * 0.9);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: tileColor,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const inst = new THREE.InstancedMesh(geo, mat, activeIndices.length);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < activeIndices.length; i++) {
        const cIdx = activeIndices[i];
        const gz = (cIdx / n) | 0;
        const gx = cIdx - gz * n;
        m4.makeTranslation(g.cellCenterX(gx), tileY, g.cellCenterZ(gz));
        inst.setMatrixAt(i, m4);
      }
      inst.instanceMatrix.needsUpdate = true;
      strataGroup.add(inst);
    }

    // 2. Render extracted Rotating Calipers OBBs, Hop Surfaces, Hideouts & High Perches
    extractedGroup.visible = showOBBs;
    if (showOBBs) {
      for (const obs of playArea.obstacles) {
        const h = obs.height ?? 0.45;
        const color = obs.openUnderneath ? 0xa78bfa : 0x22d3ee;
        if (obs.obb) {
          const box = new THREE.Mesh(
            new THREE.BoxGeometry(obs.obb.hx * 2, h, obs.obb.hz * 2),
            new THREE.MeshBasicMaterial({ color, wireframe: true }),
          );
          box.position.set(obs.obb.cx, playArea.floorY + h * 0.5, obs.obb.cz);
          box.rotation.y = -obs.obb.yaw;
          extractedGroup.add(box);
        }
      }
      for (const roost of playArea.highRoosts) {
        const w = roost.obb ? roost.obb.hx * 2 : roost.maxX - roost.minX;
        const d = roost.obb ? roost.obb.hz * 2 : roost.maxZ - roost.minZ;
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(w, 0.04, d),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true }),
        );
        plate.position.set(roost.x, roost.y, roost.z);
        if (roost.obb) plate.rotation.y = -roost.obb.yaw;
        extractedGroup.add(plate);
      }
    }

    // 3. Render canonical A* test paths
    pathsGroup.visible = showPaths && currentRoom !== null;
    if (showPaths && currentRoom) {
      for (const r of currentRoom.routes) {
        const path = findFloorPath(playArea, r.startX, r.startZ, r.goalX, r.goalZ, 0.1);
        const pts = [
          new THREE.Vector3(r.startX, playArea.floorY + 0.06, r.startZ),
          ...path.map((p) => new THREE.Vector3(p.x, playArea.floorY + 0.06, p.z)),
        ];
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x34d399 }),
        );
        pathsGroup.add(line);
      }
    }
  };

  const renderMetrics = (report: SpatialBenchmarkReport | null): void => {
    const stats = mapper.getStats();
    const badge = metricBadgeStyle;
    if (!report) {
      metricsPanel.innerHTML = `
        <strong style="color:#5eead4;font-size:13.5px;">📡 Real Trace Replay</strong>
        <div style="color:#94a3b8;font-size:11px;">${loadedTraceName ?? ''}</div>
        <div>Frames ingested: <b>${stats.framesIngested}</b></div>
        <div>Rays integrated: <b>${stats.raysIntegrated}</b></div>
        <div>OBB obstacles: <b>${playArea.obstacles.length}</b></div>
        <div>Hop surfaces: <b>${playArea.hopSurfaces.length}</b></div>
        <div>Under-table hideouts: <b>${playArea.hideouts?.length ?? 0}</b></div>
        <div>High perches: <b>${playArea.highRoosts.length}</b></div>
        <div>Floor anchor Y: <b>${stats.floorAnchorY.toFixed(3)} m</b></div>
        <div>Ingest / Bake: <b>${stats.lastIngestMs.toFixed(2)} / ${stats.lastBakeMs.toFixed(2)} ms</b></div>
      `;
      return;
    }

    metricsPanel.innerHTML = `
      <strong style="color:#5eead4;font-size:13.5px;">📊 Live Spatial QA Metrics</strong>
      <div style="display:flex;justify-content:space-between;"><span>Free-Space FPR</span><span style="${badge(report.freeSpaceFpr <= 0.03)}">${(report.freeSpaceFpr * 100).toFixed(2)}%</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Obstacle Precision</span><span style="${badge(report.precision >= 0.75)}">${(report.precision * 100).toFixed(1)}%</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Obstacle Recall</span><span style="${badge(report.recall >= 0.65)}">${(report.recall * 100).toFixed(1)}%</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Obstacle F1</span><span style="${badge(report.f1 >= 0.7)}">${(report.f1 * 100).toFixed(1)}%</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Mean OBB IoU</span><span style="${badge(report.meanObbIoU >= 0.72)}">${report.meanObbIoU.toFixed(3)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Hideout Recall</span><span style="${badge(report.hideoutRecall >= 0.7)}">${(report.hideoutRecall * 100).toFixed(1)}%</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Transient Residual</span><span style="${badge(report.transientResidualCells === 0)}">${report.transientResidualCells} cells</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Floor-Y Error</span><span style="${badge(report.floorYErrorM <= 0.025)}">${(report.floorYErrorM * 100).toFixed(1)} cm</span></div>
      <div style="display:flex;justify-content:space-between;"><span>A* Routes Solved</span><span style="${badge(report.routesSolved === report.routesTotal && report.routePenetrations === 0)}">${report.routesSolved}/${report.routesTotal} (${report.routePenetrations} pen)</span></div>
      <div style="border-top:1px solid #334155;padding-top:6px;margin-top:2px;font-size:11.5px;color:#94a3b8;">
        OBBs: ${playArea.obstacles.length} · Hops: ${playArea.hopSurfaces.length} · Hideouts: ${playArea.hideouts?.length ?? 0} · Roosts: ${playArea.highRoosts.length}<br/>
        Median Ingest: ${report.medianIngestMs.toFixed(2)} ms · Bake: ${stats.lastBakeMs.toFixed(2)} ms
      </div>
    `;
  };

  const resetAndReplayTo = (targetIdx: number): void => {
    mapper.clear();
    const radius = currentRoom ? Math.max(currentRoom.halfWidth, currentRoom.halfDepth) + 0.6 : 3.5;
    playArea = createDefaultPlaypen(0, 0, 0, radius);
    ingestTimings = [];

    const clamped = Math.max(0, Math.min(frames.length - 1, targetIdx));
    for (let i = 0; i <= clamped; i++) {
      const t0 = performance.now();
      mapper.ingestFrame(frames[i]);
      ingestTimings.push(performance.now() - t0);
      if (i % 10 === 9 || i === clamped) {
        mapper.bakeIntoPlayArea(playArea);
      }
    }
    frameIndex = clamped;
    syncFrameVisuals();
  };

  const stepOneFrame = (): void => {
    if (frames.length === 0) return;
    if (frameIndex >= frames.length - 1) {
      playing = false;
      playBtn.textContent = '▶ Play';
      return;
    }
    frameIndex++;
    const t0 = performance.now();
    mapper.ingestFrame(frames[frameIndex]);
    ingestTimings.push(performance.now() - t0);
    if (frameIndex % 4 === 0 || frameIndex === frames.length - 1) {
      mapper.bakeIntoPlayArea(playArea);
      syncFrameVisuals();
    } else {
      updateCameraMarkerOnly();
    }
  };

  const updateCameraMarkerOnly = (): void => {
    const f = frames[frameIndex];
    if (!f) return;
    sensorRigGroup.position.set(f.cameraPose.px, f.cameraPose.py, f.cameraPose.pz);
    sensorRigGroup.quaternion.set(f.cameraPose.qx, f.cameraPose.qy, f.cameraPose.qz, f.cameraPose.qw);
    scrubInput.value = String(frameIndex);
    frameLabel.textContent = `${frameIndex + 1} / ${frames.length} (${(f.timestampMs * 0.001).toFixed(1)}s)`;
  };

  const syncFrameVisuals = (): void => {
    updateCameraMarkerOnly();
    const f = frames[frameIndex];
    const timeSec = f ? f.timestampMs * 0.001 : 0;
    renderGroundTruth(timeSec);
    renderStrataAndOBBs();
    if (currentRoom) {
      const report = evaluateSpatialAccuracy(currentRoom, mapper, playArea, timeSec, ingestTimings);
      renderMetrics(report);
    } else {
      renderMetrics(null);
    }
  };

  const loadSyntheticScenario = (): void => {
    loadedTraceName = null;
    currentRoom = createSyntheticRoom(currentRoomId);
    descEl.textContent = currentRoom.description;
    frames = simulateRoomScan(currentRoom, currentProfile, { frameCount: 150, seed: 42 });
    scrubInput.max = String(Math.max(0, frames.length - 1));
    resetAndReplayTo(0);
    playing = true;
    playBtn.textContent = '⏸ Pause';
  };

  roomSelect.addEventListener('change', () => {
    currentRoomId = roomSelect.value as SyntheticRoomId;
    loadSyntheticScenario();
  });
  profileSelect.addEventListener('change', () => {
    currentProfile = profileSelect.value as SensorProfileId;
    loadSyntheticScenario();
  });
  layerSelect.addEventListener('change', () => {
    strataView = layerSelect.value as StrataViewMode;
    renderStrataAndOBBs();
  });
  playBtn.addEventListener('click', () => {
    if (!playing && frameIndex >= frames.length - 1) {
      resetAndReplayTo(0);
    }
    playing = !playing;
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
  });
  stepBtn.addEventListener('click', () => {
    playing = false;
    playBtn.textContent = '▶ Play';
    stepOneFrame();
  });
  resetBtn.addEventListener('click', () => {
    resetAndReplayTo(0);
  });
  scrubInput.addEventListener('input', () => {
    playing = false;
    playBtn.textContent = '▶ Play';
    resetAndReplayTo(Number(scrubInput.value));
  });
  showGtCb.addEventListener('change', () => {
    showGroundTruth = showGtCb.checked;
    syncFrameVisuals();
  });
  showObbCb.addEventListener('change', () => {
    showOBBs = showObbCb.checked;
    renderStrataAndOBBs();
  });
  showPathsCb.addEventListener('change', () => {
    showPaths = showPathsCb.checked;
    renderStrataAndOBBs();
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void file.arrayBuffer().then(async (buf) => {
      const decoded = await decodeTraceFileBytes(new Uint8Array(buf));
      currentRoom = null;
      loadedTraceName = `${file.name} (${decoded.metadata.device}, ${decoded.frames.length} frames)`;
      descEl.textContent = `Replaying real capture from ${decoded.metadata.device} (${decoded.metadata.recordedAtIso})`;
      frames = decoded.frames;
      scrubInput.max = String(Math.max(0, frames.length - 1));
      resetAndReplayTo(0);
      playing = true;
      playBtn.textContent = '⏸ Pause';
    });
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  loadSyntheticScenario();

  let lastTick = performance.now();
  const loop = (): void => {
    requestAnimationFrame(loop);
    const now = performance.now();
    if (playing && now - lastTick >= 45) {
      lastTick = now;
      stepOneFrame();
    }
    renderer.render(scene, camera);
  };
  requestAnimationFrame(loop);
}
