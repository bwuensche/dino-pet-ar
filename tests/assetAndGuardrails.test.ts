import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS, getSpeciesConfig } from '../src/core/species.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = join(REPO_ROOT, 'public');

interface GltfAccessor {
  count: number;
}

interface GltfPrimitive {
  mode?: number;
  indices?: number;
  attributes?: Record<string, number>;
}

interface GltfMesh {
  primitives?: GltfPrimitive[];
}

interface GltfJson {
  nodes?: Array<{ name?: string }>;
  skins?: Array<{ joints?: number[] }>;
  meshes?: GltfMesh[];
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

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature (8 bytes) + IHDR length (4) + "IHDR" (4) + width (4 BE) + height (4 BE)
  expect(buf.readUInt32BE(0)).toBe(0x89504e47);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const STANDARD_21_CLIPS = [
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
] as const;

const FLYING_5_CLIPS = ['fly_flap', 'fly_glide', 'takeoff', 'land', 'hand_perch'] as const;
const TRIKE_3_CLIPS = ['spar_paw', 'spar_boop', 'frill_groom'] as const;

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
          ? [...STANDARD_21_CLIPS, ...FLYING_5_CLIPS]
          : speciesId === 'trike_baby'
            ? [...STANDARD_21_CLIPS, ...TRIKE_3_CLIPS]
            : [...STANDARD_21_CLIPS];
      for (const clip of requiredClips) {
        expect(glb.clipNames.has(clip), `${speciesId} missing required clip "${clip}"`).toBe(true);
      }
    });
  }

  it('toys.glb exports all 9 required interactive prop nodes', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/toys.glb'));
    const requiredToys = [
      'toy_berry',
      'toy_biscuit',
      'toy_pepper',
      'toy_fish',
      'toy_amber',
      'toy_fern',
      'toy_melon',
      'toy_ball',
      'toy_firefly',
    ];
    for (const toy of requiredToys) {
      expect(glb.nodeNames.has(toy), `toys.glb missing node "${toy}"`).toBe(true);
    }
  });

  it('wearables.glb exports all 4 required socket wearable nodes', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/wearables.glb'));
    const requiredWearables = [
      'wearable_cozy_scarf',
      'wearable_explorer_hat',
      'wearable_bow_tie',
      'wearable_golden_crown',
    ];
    for (const wearable of requiredWearables) {
      expect(glb.nodeNames.has(wearable), `wearables.glb missing node "${wearable}"`).toBe(true);
    }
  });

  it('egg_and_nest.glb is a valid lightweight glTF 2.0 binary', () => {
    const glb = parseGlb(join(PUBLIC_DIR, 'assets/models/egg_and_nest.glb'));
    expect(glb.triangleCount).toBeGreaterThan(0);
    expect(glb.triangleCount).toBeLessThanOrEqual(10_000);
  });
});

describe('Architecture & LEARNINGS.md Guardrails', () => {
  it('src/core/ (including subdirectories) stays 100% pure TypeScript (zero Three.js or DOM/WebXR dependencies)', () => {
    const walkTs = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkTs(full));
        else if (entry.name.endsWith('.ts')) out.push(full);
      }
      return out;
    };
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

  it('src/xr/xrSession.ts keeps only local-floor required and uses valid W3C depthTypeRequest enum values', () => {
    const code = stripJsComments(readFileSync(join(REPO_ROOT, 'src/xr/xrSession.ts'), 'utf8'));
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
  });
});
