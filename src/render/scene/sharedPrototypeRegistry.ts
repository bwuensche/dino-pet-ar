import * as THREE from 'three';
import { WEARABLE_CATALOG, type WearableId } from '../../core/domain/wearables.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import {
  createGpuDisposalRegistry,
  DISPOSABLE_TEXTURE_KEYS,
  disposeObject3DTree,
  resolveGltfLoader,
  type GltfLoaderAdapter,
  type GltfLoaderInput,
  type GpuDisposalRegistry,
} from './gltfLoaders.ts';

export type ToyIconKind =
  | 'berry'
  | 'biscuit'
  | 'pepper'
  | 'fish'
  | 'amber'
  | 'fern'
  | 'melon'
  | 'ball'
  | 'firefly'
  | 'snowball'
  | 'xylophone'
  | 'leaf_branch'
  | 'flower_ring'
  | 'tambourine'
  | 'tug_rope';

export const TOY_ICON_NODE_BY_KIND: Record<ToyIconKind, string> = {
  berry: 'toy_berry',
  biscuit: 'toy_biscuit',
  pepper: 'toy_pepper',
  fish: 'toy_fish',
  amber: 'toy_amber',
  fern: 'toy_fern',
  melon: 'toy_melon',
  ball: 'toy_ball',
  firefly: 'toy_firefly',
  snowball: 'toy_snowball',
  xylophone: 'toy_xylophone',
  leaf_branch: 'toy_leaf_branch',
  flower_ring: 'toy_flower_ring',
  tambourine: 'toy_tambourine',
  tug_rope: 'toy_tug_rope',
};

export const TOY_EXTRA_PROTOTYPE_NODES: readonly string[] = [
  'toy_bowling_pin',
  'gift_star_pebble',
  'gift_meadow_blossom',
  'gift_sky_feather',
  'gift_cloud_blossom',
  'snowman_stage_1',
  'snowman_stage_2',
  'snowman_stage_3',
  'prop_snout_snow',
  'prop_neck_snow_ring',
  'toy_snowball',
  'toy_flower_ring',
  'toy_berry_bite_1',
  'toy_berry_bite_2',
  'toy_biscuit_bite_1',
  'toy_biscuit_bite_2',
  'toy_pepper_bite_1',
  'toy_fish_bite_1',
  'toy_fern_bite_1',
  'toy_fern_bite_2',
  'toy_leaf_branch_bite_1',
  'toy_leaf_branch_bite_2',
  'toy_tug_knot',
];

/** Species-tailored glTF node overrides inside `wearables.glb` / `species_costumes.glb`. */
export const WEARABLE_VARIANT_NODE_BY_SPECIES: Partial<
  Record<WearableId, Partial<Record<SpeciesId, string>>>
> = {
  santa_cloak: {
    trike_baby: 'wearable_santa_cloak_trike',
  },
};

export interface SharedPrototypeRegistryOptions {
  loadGltf?: GltfLoaderInput;
}

/**
 * Explicit owner of loaded glTF wearable (`wearables.glb`, `species_costumes.glb`),
 * mounted-prop (`toys.glb` snow/flower-ring/snowman props), and toy-icon prototypes shared across
 * `DinoActor`, `WearableMountController`, `ToyManager`, `QuickRing3D`, `SnowballRenderer`, and
 * `CompanionPool`.
 *
 * Eliminates implicit prototype ownership and boot-order coupling while guaranteeing every shared
 * GPU geometry, material, and KTX2 texture is disposed cleanly once on `dispose()`.
 */
export class SharedPrototypeRegistry {
  private readonly loader: GltfLoaderAdapter;
  private readonly wearablePrototypes = new Map<WearableId, THREE.Object3D>();
  private readonly wearableVariantPrototypes = new Map<string, THREE.Object3D>();
  private readonly toyIconPrototypes = new Map<ToyIconKind, THREE.Object3D>();
  private readonly propPrototypes = new Map<string, THREE.Object3D>();
  private readonly ownedSourceRoots: THREE.Object3D[] = [];
  private readonly ownedResources: GpuDisposalRegistry = createGpuDisposalRegistry();

  private wearablesLoadPromise: Promise<void> | null = null;
  private toysLoadPromise: Promise<void> | null = null;
  private toysLoaded = false;
  private disposed = false;

  constructor(opts?: SharedPrototypeRegistryOptions) {
    this.loader = resolveGltfLoader(opts?.loadGltf);
  }

  public async loadAll(opts?: {
    toysUrl?: string;
    wearablesUrl?: string;
    costumesUrl?: string;
  }): Promise<void> {
    if (this.disposed) return;
    await Promise.all([
      this.loadToys(opts?.toysUrl),
      this.loadWearables(opts?.wearablesUrl, opts?.costumesUrl),
    ]);
  }

  public loadWearables(
    url = 'assets/models/wearables.glb',
    costumesUrl = 'assets/models/species_costumes.glb',
  ): Promise<void> {
    if (this.disposed || this.wearablePrototypes.size > 0) return Promise.resolve();
    if (this.wearablesLoadPromise) return this.wearablesLoadPromise;
    this.wearablesLoadPromise = this.loadWearablesInternal(url, costumesUrl).finally(() => {
      this.wearablesLoadPromise = null;
    });
    return this.wearablesLoadPromise;
  }

  private async loadWearablesInternal(url: string, costumesUrl: string): Promise<void> {
    const [gltf, costumesGltf] = await Promise.all([
      this.loader.loadAsync(url),
      this.loader.loadAsync(costumesUrl).catch(() => null),
    ]);
    if (this.disposed) {
      const reg = createGpuDisposalRegistry();
      disposeObject3DTree(gltf.scene, { registry: reg });
      if (costumesGltf) {
        disposeObject3DTree(costumesGltf.scene, { registry: reg });
      }
      return;
    }
    this.registerWearablesFromGltf(gltf.scene, costumesGltf?.scene ?? null, true);
  }

  public registerWearablesFromGltf(
    wearablesScene: THREE.Object3D,
    costumesScene: THREE.Object3D | null = null,
    trackSourceRoots = false,
  ): void {
    if (this.disposed) return;
    if (trackSourceRoots) {
      this.ownedSourceRoots.push(wearablesScene);
      this.recordOwnedResources(wearablesScene);
      if (costumesScene) {
        this.ownedSourceRoots.push(costumesScene);
        this.recordOwnedResources(costumesScene);
      }
    }

    for (let i = 0; i < WEARABLE_CATALOG.length; i++) {
      const meta = WEARABLE_CATALOG[i];
      const node =
        wearablesScene.getObjectByName(meta.nodeName) ??
        costumesScene?.getObjectByName(meta.nodeName) ??
        null;
      if (node) {
        const clone = node.clone(true);
        this.wearablePrototypes.set(meta.id, clone);
        this.recordOwnedResources(clone);
      }

      const variants = WEARABLE_VARIANT_NODE_BY_SPECIES[meta.id];
      if (variants) {
        for (const [speciesKey, variantNodeName] of Object.entries(variants)) {
          if (!variantNodeName) continue;
          const vNode =
            wearablesScene.getObjectByName(variantNodeName) ??
            costumesScene?.getObjectByName(variantNodeName) ??
            null;
          if (vNode) {
            const vClone = vNode.clone(true);
            this.wearableVariantPrototypes.set(`${meta.id}:${speciesKey}`, vClone);
            this.recordOwnedResources(vClone);
          }
        }
      }
    }
  }

  public loadToys(url = 'assets/models/toys.glb'): Promise<void> {
    if (this.disposed || this.toysLoaded) return Promise.resolve();
    if (this.toysLoadPromise) return this.toysLoadPromise;
    this.toysLoadPromise = this.loadToysInternal(url).finally(() => {
      this.toysLoadPromise = null;
    });
    return this.toysLoadPromise;
  }

  private async loadToysInternal(url: string): Promise<void> {
    const gltf = await this.loader.loadAsync(url);
    if (this.disposed) {
      disposeObject3DTree(gltf.scene);
      return;
    }
    this.registerToysFromGltf(gltf.scene, true);
  }

  public registerToysFromGltf(toysScene: THREE.Object3D, trackSourceRoot = false): void {
    if (this.disposed) return;
    if (trackSourceRoot) {
      this.ownedSourceRoots.push(toysScene);
      this.recordOwnedResources(toysScene);
    }

    for (const [kind, nodeName] of Object.entries(TOY_ICON_NODE_BY_KIND) as Array<[ToyIconKind, string]>) {
      const found = toysScene.getObjectByName(nodeName);
      if (found) {
        this.toyIconPrototypes.set(kind, found);
        this.recordOwnedResources(found);
      }
    }

    for (let i = 0; i < TOY_EXTRA_PROTOTYPE_NODES.length; i++) {
      const extraName = TOY_EXTRA_PROTOTYPE_NODES[i];
      const found = toysScene.getObjectByName(extraName);
      if (found) {
        this.propPrototypes.set(extraName, found);
        this.recordOwnedResources(found);
      }
    }
    this.toysLoaded = true;
  }

  public hasWearablesLoaded(): boolean {
    return this.wearablePrototypes.size > 0;
  }

  public hasToysLoaded(): boolean {
    return this.toysLoaded;
  }

  public getWearablePrototype(id: WearableId, speciesId?: SpeciesId): THREE.Object3D | undefined {
    if (speciesId) {
      const variant = this.wearableVariantPrototypes.get(`${id}:${speciesId}`);
      if (variant) return variant;
    }
    return this.wearablePrototypes.get(id);
  }

  public cloneWearableIcon(id: WearableId): THREE.Object3D | null {
    const proto = this.wearablePrototypes.get(id);
    return proto ? proto.clone(true) : null;
  }

  public getToyIconPrototype(kind: ToyIconKind): THREE.Object3D | undefined {
    return this.toyIconPrototypes.get(kind);
  }

  public getToyIconPrototypes(): ReadonlyMap<ToyIconKind, THREE.Object3D> {
    return this.toyIconPrototypes;
  }

  public cloneToyIcon(kind: ToyIconKind): THREE.Object3D {
    const proto = this.toyIconPrototypes.get(kind);
    if (proto) {
      return proto.clone(true);
    }
    return new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x45b7aa }),
    );
  }

  public getPropPrototype(nodeName: string): THREE.Object3D | undefined {
    return this.propPrototypes.get(nodeName);
  }

  public getPropPrototypes(): ReadonlyMap<string, THREE.Object3D> {
    return this.propPrototypes;
  }

  public cloneProp(nodeName: string): THREE.Object3D | null {
    const proto = this.propPrototypes.get(nodeName);
    return proto ? proto.clone(true) : null;
  }

  public ownsGeometry(geo: THREE.BufferGeometry): boolean {
    return this.ownedResources.geometries.has(geo);
  }

  public ownsMaterial(mat: THREE.Material): boolean {
    return this.ownedResources.materials.has(mat);
  }

  public ownsTexture(tex: THREE.Texture): boolean {
    return this.ownedResources.textures.has(tex);
  }

  /**
   * Copies all registry-owned GPU resources into `target` so consumer `disposeObject3DTree()`
   * calls automatically skip shared prototype geometries, materials, and textures.
   */
  public seedOwnedResources(target: GpuDisposalRegistry): void {
    for (const geo of this.ownedResources.geometries) target.geometries.add(geo);
    for (const mat of this.ownedResources.materials) target.materials.add(mat);
    for (const tex of this.ownedResources.textures) target.textures.add(tex);
  }

  public dispose(externalRegistry?: GpuDisposalRegistry): void {
    if (this.disposed) return;
    this.disposed = true;

    const registry = externalRegistry ?? createGpuDisposalRegistry();
    for (const proto of this.wearablePrototypes.values()) {
      disposeObject3DTree(proto, { registry });
    }
    for (const proto of this.wearableVariantPrototypes.values()) {
      disposeObject3DTree(proto, { registry });
    }
    for (const proto of this.toyIconPrototypes.values()) {
      disposeObject3DTree(proto, { registry });
    }
    for (const proto of this.propPrototypes.values()) {
      disposeObject3DTree(proto, { registry });
    }
    for (let i = 0; i < this.ownedSourceRoots.length; i++) {
      disposeObject3DTree(this.ownedSourceRoots[i], { registry });
    }

    this.wearablePrototypes.clear();
    this.wearableVariantPrototypes.clear();
    this.toyIconPrototypes.clear();
    this.propPrototypes.clear();
    this.ownedSourceRoots.length = 0;
    this.ownedResources.geometries.clear();
    this.ownedResources.materials.clear();
    this.ownedResources.textures.clear();
    this.toysLoaded = false;
  }

  private recordOwnedResources(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
        if (obj.geometry instanceof THREE.BufferGeometry) {
          this.ownedResources.geometries.add(obj.geometry);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const mat = mats[i];
          if (!(mat instanceof THREE.Material)) continue;
          this.ownedResources.materials.add(mat);
          const rec = mat as unknown as Record<string, unknown>;
          for (let k = 0; k < DISPOSABLE_TEXTURE_KEYS.length; k++) {
            const tex = rec[DISPOSABLE_TEXTURE_KEYS[k]];
            if (tex instanceof THREE.Texture) {
              this.ownedResources.textures.add(tex);
            }
          }
        }
      }
    });
  }
}
