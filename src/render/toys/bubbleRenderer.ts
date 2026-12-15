import * as THREE from 'three';
import { MAX_SOAP_BUBBLES, type BubbleSim, type BubbleSlot } from '../../core/sims/bubbleSim.ts';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';

/**
 * Lightweight Quest 3 stereo-safe iridescent soap bubble shader.
 * NEVER uses MeshPhysicalMaterial transmission (which triggers an extra full-scene pass!),
 * instead computing pastel Fresnel iridescence + twin glints in one InstancedMesh draw call.
 */
function createIridescentBubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vColorTint;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        #ifdef USE_INSTANCING_COLOR
          vColorTint = instanceColor;
        #else
          vColorTint = vec3(0.65, 0.92, 1.0);
        #endif

        vec4 worldPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          worldPos = instanceMatrix * worldPos;
        #endif
        vec4 mvPos = modelViewMatrix * worldPos;
        vViewDir = normalize(-mvPos.xyz);

        mat3 nMat = mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          nMat = nMat * mat3(instanceMatrix);
        #endif
        vNormalView = normalize(nMat * normal);

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vColorTint;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.15);

        // Swirling organic thin-film interference ripples (calm <= 1.0 Hz drift)
        float swirl = sin(vLocalPos.y * 5.2 + uTime * 1.4 + vLocalPos.x * 3.1) * 0.65
          + cos(vLocalPos.z * 4.6 - uTime * 1.1 + vLocalPos.x * 2.4) * 0.45;
        float phase = (1.0 - ndotv) * 4.4 + swirl * 0.85 + uTime * 1.05 + vColorTint.r * 6.28;
        vec3 rainbow = 0.62 + 0.38 * cos(phase + vec3(0.0, 2.094, 4.188));
        vec3 soapColor = mix(vColorTint, rainbow, 0.74);

        // Crisp twin window-light glints
        vec3 L1 = normalize(vec3(0.45, 0.75, 0.55));
        vec3 L2 = normalize(vec3(-0.6, -0.25, 0.65));
        float spec1 = pow(max(dot(reflect(-L1, N), V), 0.0), 34.0);
        float spec2 = pow(max(dot(reflect(-L2, N), V), 0.0), 18.0) * 0.45;

        vec3 finalCol = soapColor * (0.45 + fresnel * 0.95) + vec3(1.0) * (spec1 * 0.95 + spec2);
        float alpha = clamp(0.11 + fresnel * 0.56 + spec1 * 0.75 + spec2 * 0.3, 0.0, 0.88);
        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
  });
}

/**
 * Zero-GC InstancedMesh renderer for the 16-slot pure-TS BubbleSim, plus a raycast helper
 * so players can tap or click floating bubbles directly on Tablet, iOS, and Desktop!
 */
export class BubbleRenderer {
  private readonly sim: BubbleSim | null;
  private readonly instancedMesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchDiff = new THREE.Vector3();
  private readonly scratchZero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly lastHueOffsets = new Float32Array(MAX_SOAP_BUBBLES).fill(-1);
  private clock = 0;

  constructor(scene: THREE.Scene, sim: BubbleSim | null = null) {
    this.sim = sim;
    // Subdiv 2 (320 tris vs 1,280 tris at subdiv 3): smooth Fresnel silhouette with 4x fewer transparent triangles!
    const geo = new THREE.IcosahedronGeometry(1, 2);
    this.material = createIridescentBubbleMaterial();
    this.instancedMesh = new THREE.InstancedMesh(geo, this.material, MAX_SOAP_BUBBLES);
    this.instancedMesh.name = 'floating_soap_bubbles_instanced';
    this.instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instancedMesh.frustumCulled = false;
    this.instancedMesh.renderOrder = 1;

    for (let i = 0; i < MAX_SOAP_BUBBLES; i++) {
      this.instancedMesh.setMatrixAt(i, this.scratchZero);
      this.scratchColor.setHSL((i / MAX_SOAP_BUBBLES) % 1, 0.65, 0.82);
      this.instancedMesh.setColorAt(i, this.scratchColor);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    scene.add(this.instancedMesh);
  }

  public sync(dt: number, slots: readonly BubbleSlot[] | undefined = this.sim?.getSlots()): void {
    if (!slots) return;
    this.clock += dt;
    this.material.uniforms.uTime.value = this.clock;

    let maxActiveIdx = -1;
    let colorDirty = false;
    for (let i = 0; i < MAX_SOAP_BUBBLES; i++) {
      const s = slots[i];
      if (!s || !s.active) {
        this.instancedMesh.setMatrixAt(i, this.scratchZero);
        continue;
      }
      maxActiveIdx = i;
      // Damped elastic bloom pop on spawn + gentle organic soap-bubble drift squash/stretch
      const spawnScale = evaluateBloomScale(Math.min(1, s.age / 0.28));
      const wobble = Math.sin(this.clock * 4.5 + s.phase) * 0.055;
      const rx = s.radius * spawnScale * (1 + wobble);
      const ry = s.radius * spawnScale * (1 - wobble * 0.85);
      const rz = s.radius * spawnScale * (1 + wobble * 0.5);

      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, this.clock * 0.3 + s.phase, 0);
      this.dummy.scale.set(rx, ry, rz);
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);

      if (this.lastHueOffsets[i] !== s.hueOffset) {
        this.lastHueOffsets[i] = s.hueOffset;
        this.scratchColor.setHSL(s.hueOffset, 0.72, 0.82);
        this.instancedMesh.setColorAt(i, this.scratchColor);
        colorDirty = true;
      }
    }

    const anyActive = maxActiveIdx >= 0;
    this.instancedMesh.visible = anyActive;
    this.instancedMesh.count = anyActive ? maxActiveIdx + 1 : 0;
    if (anyActive) {
      this.instancedMesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && this.instancedMesh.instanceColor) {
        this.instancedMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Raycasts against active floating soap bubbles so tapping/clicking a bubble pops it directly!
   */
  public raycastBubbleId(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    sim: BubbleSim | null = this.sim,
    padding = 0.04,
  ): number | null {
    if (!sim) return null;
    const slots = sim.getSlots();
    let bestId: number | null = null;
    let bestT = Infinity;

    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s.active) continue;
      this.scratchDiff.set(s.x - rayOrigin.x, s.y - rayOrigin.y, s.z - rayOrigin.z);
      const t = this.scratchDiff.dot(rayDir);
      if (t < 0.05 || t > 6.0) continue;
      const distSq = this.scratchDiff.lengthSq() - t * t;
      const hitR = s.radius + padding;
      if (distSq <= hitR * hitR && t < bestT) {
        bestT = t;
        bestId = s.id;
      }
    }
    return bestId;
  }

  /**
   * Builds a miniature iridescent 3-bubble cluster icon for the Quest 3 Quick Ring center hub,
   * sharing the same Fresnel soap-film shader as live floating bubbles!
   */
  public static createQuickRingBubbleClusterIcon(): THREE.Group {
    const group = new THREE.Group();
    const sharedMat = createIridescentBubbleMaterial();
    sharedMat.uniforms.uTime.value = 1.4;
    const b1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.013, 2), sharedMat);
    b1.position.set(-0.007, 0.004, 0.003);
    const b2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.01, 2), sharedMat);
    b2.position.set(0.009, 0.011, -0.004);
    const b3 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.0075, 2), sharedMat);
    b3.position.set(0.006, -0.004, 0.009);
    group.add(b1, b2, b3);
    return group;
  }

  public dispose(): void {
    this.instancedMesh.parent?.remove(this.instancedMesh);
    this.instancedMesh.geometry.dispose();
    this.instancedMesh.dispose();
    this.material.dispose();
  }
}
