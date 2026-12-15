/**
 * Interactive 3D Living Room Toy Props Renderer (`src/render/scene/livingRoomToyProps.ts`).
 *
 * Owns binding & zero-GC per-frame presentation of the 3 sculpted interactive living room props:
 *  1. Storybook Floor Mirror (`room_floor_mirror` + real-time Three.js `Reflector` planar mirror
 *     + tap-only sparkle sheen overlay — renders only while 3D Living Room is visible!)
 *  2. 4-Cube Knock-Down Wooden Block Tower (`room_block_0..3` tumble bounce & staggered spring restack)
 *  3. Hanging Starlight Wind-Chime Mobile (`room_wind_mobile` smooth spin & damped <= 1.2 Hz pendulum tilt)
 */

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { LivingRoomController, LivingRoomHotspotKind } from '../../core/gameplay/livingRoom.ts';

const MIRROR_GLINT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIRROR_GLINT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uShimmer;
  varying vec2 vUv;

  void main() {
    float diag = vUv.x * 0.85 + vUv.y * 0.55;
    float sweepPos = fract(uTime * 0.62) * 1.5 - 0.25;
    float sweep = smoothstep(0.15, 0.0, abs(diag - sweepPos)) * uShimmer * 0.52;
    float edgeGlow = (1.0 - smoothstep(0.0, 0.14, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)))) * uShimmer * 0.25;
    float alpha = clamp(sweep + edgeGlow, 0.0, 0.65);
    gl_FragColor = vec4(1.0, 0.98, 0.92, alpha);
  }
`;

export type HotspotRegisterFn = (
  obj: THREE.Object3D,
  kind: LivingRoomHotspotKind,
  variant: 'left' | 'right',
) => void;

export class LivingRoomToyProps {
  private floorMirrorObj: THREE.Object3D | null = null;
  private readonly blockObjs: (THREE.Object3D | null)[] = [null, null, null, null];
  private windMobileObj: THREE.Object3D | null = null;

  private mirrorReflector: Reflector | null = null;
  private mirrorShimmerMesh: THREE.Mesh | null = null;
  private readonly mirrorUniforms = {
    uTime: { value: 0 },
    uShimmer: { value: 0 },
  };

  public bindFromScene(
    scene: THREE.Object3D,
    restPositions: Map<THREE.Object3D, THREE.Vector3>,
    restRotations: Map<THREE.Object3D, THREE.Euler>,
    restScales: Map<THREE.Object3D, THREE.Vector3>,
    registerHotspot: HotspotRegisterFn,
  ): void {
    this.floorMirrorObj = scene.getObjectByName('room_floor_mirror') ?? null;
    this.windMobileObj = scene.getObjectByName('room_wind_mobile') ?? null;
    for (let i = 0; i < 4; i++) {
      this.blockObjs[i] = scene.getObjectByName(`room_block_${i}`) ?? null;
    }

    const tracked: (THREE.Object3D | null)[] = [this.floorMirrorObj, this.windMobileObj, ...this.blockObjs];
    for (let i = 0; i < tracked.length; i++) {
      const obj = tracked[i];
      if (!obj) continue;
      restPositions.set(obj, obj.position.clone());
      restRotations.set(obj, obj.rotation.clone());
      restScales.set(obj, obj.scale.clone());
    }

    if (this.floorMirrorObj) {
      this.attachMirrorReflector(this.floorMirrorObj);
      registerHotspot(this.floorMirrorObj, 'floor_mirror', 'right');
    }
    for (let i = 0; i < 4; i++) {
      const b = this.blockObjs[i];
      if (b) registerHotspot(b, 'block_tower', 'left');
    }
    if (this.windMobileObj) {
      registerHotspot(this.windMobileObj, 'wind_mobile', 'left');
    }
  }

  private attachMirrorReflector(mirrorRoot: THREE.Object3D): void {
    this.disposeMirrorSurfaces();

    // Real-time planar Reflector aligned strictly with Blender mirror_glass (lean +0.095, yaw +0.32 -> Three.js YXZ -0.095, -PI/2+0.32, 0)
    const mirrorGeo = new THREE.PlaneGeometry(0.388, 0.668);
    const reflector = new Reflector(mirrorGeo, {
      clipBias: 0.003,
      textureWidth: 320,
      textureHeight: 480,
      color: 0xe6eef4,
      multisample: 0,
    });
    reflector.name = 'room_floor_mirror_reflector';
    reflector.position.set(0.0238, 0.4095, -0.0078);
    reflector.rotation.order = 'YXZ';
    reflector.rotation.set(-0.095, -Math.PI * 0.5 + 0.32, 0);
    mirrorRoot.add(reflector);
    this.mirrorReflector = reflector;

    // Translucent sparkle sheen overlay (visible ONLY during tap/admire shimmer so normal mirror stays crystal clear!)
    const glintGeo = new THREE.PlaneGeometry(0.388, 0.668);
    const glintMat = new THREE.ShaderMaterial({
      vertexShader: MIRROR_GLINT_VERT,
      fragmentShader: MIRROR_GLINT_FRAG,
      uniforms: this.mirrorUniforms,
      transparent: true,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(glintGeo, glintMat);
    plane.name = 'room_floor_mirror_shimmer';
    plane.position.set(0.0226, 0.4096, -0.0074);
    plane.rotation.order = 'YXZ';
    plane.rotation.set(-0.095, -Math.PI * 0.5 + 0.32, 0);
    plane.visible = false;
    mirrorRoot.add(plane);
    this.mirrorShimmerMesh = plane;
  }

  private disposeMirrorSurfaces(): void {
    if (this.mirrorReflector) {
      this.mirrorReflector.removeFromParent();
      this.mirrorReflector.geometry.dispose();
      this.mirrorReflector.dispose();
      this.mirrorReflector = null;
    }
    if (this.mirrorShimmerMesh) {
      this.mirrorShimmerMesh.removeFromParent();
      this.mirrorShimmerMesh.geometry.dispose();
      (this.mirrorShimmerMesh.material as THREE.Material).dispose();
      this.mirrorShimmerMesh = null;
    }
  }

  public update(
    elapsedSec: number,
    controller: LivingRoomController,
    restPositions: Map<THREE.Object3D, THREE.Vector3>,
    restRotations: Map<THREE.Object3D, THREE.Euler>,
    restScales: Map<THREE.Object3D, THREE.Vector3>,
  ): void {
    // 1. Storybook Floor Mirror: real-time reflection + tap-only sparkle sweep & gentle <= 1.21 Hz rock
    const shimmer01 = Math.min(1, controller.mirrorShimmerTimer / 1.65);
    this.mirrorUniforms.uTime.value = elapsedSec;
    this.mirrorUniforms.uShimmer.value = shimmer01;
    if (this.mirrorShimmerMesh) {
      this.mirrorShimmerMesh.visible = shimmer01 > 0.01;
    }
    if (this.floorMirrorObj) {
      const rr = restRotations.get(this.floorMirrorObj);
      const rs = restScales.get(this.floorMirrorObj);
      if (rr && rs) {
        if (controller.mirrorShimmerTimer > 0) {
          const p = 1 - shimmer01;
          const osc = Math.exp(-4.2 * p) * Math.sin(p * Math.PI * 4.0);
          this.floorMirrorObj.rotation.set(rr.x + osc * 0.03, rr.y, rr.z + osc * 0.03);
          const sc = 1 + osc * 0.018;
          this.floorMirrorObj.scale.set(rs.x * sc, rs.y * sc, rs.z * sc);
        } else {
          this.floorMirrorObj.rotation.copy(rr);
          this.floorMirrorObj.scale.copy(rs);
        }
      }
    }

    // 2. 4-Cube Knock-Down Wooden Block Tower: wobble teeter -> multi-bounce physics -> elastic spring restack!
    const wobble01 = Math.min(1, controller.blockWobbleTimer / 1.3);
    const wobbleP = 1 - wobble01;
    // Damped <= 1.35 Hz precarious teeter wave
    const wobbleWave = wobble01 > 0.005 ? Math.exp(-2.8 * wobbleP) * Math.sin(wobbleP * Math.PI * 3.5) : 0;
    for (let i = 0; i < 4; i++) {
      const obj = this.blockObjs[i];
      if (!obj) continue;
      const rp = restPositions.get(obj);
      const rr = restRotations.get(obj);
      const rs = restScales.get(obj);
      if (!rp || !rr || !rs) continue;

      const sc = controller.blockScatter[i];
      if (controller.blockTowerState === 'stacked') {
        if (wobble01 > 0.005 && i > 0) {
          const tier = i / 3;
          const swayX = wobbleWave * (0.006 + tier * 0.018);
          const swayZ = wobbleWave * (0.004 + tier * 0.011);
          const leanZ = -wobbleWave * (0.03 + tier * 0.085);
          const leanX = wobbleWave * (0.02 + tier * 0.055);
          const lift = Math.abs(wobbleWave) * tier * 0.006;
          obj.position.set(rp.x + swayX, rp.y + lift, rp.z + swayZ);
          obj.rotation.set(rr.x + leanX, rr.y + wobbleWave * tier * 0.06, rr.z + leanZ);
          obj.scale.copy(rs);
        } else {
          obj.position.copy(rp);
          obj.rotation.copy(rr);
          obj.scale.copy(rs);
        }
      } else if (controller.blockTowerState === 'tumbled') {
        // Real-time multi-bounce ballistic trajectory + volume-preserving landing squash!
        const sq = sc.impactSquash * 0.16;
        const sy = Math.max(0.76, 1 - sq);
        const sxz = 1 / Math.sqrt(sy);
        obj.position.set(rp.x + sc.dx, rp.y + sc.dy, rp.z + sc.dz);
        obj.rotation.set(rr.x + sc.rx, rr.y + sc.ry, rr.z + sc.rz);
        obj.scale.set(rs.x * sxz, rs.y * sy, rs.z * sxz);
      } else {
        // 'restacking': staggered bottom-to-top magnetic hop back into a crisp tower!
        const startFrac = i * 0.14;
        const localT = Math.max(0, Math.min(1, (controller.blockTowerTimer / 0.95 - startFrac) / 0.58));
        const inv = 1 - localT * localT * (3 - 2 * localT);
        const arc = Math.sin(localT * Math.PI) * (0.16 + i * 0.048);
        const landPulse = localT > 0.8 ? Math.sin(((localT - 0.8) / 0.2) * Math.PI) * 0.14 : 0;
        const sy = Math.max(0.84, 1 - landPulse);
        const sxz = 1 / Math.sqrt(sy);
        obj.position.set(
          rp.x + sc.settledDx * inv,
          rp.y + sc.settledDy * inv + arc,
          rp.z + sc.settledDz * inv,
        );
        obj.rotation.set(
          rr.x + sc.settledRx * inv,
          rr.y + sc.settledRy * inv + (i === 3 ? Math.sin(localT * Math.PI) * 0.85 : 0),
          rr.z + sc.settledRz * inv,
        );
        obj.scale.set(rs.x * sxz, rs.y * sy, rs.z * sxz);
      }
    }

    // 3. Hanging Starlight Wind-Chime Mobile: smooth spin + soothing <= 1.2 Hz damped pendulum tilt!
    if (this.windMobileObj) {
      const rr = restRotations.get(this.windMobileObj);
      if (rr) {
        const tiltAmp = Math.min(1, controller.mobileTiltTimer / 2.8) * 0.11;
        const swayX = Math.sin(controller.mobileTiltPhase) * tiltAmp + Math.sin(elapsedSec * 0.9) * 0.012;
        const swayZ = Math.cos(controller.mobileTiltPhase * 0.85) * tiltAmp * 0.8;
        this.windMobileObj.rotation.set(rr.x + swayX, rr.y + controller.mobileSpinAngle, rr.z + swayZ);
      }
    }
  }

  public dispose(): void {
    this.disposeMirrorSurfaces();
    this.floorMirrorObj = null;
    this.windMobileObj = null;
    for (let i = 0; i < 4; i++) this.blockObjs[i] = null;
  }
}
