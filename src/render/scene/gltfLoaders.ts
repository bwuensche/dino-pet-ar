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
