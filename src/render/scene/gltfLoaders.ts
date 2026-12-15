import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export type { GLTF };

/** Minimal async glTF loading function for runtime & headless test injection. */
export type GltfLoadFn = (url: string) => Promise<GLTF>;

/** Adapter interface exposing `loadAsync(url)` for glTF-loading actors and registries. */
export interface GltfLoaderAdapter {
  loadAsync(url: string): Promise<GLTF>;
}

/** Accepts either a bare `GltfLoadFn` callback or an object implementing `loadAsync(url)`. */
export type GltfLoaderInput = GltfLoadFn | GltfLoaderAdapter;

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
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 2;
    const workerLimit = Math.min(4, Math.max(2, Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 2));
    sharedKtx2Loader.setWorkerLimit(workerLimit);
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

/** Default glTF load implementation delegating to a KTX2-configured `GLTFLoader`. */
export function defaultGltfLoad(url: string): Promise<GLTF> {
  return createConfiguredGltfLoader().loadAsync(url);
}

/** Normalizes an optional injected `GltfLoaderInput` into a `GltfLoaderAdapter`. */
export function resolveGltfLoader(input?: GltfLoaderInput): GltfLoaderAdapter {
  if (!input) {
    return { loadAsync: defaultGltfLoad };
  }
  return typeof input === 'function' ? { loadAsync: input } : input;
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

export const DISPOSABLE_TEXTURE_KEYS = [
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

/** Shared GPU resource disposal tracker so geometries/materials/textures are disposed once cleanly. */
export interface GpuDisposalRegistry {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
}

export function createGpuDisposalRegistry(): GpuDisposalRegistry {
  return {
    geometries: new Set<THREE.BufferGeometry>(),
    materials: new Set<THREE.Material>(),
    textures: new Set<THREE.Texture>(),
  };
}

export interface DisposeObject3DTreeOptions {
  /** If true, detaches `root` from its parent after disposing GPU resources. Defaults to `false`. */
  detachFromParent?: boolean;
  /** Optional shared disposal tracker so resources shared across multiple trees are disposed once. */
  registry?: GpuDisposalRegistry;
  /** Optional predicate to skip an Object3D completely (instanced buffers, geometry, materials & textures). */
  shouldSkipObject?: (obj: THREE.Object3D) => boolean;
  /** Optional predicate to skip disposing a specific BufferGeometry (and its InstancedMesh buffer). */
  shouldSkipGeometry?: (geo: THREE.BufferGeometry, obj: THREE.Object3D) => boolean;
  /** Optional predicate to skip disposing a specific Material (and its attached textures). */
  shouldSkipMaterial?: (mat: THREE.Material, obj: THREE.Object3D) => boolean;
  /** Optional predicate to skip disposing a specific Texture while still disposing its owning Material. */
  shouldSkipTexture?: (tex: THREE.Texture, mat: THREE.Material, obj: THREE.Object3D) => boolean;
}

/**
 * Unified deduplicated GPU disposal helper for Three.js subtrees (`Mesh | InstancedMesh | Points | Line`).
 * Disposes each unique `BufferGeometry`, `Material`, and attached texture across all 15 standard/physical
 * PBR slots once, and calls `InstancedMesh.dispose()` so Three.js r187 instance buffers never leak.
 */
export function disposeObject3DTree(
  root: THREE.Object3D | null | undefined,
  opts?: DisposeObject3DTreeOptions,
): void {
  if (!root) return;
  const reg = opts?.registry ?? createGpuDisposalRegistry();
  const shouldSkipObject = opts?.shouldSkipObject;
  const shouldSkipGeometry = opts?.shouldSkipGeometry;
  const shouldSkipMaterial = opts?.shouldSkipMaterial;
  const shouldSkipTexture = opts?.shouldSkipTexture;

  const newGeos: THREE.BufferGeometry[] = [];
  const newMats: THREE.Material[] = [];
  const newTexs: THREE.Texture[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    if (shouldSkipObject?.(obj)) return;
    if (obj instanceof THREE.InstancedMesh) {
      if (!(obj.geometry instanceof THREE.BufferGeometry && shouldSkipGeometry?.(obj.geometry, obj))) {
        instancedMeshes.push(obj);
      }
    }
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      if (
        obj.geometry instanceof THREE.BufferGeometry &&
        !reg.geometries.has(obj.geometry) &&
        !shouldSkipGeometry?.(obj.geometry, obj)
      ) {
        reg.geometries.add(obj.geometry);
        newGeos.push(obj.geometry);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (!(mat instanceof THREE.Material)) continue;
        if (reg.materials.has(mat) || shouldSkipMaterial?.(mat, obj)) continue;
        reg.materials.add(mat);
        newMats.push(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (let k = 0; k < DISPOSABLE_TEXTURE_KEYS.length; k++) {
          const tex = rec[DISPOSABLE_TEXTURE_KEYS[k]];
          if (tex instanceof THREE.Texture && !reg.textures.has(tex) && !shouldSkipTexture?.(tex, mat, obj)) {
            reg.textures.add(tex);
            newTexs.push(tex);
          }
        }
      }
    }
  });

  for (let i = 0; i < instancedMeshes.length; i++) {
    instancedMeshes[i].dispose();
  }
  for (let i = 0; i < newGeos.length; i++) {
    newGeos[i].dispose();
  }
  for (let i = 0; i < newTexs.length; i++) {
    newTexs[i].dispose();
  }
  for (let i = 0; i < newMats.length; i++) {
    newMats[i].dispose();
  }

  if (opts?.detachFromParent && root.parent) {
    root.parent.remove(root);
  }
}
