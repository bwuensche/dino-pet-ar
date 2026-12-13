import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

let sharedKtx2Loader: KTX2Loader | null = null;

/**
 * Initializes the single shared Three.js KTX2Loader (Basis Universal GPU texture transcoder)
 * using the active WebGLRenderer's compressed-texture capabilities (ASTC on Quest 3 / iOS / Android,
 * BC7/ETC2 on Desktop). Call once at startup so Playdate Mode and species switches share one
 * transcoder worker pool with zero worker leaks.
 */
export function initSharedGltfLoaders(renderer: THREE.WebGLRenderer): void {
  if (!sharedKtx2Loader) {
    // Self-hosted in public/assets/basis/ (works identically across Vite dev pre-bundling,
    // Quest 3 LAN HTTPS, GitHub Pages base:'./', and offline PWA caching with zero CDN calls).
    sharedKtx2Loader = new KTX2Loader();
    sharedKtx2Loader.setTranscoderPath('./assets/basis/');
    sharedKtx2Loader.setWorkerLimit(2);
  }
  sharedKtx2Loader.detectSupport(renderer);
}

/** Creates a GLTFLoader wired with the shared KTX2Loader for GPU-compressed BasisU textures. */
export function createConfiguredGltfLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  if (sharedKtx2Loader) {
    loader.setKTX2Loader(sharedKtx2Loader);
  }
  return loader;
}

export function disposeSharedGltfLoaders(): void {
  if (sharedKtx2Loader) {
    sharedKtx2Loader.dispose();
    sharedKtx2Loader = null;
  }
}

/**
 * Single-pass analytic thin-film iridescence upgrade (zero extra render pass, Quest 3 stereo-safe!).
 * Shared by both scene actors (`EggNestActor` Heart Geodes & Starlight Prisms) and `ToyManager`
 * props (`toy_fish`, `toy_amber`, `xylo_bar_*`).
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

const DISPOSABLE_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularMap',
  'envMap',
] as const;

/**
 * Deduplicated GPU disposal helper for owned Three.js subtrees (Mesh, InstancedMesh, Points, Line).
 * Disposes each unique BufferGeometry, Material, and Material texture once, and calls
 * `InstancedMesh.dispose()` so Three.js r187 instanceMatrix/instanceColor buffers never leak.
 */
export function disposeObject3DTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes.push(obj);
    }
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      if (obj.geometry instanceof THREE.BufferGeometry) {
        geometries.add(obj.geometry);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.Material) {
          materials.add(mat);
          const rec = mat as unknown as Record<string, unknown>;
          for (const key of DISPOSABLE_TEXTURE_KEYS) {
            const tex = rec[key];
            if (tex instanceof THREE.Texture) {
              textures.add(tex);
            }
          }
        }
      }
    }
  });

  for (const inst of instancedMeshes) {
    inst.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
}
