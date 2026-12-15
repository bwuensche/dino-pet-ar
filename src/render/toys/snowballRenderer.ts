import * as THREE from 'three';
import {
  BASE_SNOWBALL_RADIUS,
  MAX_FROST_PATCHES,
  MAX_SNOWBALLS,
  type SnowballSim,
} from '../../core/sims/snowballSim.ts';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { createGpuDisposalRegistry, disposeObject3DTree } from '../scene/gltfLoaders.ts';
import type { SharedPrototypeRegistry } from '../scene/sharedPrototypeRegistry.ts';
import { enableCastShadow, rollObjectByVelocity } from './toyShaders.ts';

/**
 * 1-draw-call Instanced crystalline frost-lace floor shader (zero CanvasTexture!).
 * Renders a delicate 6-fold dendritic frost patch that organically melts inward from its tips.
 */
function createInstancedFrostPatchMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aMelt;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vMelt;
      varying float vSeed;

      void main() {
        vUv = uv;
        vMelt = aMelt;
        vSeed = aSeed;
        vec4 worldPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          worldPos = instanceMatrix * worldPos;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vMelt;
      varying float vSeed;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x) + vSeed;
        // 6-fold snowflake crystal arms + secondary filigree branches
        float arms6 = 0.5 + 0.5 * cos(ang * 6.0);
        float arms12 = 0.5 + 0.5 * cos(ang * 12.0 + r * 7.0);
        float crystalEdge = 0.72 + 0.20 * pow(arms6, 1.4) + 0.08 * arms12;
        float meltRadius = mix(crystalEdge, 0.14, vMelt * vMelt);
        float mask = 1.0 - smoothstep(meltRadius - 0.24, meltRadius, r);
        if (mask < 0.01) discard;

        // Subtle icy starlight sparkle along crystalline ridges (calm <= 1.0 Hz)
        float ridge = smoothstep(0.55, 0.98, arms6) * smoothstep(0.15, 0.75, r);
        float glint = 0.5 + 0.5 * sin(uTime * 3.8 + vSeed * 5.0 + r * 9.0);
        vec3 coreCol = mix(vec3(0.76, 0.92, 1.0), vec3(0.97, 0.99, 1.0), mask);
        coreCol += vec3(0.18, 0.24, 0.30) * ridge * glint;

        float alpha = mask * (1.0 - vMelt * vMelt) * (0.76 + 0.16 * ridge);
        gl_FragColor = vec4(coreCol, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/**
 * Zero-GC Three.js renderer for Winter Snowballs, 1-draw-call Instanced melting Frost Patches,
 * and the 3-stage Build-a-Snowman Mini AR Snowman!
 */
export class SnowballRenderer {
  public readonly root = new THREE.Group();
  private readonly snowballMeshes: THREE.Object3D[] = [];
  private readonly snowballLastIds: number[] = Array(MAX_SNOWBALLS).fill(-1);
  private readonly patchInstanced: THREE.InstancedMesh;
  private readonly patchMat: THREE.ShaderMaterial;
  private readonly patchMeltAttr: THREE.InstancedBufferAttribute;
  private readonly patchSeedAttr: THREE.InstancedBufferAttribute;
  private readonly patchDummy = new THREE.Object3D();
  private readonly scratchZero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly scratchAxis = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly snowmanGroup = new THREE.Group();
  private readonly snowmanBase: THREE.Group;
  private readonly snowmanTorso: THREE.Group;
  private readonly snowmanHead: THREE.Group;
  private readonly snowmanStageGroups: readonly [THREE.Group, THREE.Group, THREE.Group];
  private accessoryShadowsEnabled = true;
  private sculptedSnowmanMounted = false;
  private disposed = false;
  private readonly stageBloom: [number, number, number] = [0, 0, 0];
  private lastSnowmanStage = 0;
  private readonly prototypes: SharedPrototypeRegistry;
  private readonly sim: SnowballSim | null;
  private readonly buildRing: THREE.Mesh;
  private readonly buildRingMat: THREE.MeshBasicMaterial;
  private clock = 0;

  constructor(scene: THREE.Scene, prototypes: SharedPrototypeRegistry, sim: SnowballSim | null = null) {
    this.prototypes = prototypes;
    this.sim = sim;
    this.root.name = 'winter_snowball_renderer';

    // 1. Pre-allocate 4 snowball meshes cloned from Blender's `toy_snowball`
    for (let i = 0; i < MAX_SNOWBALLS; i++) {
      const mesh = prototypes.cloneToyIcon('snowball');
      mesh.name = `winter_snowball_${i}`;
      enableCastShadow(mesh, false);
      mesh.visible = false;
      this.root.add(mesh);
      this.snowballMeshes.push(mesh);
    }

    // 2. Pre-allocate 1-draw-call InstancedMesh for 6 crystalline melting snow-splat floor patches!
    const patchGeo = new THREE.PlaneGeometry(1, 1);
    patchGeo.rotateX(-Math.PI / 2);
    const meltArr = new Float32Array(MAX_FROST_PATCHES);
    const seedArr = new Float32Array(MAX_FROST_PATCHES);
    for (let i = 0; i < MAX_FROST_PATCHES; i++) {
      meltArr[i] = 1;
      seedArr[i] = i * 1.13;
    }
    this.patchMeltAttr = new THREE.InstancedBufferAttribute(meltArr, 1);
    this.patchMeltAttr.setUsage(THREE.DynamicDrawUsage);
    this.patchSeedAttr = new THREE.InstancedBufferAttribute(seedArr, 1);
    patchGeo.setAttribute('aMelt', this.patchMeltAttr);
    patchGeo.setAttribute('aSeed', this.patchSeedAttr);

    this.patchMat = createInstancedFrostPatchMaterial();
    this.patchInstanced = new THREE.InstancedMesh(patchGeo, this.patchMat, MAX_FROST_PATCHES);
    this.patchInstanced.name = 'winter_frost_patches_instanced';
    this.patchInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.patchInstanced.frustumCulled = false;
    this.patchInstanced.visible = false;
    for (let i = 0; i < MAX_FROST_PATCHES; i++) {
      this.patchInstanced.setMatrixAt(i, this.scratchZero);
    }
    this.patchInstanced.instanceMatrix.needsUpdate = true;
    this.root.add(this.patchInstanced);

    // 3. Build adorable 3-Stage Mini AR Snowman (~34 cm tall!)
    // Prefer Cycles-baked KTX2 meshes from `toys.glb` (3 draw calls total instead of 10 primitives!).
    this.snowmanGroup.name = 'winter_mini_snowman';
    this.snowmanGroup.visible = false;

    const sculptedStage1 = prototypes.cloneProp('snowman_stage_1');
    const sculptedStage2 = prototypes.cloneProp('snowman_stage_2');
    const sculptedStage3 = prototypes.cloneProp('snowman_stage_3');

    this.snowmanBase = new THREE.Group();
    this.snowmanTorso = new THREE.Group();
    this.snowmanHead = new THREE.Group();

    if (sculptedStage1 && sculptedStage2 && sculptedStage3) {
      enableCastShadow(sculptedStage1, true);
      enableCastShadow(sculptedStage2, true);
      enableCastShadow(sculptedStage3, true);
      this.snowmanBase.add(sculptedStage1);
      this.snowmanTorso.add(sculptedStage2);
      this.snowmanHead.add(sculptedStage3);
      this.snowmanGroup.add(this.snowmanBase, this.snowmanTorso, this.snowmanHead);
      this.sculptedSnowmanMounted = true;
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
    this.snowmanStageGroups = [this.snowmanBase, this.snowmanTorso, this.snowmanHead];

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

  public setAccessoryShadowsEnabled(enabled: boolean): void {
    if (this.accessoryShadowsEnabled === enabled) return;
    this.accessoryShadowsEnabled = enabled;
    const applyCast = (obj: THREE.Object3D): void => {
      obj.traverse((c) => {
        if (c instanceof THREE.Mesh) c.castShadow = enabled;
      });
    };
    for (let i = 0; i < this.snowballMeshes.length; i++) applyCast(this.snowballMeshes[i]);
    for (let i = 0; i < this.snowmanStageGroups.length; i++) applyCast(this.snowmanStageGroups[i]);
  }

  /** Upgrades fallback snowman geometry to sculpted KTX2 meshes once deferred `toys.glb` finishes loading. */
  public mountPrototypes(): void {
    if (this.disposed || this.sculptedSnowmanMounted) return;
    const s1 = this.prototypes.cloneProp('snowman_stage_1');
    const s2 = this.prototypes.cloneProp('snowman_stage_2');
    const s3 = this.prototypes.cloneProp('snowman_stage_3');
    if (!s1 || !s2 || !s3) return;
    const reg = createGpuDisposalRegistry();
    this.prototypes.seedOwnedResources(reg);
    for (const grp of this.snowmanStageGroups) {
      while (grp.children.length > 0) {
        const child = grp.children[grp.children.length - 1];
        grp.remove(child);
        disposeObject3DTree(child, { registry: reg });
      }
    }
    const applyStageShadows = (obj: THREE.Object3D): void => {
      obj.traverse((c) => {
        if (c instanceof THREE.Mesh) {
          c.castShadow = this.accessoryShadowsEnabled;
          c.receiveShadow = true;
        }
      });
    };
    applyStageShadows(s1);
    applyStageShadows(s2);
    applyStageShadows(s3);
    this.snowmanBase.add(s1);
    this.snowmanTorso.add(s2);
    this.snowmanHead.add(s3);
    this.sculptedSnowmanMounted = true;
  }

  public sync(dt: number, sim: SnowballSim | null = this.sim): void {
    if (!sim) return;
    this.clock += dt;
    this.patchMat.uniforms.uTime.value = this.clock;

    // 1. Sync active snowballs with elastic spawn bloom + true world-axis no-slip quaternion roll!
    for (let i = 0; i < sim.snowballs.length; i++) {
      const s = sim.snowballs[i];
      const mesh = this.snowballMeshes[i];
      if (!mesh) continue;
      mesh.visible = s.active;
      if (!s.active) {
        this.snowballLastIds[i] = -1;
        continue;
      }
      if (this.snowballLastIds[i] !== s.id) {
        this.snowballLastIds[i] = s.id;
        mesh.quaternion.identity();
      }
      mesh.position.set(s.x, s.y, s.z);
      const bloom = evaluateBloomScale(Math.min(1, s.age / 0.24));
      const baseScale = Math.max(0.5, s.radius / BASE_SNOWBALL_RADIUS) * bloom;
      mesh.scale.setScalar(baseScale);

      // True world-axis quaternion rolling proportional to horizontal distance / radius (zero gimbal wobble!)
      rollObjectByVelocity(
        mesh,
        s.vx,
        s.vz,
        dt,
        Math.max(0.03, s.radius),
        this.scratchAxis,
        this.scratchQuat,
      );
    }

    // 2. Sync 1-draw-call Instanced crystalline melting floor frost patches
    let anyPatch = false;
    for (let i = 0; i < MAX_FROST_PATCHES; i++) {
      const p = sim.frostPatches[i];
      if (!p || !p.active) {
        this.patchInstanced.setMatrixAt(i, this.scratchZero);
        this.patchMeltAttr.setX(i, 1);
        continue;
      }
      anyPatch = true;
      const t = Math.max(0, Math.min(1, p.age / Math.max(0.1, p.life)));
      const spawnPop = evaluateBloomScale(Math.min(1, p.age / 0.22));
      const diameter = p.radius * 2.25 * spawnPop;
      this.patchDummy.position.set(p.x, p.y, p.z);
      this.patchDummy.rotation.set(0, i * 1.13, 0);
      this.patchDummy.scale.set(diameter, 1, diameter);
      this.patchDummy.updateMatrix();
      this.patchInstanced.setMatrixAt(i, this.patchDummy.matrix);
      this.patchMeltAttr.setX(i, t);
    }
    this.patchInstanced.visible = anyPatch;
    if (anyPatch) {
      this.patchInstanced.instanceMatrix.needsUpdate = true;
      this.patchMeltAttr.needsUpdate = true;
    }

    // 3. Sync 3-stage Mini AR Snowman with per-stage elastic bloom + volume-preserving squash-and-stretch!
    const sm = sim.snowman;
    this.snowmanGroup.visible = sm.active && !sm.smashed;
    if (!this.snowmanGroup.visible) {
      this.lastSnowmanStage = 0;
      this.stageBloom[0] = 0;
      this.stageBloom[1] = 0;
      this.stageBloom[2] = 0;
      return;
    }
    if (sm.stage > this.lastSnowmanStage) {
      for (let st = this.lastSnowmanStage; st < sm.stage; st++) {
        this.stageBloom[st] = 0.001;
      }
    }
    this.lastSnowmanStage = sm.stage;

    this.snowmanGroup.position.set(sm.x, sm.y, sm.z);
    this.snowmanGroup.rotation.y = sm.yaw;
    // Volume-preserving squash-and-stretch during stage-build popPulse!
    const stretchY = 1 + Math.sin(sm.popPulse * Math.PI * 1.5) * 0.22;
    const squashXZ = 1 / Math.sqrt(Math.max(0.55, stretchY));
    this.snowmanGroup.scale.set(squashXZ, stretchY, squashXZ);

    for (let st = 0; st < 3; st++) {
      const stageGroup = this.snowmanStageGroups[st];
      const visible = sm.stage >= st + 1;
      stageGroup.visible = visible;
      if (visible) {
        if (this.stageBloom[st] < 1) {
          this.stageBloom[st] = Math.min(1, this.stageBloom[st] + dt / 0.36);
        }
        const s = evaluateBloomScale(this.stageBloom[st]);
        stageGroup.scale.setScalar(Math.max(0.001, s));
      } else {
        this.stageBloom[st] = 0;
      }
    }
    this.buildRing.visible = sm.stage < 3;
    if (this.buildRing.visible) {
      const pulse = 1 + Math.sin(this.clock * 4.5) * 0.1;
      this.buildRing.scale.set(pulse, 1, pulse);
      this.buildRingMat.opacity = 0.35 + Math.sin(this.clock * 4.5) * 0.2;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.prototypes.releaseDeferredToyIcons(this.root);
    const registry = createGpuDisposalRegistry();
    this.prototypes.seedOwnedResources(registry);
    disposeObject3DTree(this.root, { registry, detachFromParent: true });
    this.root.clear();
  }
}
