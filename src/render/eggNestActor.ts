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
  // Static & animated clusters use InstancedMesh so a full Lv 8 Nest stays <= ~24 draw calls (down from ~119).
  private readonly instDummy = new THREE.Object3D();
  private readonly instColor = new THREE.Color();
  private readonly bondArcGroup = new THREE.Group();
  private bondArcMesh!: THREE.InstancedMesh;
  private readonly bondArcBeadCount = 16;
  private readonly heartStonesGroup = new THREE.Group();
  private heartStonesUnlitMesh!: THREE.InstancedMesh;
  private heartStonesAmberMesh!: THREE.InstancedMesh;
  private heartStonesStarlightMesh!: THREE.InstancedMesh;
  private readonly heartStoneTransforms: Array<{
    pos: THREE.Vector3;
    scale: THREE.Vector3;
    rotY: number;
    isStarlight: boolean;
  }> = [];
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
  private lv8AuroraMotesMesh!: THREE.InstancedMesh;
  private readonly lv8AuroraMoteCount = 9;
  private readonly keepsakeOrbsGroup = new THREE.Group();
  private keepsakeOrbsMesh!: THREE.InstancedMesh;
  private readonly maxKeepsakeOrbs = 5;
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
    const dummy = this.instDummy;
    const color = this.instColor;

    // 1. Diegetic 16-bead glowing progress arc around the mossy nest perimeter (1 InstancedMesh draw call!)
    const beadGeo = new THREE.SphereGeometry(0.0085, 8, 6);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.86,
    });
    const beadCount = this.bondArcBeadCount;
    const arcRadius = 0.255;
    this.bondArcMesh = new THREE.InstancedMesh(beadGeo, beadMat, beadCount);
    for (let i = 0; i < beadCount; i++) {
      const ang = (i / beadCount) * Math.PI * 2 - Math.PI * 0.5;
      dummy.position.set(Math.cos(ang) * arcRadius, 0.012, Math.sin(ang) * arcRadius);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.9, 0.42, 0.9);
      dummy.updateMatrix();
      this.bondArcMesh.setMatrixAt(i, dummy.matrix);
      this.bondArcMesh.setColorAt(i, color.setHex(0x3b5c58));
    }
    this.bondArcMesh.instanceMatrix.needsUpdate = true;
    if (this.bondArcMesh.instanceColor) this.bondArcMesh.instanceColor.needsUpdate = true;
    this.bondArcGroup.add(this.bondArcMesh);
    this.bondArcGroup.visible = false;
    this.root.add(this.bondArcGroup);

    // 2. Lv 2 Decor: Tiny lush prehistoric fern fronds sprouting around the moss rim (1 draw call)
    const fernGeo = new THREE.ConeGeometry(0.018, 0.068, 5);
    fernGeo.scale(1.0, 1.0, 0.32);
    const fernMat = new THREE.MeshStandardMaterial({ color: 0x3fa362, roughness: 0.65 });
    const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, 6);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.25;
      dummy.position.set(Math.cos(ang) * 0.21, 0.025, Math.sin(ang) * 0.21);
      dummy.rotation.set(0.68, -ang + Math.PI * 0.5, 0.12 * (i % 2 === 0 ? 1 : -1));
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fernMesh.setMatrixAt(i, dummy.matrix);
    }
    fernMesh.instanceMatrix.needsUpdate = true;
    this.lv2FernGroup.add(fernMesh);
    this.lv2FernGroup.visible = false;
    this.root.add(this.lv2FernGroup);

    // 3. Lv 3 Decor: Soft glowing lagoon-teal pebbles nestled in the moss (1 draw call)
    const pebbleGeo = new THREE.DodecahedronGeometry(0.016, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0x62d9cb,
      emissive: 0x2ca89a,
      emissiveIntensity: 0.45,
      roughness: 0.32,
    });
    const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, 6);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.72;
      dummy.position.set(Math.cos(ang) * 0.195, 0.014, Math.sin(ang) * 0.195);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1.15, 0.58, 0.92);
      dummy.updateMatrix();
      pebbleMesh.setMatrixAt(i, dummy.matrix);
    }
    pebbleMesh.instanceMatrix.needsUpdate = true;
    this.lv3PebbleGroup.add(pebbleMesh);
    this.lv3PebbleGroup.visible = false;
    this.root.add(this.lv3PebbleGroup);

    // 4. Lv 4 Decor: Warm coral & buttercup blossoms around the ring (3 draw calls instead of 25!)
    const petalGeo = new THREE.SphereGeometry(0.011, 7, 6);
    const centerGeo = new THREE.SphereGeometry(0.007, 6, 5);
    const coralMat = new THREE.MeshStandardMaterial({ color: 0xff8a7a, roughness: 0.5 });
    const buttercupMat = new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.45 });
    const centerMat = new THREE.MeshStandardMaterial({
      color: 0xfff6d6,
      emissive: 0xffd166,
      emissiveIntensity: 0.3,
    });
    const coralPetals = new THREE.InstancedMesh(petalGeo, coralMat, 12);
    const buttercupPetals = new THREE.InstancedMesh(petalGeo, buttercupMat, 8);
    const flowerCenters = new THREE.InstancedMesh(centerGeo, centerMat, 5);
    let coralIdx = 0;
    let butterIdx = 0;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.45;
      const fx = Math.cos(ang) * 0.222;
      const fy = 0.03;
      const fz = Math.sin(ang) * 0.222;
      const isCoral = i % 2 === 0;
      for (let p = 0; p < 4; p++) {
        const pa = (p / 4) * Math.PI * 2;
        dummy.position.set(fx + Math.cos(pa) * 0.011, fy, fz + Math.sin(pa) * 0.011);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 0.55, 1);
        dummy.updateMatrix();
        if (isCoral) {
          coralPetals.setMatrixAt(coralIdx++, dummy.matrix);
        } else {
          buttercupPetals.setMatrixAt(butterIdx++, dummy.matrix);
        }
      }
      dummy.position.set(fx, fy + 0.005, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      flowerCenters.setMatrixAt(i, dummy.matrix);
    }
    coralPetals.instanceMatrix.needsUpdate = true;
    buttercupPetals.instanceMatrix.needsUpdate = true;
    flowerCenters.instanceMatrix.needsUpdate = true;
    this.lv4FlowerGroup.add(coralPetals, buttercupPetals, flowerCenters);
    this.lv4FlowerGroup.visible = false;
    this.root.add(this.lv4FlowerGroup);

    // 5. Lv 5 Decor: Warm glowing prehistoric amber crystals (1 draw call)
    const crystalGeo = new THREE.OctahedronGeometry(0.022, 0);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xffc145,
      emissive: 0xe88d1e,
      emissiveIntensity: 0.65,
      roughness: 0.2,
      metalness: 0.15,
    });
    const crystalMesh = new THREE.InstancedMesh(crystalGeo, crystalMat, 4);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.15;
      dummy.position.set(Math.cos(ang) * 0.205, 0.032, Math.sin(ang) * 0.205);
      dummy.rotation.set(0.2, ang, 0.18);
      dummy.scale.set(0.68, 1.55, 0.68);
      dummy.updateMatrix();
      crystalMesh.setMatrixAt(i, dummy.matrix);
    }
    crystalMesh.instanceMatrix.needsUpdate = true;
    this.lv5CrystalGroup.add(crystalMesh);
    this.lv5CrystalGroup.visible = false;
    this.root.add(this.lv5CrystalGroup);

    // 5B. Lv 6 Decor: Warm bioluminescent Fairy-Ring Mushrooms (3 draw calls instead of 12!)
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
    const mushStems = new THREE.InstancedMesh(stemGeo, stemMat, 6);
    const mushCapsA = new THREE.InstancedMesh(capGeo, mushCapA, 3);
    const mushCapsB = new THREE.InstancedMesh(capGeo, mushCapB, 3);
    let capAIdx = 0;
    let capBIdx = 0;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.52;
      const s = i % 2 === 0 ? 1.05 : 0.78;
      const mx = Math.cos(ang) * 0.238;
      const mz = Math.sin(ang) * 0.238;
      dummy.position.set(mx, 0.013 * s, mz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mushStems.setMatrixAt(i, dummy.matrix);

      dummy.position.set(mx, 0.025 * s, mz);
      dummy.updateMatrix();
      if (i % 2 === 0) {
        mushCapsA.setMatrixAt(capAIdx++, dummy.matrix);
      } else {
        mushCapsB.setMatrixAt(capBIdx++, dummy.matrix);
      }
    }
    mushStems.instanceMatrix.needsUpdate = true;
    mushCapsA.instanceMatrix.needsUpdate = true;
    mushCapsB.instanceMatrix.needsUpdate = true;
    this.lv6MushroomGroup.add(mushStems, mushCapsA, mushCapsB);
    this.lv6MushroomGroup.visible = false;
    this.root.add(this.lv6MushroomGroup);

    // 5C. Lv 7 Decor: Mini Crystal Wishing Pond nestled right beside the moss ring (instanced rim stones!)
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
    const pondRimStones = new THREE.InstancedMesh(pondRimStoneGeo, pondRimMat, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 0.102, 0.008, Math.sin(a) * 0.102);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1.2, 0.55, 0.9);
      dummy.updateMatrix();
      pondRimStones.setMatrixAt(i, dummy.matrix);
    }
    pondRimStones.instanceMatrix.needsUpdate = true;
    this.lv7PondGroup.add(pondRimStones);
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

    // 5D. Lv 8 Decor: Floating Starlight Aurora Arch + 1 InstancedMesh for all 9 celestial motes!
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
    const auroraMoteMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    const auroraPalette = [0xfde047, 0x67e8f9, 0xc084fc, 0x5eead4, 0xf9a8d4];
    this.lv8AuroraMotesMesh = new THREE.InstancedMesh(auroraMoteGeo, auroraMoteMat, this.lv8AuroraMoteCount);
    this.lv8AuroraMotesMesh.frustumCulled = false;
    for (let i = 0; i < this.lv8AuroraMoteCount; i++) {
      this.lv8AuroraMotesMesh.setColorAt(i, color.setHex(auroraPalette[i % auroraPalette.length]));
    }
    if (this.lv8AuroraMotesMesh.instanceColor) this.lv8AuroraMotesMesh.instanceColor.needsUpdate = true;
    this.lv8AuroraGroup.add(this.lv8AuroraMotesMesh);
    this.lv8AuroraGroup.visible = false;
    this.root.add(this.lv8AuroraGroup);

    // 6. Post-Lv-5 Keepsake Firefly Orbs orbiting lazily above the Cozy Floor Nest (1 InstancedMesh!)
    const orbGeo = new THREE.SphereGeometry(0.009, 7, 6);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xffe882,
      transparent: true,
      opacity: 0.9,
    });
    this.keepsakeOrbsMesh = new THREE.InstancedMesh(orbGeo, orbMat, this.maxKeepsakeOrbs);
    this.keepsakeOrbsMesh.frustumCulled = false;
    this.keepsakeOrbsMesh.count = 0;
    this.keepsakeOrbsMesh.visible = false;
    this.keepsakeOrbsGroup.add(this.keepsakeOrbsMesh);
    this.root.add(this.keepsakeOrbsGroup);

    // 7. Bonding v3: 5 Amber Heart Stones + 3 Starlight Prism Stones (Lv 1..8) in 3 instanced tiers!
    const stoneGeo = new THREE.OctahedronGeometry(0.0155, 1);
    const totalHeartStones = 8;
    for (let i = 0; i < totalHeartStones; i++) {
      const ang = -Math.PI * 0.42 + (i / (totalHeartStones - 1)) * Math.PI * 0.84 + Math.PI * 0.5;
      const isStarlight = i >= 5;
      this.heartStoneTransforms.push({
        pos: new THREE.Vector3(Math.cos(ang) * 0.278, isStarlight ? 0.023 : 0.018, Math.sin(ang) * 0.278),
        scale: new THREE.Vector3(
          isStarlight ? 0.85 : 1.05,
          isStarlight ? 1.15 : 0.72,
          isStarlight ? 0.85 : 0.92,
        ),
        rotY: -ang,
        isStarlight,
      });
    }
    this.heartStonesUnlitMesh = new THREE.InstancedMesh(
      stoneGeo,
      new THREE.MeshStandardMaterial({
        color: 0x5c6866,
        roughness: 0.45,
        metalness: 0.12,
      }),
      totalHeartStones,
    );
    this.heartStonesAmberMesh = new THREE.InstancedMesh(
      stoneGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffbe3b,
        emissive: 0xe07b10,
        emissiveIntensity: 0.65,
        roughness: 0.45,
        metalness: 0.12,
      }),
      5,
    );
    this.heartStonesStarlightMesh = new THREE.InstancedMesh(
      stoneGeo,
      new THREE.MeshStandardMaterial({
        color: 0xc4b5fd,
        emissive: 0x8b5cf6,
        emissiveIntensity: 0.82,
        roughness: 0.25,
        metalness: 0.35,
      }),
      3,
    );
    this.heartStonesGroup.add(
      this.heartStonesUnlitMesh,
      this.heartStonesAmberMesh,
      this.heartStonesStarlightMesh,
    );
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
    const filledCount = Math.round(Math.max(0, Math.min(1, progress01)) * this.bondArcBeadCount);
    const clampedKeepsakes = Math.max(0, Math.min(this.maxKeepsakeOrbs, keepsakeTier));
    const stampKey = ALL_BOND_PILLARS.map((p) => (stampsToday.includes(p) ? '1' : '0')).join('');
    const key = `${hatched}:${bondLevel}:${filledCount}:${clampedKeepsakes}:${stampKey}:${hasReunionSpark}`;
    if (this.lastBondVisualKey === key) return;
    this.lastBondVisualKey = key;

    this.bondArcGroup.visible = hatched;
    this.heartStonesGroup.visible = hatched;
    this.stampArchGroup.visible = hatched;
    this.hasReunionGlow = hatched && hasReunionSpark;

    const dummy = this.instDummy;
    const color = this.instColor;
    const isMax = bondLevel >= 8;
    const isStarlightTier = bondLevel >= 6;
    const activeColor = isMax ? 0xc084fc : isStarlightTier ? 0x67e8f9 : bondLevel >= 5 ? 0xffd84d : 0x62d9cb;
    const dimColor = isStarlightTier ? 0x3b2f5c : 0x26403d;
    const arcRadius = 0.255;
    for (let i = 0; i < this.bondArcBeadCount; i++) {
      const ang = (i / this.bondArcBeadCount) * Math.PI * 2 - Math.PI * 0.5;
      const lit = i < filledCount || (isMax && filledCount === 0 && i % 2 === 0);
      dummy.position.set(Math.cos(ang) * arcRadius, 0.012, Math.sin(ang) * arcRadius);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(lit ? 1.2 : 0.82, lit ? 0.55 : 0.36, lit ? 1.2 : 0.82);
      dummy.updateMatrix();
      this.bondArcMesh.setMatrixAt(i, dummy.matrix);
      this.bondArcMesh.setColorAt(i, color.setHex(lit ? activeColor : dimColor));
    }
    this.bondArcMesh.instanceMatrix.needsUpdate = true;
    if (this.bondArcMesh.instanceColor) this.bondArcMesh.instanceColor.needsUpdate = true;

    // 5 Amber Heart Stones (Lv 1..5) + 3 Starlight Prism Stones (Lv 6..8) light up permanently!
    let unlitIdx = 0;
    let amberIdx = 0;
    let starIdx = 0;
    for (let i = 0; i < this.heartStoneTransforms.length; i++) {
      const tr = this.heartStoneTransforms[i];
      const lit = hatched && i < bondLevel;
      dummy.position.copy(tr.pos);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.copy(tr.scale);
      dummy.updateMatrix();
      if (!lit) {
        this.heartStonesUnlitMesh.setMatrixAt(unlitIdx++, dummy.matrix);
      } else if (tr.isStarlight) {
        this.heartStonesStarlightMesh.setMatrixAt(starIdx++, dummy.matrix);
      } else {
        this.heartStonesAmberMesh.setMatrixAt(amberIdx++, dummy.matrix);
      }
    }
    this.heartStonesUnlitMesh.count = unlitIdx;
    this.heartStonesUnlitMesh.visible = unlitIdx > 0;
    this.heartStonesUnlitMesh.instanceMatrix.needsUpdate = true;
    this.heartStonesAmberMesh.count = amberIdx;
    this.heartStonesAmberMesh.visible = amberIdx > 0;
    this.heartStonesAmberMesh.instanceMatrix.needsUpdate = true;
    this.heartStonesStarlightMesh.count = starIdx;
    this.heartStonesStarlightMesh.visible = starIdx > 0;
    this.heartStonesStarlightMesh.instanceMatrix.needsUpdate = true;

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
    this.keepsakeOrbsMesh.count = this.activeKeepsakeCount;
    this.keepsakeOrbsMesh.visible = this.activeKeepsakeCount > 0;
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
      const dummy = this.instDummy;
      for (let i = 0; i < this.activeKeepsakeCount; i++) {
        const ang = this.idleClock * 0.85 + (i / this.activeKeepsakeCount) * Math.PI * 2;
        const r = 0.24 + Math.sin(this.idleClock * 1.6 + i) * 0.025;
        dummy.position.set(
          Math.cos(ang) * r,
          0.09 + Math.sin(this.idleClock * 2.4 + i * 1.7) * 0.032,
          Math.sin(ang) * r,
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.keepsakeOrbsMesh.setMatrixAt(i, dummy.matrix);
      }
      this.keepsakeOrbsMesh.instanceMatrix.needsUpdate = true;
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
      const dummy = this.instDummy;
      for (let i = 0; i < this.lv8AuroraMoteCount; i++) {
        const baseU = (i + 0.5) / this.lv8AuroraMoteCount;
        const ang = baseU * Math.PI;
        const r = 0.272 + Math.sin(this.idleClock * 2.1 + i * 1.3) * 0.018;
        dummy.position.set(
          Math.cos(ang) * r,
          0.06 + Math.sin(ang) * r + Math.sin(this.idleClock * 2.8 + i) * 0.012,
          -0.02 + Math.cos(this.idleClock * 1.6 + i) * 0.02,
        );
        dummy.rotation.set(0, this.idleClock * 1.8 + i, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.lv8AuroraMotesMesh.setMatrixAt(i, dummy.matrix);
      }
      this.lv8AuroraMotesMesh.instanceMatrix.needsUpdate = true;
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
