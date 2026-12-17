import * as THREE from 'three';
import type { ThoughtBubbleKind, ThoughtBubbleSource } from '../../core/domain/petState.ts';

const ATLAS_COLS = 8;
const ATLAS_ROWS = 4;
const CELL_SIZE = 128;

const KIND_INDEX: Record<ThoughtBubbleKind, number> = {
  food_berry: 0,
  food_fish: 1,
  food_fern: 2,
  play_ball: 3,
  play_bubbles: 4,
  play_melon: 5,
  pet_heart: 6,
  sleep_moon: 7,
  curious_sparkle: 8,
  buddy_hi: 9,
  buddy_spar: 10,
  buddy_party: 11,
  trick_star: 12,
  groom_brush: 13,
  food_leaves: 14,
  play_ring: 15,
  full_tummy: 16,
  confused_blocked: 17,
  play_firefly: 18,
  play_hide_seek: 19,
  play_sky_hoops: 20,
  play_hand_perch: 21,
  music_note: 22,
  wearable_hat: 23,
  play_snowball: 24,
  buddy_pass: 25,
  buddy_band: 26,
  play_tug_rope: 27,
  play_toy_basket: 28,
};

let sharedAtlasTexture: THREE.CanvasTexture | null = null;
let sharedGoldenHaloTexture: THREE.CanvasTexture | null = null;

function getSharedGoldenHaloTexture(): THREE.CanvasTexture | null {
  if (sharedGoldenHaloTexture) return sharedGoldenHaloTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const cx = 80;
  const cy = 80;

  // Warm radial golden sunshine glow behind Expressive Desire & Guided Milestone bubbles!
  const glow = ctx.createRadialGradient(cx, cy, 46, cx, cy, 78);
  glow.addColorStop(0.0, 'rgba(255, 222, 89, 0.0)');
  glow.addColorStop(0.62, 'rgba(255, 214, 70, 0.42)');
  glow.addColorStop(0.78, 'rgba(255, 198, 45, 0.85)');
  glow.addColorStop(0.88, 'rgba(255, 240, 150, 0.5)');
  glow.addColorStop(1.0, 'rgba(255, 214, 70, 0.0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fill();

  // Crisp double golden border ring
  ctx.strokeStyle = 'rgba(255, 216, 77, 0.96)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.stroke();

  // 4 little golden sparkle stars around the halo rim
  const drawMiniStar = (sx: number, sy: number, r: number) => {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = '#fff5b8';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 === 0 ? r : r * 0.38;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawMiniStar(cx + 50, cy - 42, 11);
  drawMiniStar(cx - 52, cy - 34, 9);
  drawMiniStar(cx + 48, cy + 44, 8);
  drawMiniStar(cx - 46, cy + 46, 9);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGoldenHaloTexture = tex;
  return tex;
}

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
    case 'play_toy_basket': {
      // Woven wicker toy basket with sunny duck & pink balloon peeking out!
      const el = (x: number, y: number, rx: number, ry: number, rot: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
      };
      ctx.strokeStyle = '#d9a441';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(14, -14);
      ctx.lineTo(10, 0);
      ctx.stroke();
      el(15, -21, 9.5, 11.5, 0.16, '#ff7896');
      el(15, -21, 3.2, 3.2, 0, '#ffe57f');
      el(-11, -13, 10.5, 10.5, 0, '#ffd43b');
      el(-20, -11, 5.2, 3.1, -0.1, '#ff7f32');
      el(-14, -15, 2.2, 2.2, 0, '#1e1916');
      ctx.fillStyle = '#c99357';
      ctx.strokeStyle = '#784d22';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-24, -4);
      ctx.lineTo(24, -4);
      ctx.lineTo(18, 22);
      ctx.quadraticCurveTo(0, 27, -18, 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#34bfb3';
      ctx.fillRect(-20, 7, 40, 4.5);
      ctx.fillStyle = '#a36e38';
      ctx.beginPath();
      ctx.roundRect(-26, -8, 52, 8, 4);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'play_tug_rope': {
      // Braided coral-hemp-teal Tug-of-War Rope with chunky end knots & leaf tassels!
      ctx.save();
      ctx.rotate(-0.24);
      // Leaf tassels flaring off left & right knots
      ctx.fillStyle = '#3ec265';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(sx * 24, -6, 6.5, 3.2, sx * -0.45, 0, Math.PI * 2);
        ctx.ellipse(sx * 25, 4, 6.5, 3.2, sx * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      // Braided wavy rope cord
      ctx.lineCap = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#e6b56a';
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.bezierCurveTo(-6, -6, 6, 6, 15, 0);
      ctx.stroke();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#eb654b';
      ctx.beginPath();
      ctx.moveTo(-14, 1);
      ctx.bezierCurveTo(-5, 6, 5, -6, 14, -1);
      ctx.stroke();
      ctx.strokeStyle = '#42beb0';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-13, -2);
      ctx.bezierCurveTo(-3, -5, 3, 5, 13, 2);
      ctx.stroke();
      // Left & right chunky knots + gold twine collars
      for (const sx of [-1, 1]) {
        ctx.fillStyle = '#f5c84b';
        ctx.fillRect(sx * 13 - 2.2, -6.5, 4.4, 13);
        ctx.fillStyle = '#eb654b';
        ctx.beginPath();
        ctx.arc(sx * 18.5, 0, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e6b56a';
        ctx.beginPath();
        ctx.arc(sx * 18.5, -1.5, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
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
    case 'full_tummy': {
      // Cozy smiling full-tummy face with rosy cheeks & happy crescent eyes!
      ctx.fillStyle = '#ffe5b8';
      ctx.strokeStyle = '#e09a43';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 2, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 122, 148, 0.62)';
      ctx.beginPath();
      ctx.ellipse(-15, 7, 6.5, 4.5, 0, 0, Math.PI * 2);
      ctx.ellipse(15, 7, 6.5, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6c3e18';
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-10, -2, 5.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, -2, 5.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 7, 8, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = '#ff728a';
      ctx.beginPath();
      ctx.arc(4, 15, 3.8, 0, Math.PI);
      ctx.fill();
      break;
    }
    case 'confused_blocked': {
      // Friendly chunky sky-amber "?" question mark (instant "I can't reach that!" tell)
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -10, 13, Math.PI * 1.05, Math.PI * 2.2);
      ctx.quadraticCurveTo(8, 2, 0, 8);
      ctx.lineTo(0, 12);
      ctx.stroke();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.arc(0, 24, 5.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(-1.2, 22.8, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_firefly': {
      // Glowing golden firefly with delicate pale-cyan wings!
      ctx.fillStyle = 'rgba(165, 243, 252, 0.85)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-15, -6, 13, 7, -0.45, 0, Math.PI * 2);
      ctx.ellipse(15, -6, 13, 7, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const glow = ctx.createRadialGradient(0, 10, 2, 0, 10, 20);
      glow.addColorStop(0, '#fffbeb');
      glow.addColorStop(0.55, '#facc15');
      glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 10, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(0, -10, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.ellipse(0, 7, 8, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_hide_seek': {
      // Cute wooden coffee-table arch with bright curious peeking eyes underneath!
      ctx.fillStyle = '#b46936';
      ctx.strokeStyle = '#783f18';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-27, -18, 54, 11, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-23, -7, 6, 26);
      ctx.fillRect(17, -7, 6, 26);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-8, 8, 7, 0, Math.PI * 2);
      ctx.arc(8, 8, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-7, 8, 3.3, 0, Math.PI * 2);
      ctx.arc(9, 8, 3.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_sky_hoops': {
      // Glowing golden-cyan aerial Sky Hoop with little wings!
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.ellipse(0, 2, 20, 22, 0.12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 2, 20, 22, 0.12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(-25, -4, 9, 5, -0.35, 0, Math.PI * 2);
      ctx.ellipse(25, -4, 9, 5, 0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'play_hand_perch': {
      // Friendly golden open palm inviting Mini Pterodactyl to land!
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-14, 0, 28, 22, 10);
      ctx.fill();
      ctx.stroke();
      const fingers = [
        [-12, -16, 6, 19],
        [-4, -22, 6, 24],
        [4, -20, 6, 22],
        [11, -13, 5.5, 16],
      ];
      for (const [fx, fy, fw, fh] of fingers) {
        ctx.beginPath();
        ctx.roundRect(fx, fy, fw, fh, 3);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'music_note': {
      // Bright beamed turquoise-violet musical eighth notes (Sing-Along / Xylophone!)
      ctx.fillStyle = '#8b5cf6';
      ctx.strokeStyle = '#4c1d95';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(-12, 16, 9, 6.5, -0.3, 0, Math.PI * 2);
      ctx.ellipse(12, 11, 9, 6.5, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-5, -18, 5, 32);
      ctx.fillRect(18, -22, 5, 31);
      ctx.beginPath();
      ctx.moveTo(-5, -18);
      ctx.lineTo(23, -24);
      ctx.lineTo(23, -15);
      ctx.lineTo(-5, -9);
      ctx.closePath();
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'wearable_hat': {
      // Charming mini explorer/party hat for Dress-Up cravings!
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 12, 28, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-18, 10);
      ctx.quadraticCurveTo(-15, -18, 0, -20);
      ctx.quadraticCurveTo(15, -18, 18, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(-16, 2, 32, 6);
      break;
    }
    case 'play_snowball': {
      // Sparkly frosty winter snowball!
      const snowGrad = ctx.createRadialGradient(-8, -8, 3, 0, 0, 24);
      snowGrad.addColorStop(0, '#ffffff');
      snowGrad.addColorStop(0.7, '#dbeafe');
      snowGrad.addColorStop(1, '#7dd3fc');
      ctx.fillStyle = snowGrad;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(0, 2, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-8, -6, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'buddy_pass': {
      // Turquoise-gold Fetch Ball with curved golden pass arrow!
      ctx.fillStyle = '#38bfb0';
      ctx.strokeStyle = '#156962';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(-7, 6, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffe169';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(-20, 6);
      ctx.lineTo(6, 6);
      ctx.stroke();
      // Pass arc + arrowhead
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(4, 2, 22, -Math.PI * 0.78, -Math.PI * 0.14);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(26, -5);
      ctx.lineTo(15, -14);
      ctx.lineTo(14, -2);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'buddy_band': {
      // Prehistoric Wooden Dino Tambourine with golden jingles & glowing musical note!
      ctx.fillStyle = '#b97b42';
      ctx.strokeStyle = '#6e4424';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-3, 5, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f5e8ce';
      ctx.beginPath();
      ctx.arc(-3, 5, 14, 0, Math.PI * 2);
      ctx.fill();
      // Amber dino paw dot in center
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(-3, 7, 5, 0, Math.PI * 2);
      ctx.fill();
      // 4 shiny golden jingle zills around rim
      ctx.fillStyle = '#ffe169';
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(-3 + Math.cos(a) * 19, 5 + Math.sin(a) * 19, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bright musical eighth-note floating upper-right
      ctx.fillStyle = '#8b5cf6';
      ctx.beginPath();
      ctx.ellipse(15, -8, 6.5, 4.5, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8b5cf6';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(20, -9);
      ctx.lineTo(20, -25);
      ctx.lineTo(29, -20);
      ctx.stroke();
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
 * Uses one shared pre-baked 25-icon CanvasTexture atlas + golden Desire/Milestone halo
 * so Quest 3 stereo stays locked at 72–90 FPS while giving pre-readers instant readability!
 */
export class ThoughtBubble3D {
  public readonly root = new THREE.Group();
  private readonly sprite: THREE.Sprite;
  private readonly spriteMat: THREE.SpriteMaterial;
  private readonly spriteTex: THREE.Texture | null;
  private readonly haloSprite: THREE.Sprite;
  private readonly haloMat: THREE.SpriteMaterial;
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

    const sharedMatOpts = { transparent: true, opacity: 0, depthTest: true, depthWrite: false };
    this.haloMat = new THREE.SpriteMaterial({ map: getSharedGoldenHaloTexture(), ...sharedMatOpts });
    this.haloSprite = new THREE.Sprite(this.haloMat);
    this.haloSprite.position.set(0, 0.135, -0.002);
    this.haloSprite.scale.set(0.195, 0.195, 1);
    this.haloSprite.renderOrder = 1;
    this.haloSprite.visible = false;
    this.root.add(this.haloSprite);

    this.spriteMat = new THREE.SpriteMaterial({ map: this.spriteTex, ...sharedMatOpts });
    this.sprite = new THREE.Sprite(this.spriteMat);
    this.sprite.position.set(0, 0.135, 0);
    this.sprite.scale.set(0.15, 0.15, 1);
    this.sprite.renderOrder = 2;
    this.root.add(this.sprite);

    const dotGeo = new THREE.SphereGeometry(0.011, 8, 6);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xfffcf2, ...sharedMatOpts });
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
    headClearanceMeters?: number,
    source: ThoughtBubbleSource | null = null,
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
      this.haloSprite.visible = false;
      return;
    }

    this.root.visible = true;
    const bob = Math.sin(this.clock * (isGolden ? 3.8 : 3.0)) * (isGolden ? 0.016 : 0.012);
    const clearance = headClearanceMeters ?? 0.14 * Math.max(0.85, dinoScale);
    this.root.position.set(headWorldPos.x, headWorldPos.y + clearance + bob, headWorldPos.z);

    let s = this.visibleAmount;
    let alpha = this.visibleAmount;
    if (this.popBurstTimer > 0) {
      const u = 1 - this.popBurstTimer / 0.28;
      s = 1 + u * 0.45;
      alpha = Math.max(0, 1 - u);
    } else if (target === 1 && this.visibleAmount < 0.98) {
      // Gentle elastic overshoot on appear
      s = this.visibleAmount * (1 + Math.sin(this.visibleAmount * Math.PI) * 0.14);
    } else if (isGolden) {
      // Warm living shimmer pulse (<= 0.7 Hz, comfortably outside 3-60 Hz flicker range)
      s *= 1.08 + Math.sin(this.clock * 4.0) * 0.06;
    }

    const clampedScale = Math.max(0.01, s * Math.max(0.85, Math.min(1.22, dinoScale)));
    this.root.scale.setScalar(clampedScale);

    if (isGolden) {
      this.spriteMat.color.setHex(0xfff7d6);
      this.dotMat.color.setHex(0xffd84d);
      this.haloSprite.visible = true;
      this.haloMat.opacity = Math.min(0.95, alpha * (0.78 + Math.sin(this.clock * 3.8) * 0.16));
      this.haloMat.rotation = this.clock * 0.45;
      const haloScale = 0.205 + Math.sin(this.clock * 4.0) * 0.014;
      this.haloSprite.scale.set(haloScale, haloScale, 1);
    } else {
      this.haloSprite.visible = false;
      const sprHex =
        source === 'buddy'
          ? 0xe8fffb
          : source === 'full_tummy'
            ? 0xfff1f2
            : source === 'confused'
              ? 0xfffbeb
              : 0xffffff;
      const dotHex =
        source === 'buddy'
          ? 0x9beee2
          : source === 'full_tummy'
            ? 0xfda4af
            : source === 'confused'
              ? 0xfcd34d
              : 0xfffcf2;
      this.spriteMat.color.setHex(sprHex);
      this.dotMat.color.setHex(dotHex);
    }

    this.spriteMat.opacity = Math.min(0.97, alpha * 0.97);
    this.dotMat.opacity = Math.min(0.88, alpha * 0.88);
  }

  public dispose(): void {
    this.root.parent?.remove(this.root);
    this.spriteMat.dispose();
    this.haloMat.dispose();
    this.dotMat.dispose();
    this.dotLower.geometry.dispose();
    this.spriteTex?.dispose();
  }
}
