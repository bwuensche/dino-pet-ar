import * as THREE from 'three';
import { createConfiguredGltfLoader } from './gltfLoaders.ts';
import { ALL_BOND_PILLARS, BOND_PILLAR_META, type BondPillar } from '../core/bondingV3.ts';

/**
 * Renders the Speckled Prehistoric Egg & Cozy Floor Nest (public/assets/models/egg_and_nest.glb).
 * Handles warm idle pulsing, tap wobbles, progressive crack glow, and egg-top pop on hatch.
 */
export class EggNestActor {
  public readonly root = new THREE.Group();
  public readonly eggTapTarget: THREE.Mesh;

  private eggTop: THREE.Object3D | null = null;
  private eggBottom: THREE.Object3D | null = null;
  private eggCracks: THREE.Object3D | null = null;
  private eggGroup = new THREE.Group();
  private crackMaterial: THREE.MeshStandardMaterial | null = null;
  private shellMaterials: THREE.MeshStandardMaterial[] = [];

  private wobbleTime = 0;
  private wobbleStrength = 0;
  private idleClock = 0;
  private hatched = false;
  private topPopProgress = 0;
  private poppingTop = false;

  // Diegetic Bond Progress Arc + Evolving Cozy Nest Decor (Lv 2..8 + Keepsakes + v3 Heart Stones & Daily Stamps)
  private readonly bondArcGroup = new THREE.Group();
  private readonly bondArcBeads: THREE.Mesh[] = [];
  private readonly heartStonesGroup = new THREE.Group();
  private readonly heartStoneMats: THREE.MeshStandardMaterial[] = [];
  private readonly stampArchGroup = new THREE.Group();
  private readonly stampDisks: THREE.Mesh[] = [];
  private readonly stampMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly stampLitStates: boolean[] = [false, false, false, false, false];
  private readonly stampPulseTimers: number[] = [0, 0, 0, 0, 0];
  private readonly lv2FernGroup = new THREE.Group();
  private readonly lv3PebbleGroup = new THREE.Group();
  private readonly lv4FlowerGroup = new THREE.Group();
  private readonly lv5CrystalGroup = new THREE.Group();
  private readonly lv6MushroomGroup = new THREE.Group();
  private readonly lv7PondGroup = new THREE.Group();
  private readonly lv7PondRipples: THREE.Mesh[] = [];
  private readonly lv8AuroraGroup = new THREE.Group();
  private readonly lv8AuroraMotes: THREE.Mesh[] = [];
  private readonly keepsakeOrbsGroup = new THREE.Group();
  private readonly keepsakeOrbs: THREE.Mesh[] = [];
  private activeKeepsakeCount = 0;
  private hasReunionGlow = false;
  private lastBondVisualKey = '';

  constructor(scene: THREE.Scene) {
    this.root.name = 'egg_and_nest_root';
    this.root.add(this.eggGroup);

    // Invisible generous tap collider around the egg for effortless hand/click tapping
    const hitGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.eggTapTarget = new THREE.Mesh(hitGeo, hitMat);
    this.eggTapTarget.position.set(0, 0.13, 0);
    this.eggTapTarget.name = 'egg_tap_collider';
    this.root.add(this.eggTapTarget);

    this.buildBondNestVisuals();
    scene.add(this.root);
  }

  private buildBondNestVisuals(): void {
    // 1. Diegetic 16-bead glowing progress arc around the mossy nest perimeter (Quest 3 zero-HUD progress!)
    const beadGeo = new THREE.SphereGeometry(0.0085, 8, 6);
    const beadCount = 16;
    const arcRadius = 0.255;
    for (let i = 0; i < beadCount; i++) {
      const ang = (i / beadCount) * Math.PI * 2 - Math.PI * 0.5;
      const mat = new THREE.MeshBasicMaterial({
        color: 0x3b5c58,
        transparent: true,
        opacity: 0.24,
      });
      const bead = new THREE.Mesh(beadGeo, mat);
      bead.position.set(Math.cos(ang) * arcRadius, 0.012, Math.sin(ang) * arcRadius);
      bead.scale.set(1.2, 0.55, 1.2);
      this.bondArcGroup.add(bead);
      this.bondArcBeads.push(bead);
    }
    this.bondArcGroup.visible = false;
    this.root.add(this.bondArcGroup);

    // 2. Lv 2 Decor: Tiny lush prehistoric fern fronds sprouting around the moss rim
    const fernGeo = new THREE.ConeGeometry(0.018, 0.068, 5);
    fernGeo.scale(1.0, 1.0, 0.32);
    const fernMat = new THREE.MeshStandardMaterial({ color: 0x3fa362, roughness: 0.65 });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.25;
      const frond = new THREE.Mesh(fernGeo, fernMat);
      frond.position.set(Math.cos(ang) * 0.21, 0.025, Math.sin(ang) * 0.21);
      frond.rotation.set(0.68, -ang + Math.PI * 0.5, 0.12 * (i % 2 === 0 ? 1 : -1));
      this.lv2FernGroup.add(frond);
    }
    this.lv2FernGroup.visible = false;
    this.root.add(this.lv2FernGroup);

    // 3. Lv 3 Decor: Soft glowing lagoon-teal pebbles nestled in the moss
    const pebbleGeo = new THREE.DodecahedronGeometry(0.016, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0x62d9cb,
      emissive: 0x2ca89a,
      emissiveIntensity: 0.45,
      roughness: 0.32,
    });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.72;
      const pebble = new THREE.Mesh(pebbleGeo, pebbleMat);
      pebble.position.set(Math.cos(ang) * 0.195, 0.014, Math.sin(ang) * 0.195);
      pebble.scale.set(1.15, 0.58, 0.92);
      pebble.rotation.y = ang;
      this.lv3PebbleGroup.add(pebble);
    }
    this.lv3PebbleGroup.visible = false;
    this.root.add(this.lv3PebbleGroup);

    // 4. Lv 4 Decor: Warm coral & buttercup blossoms around the ring
    const petalGeo = new THREE.SphereGeometry(0.011, 7, 6);
    const centerGeo = new THREE.SphereGeometry(0.007, 6, 5);
    const coralMat = new THREE.MeshStandardMaterial({ color: 0xff8a7a, roughness: 0.5 });
    const buttercupMat = new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.45 });
    const centerMat = new THREE.MeshStandardMaterial({
      color: 0xfff6d6,
      emissive: 0xffd166,
      emissiveIntensity: 0.3,
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.45;
      const flower = new THREE.Group();
      flower.position.set(Math.cos(ang) * 0.222, 0.03, Math.sin(ang) * 0.222);
      const pMat = i % 2 === 0 ? coralMat : buttercupMat;
      for (let p = 0; p < 4; p++) {
        const pa = (p / 4) * Math.PI * 2;
        const petal = new THREE.Mesh(petalGeo, pMat);
        petal.position.set(Math.cos(pa) * 0.011, 0, Math.sin(pa) * 0.011);
        petal.scale.set(1, 0.55, 1);
        flower.add(petal);
      }
      const center = new THREE.Mesh(centerGeo, centerMat);
      center.position.y = 0.005;
      flower.add(center);
      this.lv4FlowerGroup.add(flower);
    }
    this.lv4FlowerGroup.visible = false;
    this.root.add(this.lv4FlowerGroup);

    // 5. Lv 5 Decor: Warm glowing prehistoric amber crystals
    const crystalGeo = new THREE.OctahedronGeometry(0.022, 0);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xffc145,
      emissive: 0xe88d1e,
      emissiveIntensity: 0.65,
      roughness: 0.2,
      metalness: 0.15,
    });
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.15;
      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.set(Math.cos(ang) * 0.205, 0.032, Math.sin(ang) * 0.205);
      crystal.scale.set(0.68, 1.55, 0.68);
      crystal.rotation.set(0.2, ang, 0.18);
      this.lv5CrystalGroup.add(crystal);
    }
    this.lv5CrystalGroup.visible = false;
    this.root.add(this.lv5CrystalGroup);

    // 5B. Lv 6 Decor: Warm bioluminescent Fairy-Ring Mushrooms sprouting around the nest rim!
    const stemGeo = new THREE.CylinderGeometry(0.005, 0.007, 0.026, 7);
    const capGeo = new THREE.SphereGeometry(0.017, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const stemMat = new THREE.MeshStandardMaterial({ color: 0xf7ecd4, roughness: 0.72 });
    const mushCapA = new THREE.MeshStandardMaterial({
      color: 0x7ae7d8,
      emissive: 0x35c9b8,
      emissiveIntensity: 0.65,
      roughness: 0.35,
    });
    const mushCapB = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0x9333ea,
      emissiveIntensity: 0.6,
      roughness: 0.35,
    });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.52;
      const cluster = new THREE.Group();
      const s = i % 2 === 0 ? 1.05 : 0.78;
      cluster.position.set(Math.cos(ang) * 0.238, 0.0, Math.sin(ang) * 0.238);
      cluster.scale.setScalar(s);
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.013;
      const cap = new THREE.Mesh(capGeo, i % 2 === 0 ? mushCapA : mushCapB);
      cap.position.y = 0.025;
      cluster.add(stem, cap);
      this.lv6MushroomGroup.add(cluster);
    }
    this.lv6MushroomGroup.visible = false;
    this.root.add(this.lv6MushroomGroup);

    // 5C. Lv 7 Decor: Mini Crystal Wishing Pond nestled right beside the moss ring with animated ripples!
    this.lv7PondGroup.position.set(0.32, 0.003, 0.14);
    const pondWater = new THREE.Mesh(
      new THREE.CircleGeometry(0.095, 22),
      new THREE.MeshStandardMaterial({
        color: 0x5eead4,
        emissive: 0x14b8a6,
        emissiveIntensity: 0.42,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.88,
      }),
    );
    pondWater.rotation.x = -Math.PI * 0.5;
    pondWater.position.y = 0.004;
    this.lv7PondGroup.add(pondWater);
    const pondRimStoneGeo = new THREE.DodecahedronGeometry(0.014, 0);
    const pondRimMat = new THREE.MeshStandardMaterial({ color: 0x9aa8a4, roughness: 0.65 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const stone = new THREE.Mesh(pondRimStoneGeo, pondRimMat);
      stone.position.set(Math.cos(a) * 0.102, 0.008, Math.sin(a) * 0.102);
      stone.scale.set(1.2, 0.55, 0.9);
      stone.rotation.y = -a;
      this.lv7PondGroup.add(stone);
    }
    const rippleGeo = new THREE.RingGeometry(0.018, 0.025, 24);
    rippleGeo.rotateX(-Math.PI * 0.5);
    for (let i = 0; i < 2; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      });
      const ripple = new THREE.Mesh(rippleGeo, rMat);
      ripple.position.y = 0.007;
      this.lv7PondGroup.add(ripple);
      this.lv7PondRipples.push(ripple);
    }
    this.lv7PondGroup.visible = false;
    this.root.add(this.lv7PondGroup);

    // 5D. Lv 8 Decor: Floating Starlight Aurora Arch hovering gracefully above the Cozy Floor Nest!
    const archGeo = new THREE.TorusGeometry(0.285, 0.009, 8, 36, Math.PI);
    const archMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const archMesh = new THREE.Mesh(archGeo, archMat);
    archMesh.position.set(0, 0.06, -0.02);
    this.lv8AuroraGroup.add(archMesh);
    const innerArchGeo = new THREE.TorusGeometry(0.258, 0.0055, 6, 32, Math.PI);
    const innerArchMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const innerArch = new THREE.Mesh(innerArchGeo, innerArchMat);
    innerArch.position.set(0, 0.06, -0.02);
    this.lv8AuroraGroup.add(innerArch);
    const auroraMoteGeo = new THREE.OctahedronGeometry(0.011, 0);
    const auroraPalette = [0xfde047, 0x67e8f9, 0xc084fc, 0x5eead4, 0xf9a8d4];
    for (let i = 0; i < 9; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        color: auroraPalette[i % auroraPalette.length],
        transparent: true,
        opacity: 0.9,
      });
      const mote = new THREE.Mesh(auroraMoteGeo, mMat);
      this.lv8AuroraGroup.add(mote);
      this.lv8AuroraMotes.push(mote);
    }
    this.lv8AuroraGroup.visible = false;
    this.root.add(this.lv8AuroraGroup);

    // 6. Post-Lv-5 Keepsake Firefly Orbs orbiting lazily above the Cozy Floor Nest
    const orbGeo = new THREE.SphereGeometry(0.009, 7, 6);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xffe882,
      transparent: true,
      opacity: 0.9,
    });
    for (let i = 0; i < 5; i++) {
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.visible = false;
      this.keepsakeOrbsGroup.add(orb);
      this.keepsakeOrbs.push(orb);
    }
    this.root.add(this.keepsakeOrbsGroup);

    // 7. Bonding v3: 5 Amber Heart Stones + 3 Starlight Prism Stones (Lv 1..8) around the front Nest rim!
    const stoneGeo = new THREE.OctahedronGeometry(0.0155, 1);
    const totalHeartStones = 8;
    for (let i = 0; i < totalHeartStones; i++) {
      const ang = -Math.PI * 0.42 + (i / (totalHeartStones - 1)) * Math.PI * 0.84 + Math.PI * 0.5;
      const isStarlight = i >= 5;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x5c6866,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: isStarlight ? 0.25 : 0.45,
        metalness: isStarlight ? 0.35 : 0.12,
      });
      const stone = new THREE.Mesh(stoneGeo, mat);
      stone.position.set(Math.cos(ang) * 0.278, isStarlight ? 0.023 : 0.018, Math.sin(ang) * 0.278);
      stone.scale.set(isStarlight ? 0.85 : 1.05, isStarlight ? 1.15 : 0.72, isStarlight ? 0.85 : 0.92);
      stone.rotation.y = -ang;
      this.heartStonesGroup.add(stone);
      this.heartStoneMats.push(mat);
    }
    this.heartStonesGroup.visible = false;
    this.root.add(this.heartStonesGroup);

    // 8. Bonding v3: 5 Pictorial Daily Golden Stamp Medallions arching softly behind the Cozy Floor Nest!
    const diskGeo = new THREE.CylinderGeometry(0.023, 0.025, 0.008, 16);
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      const pillar = ALL_BOND_PILLARS[i];
      const tex = this.createStampIconTexture(BOND_PILLAR_META[pillar].emoji);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x9aa8a4,
        map: tex,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.55,
        metalness: 0.2,
      });
      const disk = new THREE.Mesh(diskGeo, mat);
      // Gentle arch behind the nest (-Z side) angled softly upward so Quest 3 standing users read them effortlessly!
      const t = (i - 2) / 2; // -1..+1
      const ang = -Math.PI * 0.5 + t * 0.76;
      disk.position.set(Math.cos(ang) * 0.285, 0.038 + (1 - t * t) * 0.028, Math.sin(ang) * 0.285);
      disk.rotation.x = 0.65;
      disk.rotation.y = -t * 0.25;
      this.stampArchGroup.add(disk);
      this.stampDisks.push(disk);
      this.stampMaterials.push(mat);
    }
    this.stampArchGroup.visible = false;
    this.root.add(this.stampArchGroup);
  }

  private createStampIconTexture(emoji: string): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f8f5ec';
    ctx.beginPath();
    ctx.arc(48, 48, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#d4b46a';
    ctx.stroke();
    ctx.font = '46px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 48, 52);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public setBondVisuals(
    hatched: boolean,
    bondLevel: number,
    progress01: number,
    keepsakeTier = 0,
    stampsToday: readonly BondPillar[] = [],
    hasReunionSpark = false,
  ): void {
    const filledCount = Math.round(Math.max(0, Math.min(1, progress01)) * this.bondArcBeads.length);
    const clampedKeepsakes = Math.max(0, Math.min(this.keepsakeOrbs.length, keepsakeTier));
    const stampKey = ALL_BOND_PILLARS.map((p) => (stampsToday.includes(p) ? '1' : '0')).join('');
    const key = `${hatched}:${bondLevel}:${filledCount}:${clampedKeepsakes}:${stampKey}:${hasReunionSpark}`;
    if (this.lastBondVisualKey === key) return;
    this.lastBondVisualKey = key;

    this.bondArcGroup.visible = hatched;
    this.heartStonesGroup.visible = hatched;
    this.stampArchGroup.visible = hatched;
    this.hasReunionGlow = hatched && hasReunionSpark;

    const isMax = bondLevel >= 8;
    const isStarlightTier = bondLevel >= 6;
    const activeColor = isMax ? 0xc084fc : isStarlightTier ? 0x67e8f9 : bondLevel >= 5 ? 0xffd84d : 0x62d9cb;
    const dimColor = isStarlightTier ? 0x4c3d75 : 0x3b5c58;
    for (let i = 0; i < this.bondArcBeads.length; i++) {
      const mat = this.bondArcBeads[i].material as THREE.MeshBasicMaterial;
      const lit = i < filledCount || (isMax && filledCount === 0 && i % 2 === 0);
      mat.color.setHex(lit ? activeColor : dimColor);
      mat.opacity = lit ? 0.88 : 0.2;
    }

    // 5 Amber Heart Stones (Lv 1..5) + 3 Starlight Prism Stones (Lv 6..8) light up permanently!
    for (let i = 0; i < this.heartStoneMats.length; i++) {
      const mat = this.heartStoneMats[i];
      const lit = hatched && i < bondLevel;
      const isStarlight = i >= 5;
      mat.color.setHex(lit ? (isStarlight ? 0xc4b5fd : 0xffbe3b) : 0x5c6866);
      mat.emissive.setHex(lit ? (isStarlight ? 0x8b5cf6 : 0xe07b10) : 0x000000);
      mat.emissiveIntensity = lit ? (isStarlight ? 0.82 : 0.65) : 0;
    }

    // 5 Daily Golden Stamp Medallions flip to gleaming gold as each daily Care Pillar is celebrated!
    for (let i = 0; i < ALL_BOND_PILLARS.length; i++) {
      const pillar = ALL_BOND_PILLARS[i];
      const lit = hatched && stampsToday.includes(pillar);
      if (lit && !this.stampLitStates[i]) {
        this.stampPulseTimers[i] = 0.65;
      }
      this.stampLitStates[i] = lit;
      const mat = this.stampMaterials[i];
      mat.color.setHex(lit ? 0xffe484 : hasReunionSpark ? 0xd8f3ec : 0x8d9996);
      mat.emissive.setHex(lit ? 0xd99216 : hasReunionSpark ? 0x2ca89a : 0x000000);
      mat.emissiveIntensity = lit ? 0.55 : hasReunionSpark ? 0.22 : 0;
    }

    this.lv2FernGroup.visible = hatched && bondLevel >= 2;
    this.lv3PebbleGroup.visible = hatched && bondLevel >= 3;
    this.lv4FlowerGroup.visible = hatched && bondLevel >= 4;
    this.lv5CrystalGroup.visible = hatched && bondLevel >= 5;
    this.lv6MushroomGroup.visible = hatched && bondLevel >= 6;
    this.lv7PondGroup.visible = hatched && bondLevel >= 7;
    this.lv8AuroraGroup.visible = hatched && bondLevel >= 8;

    this.activeKeepsakeCount = hatched && bondLevel >= 5 ? clampedKeepsakes : 0;
    for (let i = 0; i < this.keepsakeOrbs.length; i++) {
      this.keepsakeOrbs[i].visible = i < this.activeKeepsakeCount;
    }
  }

  public async load(url = 'assets/models/egg_and_nest.glb'): Promise<void> {
    const loader = createConfiguredGltfLoader();
    const gltf = await loader.loadAsync(url);

    // Move nest directly to root, and egg parts into eggGroup so the egg wobbles independently of the moss ring
    const children = [...gltf.scene.children];
    for (const child of children) {
      if (child.name === 'nest_moss_ring') {
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.root.add(child);
      } else if (child.name === 'egg_top') {
        this.eggTop = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.material instanceof THREE.MeshStandardMaterial) {
              this.shellMaterials.push(obj.material);
            }
          }
        });
      } else if (child.name === 'egg_bottom') {
        this.eggBottom = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.material instanceof THREE.MeshStandardMaterial) {
              this.shellMaterials.push(obj.material);
            }
          }
        });
      } else if (child.name === 'egg_cracks') {
        this.eggCracks = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            this.crackMaterial = obj.material;
            this.crackMaterial.emissiveIntensity = 0.0;
          }
        });
        child.visible = false;
      } else {
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.root.add(child);
      }
    }

    this.applyCrackProgress(0);
  }

  public setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  public setSpeciesTint(hexColor: number): void {
    for (const mat of this.shellMaterials) {
      mat.color.setHex(hexColor);
    }
  }

  public setHatchedImmediate(hatched: boolean): void {
    this.hatched = hatched;
    this.poppingTop = false;
    this.topPopProgress = hatched ? 1 : 0;
    this.eggTapTarget.visible = !hatched;

    if (this.eggTop) {
      this.eggTop.visible = !hatched;
      this.eggTop.position.set(0, 0, 0);
      this.eggTop.rotation.set(0, 0, 0);
      this.eggTop.scale.setScalar(1);
    }
    if (this.eggCracks) {
      this.eggCracks.visible = false;
    }
    if (this.eggBottom) {
      this.eggBottom.visible = true;
    }
    this.eggGroup.rotation.set(0, 0, 0);
    this.eggGroup.scale.setScalar(1);
  }

  public onEggTap(progress: number): void {
    this.wobbleTime = 0;
    this.wobbleStrength = 0.24 + progress * 0.16;
    this.applyCrackProgress(progress);
  }

  public triggerHatchPop(): void {
    this.hatched = true;
    this.poppingTop = true;
    this.topPopProgress = 0;
    this.eggTapTarget.visible = false;
    this.wobbleStrength = 0;
    this.eggGroup.rotation.set(0, 0, 0);
    if (this.eggCracks) {
      this.eggCracks.visible = false;
    }
  }

  private applyCrackProgress(progress: number): void {
    if (!this.eggCracks) return;
    this.eggCracks.visible = progress > 0 && !this.hatched;
    if (this.crackMaterial) {
      this.crackMaterial.emissiveIntensity = 0.6 + progress * 2.4;
    }
  }

  public update(dt: number): void {
    this.idleClock += dt;

    if (!this.hatched) {
      // Gentle living-egg breathing pulse
      const pulse = 1.0 + Math.sin(this.idleClock * 2.8) * 0.015;
      this.eggGroup.scale.set(pulse, 1.0 / Math.sqrt(pulse), pulse);

      if (this.wobbleStrength > 0.002) {
        this.wobbleTime += dt * 18;
        this.eggGroup.rotation.z = Math.sin(this.wobbleTime) * this.wobbleStrength;
        this.eggGroup.rotation.x = Math.cos(this.wobbleTime * 0.7) * this.wobbleStrength * 0.45;
        this.wobbleStrength *= Math.exp(-dt * 4.5);
      } else {
        this.eggGroup.rotation.z = Math.sin(this.idleClock * 1.4) * 0.02;
        this.eggGroup.rotation.x = 0;
      }
    } else if (this.poppingTop && this.eggTop) {
      this.topPopProgress += dt * 2.4;
      const t = Math.min(1, this.topPopProgress);
      this.eggTop.position.y = t * 0.36;
      this.eggTop.position.z = -t * 0.12;
      this.eggTop.rotation.x = -t * 1.6;
      this.eggTop.rotation.z = t * 0.9;
      this.eggTop.scale.setScalar(Math.max(0.001, 1 - t));
      if (t >= 1) {
        this.eggTop.visible = false;
        this.poppingTop = false;
      }
    }

    if (this.activeKeepsakeCount > 0) {
      for (let i = 0; i < this.activeKeepsakeCount; i++) {
        const orb = this.keepsakeOrbs[i];
        const ang = this.idleClock * 0.85 + (i / this.activeKeepsakeCount) * Math.PI * 2;
        const r = 0.24 + Math.sin(this.idleClock * 1.6 + i) * 0.025;
        orb.position.set(
          Math.cos(ang) * r,
          0.09 + Math.sin(this.idleClock * 2.4 + i * 1.7) * 0.032,
          Math.sin(ang) * r,
        );
      }
    }

    // Lv 7 Crystal Wishing Pond animated water ripples
    if (this.lv7PondGroup.visible) {
      for (let i = 0; i < this.lv7PondRipples.length; i++) {
        const phase = (this.idleClock * 0.45 + i * 0.5) % 1.0;
        const ripple = this.lv7PondRipples[i];
        ripple.scale.setScalar(0.55 + phase * 2.4);
        const mat = ripple.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - phase) * 0.62;
      }
    }

    // Lv 8 Starlight Aurora Arch floating celestial motes
    if (this.lv8AuroraGroup.visible) {
      for (let i = 0; i < this.lv8AuroraMotes.length; i++) {
        const mote = this.lv8AuroraMotes[i];
        const baseU = (i + 0.5) / this.lv8AuroraMotes.length;
        const ang = baseU * Math.PI;
        const r = 0.272 + Math.sin(this.idleClock * 2.1 + i * 1.3) * 0.018;
        mote.position.set(
          Math.cos(ang) * r,
          0.06 + Math.sin(ang) * r + Math.sin(this.idleClock * 2.8 + i) * 0.012,
          -0.02 + Math.cos(this.idleClock * 1.6 + i) * 0.02,
        );
        mote.rotation.y = this.idleClock * 1.8 + i;
      }
    }

    // Gentle celebratory bounce on newly earned Daily Golden Stamp Medallions & Reunion Spark shimmer!
    if (this.stampArchGroup.visible) {
      for (let i = 0; i < this.stampDisks.length; i++) {
        const disk = this.stampDisks[i];
        let s = 1.0;
        if (this.stampPulseTimers[i] > 0) {
          this.stampPulseTimers[i] = Math.max(0, this.stampPulseTimers[i] - dt);
          const u = this.stampPulseTimers[i] / 0.65;
          s = 1.0 + Math.sin(u * Math.PI) * 0.42;
        } else if (this.hasReunionGlow && !this.stampLitStates[i]) {
          s = 1.0 + Math.sin(this.idleClock * 3.4 + i * 0.7) * 0.07;
        }
        disk.scale.setScalar(s);
      }
    }
  }
}
