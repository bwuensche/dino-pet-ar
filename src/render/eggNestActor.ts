import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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

  // Diegetic Bond Progress Arc + Evolving Cozy Nest Decor (Lv 2..5 + Keepsakes + v3 Heart Stones & Daily Stamps)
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

    // 7. Bonding v3: 5 Sculpted Amber Heart Stones around the front Nest rim (permanently lit for Lv 1..5!)
    const stoneGeo = new THREE.OctahedronGeometry(0.017, 1);
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI * 0.34 + (i / 4) * Math.PI * 0.68 + Math.PI * 0.5;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x5c6866,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.45,
        metalness: 0.12,
      });
      const stone = new THREE.Mesh(stoneGeo, mat);
      stone.position.set(Math.cos(ang) * 0.275, 0.018, Math.sin(ang) * 0.275);
      stone.scale.set(1.1, 0.72, 0.95);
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

    const isMax = bondLevel >= 5;
    const activeColor = isMax ? 0xffd84d : 0x62d9cb;
    const dimColor = isMax ? 0x8a6d28 : 0x3b5c58;
    for (let i = 0; i < this.bondArcBeads.length; i++) {
      const mat = this.bondArcBeads[i].material as THREE.MeshBasicMaterial;
      const lit = i < filledCount || (isMax && filledCount === 0 && i % 2 === 0);
      mat.color.setHex(lit ? activeColor : dimColor);
      mat.opacity = lit ? 0.88 : 0.2;
    }

    // 5 Sculpted Amber Heart Stones light up permanently for Bond Levels 1..5!
    for (let i = 0; i < this.heartStoneMats.length; i++) {
      const mat = this.heartStoneMats[i];
      const lit = hatched && i < bondLevel;
      mat.color.setHex(lit ? 0xffbe3b : 0x5c6866);
      mat.emissive.setHex(lit ? 0xe07b10 : 0x000000);
      mat.emissiveIntensity = lit ? 0.65 : 0;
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

    this.activeKeepsakeCount = hatched && bondLevel >= 5 ? clampedKeepsakes : 0;
    for (let i = 0; i < this.keepsakeOrbs.length; i++) {
      this.keepsakeOrbs[i].visible = i < this.activeKeepsakeCount;
    }
  }

  public async load(url = 'assets/models/egg_and_nest.glb'): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    // Move nest directly to root, and egg parts into eggGroup so the egg wobbles independently of the moss ring
    const children = [...gltf.scene.children];
    for (const child of children) {
      if (child.name === 'nest_moss_ring') {
        this.root.add(child);
      } else if (child.name === 'egg_top') {
        this.eggTop = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            this.shellMaterials.push(obj.material);
          }
        });
      } else if (child.name === 'egg_bottom') {
        this.eggBottom = child;
        this.eggGroup.add(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            this.shellMaterials.push(obj.material);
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
