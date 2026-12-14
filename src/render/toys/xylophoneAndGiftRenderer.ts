/**
 * Three.js visual renderer for high-Bond keepsake props (`KeepsakeToySim`):
 * - Lv 8 Interactive Floor Mini-Xylophone (6 iridescent pentatonic rainbow bars, bounce & glow,
 *   mesh-exact ray & point hit-testing)
 * - Lv 7+ Welcome-Home Gift Bringer (4 species-specific sculpted KTX2 keepsakes + fallback crystal)
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import {
  KeepsakeToySim,
  XYLO_BAR_COUNT,
  XYLO_BAR_GLOW_SEC,
  type WelcomeGiftKind,
} from '../../core/sims/keepsakeToySim.ts';
import {
  disposeObject3DTree,
  upgradeToIridescentPhysical,
  type GpuDisposalRegistry,
} from '../scene/gltfLoaders.ts';
import { enableCastShadow } from './toyShaders.ts';

function getWelcomeGiftColors(kind: WelcomeGiftKind): { colorHex: number; emitHex: number } {
  switch (kind) {
    case 'meadow_blossom':
      return { colorHex: 0xf472b6, emitHex: 0xdb2777 };
    case 'sky_feather':
      return { colorHex: 0x67e8f9, emitHex: 0x06b6d4 };
    case 'cloud_blossom':
      return { colorHex: 0x7db3ff, emitHex: 0x4c82eb };
    case 'star_pebble':
      return { colorHex: 0xfde047, emitHex: 0xf59e0b };
  }
}

export class XylophoneAndGiftRenderer {
  private readonly scene: THREE.Scene;
  private readonly sim: KeepsakeToySim;

  // Lv 8 Floor Mini-Xylophone (zero GC, 6 interactive pentatonic rainbow bars!)
  private xyloRoot: THREE.Object3D | null = null;
  private readonly xyloBars: THREE.Mesh[] = [];
  private readonly xyloBarMats: THREE.MeshStandardMaterial[] = [];
  private readonly xyloBarBaseY: number[] = [0, 0, 0, 0, 0, 0];
  private readonly scratchXyloWorld = new THREE.Vector3();
  private readonly scratchXyloHits: THREE.Intersection[] = [];

  // Lv 7+ Welcome-Home Gift Bringer glowing floor/mouth keepsake gift!
  private readonly welcomeGiftGroup = new THREE.Group();
  private welcomeGiftFallbackCore: THREE.Mesh | null = null;
  private readonly welcomeGiftMeshes = new Map<WelcomeGiftKind, THREE.Object3D>();
  private readonly welcomeGiftMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.72,
    roughness: 0.2,
    metalness: 0.25,
  });
  private readonly welcomeGiftHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffe882,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  private activeGiftVisualKind: WelcomeGiftKind | null = null;

  constructor(scene: THREE.Scene, sim: KeepsakeToySim = new KeepsakeToySim()) {
    this.scene = scene;
    this.sim = sim;

    // Build zero-GC Welcome-Home Gift Bringer sparkling crystal/blossom prop
    this.welcomeGiftGroup.name = 'welcome_home_gift';
    this.welcomeGiftGroup.visible = false;
    const giftCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), this.welcomeGiftMat);
    giftCore.castShadow = true;
    this.welcomeGiftFallbackCore = giftCore;
    const giftRing = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.004, 8, 24), this.welcomeGiftHaloMat);
    giftRing.rotation.x = Math.PI * 0.5;
    this.welcomeGiftGroup.add(giftCore, giftRing);
    this.scene.add(this.welcomeGiftGroup);
  }

  public mountPrototypes(
    xyloProto: THREE.Object3D | undefined,
    extraPrototypes: ReadonlyMap<string, THREE.Object3D>,
  ): void {
    if (xyloProto) {
      this.xyloRoot = xyloProto.clone(true);
      this.xyloRoot.visible = false;
      this.xyloBars.length = 0;
      this.xyloBarMats.length = 0;
      for (let i = 0; i < XYLO_BAR_COUNT; i++) {
        const barObj = this.xyloRoot.getObjectByName(`xylo_bar_${i}`);
        if (barObj instanceof THREE.Mesh) {
          if (barObj.material instanceof THREE.MeshStandardMaterial) {
            const physBar = upgradeToIridescentPhysical(barObj.material, 0.38, 1.33, 180, 440);
            barObj.material = physBar;
            this.xyloBarMats.push(physBar);
          } else if (Array.isArray(barObj.material)) {
            const clonedArr = barObj.material.map((m) =>
              m instanceof THREE.MeshStandardMaterial
                ? upgradeToIridescentPhysical(m, 0.38, 1.33, 180, 440)
                : m,
            );
            barObj.material = clonedArr;
            const firstStd = clonedArr.find(
              (m): m is THREE.MeshStandardMaterial => m instanceof THREE.MeshStandardMaterial,
            );
            if (firstStd) this.xyloBarMats.push(firstStd);
          }
          barObj.userData.xyloBarIndex = i;
          this.xyloBars.push(barObj);
          this.xyloBarBaseY[i] = barObj.position.y;
        }
      }
      enableCastShadow(this.xyloRoot, true);
      this.scene.add(this.xyloRoot);
    }

    // Upgrade Lv 7+ Welcome-Home Gift Bringer to 4 species-specific sculpted KTX2 keepsakes!
    const giftNodes: Array<[WelcomeGiftKind, string]> = [
      ['star_pebble', 'gift_star_pebble'],
      ['meadow_blossom', 'gift_meadow_blossom'],
      ['sky_feather', 'gift_sky_feather'],
      ['cloud_blossom', 'gift_cloud_blossom'],
    ];
    for (let i = 0; i < giftNodes.length; i++) {
      const [giftKind, nodeName] = giftNodes[i];
      const proto = extraPrototypes.get(nodeName);
      if (!proto) continue;
      const clone = proto.clone(true);
      clone.name = `welcome_gift_${giftKind}`;
      enableCastShadow(clone, false);
      clone.visible = false;
      this.welcomeGiftGroup.add(clone);
      this.welcomeGiftMeshes.set(giftKind, clone);
    }
    this.activeGiftVisualKind = null;
  }

  public hideXylophone(): void {
    if (this.xyloRoot) {
      this.xyloRoot.visible = false;
    }
  }

  public hideWelcomeGift(): void {
    this.welcomeGiftGroup.visible = false;
  }

  public getXylophoneBarWorldPosition(barIndex: number, out: THREE.Vector3): THREE.Vector3 {
    const idx = Math.max(0, Math.min(XYLO_BAR_COUNT - 1, Math.floor(barIndex)));
    const bar = this.xyloBars[idx];
    if (bar) {
      bar.getWorldPosition(out);
      out.y += 0.04;
      return out;
    }
    return out.set(this.sim.xyloPos.x, this.sim.xyloPos.y + 0.06, this.sim.xyloPos.z);
  }

  public hitTestXylophonePoint(worldPoint: THREE.Vector3): number | null {
    if (!this.sim.xyloActive || this.xyloBars.length === 0) return null;
    let bestIdx = -1;
    let bestDist = 0.075;
    for (let i = 0; i < this.xyloBars.length; i++) {
      this.xyloBars[i].getWorldPosition(this.scratchXyloWorld);
      const d = worldPoint.distanceTo(this.scratchXyloWorld);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx >= 0 ? bestIdx : null;
  }

  public hitTestXylophoneRay(raycaster: THREE.Raycaster): number | null {
    if (!this.sim.xyloActive || this.xyloBars.length === 0) return null;
    this.scratchXyloHits.length = 0;
    raycaster.intersectObjects(this.xyloBars, false, this.scratchXyloHits);
    if (this.scratchXyloHits.length === 0) return null;
    const idx = this.scratchXyloHits[0].object.userData?.xyloBarIndex;
    return typeof idx === 'number' ? idx : 0;
  }

  private syncGiftMeshKind(kind: WelcomeGiftKind): void {
    if (this.activeGiftVisualKind === kind) return;
    this.activeGiftVisualKind = kind;
    const { colorHex, emitHex } = getWelcomeGiftColors(kind);
    this.welcomeGiftMat.color.setHex(colorHex);
    this.welcomeGiftMat.emissive.setHex(emitHex);
    this.welcomeGiftHaloMat.color.setHex(colorHex);
    const hasSculptedGift = this.welcomeGiftMeshes.has(kind);
    if (this.welcomeGiftFallbackCore) {
      this.welcomeGiftFallbackCore.visible = !hasSculptedGift;
    }
    for (const [k, obj] of this.welcomeGiftMeshes) {
      obj.visible = k === kind;
    }
  }

  public sync(): void {
    const sim = this.sim;

    // 1. Lv 8 Interactive Floor Mini-Xylophone elastic spawn bloom + bar bounce & glow
    if (this.xyloRoot) {
      this.xyloRoot.visible = sim.xyloActive;
      if (sim.xyloActive) {
        this.xyloRoot.position.set(sim.xyloPos.x, sim.xyloPos.y, sim.xyloPos.z);
        this.xyloRoot.rotation.set(0, sim.xyloYaw, 0);
        this.xyloRoot.scale.setScalar(Math.max(0.01, evaluateBloomScale(sim.xyloBloomAge)));
        for (let i = 0; i < this.xyloBars.length; i++) {
          const bar = this.xyloBars[i];
          const mat = this.xyloBarMats[i];
          const glow = sim.xyloBarGlowTimers[i];
          if (glow > 0) {
            const u = glow / XYLO_BAR_GLOW_SEC;
            const bounce = Math.sin(u * Math.PI * 2) * 0.008 * u;
            bar.position.y = this.xyloBarBaseY[i] + bounce;
            bar.scale.setScalar(1 + Math.sin(u * Math.PI) * 0.12);
            if (mat) mat.emissiveIntensity = 0.16 + u * 1.15;
          } else {
            bar.position.y = this.xyloBarBaseY[i];
            bar.scale.setScalar(1);
            if (mat) mat.emissiveIntensity = 0.16;
          }
        }
      }
    }

    // 2. Lv 7+ Welcome-Home Gift Bringer visual (4 sculpted KTX2 species keepsakes + elastic bloom!)
    const giftVisible = sim.welcomeGiftState !== 'hidden';
    this.welcomeGiftGroup.visible = giftVisible;
    if (giftVisible) {
      this.syncGiftMeshKind(sim.welcomeGiftKind);
      const gBloom = evaluateBloomScale(sim.welcomeGiftBloomAge);
      if (sim.welcomeGiftState === 'carried') {
        this.welcomeGiftGroup.position.set(sim.welcomeGiftPos.x, sim.welcomeGiftPos.y, sim.welcomeGiftPos.z);
        this.welcomeGiftGroup.rotation.y = sim.welcomeGiftClock * 3.2;
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom));
      } else {
        this.welcomeGiftGroup.position.set(
          sim.welcomeGiftPos.x,
          sim.welcomeGiftPos.y + Math.sin(sim.welcomeGiftClock * 3.4) * 0.014,
          sim.welcomeGiftPos.z,
        );
        this.welcomeGiftGroup.rotation.y = sim.welcomeGiftClock * 2.2;
        const fadeMul = sim.getWelcomeGiftFadeScale();
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom * fadeMul));
      }
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideXylophone();
    this.hideWelcomeGift();
    disposeObject3DTree(this.xyloRoot, { registry, detachFromParent: true });
    this.xyloRoot = null;
    this.xyloBars.length = 0;
    this.xyloBarMats.length = 0;
    this.scratchXyloHits.length = 0;

    disposeObject3DTree(this.welcomeGiftGroup, { registry, detachFromParent: true });
    this.welcomeGiftFallbackCore = null;
    this.welcomeGiftMeshes.clear();
    this.activeGiftVisualKind = null;
  }
}
