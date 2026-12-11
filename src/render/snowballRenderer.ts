import * as THREE from 'three';
import {
  BASE_SNOWBALL_RADIUS,
  MAX_FROST_PATCHES,
  MAX_SNOWBALLS,
  type SnowballSim,
} from '../core/snowballs.ts';
import type { ToyManager } from './toys.ts';

function enableSnowShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Zero-GC Three.js renderer for Winter Snowballs, melting floor Frost Patches,
 * and the 3-stage Build-a-Snowman Mini AR Snowman!
 */
export class SnowballRenderer {
  public readonly root = new THREE.Group();
  private readonly snowballMeshes: THREE.Object3D[] = [];
  private readonly patchMeshes: THREE.Mesh[] = [];
  private readonly snowmanGroup = new THREE.Group();
  private readonly snowmanBase: THREE.Group;
  private readonly snowmanTorso: THREE.Group;
  private readonly snowmanHead: THREE.Group;
  private readonly buildRing: THREE.Mesh;
  private readonly buildRingMat: THREE.MeshBasicMaterial;
  private clock = 0;

  constructor(scene: THREE.Scene, toys: ToyManager) {
    this.root.name = 'winter_snowball_renderer';

    // 1. Pre-allocate 4 snowball meshes cloned from Blender's `toy_snowball`
    for (let i = 0; i < MAX_SNOWBALLS; i++) {
      const mesh = toys.cloneIcon('snowball');
      mesh.name = `winter_snowball_${i}`;
      mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = false;
        }
      });
      mesh.visible = false;
      this.root.add(mesh);
      this.snowballMeshes.push(mesh);
    }

    // 2. Pre-allocate 6 soft melting translucent snow-splat floor patches
    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = 64;
    patchCanvas.height = 64;
    const ctx = patchCanvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0.0, 'rgba(245, 252, 255, 0.92)');
      grad.addColorStop(0.55, 'rgba(210, 238, 255, 0.56)');
      grad.addColorStop(1.0, 'rgba(200, 235, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    const patchTex = new THREE.CanvasTexture(patchCanvas);
    const patchGeo = new THREE.PlaneGeometry(1, 1);
    patchGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_FROST_PATCHES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: patchTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(patchGeo, mat);
      mesh.name = `winter_frost_patch_${i}`;
      mesh.visible = false;
      this.root.add(mesh);
      this.patchMeshes.push(mesh);
    }

    // 3. Build adorable 3-Stage Mini AR Snowman (~34 cm tall!)
    // Prefer Cycles-baked KTX2 meshes from `toys.glb` (3 draw calls total instead of 10 primitives!).
    this.snowmanGroup.name = 'winter_mini_snowman';
    this.snowmanGroup.visible = false;

    const sculptedStage1 = toys.cloneExtraProp('snowman_stage_1');
    const sculptedStage2 = toys.cloneExtraProp('snowman_stage_2');
    const sculptedStage3 = toys.cloneExtraProp('snowman_stage_3');

    this.snowmanBase = new THREE.Group();
    this.snowmanTorso = new THREE.Group();
    this.snowmanHead = new THREE.Group();

    if (sculptedStage1 && sculptedStage2 && sculptedStage3) {
      enableSnowShadows(sculptedStage1);
      enableSnowShadows(sculptedStage2);
      enableSnowShadows(sculptedStage3);
      this.snowmanBase.add(sculptedStage1);
      this.snowmanTorso.add(sculptedStage2);
      this.snowmanHead.add(sculptedStage3);
      this.snowmanGroup.add(this.snowmanBase, this.snowmanTorso, this.snowmanHead);
    } else {
      const snowMat = new THREE.MeshStandardMaterial({
        color: 0xf4fbff,
        emissive: 0xc2e9ff,
        emissiveIntensity: 0.18,
        roughness: 0.68,
      });
      const coalMat = new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.4 });
      const carrotMat = new THREE.MeshStandardMaterial({
        color: 0xff7b29,
        emissive: 0xd95610,
        emissiveIntensity: 0.25,
        roughness: 0.45,
      });
      const twigMat = new THREE.MeshStandardMaterial({ color: 0x6e472b, roughness: 0.8 });
      const scarfMat = new THREE.MeshStandardMaterial({
        color: 0xd92332,
        emissive: 0x8a121c,
        emissiveIntensity: 0.15,
        roughness: 0.72,
      });

      // Stage 1: Plump base snow mound
      const baseBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 2), snowMat);
      baseBall.position.set(0, 0.092, 0);
      baseBall.scale.set(1.06, 0.88, 1.06);
      baseBall.castShadow = true;
      baseBall.receiveShadow = true;
      this.snowmanBase.add(baseBall);
      this.snowmanGroup.add(this.snowmanBase);

      // Stage 2: Mid torso + instanced coal buttons + cute twig stick arms
      const dummy = new THREE.Object3D();
      const midBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.082, 2), snowMat);
      midBall.position.set(0, 0.21, 0);
      midBall.castShadow = true;
      midBall.receiveShadow = true;
      const btnGeo = new THREE.SphereGeometry(0.011, 8, 6);
      const buttonsMesh = new THREE.InstancedMesh(btnGeo, coalMat, 2);
      dummy.position.set(0, 0.23, 0.078);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      buttonsMesh.setMatrixAt(0, dummy.matrix);
      dummy.position.set(0, 0.19, 0.081);
      dummy.updateMatrix();
      buttonsMesh.setMatrixAt(1, dummy.matrix);
      buttonsMesh.instanceMatrix.needsUpdate = true;
      const armGeo = new THREE.CylinderGeometry(0.006, 0.008, 0.13, 6);
      const armL = new THREE.Mesh(armGeo, twigMat);
      armL.position.set(0.11, 0.235, 0);
      armL.rotation.z = -1.05;
      armL.castShadow = true;
      const armR = new THREE.Mesh(armGeo, twigMat);
      armR.position.set(-0.11, 0.235, 0);
      armR.rotation.z = 1.05;
      armR.castShadow = true;
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.014, 8, 20), scarfMat);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.set(0, 0.275, 0);
      scarf.receiveShadow = true;
      const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.065, 0.012), scarfMat);
      scarfTail.position.set(0.042, 0.242, 0.056);
      scarfTail.rotation.z = -0.25;
      this.snowmanTorso.add(midBall, buttonsMesh, armL, armR, scarf, scarfTail);
      this.snowmanGroup.add(this.snowmanTorso);

      // Stage 3: Smiling head + instanced coal eyes/smile + bright orange carrot nose
      const headBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.062, 2), snowMat);
      headBall.position.set(0, 0.325, 0);
      headBall.castShadow = true;
      headBall.receiveShadow = true;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.055, 8), carrotMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 0.322, 0.082);
      const coalDotGeo = new THREE.SphereGeometry(0.0055, 7, 6);
      const faceCoalMesh = new THREE.InstancedMesh(coalDotGeo, coalMat, 7);
      dummy.position.set(0.022, 0.34, 0.054);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1.55);
      dummy.updateMatrix();
      faceCoalMesh.setMatrixAt(0, dummy.matrix);
      dummy.position.set(-0.022, 0.34, 0.054);
      dummy.updateMatrix();
      faceCoalMesh.setMatrixAt(1, dummy.matrix);
      dummy.scale.setScalar(1.0);
      let smileIdx = 2;
      for (let i = -2; i <= 2; i++) {
        dummy.position.set(i * 0.011, 0.303 + i * i * 0.0018, 0.057 - Math.abs(i) * 0.003);
        dummy.updateMatrix();
        faceCoalMesh.setMatrixAt(smileIdx++, dummy.matrix);
      }
      faceCoalMesh.instanceMatrix.needsUpdate = true;
      this.snowmanHead.add(headBall, faceCoalMesh, nose);
      this.snowmanGroup.add(this.snowmanHead);
    }

    // Gentle glowing frosty ring while incomplete (Stage 1–2) inviting kids to toss another snowball!
    const ringGeo = new THREE.RingGeometry(0.14, 0.185, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.buildRingMat = new THREE.MeshBasicMaterial({
      color: 0x9ce0ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.buildRing = new THREE.Mesh(ringGeo, this.buildRingMat);
    this.buildRing.position.set(0, 0.007, 0);
    this.snowmanGroup.add(this.buildRing);

    this.root.add(this.snowmanGroup);
    scene.add(this.root);
  }

  public sync(sim: SnowballSim, dt: number): void {
    this.clock += dt;

    // 1. Sync active snowballs
    for (let i = 0; i < sim.snowballs.length; i++) {
      const s = sim.snowballs[i];
      const mesh = this.snowballMeshes[i];
      if (!mesh) continue;
      mesh.visible = s.active;
      if (!s.active) continue;
      mesh.position.set(s.x, s.y, s.z);
      const scale = Math.max(0.5, s.radius / BASE_SNOWBALL_RADIUS);
      mesh.scale.setScalar(scale);
      mesh.rotation.set(s.spinX, 0, s.spinZ);
    }

    // 2. Sync melting floor frost patches
    for (let i = 0; i < sim.frostPatches.length; i++) {
      const p = sim.frostPatches[i];
      const mesh = this.patchMeshes[i];
      if (!mesh) continue;
      mesh.visible = p.active;
      if (!p.active) continue;
      mesh.position.set(p.x, p.y, p.z);
      const t = Math.max(0, Math.min(1, p.age / Math.max(0.1, p.life)));
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t * t) * 0.75;
      const shrink = 1 - t * 0.25;
      mesh.scale.setScalar(p.radius * 2.1 * shrink);
    }

    // 3. Sync 3-stage Mini AR Snowman
    const sm = sim.snowman;
    this.snowmanGroup.visible = sm.active && !sm.smashed;
    if (this.snowmanGroup.visible) {
      this.snowmanGroup.position.set(sm.x, sm.y, sm.z);
      this.snowmanGroup.rotation.y = sm.yaw;
      const bounce = 1 + Math.sin(sm.popPulse * Math.PI) * 0.22;
      this.snowmanGroup.scale.set(bounce, 1 + Math.sin(sm.popPulse * Math.PI) * 0.28, bounce);
      this.snowmanBase.visible = sm.stage >= 1;
      this.snowmanTorso.visible = sm.stage >= 2;
      this.snowmanHead.visible = sm.stage >= 3;
      this.buildRing.visible = sm.stage < 3;
      if (this.buildRing.visible) {
        const pulse = 1 + Math.sin(this.clock * 4.5) * 0.1;
        this.buildRing.scale.set(pulse, 1, pulse);
        this.buildRingMat.opacity = 0.35 + Math.sin(this.clock * 4.5) * 0.2;
      }
    }
  }
}
