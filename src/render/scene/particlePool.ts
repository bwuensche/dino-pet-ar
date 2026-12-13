import * as THREE from 'three';
import type { TreatType } from '../../core/domain/gimmickTypes.ts';

type ParticleStyle = 'sparkle' | 'heart' | 'smoke' | 'note' | 'zzz' | 'question';

interface ParticleSlot {
  active: boolean;
  style: ParticleStyle;
  age: number;
  life: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  size: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 144;

function createGlyphTexture(glyph: 'note' | 'zzz' | 'question'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 96, 96);
  ctx.save();
  ctx.translate(48, 48);
  if (glyph === 'note') {
    // Crisp white eighth-note silhouette tinted per-instance via instanceColor!
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(20, 26, 40, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(-8, 18, 14, 10.5, -0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(1, -24, 7.5, 40);
    ctx.beginPath();
    ctx.moveTo(4, -24);
    ctx.quadraticCurveTo(26, -18, 22, 0);
    ctx.quadraticCurveTo(16, -9, 4, -12);
    ctx.closePath();
    ctx.fill();
  } else if (glyph === 'zzz') {
    // Crisp bold rounded "Z" letter for unmistakable sleepy puffs!
    ctx.strokeStyle = 'rgba(22, 32, 68, 0.35)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-20, -20);
    ctx.lineTo(20, -20);
    ctx.lineTo(-20, 20);
    ctx.lineTo(20, 20);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9.5;
    ctx.stroke();
  } else {
    // Friendly rounded "?" for unreachable/confused moments!
    ctx.strokeStyle = 'rgba(54, 34, 8, 0.35)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -11, 15, Math.PI * 1.05, Math.PI * 2.2);
    ctx.quadraticCurveTo(10, 4, 0, 10);
    ctx.lineTo(0, 14);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 29, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createHeartGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.022);
  shape.bezierCurveTo(-0.026, -0.002, -0.028, 0.022, -0.012, 0.025);
  shape.bezierCurveTo(-0.004, 0.026, 0, 0.018, 0, 0.014);
  shape.bezierCurveTo(0, 0.018, 0.004, 0.026, 0.012, 0.025);
  shape.bezierCurveTo(0.028, 0.022, 0.026, -0.002, 0, -0.022);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.0025,
    bevelThickness: 0.0025,
  });
  geo.center();
  return geo;
}

/**
 * Zero-per-frame-allocation InstancedMesh particle pool with distinct kid-legible silhouettes:
 * - Octahedron sparkles (Bond / Magic)
 * - True 3D sculpted Hearts (Petting / Golden Bond Stamps)
 * - Crisp Musical Eighth-Notes ♪ (Happy Satiation / Sing-Along / Xylophone)
 * - Crisp Sleep "Z" letters (Napping)
 * - Crisp "?" Question Marks (Unreachable / Confused)
 * - Soft smoke/dust/snow puffs
 */
export class ParticlePool {
  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly heartMesh: THREE.InstancedMesh;
  private readonly noteMesh: THREE.InstancedMesh;
  private readonly zzzMesh: THREE.InstancedMesh;
  private readonly questionMesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    const sparkleGeo = new THREE.OctahedronGeometry(0.016, 0);
    const sparkleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    this.sparkleMesh = new THREE.InstancedMesh(sparkleGeo, sparkleMat, MAX_PARTICLES);
    this.sparkleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkleMesh.frustumCulled = false;

    const puffGeo = new THREE.IcosahedronGeometry(0.022, 1);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.84,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PARTICLES);
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffMesh.frustumCulled = false;

    const heartGeo = createHeartGeometry();
    const heartMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
    });
    this.heartMesh = new THREE.InstancedMesh(heartGeo, heartMat, MAX_PARTICLES);
    this.heartMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.heartMesh.frustumCulled = false;

    const glyphGeo = new THREE.PlaneGeometry(0.056, 0.056);
    const makeGlyphMesh = (glyph: 'note' | 'zzz' | 'question') => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: createGlyphTexture(glyph),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(glyphGeo, mat, MAX_PARTICLES);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      return mesh;
    };
    this.noteMesh = makeGlyphMesh('note');
    this.zzzMesh = makeGlyphMesh('zzz');
    this.questionMesh = makeGlyphMesh('question');

    const allMeshes = [
      this.sparkleMesh,
      this.puffMesh,
      this.heartMesh,
      this.noteMesh,
      this.zzzMesh,
      this.questionMesh,
    ];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const color = new THREE.Color(0xffe37d);
      this.slots.push({
        active: false,
        style: 'sparkle',
        age: 0,
        life: 1,
        px: 0,
        py: -10,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 1.8,
        size: 1,
        color,
      });
      for (const mesh of allMeshes) {
        mesh.setMatrixAt(i, this.zeroMatrix);
        mesh.setColorAt(i, color);
      }
    }
    for (const mesh of allMeshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.visible = false;
      scene.add(mesh);
    }
  }

  private getMeshForStyle(style: ParticleStyle): THREE.InstancedMesh {
    switch (style) {
      case 'sparkle':
        return this.sparkleMesh;
      case 'heart':
        return this.heartMesh;
      case 'note':
        return this.noteMesh;
      case 'zzz':
        return this.zzzMesh;
      case 'question':
        return this.questionMesh;
      case 'smoke':
        return this.puffMesh;
    }
  }

  private allocSlot(): { index: number; slot: ParticleSlot } {
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const slot = this.slots[index];
    if (slot.active) {
      // Clear previous mesh instance cleanly when wrapping ring buffer
      const prevMesh = this.getMeshForStyle(slot.style);
      prevMesh.setMatrixAt(index, this.zeroMatrix);
      prevMesh.instanceMatrix.needsUpdate = true;
    }
    return { index, slot };
  }

  public burstSparkles(
    origin: THREE.Vector3,
    hexColors: number[] = [0xffe37d, 0x62d9cb, 0xfdf8d4],
    count = 14,
  ): void {
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.25 + Math.random() * 0.65;
      slot.active = true;
      slot.style = 'sparkle';
      slot.age = 0;
      slot.life = 0.55 + Math.random() * 0.45;
      slot.px = origin.x + (Math.random() - 0.5) * 0.08;
      slot.py = origin.y + Math.random() * 0.08;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.08;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 0.55 + Math.random() * 0.85;
      slot.vz = Math.sin(angle) * speed;
      slot.gravity = 1.8;
      slot.size = 0.65 + Math.random() * 0.85;
      slot.color.setHex(hexColors[i % hexColors.length]);
      this.sparkleMesh.setColorAt(index, slot.color);
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
  }

  /**
   * Treat-specific directional bite crumbs, berry juice droplets, spicy embers, or leafy confetti
   * bursting right from `socket_mouth` on every phased bite!
   */
  public burstFoodCrumbs(
    origin: THREE.Vector3,
    treat: TreatType,
    forwardDir?: THREE.Vector3,
    count = 9,
  ): void {
    const palette =
      treat === 'berry'
        ? [0xe83462, 0xff8fb0, 0xffd1e0]
        : treat === 'biscuit'
          ? [0xe3aa56, 0xf7da9c, 0xc88736]
          : treat === 'pepper'
            ? [0xff4818, 0xff9a36, 0xffe258]
            : treat === 'fish'
              ? [0x7bc2e6, 0xdbf5ff, 0xff9680]
              : [0x3ec265, 0x8ce06c, 0x2b8a42];
    const gravity =
      treat === 'biscuit'
        ? 3.6
        : treat === 'berry' || treat === 'fish'
          ? 3.1
          : treat === 'pepper'
            ? 1.5
            : 1.45;
    const fx = forwardDir ? forwardDir.x : 0;
    const fz = forwardDir ? forwardDir.z : 1;

    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const spread = (Math.random() - 0.5) * 1.9;
      const cosS = Math.cos(spread);
      const sinS = Math.sin(spread);
      const dirX = fx * cosS - fz * sinS;
      const dirZ = fx * sinS + fz * cosS;
      const speed = 0.24 + Math.random() * 0.48;
      slot.active = true;
      slot.style = 'sparkle';
      slot.age = 0;
      slot.life =
        treat === 'fern' || treat === 'leaf_branch'
          ? 0.58 + Math.random() * 0.34
          : 0.42 + Math.random() * 0.26;
      slot.px = origin.x + (Math.random() - 0.5) * 0.035;
      slot.py = origin.y + (Math.random() - 0.5) * 0.03;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.035;
      slot.vx = dirX * speed + (Math.random() - 0.5) * 0.16;
      slot.vy = 0.34 + Math.random() * 0.52;
      slot.vz = dirZ * speed + (Math.random() - 0.5) * 0.16;
      slot.gravity = gravity;
      slot.size = (treat === 'biscuit' ? 0.58 : 0.72) + Math.random() * 0.45;
      slot.color.setHex(palette[i % palette.length]);
      this.sparkleMesh.setColorAt(index, slot.color);
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
  }

  public burstHearts(origin: THREE.Vector3, count = 6): void {
    this.burstHeartPalette(origin, count, [0xff6b8b, 0xff8fa3, 0xffb3c1, 0xffe066]);
  }

  public burstGoldenHearts(origin: THREE.Vector3, count = 8): void {
    this.burstHeartPalette(origin, count, [0xffd84d, 0xffbe3b, 0xfff0a6, 0x62d9cb]);
  }

  /**
   * Diegetic "Happy & Content" musical eighth-note (♪) puffs — unmistakably distinct from
   * rosy-gold Hearts and blue Sleep Zzz letters!
   */
  public burstMusicalNotes(origin: THREE.Vector3, count = 5, vibrant = false): void {
    const palette = vibrant
      ? [0xf472b6, 0xfbbf24, 0x38bdf8, 0xa78bfa, 0x4ade80]
      : [0xc4b5fd, 0x93c5fd, 0xa7f3d0, 0xd8b4fe];
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
      slot.active = true;
      slot.style = 'note';
      slot.age = -i * 0.09;
      slot.life = 1.15 + Math.random() * 0.35;
      slot.px = origin.x + Math.cos(angle) * 0.08;
      slot.py = origin.y + 0.05;
      slot.pz = origin.z + Math.sin(angle) * 0.08;
      slot.vx = Math.cos(angle) * 0.09;
      slot.vy = 0.25 + Math.random() * 0.14;
      slot.vz = Math.sin(angle) * 0.09;
      slot.gravity = -0.05;
      slot.size = (vibrant ? 0.92 : 0.78) + Math.random() * 0.22;
      slot.color.setHex(palette[i % palette.length]);
      this.noteMesh.setColorAt(index, slot.color);
    }
    if (this.noteMesh.instanceColor) this.noteMesh.instanceColor.needsUpdate = true;
  }

  /** Friendly sky-amber "?" puff when a toy is unreachable behind furniture! */
  public burstQuestionMarks(origin: THREE.Vector3, count = 2): void {
    const palette = [0xfbbf24, 0xfde68a];
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      slot.active = true;
      slot.style = 'question';
      slot.age = -i * 0.14;
      slot.life = 1.15;
      slot.px = origin.x + (i === 0 ? -0.05 : 0.06);
      slot.py = origin.y + 0.07;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.04;
      slot.vx = i === 0 ? -0.03 : 0.03;
      slot.vy = 0.22;
      slot.vz = 0;
      slot.gravity = -0.02;
      slot.size = 0.92 - i * 0.14;
      slot.color.setHex(palette[i % palette.length]);
      this.questionMesh.setColorAt(index, slot.color);
    }
    if (this.questionMesh.instanceColor) this.questionMesh.instanceColor.needsUpdate = true;
  }

  /** Soft earthy dust/leaf puffs for hops & under-table rustling (de-duplicates gold sparkles!). */
  public burstDustPuffs(origin: THREE.Vector3, count = 6, colorHex = 0xe7dec8): void {
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 0.16 + Math.random() * 0.22;
      slot.active = true;
      slot.style = 'smoke';
      slot.age = 0;
      slot.life = 0.48 + Math.random() * 0.24;
      slot.px = origin.x + Math.cos(angle) * 0.06;
      slot.py = origin.y + 0.02;
      slot.pz = origin.z + Math.sin(angle) * 0.06;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 0.12 + Math.random() * 0.14;
      slot.vz = Math.sin(angle) * speed;
      slot.gravity = 0.15;
      slot.size = 0.52 + Math.random() * 0.32;
      slot.color.setHex(colorHex);
      this.puffMesh.setColorAt(index, slot.color);
    }
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  /** Soft rainbow-starlight trail motes for Lv 8 Forever Legend sprints, hops & flight dives! */
  public emitStarlightTrailMote(origin: { x: number; y: number; z: number }): void {
    const palette = [0xfde047, 0x67e8f9, 0xc084fc, 0xf472b6, 0x5eead4];
    const { index, slot } = this.allocSlot();
    slot.active = true;
    slot.style = 'sparkle';
    slot.age = 0;
    slot.life = 0.52 + Math.random() * 0.28;
    slot.px = origin.x + (Math.random() - 0.5) * 0.07;
    slot.py = origin.y + 0.04 + Math.random() * 0.08;
    slot.pz = origin.z + (Math.random() - 0.5) * 0.07;
    slot.vx = (Math.random() - 0.5) * 0.16;
    slot.vy = 0.18 + Math.random() * 0.22;
    slot.vz = (Math.random() - 0.5) * 0.16;
    slot.gravity = 0.35;
    slot.size = 0.55 + Math.random() * 0.45;
    slot.color.setHex(palette[Math.floor(Math.random() * palette.length)]);
    this.sparkleMesh.setColorAt(index, slot.color);
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
  }

  /**
   * Launches rosy-gold Heart Sparks along a physical 3D parabolic arc from the dinosaur
   * straight into the Cozy Floor Nest's Golden Stamp Medallion / Heart Stones!
   */
  public launchHeartSparkArc(
    origin: { x: number; y: number; z: number },
    target: { x: number; y: number; z: number },
    count = 7,
  ): void {
    const palette = [0xffd84d, 0xff7aa2, 0xfff2a6, 0xffbe3b];
    const gravity = 2.6;
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const flightTime = 0.62 + i * 0.065;
      const dx = target.x - origin.x;
      const dy = target.y + 0.08 - origin.y;
      const dz = target.z - origin.z;
      slot.active = true;
      slot.style = i % 2 === 0 ? 'sparkle' : 'heart';
      slot.age = -i * 0.045;
      slot.life = flightTime;
      slot.px = origin.x + (Math.random() - 0.5) * 0.06;
      slot.py = origin.y + 0.05;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.06;
      // Exact ballistic arc arriving cleanly at `target` in `flightTime` seconds!
      slot.vx = dx / flightTime + (Math.random() - 0.5) * 0.08;
      slot.vz = dz / flightTime + (Math.random() - 0.5) * 0.08;
      slot.vy = dy / flightTime + 0.5 * gravity * flightTime;
      slot.gravity = gravity;
      slot.size = 0.72 + Math.random() * 0.35;
      slot.color.setHex(palette[i % palette.length]);
      if (slot.style === 'sparkle') {
        this.sparkleMesh.setColorAt(index, slot.color);
      } else {
        this.heartMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.heartMesh.instanceColor) this.heartMesh.instanceColor.needsUpdate = true;
  }

  private burstHeartPalette(origin: THREE.Vector3, count: number, palette: number[]): void {
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = Math.random() * Math.PI * 2;
      slot.active = true;
      slot.style = 'heart';
      slot.age = 0;
      slot.life = 0.92 + Math.random() * 0.45;
      slot.px = origin.x + (Math.random() - 0.5) * 0.14;
      slot.py = origin.y + Math.random() * 0.06;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.14;
      slot.vx = Math.cos(angle) * 0.12;
      slot.vy = 0.34 + Math.random() * 0.22;
      slot.vz = Math.sin(angle) * 0.12;
      slot.gravity = -0.12; // Floats gently upward!
      slot.size = 0.85 + Math.random() * 0.42;
      slot.color.setHex(palette[i % palette.length]);
      this.heartMesh.setColorAt(index, slot.color);
    }
    if (this.heartMesh.instanceColor) this.heartMesh.instanceColor.needsUpdate = true;
  }

  public burstSneezePuff(origin: THREE.Vector3, forwardDir: THREE.Vector3): void {
    // Cartoon smoke puffs + bright fiery embers shooting out of snout!
    const smokeColors = [0xd4d9dc, 0xb8c0c4, 0xff8c42, 0xffd166, 0xe8ecee];
    for (let i = 0; i < 18; i++) {
      const { index, slot } = this.allocSlot();
      const isEmber = i % 3 === 0;
      const spread = 0.35;
      slot.active = true;
      slot.style = isEmber ? 'sparkle' : 'smoke';
      slot.age = 0;
      slot.life = isEmber ? 0.55 + Math.random() * 0.3 : 0.85 + Math.random() * 0.45;
      slot.px = origin.x + (Math.random() - 0.5) * 0.04;
      slot.py = origin.y + (Math.random() - 0.5) * 0.03;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.04;

      const fwdSpeed = isEmber ? 0.9 + Math.random() * 0.65 : 0.45 + Math.random() * 0.55;
      slot.vx = forwardDir.x * fwdSpeed + (Math.random() - 0.5) * spread;
      slot.vy = 0.18 + Math.random() * 0.38;
      slot.vz = forwardDir.z * fwdSpeed + (Math.random() - 0.5) * spread;
      slot.gravity = isEmber ? 1.4 : -0.22; // Smoke billows gently upward!
      slot.size = isEmber ? 0.8 + Math.random() * 0.5 : 1.1 + Math.random() * 0.95;
      slot.color.setHex(isEmber ? (i % 6 === 0 ? 0xff5a2c : 0xffd166) : smokeColors[i % smokeColors.length]);
      if (isEmber) {
        this.sparkleMesh.setColorAt(index, slot.color);
      } else {
        this.puffMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  public spawnFireflyMote(origin: THREE.Vector3): void {
    const { index, slot } = this.allocSlot();
    slot.active = true;
    slot.style = 'sparkle';
    slot.age = 0;
    slot.life = 0.48 + Math.random() * 0.25;
    slot.px = origin.x + (Math.random() - 0.5) * 0.03;
    slot.py = origin.y + (Math.random() - 0.5) * 0.03;
    slot.pz = origin.z + (Math.random() - 0.5) * 0.03;
    slot.vx = (Math.random() - 0.5) * 0.06;
    slot.vy = 0.08 + Math.random() * 0.08;
    slot.vz = (Math.random() - 0.5) * 0.06;
    slot.gravity = 0.05;
    slot.size = 0.42 + Math.random() * 0.28;
    slot.color.setHex(Math.random() > 0.4 ? 0xffe97d : 0xb8f8f0);
    this.sparkleMesh.setColorAt(index, slot.color);
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
  }

  public spawnSleepZzz(origin: THREE.Vector3): void {
    for (let i = 0; i < 3; i++) {
      const { index, slot } = this.allocSlot();
      slot.active = true;
      slot.style = 'zzz';
      slot.age = -i * 0.22;
      slot.life = 1.45;
      slot.px = origin.x + (Math.random() - 0.5) * 0.05;
      slot.py = origin.y + 0.05;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.05;
      slot.vx = 0.045;
      slot.vy = 0.17;
      slot.vz = 0.02;
      slot.gravity = -0.02;
      slot.size = 0.62 + i * 0.18;
      slot.color.setHex(0xb8d4ff);
      this.zzzMesh.setColorAt(index, slot.color);
    }
    if (this.zzzMesh.instanceColor) this.zzzMesh.instanceColor.needsUpdate = true;
  }

  /** Fluffy snow POOF cloud + crystalline falling snowflakes on snowball impact or giant burst! */
  public burstSnowFlurry(origin: THREE.Vector3, count = 16, big = false): void {
    const snowPalette = [0xffffff, 0xe8f6ff, 0xbfe7ff, 0xd8f3ff];
    const total = Math.min(34, count);
    for (let i = 0; i < total; i++) {
      const { index, slot } = this.allocSlot();
      const isFlake = i % 2 === 0;
      const angle = Math.random() * Math.PI * 2;
      const spread = (big ? 0.55 : 0.32) + Math.random() * (big ? 0.85 : 0.55);
      slot.active = true;
      slot.style = isFlake ? 'sparkle' : 'smoke';
      slot.age = 0;
      slot.life = isFlake ? 0.85 + Math.random() * 0.65 : 0.55 + Math.random() * 0.35;
      slot.px = origin.x + (Math.random() - 0.5) * (big ? 0.16 : 0.08);
      slot.py = origin.y + (Math.random() - 0.3) * (big ? 0.14 : 0.08);
      slot.pz = origin.z + (Math.random() - 0.5) * (big ? 0.16 : 0.08);
      slot.vx = Math.cos(angle) * spread;
      slot.vy = (big ? 0.65 : 0.35) + Math.random() * (big ? 0.95 : 0.55);
      slot.vz = Math.sin(angle) * spread;
      slot.gravity = isFlake ? 0.55 : 0.85; // Snowflakes drift slowly downward!
      slot.size = isFlake
        ? (big ? 0.72 : 0.52) + Math.random() * 0.55
        : (big ? 1.35 : 0.85) + Math.random() * 0.65;
      slot.color.setHex(snowPalette[i % snowPalette.length]);
      if (isFlake) {
        this.sparkleMesh.setColorAt(index, slot.color);
      } else {
        this.puffMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  /** Baby T-Rex Brain-Freeze icy-mist ACHOO! — frosty crystalline blast instead of spicy embers! */
  public burstFrostSneeze(origin: THREE.Vector3, forwardDir: THREE.Vector3): void {
    const frostColors = [0xffffff, 0xd8f3ff, 0x90e0ef, 0xcaf0f8, 0xe0fbff];
    for (let i = 0; i < 20; i++) {
      const { index, slot } = this.allocSlot();
      const isCrystal = i % 2 === 0;
      const spread = 0.42;
      slot.active = true;
      slot.style = isCrystal ? 'sparkle' : 'smoke';
      slot.age = 0;
      slot.life = isCrystal ? 0.75 + Math.random() * 0.45 : 0.85 + Math.random() * 0.4;
      slot.px = origin.x + (Math.random() - 0.5) * 0.04;
      slot.py = origin.y + (Math.random() - 0.5) * 0.03;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.04;
      const fwdSpeed = isCrystal ? 0.85 + Math.random() * 0.65 : 0.45 + Math.random() * 0.48;
      slot.vx = forwardDir.x * fwdSpeed + (Math.random() - 0.5) * spread;
      slot.vy = 0.22 + Math.random() * 0.36;
      slot.vz = forwardDir.z * fwdSpeed + (Math.random() - 0.5) * spread;
      slot.gravity = isCrystal ? 0.65 : -0.14;
      slot.size = isCrystal ? 0.75 + Math.random() * 0.45 : 1.0 + Math.random() * 0.8;
      slot.color.setHex(frostColors[i % frostColors.length]);
      if (isCrystal) {
        this.sparkleMesh.setColorAt(index, slot.color);
      } else {
        this.puffMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  /** Mini Pterodactyl Mid-Air Snow Shred: glittering curtain of gently falling snowflakes! */
  public burstSnowCurtain(origin: THREE.Vector3): void {
    const palette = [0xffffff, 0xe0f7ff, 0x9ce0ff, 0xf5fbff];
    for (let i = 0; i < 24; i++) {
      const { index, slot } = this.allocSlot();
      const angle = Math.random() * Math.PI * 2;
      const dist = 0.06 + Math.random() * 0.38;
      slot.active = true;
      slot.style = i % 3 === 0 ? 'smoke' : 'sparkle';
      slot.age = -Math.random() * 0.14;
      slot.life = 1.25 + Math.random() * 0.75;
      slot.px = origin.x + Math.cos(angle) * dist;
      slot.py = origin.y + (Math.random() - 0.3) * 0.18;
      slot.pz = origin.z + Math.sin(angle) * dist;
      slot.vx = Math.cos(angle) * (0.12 + Math.random() * 0.24);
      slot.vy = -0.05 + Math.random() * 0.26;
      slot.vz = Math.sin(angle) * (0.12 + Math.random() * 0.24);
      slot.gravity = 0.38;
      slot.size = slot.style === 'sparkle' ? 0.6 + Math.random() * 0.55 : 0.75 + Math.random() * 0.45;
      slot.color.setHex(palette[i % palette.length]);
      if (slot.style === 'sparkle') {
        this.sparkleMesh.setColorAt(index, slot.color);
      } else {
        this.puffMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  /** Epic Mini AR Snowman Smash explosion: snow chunks + carrot orange + stick brown + icy stars! */
  public burstSnowmanExplosion(origin: THREE.Vector3): void {
    const colors = [0xffffff, 0xe8f7ff, 0xbfe7ff, 0xff7b29, 0x8b5a2b, 0xffd84d];
    for (let i = 0; i < 30; i++) {
      const { index, slot } = this.allocSlot();
      const isChunk = i % 2 === 0;
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.55 + Math.random() * 1.15;
      slot.active = true;
      slot.style = isChunk ? 'smoke' : 'sparkle';
      slot.age = 0;
      slot.life = 0.85 + Math.random() * 0.65;
      slot.px = origin.x + (Math.random() - 0.5) * 0.18;
      slot.py = origin.y + Math.random() * 0.22;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.18;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 0.85 + Math.random() * 1.15;
      slot.vz = Math.sin(angle) * speed;
      slot.gravity = isChunk ? 1.65 : 0.75;
      slot.size = isChunk ? 1.15 + Math.random() * 0.85 : 0.8 + Math.random() * 0.65;
      // Mostly bright snow with pops of carrot orange, twig brown & star gold!
      const colorHex = i < 22 ? colors[i % 3] : colors[3 + (i % 3)];
      slot.color.setHex(colorHex);
      if (isChunk) {
        this.puffMesh.setColorAt(index, slot.color);
      } else {
        this.sparkleMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number, cameraQuat?: THREE.Quaternion): void {
    let anySparkle = false;
    let anyPuff = false;
    let anyHeart = false;
    let anyNote = false;
    let anyZzz = false;
    let anyQuestion = false;

    let liveSparkle = 0;
    let livePuff = 0;
    let liveHeart = 0;
    let liveNote = 0;
    let liveZzz = 0;
    let liveQuestion = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.age += dt;
      const targetMesh = this.getMeshForStyle(s.style);

      if (s.age < 0) {
        if (s.style === 'sparkle') liveSparkle++;
        else if (s.style === 'heart') liveHeart++;
        else if (s.style === 'note') liveNote++;
        else if (s.style === 'zzz') liveZzz++;
        else if (s.style === 'question') liveQuestion++;
        else livePuff++;
        continue;
      }

      if (s.age >= s.life) {
        s.active = false;
        targetMesh.setMatrixAt(i, this.zeroMatrix);
        if (s.style === 'sparkle') anySparkle = true;
        else if (s.style === 'heart') anyHeart = true;
        else if (s.style === 'note') anyNote = true;
        else if (s.style === 'zzz') anyZzz = true;
        else if (s.style === 'question') anyQuestion = true;
        else anyPuff = true;
        continue;
      }

      s.vy -= s.gravity * dt;
      if (s.style === 'smoke') {
        const drag = Math.exp(-dt * 2.4);
        s.vx *= drag;
        s.vz *= drag;
      }
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;

      const t = s.age / s.life;
      const envelope =
        s.style === 'smoke' ? Math.sin(t * Math.PI) * (0.6 + t * 0.9) : Math.sin((1 - t) * Math.PI * 0.5);
      const scale = Math.max(0.001, s.size * envelope);

      this.dummy.position.set(s.px, s.py, s.pz);
      if (s.style === 'heart') {
        this.dummy.rotation.set(0, s.age * 2.4, Math.sin(s.age * 5.2) * 0.18);
        this.dummy.scale.setScalar(scale);
        liveHeart++;
        anyHeart = true;
      } else if (s.style === 'note' || s.style === 'zzz' || s.style === 'question') {
        if (cameraQuat) {
          this.dummy.quaternion.copy(cameraQuat);
        } else {
          this.dummy.rotation.set(0, 0, 0);
        }
        // Gentle cheerful sway around view axis for floating notes/Zzz/?
        this.dummy.rotateZ(Math.sin(s.age * (s.style === 'note' ? 5.5 : 3.2)) * 0.16);
        this.dummy.scale.setScalar(scale);
        if (s.style === 'note') {
          liveNote++;
          anyNote = true;
        } else if (s.style === 'zzz') {
          liveZzz++;
          anyZzz = true;
        } else {
          liveQuestion++;
          anyQuestion = true;
        }
      } else if (s.style === 'sparkle') {
        this.dummy.rotation.set(s.age * 3.5, s.age * 4.2, 0);
        this.dummy.scale.setScalar(scale);
        liveSparkle++;
        anySparkle = true;
      } else {
        this.dummy.rotation.set(s.age * 2.5, s.age * 3.1, 0);
        this.dummy.scale.setScalar(scale);
        livePuff++;
        anyPuff = true;
      }
      this.dummy.updateMatrix();
      targetMesh.setMatrixAt(i, this.dummy.matrix);
    }

    // Zero draw calls for idle particle pools!
    this.sparkleMesh.visible = liveSparkle > 0;
    this.puffMesh.visible = livePuff > 0;
    this.heartMesh.visible = liveHeart > 0;
    this.noteMesh.visible = liveNote > 0;
    this.zzzMesh.visible = liveZzz > 0;
    this.questionMesh.visible = liveQuestion > 0;

    if (anySparkle) this.sparkleMesh.instanceMatrix.needsUpdate = true;
    if (anyPuff) this.puffMesh.instanceMatrix.needsUpdate = true;
    if (anyHeart) this.heartMesh.instanceMatrix.needsUpdate = true;
    if (anyNote) this.noteMesh.instanceMatrix.needsUpdate = true;
    if (anyZzz) this.zzzMesh.instanceMatrix.needsUpdate = true;
    if (anyQuestion) this.questionMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    const meshes = [
      this.sparkleMesh,
      this.puffMesh,
      this.heartMesh,
      this.noteMesh,
      this.zzzMesh,
      this.questionMesh,
    ];
    const disposedGeos = new Set<THREE.BufferGeometry>();
    for (const mesh of meshes) {
      mesh.removeFromParent();
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.dispose();
      }
      if (!disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mat = mesh.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.map?.dispose();
        mat.dispose();
      }
    }
  }
}
