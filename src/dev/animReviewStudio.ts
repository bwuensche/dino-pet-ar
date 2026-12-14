/**
 * Interactive Live Three.js Animation Review Studio (`?animReview=species:clip`).
 *
 * Uses the real `DinoActor`, `SmoothClipBlender`, biological SSS lighting, KTX2 textures,
 * and wearable/costume rigs so humans and agents can orbit freely, scrub frames, test
 * `SmoothClipBlender` crossfades, and inspect Three.js runtime overlays live.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { formatAnimReviewQuery, type AnimReviewTarget } from '../core/platform/animReviewParams.ts';
import { COSTUME_SETS, type CostumeSetId } from '../core/domain/wearables.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { DinoActor, LOOPING_CLIPS } from '../render/dino/dinoActor.ts';
import { initSharedGltfLoaders } from '../render/scene/gltfLoaders.ts';
import { SharedPrototypeRegistry } from '../render/scene/sharedPrototypeRegistry.ts';
import type { DinoClipName } from '../core/brain/petBrain.ts';

type CameraPreset = '34' | 'side' | 'front' | 'top' | 'head';
type OutfitPreset = 'none' | 'species_costume' | 'santa' | 'explorer' | 'royal';

const SPECIES_COSTUME_BY_ID: Record<SpeciesId, CostumeSetId> = {
  rex_baby: 'rescue_rex',
  ptero_mini: 'sky_courier',
  trike_baby: 'sheriff_bumpy',
  brachio_baby: 'stargazer_cloud',
};

function resolveOutfitPreset(
  preset: OutfitPreset,
  speciesId: SpeciesId,
): { hat: string | null; neck: string | null; face: string | null } {
  if (preset === 'none') return { hat: null, neck: null, face: null };
  if (preset === 'species_costume') {
    const setId = SPECIES_COSTUME_BY_ID[speciesId];
    const set = COSTUME_SETS.find((c) => c.id === setId);
    return { hat: set?.hat ?? null, neck: set?.neck ?? null, face: set?.face ?? null };
  }
  if (preset === 'santa') {
    return { hat: 'santa_hat', neck: 'santa_cloak', face: 'santa_beard' };
  }
  if (preset === 'explorer') {
    return { hat: 'explorer_hat', neck: 'cozy_scarf', face: null };
  }
  return { hat: 'golden_crown', neck: 'superhero_cape', face: 'star_shades' };
}

function makeCard(title: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cssText =
    'background:#182332;border:1px solid #263449;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;';
  const h = document.createElement('div');
  h.textContent = title;
  h.style.cssText =
    'font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#8ea1ba;';
  el.appendChild(h);
  return el;
}

function makeCheck(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLLabelElement {
  const lbl = document.createElement('label');
  lbl.style.cssText = 'display:flex;align-items:center;gap:5px;cursor:pointer;color:#cbd5e1;';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = checked;
  cb.addEventListener('change', () => onChange(cb.checked));
  lbl.append(cb, document.createTextNode(label));
  return lbl;
}

export async function launchAnimReviewStudio(initial: AnimReviewTarget): Promise<void> {
  document.title = `AR Dino Pet — Live 3D Animation Review (${initial.speciesId})`;
  document.body.innerHTML = '';
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#0c1118';
  document.body.style.color = '#e6edf6';
  document.body.style.fontFamily =
    'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // ---- Layout Shell ----
  const rootEl = document.createElement('div');
  rootEl.style.cssText = 'display:flex;width:100vw;height:100vh;overflow:hidden;';

  const canvasHost = document.createElement('div');
  canvasHost.style.cssText = 'position:relative;flex:1;min-width:0;height:100%;';

  const sidebar = document.createElement('aside');
  sidebar.style.cssText = [
    'width:348px',
    'max-width:42vw',
    'height:100%',
    'background:#121a25',
    'border-left:1px solid #263449',
    'display:flex',
    'flex-direction:column',
    'overflow-y:auto',
    'padding:12px',
    'gap:10px',
    'box-sizing:border-box',
  ].join(';');

  rootEl.appendChild(canvasHost);
  rootEl.appendChild(sidebar);
  document.body.appendChild(rootEl);

  // ---- Three.js Renderer (matches production ACESFilmic + full shadow intensity!) ----
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(
    canvasHost.clientWidth || window.innerWidth,
    canvasHost.clientHeight || window.innerHeight,
  );
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  canvasHost.appendChild(renderer.domElement);
  initSharedGltfLoaders(renderer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16202d);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envTex = pmrem.fromScene(roomEnv, 0.04, 0.1, 100, { size: 128 }).texture;
  roomEnv.dispose();
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.62;

  // Studio 3-point lighting with crisp directional floor shadows
  const hemi = new THREE.HemisphereLight(0xf6fbff, 0x3b485b, 0.72);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.35);
  keyLight.position.set(1.4, 2.5, 1.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.2;
  keyLight.shadow.camera.far = 8;
  keyLight.shadow.camera.left = -1.1;
  keyLight.shadow.camera.right = 1.1;
  keyLight.shadow.camera.top = 1.1;
  keyLight.shadow.camera.bottom = -1.1;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.015;
  keyLight.shadow.intensity = 1.0;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xbcd8ff, 0.78);
  rimLight.position.set(-1.6, 1.5, -1.8);
  scene.add(rimLight);

  // Metric floor grid (10 cm squares, Y = 0 reference) + real shadow catcher
  const floorGroup = new THREE.Group();
  const floorDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.4, 64),
    new THREE.MeshStandardMaterial({ color: 0x263242, roughness: 0.92, metalness: 0.0 }),
  );
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = -0.0005;
  floorDisc.receiveShadow = true;
  floorGroup.add(floorDisc);

  const gridMajor = new THREE.GridHelper(2.0, 20, 0x5c7ea8, 0x374961);
  gridMajor.position.y = 0.0005;
  floorGroup.add(gridMajor);

  const axes = new THREE.AxesHelper(0.24);
  axes.position.set(-0.65, 0.002, -0.65);
  floorGroup.add(axes);
  scene.add(floorGroup);

  const camera = new THREE.PerspectiveCamera(
    45,
    (canvasHost.clientWidth || 800) / Math.max(1, canvasHost.clientHeight || 600),
    0.02,
    30,
  );
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  // Floating HUD overlay inside canvas
  const hudPill = document.createElement('div');
  hudPill.style.cssText = [
    'position:absolute',
    'top:12px',
    'left:12px',
    'background:rgba(12,17,24,0.84)',
    'border:1px solid #2b3c54',
    'border-radius:10px',
    'padding:8px 12px',
    'font-size:12.5px',
    'backdrop-filter:blur(8px)',
    'pointer-events:none',
    'font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
  ].join(';');
  canvasHost.appendChild(hudPill);

  // ---- Shared Prototype Registry & DinoActor Instance ----
  const prototypes = new SharedPrototypeRegistry();
  await prototypes.loadWearables();
  const dino = new DinoActor(scene, { prototypes });

  // ---- Interactive State ----
  let currentSpecies: SpeciesId = initial.speciesId;
  let currentClip = initial.clipName;
  let clipList: string[] = [];
  let clipNonce = 1;
  let playing = true;
  let speed = 1.0;
  let forceLoop = true;
  let fadeSec = 0.16;
  let outfitPreset: OutfitPreset = 'none';
  let lockWingDrape = true;
  let enableLookAt = false;
  let enableAmbientBlink = false;
  let scrubTimeSec: number | null = null;
  let searchFilter = '';

  const setCameraPreset = (preset: CameraPreset): void => {
    const cfg = getSpeciesConfig(currentSpecies);
    const h = cfg.baseHeightMeters;
    const dist = Math.max(0.78, h * 2.35);
    const midY = h * 0.48;
    controls.target.set(0, midY, 0);
    if (preset === '34') {
      camera.position.set(dist * 0.72, midY + dist * 0.36, dist * 0.82);
    } else if (preset === 'side') {
      camera.position.set(dist * 1.08, midY + dist * 0.12, 0.0);
    } else if (preset === 'front') {
      camera.position.set(0.0, midY + dist * 0.14, dist * 1.08);
    } else if (preset === 'top') {
      camera.position.set(0.0, midY + dist * 1.25, dist * 0.25);
    } else {
      const headY = h * 0.78;
      controls.target.set(0, headY, h * 0.16);
      camera.position.set(dist * 0.34, headY + dist * 0.12, dist * 0.62);
    }
    controls.update();
  };

  // ---- Build Sidebar Controls ----
  const btnStyle =
    'background:#213045;border:1px solid #324765;color:#e6edf6;border-radius:7px;padding:5px 9px;font-size:12px;font-weight:600;cursor:pointer;';
  const selectStyle =
    'background:#0f1621;border:1px solid #2d405b;color:#e6edf6;border-radius:7px;padding:5px 8px;font-size:12.5px;width:100%;';

  // Header
  const headerBox = document.createElement('div');
  headerBox.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
  headerBox.innerHTML = `<strong style="font-size:15px;">🧊 Live 3D Anim Review</strong><a href="./" style="font-size:12px;color:#38bdf8;text-decoration:none;">← Play App</a>`;
  sidebar.appendChild(headerBox);

  // Species Card
  const speciesCard = makeCard('Species & Outfit');
  const speciesSelect = document.createElement('select');
  speciesSelect.style.cssText = selectStyle;
  for (const sid of ALL_SPECIES_IDS) {
    const cfg = getSpeciesConfig(sid);
    const opt = document.createElement('option');
    opt.value = sid;
    opt.textContent = `${cfg.shortName} (${sid})`;
    speciesSelect.appendChild(opt);
  }
  speciesSelect.value = currentSpecies;
  speciesCard.appendChild(speciesSelect);

  const outfitSelect = document.createElement('select');
  outfitSelect.style.cssText = selectStyle;
  outfitSelect.innerHTML = `
    <option value="none">Outfit: None (Base Rig)</option>
    <option value="species_costume">Outfit: Lv 1 Signature Costume</option>
    <option value="santa">Outfit: Winter Santa Set</option>
    <option value="explorer">Outfit: Explorer Hat + Scarf</option>
    <option value="royal">Outfit: Crown + Cape + Star Shades</option>
  `;
  speciesCard.appendChild(outfitSelect);
  sidebar.appendChild(speciesCard);

  // Playback Card
  const playCard = makeCard('Playback & Crossfade');
  const scrubber = document.createElement('input');
  scrubber.type = 'range';
  scrubber.min = '0';
  scrubber.max = '1';
  scrubber.step = '0.001';
  scrubber.value = '0';
  scrubber.style.cssText = 'width:100%;accent-color:#38bdf8;cursor:pointer;';
  playCard.appendChild(scrubber);

  const transportRow = document.createElement('div');
  transportRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
  const playBtn = document.createElement('button');
  playBtn.style.cssText = btnStyle;
  playBtn.textContent = '⏸ Pause';
  const stepBackBtn = document.createElement('button');
  stepBackBtn.style.cssText = btnStyle;
  stepBackBtn.textContent = '-1f';
  const stepFwdBtn = document.createElement('button');
  stepFwdBtn.style.cssText = btnStyle;
  stepFwdBtn.textContent = '+1f';
  const replayBtn = document.createElement('button');
  replayBtn.style.cssText = btnStyle;
  replayBtn.textContent = '↺ Replay';
  transportRow.append(playBtn, stepBackBtn, stepFwdBtn, replayBtn);
  playCard.appendChild(transportRow);

  const speedRow = document.createElement('div');
  speedRow.style.cssText = 'display:flex;gap:6px;align-items:center;';
  const speedSel = document.createElement('select');
  speedSel.style.cssText = selectStyle;
  speedSel.innerHTML = `
    <option value="0.25">Speed: 0.25×</option>
    <option value="0.5">Speed: 0.5×</option>
    <option value="1" selected>Speed: 1.0×</option>
    <option value="1.5">Speed: 1.5×</option>
  `;
  const fadeSel = document.createElement('select');
  fadeSel.style.cssText = selectStyle;
  fadeSel.innerHTML = `
    <option value="0">Fade: 0.00s (Cut)</option>
    <option value="0.16" selected>Fade: 0.16s (Default)</option>
    <option value="0.22">Fade: 0.22s (Ptero)</option>
    <option value="0.35">Fade: 0.35s (Slow)</option>
  `;
  speedRow.append(speedSel, fadeSel);
  playCard.appendChild(speedRow);

  const xfadeTestBtn = document.createElement('button');
  xfadeTestBtn.style.cssText = `${btnStyle}width:100%;background:#1e3a5f;border-color:#38bdf8;`;
  xfadeTestBtn.textContent = '🔀 Test Crossfade (idle ↔ current)';
  playCard.appendChild(xfadeTestBtn);

  const toggleGrid = document.createElement('div');
  toggleGrid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;';
  toggleGrid.append(
    makeCheck('Force Loop', forceLoop, (v) => {
      forceLoop = v;
      clipNonce++;
      dino.setReviewClip(currentClip, 0, forceLoop, clipNonce);
    }),
    makeCheck('Wing Drape Lock', lockWingDrape, (v) => {
      lockWingDrape = v;
    }),
    makeCheck('LookAt Camera', enableLookAt, (v) => {
      enableLookAt = v;
    }),
    makeCheck('Ambient Blink', enableAmbientBlink, (v) => {
      enableAmbientBlink = v;
    }),
    makeCheck('Floor Grid', true, (v) => {
      floorGroup.visible = v;
    }),
  );
  playCard.appendChild(toggleGrid);
  sidebar.appendChild(playCard);

  // Camera Presets Card
  const camCard = makeCard('Camera Views');
  const camRow = document.createElement('div');
  camRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
  for (const [id, label] of [
    ['34', '3/4'],
    ['side', 'Side (Z=0)'],
    ['front', 'Front'],
    ['head', 'Head/Wink'],
    ['top', 'Top'],
  ] as const) {
    const b = document.createElement('button');
    b.style.cssText = btnStyle;
    b.textContent = label;
    b.addEventListener('click', () => setCameraPreset(id));
    camRow.appendChild(b);
  }
  camCard.appendChild(camRow);
  sidebar.appendChild(camCard);

  // Live Telemetry Card
  const telemCard = makeCard('Live Runtime Telemetry');
  const telemBody = document.createElement('div');
  telemBody.style.cssText =
    'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:#cbd5e1;line-height:1.5;white-space:pre-wrap;';
  telemCard.appendChild(telemBody);
  sidebar.appendChild(telemCard);

  // Clip Picker Card
  const clipsCard = makeCard('Clips');
  const clipSearch = document.createElement('input');
  clipSearch.placeholder = 'Filter clips...';
  clipSearch.style.cssText = selectStyle;
  clipsCard.appendChild(clipSearch);

  const clipListEl = document.createElement('div');
  clipListEl.style.cssText = 'display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto;';
  clipsCard.appendChild(clipListEl);
  sidebar.appendChild(clipsCard);

  const syncUrl = (): void => {
    const query = formatAnimReviewQuery(currentSpecies, currentClip);
    window.history.replaceState(null, '', `${window.location.pathname}${query}`);
    document.title = `AR Dino Pet — ${currentSpecies}:${currentClip}`;
  };

  const selectClip = (name: string, useFade = fadeSec): void => {
    if (!clipList.includes(name)) return;
    currentClip = name;
    scrubTimeSec = null;
    clipNonce++;
    dino.setReviewClip(currentClip, useFade, forceLoop, clipNonce);
    syncUrl();
    renderClipButtons();
  };

  const renderClipButtons = (): void => {
    const q = searchFilter.trim().toLowerCase();
    clipListEl.innerHTML = '';
    for (const cname of clipList) {
      if (q && !cname.toLowerCase().includes(q)) continue;
      const b = document.createElement('button');
      const isActive = cname === currentClip;
      const isLoop = LOOPING_CLIPS.has(cname as DinoClipName);
      const dur = dino.getClipDuration(cname);
      b.style.cssText = [
        'display:flex',
        'justify-content:space-between',
        'align-items:center',
        'padding:6px 8px',
        'border-radius:7px',
        'font-size:12px',
        'cursor:pointer',
        'text-align:left',
        'font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
        isActive
          ? 'background:#1e3a5f;border:1px solid #38bdf8;color:#fff;font-weight:700;'
          : 'background:#111924;border:1px solid #223044;color:#cbd5e1;',
      ].join(';');
      b.innerHTML = `<span>${cname}</span><span style="font-size:10.5px;color:${isLoop ? '#7dd3fc' : '#94a3b8'};">${isLoop ? 'loop' : '1x'} ${dur.toFixed(2)}s</span>`;
      b.addEventListener('click', () => selectClip(cname, fadeSec));
      clipListEl.appendChild(b);
    }
  };

  const loadSpecies = async (sid: SpeciesId, desiredClip: string): Promise<void> => {
    currentSpecies = sid;
    const outfit = resolveOutfitPreset(outfitPreset, sid);
    await dino.reloadSpecies(sid, outfit.hat, outfit.neck, outfit.face);
    clipList = dino.getAvailableClipNames();
    currentClip = clipList.includes(desiredClip) ? desiredClip : (clipList[0] ?? 'idle');
    scrubTimeSec = null;
    clipNonce++;
    dino.setReviewClip(currentClip, 0, forceLoop, clipNonce);
    setCameraPreset('34');
    syncUrl();
    renderClipButtons();
  };

  // ---- Wire Events ----
  speciesSelect.addEventListener('change', () => {
    void loadSpecies(speciesSelect.value as SpeciesId, currentClip);
  });
  outfitSelect.addEventListener('change', () => {
    outfitPreset = outfitSelect.value as OutfitPreset;
    const outfit = resolveOutfitPreset(outfitPreset, currentSpecies);
    dino.applyWearables(outfit.hat, outfit.neck, outfit.face);
  });
  clipSearch.addEventListener('input', () => {
    searchFilter = clipSearch.value;
    renderClipButtons();
  });
  playBtn.addEventListener('click', () => {
    playing = !playing;
    if (playing) scrubTimeSec = null;
    playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
  });
  replayBtn.addEventListener('click', () => {
    playing = true;
    scrubTimeSec = null;
    playBtn.textContent = '⏸ Pause';
    clipNonce++;
    dino.setReviewClip(currentClip, 0, forceLoop, clipNonce);
  });
  speedSel.addEventListener('change', () => {
    speed = Number(speedSel.value) || 1;
  });
  fadeSel.addEventListener('change', () => {
    fadeSec = Number(fadeSel.value) || 0;
  });
  let toggleFadeToIdle = true;
  xfadeTestBtn.addEventListener('click', () => {
    const target = toggleFadeToIdle && currentClip !== 'idle' ? 'idle' : currentClip;
    toggleFadeToIdle = !toggleFadeToIdle;
    playing = true;
    scrubTimeSec = null;
    playBtn.textContent = '⏸ Pause';
    clipNonce++;
    dino.setReviewClip(target, Math.max(0.16, fadeSec), forceLoop, clipNonce);
  });

  let lastKnownTimeSec = 0;
  const stepFrame = (deltaFrames: number): void => {
    playing = false;
    playBtn.textContent = '▶ Play';
    const dur = Math.max(0.04, dino.getClipDuration(currentClip));
    const base = scrubTimeSec ?? lastKnownTimeSec;
    scrubTimeSec = Math.max(0, Math.min(dur, base + deltaFrames / 24));
  };
  stepBackBtn.addEventListener('click', () => stepFrame(-1));
  stepFwdBtn.addEventListener('click', () => stepFrame(1));
  scrubber.addEventListener('input', () => {
    playing = false;
    playBtn.textContent = '▶ Play';
    const dur = Math.max(0.04, dino.getClipDuration(currentClip));
    scrubTimeSec = Number(scrubber.value) * dur;
  });

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === ' ') {
      e.preventDefault();
      playBtn.click();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepFrame(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepFrame(1);
    } else if (e.key === '[') {
      const idx = clipList.indexOf(currentClip);
      if (idx > 0) selectClip(clipList[idx - 1], fadeSec);
    } else if (e.key === ']') {
      const idx = clipList.indexOf(currentClip);
      if (idx >= 0 && idx < clipList.length - 1) selectClip(clipList[idx + 1], fadeSec);
    }
  });

  const handleResize = (): void => {
    const w = Math.max(1, canvasHost.clientWidth);
    const h = Math.max(1, canvasHost.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', handleResize);

  await loadSpecies(currentSpecies, currentClip);

  // ---- Main Render Loop (THREE.Timer, zero per-frame allocations in core loop) ----
  const timer = new THREE.Timer();
  timer.connect(document);

  const animate = (): void => {
    requestAnimationFrame(animate);
    timer.update();
    const rawDt = Math.min(timer.getDelta(), 0.05);
    const dt = playing ? rawDt * speed : 0;

    const stats = dino.stepReviewPlayback(dt, {
      scrubTimeSec,
      lockWingDrape,
      lookAtWorldPoint: enableLookAt ? camera.position : null,
      enableAmbientBlink,
    });
    lastKnownTimeSec = stats.timeSec;

    const dur = Math.max(0.001, stats.durationSec);
    if (playing && scrubTimeSec === null) {
      scrubber.value = Math.max(0, Math.min(1, stats.timeSec / dur)).toFixed(4);
    }
    const frameNum = Math.round(stats.timeSec * 24) + 1;
    const totalFrames = Math.max(1, Math.round(dur * 24) + 1);
    hudPill.textContent = `${currentSpecies} · ${stats.clipName} · F${String(frameNum).padStart(2, '0')}/${totalFrames} (${stats.timeSec.toFixed(2)}s / ${dur.toFixed(2)}s)`;

    const weightLines = stats.activeWeights
      .map((w) => `${w.clip}: ${(w.weight * 100).toFixed(0)}%`)
      .join(' | ');
    const morphLines = Object.entries(stats.morphs)
      .map(([k, v]) => `${k}: ${v.toFixed(2)}`)
      .join('\n');
    telemBody.textContent = `Active Weights: ${weightLines || 'none'}\nLoop: ${stats.isLoop ? 'yes' : 'no'} (force=${forceLoop ? 'on' : 'off'})\nMorphs:\n${morphLines || '  (none)'}`;

    controls.update();
    renderer.render(scene, camera);
  };
  animate();
}
