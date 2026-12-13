import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESKTOP_SHORTCUTS } from '../src/core/input/desktopShortcuts.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig } from '../src/core/domain/species.ts';
import { BOWLING_MELON_RADIUS, FETCH_BALL_RADIUS } from '../src/core/sims/toyPhysics.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = join(REPO_ROOT, 'public');

interface GltfAccessor {
  count: number;
}

interface GltfPrimitive {
  mode?: number;
  indices?: number;
  material?: number;
  attributes?: Record<string, number>;
}

interface GltfMesh {
  primitives?: GltfPrimitive[];
}

interface GltfMaterial {
  name?: string;
  normalTexture?: { index: number };
  extensions?: Record<string, unknown>;
}

interface GltfJson {
  nodes?: Array<{ name?: string }>;
  skins?: Array<{ joints?: number[] }>;
  meshes?: GltfMesh[];
  materials?: GltfMaterial[];
  images?: Array<{ mimeType?: string }>;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  accessors?: GltfAccessor[];
  animations?: Array<{ name?: string }>;
}

interface ParsedGlb {
  version: number;
  byteLength: number;
  json: GltfJson;
  triangleCount: number;
  boneCount: number;
  nodeNames: Set<string>;
  clipNames: Set<string>;
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"

function parseGlb(filePath: string): ParsedGlb {
  const buf = readFileSync(filePath);
  expect(buf.byteLength).toBeGreaterThanOrEqual(20);

  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const byteLength = buf.readUInt32LE(8);
  expect(magic).toBe(GLB_MAGIC);
  expect(version).toBe(2);

  const chunk0Length = buf.readUInt32LE(12);
  const chunk0Type = buf.readUInt32LE(16);
  expect(chunk0Type).toBe(CHUNK_JSON);

  const jsonText = buf.subarray(20, 20 + chunk0Length).toString('utf8');
  const json = JSON.parse(jsonText) as GltfJson;

  const accessors = json.accessors ?? [];
  let triangleCount = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4; // 4 = TRIANGLES
      const count =
        prim.indices !== undefined
          ? (accessors[prim.indices]?.count ?? 0)
          : prim.attributes?.POSITION !== undefined
            ? (accessors[prim.attributes.POSITION]?.count ?? 0)
            : 0;
      if (mode === 4) {
        triangleCount += Math.floor(count / 3);
      } else if ((mode === 5 || mode === 6) && count >= 3) {
        triangleCount += count - 2;
      }
    }
  }

  const boneCount = (json.skins ?? []).reduce((max, skin) => Math.max(max, skin.joints?.length ?? 0), 0);
  const nodeNames = new Set((json.nodes ?? []).map((n) => n.name).filter((n): n is string => Boolean(n)));
  const clipNames = new Set(
    (json.animations ?? []).map((a) => a.name).filter((n): n is string => Boolean(n)),
  );

  return { version, byteLength, json, triangleCount, boneCount, nodeNames, clipNames };
}

function stripJsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function walkTs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature (8 bytes) + IHDR length (4) + "IHDR" (4) + width (4 BE) + height (4 BE)
  expect(buf.readUInt32BE(0)).toBe(0x89504e47);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const STANDARD_33_CLIPS = [
  'idle',
  'walk',
  'run',
  'happy_hop',
  'hatch_pop',
  'pet_purr',
  'tickle_squirm',
  'eat_chomp',
  'sneeze_puff',
  'stalk_crouch',
  'pounce',
  'sleep_loop',
  'jump_up',
  'jump_down',
  'trick_rawr',
  'trick_spin',
  'trick_highfive',
  'curious_tilt',
  'yawn_stretch',
  'happy_dance',
  'shy_peek',
  'wave_hello',
  'silly_wiggle',
  'playful_bow',
  'tail_chase',
  'band_jam',
  'buddy_boop',
  'buddy_cheer',
  'parade_march',
  'photo_pose',
  'startle_giggle',
  'cuddle_nuzzle',
  'pass_toss',
] as const;

const REX_2_CLIPS = ['tug_pull', 'tug_tumble'] as const;
const FLYING_6_CLIPS = ['fly_flap', 'fly_glide', 'takeoff', 'land', 'hand_perch', 'sky_boop_hover'] as const;
const TRIKE_3_CLIPS = ['spar_paw', 'spar_boop', 'frill_groom'] as const;
const BRACHIO_5_CLIPS = ['neck_stretch', 'neck_hug', 'ring_catch', 'stomp_dance', 'table_peek'] as const;

const MANDATORY_DINO_NODES = [
  'head',
  'neck',
  'jaw',
  'spine',
  'foot_L',
  'foot_R',
  'socket_mouth',
  'socket_hat',
  'socket_neck',
] as const;

const MANDATORY_FLYER_NODES = ['wing_upper_L', 'wing_upper_R', 'wing_forearm_L', 'wing_forearm_R'] as const;

describe('3D .glb Asset Pipeline Contracts', () => {
  for (const speciesId of ALL_SPECIES_IDS) {
    const config = getSpeciesConfig(speciesId);

    it(`${speciesId} satisfies Quest 3 poly/bone budgets, sockets, and NLA clip contracts`, () => {
      const modelFile = join(PUBLIC_DIR, config.modelPath);
      expect(existsSync(modelFile), `Missing model file: ${modelFile}`).toBe(true);

      const glb = parseGlb(modelFile);

      // Performance budgets from AGENTS.md / docs/ASSET_PIPELINE.md
      expect(glb.triangleCount).toBeGreaterThan(0);
      expect(glb.triangleCount).toBeLessThanOrEqual(20_000);
      expect(glb.boneCount).toBeGreaterThan(0);
      expect(glb.boneCount).toBeLessThanOrEqual(32);

      // Required runtime bones and wearable/carry sockets
      const requiredNodes =
        config.locomotionMode === 'flying'
          ? [...MANDATORY_DINO_NODES, ...MANDATORY_FLYER_NODES]
          : [...MANDATORY_DINO_NODES];
      for (const nodeName of requiredNodes) {
        expect(glb.nodeNames.has(nodeName), `${speciesId} missing mandatory node "${nodeName}"`).toBe(true);
      }

      // Required NLA animation clips
      const requiredClips =
        config.locomotionMode === 'flying'
          ? [...STANDARD_33_CLIPS, ...FLYING_6_CLIPS]
          : speciesId === 'trike_baby'
            ? [...STANDARD_33_CLIPS, ...TRIKE_3_CLIPS]
            : speciesId === 'brachio_baby'
              ? [...STANDARD_33_CLIPS, ...BRACHIO_5_CLIPS]
              : [...STANDARD_33_CLIPS, ...REX_2_CLIPS];
      for (const clip of requiredClips) {
        expect(glb.clipNames.has(clip), `${speciesId} missing required clip "${clip}"`).toBe(true);
      }

      // Unified 4-species facial morph contract (<= 5 Quest 3 budget)
      const morphTargetNames = new Set<string>();
      for (const mesh of glb.json.meshes ?? []) {
        const extras = (mesh as { extras?: { targetNames?: string[] } }).extras;
        for (const name of extras?.targetNames ?? []) {
          morphTargetNames.add(name);
        }
      }
      expect(morphTargetNames.size).toBeLessThanOrEqual(5);
      for (const coreMorph of ['happy_smile', 'blink_crescent', 'puff_cheeks', 'brow_fierce'] as const) {
        expect(morphTargetNames.has(coreMorph), `${speciesId} missing core facial morph "${coreMorph}"`).toBe(
          true,
        );
      }
    });
  }

  it('toys.glb exports all 13 toy nodes + 10 sculpted bite-stage props + 10 runtime props with KTX2 PBR, UV0, TANGENTs and zero transmission', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/toys.glb'));
    const requiredNodes = [
      'toy_berry',
      'toy_berry_bite_1',
      'toy_berry_bite_2',
      'toy_biscuit',
      'toy_biscuit_bite_1',
      'toy_biscuit_bite_2',
      'toy_pepper',
      'toy_pepper_bite_1',
      'toy_fish',
      'toy_fish_bite_1',
      'toy_amber',
      'toy_fern',
      'toy_fern_bite_1',
      'toy_fern_bite_2',
      'toy_melon',
      'toy_ball',
      'toy_firefly',
      'firefly_body',
      'firefly_wing_L',
      'firefly_wing_R',
      'toy_snowball',
      'toy_xylophone',
      'xylo_frame',
      'xylo_bar_0',
      'xylo_bar_5',
      'toy_leaf_branch',
      'toy_leaf_branch_bite_1',
      'toy_leaf_branch_bite_2',
      'toy_flower_ring',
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
      'toy_tambourine',
      'toy_tug_rope',
      'toy_tug_knot',
    ];
    for (const nodeName of requiredNodes) {
      expect(glb.nodeNames.has(nodeName), `toys.glb missing node "${nodeName}"`).toBe(true);
    }
    expect(glb.triangleCount, 'toys.glb should stay <= 29,500 tris').toBeLessThanOrEqual(29_500);
    expect(glb.byteLength, 'toys.glb should stay <= 3.2 MiB').toBeLessThanOrEqual(3.2 * 1024 * 1024);
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(prims.length, 'toys.glb should stay compact <= 47 primitives').toBeLessThanOrEqual(47);
    expect((glb.json.materials ?? []).length, 'toys.glb should stay <= 10 materials').toBeLessThanOrEqual(10);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'toys.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(prim.attributes?.TANGENT, 'toys.glb primitive missing precomputed TANGENT').toBeDefined();
    }
  });

  it('wearables.glb exports all 11 sculpted wearables (+ Trike saddle-cloak variant) in 1 Cycles KTX2 PBR atlas with TANGENTs and backface culling', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/wearables.glb'));
    const requiredWearables = [
      'wearable_santa_hat',
      'wearable_santa_cloak',
      'wearable_santa_cloak_trike',
      'wearable_santa_beard',
      'wearable_cozy_scarf',
      'wearable_explorer_hat',
      'wearable_bow_tie',
      'wearable_golden_crown',
      'wearable_star_shades',
      'wearable_superhero_cape',
      'wearable_wizard_hat',
      'wearable_aviator_goggles',
    ];
    for (const wearable of requiredWearables) {
      expect(glb.nodeNames.has(wearable), `wearables.glb missing node "${wearable}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(glb.triangleCount, 'wearables.glb should stay <= 18,000 tris').toBeLessThanOrEqual(18_000);
    expect(glb.byteLength, 'wearables.glb should stay <= 2.0 MiB').toBeLessThanOrEqual(2.0 * 1024 * 1024);
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    expect(
      prims.length,
      'wearables.glb should stay 1 primitive per wearable mesh (<= 12)',
    ).toBeLessThanOrEqual(12);
    const mats = (glb.json.materials ?? []) as Array<{
      doubleSided?: boolean;
      normalTexture?: unknown;
    }>;
    expect(mats.length, 'wearables.glb should share 1 unified PBR atlas material').toBeLessThanOrEqual(2);
    expect(mats[0]?.normalTexture, 'wearables.glb atlas missing baked normalTexture').toBeDefined();
    expect(mats[0]?.doubleSided, 'wearables.glb atlas should enable backface culling').not.toBe(true);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'wearables.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(prim.attributes?.TANGENT, 'wearables.glb primitive missing precomputed TANGENT').toBeDefined();
    }
  });

  it('species_costumes.glb exports all 12 tailored 3-slot species costumes in 1 Cycles KTX2 PBR atlas with TANGENTs and backface culling', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/species_costumes.glb'));
    const requiredCostumes = [
      'wearable_rescue_helmet',
      'wearable_rescue_collar',
      'wearable_rescue_visor',
      'wearable_courier_cap',
      'wearable_courier_satchel',
      'wearable_courier_specs',
      'wearable_sheriff_hat',
      'wearable_sheriff_bandana',
      'wearable_sheriff_mask',
      'wearable_stargazer_beret',
      'wearable_stargazer_collar',
      'wearable_stargazer_specs',
    ];
    for (const node of requiredCostumes) {
      expect(glb.nodeNames.has(node), `species_costumes.glb missing node "${node}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(glb.triangleCount, 'species_costumes.glb should stay <= 18,000 tris').toBeLessThanOrEqual(18_000);
    expect(glb.byteLength, 'species_costumes.glb should stay <= 2.0 MiB').toBeLessThanOrEqual(
      2.0 * 1024 * 1024,
    );
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    expect(
      prims.length,
      'species_costumes.glb should stay 1 primitive per wearable mesh (<= 12)',
    ).toBeLessThanOrEqual(12);
    const mats = (glb.json.materials ?? []) as Array<{
      doubleSided?: boolean;
      normalTexture?: unknown;
    }>;
    expect(mats.length, 'species_costumes.glb should share 1 unified PBR atlas material').toBeLessThanOrEqual(
      2,
    );
    expect(mats[0]?.normalTexture, 'species_costumes.glb atlas missing baked normalTexture').toBeDefined();
    expect(mats[0]?.doubleSided, 'species_costumes.glb atlas should enable backface culling').not.toBe(true);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'species_costumes.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(
        prim.attributes?.TANGENT,
        'species_costumes.glb primitive missing precomputed TANGENT',
      ).toBeDefined();
    }
  });

  it('band_instruments.glb exports all 4 species orchestra instruments in 1 Cycles KTX2 PBR atlas with TANGENTs and backface culling', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/band_instruments.glb'));
    const requiredInstruments = [
      'inst_rex_bongo',
      'inst_trike_tambourine',
      'inst_brachio_chimes',
      'inst_ptero_panflute',
    ];
    for (const node of requiredInstruments) {
      expect(glb.nodeNames.has(node), `band_instruments.glb missing node "${node}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(glb.triangleCount, 'band_instruments.glb should stay <= 6,000 tris').toBeLessThanOrEqual(6_000);
    expect(glb.byteLength, 'band_instruments.glb should stay <= 1.6 MiB').toBeLessThanOrEqual(
      1.6 * 1024 * 1024,
    );
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    expect(
      prims.length,
      'band_instruments.glb should stay 1 primitive per instrument (<= 4)',
    ).toBeLessThanOrEqual(4);
    const mats = (glb.json.materials ?? []) as Array<{
      doubleSided?: boolean;
      normalTexture?: unknown;
    }>;
    expect(mats.length, 'band_instruments.glb should share 1 unified PBR atlas material').toBeLessThanOrEqual(
      1,
    );
    expect(mats[0]?.normalTexture, 'band_instruments.glb atlas missing baked normalTexture').toBeDefined();
    expect(mats[0]?.doubleSided, 'band_instruments.glb atlas should enable backface culling').not.toBe(true);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'band_instruments.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(
        prim.attributes?.TANGENT,
        'band_instruments.glb primitive missing precomputed TANGENT',
      ).toBeDefined();
    }
  });

  it('egg_and_nest.glb is a Cycles-baked KTX2 PBR glTF 2.0 binary with UV0, TANGENTs and compact primitives', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/egg_and_nest.glb'));
    expect(glb.triangleCount).toBeGreaterThan(0);
    expect(glb.triangleCount).toBeLessThanOrEqual(15_000);
    expect(glb.byteLength).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    for (const reqNode of ['nest_moss_ring', 'egg_bottom', 'egg_top', 'egg_cracks']) {
      expect(glb.nodeNames.has(reqNode), `egg_and_nest.glb missing node "${reqNode}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(prims.length).toBeLessThanOrEqual(4);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'egg_and_nest.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(
        prim.attributes?.TANGENT,
        'egg_and_nest.glb primitive missing precomputed TANGENT',
      ).toBeDefined();
    }
  });

  it('living_room.glb exports Pixar/Ghibli diorama & all interactive Easter-Egg nodes with KTX2 PBR, TANGENTs and zero transmission', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/living_room.glb'));
    expect(glb.triangleCount).toBeGreaterThan(0);
    expect(glb.triangleCount).toBeLessThanOrEqual(25_000);
    expect(glb.byteLength).toBeLessThanOrEqual(3.5 * 1024 * 1024);
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    const requiredNodes = [
      'room_architecture',
      'room_lamp_shade',
      'room_curtain_L',
      'room_curtain_R',
      'room_plant_foliage',
      'room_pillow_L',
      'room_pillow_R',
      'room_toy_basket',
      'room_wall_clock',
      'room_clock_pendulum',
      'room_clock_birdie',
      'room_record_disc',
      'room_record_arm',
      'room_star_globe',
      'room_window_bench',
      'room_floor_pouf',
      'room_corkboard',
      'room_frame_L',
      'room_frame_R',
      'room_portrait_L',
      'room_portrait_R',
      'room_winter_decor',
    ];
    for (const reqNode of requiredNodes) {
      expect(glb.nodeNames.has(reqNode), `living_room.glb missing node "${reqNode}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    expect(prims.length).toBeLessThanOrEqual(24);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'living_room.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(prim.attributes?.TANGENT, 'living_room.glb primitive missing precomputed TANGENT').toBeDefined();
    }
  });

  it('nest_upgrades.glb contains all 22 sculpted Lv 2-8 Sanctuary props with KTX2 PBR, TANGENTs and zero transmission', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/nest_upgrades.glb'));
    expect(glb.triangleCount).toBeGreaterThan(0);
    expect(glb.triangleCount).toBeLessThanOrEqual(10_000);
    expect(glb.byteLength).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    expect(glb.json.extensionsRequired ?? []).toContain('KHR_texture_basisu');
    expect(glb.json.extensionsUsed ?? []).not.toContain('KHR_materials_transmission');
    const requiredNodes = [
      'nest_fern_frond',
      'nest_fiddlehead',
      'nest_pebble',
      'nest_ammonite',
      'nest_blossom_coral',
      'nest_blossom_butter',
      'nest_pond_basin',
      'nest_lily_pad',
      'nest_vine_arch',
      'nest_keepsake_nook',
      'keepsake_ammonite',
      'keepsake_shell',
      'keepsake_acorn',
      'nest_amber_cluster',
      'nest_mushroom_teal',
      'nest_mushroom_violet',
      'nest_lantern',
      'keepsake_lantern',
      'keepsake_quartz',
      'nest_heart_stone',
      'nest_starlight_prism',
      'nest_stamp_tablet',
    ];
    for (const reqNode of requiredNodes) {
      expect(glb.nodeNames.has(reqNode), `nest_upgrades.glb missing node "${reqNode}"`).toBe(true);
    }
    const prims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
    for (const prim of prims) {
      expect(prim.attributes?.TEXCOORD_0, 'nest_upgrades.glb primitive missing TEXCOORD_0').toBeDefined();
      expect(
        prim.attributes?.TANGENT,
        'nest_upgrades.glb primitive missing precomputed TANGENT',
      ).toBeDefined();
    }
  });

  it('all 4 playable species .glb models embed realistic multi-scale PBR skin + clearcoat/sheen within 4.0 MiB and zero transmission', () => {
    const expectedSpeciesMats: Array<{
      file: string;
      skinMats: string[];
      eyelidMat: string;
    }> = [
      { file: 'assets/models/rex_baby.glb', skinMats: ['mat_rex_hero_skin'], eyelidMat: 'mat_eyelid_teal' },
      {
        file: 'assets/models/ptero_mini.glb',
        skinMats: ['mat_ptero_body', 'mat_ptero_membrane'],
        eyelidMat: 'mat_ptero_dark_scales',
      },
      { file: 'assets/models/trike_baby.glb', skinMats: ['mat_trike_body'], eyelidMat: 'mat_trike_eyelid' },
      {
        file: 'assets/models/brachio_baby.glb',
        skinMats: ['mat_brachio_body'],
        eyelidMat: 'mat_brachio_eyelid',
      },
    ];

    for (const spec of expectedSpeciesMats) {
      const glb = parseGlb(join(PUBLIC_DIR, spec.file));
      expect(glb.byteLength, `${spec.file} exceeds 4.0 MiB hero budget`).toBeLessThanOrEqual(4 * 1024 * 1024);
      expect(
        glb.json.extensionsUsed ?? [],
        `${spec.file} must not use KHR_materials_transmission`,
      ).not.toContain('KHR_materials_transmission');
      expect(
        glb.json.extensionsUsed ?? [],
        `${spec.file} must use GPU-compressed KTX2 (KHR_texture_basisu)`,
      ).toContain('KHR_texture_basisu');
      expect(
        glb.json.extensionsRequired ?? [],
        `${spec.file} must require KHR_texture_basisu (KTX2-only, zero PNG fallback bloat)`,
      ).toContain('KHR_texture_basisu');
      const images = glb.json.images ?? [];
      expect(images.length, `${spec.file} should embed KTX2 textures`).toBeGreaterThan(0);
      for (const img of images) {
        expect(img.mimeType, `${spec.file} contains non-KTX2 fallback image (${img.mimeType})`).toBe(
          'image/ktx2',
        );
      }

      const mats = glb.json.materials ?? [];
      for (const skinName of spec.skinMats) {
        const skinMat = mats.find((m) => m.name === skinName);
        expect(skinMat, `${spec.file} missing ${skinName}`).toBeDefined();
        expect(skinMat?.normalTexture, `${spec.file} ${skinName} missing normalTexture`).toBeDefined();
        expect(skinMat?.extensions?.KHR_materials_clearcoat).toBeDefined();
        expect(skinMat?.extensions?.KHR_materials_sheen).toBeDefined();
      }

      const lidMat = mats.find((m) => m.name === spec.eyelidMat);
      expect(lidMat, `${spec.file} missing ${spec.eyelidMat}`).toBeDefined();
      expect(lidMat?.normalTexture, `${spec.file} ${spec.eyelidMat} missing normalTexture`).toBeDefined();
      expect(lidMat?.extensions?.KHR_materials_clearcoat).toBeDefined();

      // Every primitive on normal-mapped hero dinos must embed precomputed MikkTSpace TANGENT & TEXCOORD_0
      const heroPrims = (glb.json.meshes ?? []).flatMap((m) => m.primitives ?? []);
      expect(heroPrims.length).toBeGreaterThan(0);
      for (const prim of heroPrims) {
        expect(prim.attributes?.TEXCOORD_0, `${spec.file} primitive missing TEXCOORD_0`).toBeDefined();
        expect(prim.attributes?.TANGENT, `${spec.file} primitive missing MikkTSpace TANGENT`).toBeDefined();
      }
    }

    // Self-hosted Three.js Basis Universal KTX2 transcoder (works in Vite dev, Quest 3 LAN, GitHub Pages & offline PWA)
    expect(existsSync(join(PUBLIC_DIR, 'assets/basis/basis_transcoder.js'))).toBe(true);
    expect(existsSync(join(PUBLIC_DIR, 'assets/basis/basis_transcoder.wasm'))).toBe(true);
  });

  it('Three.js physical fragment shader keeps lights_fragment_begin anchor and BIOLOGICAL_SKIN_PROFILES covers all 4 species', async () => {
    const THREE = await import('three');
    expect(THREE.ShaderLib.physical.fragmentShader).toContain('#include <lights_fragment_begin>');
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    expect(chunk).toContain('geometryNormal');
    expect(chunk).toContain('geometryViewDir');
    expect(chunk).toContain('directionalLights');
    expect(chunk).toContain('reflectedLight');
    // r187 physical PBR splits raw albedo (diffuseColor) from dielectric diffuse (diffuseContribution)
    const physChunk = THREE.ShaderChunk.lights_physical_fragment;
    expect(physChunk).toContain('material.diffuseContribution');

    const renderProfilesCode = readFileSync(
      join(REPO_ROOT, 'src/render/dino/speciesRenderProfiles.ts'),
      'utf8',
    );
    for (const speciesId of ALL_SPECIES_IDS) {
      expect(renderProfilesCode, `SPECIES_RENDER_PROFILES missing ${speciesId}`).toContain(`${speciesId}: {`);
    }
    const skinShaderCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/dino/skinShader.ts'), 'utf8'),
    );
    expect(skinShaderCode).toContain('material.diffuseContribution');
    expect(skinShaderCode).not.toMatch(/\bdiffuseRoughness\b/);
  });

  it('DinoActor uses post-mixer *AnimQuat restore and SmoothClipBlender (prevents PropertyMixer 1-frame snaps and mid-crossfade weight jumps)', () => {
    const actorCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/render/dino/dinoActor.ts'), 'utf8'));
    // Guardrail 1: wingHandL/R must never be overwritten before mixer.update(), and pre-mixer restore must use *AnimQuat, never *RestQuat!
    expect(actorCode).not.toMatch(/this\.wingHand[LR]\.quaternion\.copy\(/);
    expect(actorCode).not.toMatch(/\.quaternion\.copy\(this\.\w+RestQuat\)/);
    expect(actorCode).toContain('this.wingUpperLAnimQuat.copy(this.wingUpperL.quaternion)');
    // Guardrail 2: crossfades must go through SmoothClipBlender, never raw Three.js crossFadeTo/fadeOut (which hardcode startWeight=1)!
    expect(actorCode).toContain('SmoothClipBlender');
    expect(actorCode).toContain('this.clipBlender.step(');
    expect(actorCode).not.toMatch(/\.crossFadeTo\(/);
    expect(actorCode).not.toMatch(/\.fadeOut\(/);
  });
});

describe('Architecture & LEARNINGS.md Guardrails', () => {
  it('src/core/ (including subdirectories) stays 100% pure TypeScript (zero Three.js or DOM/WebXR dependencies)', () => {
    const coreDir = join(REPO_ROOT, 'src/core');
    const files = walkTs(coreDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must not import three`).not.toMatch(/from\s+['"]three(?:\/|['"])/);
      const codeWithoutStrings = code.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
      expect(codeWithoutStrings, `${file} must not reference browser DOM globals`).not.toMatch(
        /\b(?:window|document|navigator|localStorage|sessionStorage)\b/,
      );
    }
  });

  it('src/xr/sessions/xrSession.ts keeps only local-floor required and uses valid W3C depthTypeRequest enum values', () => {
    const code = stripJsComments(readFileSync(join(REPO_ROOT, 'src/xr/sessions/xrSession.ts'), 'utf8'));
    // Guardrail from docs/LEARNINGS.md: only 'local-floor' in requiredFeatures
    const requiredMatches = [...code.matchAll(/requiredFeatures\s*:\s*\[([^\]]*)\]/g)];
    expect(requiredMatches.length).toBeGreaterThan(0);
    for (const match of requiredMatches) {
      expect(match[1].trim()).toBe("'local-floor'");
    }
    // W3C XRDepthType enum values are 'raw' and 'smooth' — never 'raw-depth' or 'smooth-depth'
    expect(code).not.toContain('raw-depth');
    expect(code).not.toContain('smooth-depth');
    // Three.js must stay >= 0.186 so WebXRManager guards glBinding.getDepthInformation() on gpu-optimized
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const threeVer = pkg.dependencies?.three ?? '';
    const minorMatch = threeVer.match(/0\.(\d+)/);
    expect(minorMatch ? Number(minorMatch[1]) : 0).toBeGreaterThanOrEqual(186);
  });

  it('PWA manifest, app icons, apple-touch-icon, and offline service worker meet Android/iOS/Quest contracts', () => {
    const manifestPath = join(PUBLIC_DIR, 'manifest.webmanifest');
    expect(existsSync(manifestPath), 'Missing public/manifest.webmanifest').toBe(true);
    expect(existsSync(join(PUBLIC_DIR, 'sw.js')), 'Missing public/sw.js').toBe(true);

    interface ManifestIcon {
      src: string;
      sizes: string;
      type: string;
      purpose?: string;
    }
    interface WebManifest {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons?: ManifestIcon[];
    }

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WebManifest;
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');

    const icons = manifest.icons ?? [];
    const has192Any = icons.some((i) => i.sizes === '192x192' && i.purpose === 'any');
    const has512Any = icons.some((i) => i.sizes === '512x512' && i.purpose === 'any');
    const has512Maskable = icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable');
    expect(has192Any, 'manifest must include a 192x192 purpose="any" PNG icon').toBe(true);
    expect(has512Any, 'manifest must include a 512x512 purpose="any" PNG icon').toBe(true);
    expect(has512Maskable, 'manifest must include a 512x512 purpose="maskable" PNG icon').toBe(true);

    for (const icon of icons) {
      const rel = icon.src.replace(/^\.\//, '');
      const fullPath = join(PUBLIC_DIR, rel);
      expect(existsSync(fullPath), `Missing manifest icon file: ${fullPath}`).toBe(true);
      const [expW, expH] = icon.sizes.split('x').map(Number);
      const dims = readPngDimensions(fullPath);
      expect(dims.width).toBe(expW);
      expect(dims.height).toBe(expH);
    }

    const appleIconPath = join(PUBLIC_DIR, 'assets/icons/apple-touch-icon-180.png');
    expect(existsSync(appleIconPath), 'Missing apple-touch-icon-180.png').toBe(true);
    expect(readPngDimensions(appleIconPath)).toEqual({ width: 180, height: 180 });

    // Build-versioned cache busting & controlled SKIP_WAITING update contract
    const swCode = readFileSync(join(PUBLIC_DIR, 'sw.js'), 'utf8');
    expect(swCode).toContain('__AR_DINO_BUILD_VERSION__');
    expect(swCode).toContain('SKIP_WAITING');
    expect(swCode).toContain('caches.delete');

    const pwaControllerCode = readFileSync(join(REPO_ROOT, 'src/ui/pwaController.ts'), 'utf8');
    expect(pwaControllerCode).toContain("updateViaCache: 'none'");

    const viteConfigCode = readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8');
    expect(viteConfigCode).toContain('SW_BUILD_VERSION_PLACEHOLDER');
  });
});

describe('Documentation Freshness & Dev Process Guardrails', () => {
  const REQUIRED_DOC_FILES = [
    'README.md',
    'AGENTS.md',
    '.github/pull_request_template.md',
    'docs/HOW_TO_PLAY.md',
    'docs/DESIGN.md',
    'docs/SPECIES.md',
    'docs/INTERACTIONS.md',
    'docs/CONTROLS.md',
    'docs/ARCHITECTURE.md',
    'docs/ASSET_PIPELINE.md',
    'docs/ROADMAP.md',
    'docs/LEARNINGS.md',
  ] as const;

  it('ships complete player, engineering, and PR process documentation', () => {
    for (const relPath of REQUIRED_DOC_FILES) {
      expect(existsSync(join(REPO_ROOT, relPath)), `Missing required doc file: ${relPath}`).toBe(true);
    }
  });

  it('documents every registered dinosaur species across README, How to Play, Species, Interactions, Controls, and Asset Pipeline', () => {
    const speciesDocs = [
      'README.md',
      'docs/HOW_TO_PLAY.md',
      'docs/SPECIES.md',
      'docs/INTERACTIONS.md',
      'docs/CONTROLS.md',
      'docs/ASSET_PIPELINE.md',
    ];
    for (const relPath of speciesDocs) {
      const content = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      for (const speciesId of ALL_SPECIES_IDS) {
        expect(content, `${relPath} must document species "${speciesId}"`).toContain(speciesId);
      }
    }
  });

  it('documents every Desktop keyboard shortcut from DESKTOP_SHORTCUTS in docs/CONTROLS.md', () => {
    expect(DESKTOP_SHORTCUTS.length).toBeGreaterThanOrEqual(30);
    const controlsDoc = readFileSync(join(REPO_ROOT, 'docs/CONTROLS.md'), 'utf8');
    for (const shortcut of DESKTOP_SHORTCUTS) {
      expect(controlsDoc, `docs/CONTROLS.md must document Desktop shortcut key "${shortcut.key}"`).toContain(
        `| **\`${shortcut.key}\`**`,
      );
    }
  });

  it('keeps Three.js runtime version in README.md, AGENTS.md, and docs/ARCHITECTURE.md synced with package.json', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const threeVer = pkg.dependencies?.three ?? '';
    const minorMatch = threeVer.match(/0\.(\d+)/);
    expect(minorMatch).not.toBeNull();
    const expectedTag = `r${minorMatch![1]}`;

    for (const relPath of ['README.md', 'AGENTS.md', 'docs/ARCHITECTURE.md']) {
      const content = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      expect(content, `${relPath} must mention current Three.js version "${expectedTag}"`).toContain(
        expectedTag,
      );
    }
  });

  it('keeps all relative markdown file links across README.md, AGENTS.md, and docs/*.md valid', () => {
    const markdownFiles = REQUIRED_DOC_FILES.filter((f) => f.endsWith('.md'));
    const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;

    for (const relPath of markdownFiles) {
      const absFile = join(REPO_ROOT, relPath);
      const content = readFileSync(absFile, 'utf8').replace(/```[\s\S]*?```/g, '');
      const baseDir = dirname(absFile);

      for (const match of content.matchAll(linkPattern)) {
        const rawTarget = match[1].trim();
        if (
          rawTarget.startsWith('http://') ||
          rawTarget.startsWith('https://') ||
          rawTarget.startsWith('#') ||
          rawTarget.startsWith('mailto:')
        ) {
          continue;
        }
        const [pathWithoutAnchor] = rawTarget.split('#');
        if (!pathWithoutAnchor) continue;
        const resolvedTarget = resolve(baseDir, pathWithoutAnchor);
        expect(
          existsSync(resolvedTarget),
          `Broken link "${rawTarget}" inside ${relPath} (resolved to ${resolvedTarget})`,
        ).toBe(true);
      }
    }
  });

  it('routes AudioEngine cues through a master soft limiter and DEV-gates traceRecorder uploads', () => {
    const audioCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/audio/audioEngine.ts'), 'utf8'),
    );
    expect(audioCode).toContain('createDynamicsCompressor');
    expect(audioCode).toContain('getOutputNode()');
    const rawDestConnects = audioCode.match(/\.connect\(\s*this\.ctx\.destination\s*\)/g) ?? [];
    // Only the master limiter + fallback masterGain in unlock() may connect directly to ctx.destination
    expect(rawDestConnects.length).toBeLessThanOrEqual(2);

    const traceCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/spatial/traceRecorder.ts'), 'utf8'),
    );
    expect(traceCode).toContain('import.meta.env.DEV');

    const quickRingCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/xrUi/quickRing3D.ts'), 'utf8'),
    );
    expect(quickRingCode).toContain('coreIdx / SLOT_ORDER.length');
  });

  it('keeps the 3D Living Room braided rug flush (<= 3.0 mm above floorY = 0) so dino talons and contact shadows never clip', () => {
    const glbPath = join(PUBLIC_DIR, 'assets/models/living_room.glb');
    const buf = readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      nodes: Array<{ name?: string; mesh?: number }>;
      meshes: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>;
      accessors: Array<{ bufferView: number; byteOffset?: number; count: number }>;
      bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
    };
    const binStart = 20 + jsonLen + 8;

    const archNode = gltf.nodes.find((n) => n.name === 'room_architecture');
    expect(archNode?.mesh).toBeDefined();
    const archMesh = gltf.meshes[archNode!.mesh!];

    let maxRugSurfaceY = 0;
    let foundRugVerts = 0;
    for (const prim of archMesh.primitives) {
      const posIdx = prim.attributes.POSITION;
      if (posIdx === undefined) continue;
      const acc = gltf.accessors[posIdx];
      const bv = gltf.bufferViews[acc.bufferView];
      const baseOff = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
      const stride = bv.byteStride ?? 12;
      for (let i = 0; i < acc.count; i++) {
        const off = baseOff + i * stride;
        const x = buf.readFloatLE(off);
        const y = buf.readFloatLE(off + 4);
        const z = buf.readFloatLE(off + 8);
        // Central rug disc in Three.js Y-up space: centered at (0, z=+0.05), radius <= 1.38 m.
        // Inspect the clear front half (z > 0.3) so sofa/coffee-table legs are excluded.
        const rRug = Math.hypot(x, z - 0.05);
        if (z > 0.3 && rRug >= 1.3 && rRug <= 1.385 && y > 0.0004 && y < 0.035) {
          foundRugVerts++;
          if (y > maxRugSurfaceY) maxRugSurfaceY = y;
        }
      }
    }

    expect(foundRugVerts).toBeGreaterThan(30);
    // Rug top must stay <= 3.0 mm so DinoActor contact shadow (y = 3.0 mm) stays visible and Ptero talons never sink!
    expect(maxRugSurfaceY).toBeLessThanOrEqual(0.003);

    // Fallback procedural rug in src/xr/spatial/mockRoomBuilder.ts must match flush thickness too!
    const mockRoomCode = readFileSync(join(REPO_ROOT, 'src/xr/spatial/mockRoomBuilder.ts'), 'utf8');
    const rugMatch = mockRoomCode.match(/CylinderGeometry\(\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)/);
    expect(rugMatch).not.toBeNull();
    expect(Number(rugMatch![1])).toBeLessThanOrEqual(0.003);
  });

  it('matches rolling toy physics radii to toys.glb outer mesh bounds and isolates squash scale from roll rotation', () => {
    const glbPath = join(PUBLIC_DIR, 'assets/models/toys.glb');
    const buf = readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      nodes: Array<{ name?: string; mesh?: number }>;
      meshes: Array<{ primitives: Array<{ attributes: Record<string, number> }> }>;
      accessors: Array<{ bufferView: number; byteOffset?: number; count: number }>;
      bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
    };
    const binStart = 20 + jsonLen + 8;

    const measureNodeMaxRadius = (nodeName: string): number => {
      const node = gltf.nodes.find((n) => n.name === nodeName);
      expect(node?.mesh, `Missing node ${nodeName} in toys.glb`).toBeDefined();
      const mesh = gltf.meshes[node!.mesh!];
      let maxR = 0;
      for (const prim of mesh.primitives) {
        const posIdx = prim.attributes.POSITION;
        if (posIdx === undefined) continue;
        const acc = gltf.accessors[posIdx];
        const bv = gltf.bufferViews[acc.bufferView];
        const baseOff = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        const stride = bv.byteStride ?? 12;
        for (let i = 0; i < acc.count; i++) {
          const off = baseOff + i * stride;
          const x = buf.readFloatLE(off);
          const y = buf.readFloatLE(off + 4);
          const z = buf.readFloatLE(off + 8);
          const r = Math.hypot(x, y, z);
          if (r > maxR) maxR = r;
        }
      }
      return maxR;
    };

    // Fetch ball physics radius must cover its full sculpted outer radius (incl. equatorial belt & stars)
    const ballMaxR = measureNodeMaxRadius('toy_ball');
    expect(FETCH_BALL_RADIUS).toBeGreaterThanOrEqual(ballMaxR - 0.0005);

    // Bowling melon physics radius must cover its full sculpted body width (>= 71 mm)
    const melonMaxR = measureNodeMaxRadius('toy_melon');
    expect(BOWLING_MELON_RADIUS).toBeGreaterThanOrEqual(melonMaxR - 0.01);

    // Architectural guardrail: non-uniform squash scale MUST live on unrotated wrappers (`ballRoot`/`melonRoot`),
    // NEVER directly on the quaternion-rolled `ballMesh`/`melonMesh`!
    const ballRendererCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/fetchBallRenderer.ts'), 'utf8'),
    );
    const bowlingRendererCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/bowlingRenderer.ts'), 'utf8'),
    );
    expect(ballRendererCode).toContain('this.ballRoot.scale.lerp(');
    expect(ballRendererCode).toContain('computeGroundedSphereVisualY(');
    expect(ballRendererCode).not.toMatch(/this\.ballMesh\.scale\.lerp\(/);
    expect(bowlingRendererCode).toContain('this.melonRoot.scale.set(');
    expect(bowlingRendererCode).toContain('computeGroundedSphereVisualY(');
    expect(bowlingRendererCode).not.toMatch(/this\.melonMesh\.scale\.set\(/);
  });

  it('enforces Three.js r187 rendering, passthrough canvas, atomic load, flipY=false & shared KTX2 precache guardrails', () => {
    for (const file of walkTs(join(REPO_ROOT, 'src'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must use THREE.Timer instead of deprecated THREE.Clock`).not.toMatch(
        /\bTHREE\.Clock\b/,
      );
      expect(code, `${file} must use THREE.PCFShadowMap instead of removed PCFSoftShadowMap`).not.toMatch(
        /\bPCFSoftShadowMap\b/,
      );
      expect(code, `${file} must never call getDepthSensingMesh() (breaks Quest 3)`).not.toContain(
        'getDepthSensingMesh(',
      );
      expect(code, `${file} must keep ACESFilmicToneMapping (avoid over-bright AgX)`).not.toMatch(
        /\bAgXToneMapping\b/,
      );
      expect(code, `${file} must never use transmission > 0 (extra Quest 3 stereo pass)`).not.toMatch(
        /\btransmission\s*[:=]\s*(?!0(?:\.0+)?\b)/,
      );
    }

    const mainCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/main.ts'), 'utf8'));
    const sessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/app/sessionController.ts'), 'utf8'),
    );
    expect(mainCode).toMatch(/new THREE\.WebGLRenderer\(\{[\s\S]*?\balpha:\s*true\b[\s\S]*?\}\)/);
    expect(mainCode).toContain('renderer.setClearColor(0x000000, 0)');
    expect(mainCode).toContain('THREE.ACESFilmicToneMapping');
    expect(sessionCode).toContain('camera.clearViewOffset()');

    const photoSessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/sessions/photoPlayroomSession.ts'), 'utf8'),
    );
    expect(photoSessionCode).toContain('camera.clearViewOffset()');

    // DinoActor atomic load (await loadAsync BEFORE disposeCurrentModel), no diffuseRoughness, acne-free eyes/membranes
    const actorCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/render/dino/dinoActor.ts'), 'utf8'));
    const loadFnStart = actorCode.indexOf('public async load(');
    expect(loadFnStart).toBeGreaterThan(-1);
    const loadAsyncIdx = actorCode.indexOf('await this.loader.loadAsync(', loadFnStart);
    const disposeIdx = actorCode.indexOf('this.disposeCurrentModel()', loadFnStart);
    expect(loadAsyncIdx).toBeGreaterThan(loadFnStart);
    expect(disposeIdx).toBeGreaterThan(loadAsyncIdx);
    expect(actorCode).not.toMatch(/\bdiffuseRoughness\b/);
    expect(actorCode).toContain('!isEyeballMat');
    expect(actorCode).toContain('!isThinMembraneMat');

    // Runtime TextureLoader maps applied onto Blender glTF meshes must set flipY = false
    const roomActorCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/scene/livingRoomActor.ts'), 'utf8'),
    );
    expect(roomActorCode).toContain('tex.flipY = false');

    // Shared self-hosted KTX2 transcoder path + offline PWA precache
    const gltfLoadersCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/scene/gltfLoaders.ts'), 'utf8'),
    );
    expect(gltfLoadersCode).toContain("setTranscoderPath('./assets/basis/')");
    const swCode = readFileSync(join(PUBLIC_DIR, 'sw.js'), 'utf8');
    expect(swCode).toContain('./assets/basis/basis_transcoder.js');
    expect(swCode).toContain('./assets/basis/basis_transcoder.wasm');
  });

  it('enforces Blender 5.3 Python script guardrails (no deprecated use_nodes, Metal-gated EEVEE, KTX2-only, QA safety)', () => {
    const pyDirs = [
      join(REPO_ROOT, 'blender/scripts'),
      join(REPO_ROOT, '.agents/skills/studio-3d-asset-workflow/scripts'),
      join(REPO_ROOT, '.agents/skills/new-wearable/scripts'),
    ];
    const pyFiles: string[] = [];
    for (const dir of pyDirs) {
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.py')) {
          pyFiles.push(join(dir, entry.name));
        }
      }
    }
    expect(pyFiles.length).toBeGreaterThan(0);

    const unguardedEeveeFiles: string[] = [];
    const unstrippedKtx2Files: string[] = [];
    for (const file of pyFiles) {
      const raw = readFileSync(file, 'utf8');
      const codeNoComments = raw.replace(/#.*$/gm, '');
      expect(codeNoComments, `${file} must not assign deprecated mat.use_nodes = True`).not.toMatch(
        /\.use_nodes\s*=\s*True\b/,
      );
      expect(codeNoComments, `${file} must not use superseded WEBP glTF export`).not.toMatch(
        /export_image_format\s*=\s*["']WEBP["']/,
      );
      if (
        /render\.engine\s*=\s*["']BLENDER_EEVEE["']/.test(codeNoComments) &&
        !/_has_metal_gpu|["']METAL["']/.test(codeNoComments)
      ) {
        unguardedEeveeFiles.push(file);
      }
      if (
        /export_image_add_compressed_images\s*=\s*True/.test(codeNoComments) &&
        !codeNoComments.includes('strip_ktx2_fallback_images')
      ) {
        unstrippedKtx2Files.push(file);
      }
    }
    expect(unguardedEeveeFiles, 'BLENDER_EEVEE scripts must gate behind _has_metal_gpu()').toEqual([]);
    expect(
      unstrippedKtx2Files,
      'KTX2 scripts must strip PNG fallbacks via strip_ktx2_fallback_images',
    ).toEqual([]);

    const qaCode = readFileSync(
      join(REPO_ROOT, '.agents/skills/studio-3d-asset-workflow/scripts/qa_inspect_glb.py'),
      'utf8',
    );
    expect(qaCode).toContain('def _decode_embedded_ktx2_images(');
    const overrideStart = qaCode.indexOf('def override_materials(');
    const overrideEnd = overrideStart >= 0 ? qaCode.indexOf('\ndef ', overrideStart + 1) : -1;
    const overrideBody =
      overrideStart >= 0 ? qaCode.slice(overrideStart, overrideEnd === -1 ? undefined : overrideEnd) : '';
    expect(overrideBody).not.toContain('.materials.clear()');
  });

  it('enforces HUD CSS isolation, WebXR dom-overlay beforexrselect & dual-mode dev server ports (5174/5175)', () => {
    const css = readFileSync(join(REPO_ROOT, 'src/style.css'), 'utf8');
    expect(css).toMatch(/\.tool-btn\.hidden\s*\{[^}]*display:\s*none/);
    expect(css).toContain(':xr-overlay');
    expect(css).toMatch(/\.tab-fun-btn\s*\{[^}]*position:\s*sticky/);

    const hudCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/ui/playroomHud.ts'), 'utf8'));
    expect(hudCode).toContain("'beforexrselect'");
    expect(hudCode).toContain('public dispose(');
    const entryCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/ui/entryScreen.ts'), 'utf8'));
    expect(entryCode).toContain('public dispose(');
    expect(entryCode).not.toContain('syncProfileUnlocks');

    const viteCode = stripJsComments(readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8'));
    expect(viteCode).toContain('host: true');
    expect(viteCode).toMatch(/port:\s*disableSsl\s*\?\s*5175\s*:\s*5174/);
  });

  it('enforces centralized GimmickCoordinator teardowns (bans bypassed toys.hide*/clear* & ad-hoc dismiss*IfActive in main.ts & src/app/)', () => {
    const coordCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/gameplay/gimmickCoordinator.ts'), 'utf8'),
    );
    const adapterCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/gimmickAdapter.ts'), 'utf8'),
    );

    // Pure-TS src/core/gameplay/gimmickCoordinator.ts must never import Three.js, DOM, or WebXR
    expect(coordCode).not.toMatch(/from\s+['"]three['"]/);
    expect(coordCode).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);

    // Ban legacy ad-hoc dismissal helpers & direct teardown bypasses across src/main.ts AND every file in src/app/
    const orchestrationFiles = [join(REPO_ROOT, 'src/main.ts'), ...walkTs(join(REPO_ROOT, 'src/app'))];
    expect(orchestrationFiles.length).toBeGreaterThan(1);
    const bannedDirectTeardowns = [
      /toys\.hideBall\s*\(/,
      /toys\.hideTugRope\s*\(/,
      /toys\.clearMelonBowling\s*\(/,
      /toys\.clearXylophone\s*\(/,
      /toys\.clearFlowerRing\s*\(/,
      /toys\.clearHoops\s*\(/,
      /toys\.clearThermal\s*\(/,
      /toys\.hideTreasure\s*\(/,
      /toys\.hideBandInstruments\s*\(/,
      /toys\.hideTambourine\s*\(/,
      /toys\.clearWelcomeGift\s*\(/,
      /toys\.setFireflyActive\s*\(\s*false\s*\)/,
      /bubbleSim\.clear\s*\(/,
      /snowballSim\.clearAll\s*\(/,
    ];
    for (const file of orchestrationFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must not reintroduce dismissFetchBallIfActive`).not.toMatch(
        /\bdismissFetchBallIfActive\b/,
      );
      expect(code, `${file} must not reintroduce dismissTugRopeIfActive`).not.toMatch(
        /\bdismissTugRopeIfActive\b/,
      );
      expect(code, `${file} must not reintroduce dismissOngoingGimmicksForBedtime`).not.toMatch(
        /\bdismissOngoingGimmicksForBedtime\b/,
      );
      for (const re of bannedDirectTeardowns) {
        expect(code, `${file} must route ${re.source} through GimmickCoordinator`).not.toMatch(re);
      }
    }

    // Confirm production adapter owns the exhaustive teardown table
    expect(adapterCode).toContain('Record<GimmickId, (reason: DismissReason) => void>');
  });

  it('enforces layer boundaries, zero-GC render hot loops, audio setTimeout ban, Quest thermal caps & skin/light ceilings', () => {
    // 1. Strict layer direction: src/ui/ is DOM-only (zero Three.js, zero render/app/dev/sim), src/render/ never imports ui/xr/app/dev/sim
    for (const file of walkTs(join(REPO_ROOT, 'src/ui'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} (src/ui/) must stay DOM-only with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(
        code,
        `${file} (src/ui/) must not import src/render/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:render|app|dev|sim)\//);
    }
    for (const file of walkTs(join(REPO_ROOT, 'src/render'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(
        code,
        `${file} (src/render/) must not import src/ui/, src/xr/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:ui|xr|app|dev|sim)\//);
    }

    // 2. Zero per-frame Three.js math/raycaster allocations inside hot-loop update*/sync*/step* methods in src/render/ & src/app/playroomLoop.ts
    const hotAllocRe = /\bnew\s+THREE\.(?:Vector[234]|Quaternion|Matrix[34]|Euler|Box3|Color|Raycaster)\b/;
    const hotMethodStartRe =
      /^\s{2}(?:public|private|protected)?\s*(?:async\s+)?(?:update|sync|step)\w*\s*\(/;
    const hotLoopAllocs: string[] = [];
    for (const file of [
      ...walkTs(join(REPO_ROOT, 'src/render')),
      join(REPO_ROOT, 'src/app/playroomLoop.ts'),
    ]) {
      const lines = stripJsComments(readFileSync(file, 'utf8')).split('\n');
      let inHot = false;
      let sawOpeningBrace = false;
      let braceDepth = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const noStrings = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
        if (!inHot && hotMethodStartRe.test(line)) {
          inHot = true;
          sawOpeningBrace = false;
          braceDepth = 0;
        }
        if (inHot) {
          for (const ch of noStrings) {
            if (ch === '{') {
              braceDepth++;
              sawOpeningBrace = true;
            } else if (ch === '}') {
              braceDepth--;
            }
          }
          if (hotAllocRe.test(noStrings)) {
            hotLoopAllocs.push(`${file}:${i + 1}: ${line.trim()}`);
          }
          if (sawOpeningBrace && braceDepth <= 0) {
            inHot = false;
          }
        }
      }
    }
    expect(
      hotLoopAllocs,
      'Hot-loop Three.js allocations found in src/render/ or src/app/playroomLoop.ts',
    ).toEqual([]);

    // 3. AudioEngine & modular audio cue packs must never use setTimeout/setInterval, and cue packs must never allocate AudioBuffers or bypass master bus
    const audioFiles = walkTs(join(REPO_ROOT, 'src/render/audio'));
    const audioPackFiles = audioFiles.filter(
      (f) => !f.endsWith('/audioEngine.ts') && !f.endsWith('/audioInstruments.ts'),
    );
    for (const file of audioFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must use WebAudio clock scheduling, never setTimeout`).not.toMatch(
        /\bsetTimeout\s*\(/,
      );
      expect(code, `${file} must use WebAudio clock scheduling, never setInterval`).not.toMatch(
        /\bsetInterval\s*\(/,
      );
    }
    for (const file of audioPackFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must reuse pre-baked noiseBuffer instead of createBuffer()`).not.toMatch(
        /\bcreateBuffer\s*\(/,
      );
      expect(code, `${file} must route through AudioBusContext, never .destination`).not.toMatch(
        /\.destination\b/,
      );
    }

    // 4. Biological skin membrane ceilings (<= 0.35 SSS, <= 0.55 backlit) & near-ground PointLight caps (decay = 1.0, intensity <= 0.34)
    const profilesCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/dino/speciesRenderProfiles.ts'), 'utf8'),
    );
    const sssMatches = [...profilesCode.matchAll(/membraneSssStrength:\s*([\d.]+)/g)];
    const backMatches = [...profilesCode.matchAll(/membraneBackStrength:\s*([\d.]+)/g)];
    expect(sssMatches.length, 'Expected membraneSssStrength profile entries').toBeGreaterThan(0);
    expect(backMatches.length, 'Expected membraneBackStrength profile entries').toBeGreaterThan(0);
    for (const m of sssMatches) {
      expect(Number(m[1]), 'membraneSssStrength must stay <= 0.35').toBeLessThanOrEqual(0.35);
    }
    for (const m of backMatches) {
      expect(Number(m[1]), 'membraneBackStrength must stay <= 0.55').toBeLessThanOrEqual(0.55);
    }
    const toyFiles = walkTs(join(REPO_ROOT, 'src/render/toys'));
    const pointLights: RegExpExecArray[] = [];
    for (const file of toyFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      for (const m of code.matchAll(
        /new\s+THREE\.PointLight\(\s*[^,]+,\s*([\d.]+),\s*[\d.]+,\s*([\d.]+)\s*\)/g,
      )) {
        pointLights.push(m);
      }
    }
    expect(pointLights.length).toBeGreaterThan(0);
    for (const m of pointLights) {
      expect(Number(m[1]), 'Near-ground PointLight intensity must stay <= 0.34').toBeLessThanOrEqual(0.34);
      expect(Number(m[2]), 'Near-ground PointLight decay must be 1.0').toBe(1.0);
    }

    // 5. Global TextureLoader flipY = false, RoomEnvironment .dispose(), & InstancedMesh disposal audit
    const missingFlipY: string[] = [];
    const missingRoomEnvDispose: string[] = [];
    const missingInstancedDispose: string[] = [];
    for (const file of walkTs(join(REPO_ROOT, 'src'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      if (code.includes('TextureLoader') && !code.includes('flipY = false')) {
        missingFlipY.push(file);
      }
      if (code.includes('new RoomEnvironment(') && !code.includes('.dispose()')) {
        missingRoomEnvDispose.push(file);
      }
      if (
        code.includes('new THREE.InstancedMesh(') &&
        code.includes('.geometry.dispose()') &&
        !code.includes('instanceof THREE.InstancedMesh') &&
        !/\binstancedMesh\.dispose\s*\(/.test(code)
      ) {
        missingInstancedDispose.push(file);
      }
    }
    expect(missingFlipY, 'Files using TextureLoader must set flipY = false for glTF UVs').toEqual([]);
    expect(missingRoomEnvDispose, 'Files instantiating RoomEnvironment must call .dispose()').toEqual([]);
    expect(
      missingInstancedDispose,
      'Files disposing geometry alongside InstancedMesh must call InstancedMesh.dispose()',
    ).toEqual([]);

    // 6. Quest 3 foveation, shader precompile, mobile AR thermal caps & iOS motion permission ordering
    const mainCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/main.ts'), 'utf8'));
    const sessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/app/sessionController.ts'), 'utf8'),
    );
    expect(sessionCode).toContain('setFoveation(0.75)');
    expect(mainCode).toContain('compileAsync(');
    expect(sessionCode).toContain('Math.min(window.devicePixelRatio, 1.5)');

    const camArCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/sessions/cameraArSession.ts'), 'utf8'),
    );
    expect(camArCode).toMatch(/height:\s*\{\s*ideal:\s*720\s*\}/);
    const reqPermIdx = camArCode.indexOf('this.requestMotionPermission()');
    const getUserMediaIdx = camArCode.indexOf('navigator.mediaDevices.getUserMedia(');
    expect(reqPermIdx).toBeGreaterThan(-1);
    expect(getUserMediaIdx).toBeGreaterThan(reqPermIdx);

    // 7. saveStore.ts preserves every PetRosterSave field via satisfies Required<PetRosterSave>
    const saveCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/persistence/saveStore.ts'), 'utf8'),
    );
    const satisfiesMatches = saveCode.match(/satisfies\s+Required<PetRosterSave>/g) ?? [];
    expect(satisfiesMatches.length).toBeGreaterThanOrEqual(2);

    // 8. src/core/brain/* (including petBrain.ts & facialMorphSolver.ts) remain 100% pure TS, zero Map/Set hot allocations, and exhaustive
    const brainFiles = walkTs(join(REPO_ROOT, 'src/core/brain'));
    expect(brainFiles.length).toBeGreaterThanOrEqual(11);
    for (const file of brainFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must stay pure TS with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(code, `${file} must stay DOM/WebXR-free`).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);
      expect(code, `${file} must avoid Map/Set allocations in brain hot paths`).not.toMatch(
        /\bnew\s+(?:Map|Set)\s*\(/,
      );
    }
    const registryCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/brain/stateRegistry.ts'), 'utf8'),
    );
    expect(registryCode).toContain('STATE_HANDLERS: Record<BrainState, StateStepFn>');
    expect(registryCode).toContain('CLEAR_GIMMICK_HANDLERS: Record<');
  });
});
