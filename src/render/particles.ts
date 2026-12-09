import * as THREE from 'three';

type ParticleStyle = 'sparkle' | 'heart' | 'smoke' | 'zzz';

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

const MAX_PARTICLES = 96;

/**
 * Zero-per-frame-allocation InstancedMesh particle pool for sparkles, petting hearts,
 * spicy-pepper cartoon smoke puffs, firefly dust trails, and sleepy zZz puffs.
 */
export class ParticlePool {
  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private readonly dummy = new THREE.Object3D();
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

    // Soft rounded sphere puffs for cartoon sneeze smoke, hearts, and cozy zZz clouds
    const puffGeo = new THREE.IcosahedronGeometry(0.022, 1);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.86,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PARTICLES);
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffMesh.frustumCulled = false;

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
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
      this.sparkleMesh.setMatrixAt(i, zeroMatrix);
      this.sparkleMesh.setColorAt(i, color);
      this.puffMesh.setMatrixAt(i, zeroMatrix);
      this.puffMesh.setColorAt(i, color);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;

    scene.add(this.sparkleMesh);
    scene.add(this.puffMesh);
  }

  private allocSlot(): { index: number; slot: ParticleSlot } {
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    return { index, slot: this.slots[index] };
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

  public burstHearts(origin: THREE.Vector3, count = 6): void {
    this.burstHeartPalette(origin, count, [0xff6b8b, 0xff8fa3, 0xffb3c1, 0xffe066]);
  }

  public burstGoldenHearts(origin: THREE.Vector3, count = 8): void {
    this.burstHeartPalette(origin, count, [0xffd84d, 0xffbe3b, 0xfff0a6, 0x62d9cb]);
  }

  /**
   * Diegetic "Happy & Content" musical-note shimmer puffs (pastel lavender-blue,
   * visually unmistakable from rosy-gold Bond Hearts — zero punishment!).
   */
  public burstMusicalNotes(origin: THREE.Vector3, count = 5, vibrant = false): void {
    const palette = vibrant
      ? [0xf472b6, 0xfbbf24, 0x38bdf8, 0xa78bfa, 0x4ade80]
      : [0xc4b5fd, 0x93c5fd, 0xe0e7ff, 0xd8b4fe];
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
      slot.active = true;
      slot.style = 'zzz';
      slot.age = -i * 0.08;
      slot.life = 1.05 + Math.random() * 0.35;
      slot.px = origin.x + Math.cos(angle) * 0.07;
      slot.py = origin.y + 0.04;
      slot.pz = origin.z + Math.sin(angle) * 0.07;
      slot.vx = Math.cos(angle) * 0.09;
      slot.vy = 0.24 + Math.random() * 0.14;
      slot.vz = Math.sin(angle) * 0.09;
      slot.gravity = -0.06;
      slot.size = (vibrant ? 0.72 : 0.55) + Math.random() * 0.25;
      slot.color.setHex(palette[i % palette.length]);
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
        this.puffMesh.setColorAt(index, slot.color);
      }
    }
    if (this.sparkleMesh.instanceColor) this.sparkleMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
  }

  private burstHeartPalette(origin: THREE.Vector3, count: number, palette: number[]): void {
    for (let i = 0; i < count; i++) {
      const { index, slot } = this.allocSlot();
      const angle = Math.random() * Math.PI * 2;
      slot.active = true;
      slot.style = 'heart';
      slot.age = 0;
      slot.life = 0.85 + Math.random() * 0.45;
      slot.px = origin.x + (Math.random() - 0.5) * 0.14;
      slot.py = origin.y + Math.random() * 0.06;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.14;
      slot.vx = Math.cos(angle) * 0.12;
      slot.vy = 0.34 + Math.random() * 0.22;
      slot.vz = Math.sin(angle) * 0.12;
      slot.gravity = -0.12; // Floats gently upward!
      slot.size = 0.72 + Math.random() * 0.45;
      slot.color.setHex(palette[i % palette.length]);
      this.puffMesh.setColorAt(index, slot.color);
    }
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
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
      slot.age = -i * 0.18;
      slot.life = 1.4;
      slot.px = origin.x + (Math.random() - 0.5) * 0.05;
      slot.py = origin.y + 0.04;
      slot.pz = origin.z + (Math.random() - 0.5) * 0.05;
      slot.vx = 0.04;
      slot.vy = 0.16;
      slot.vz = 0.02;
      slot.gravity = -0.02;
      slot.size = 0.42 + i * 0.16;
      slot.color.setHex(0xc8d8ff);
      this.puffMesh.setColorAt(index, slot.color);
    }
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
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

  public update(dt: number): void {
    let anySparkle = false;
    let anyPuff = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.age += dt;
      const isSparkle = s.style === 'sparkle';
      if (isSparkle) anySparkle = true;
      else anyPuff = true;

      if (s.age < 0) continue;

      if (s.age >= s.life) {
        s.active = false;
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.sparkleMesh.setMatrixAt(i, this.dummy.matrix);
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
        anySparkle = true;
        anyPuff = true;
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
        // Gentle floating heart-ish squash-stretch bob
        this.dummy.rotation.set(0, s.age * 2.2, Math.sin(s.age * 5) * 0.2);
        this.dummy.scale.set(scale * 1.15, scale * 0.95, scale * 0.55);
      } else {
        this.dummy.rotation.set(s.age * 3.5, s.age * 4.2, 0);
        this.dummy.scale.setScalar(scale);
      }
      this.dummy.updateMatrix();

      if (isSparkle) {
        this.sparkleMesh.setMatrixAt(i, this.dummy.matrix);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
        anyPuff = true;
      } else {
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.sparkleMesh.setMatrixAt(i, this.dummy.matrix);
        anySparkle = true;
      }
    }

    if (anySparkle) this.sparkleMesh.instanceMatrix.needsUpdate = true;
    if (anyPuff) this.puffMesh.instanceMatrix.needsUpdate = true;
  }
}
