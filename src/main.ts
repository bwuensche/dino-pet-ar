import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { PetBrain, type TreatType } from './core/petBrain.ts';
import {
  cycleUnlockedWearable,
  toggleEquipWearable,
  type TrickId,
  type WearableId,
} from './core/petState.ts';
import { clearPetProfile, loadPetProfile, savePetProfile } from './core/saveStore.ts';
import { probeXrCapabilities, requestArSession } from './xr/xrSession.ts';
import { RoomWorld } from './xr/roomWorld.ts';
import { XrInputAdapter, type HandSide } from './xr/inputAdapter.ts';
import { DinoActor } from './render/dinoActor.ts';
import { EggNestActor } from './render/eggNestActor.ts';
import { ParticlePool } from './render/particles.ts';
import { AudioEngine } from './render/audioEngine.ts';
import { ToyManager } from './render/toys.ts';
import { QuickRing3D, type QuickRingAction } from './ui/quickRing.ts';
import { EntryOverlay, type DesktopTool } from './ui/entryOverlay.ts';

type HeldMode = 'pinch' | 'carry';
type HeldItem = {
  kind: 'berry' | 'biscuit' | 'pepper' | 'ball';
  side: HandSide;
  mode: HeldMode;
  heldElapsed: number;
  lostTrackTime: number;
} | null;

async function bootstrap(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) throw new Error('Missing #app mount element.');

  // ---- Renderer (transparent alpha canvas required for Quest 3 Color Passthrough!) ----
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  container.appendChild(renderer.domElement);

  // ---- Scene & Warm Living-Room Lighting ----
  const scene = new THREE.Scene();
  const desktopBg = new THREE.Color(0xdbe8e6);
  scene.background = desktopBg;

  const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x7b8f8c, 1.35);
  hemiLight.position.set(0, 3, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff4df, 1.45);
  keyLight.position.set(1.8, 3.2, 2.2);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xbbeee8, 0.55);
  rimLight.position.set(-2.0, 1.8, -1.5);
  scene.add(rimLight);

  // ---- Camera & Desktop Orbit Controls ----
  const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 30);
  camera.position.set(0.0, 0.92, 1.56);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.target.set(0, 0.24, 0);
  controls.minDistance = 0.45;
  controls.maxDistance = 3.8;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();

  // ---- Core Brain, World, Actors & Toys ----
  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  const profile = loadPetProfile(storage);
  const roomWorld = new RoomWorld(scene);
  const nestPos = { x: 0, y: 0, z: 0 };
  const brain = new PetBrain(profile, { x: nestPos.x, z: nestPos.z }, nestPos.y);

  const audio = new AudioEngine();
  const particles = new ParticlePool(scene);
  const eggNest = new EggNestActor(scene);
  const dinoActor = new DinoActor(scene);
  const toys = new ToyManager(scene);
  const xrInput = new XrInputAdapter();

  eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);

  await Promise.all([eggNest.load(), dinoActor.load(), toys.load()]);
  await dinoActor.loadWearables();
  dinoActor.applyWearables(profile.equippedHat, profile.equippedNeck);
  eggNest.setHatchedImmediate(profile.hatched);

  const quickRing = new QuickRing3D(scene, toys, dinoActor);

  toys.onBallBounce = (intensity) => {
    audio.playBallBounce(intensity);
  };
  toys.onFireflyTrail = (pos) => {
    particles.spawnFireflyMote(pos);
  };

  // ---- Mode & Interaction State ----
  let isArActive = false;
  let desktopInteractive = false;
  let arNestPlaced = false;
  let heldItem: HeldItem = null;
  let desktopPettingActive = false;

  const updateHintForState = (): void => {
    const snap = brain.getSnapshot(roomWorld.playArea);
    if (snap.state === 'EGG_IDLE') {
      const tapsDone = Math.round(snap.eggTapProgress * 4);
      overlay.setHint(`Tap the speckled egg to help it hatch! (${tapsDone}/4)`);
      overlay.setStateReadout(`Speckled Egg (${tapsDone}/4 taps)`);
      return;
    }

    const stateLabels: Record<string, string> = {
      EGG_HATCHING: 'Welcome, Lagoon Teal Baby T-Rex!',
      PETTED: 'Purring happily! Keep stroking its head or chin!',
      TICKLED: 'Hehe! Tickling its belly makes it squirm!',
      SEEK_TREAT: 'Ooh, a treat! Running right over!',
      EATING: 'Chomp chomp! Delicious!',
      SNEEZING: 'Whoa—Spicy Volcano Pepper! Wait for it... ACHOO!',
      FETCH_CHASE: 'Sprinting after the glowing fetch ball!',
      FETCH_RETURN: 'Bringing the ball right back to you!',
      FIREFLY_STALK: 'Shhh... stalking the firefly with a butt-wiggle!',
      FIREFLY_POUNCE: 'POUNCE!!',
      HOP_APPROACH: 'Lining up to hop onto the furniture!',
      HOP_UP: 'Boing! Hopping up onto the furniture!',
      HOP_DOWN: 'Hopping smoothly back down to the floor!',
      TRICK: 'Look at that adorable trick!!',
      SLEEPING: 'Curled up for a cozy nap in its nest (zZz)',
    };

    const activeTool = overlay.getActiveTool();
    const defaultHint =
      activeTool === 'firefly'
        ? 'Glide your mouse across the floor or sofa to lead the glowing Firefly!'
        : activeTool === 'ball'
          ? 'Click anywhere in the room to throw the Fetch Ball!'
          : activeTool === 'pepper'
            ? 'Click on the floor to toss a Spicy Volcano Pepper!'
            : activeTool === 'berry' || activeTool === 'biscuit'
              ? `Click on the floor to toss a ${activeTool === 'berry' ? 'Prehistoric Berry' : 'Dino-Biscuit'}!`
              : snap.currentSurfaceId
                ? 'Perched up high! Click the floor to hop down, or pet & play up here!'
                : 'Click the sofa/table to hop up, pet & tickle the dino, or try unlocked tricks & hats!';

    const surfaceTag = snap.currentSurfaceId ? ` • On ${snap.currentSurfaceId.replace('mock_', '')}` : '';
    const moodLabel = snap.mood.charAt(0).toUpperCase() + snap.mood.slice(1);
    overlay.setHint(stateLabels[snap.state] ?? defaultHint);
    overlay.setStateReadout(
      `Lagoon Teal T-Rex • Mood: ${moodLabel} • Bond Lv ${brain.profile.bondLevel} (${brain.profile.bondXp} XP)${surfaceTag} • ${snap.state}`,
    );
    overlay.syncProfileUnlocks(brain.profile);
  };

  const selectDesktopTool = (tool: DesktopTool): void => {
    audio.unlock();
    if (tool === 'firefly') {
      const startPos = new THREE.Vector3(brain.x + 0.35, nestPos.y + 0.16, brain.z + 0.35);
      toys.setFireflyActive(true, startPos);
      audio.playFireflyChime();
    } else if (toys.isFireflyActive()) {
      toys.setFireflyActive(false);
    }
    updateHintForState();
  };

  const resetEgg = (): void => {
    clearPetProfile(storage);
    const fresh = loadPetProfile(storage);
    Object.assign(brain.profile, fresh);
    toys.consumeTreat();
    toys.hideBall();
    toys.setFireflyActive(false);
    heldItem = null;
    brain.resetToEgg({ x: nestPos.x, z: nestPos.z }, nestPos.y);
    eggNest.setHatchedImmediate(false);
    dinoActor.applyWearables(null, null);
    overlay.setActiveTool('hand');
    updateHintForState();
  };

  const overlay = new EntryOverlay(container, {
    onEnterAr: async () => {
      audio.unlock();
      const session = await requestArSession();
      isArActive = true;
      desktopInteractive = false;
      arNestPlaced = false;
      heldItem = null;
      toys.setFireflyActive(false);
      scene.background = null; // Transparent Quest 3 passthrough!
      controls.enabled = false;

      nestPos.x = 0;
      nestPos.y = 0;
      nestPos.z = -1.15;
      roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
      eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
      brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);

      await roomWorld.ensureHitTest(session);
      await renderer.xr.setSession(session);
      overlay.enterArMode();

      session.addEventListener('end', () => {
        isArActive = false;
        heldItem = null;
        quickRing.setTargetPose(false);
        scene.background = desktopBg;
        controls.enabled = true;
        roomWorld.configureDesktopPlayArea();
        nestPos.x = 0;
        nestPos.y = 0;
        nestPos.z = 0;
        eggNest.setPosition(0, 0, 0);
        brain.setNestPosition(0, 0, 0);
        overlay.showMenu();
      });
    },
    onEnterDesktop: () => {
      audio.unlock();
      desktopInteractive = true;
      scene.background = desktopBg;
      roomWorld.configureDesktopPlayArea();
      controls.enabled = true;
      overlay.enterDesktopMode();
      updateHintForState();
    },
    onResetEgg: () => {
      audio.unlock();
      resetEgg();
    },
    onHappyHop: () => {
      audio.unlock();
      brain.celebrateHop();
      savePetProfile(storage, brain.profile);
      updateHintForState();
    },
    onToggleCouchHop: () => {
      audio.unlock();
      if (brain.currentSurfaceId !== null) {
        brain.hopDownToFloor(roomWorld.playArea);
      } else if (roomWorld.playArea.hopSurfaces.length > 0) {
        brain.hopToSurface(roomWorld.playArea, roomWorld.playArea.hopSurfaces[0].id);
      }
      updateHintForState();
    },
    onToggleRoomDebug: () => {
      const next = !roomWorld.isDebugWireframeEnabled();
      roomWorld.setDebugWireframe(next);
      return next;
    },
    onToggleNap: () => {
      audio.unlock();
      toys.setFireflyActive(false);
      if (overlay.getActiveTool() === 'firefly') overlay.setActiveTool('hand');
      brain.toggleNap(roomWorld.playArea);
      updateHintForState();
    },
    onSelectTool: (tool) => {
      selectDesktopTool(tool);
    },
    onTriggerTrick: (trickId: TrickId) => {
      audio.unlock();
      if (brain.performTrick(trickId)) {
        savePetProfile(storage, brain.profile);
        updateHintForState();
      }
    },
    onToggleWearable: (wearableId: WearableId) => {
      audio.unlock();
      if (toggleEquipWearable(brain.profile, wearableId)) {
        dinoActor.applyWearables(brain.profile.equippedHat, brain.profile.equippedNeck);
        dinoActor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 14);
        audio.playChirp(0.85);
        savePetProfile(storage, brain.profile);
        updateHintForState();
      }
    },
    onToggleMute: () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      return audio.isMuted();
    },
    onShowMenu: () => {
      desktopInteractive = false;
      overlay.showMenu();
    },
  });

  const capabilities = await probeXrCapabilities();
  overlay.setCapabilities(capabilities);

  // ---- Desktop Keyboard Shortcuts (1-6 + M for Room Mesh wireframe) ----
  window.addEventListener('keydown', (e) => {
    if (!desktopInteractive || isArActive) return;
    if (e.key === 'm' || e.key === 'M') {
      const next = !roomWorld.isDebugWireframeEnabled();
      roomWorld.setDebugWireframe(next);
      overlay.setRoomDebugLabel(next);
      return;
    }
    const keyMap: Record<string, DesktopTool> = {
      '1': 'hand',
      '2': 'berry',
      '3': 'biscuit',
      '4': 'pepper',
      '5': 'ball',
      '6': 'firefly',
    };
    const tool = keyMap[e.key];
    if (tool) {
      overlay.setActiveTool(tool);
      selectDesktopTool(tool);
    }
  });

  // ---- Reusable Scratch Objects (Zero Per-Frame Allocations) ----
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const playerHeadWorld = new THREE.Vector3();
  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const scratchVel = new THREE.Vector3();
  const scratchMouth = new THREE.Vector3();
  const scratchReticle = new THREE.Vector3();
  const scratchCarryPos = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const clock = new THREE.Clock();

  const launchDesktopBallToward = (targetPt: THREE.Vector3): void => {
    scratchPos.copy(camera.position);
    scratchPos.y -= 0.14;
    // Compute cozy parabolic throw arc landing near targetPt and bouncing across the room!
    scratchVel.subVectors(targetPt, scratchPos);
    const dist = Math.max(0.4, Math.hypot(scratchVel.x, scratchVel.z));
    const flightTime = Math.min(0.85, Math.max(0.35, dist / 2.6));
    scratchVel.x /= flightTime;
    scratchVel.z /= flightTime;
    scratchVel.y = (targetPt.y + 0.08 - scratchPos.y + 0.5 * 7.8 * flightTime * flightTime) / flightTime;
    toys.throwBall(scratchPos, scratchVel);
    audio.playChirp(0.75);
  };

  // ---- Desktop Pointer Handling (Pet/Tickle Drag, Click Treats/Ball, Firefly Glide) ----
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerIsDown = false;
  let lastPetMoveMs = 0;

  const setRayFromPointer = (clientX: number, clientY: number): void => {
    pointerNdc.x = (clientX / window.innerWidth) * 2 - 1;
    pointerNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
  };

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (!desktopInteractive || isArActive) return;
    if (e.button !== 0) return;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    pointerIsDown = true;

    const tool = overlay.getActiveTool();
    if (tool === 'hand' && brain.isHatchedAndReady()) {
      setRayFromPointer(e.clientX, e.clientY);
      const zone = dinoActor.raycastPetZone(raycaster.ray);
      if (zone) {
        audio.unlock();
        desktopPettingActive = true;
        controls.enabled = false; // Keep camera steady while petting/tickling!
        brain.applyPetting(zone, 0.05);
        lastPetMoveMs = performance.now();
      }
    }
  });

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!desktopInteractive || isArActive) return;
    const tool = overlay.getActiveTool();

    if (tool === 'firefly' && toys.isFireflyActive()) {
      setRayFromPointer(e.clientX, e.clientY);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        scratchPos.set(
          Math.max(-1.85, Math.min(1.85, pt.x)),
          pt.y + 0.14,
          Math.max(-1.95, Math.min(1.85, pt.z)),
        );
        toys.setFireflyTarget(scratchPos);
      }
      return;
    }

    if (pointerIsDown && desktopPettingActive && tool === 'hand' && brain.isHatchedAndReady()) {
      const nowMs = performance.now();
      const dt = Math.min(0.08, Math.max(0.01, (nowMs - lastPetMoveMs) / 1000));
      lastPetMoveMs = nowMs;
      setRayFromPointer(e.clientX, e.clientY);
      const zone = dinoActor.raycastPetZone(raycaster.ray);
      if (zone) {
        brain.applyPetting(zone, dt);
      }
      return;
    }

    if (tool === 'hand' && !pointerIsDown && brain.isHatchedAndReady()) {
      setRayFromPointer(e.clientX, e.clientY);
      toys.setBallHighlight(toys.hitTestBallRay(raycaster.ray, 0.14));
    }
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!desktopInteractive || isArActive) return;
    const wasPetting = desktopPettingActive;
    pointerIsDown = false;
    desktopPettingActive = false;
    controls.enabled = true;

    const dragDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (dragDist > 8) return; // Was either an orbit drag or a petting stroke
    if (wasPetting && dragDist > 4) return;

    audio.unlock();
    setRayFromPointer(e.clientX, e.clientY);

    // 1. Egg hatching always takes priority when unhatched
    if (brain.state === 'EGG_IDLE') {
      const eggHits = raycaster.intersectObject(eggNest.eggTapTarget, false);
      if (eggHits.length > 0) {
        brain.tapEgg();
        savePetProfile(storage, brain.profile);
        updateHintForState();
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    const tool = overlay.getActiveTool();
    const surfaceHits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
    const floorHits = raycaster.intersectObject(roomWorld.floorHitPlane, false);

    if (tool === 'berry' || tool === 'biscuit' || tool === 'pepper') {
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        toys.spawnTreatOnFloor(tool as TreatType, pt.x, nestPos.y, pt.z);
        particles.burstSparkles(pt, tool === 'pepper' ? [0xff5722, 0xffd166] : [0xffe37d, 0x62d9cb], 8);
        updateHintForState();
      }
      return;
    }

    if (tool === 'ball') {
      if (surfaceHits.length > 0) {
        launchDesktopBallToward(surfaceHits[0].point);
        updateHintForState();
      }
      return;
    }

    if (tool === 'firefly') {
      if (surfaceHits.length > 0) {
        const pt = surfaceHits[0].point;
        scratchPos.set(pt.x, pt.y + 0.15, pt.z);
        toys.setFireflyTarget(scratchPos);
        audio.playFireflyChime();
      }
      return;
    }

    // Default 'hand' tool: grab resting floor ball to re-throw, tap dino for happy hop, tap sofa/table to hop up, tap floor to beckon!
    if (toys.hitTestBallRay(raycaster.ray, 0.14)) {
      toys.getBallPosition(scratchPos);
      toys.hideBall();
      particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
      audio.playChirp(0.85);
      overlay.setActiveTool('ball');
      selectDesktopTool('ball');
      overlay.setHint('Picked up the Fetch Ball! Click anywhere in the room to throw it again!');
      return;
    }

    const dinoHits = raycaster.intersectObject(dinoActor.hitTarget, false);
    if (dinoHits.length > 0) {
      brain.celebrateHop();
      savePetProfile(storage, brain.profile);
      updateHintForState();
      return;
    }

    if (surfaceHits.length > 0) {
      const pt = surfaceHits[0].point;
      brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
      particles.burstSparkles(pt, [0x62d9cb, 0xf4eead], 8);
      updateHintForState();
    }
  });

  // ---- WebXR Select Fallback (Nest Placement & Floor Beckoning) ----
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    controller.addEventListener('selectstart', () => {
      if (!isArActive) return;
      audio.unlock();

      if (!arNestPlaced && roomWorld.getReticlePosition(scratchReticle)) {
        arNestPlaced = true;
        nestPos.x = scratchReticle.x;
        nestPos.y = scratchReticle.y;
        nestPos.z = scratchReticle.z;
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
        eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
        brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
        particles.burstSparkles(scratchReticle, [0x62d9cb, 0xffe37d], 10);
        return;
      }

      if (brain.state === 'EGG_IDLE') {
        scratchMat.identity().extractRotation(controller.matrixWorld);
        scratchPos.setFromMatrixPosition(controller.matrixWorld);
        scratchDir.set(0, 0, -1).applyMatrix4(scratchMat).normalize();
        raycaster.set(scratchPos, scratchDir);
        const directHit = raycaster.intersectObject(eggNest.eggTapTarget, false);
        if (directHit.length > 0 || scratchPos.distanceTo(eggNest.root.position) < 0.65) {
          brain.tapEgg();
          savePetProfile(storage, brain.profile);
        }
      }
    });
    scene.add(controller);
  }

  // ---- Quest 3 AR Hand Tracking + Touch Plus Frame Interaction Logic ----
  let lastHandEggTapMs = 0;
  let lastPetHapticMs = 0;
  let lastHoveredRingSlot: QuickRingAction | null = null;
  let ringTouchSlot: QuickRingAction | null = null;
  let ringTouchDwell = 0;
  let lastRingTriggerMs = 0;

  const activateQuickRingSlot = (slot: QuickRingAction, handPos: THREE.Vector3, mode: HeldMode): void => {
    audio.unlock();
    xrInput.pulseHaptics('right', 0.45, 50);
    xrInput.closeControllerRing();
    lastRingTriggerMs = performance.now();
    ringTouchSlot = null;
    ringTouchDwell = 0;

    if (slot === 'trick') {
      brain.cycleAndPerformTrick();
      savePetProfile(storage, brain.profile);
    } else if (slot === 'wearable') {
      cycleUnlockedWearable(brain.profile);
      dinoActor.applyWearables(brain.profile.equippedHat, brain.profile.equippedNeck);
      dinoActor.getHeadWorldPosition(scratchPos);
      particles.burstSparkles(scratchPos, [0xffd84d, 0x62d9cb, 0xffffff], 16);
      audio.playChirp(0.9);
      savePetProfile(storage, brain.profile);
    } else if (slot === 'firefly') {
      const nextActive = !toys.isFireflyActive();
      toys.setFireflyActive(nextActive, handPos);
      if (nextActive) audio.playFireflyChime();
    } else if (slot === 'ball') {
      toys.setFireflyActive(false);
      heldItem = { kind: 'ball', side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdBall(handPos);
      particles.burstSparkles(handPos, [0x62d9cb, 0xffe37d], 8);
    } else {
      toys.setFireflyActive(false);
      heldItem = { kind: slot, side: 'right', mode, heldElapsed: 0, lostTrackTime: 0 };
      toys.holdTreat(slot, handPos);
      particles.burstSparkles(handPos, slot === 'pepper' ? [0xff7043, 0xffd166] : [0xffe37d, 0x62d9cb], 8);
    }
  };

  const processXrInteractions = (frame: XRFrame, refSpace: XRReferenceSpace, dt: number): void => {
    xrInput.update(frame, refSpace, playerHeadWorld, dt);

    const leftHand = xrInput.left.snapshot;
    const rightHand = xrInput.right.snapshot;

    // 1. Bare-hand egg touch before hatching
    if (brain.state === 'EGG_IDLE') {
      const nowMs = performance.now();
      if (nowMs - lastHandEggTapMs >= 420) {
        for (const h of [rightHand, leftHand]) {
          if (!h.tracked) continue;
          const dist = Math.hypot(h.tipPos.x - nestPos.x, h.tipPos.y - (nestPos.y + 0.13), h.tipPos.z - nestPos.z);
          if (dist < 0.17) {
            lastHandEggTapMs = nowMs;
            xrInput.pulseHaptics(h.side, 0.4, 45);
            brain.tapEgg();
            savePetProfile(storage, brain.profile);
            return;
          }
        }
      }
      quickRing.setTargetPose(false);
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    // 2. Held Treat or Fetch Ball (supports both Pinch-Hold AND Touch/Tap Carry + occlusion grace!)
    if (heldItem) {
      // Keep Quick Ring tucked away cleanly while holding an object so it never gets in the way
      quickRing.setTargetPose(false);
      toys.setBallHighlight(false);

      const activeHand = heldItem.side === 'right' ? rightHand : leftHand;
      heldItem.heldElapsed += dt;

      if (!activeHand.tracked) {
        // 280ms tracking-loss grace prevents hand-over-hand Quest 3 occlusion from dropping treats!
        heldItem.lostTrackTime += dt;
        if (heldItem.lostTrackTime >= 0.28) {
          scratchVel.set(0, 0.18, 0);
          if (heldItem.kind === 'ball') {
            toys.getBallPosition(scratchCarryPos);
            toys.throwBall(scratchCarryPos, scratchVel);
          } else {
            toys.getTreatPosition(scratchCarryPos);
            toys.tossTreat(heldItem.kind, scratchCarryPos, scratchVel);
          }
          heldItem = null;
        }
        return;
      }

      heldItem.lostTrackTime = 0;

      // In 'carry' mode nestle slightly toward palm; in 'pinch' mode glue cleanly to fingertips
      if (heldItem.mode === 'carry') {
        scratchCarryPos.lerpVectors(activeHand.tipPos, activeHand.palmPos, 0.35);
      } else {
        scratchCarryPos.copy(activeHand.tipPos);
      }

      if (heldItem.mode === 'carry') {
        if (heldItem.kind === 'ball') {
          toys.holdBall(scratchCarryPos, dt);
        } else {
          toys.holdTreat(heldItem.kind, scratchCarryPos, dt);
        }

        // Pinching while carrying transitions smoothly to pinch-hold so releasing throws it!
        if (activeHand.pinchJustStarted) {
          heldItem.mode = 'pinch';
          heldItem.heldElapsed = Math.max(heldItem.heldElapsed, 0.28);
          xrInput.pulseHaptics(heldItem.side, 0.25, 25);
          return;
        }

        // Brisk throwing flick while carrying the ball launches it directly!
        if (heldItem.kind === 'ball' && heldItem.heldElapsed > 0.35 && activeHand.speed > 1.55) {
          scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
          toys.throwBall(scratchCarryPos, scratchVel);
          xrInput.pulseHaptics(heldItem.side, 0.5, 65);
          heldItem = null;
        }
        return;
      }

      // 'pinch' mode: keep holding while pinching; release throws (or converts quick menu tap to carry!)
      if (activeHand.pinching) {
        if (heldItem.kind === 'ball') {
          toys.holdBall(scratchCarryPos, dt);
        } else {
          toys.holdTreat(heldItem.kind, scratchCarryPos, dt);
        }
        return;
      }

      // Smart Quick-Tap Protection: a brief pinch-tap (< 240ms) with slow hand right out of the menu
      // keeps the treat/ball safely in your hand ('carry') instead of flinging it away!
      if (heldItem.heldElapsed < 0.24 && activeHand.speed < 0.55) {
        heldItem.mode = 'carry';
        return;
      }

      // Genuine release: launch with smoothed 5-frame rolling hand velocity (gentle drop/lob if hand was still)
      scratchVel.copy(activeHand.velocity).multiplyScalar(1.25);
      if (heldItem.kind === 'ball') {
        if (scratchVel.length() < 0.35) {
          scratchVel.copy(activeHand.rayDir).multiplyScalar(1.45);
          scratchVel.y = Math.max(scratchVel.y, 0.78);
        }
        toys.throwBall(scratchCarryPos, scratchVel);
        xrInput.pulseHaptics(heldItem.side, 0.5, 65);
      } else {
        if (scratchVel.length() < 0.35) {
          // Gentle underhand drop right in front of you instead of launching across the room
          scratchVel.copy(activeHand.rayDir).multiplyScalar(0.45);
          scratchVel.y = Math.max(0.22, scratchVel.y);
        }
        toys.tossTreat(heldItem.kind, scratchCarryPos, scratchVel);
        xrInput.pulseHaptics(heldItem.side, 0.3, 40);
      }
      heldItem = null;
      return;
    }

    // 3. Palm-Up 3D Quick Ring above left palm (or toggled via Y/B on Touch Plus)
    const ringRequested = xrInput.isQuickRingRequested();
    quickRing.setTargetPose(ringRequested, leftHand.palmPos, playerHeadWorld);

    // Check right hand (or controller) pinching OR touching icons straight out of the 3D Quick Ring!
    if (quickRing.isVisible() && rightHand.tracked) {
      const hit = quickRing.hitTestSlotWithDist(rightHand.tipPos);
      const hoveredSlot = hit?.kind ?? null;
      if (hoveredSlot && hoveredSlot !== lastHoveredRingSlot) {
        xrInput.pulseHaptics('right', 0.14, 18);
      }
      lastHoveredRingSlot = hoveredSlot;

      const nowMs = performance.now();
      if (hoveredSlot && rightHand.pinchJustStarted) {
        activateQuickRingSlot(hoveredSlot, rightHand.tipPos, 'pinch');
        return;
      }

      // Direct fingertip touch without pinching (160ms dwell prevents accidental swipe-by grabs!)
      if (hit && hit.dist < 0.042 && !rightHand.pinching && nowMs - lastRingTriggerMs >= 480) {
        if (ringTouchSlot === hit.kind) {
          ringTouchDwell += dt;
          if (ringTouchDwell >= 0.16) {
            activateQuickRingSlot(hit.kind, rightHand.tipPos, 'carry');
            return;
          }
        } else {
          ringTouchSlot = hit.kind;
          ringTouchDwell = 0;
        }
      } else {
        ringTouchSlot = null;
        ringTouchDwell = 0;
      }
    } else {
      lastHoveredRingSlot = null;
      ringTouchSlot = null;
      ringTouchDwell = 0;
    }

    // 4. Floor Ball & Floor Treat Pickup (either hand: direct physical grab OR standing distance-pinch!)
    let ballHovered = false;
    for (const h of [rightHand, leftHand]) {
      if (!h.tracked) continue;
      raycaster.set(h.rayOrigin, h.rayDir);
      const nearBall = toys.hitTestBallPoint(h.tipPos, 0.22);
      const aimedBall = !quickRing.isVisible() && toys.hitTestBallRay(raycaster.ray, 0.18);
      if (nearBall || aimedBall) {
        ballHovered = true;
      }

      const wantGrabBall =
        (nearBall || aimedBall) &&
        (h.pinchJustStarted || (h.pinching && toys.hitTestBallPoint(h.tipPos, 0.14)));

      if (wantGrabBall) {
        audio.unlock();
        toys.getBallPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        audio.playChirp(0.8);
        xrInput.pulseHaptics(h.side, 0.45, 55);
        toys.setFireflyActive(false);
        heldItem = { kind: 'ball', side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdBall(h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }

      // Direct physical pickup of a treat resting on the floor (before the dino reaches it)
      if (h.pinchJustStarted && toys.hitTestTreatPoint(h.tipPos, 0.18)) {
        audio.unlock();
        const treatKind = toys.getActiveTreatType();
        toys.getTreatPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffe37d, 0x62d9cb], 8);
        xrInput.pulseHaptics(h.side, 0.35, 45);
        heldItem = { kind: treatKind, side: h.side, mode: 'pinch', heldElapsed: 0, lostTrackTime: 0 };
        toys.holdTreat(treatKind, h.tipPos, dt);
        toys.setBallHighlight(false);
        return;
      }
    }
    toys.setBallHighlight(ballHovered);

    // 5. Floating Firefly Aiming (index finger or controller ray onto floor OR real Quest couch/table!)
    if (toys.isFireflyActive() && rightHand.tracked) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        scratchPos.set(pt.x, pt.y + 0.15, pt.z);
        toys.setFireflyTarget(scratchPos);
      }
    }

    // 6. Direct Hand / Controller Petting & Tickling on Head, Chin, and Belly Touch Zones!
    for (const h of [rightHand, leftHand]) {
      if (!h.tracked) continue;
      const zone = dinoActor.hitTestPointZone(h.tipPos);
      if (zone && (h.speed > 0.05 || h.pinching)) {
        brain.applyPetting(zone, dt);
        const nowMs = performance.now();
        if (nowMs - lastPetHapticMs > 260) {
          lastPetHapticMs = nowMs;
          xrInput.pulseHaptics(h.side, zone === 'belly' ? 0.35 : 0.2, 35);
        }
      }
    }

    // 7. Pinching toward floor or real couch/table with empty hand beckons dino over (or hops onto couch!)
    if (rightHand.tracked && rightHand.pinchJustStarted && !quickRing.isVisible() && !toys.isFireflyActive()) {
      raycaster.set(rightHand.rayOrigin, rightHand.rayDir);
      const hits = raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        particles.burstSparkles(pt, [0x62d9cb, 0xf4eead], 8);
      }
    }
  };

  // ---- Resize Handler ----
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- Main Render & Simulation Loop ----
  let lastReadoutKey = '';
  renderer.setAnimationLoop((_time, xrFrame) => {
    const dt = Math.min(clock.getDelta(), 0.05);

    if (isArActive && xrFrame) {
      const refSpace = renderer.xr.getReferenceSpace();
      renderer.xr.getCamera().getWorldPosition(playerHeadWorld);
      if (refSpace) {
        roomWorld.updateArSpatialData(xrFrame, refSpace);
        roomWorld.updateArHitTest(xrFrame, refSpace, !arNestPlaced && brain.state === 'EGG_IDLE');
        processXrInteractions(xrFrame, refSpace, dt);
      }
    } else {
      controls.update();
      camera.getWorldPosition(playerHeadWorld);
    }

    // Sync toy stimuli into pure-TS brain
    brain.setTreatStimulus(toys.getTreatStimulus());
    brain.setBallStimulus(toys.getBallStimulus());
    brain.setFireflyStimulus(toys.getFireflyStimulus());

    brain.update(dt, roomWorld.playArea, { x: playerHeadWorld.x, z: playerHeadWorld.z });

    // Drain domain events -> audio, particles & toy state hooks
    const events = brain.drainEvents();
    for (const ev of events) {
      if (ev.type === 'egg_tap') {
        eggNest.onEggTap(ev.progress);
        audio.playEggTap(ev.progress);
        scratchPos.set(nestPos.x, nestPos.y + 0.16, nestPos.z);
        particles.burstSparkles(scratchPos, [0xffe37d, 0xf6eed4], 8);
      } else if (ev.type === 'egg_hatch') {
        eggNest.triggerHatchPop();
        audio.playHatchPop();
        scratchPos.set(nestPos.x, nestPos.y + 0.18, nestPos.z);
        particles.burstSparkles(scratchPos, [0xffe37d, 0x45b7aa, 0xf6eed4, 0xefea9e], 28);
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'chirp') {
        audio.playChirp(ev.energy);
      } else if (ev.type === 'happy_hop') {
        scratchPos.set(brain.x, brain.y + 0.32, brain.z);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 12);
      } else if (ev.type === 'footstep') {
        audio.playFootstep();
      } else if (ev.type === 'pet_purr') {
        audio.playPurr();
        dinoActor.getHeadWorldPosition(scratchPos);
        scratchPos.y += 0.06;
        particles.burstHearts(scratchPos, 5);
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'tickle_giggle') {
        audio.playGiggle();
        dinoActor.getHeadWorldPosition(scratchPos);
        particles.burstHearts(scratchPos, 6);
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'treat_consumed') {
        toys.consumeTreat();
        if (heldItem && heldItem.kind !== 'ball') {
          xrInput.pulseHaptics(heldItem.side, 0.42, 55);
          heldItem = null;
        }
        audio.playChomp(ev.treat === 'biscuit');
        dinoActor.getMouthWorldPosition(scratchPos);
        particles.burstSparkles(
          scratchPos,
          ev.treat === 'pepper' ? [0xff5722, 0xffd166] : [0xffe37d, 0x62d9cb, 0xff9ec4],
          14,
        );
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'sneeze_inhale') {
        audio.playSneezeInhale();
      } else if (ev.type === 'sneeze_blast') {
        audio.playSneezeBlast();
        dinoActor.getMouthWorldPosition(scratchPos);
        dinoActor.getForwardDirection(scratchDir);
        particles.burstSneezePuff(scratchPos, scratchDir);
      } else if (ev.type === 'ball_pickup') {
        toys.setBallCarriedByDino(true);
      } else if (ev.type === 'ball_drop') {
        toys.dropBallAt(ev.x, nestPos.y, ev.z);
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'firefly_pounce') {
        toys.getFireflyPosition(scratchPos);
        particles.burstSparkles(scratchPos, [0xffe97d, 0x62d9cb, 0xffffff], 16);
        toys.nudgeFireflyPlayfully(roomWorld.playArea);
        audio.playFireflyChime();
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'hop_jump') {
        scratchPos.set(brain.x, brain.y + 0.08, brain.z);
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
      } else if (ev.type === 'hop_land') {
        audio.playFootstep();
        scratchPos.set(brain.x, brain.y + 0.04, brain.z);
        particles.burstSparkles(scratchPos, [0xf4eead, 0x62d9cb], 8);
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'trick_start') {
        dinoActor.getHeadWorldPosition(scratchPos);
        if (ev.trick === 'trick_rawr') {
          audio.playTinyRawr();
          particles.burstSparkles(scratchPos, [0xff8c42, 0xffd166, 0x62d9cb], 16);
        } else if (ev.trick === 'trick_spin') {
          audio.playSpinWhoosh();
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
        } else if (ev.trick === 'curious_tilt') {
          audio.playCuriousTilt();
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xf4eead], 8);
        } else if (ev.trick === 'yawn_stretch') {
          audio.playCozyYawn();
          particles.burstSparkles(scratchPos, [0xf4eead, 0xffe37d], 8);
        } else if (ev.trick === 'happy_dance') {
          audio.playDanceBeat();
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xffd166, 0xff9ec4, 0xffffff], 22);
        } else if (ev.trick === 'shy_peek') {
          audio.playPeekABoo();
          particles.burstHearts(scratchPos, 6);
        } else {
          audio.playHighFiveSlap();
          particles.burstHearts(scratchPos, 7);
        }
        savePetProfile(storage, brain.profile);
      } else if (ev.type === 'tummy_rumble') {
        audio.playTummyRumble();
      } else if (ev.type === 'welcome_back') {
        dinoActor.getHeadWorldPosition(scratchPos);
        particles.burstHearts(scratchPos, 10);
        overlay.setHint('Welcome back! Your Lagoon Teal Baby T-Rex missed you!');
      } else if (ev.type === 'sleep_zzz') {
        dinoActor.getHeadWorldPosition(scratchPos);
        scratchPos.y += 0.05;
        particles.spawnSleepZzz(scratchPos);
      } else if (ev.type === 'bond_level_up') {
        audio.playLevelUpFanfare();
        scratchPos.set(brain.x, brain.y + 0.35, brain.z);
        particles.burstSparkles(scratchPos, [0xffd84d, 0x45b7aa, 0xffffff], 32);
        savePetProfile(storage, brain.profile);
      }
    }

    const snap = brain.getSnapshot(roomWorld.playArea);
    eggNest.update(dt);
    dinoActor.update(dt, snap, playerHeadWorld);
    dinoActor.getMouthWorldPosition(scratchMouth);
    toys.update(dt, roomWorld.playArea, scratchMouth);
    quickRing.update(dt);
    particles.update(dt);

    if (desktopInteractive) {
      const key = `${snap.state}:${snap.mood}:${snap.currentSurfaceId ?? 'floor'}:${brain.profile.bondLevel}:${brain.profile.bondXp}:${brain.profile.equippedHat ?? ''}:${brain.profile.equippedNeck ?? ''}:${overlay.getActiveTool()}`;
      if (key !== lastReadoutKey) {
        lastReadoutKey = key;
        updateHintForState();
      }
    }

    renderer.render(scene, camera);
  });
}

bootstrap().catch((err) => {
  console.error('AR Dino Pet failed to initialize:', err);
});
