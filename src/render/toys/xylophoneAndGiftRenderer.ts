/**
 * Three.js renderer for high-Bond keepsake props:
 * - Lv 8 Interactive Floor Mini-Xylophone (6 iridescent pentatonic rainbow bars, bounce & glow)
 * - Lv 7+ Welcome-Home Gift Bringer (4 species-specific sculpted KTX2 keepsakes + fallback crystal)
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type { WelcomeGiftKind, XylophoneStimulus } from '../../core/brain/petBrain.ts';
import { clampToPlayArea, type RoomPlayArea } from '../../core/navigation/roomGraph.ts';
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

  // Lv 8 Floor Mini-Xylophone (zero GC, 6 interactive pentatonic rainbow bars!)
  private xyloRoot: THREE.Object3D | null = null;
  private readonly xyloBars: THREE.Mesh[] = [];
  private readonly xyloBarMats: THREE.MeshStandardMaterial[] = [];
  private readonly xyloBarBaseY: number[] = [0, 0, 0, 0, 0, 0];
  private readonly xyloBarGlowTimers: number[] = [0, 0, 0, 0, 0, 0];
  private readonly xyloBarCooldowns: number[] = [0, 0, 0, 0, 0, 0];
  private xyloActive = false;
  private readonly xyloPos = new THREE.Vector3();
  private xyloYaw = 0;
  private xyloIdleTimer = 0;
  private xyloBloomAge = 1;
  private readonly scratchXyloWorld = new THREE.Vector3();
  private readonly scratchXyloHits: THREE.Intersection[] = [];
  private readonly scratchXylophoneStim: XylophoneStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
  };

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
  private welcomeGiftState: 'hidden' | 'carried' | 'floor' = 'hidden';
  private welcomeGiftFloorTimer = 0;
  private welcomeGiftClock = 0;
  private welcomeGiftBloomAge = 1;
  private readonly welcomeGiftPos = new THREE.Vector3();
  private welcomeGiftCarrierIsFlying = false;
  private readonly scratchRayDiff = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;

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
      for (let i = 0; i < 6; i++) {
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
  }

  // ---- Lv 8 Interactive Floor Mini-Xylophone ----
  public placeXylophone(worldPos: THREE.Vector3, faceYaw: number, area: RoomPlayArea): void {
    const clamped = clampToPlayArea(area, worldPos.x, worldPos.z);
    this.xyloActive = true;
    this.xyloIdleTimer = 0;
    this.xyloBloomAge = 0;
    this.xyloPos.set(clamped.x, area.floorY + 0.002, clamped.z);
    this.xyloYaw = faceYaw;
    if (this.xyloRoot) {
      this.xyloRoot.visible = true;
      this.xyloRoot.position.copy(this.xyloPos);
      this.xyloRoot.rotation.set(0, faceYaw, 0);
      this.xyloRoot.scale.setScalar(0.01);
    }
  }

  public clearXylophone(): void {
    this.xyloActive = false;
    this.xyloIdleTimer = 0;
    if (this.xyloRoot) {
      this.xyloRoot.visible = false;
    }
  }

  public isXylophoneActive(): boolean {
    return this.xyloActive;
  }

  public getXylophoneStimulus(): XylophoneStimulus | null {
    if (!this.xyloActive) return null;
    this.scratchXylophoneStim.active = true;
    this.scratchXylophoneStim.x = this.xyloPos.x;
    this.scratchXylophoneStim.y = this.xyloPos.y;
    this.scratchXylophoneStim.z = this.xyloPos.z;
    this.scratchXylophoneStim.yaw = this.xyloYaw;
    return this.scratchXylophoneStim;
  }

  public strikeXylophoneBar(
    barIndex: number,
    onXylophoneNote?: (barIndex: number, pos: THREE.Vector3) => void,
  ): boolean {
    if (!this.xyloActive) return false;
    const idx = Math.max(0, Math.min(5, Math.floor(barIndex)));
    if (this.xyloBarCooldowns[idx] > 0) return false;
    this.xyloBarCooldowns[idx] = 0.14;
    this.xyloBarGlowTimers[idx] = 0.42;
    this.xyloIdleTimer = 0;
    const bar = this.xyloBars[idx];
    if (bar) {
      bar.getWorldPosition(this.scratchXyloWorld);
      this.scratchXyloWorld.y += 0.04;
    } else {
      this.scratchXyloWorld.copy(this.xyloPos);
      this.scratchXyloWorld.y += 0.06;
    }
    onXylophoneNote?.(idx, this.scratchXyloWorld);
    return true;
  }

  public hitTestXylophonePoint(worldPoint: THREE.Vector3): number | null {
    if (!this.xyloActive || this.xyloBars.length === 0) return null;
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
    if (!this.xyloActive || this.xyloBars.length === 0) return null;
    this.scratchXyloHits.length = 0;
    raycaster.intersectObjects(this.xyloBars, false, this.scratchXyloHits);
    if (this.scratchXyloHits.length === 0) return null;
    const idx = this.scratchXyloHits[0].object.userData?.xyloBarIndex;
    return typeof idx === 'number' ? idx : 0;
  }

  // ---- Lv 7+ Welcome-Home Gift Bringer Visual ----
  public showWelcomeGiftCarried(kind: WelcomeGiftKind, isFlying: boolean): void {
    this.welcomeGiftState = 'carried';
    this.welcomeGiftCarrierIsFlying = isFlying;
    this.welcomeGiftFloorTimer = 0;
    this.welcomeGiftBloomAge = 0;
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
    this.welcomeGiftGroup.scale.setScalar(1);
    this.welcomeGiftGroup.visible = true;
  }

  public dropWelcomeGiftAt(x: number, y: number, z: number): void {
    this.welcomeGiftState = 'floor';
    this.welcomeGiftFloorTimer = 14.0;
    this.welcomeGiftPos.set(x, y + 0.04, z);
    this.welcomeGiftGroup.position.copy(this.welcomeGiftPos);
    this.welcomeGiftGroup.visible = true;
  }

  public isWelcomeGiftOnFloor(): boolean {
    return this.welcomeGiftState === 'floor';
  }

  public clearWelcomeGift(): void {
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftFloorTimer = 0;
    this.welcomeGiftGroup.visible = false;
  }

  public tryCollectWelcomeGiftPoint(worldPoint: THREE.Vector3, outPos?: THREE.Vector3): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    if (worldPoint.distanceTo(this.welcomeGiftPos) > 0.24) return false;
    if (outPos) outPos.copy(this.welcomeGiftPos);
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftGroup.visible = false;
    return true;
  }

  public tryCollectWelcomeGiftRay(raycaster: THREE.Raycaster, outPos?: THREE.Vector3): boolean {
    if (this.welcomeGiftState !== 'floor') return false;
    this.scratchRayDiff.copy(this.welcomeGiftPos).sub(raycaster.ray.origin);
    const along = this.scratchRayDiff.dot(raycaster.ray.direction);
    if (along <= 0) return false;
    const distSq = this.scratchRayDiff.lengthSq() - along * along;
    if (distSq > 0.16 * 0.16) return false;
    if (outPos) outPos.copy(this.welcomeGiftPos);
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftGroup.visible = false;
    return true;
  }

  public update(dt: number, dinoMouthWorld: THREE.Vector3, dinoTalonWorld?: THREE.Vector3): void {
    // 1. Lv 8 Interactive Floor Mini-Xylophone elastic spawn bloom + bar bounce & glow
    if (this.xyloActive && this.xyloRoot) {
      this.xyloIdleTimer += dt;
      if (this.xyloBloomAge < 1) {
        this.xyloBloomAge = Math.min(1, this.xyloBloomAge + dt / 0.36);
        this.xyloRoot.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.xyloBloomAge)));
      }
      for (let i = 0; i < this.xyloBars.length; i++) {
        if (this.xyloBarCooldowns[i] > 0) {
          this.xyloBarCooldowns[i] = Math.max(0, this.xyloBarCooldowns[i] - dt);
        }
        const bar = this.xyloBars[i];
        const mat = this.xyloBarMats[i];
        if (this.xyloBarGlowTimers[i] > 0) {
          this.xyloBarGlowTimers[i] = Math.max(0, this.xyloBarGlowTimers[i] - dt);
          const u = this.xyloBarGlowTimers[i] / 0.42;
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
      if (this.xyloIdleTimer > 45) {
        this.clearXylophone();
      }
    }

    // 2. Lv 7+ Welcome-Home Gift Bringer visual (with elastic spawn bloom!)
    if (this.welcomeGiftState !== 'hidden') {
      this.welcomeGiftClock += dt;
      if (this.welcomeGiftBloomAge < 1) {
        this.welcomeGiftBloomAge = Math.min(1, this.welcomeGiftBloomAge + dt / 0.34);
      }
      const gBloom = evaluateBloomScale(this.welcomeGiftBloomAge);
      if (this.welcomeGiftState === 'carried') {
        const anchor = this.welcomeGiftCarrierIsFlying && dinoTalonWorld ? dinoTalonWorld : dinoMouthWorld;
        this.welcomeGiftPos.copy(anchor);
        this.welcomeGiftGroup.position.copy(this.welcomeGiftPos);
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 3.2;
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom));
      } else {
        this.welcomeGiftFloorTimer -= dt;
        this.welcomeGiftGroup.position.set(
          this.welcomeGiftPos.x,
          this.welcomeGiftPos.y + Math.sin(this.welcomeGiftClock * 3.4) * 0.014,
          this.welcomeGiftPos.z,
        );
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 2.2;
        const fadeMul =
          this.welcomeGiftFloorTimer <= 1.2 ? Math.max(0.01, this.welcomeGiftFloorTimer / 1.2) : 1;
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom * fadeMul));
        if (this.welcomeGiftFloorTimer <= 0) {
          this.welcomeGiftState = 'hidden';
          this.welcomeGiftGroup.visible = false;
        }
      }
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.clearXylophone();
    this.clearWelcomeGift();
    disposeObject3DTree(this.xyloRoot, { registry, detachFromParent: true });
    this.xyloRoot = null;
    this.xyloBars.length = 0;
    this.xyloBarMats.length = 0;
    this.scratchXyloHits.length = 0;

    disposeObject3DTree(this.welcomeGiftGroup, { registry, detachFromParent: true });
    this.welcomeGiftFallbackCore = null;
    this.welcomeGiftMeshes.clear();
  }
}
