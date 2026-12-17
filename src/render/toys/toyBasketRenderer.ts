/**
 * Three.js visual-only renderer for the Portable Storybook Toy Basket & its 4 interactive toys
 * (`public/assets/models/toy_basket.glb`), backed by pure-TS `ToyBasketSim`.
 *
 * Features:
 *  - Woven wicker basket with all 4 toys visibly peeking out of the rim (hiding whichever toy is popped out!)
 *  - Squeaky Duck with volume-preserving squash-and-stretch & bouncy tilt
 *  - Keepy-Uppy Balloon with golden star weight & 1-draw-call flexing satin ribbon
 *  - Musical Jack-in-the-Box with spinning brass crank, hinged lid, and elastic spring-popped puppet
 *  - Cozy Snuggle Plushie with soft cuddle squish & smooth mouth/talon carry orientation
 *
 * Zero per-frame GC allocations, full `disposed` async guard, and clean GPU `dispose()`.
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import {
  BALLOON_RADIUS,
  CUDDLE_PLUSH_RADIUS,
  JACK_BOX_RADIUS,
  SQUEAKY_DUCK_RADIUS,
  TOY_BASKET_RADIUS,
  type BasketToyKind,
  type ToyBasketSim,
} from '../../core/sims/toyBasketSim.ts';
import {
  createGpuDisposalRegistry,
  disposeObject3DTree,
  resolveGltfLoader,
  type GltfLoaderAdapter,
  type GltfLoaderInput,
  type GpuDisposalRegistry,
} from '../scene/gltfLoaders.ts';
import { enableCastShadow } from './toyShaders.ts';

export type ToyBasketHitKind = 'basket' | 'active_toy';

export interface ToyBasketRendererOptions {
  loadGltf?: GltfLoaderInput;
}

const RIBBON_SEGMENTS = 12;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class ToyBasketRenderer {
  private readonly sim: ToyBasketSim;
  private readonly loader: GltfLoaderAdapter;
  private readonly ownedResources: GpuDisposalRegistry = createGpuDisposalRegistry();
  private readonly sourceRoots: THREE.Object3D[] = [];
  private loadPromise: Promise<void> | null = null;
  private loaded = false;
  private disposed = false;

  // Basket root + peeking toys inside rim
  private readonly basketRoot = new THREE.Group();
  private readonly basketBodyGroup = new THREE.Group();
  private readonly peekMeshes: Partial<Record<BasketToyKind, THREE.Object3D>> = {};

  // Active popped-out toy groups
  private readonly activeDuckRoot = new THREE.Group();
  private readonly activePlushRoot = new THREE.Group();
  private readonly activeJackRoot = new THREE.Group();
  private readonly jackLidPivot = new THREE.Group();
  private readonly jackCrankPivot = new THREE.Group();
  private readonly jackPuppetPivot = new THREE.Group();
  private readonly activeBalloonRoot = new THREE.Group();
  private readonly balloonWeightRoot = new THREE.Group();
  private readonly ribbonLine: THREE.Line;
  private readonly ribbonPositions: Float32Array;
  private readonly ribbonGeo: THREE.BufferGeometry;
  private readonly ribbonMat: THREE.LineBasicMaterial;

  private clock = 0;
  private readonly scratchSphere = new THREE.Sphere(new THREE.Vector3(), 0.22);
  private readonly scratchHitPt = new THREE.Vector3();

  constructor(scene: THREE.Scene, sim: ToyBasketSim, opts?: ToyBasketRendererOptions) {
    this.sim = sim;
    this.loader = resolveGltfLoader(opts?.loadGltf);

    this.basketRoot.name = 'portable_toy_basket_root';
    this.basketRoot.visible = false;
    this.basketRoot.add(this.basketBodyGroup);
    scene.add(this.basketRoot);

    this.activeDuckRoot.name = 'basket_active_squeaky_duck';
    this.activeDuckRoot.visible = false;
    scene.add(this.activeDuckRoot);

    this.activePlushRoot.name = 'basket_active_cuddle_plush';
    this.activePlushRoot.visible = false;
    scene.add(this.activePlushRoot);

    this.activeJackRoot.name = 'basket_active_jack_box';
    this.activeJackRoot.visible = false;
    // Pivots aligned to Blender glTF export coordinates (Blender +Y rear hinge -> Three.js -Z!)
    this.jackCrankPivot.position.set(0.058, 0.056, 0.0);
    this.jackLidPivot.position.set(0.0, 0.105, -0.059);
    this.jackPuppetPivot.position.set(0.0, 0.092, 0.0);
    this.activeJackRoot.add(this.jackCrankPivot, this.jackLidPivot, this.jackPuppetPivot);
    scene.add(this.activeJackRoot);

    this.activeBalloonRoot.name = 'basket_active_keepy_balloon';
    this.activeBalloonRoot.visible = false;
    scene.add(this.activeBalloonRoot);

    this.balloonWeightRoot.name = 'basket_active_balloon_weight';
    this.balloonWeightRoot.visible = false;
    scene.add(this.balloonWeightRoot);

    // 1-draw-call zero-GC balloon satin ribbon connecting star weight to balloon knot
    this.ribbonPositions = new Float32Array((RIBBON_SEGMENTS + 1) * 3);
    this.ribbonGeo = new THREE.BufferGeometry();
    this.ribbonGeo.setAttribute('position', new THREE.BufferAttribute(this.ribbonPositions, 3));
    this.ribbonMat = new THREE.LineBasicMaterial({ color: 0xffe4a0 });
    this.ribbonLine = new THREE.Line(this.ribbonGeo, this.ribbonMat);
    this.ribbonLine.name = 'basket_balloon_ribbon';
    this.ribbonLine.frustumCulled = false;
    this.ribbonLine.visible = false;
    scene.add(this.ribbonLine);
  }

  public isLoaded(): boolean {
    return this.loaded;
  }

  public load(url = 'assets/models/toy_basket.glb'): Promise<void> {
    if (this.disposed || this.loaded) return Promise.resolve();
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.loadInternal(url).finally(() => {
      this.loadPromise = null;
    });
    return this.loadPromise;
  }

  private async loadInternal(url: string): Promise<void> {
    const gltf = await this.loader.loadAsync(url);
    if (this.disposed) {
      disposeObject3DTree(gltf.scene, { registry: createGpuDisposalRegistry() });
      return;
    }
    this.sourceRoots.push(gltf.scene);

    const findClone = (nodeName: string, castShadow = true): THREE.Object3D | null => {
      const src = gltf.scene.getObjectByName(nodeName);
      if (!src) return null;
      const clone = src.clone(true);
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, 0, 0);
      clone.scale.set(1, 1, 1);
      if (castShadow) enableCastShadow(clone);
      return clone;
    };

    const shell = findClone('toy_basket_shell', true);
    if (shell) {
      this.basketBodyGroup.add(shell);
    }

    // Mount cute peeking toys right inside the wicker rim!
    const peekDuck = findClone('toy_squeaky_duck', false);
    if (peekDuck) {
      peekDuck.position.set(-0.085, 0.215, 0.055);
      peekDuck.rotation.set(0.08, 0.55, -0.1);
      peekDuck.scale.setScalar(0.95);
      this.basketBodyGroup.add(peekDuck);
      this.peekMeshes.squeaky_duck = peekDuck;
    }

    const peekPlush = findClone('toy_cuddle_plush', false);
    if (peekPlush) {
      peekPlush.position.set(-0.07, 0.205, -0.075);
      peekPlush.rotation.set(-0.06, 0.42, 0.08);
      peekPlush.scale.setScalar(0.94);
      this.basketBodyGroup.add(peekPlush);
      this.peekMeshes.cuddle_plush = peekPlush;
    }

    const peekJack = findClone('toy_jack_box_base', false);
    const peekJackLid = findClone('toy_jack_box_lid', false);
    if (peekJack) {
      const grp = new THREE.Group();
      grp.position.set(0.078, 0.19, -0.045);
      grp.rotation.set(0.05, -0.45, -0.08);
      grp.scale.setScalar(0.84);
      grp.add(peekJack);
      if (peekJackLid) {
        peekJackLid.position.set(0, 0.105, -0.059);
        grp.add(peekJackLid);
      }
      this.basketBodyGroup.add(grp);
      this.peekMeshes.jack_box = grp;
    }

    const peekBalloon = findClone('toy_keepy_balloon', false);
    if (peekBalloon) {
      peekBalloon.position.set(0.085, 0.285, 0.055);
      peekBalloon.rotation.set(0.08, -0.3, -0.14);
      peekBalloon.scale.setScalar(0.76);
      this.basketBodyGroup.add(peekBalloon);
      this.peekMeshes.keepy_balloon = peekBalloon;
    }

    // Active floor/air toys
    const duck = findClone('toy_squeaky_duck', true);
    if (duck) this.activeDuckRoot.add(duck);

    const plush = findClone('toy_cuddle_plush', true);
    if (plush) this.activePlushRoot.add(plush);

    const jackBase = findClone('toy_jack_box_base', true);
    const jackCrank = findClone('toy_jack_crank', true);
    const jackLid = findClone('toy_jack_box_lid', true);
    const jackPuppet = findClone('toy_jack_puppet', true);
    if (jackBase) this.activeJackRoot.add(jackBase);
    if (jackCrank) this.jackCrankPivot.add(jackCrank);
    if (jackLid) this.jackLidPivot.add(jackLid);
    if (jackPuppet) this.jackPuppetPivot.add(jackPuppet);

    const balloon = findClone('toy_keepy_balloon', true);
    if (balloon) this.activeBalloonRoot.add(balloon);

    const weight = findClone('toy_balloon_weight', true);
    if (weight) this.balloonWeightRoot.add(weight);

    this.loaded = true;
  }

  public sync(dt: number): void {
    if (this.disposed) return;
    this.clock += Math.min(dt, 0.05);

    const sim = this.sim;
    const basketVisible = this.loaded && sim.placed && sim.placementMode !== 'hidden';
    this.basketRoot.visible = basketVisible;

    if (basketVisible) {
      this.basketRoot.position.set(sim.basketX, sim.basketY, sim.basketZ);
      this.basketRoot.rotation.set(0, sim.basketYaw, 0);

      const bloom = evaluateBloomScale(sim.basketBloomAge);
      if (sim.basketWiggleTimer > 0) {
        // <= 1.18 Hz damped wiggle (strictly below 1.5 Hz photosensitive ceiling!)
        const t = sim.basketWiggleTimer / 0.85;
        const wiggle = Math.sin(t * Math.PI * 2.0) * 0.11 * t;
        const sy = clamp(1 - Math.abs(wiggle) * 0.9, 0.84, 1.16);
        const sxz = 1 / Math.sqrt(sy);
        this.basketBodyGroup.scale.set(bloom * sxz, bloom * sy, bloom * sxz);
        this.basketBodyGroup.rotation.z = wiggle;
      } else {
        this.basketBodyGroup.scale.setScalar(bloom);
        this.basketBodyGroup.rotation.z = 0;
      }

      // Hide whichever toy is currently popped out so kids see it physically leave the basket!
      const outKind = sim.hasActiveToy() ? sim.activeKind : null;
      if (this.peekMeshes.squeaky_duck) {
        this.peekMeshes.squeaky_duck.visible = outKind !== 'squeaky_duck';
      }
      if (this.peekMeshes.cuddle_plush) {
        this.peekMeshes.cuddle_plush.visible = outKind !== 'cuddle_plush';
      }
      if (this.peekMeshes.jack_box) {
        this.peekMeshes.jack_box.visible = outKind !== 'jack_box';
      }
      if (this.peekMeshes.keepy_balloon) {
        this.peekMeshes.keepy_balloon.visible = outKind !== 'keepy_balloon';
        if (this.peekMeshes.keepy_balloon.visible) {
          // Gentle <= 0.85 Hz balloon bob peeking over rim!
          this.peekMeshes.keepy_balloon.position.y = 0.285 + Math.sin(this.clock * 3.4) * 0.016;
          this.peekMeshes.keepy_balloon.rotation.z = -0.14 + Math.sin(this.clock * 2.2) * 0.06;
        }
      }
    }

    // Active popped-out toys
    const active = this.loaded && sim.hasActiveToy() ? sim.activeKind : null;
    this.activeDuckRoot.visible = active === 'squeaky_duck';
    this.activePlushRoot.visible = active === 'cuddle_plush';
    this.activeJackRoot.visible = active === 'jack_box';
    this.activeBalloonRoot.visible = active === 'keepy_balloon';
    this.balloonWeightRoot.visible = active === 'keepy_balloon';
    this.ribbonLine.visible = active === 'keepy_balloon';

    if (!active) return;

    const bloom = evaluateBloomScale(sim.bloomAge);
    const sy = clamp(1 - sim.squash, 0.65, 1.35);
    const sxz = 1 / Math.sqrt(sy);

    if (active === 'squeaky_duck') {
      this.activeDuckRoot.position.set(sim.x, sim.y, sim.z);
      const wobble =
        sim.phase === 'carried' ? Math.sin(sim.duckWobblePhase) * 0.28 : Math.sin(sim.duckWobblePhase) * 0.08;
      this.activeDuckRoot.rotation.set(0, sim.yaw, wobble);
      this.activeDuckRoot.scale.set(bloom * sxz, bloom * sy, bloom * sxz);
    } else if (active === 'cuddle_plush') {
      this.activePlushRoot.position.set(sim.x, sim.y, sim.z);
      const cuddlePulse = sim.plushCuddlePulse > 0 ? Math.sin(sim.plushCuddlePulse * Math.PI * 2) * 0.08 : 0;
      const py = clamp(sy - cuddlePulse, 0.72, 1.28);
      const pxz = 1 / Math.sqrt(py);
      this.activePlushRoot.rotation.set(sim.phase === 'carried' ? 0.35 : 0, sim.yaw, 0);
      this.activePlushRoot.scale.set(bloom * pxz, bloom * py, bloom * pxz);
    } else if (active === 'jack_box') {
      this.activeJackRoot.position.set(sim.x, sim.y, sim.z);
      const windJitter =
        sim.jackPhase === 'winding' ? Math.sin(this.clock * 7.8) * (0.02 + sim.jackWindProgress * 0.055) : 0;
      this.activeJackRoot.rotation.set(0, sim.yaw, windJitter);
      this.activeJackRoot.scale.set(bloom * sxz, bloom * sy, bloom * sxz);

      this.jackCrankPivot.rotation.set(sim.jackCrankAngle, 0, 0);
      // Hinged at rear (-Z): negative X rotation swings lid (+Z front) cleanly up & back!
      this.jackLidPivot.rotation.set(-sim.jackLidAngle, 0, 0);

      const pupVisible = sim.jackPuppetHeight > 0.02;
      this.jackPuppetPivot.visible = pupVisible;
      if (pupVisible) {
        const sway = Math.sin(sim.jackPuppetSwayPhase) * 0.14;
        this.jackPuppetPivot.scale.set(1, Math.max(0.05, sim.jackPuppetHeight), 1);
        this.jackPuppetPivot.rotation.set(sway * 0.45, 0, sway);
      }
    } else if (active === 'keepy_balloon') {
      this.activeBalloonRoot.position.set(sim.x, sim.y, sim.z);
      const tiltX = clamp(sim.vz * 0.18, -0.26, 0.26);
      const tiltZ = clamp(-sim.vx * 0.18, -0.26, 0.26);
      this.activeBalloonRoot.rotation.set(tiltX, Math.sin(sim.balloonBobPhase * 0.5) * 0.25, tiltZ);
      this.activeBalloonRoot.scale.set(bloom * sxz, bloom * sy, bloom * sxz);

      this.balloonWeightRoot.position.set(sim.balloonAnchorX, sim.balloonAnchorY, sim.balloonAnchorZ);
      this.balloonWeightRoot.scale.setScalar(bloom);

      // Update flexing satin ribbon zero-GC from star eyelet to balloon knot
      const ax = sim.balloonAnchorX;
      const ay = sim.balloonAnchorY + 0.022;
      const az = sim.balloonAnchorZ;
      const bx = sim.x;
      const by = sim.y + 0.008;
      const bz = sim.z;
      const posAttr = this.ribbonGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
        const t = i / RIBBON_SEGMENTS;
        const sag = Math.sin(t * Math.PI) * 0.045;
        const curl = Math.sin(t * Math.PI * 2 + this.clock * 2.4) * 0.012 * Math.sin(t * Math.PI);
        const idx = i * 3;
        this.ribbonPositions[idx] = ax + (bx - ax) * t + curl;
        this.ribbonPositions[idx + 1] = ay + (by - ay) * t - sag;
        this.ribbonPositions[idx + 2] = az + (bz - az) * t + curl * 0.6;
      }
      posAttr.needsUpdate = true;
    }
  }

  /** Zero-GC ray hit-test for Desktop clicks, Tablet/iOS taps, and Quest 3 ray pinches. */
  public hitTestRay(raycaster: THREE.Raycaster): ToyBasketHitKind | null {
    const sim = this.sim;
    // Test active popped-out toy first so clicking the toy near the basket hits the toy!
    if (this.loaded && sim.hasActiveToy()) {
      const r = this.getActiveToyHitRadius();
      const yOff = sim.activeKind === 'keepy_balloon' ? 0.105 : 0.065;
      this.scratchSphere.center.set(sim.x, sim.y + yOff, sim.z);
      this.scratchSphere.radius = r;
      if (raycaster.ray.intersectSphere(this.scratchSphere, this.scratchHitPt)) {
        return 'active_toy';
      }
    }

    if (this.loaded && sim.placed && sim.placementMode !== 'hidden') {
      this.scratchSphere.center.set(sim.basketX, sim.basketY + 0.17, sim.basketZ);
      this.scratchSphere.radius = TOY_BASKET_RADIUS + 0.06;
      if (raycaster.ray.intersectSphere(this.scratchSphere, this.scratchHitPt)) {
        return 'basket';
      }
    }
    return null;
  }

  /** Zero-GC 3D proximity poke test for Quest 3 bare-hand fingertip pokes! */
  public hitTestPoint(worldPoint: THREE.Vector3): ToyBasketHitKind | null {
    const sim = this.sim;
    if (this.loaded && sim.hasActiveToy()) {
      const r = this.getActiveToyHitRadius() + 0.03;
      const yOff = sim.activeKind === 'keepy_balloon' ? 0.105 : 0.065;
      const d = Math.hypot(worldPoint.x - sim.x, worldPoint.y - (sim.y + yOff), worldPoint.z - sim.z);
      if (d <= r) return 'active_toy';
    }
    if (this.loaded && sim.placed && sim.placementMode !== 'hidden') {
      const d = Math.hypot(
        worldPoint.x - sim.basketX,
        worldPoint.y - (sim.basketY + 0.18),
        worldPoint.z - sim.basketZ,
      );
      if (d <= TOY_BASKET_RADIUS + 0.07) return 'basket';
    }
    return null;
  }

  private getActiveToyHitRadius(): number {
    switch (this.sim.activeKind) {
      case 'keepy_balloon':
        return BALLOON_RADIUS + 0.07;
      case 'jack_box':
        return JACK_BOX_RADIUS + 0.065;
      case 'cuddle_plush':
        return CUDDLE_PLUSH_RADIUS + 0.06;
      case 'squeaky_duck':
      case null:
        return SQUEAKY_DUCK_RADIUS + 0.06;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.basketRoot.removeFromParent();
    this.activeDuckRoot.removeFromParent();
    this.activePlushRoot.removeFromParent();
    this.activeJackRoot.removeFromParent();
    this.activeBalloonRoot.removeFromParent();
    this.balloonWeightRoot.removeFromParent();
    this.ribbonLine.removeFromParent();

    this.ribbonGeo.dispose();
    this.ribbonMat.dispose();
    for (let i = 0; i < this.sourceRoots.length; i++) {
      disposeObject3DTree(this.sourceRoots[i], { registry: this.ownedResources });
    }
    this.sourceRoots.length = 0;
  }
}
