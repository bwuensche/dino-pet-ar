import * as THREE from 'three';
import type { ThoughtBubbleKind } from '../core/petState.ts';

const ATLAS_COLS = 8;
const ATLAS_ROWS = 2;
const CELL_SIZE = 128;

const KIND_INDEX: Record<ThoughtBubbleKind, number> = {
  food_berry: 0,
  food_fish: 1,
  food_fern: 2,
  food_leaves: 14,
  play_ball: 3,
  play_bubbles: 4,
  play_melon: 5,
  play_ring: 15,
  pet_heart: 6,
  sleep_moon: 7,
  curious_sparkle: 8,
  buddy_hi: 9,
  buddy_spar: 10,
  buddy_party: 11,
  trick_star: 12,
  groom_brush: 13,
};

let sharedAtlasTexture: THREE.CanvasTexture | null = null;

function drawCloudBackdrop(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  // Soft warm translucent cloud bubble with subtle golden cream border
  const grad = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.25, r * 0.1, cx, cy, r);
  grad.addColorStop(0, 'rgba(255, 253, 245, 0.96)');
  grad.addColorStop(0.85, 'rgba(244, 249, 252, 0.92)');
  grad.addColorStop(1, 'rgba(218, 236, 244, 0.88)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.stroke();

  // Inner soft gloss crescent
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.24, cy - r * 0.36, r * 0.34, r * 0.14, -0.45, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fill();
  ctx.restore();
}

function drawIcon(ctx: CanvasRenderingContext2D, kind: ThoughtBubbleKind, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  switch (kind) {
    case 'food_berry': {
      // Plump purple-blue prehistoric berry cluster + green leaf
      ctx.fillStyle = '#48b86a';
      ctx.beginPath();
      ctx.ellipse(-6, -24, 14, 7, -0.45, 0, Math.PI * 2);
      ctx.ellipse(9, -22, 12, 6, 0.45, 0, Math.PI * 2);
      ctx.fill();
      const berries = [
        [-11, -2, 13],
        [11, -2, 13],
        [0, 11, 14],
        [0, -9, 12],
      ];
      for (const [bx, by, br] of berries) {
        ctx.fillStyle = '#5a52cc';
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(bx - br * 0.3, by - br * 0.3, br * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'food_fish': {
      // Iridescent silvery-cyan fish
      ctx.fillStyle = '#45b8e6';
      ctx.beginPath();
      ctx.ellipse(-4, 0, 24, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tail fin
      ctx.fillStyle = '#3395c7';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(31, -13);
      ctx.lineTo(28, 0);
      ctx.lineTo(31, 13);
      ctx.closePath();
      ctx.fill();
      // Belly highlight & eye
      ctx.fillStyle = '#dff6ff';
      ctx.beginPath();
      ctx.ellipse(-5, 5, 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b2b38';
      ctx.beginPath();
      ctx.arc(-15, -3, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'food_fern': {
      // Lush emerald curling prehistoric fern frond
      ctx.strokeStyle = '#2d8a4e';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-18, 22);
      ctx.quadraticCurveTo(-4, -2, 16, -20);
      ctx.stroke();
      ctx.fillStyle = '#3fbf67';
      const leaves: Array<[number, number, number, number]> = [
        [-12, 10, 11, -0.9],
        [-2, 14, 11, 0.3],
        [-5, -2, 12, -0.8],
        [7, 4, 12, 0.35],
        [4, -12, 10, -0.75],
        [15, -7, 10, 0.4],
      ];
      for (const [lx, ly, lr, rot] of leaves) {
        ctx.beginPath();
        ctx.ellipse(lx, ly, lr, 5.5, rot, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'food_leaves': {
      // Treetop Leaf-Branch with golden star-fruit buds!
      ctx.strokeStyle = '#7a5230';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-22, 16);
      ctx.quadraticCurveTo(0, 2, 22, -14);
      ctx.stroke();
      ctx.fillStyle = '#3fc76b';
      for (const [lx, ly, rot] of [
        [-10, 4, -0.7],
        [4, 8, 0.5],
        [6, -12, -0.6],
        [18, -4, 0.35],
      ]) {
        ctx.beginPath();
        ctx.ellipse(lx, ly, 12, 6.5, rot, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.arc(-2, -3, 7, 0, Math.PI * 2);
      ctx.arc(13, -15, 6.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_ring': {
      // Glowing pastel Flower Toss Ring!
      ctx.strokeStyle = '#4ad078';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.stroke();
      const colors = ['#ff8ec4', '#7dc4ff', '#ffe46b'];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.fillStyle = colors[i % colors.length];
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 19, Math.sin(a) * 19, 6.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'play_ball': {
      // Glowing lagoon-teal & warm gold fetch ball
      ctx.fillStyle = '#3dc9ba';
      ctx.beginPath();
      ctx.arc(0, 0, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe169';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 17, -0.7, 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 17, 2.4, 4.0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(-8, -9, 5.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_bubbles': {
      // Trio of iridescent pastel soap bubbles
      const specs: Array<[number, number, number, string]> = [
        [-10, 6, 15, '#7ee8fa'],
        [13, -7, 12, '#f5a9f2'],
        [4, 15, 8, '#fff29c'],
      ];
      for (const [bx, by, br, col] of specs) {
        const g = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, 1, bx, by, br);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(0.55, `${col}88`);
        g.addColorStop(1, `${col}ee`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx - br * 0.35, by - br * 0.35, Math.max(2, br * 0.22), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'play_melon': {
      // Striped green Prehistoric Melon
      ctx.fillStyle = '#5ec45e';
      ctx.beginPath();
      ctx.ellipse(0, 2, 23, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#246b33';
      ctx.lineWidth = 4;
      for (const ox of [-10, 0, 10]) {
        ctx.beginPath();
        ctx.ellipse(ox * 0.35, 2, Math.abs(ox) + 4, 18, 0, -1.2, 1.2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#6c4928';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(5, -24, 11, -21);
      ctx.stroke();
      break;
    }
    case 'pet_heart': {
      // Warm coral-pink heart with golden sparkle highlight
      ctx.fillStyle = '#ff6b8b';
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.bezierCurveTo(-28, 4, -26, -22, -10, -22);
      ctx.bezierCurveTo(-2, -22, 0, -13, 0, -11);
      ctx.bezierCurveTo(0, -13, 2, -22, 10, -22);
      ctx.bezierCurveTo(26, -22, 28, 4, 0, 22);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(-10, -10, 5.5, 3.2, -0.55, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'sleep_moon': {
      // Cozy golden crescent moon + tiny star
      ctx.fillStyle = '#f5c042';
      ctx.beginPath();
      ctx.arc(-2, 2, 21, 0.35, Math.PI * 1.75, false);
      ctx.arc(8, -4, 17, Math.PI * 1.55, 0.55, true);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffdf78';
      ctx.beginPath();
      ctx.arc(16, -12, 4.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'curious_sparkle': {
      // Warm 4-point golden firefly star + twin glints
      ctx.fillStyle = '#ffcb3d';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 24 : 8.5;
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff5b8';
      ctx.beginPath();
      ctx.arc(18, -16, 4.5, 0, Math.PI * 2);
      ctx.arc(-18, 15, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'buddy_hi': {
      // Friendly twin dino pawprints / Playdate badge!
      const drawPaw = (px: number, py: number, col: string, rot: number): void => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 6, 10, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        for (const [tx, ty] of [
          [-9, -5],
          [0, -9],
          [9, -5],
        ]) {
          ctx.beginPath();
          ctx.arc(tx, ty, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      };
      drawPaw(-11, 4, '#3ab5a7', -0.22);
      drawPaw(12, -4, '#d96b43', 0.22);
      break;
    }
    case 'buddy_spar': {
      // Playful golden boop burst / friendly play-spar star!
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const r = i % 2 === 0 ? 27 : 13;
        const a = (i * Math.PI) / 6 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe66d';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 15 : 7;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'buddy_party': {
      // Cheerful sparkle-heart / Playdate Picnic & Group Pose icon!
      ctx.fillStyle = '#ff6b8b';
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.bezierCurveTo(-24, 4, -24, -18, -10, -18);
      ctx.bezierCurveTo(-2, -18, 0, -9, 0, -9);
      ctx.bezierCurveTo(0, -9, 2, -18, 10, -18);
      ctx.bezierCurveTo(24, -18, 24, 4, 0, 18);
      ctx.fill();
      // Golden celebration star sparkles around heart
      ctx.fillStyle = '#ffd447';
      for (const [sx, sy, sr] of [
        [-20, -16, 5],
        [20, -15, 5],
        [0, -25, 4],
      ]) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'trick_star': {
      // Bright golden 5-point Trick Star with rosy sparkle dots!
      ctx.fillStyle = '#ffbe2e';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 25 : 11;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff5b8';
      ctx.beginPath();
      ctx.arc(-5, -6, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'groom_brush': {
      // Cozy teal & honey feather/grooming brush with soft shine!
      ctx.rotate(-0.55);
      ctx.fillStyle = '#d98a4e';
      ctx.beginPath();
      ctx.roundRect(-5, 2, 10, 22, 5);
      ctx.fill();
      ctx.fillStyle = '#43bfa8';
      ctx.beginPath();
      ctx.ellipse(0, -10, 14, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe58f';
      for (const [bx, by] of [
        [-6, -15],
        [0, -18],
        [6, -15],
        [-5, -7],
        [5, -7],
      ]) {
        ctx.beginPath();
        ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
}

function getSharedAtlasTexture(): THREE.CanvasTexture | null {
  if (sharedAtlasTexture) return sharedAtlasTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * CELL_SIZE;
  canvas.height = ATLAS_ROWS * CELL_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  (Object.keys(KIND_INDEX) as ThoughtBubbleKind[]).forEach((kind) => {
    const idx = KIND_INDEX[kind];
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    const cx = col * CELL_SIZE + CELL_SIZE * 0.5;
    const cy = row * CELL_SIZE + CELL_SIZE * 0.5;
    drawCloudBackdrop(ctx, cx, cy, CELL_SIZE * 0.42);
    drawIcon(ctx, kind, cx, cy);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedAtlasTexture = tex;
  return tex;
}

/**
 * Lightweight, zero-GC-per-frame diegetic 3D Thought Bubble floating above a dino's head.
 * Uses one shared pre-baked 10-icon CanvasTexture atlas so Quest 3 stereo stays locked at 72–90 FPS
 * while giving even 4-year-old pre-readers instant emotional readability!
 */
export class ThoughtBubble3D {
  public readonly root = new THREE.Group();
  private readonly sprite: THREE.Sprite;
  private readonly spriteMat: THREE.SpriteMaterial;
  private readonly spriteTex: THREE.Texture | null;
  private readonly dotLower: THREE.Mesh;
  private readonly dotUpper: THREE.Mesh;
  private readonly dotMat: THREE.MeshBasicMaterial;
  private currentKind: ThoughtBubbleKind | null = null;
  private visibleAmount = 0;
  private popBurstTimer = 0;
  private clock = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = 'dino_thought_bubble_3d';
    this.root.visible = false;

    const baseAtlas = getSharedAtlasTexture();
    // Clone texture handle (shares underlying GPU canvas!) so each dino can show its own UV cell independently
    this.spriteTex = baseAtlas ? baseAtlas.clone() : null;
    if (this.spriteTex) {
      this.spriteTex.repeat.set(1 / ATLAS_COLS, 1 / ATLAS_ROWS);
      this.spriteTex.needsUpdate = true;
    }

    this.spriteMat = new THREE.SpriteMaterial({
      map: this.spriteTex,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    this.sprite = new THREE.Sprite(this.spriteMat);
    this.sprite.position.set(0, 0.135, 0);
    this.sprite.scale.set(0.145, 0.145, 1);
    this.sprite.renderOrder = 2;
    this.root.add(this.sprite);

    const dotGeo = new THREE.SphereGeometry(0.011, 8, 6);
    this.dotMat = new THREE.MeshBasicMaterial({
      color: 0xfffcf2,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    this.dotLower = new THREE.Mesh(dotGeo, this.dotMat);
    this.dotLower.position.set(-0.014, 0.025, 0);
    this.dotLower.scale.setScalar(0.72);
    this.dotLower.renderOrder = 2;

    this.dotUpper = new THREE.Mesh(dotGeo, this.dotMat);
    this.dotUpper.position.set(0.008, 0.062, 0);
    this.dotUpper.scale.setScalar(1.0);
    this.dotUpper.renderOrder = 2;

    this.root.add(this.dotLower, this.dotUpper);
    scene.add(this.root);
  }

  public triggerFulfilledPop(): void {
    this.popBurstTimer = 0.28;
  }

  public setKind(kind: ThoughtBubbleKind | null): void {
    if (kind === this.currentKind) return;
    this.currentKind = kind;
    if (kind && this.spriteTex) {
      const idx = KIND_INDEX[kind] ?? 0;
      const col = idx % ATLAS_COLS;
      const row = Math.floor(idx / ATLAS_COLS);
      // CanvasTexture flips Y by default, so row 0 sits at top (v = 1 - (row+1)/rows)
      this.spriteTex.offset.set(col / ATLAS_COLS, 1 - (row + 1) / ATLAS_ROWS);
    }
  }

  public update(
    dt: number,
    headWorldPos: THREE.Vector3,
    dinoScale: number,
    kind: ThoughtBubbleKind | null,
    isGolden = false,
  ): void {
    this.clock += dt;
    this.setKind(kind);

    if (this.popBurstTimer > 0) {
      this.popBurstTimer = Math.max(0, this.popBurstTimer - dt);
    }

    const target = kind !== null ? 1 : 0;
    const rate = target > this.visibleAmount ? 12 : 9;
    this.visibleAmount += (target - this.visibleAmount) * (1 - Math.exp(-dt * rate));

    if (this.visibleAmount < 0.02 && this.popBurstTimer <= 0) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    const bob = Math.sin(this.clock * (isGolden ? 4.0 : 3.1)) * (isGolden ? 0.015 : 0.012);
    this.root.position.set(
      headWorldPos.x,
      headWorldPos.y + 0.14 * Math.max(0.85, dinoScale) + bob,
      headWorldPos.z,
    );

    let s = this.visibleAmount;
    let alpha = this.visibleAmount;
    if (this.popBurstTimer > 0) {
      const u = 1 - this.popBurstTimer / 0.28;
      s = 1 + u * 0.45;
      alpha = Math.max(0, 1 - u);
    } else if (target === 1 && this.visibleAmount < 0.98) {
      // Gentle elastic overshoot on appear
      s = this.visibleAmount * (1 + Math.sin(this.visibleAmount * Math.PI) * 0.12);
    } else if (isGolden) {
      // Warm living shimmer pulse for Expressive Desire Bubbles & Guided Milestone Invitations!
      s *= 1.05 + Math.sin(this.clock * 4.6) * 0.05;
    }

    const clampedScale = Math.max(0.01, s * Math.max(0.85, Math.min(1.2, dinoScale)));
    this.root.scale.setScalar(clampedScale);
    this.spriteMat.color.setHex(isGolden ? 0xfff2c2 : 0xffffff);
    this.dotMat.color.setHex(isGolden ? 0xffe07a : 0xfffcf2);
    this.spriteMat.opacity = Math.min(0.96, alpha * 0.96);
    this.dotMat.opacity = Math.min(0.88, alpha * 0.88);
  }

  public dispose(): void {
    this.root.parent?.remove(this.root);
    this.spriteMat.dispose();
    this.dotMat.dispose();
    this.dotLower.geometry.dispose();
    this.spriteTex?.dispose();
  }
}
