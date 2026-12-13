/**
 * Quest-3-safe custom GLSL toy shaders, single-pass thin-film iridescence helper (reused by
 * `EggNestActor`), rolling math, and deduplicated GPU disposal utilities for `ToyManager`.
 *
 * All rhythmic shader oscillations stay strictly <= 1.5 Hz for photosensitive comfort, and
 * zero `transmission` passes are used to keep Quest 3 passthrough locked at 72–90 FPS.
 */

import * as THREE from 'three';

/** 1-draw-call swirling gossamer wind-ribbon shader for Pterodactyl Thermal Updrafts. */
export function createThermalWindRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 p = position;
        float h = uv.y;
        float breeze = sin(h * 6.2831 - uTime * 3.4 + uv.x * 6.2831) * 0.028 * sin(h * 3.14159);
        p.x += normal.x * breeze;
        p.z += normal.z * breeze;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        float h = vUv.y;
        float theta = vUv.x * 6.2831853;
        // Dual counter-phased ascending helical silk wind ribbons (<= 1.0 Hz rhythmic drift)
        float helixA = sin(theta * 2.0 - h * 11.5 + uTime * 4.4);
        float helixB = sin(theta * 3.0 - h * 15.0 + uTime * 5.2 + 1.8);
        float ribbonA = smoothstep(0.45, 0.96, helixA);
        float ribbonB = smoothstep(0.58, 0.98, helixB) * 0.72;
        float wisps = max(ribbonA, ribbonB);

        float edgeFade = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.76, 1.0, h));
        float softMist = 0.14 * edgeFade;
        vec3 col = mix(vec3(0.55, 0.96, 0.91), vec3(1.0, 0.90, 0.62), smoothstep(0.3, 0.95, ribbonB));
        float alpha = (softMist + wisps * 0.46 * edgeFade) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}

/** 1-draw-call Fresnel golden-cyan shimmer ring shader for Floating Sky Hoops. */
export function createSkyHoopShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uPassBlend: { value: 0 },
      uOpacity: { value: 0.94 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPassBlend;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.85);
        // Flowing golden-cyan energy wave circling the hoop smoothly (<= 0.95 Hz)
        float flow = 0.5 + 0.5 * sin(vUv.x * 18.8495 - uTime * 4.2);
        vec3 goldCol = vec3(0.95, 0.74, 0.30);
        vec3 cyanCol = vec3(0.50, 0.96, 0.90);
        vec3 passCol = vec3(0.74, 1.0, 0.94);

        vec3 baseCol = mix(goldCol, cyanCol, fresnel * 0.65 + flow * 0.25);
        baseCol = mix(baseCol, passCol, uPassBlend);
        baseCol += vec3(0.28, 0.34, 0.32) * fresnel;
        float alpha = clamp((0.68 + 0.30 * fresnel + 0.08 * flow) * uOpacity, 0.0, 0.96);
        gl_FragColor = vec4(baseCol, alpha);
      }
    `,
  });
}

/** 1-draw-call Instanced pastel starlight caustic floor ripples for Brachio Stomp Dance. */
export function createInstancedStompRippleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aProgress;
      varying vec2 vUv;
      varying float vProgress;
      varying vec3 vColorTint;

      void main() {
        vUv = uv;
        vProgress = aProgress;
        #ifdef USE_INSTANCING_COLOR
          vColorTint = instanceColor;
        #else
          vColorTint = vec3(0.65, 0.78, 1.0);
        #endif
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
      varying float vProgress;
      varying vec3 vColorTint;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        // Primary expanding ring + softer inner echo ring + 6-point starlight rays!
        float ring1 = exp(-pow((r - 0.80) / 0.11, 2.0));
        float ring2 = exp(-pow((r - 0.52) / 0.085, 2.0)) * 0.55;
        float starRays = pow(0.5 + 0.5 * cos(ang * 6.0 - vProgress * 2.2 + uTime * 1.4), 3.0);
        float glow = ring1 * (0.78 + 0.38 * starRays) + ring2;

        float fade = (1.0 - vProgress) * smoothstep(0.0, 0.10, vProgress);
        vec3 col = mix(vColorTint, vec3(1.0, 0.98, 0.90), starRays * 0.42);
        float alpha = clamp(glow * fade * 0.88, 0.0, 0.92);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** 1-draw-call expanding musical pulse ring shader for Playdate Tambourine & Dino Band Orchestra. */
export function createTambourineRippleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ringR = mix(0.28, 0.94, uProgress);
        float band = smoothstep(ringR - 0.11, ringR, r) * (1.0 - smoothstep(ringR, ringR + 0.11, r));
        float ang = atan(p.y, p.x);
        float shimmer = 0.72 + 0.28 * sin(ang * 6.0 + uProgress * 6.2831);
        vec3 col = mix(vec3(1.0, 0.85, 0.36), vec3(0.54, 0.92, 0.96), 0.5 + 0.5 * sin(ang * 2.0));
        float alpha = band * shimmer * (1.0 - uProgress) * 0.82;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Single-pass analytic thin-film iridescence upgrade (zero extra render pass, Quest 3 stereo-safe!).
 * Shared by both `ToyManager` props (`toy_fish`, `toy_amber`, `xylo_bar_*`) and `EggNestActor`
 * (Heart Geodes & Starlight Prisms).
 */
export function upgradeToIridescentPhysical(
  mat: THREE.MeshStandardMaterial,
  iridescence: number,
  iridescenceIOR: number,
  thicknessMin: number,
  thicknessMax: number,
): THREE.MeshPhysicalMaterial {
  const phys = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(phys, mat);
  phys.iridescence = iridescence;
  phys.iridescenceIOR = iridescenceIOR;
  phys.iridescenceThicknessMinimum = thicknessMin;
  phys.iridescenceThicknessMaximum = thicknessMax;
  return phys;
}

export function applyIridescenceToObject(
  rootObj: THREE.Object3D,
  iridescence: number,
  iridescenceIOR: number,
  thicknessMin: number,
  thicknessMax: number,
): void {
  rootObj.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) =>
        m instanceof THREE.MeshStandardMaterial
          ? upgradeToIridescentPhysical(m, iridescence, iridescenceIOR, thicknessMin, thicknessMax)
          : m,
      );
    } else if (obj.material instanceof THREE.MeshStandardMaterial) {
      obj.material = upgradeToIridescentPhysical(
        obj.material,
        iridescence,
        iridescenceIOR,
        thicknessMin,
        thicknessMax,
      );
    }
  });
}

export function enableCastShadow(rootObj: THREE.Object3D, receive = false): void {
  rootObj.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = receive;
    }
  });
}

export function rollObjectByVelocity(
  obj: THREE.Object3D,
  vx: number,
  vz: number,
  dt: number,
  radius: number,
  scratchAxis: THREE.Vector3,
  scratchQuat: THREE.Quaternion,
): void {
  const speed = Math.hypot(vx, vz);
  if (speed <= 0.015) return;
  const angle = (speed * dt) / Math.max(0.02, radius);
  scratchAxis.set(vz / speed, 0, -vx / speed);
  scratchQuat.setFromAxisAngle(scratchAxis, angle);
  obj.quaternion.premultiply(scratchQuat);
}

/** Shared GPU resource disposal tracker so shared glTF geometries/materials/textures are disposed once cleanly. */
export interface ToyGpuDisposalRegistry {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
}

export function createToyGpuDisposalRegistry(): ToyGpuDisposalRegistry {
  return {
    geometries: new Set<THREE.BufferGeometry>(),
    materials: new Set<THREE.Material>(),
    textures: new Set<THREE.Texture>(),
  };
}

const MATERIAL_TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'alphaMap',
  'bumpMap',
] as const;

function disposeMaterialOnce(mat: THREE.Material, registry: ToyGpuDisposalRegistry): void {
  if (registry.materials.has(mat)) return;
  registry.materials.add(mat);

  // Dispose any textures referenced by standard/basic/physical material texture slots once
  const rec = mat as unknown as Record<string, unknown>;
  for (let i = 0; i < MATERIAL_TEXTURE_SLOTS.length; i++) {
    const tex = rec[MATERIAL_TEXTURE_SLOTS[i]];
    if (tex instanceof THREE.Texture && !registry.textures.has(tex)) {
      registry.textures.add(tex);
      tex.dispose();
    }
  }
  mat.dispose();
}

/**
 * Traverses an `Object3D` subtree, disposes every `InstancedMesh` buffer, unique `BufferGeometry`,
 * `Material`, and attached `Texture`, and detaches `root` from its parent if requested.
 */
export function disposeObject3DTree(
  root: THREE.Object3D | null | undefined,
  registry: ToyGpuDisposalRegistry,
  detachFromParent = true,
): void {
  if (!root) return;
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry && !registry.geometries.has(obj.geometry)) {
        registry.geometries.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          disposeMaterialOnce(obj.material[i], registry);
        }
      } else if (obj.material) {
        disposeMaterialOnce(obj.material, registry);
      }
    }
  });
  if (detachFromParent && root.parent) {
    root.parent.remove(root);
  }
}
