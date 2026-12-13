import * as THREE from 'three';
import {
  computeQuestPeripheralBubblePose,
  type CameraBasis,
  type OffscreenDinoTarget,
  type QuestPeripheralResult,
} from '../../core/hud/offscreenIndicator.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../../core/domain/species.ts';

interface Bubble3DSlot {
  speciesId: SpeciesId;
  group: THREE.Group;
  orbMesh: THREE.Mesh;
  orbMat: THREE.MeshBasicMaterial;
  tailOrbit: THREE.Group;
  tailMat: THREE.MeshBasicMaterial;
  charmMesh: THREE.Mesh;
  charmMat: THREE.MeshBasicMaterial;
  charmCanvas: HTMLCanvasElement;
  charmTex: THREE.CanvasTexture;
  cachedCharm: string;
  cachedDesire: boolean;
  portraitTex: THREE.CanvasTexture;
  eggTex: THREE.CanvasTexture;
  showingHatched: boolean;
  prevVisible: boolean;
  fade: number;
  lastPose: QuestPeripheralResult | null;
  baseAngle: number;
  angularOffsetRad: number;
  activeTarget: OffscreenDinoTarget | null;
}

function paintCharmBadgeCanvas(canvas: HTMLCanvasElement, emoji: string, golden: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = canvas.width;
  const r = s * 0.44;
  ctx.clearRect(0, 0, s, s);
  ctx.beginPath();
  ctx.arc(s * 0.5, s * 0.5, r, 0, Math.PI * 2);
  ctx.fillStyle = golden ? '#fff6cc' : '#fffdf7';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = golden ? '#f59e0b' : '#ffffff';
  ctx.stroke();
  ctx.font = 'bold 46px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, s * 0.5, s * 0.53);
}

const TEX_SIZE = 256;

function drawCuteOrbBase(ctx: CanvasRenderingContext2D, accentHex: string): void {
  const cx = TEX_SIZE * 0.5;
  const cy = TEX_SIZE * 0.5;
  const r = TEX_SIZE * 0.42;

  ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Soft outer warm glow shadow
  ctx.save();
  ctx.shadowColor = 'rgba(20, 40, 44, 0.34)';
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fffdf6';
  ctx.fill();
  ctx.restore();

  // Cream glass inner fill
  const grad = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.25, r * 0.08, cx, cy, r);
  grad.addColorStop(0, '#fffef9');
  grad.addColorStop(0.78, '#f5fafb');
  grad.addColorStop(1, '#dceff0');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Thick species accent ring + bright crisp white outer rim
  ctx.lineWidth = 14;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.stroke();
}

function drawCuteOrbGloss(ctx: CanvasRenderingContext2D): void {
  const cx = TEX_SIZE * 0.5;
  const cy = TEX_SIZE * 0.5;
  const r = TEX_SIZE * 0.37;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.26, cy - r * 0.46, r * 0.42, r * 0.16, -0.42, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.fill();
  ctx.restore();
}

function createEggOrbTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawCuteOrbBase(ctx, accentHex);
    const cx = TEX_SIZE * 0.5;
    const cy = TEX_SIZE * 0.52;
    // Cute speckled egg silhouette
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 38, 48, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fff5df';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = accentHex;
    ctx.stroke();
    ctx.fillStyle = accentHex;
    const spots: Array<[number, number, number]> = [
      [-14, -10, 7],
      [13, 4, 9],
      [-6, 18, 6],
      [9, -20, 5],
    ];
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.arc(cx + sx, cy + sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    drawCuteOrbGloss(ctx);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPortraitOrbTexture(accentHex: string, portraitPath: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  if (ctx) {
    // Immediate cute fallback until portrait finishes decoding
    drawCuteOrbBase(ctx, accentHex);
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.arc(TEX_SIZE * 0.5, TEX_SIZE * 0.5, 34, 0, Math.PI * 2);
    ctx.fill();
    drawCuteOrbGloss(ctx);
    tex.needsUpdate = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.addEventListener(
      'load',
      () => {
        const cx = TEX_SIZE * 0.5;
        const cy = TEX_SIZE * 0.5;
        const innerR = TEX_SIZE * 0.36;
        drawCuteOrbBase(ctx, accentHex);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
        ctx.clip();
        const size = innerR * 2.18;
        ctx.drawImage(img, cx - size * 0.5, cy - size * 0.5, size, size);
        ctx.restore();
        drawCuteOrbGloss(ctx);
        tex.needsUpdate = true;
      },
      { once: true },
    );
    img.src = portraitPath;
  }

  return tex;
}

function createTeardropTailGeometry(): THREE.ShapeGeometry {
  // Soft rounded speech-bubble nub pointing along +X on the orb perimeter
  const s = new THREE.Shape();
  s.moveTo(0.036, 0.015);
  s.quadraticCurveTo(0.062, 0.005, 0.064, 0);
  s.quadraticCurveTo(0.062, -0.005, 0.036, -0.015);
  s.closePath();
  return new THREE.ShapeGeometry(s, 8);
}

/**
 * Lightweight stereo-safe 3D peripheral "Peek-a-Boo" Dino Bubble for Meta Quest 3 World-Space AR.
 *
 * Pre-allocates 3 billboarded portrait orbs with zero per-frame allocations (`depthTest: false`,
 * `renderOrder = 60`, `MeshBasicMaterial`) so Quest 3 stays locked at 72–90 FPS stereo.
 */
export class OffscreenBubble3D {
  public readonly root = new THREE.Group();
  private readonly slots = new Map<SpeciesId, Bubble3DSlot>();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchBasisMat = new THREE.Matrix4();
  private readonly scratchRight = new THREE.Vector3();
  private readonly scratchUp = new THREE.Vector3();
  private readonly scratchBack = new THREE.Vector3();
  private readonly scratchWorldPos = { x: 0, y: 0, z: 0 };
  private readonly activeSlotsBuf: Bubble3DSlot[] = [];
  private clock = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = 'quest_offscreen_dino_bubbles_3d';
    const orbGeo = new THREE.PlaneGeometry(0.094, 0.094);
    const charmGeo = new THREE.PlaneGeometry(0.036, 0.036);
    const tailGeo = createTeardropTailGeometry();

    for (const sid of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(sid);
      const group = new THREE.Group();
      group.name = `quest_offscreen_bubble_${sid}`;
      group.visible = false;

      const portraitTex = createPortraitOrbTexture(cfg.accentHex, cfg.portraitPath);
      const eggTex = createEggOrbTexture(cfg.accentHex);

      const orbMat = new THREE.MeshBasicMaterial({
        map: portraitTex,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
      });
      const orbMesh = new THREE.Mesh(orbGeo, orbMat);
      orbMesh.renderOrder = 61;

      const charmCanvas = document.createElement('canvas');
      charmCanvas.width = 80;
      charmCanvas.height = 80;
      const charmTex = new THREE.CanvasTexture(charmCanvas);
      charmTex.colorSpace = THREE.SRGBColorSpace;
      charmTex.generateMipmaps = false;
      const charmMat = new THREE.MeshBasicMaterial({
        map: charmTex,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
      });
      const charmMesh = new THREE.Mesh(charmGeo, charmMat);
      charmMesh.position.set(0.032, -0.031, 0.002);
      charmMesh.renderOrder = 62;
      charmMesh.visible = false;

      const tailOrbit = new THREE.Group();
      const tailMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(cfg.accentHex),
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const tailMesh = new THREE.Mesh(tailGeo, tailMat);
      tailMesh.renderOrder = 60;
      tailOrbit.add(tailMesh);

      group.add(tailOrbit, orbMesh, charmMesh);
      this.root.add(group);

      this.slots.set(sid, {
        speciesId: sid,
        group,
        orbMesh,
        orbMat,
        tailOrbit,
        tailMat,
        charmMesh,
        charmMat,
        charmCanvas,
        charmTex,
        cachedCharm: '',
        cachedDesire: false,
        portraitTex,
        eggTex,
        showingHatched: true,
        prevVisible: false,
        fade: 0,
        lastPose: null,
        baseAngle: 0,
        angularOffsetRad: 0,
        activeTarget: null,
      });
    }

    scene.add(this.root);
  }

  public hideAll(): void {
    for (const slot of this.slots.values()) {
      slot.prevVisible = false;
      slot.fade = 0;
      slot.group.visible = false;
    }
  }

  public update(
    dt: number,
    enabled: boolean,
    targets: readonly OffscreenDinoTarget[],
    cam: Pick<CameraBasis, 'pos' | 'forward' | 'right' | 'up'>,
  ): void {
    if (!enabled || targets.length === 0) {
      this.hideAll();
      return;
    }

    this.clock += dt;

    // Build shared camera-facing orientation once per frame (zero allocations)
    this.scratchRight.set(cam.right.x, cam.right.y, cam.right.z).normalize();
    this.scratchUp.set(cam.up.x, cam.up.y, cam.up.z).normalize();
    this.scratchBack.set(-cam.forward.x, -cam.forward.y, -cam.forward.z).normalize();
    this.scratchBasisMat.makeBasis(this.scratchRight, this.scratchUp, this.scratchBack);
    this.scratchCamPos.set(cam.pos.x, cam.pos.y, cam.pos.z);

    // Reset per-frame slot links (zero allocations!)
    this.activeSlotsBuf.length = 0;
    for (const slot of this.slots.values()) {
      slot.activeTarget = null;
      slot.angularOffsetRad = 0;
    }

    // First pass: evaluate base angles to spread colliding Playdate bubbles cleanly
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const slot = this.slots.get(target.speciesId);
      if (!slot || target.suppressed) {
        if (slot) slot.prevVisible = false;
        continue;
      }
      slot.activeTarget = target;
      this.scratchWorldPos.x = target.worldX;
      this.scratchWorldPos.y = target.worldY;
      this.scratchWorldPos.z = target.worldZ;
      const probe = computeQuestPeripheralBubblePose(this.scratchWorldPos, cam, slot.prevVisible, 0);
      slot.prevVisible = probe.visible;
      slot.lastPose = probe.visible ? probe : null;
      if (probe.visible) {
        slot.baseAngle = probe.pointerAngleRad;
        this.activeSlotsBuf.push(slot);
      }
    }

    // Spread nearby Playdate bubbles along the peripheral oval ring
    if (this.activeSlotsBuf.length > 1) {
      this.activeSlotsBuf.sort((a, b) => a.baseAngle - b.baseAngle);
      const spreadStep = 0.24;
      const mid = (this.activeSlotsBuf.length - 1) * 0.5;
      for (let i = 0; i < this.activeSlotsBuf.length; i++) {
        this.activeSlotsBuf[i].angularOffsetRad = (i - mid) * spreadStep;
      }
    }

    let idx = 0;
    for (const slot of this.slots.values()) {
      idx += 1;
      const target = slot.activeTarget;
      const wantVisible = Boolean(target && !target.suppressed && slot.prevVisible);

      if (wantVisible && target) {
        slot.fade = Math.min(1, slot.fade + dt * 7.0);
        const offsetRad = slot.angularOffsetRad;
        let pose: QuestPeripheralResult | null;
        if (offsetRad !== 0) {
          this.scratchWorldPos.x = target.worldX;
          this.scratchWorldPos.y = target.worldY;
          this.scratchWorldPos.z = target.worldZ;
          pose = computeQuestPeripheralBubblePose(this.scratchWorldPos, cam, true, offsetRad);
        } else {
          pose = slot.lastPose;
        }

        if (pose && pose.visible) {
          if (slot.showingHatched !== target.hatched) {
            slot.showingHatched = target.hatched;
            slot.orbMat.map = target.hatched ? slot.portraitTex : slot.eggTex;
            slot.orbMat.needsUpdate = true;
          }

          const wantCharm = target.charmEmoji ?? (pose.isBehind ? '↩' : '');
          const wantDesire = Boolean(target.hasGoldenDesire);
          if (slot.cachedCharm !== wantCharm || slot.cachedDesire !== wantDesire) {
            slot.cachedCharm = wantCharm;
            slot.cachedDesire = wantDesire;
            if (wantCharm) {
              paintCharmBadgeCanvas(slot.charmCanvas, wantCharm, wantDesire);
              slot.charmTex.needsUpdate = true;
              slot.charmMesh.visible = true;
            } else {
              slot.charmMesh.visible = false;
            }
          }

          const bob = Math.sin(this.clock * (target.lively || wantDesire ? 4.4 : 2.7) + idx * 1.9) * 0.0055;
          slot.group.position.set(
            pose.worldX + cam.up.x * bob,
            pose.worldY + cam.up.y * bob,
            pose.worldZ + cam.up.z * bob,
          );
          slot.group.quaternion.setFromRotationMatrix(this.scratchBasisMat);
          slot.tailOrbit.rotation.z = pose.pointerAngleRad;

          const desirePulse = wantDesire ? 1 + Math.sin(this.clock * 4.2) * 0.06 : 1;
          const s = (0.78 + 0.22 * slot.fade) * desirePulse;
          slot.group.scale.setScalar(s);
          slot.orbMat.opacity = slot.fade * 0.96;
          slot.orbMat.color.setHex(wantDesire ? 0xfff4c2 : 0xffffff);
          slot.tailMat.opacity = slot.fade * 0.94;
          slot.charmMat.opacity = slot.fade * 0.98;
          slot.group.visible = true;
        }
      } else {
        slot.fade = Math.max(0, slot.fade - dt * 8.0);
        if (slot.fade <= 0.01) {
          slot.group.visible = false;
        } else {
          slot.orbMat.opacity = slot.fade * 0.96;
          slot.tailMat.opacity = slot.fade * 0.94;
          slot.charmMat.opacity = slot.fade * 0.98;
        }
      }
    }
  }

  public dispose(): void {
    const geos = new Set<THREE.BufferGeometry>();
    for (const slot of this.slots.values()) {
      slot.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          geos.add(obj.geometry);
        }
      });
      slot.orbMat.dispose();
      slot.tailMat.dispose();
      slot.charmMat.dispose();
      slot.charmTex.dispose();
      slot.portraitTex.dispose();
      slot.eggTex.dispose();
    }
    for (const geo of geos) geo.dispose();
    this.slots.clear();
    this.root.removeFromParent();
    this.root.clear();
  }
}
