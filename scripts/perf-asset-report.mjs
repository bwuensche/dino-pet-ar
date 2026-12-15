#!/usr/bin/env node
/**
 * AR Dino Pet — Static 3D Asset, KTX2 Mipmap, Animation Channel & Bundle Profiler
 *
 * Usage:
 *   node scripts/perf-asset-report.mjs
 *   node scripts/perf-asset-report.mjs --json perf-baselines/assets-baseline.json
 *   node scripts/perf-asset-report.mjs --compare perf-baselines/assets-baseline.json
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = join(REPO_ROOT, 'public/assets/models');
const PORTRAITS_DIR = join(REPO_ROOT, 'public/assets/portraits');
const BASIS_DIR = join(REPO_ROOT, 'public/assets/basis');
const DIST_ASSETS_DIR = join(REPO_ROOT, 'dist/assets');

const GLB_MAGIC = 0x46546c67;
const KTX2_MAGIC = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);

// Cold-start blocking .glb list for Lv 1 fresh boot (nest_upgrades.glb is deferred post-first-frame)
const BOOT_BLOCKING_MODELS = new Set([
  'rex_baby.glb',
  'egg_and_nest.glb',
  'toys.glb',
  'wearables.glb',
  'species_costumes.glb',
]);

function round2(n) {
  return Math.round(n * 100) / 100;
}

function inspectGlb(filePath) {
  const raw = readFileSync(filePath);
  const magic = raw.readUInt32LE(0);
  if (magic !== GLB_MAGIC) {
    throw new Error(`Invalid GLB header in ${filePath}`);
  }
  const jsonLen = raw.readUInt32LE(12);
  const gltf = JSON.parse(raw.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeaderOff = 20 + jsonLen;
  const binLen = binHeaderOff + 8 <= raw.byteLength ? raw.readUInt32LE(binHeaderOff) : 0;
  const binBuf = raw.subarray(binHeaderOff + 8, binHeaderOff + 8 + binLen);

  const bufferViews = gltf.bufferViews ?? [];
  const accessors = gltf.accessors ?? [];
  const images = gltf.images ?? [];
  const meshes = gltf.meshes ?? [];
  const materials = gltf.materials ?? [];
  const animations = gltf.animations ?? [];

  // KTX2 inspection: count, sizes, mipmap levelCount
  const imgBvIndices = new Set();
  let ktx2Count = 0;
  let ktx2MipMin = Infinity;
  let ktx2MipMax = 0;
  let ktx2ZeroMipCount = 0;
  for (const img of images) {
    if (typeof img.bufferView !== 'number') continue;
    imgBvIndices.add(img.bufferView);
    const bv = bufferViews[img.bufferView];
    if (!bv) continue;
    const off = bv.byteOffset ?? 0;
    const slice = binBuf.subarray(off, off + bv.byteLength);
    if (slice.byteLength >= 44 && slice.subarray(0, 12).equals(KTX2_MAGIC)) {
      ktx2Count += 1;
      // KTX2 header offset 40 = uint32 levelCount
      const levelCount = slice.readUInt32LE(40);
      const effectiveLevels = levelCount === 0 ? 1 : levelCount;
      ktx2MipMin = Math.min(ktx2MipMin, effectiveLevels);
      ktx2MipMax = Math.max(ktx2MipMax, effectiveLevels);
      if (effectiveLevels <= 1) ktx2ZeroMipCount += 1;
    }
  }

  // Animation channel & constant-track analysis
  const animBvIndices = new Set();
  let animChannelsTotal = 0;
  let animChannelsConstant = 0;
  let animKeyframesTotal = 0;
  for (const anim of animations) {
    const samplers = anim.samplers ?? [];
    for (const s of samplers) {
      for (const accIdx of [s.input, s.output]) {
        const acc = accessors[accIdx];
        if (acc && typeof acc.bufferView === 'number') animBvIndices.add(acc.bufferView);
      }
    }
    for (const ch of anim.channels ?? []) {
      animChannelsTotal += 1;
      const sampler = samplers[ch.sampler];
      const inAcc = sampler ? accessors[sampler.input] : undefined;
      const outAcc = sampler ? accessors[sampler.output] : undefined;
      const count = inAcc?.count ?? 0;
      animKeyframesTotal += count;
      if (count <= 1) {
        animChannelsConstant += 1;
      } else if (count === 2 && outAcc && outAcc.componentType === 5126 && typeof outAcc.bufferView === 'number') {
        const comps =
          outAcc.type === 'VEC4' ? 4 : outAcc.type === 'VEC3' ? 3 : outAcc.type === 'VEC2' ? 2 : 1;
        const bv = bufferViews[outAcc.bufferView];
        const baseOff = (bv?.byteOffset ?? 0) + (outAcc.byteOffset ?? 0);
        if (bv && baseOff + comps * 8 <= binBuf.byteLength) {
          let maxDiff = 0;
          for (let c = 0; c < comps; c++) {
            const v0 = binBuf.readFloatLE(baseOff + c * 4);
            const v1 = binBuf.readFloatLE(baseOff + (comps + c) * 4);
            const d = Math.abs(v1 - v0);
            if (d > maxDiff) maxDiff = d;
          }
          if (maxDiff < 1e-5) animChannelsConstant += 1;
        }
      }
    }
  }

  let textureBytes = 0;
  let animationBytes = 0;
  let geometryBytes = 0;
  for (let i = 0; i < bufferViews.length; i++) {
    const len = bufferViews[i].byteLength ?? 0;
    if (imgBvIndices.has(i)) textureBytes += len;
    else if (animBvIndices.has(i)) animationBytes += len;
    else geometryBytes += len;
  }

  // Mesh / primitive / triangle / morph / physical material metrics
  let primitiveCount = 0;
  let morphPrimitiveCount = 0;
  let triangleCount = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      primitiveCount += 1;
      if (Array.isArray(prim.targets) && prim.targets.length > 0) morphPrimitiveCount += 1;
      const mode = prim.mode ?? 4;
      const idxCount =
        prim.indices !== undefined
          ? (accessors[prim.indices]?.count ?? 0)
          : prim.attributes?.POSITION !== undefined
            ? (accessors[prim.attributes.POSITION]?.count ?? 0)
            : 0;
      if (mode === 4) triangleCount += Math.floor(idxCount / 3);
      else if ((mode === 5 || mode === 6) && idxCount >= 3) triangleCount += idxCount - 2;
    }
  }

  let physicalMaterialCount = 0;
  for (const mat of materials) {
    const exts = mat.extensions ?? {};
    if (
      'KHR_materials_clearcoat' in exts ||
      'KHR_materials_sheen' in exts ||
      'KHR_materials_iridescence' in exts ||
      'KHR_materials_transmission' in exts
    ) {
      physicalMaterialCount += 1;
    }
  }

  const extensionsUsed = gltf.extensionsUsed ?? [];

  return {
    file: basename(filePath),
    totalBytes: raw.byteLength,
    jsonBytes: jsonLen,
    binBytes: binLen,
    textureBytes,
    geometryBytes,
    animationBytes,
    triangleCount,
    primitiveCount,
    morphPrimitiveCount,
    materialCount: materials.length,
    physicalMaterialCount,
    imageCount: images.length,
    ktx2Count,
    ktx2MipMin: ktx2Count > 0 ? ktx2MipMin : 0,
    ktx2MipMax,
    ktx2SingleLevelCount: ktx2ZeroMipCount,
    animationCount: animations.length,
    animChannelsTotal,
    animChannelsConstant,
    animConstantPct:
      animChannelsTotal > 0 ? round2((animChannelsConstant / animChannelsTotal) * 100) : 0,
    animKeyframesTotal,
    hasQuantization: extensionsUsed.includes('KHR_mesh_quantization'),
    hasMeshopt: extensionsUsed.includes('EXT_meshopt_compression'),
  };
}

function collectFilesReport(dir, filterFn) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => filterFn(f))
    .sort()
    .map((f) => {
      const full = join(dir, f);
      const st = statSync(full);
      if (!st.isFile()) return null;
      const raw = readFileSync(full);
      return {
        file: f,
        rawBytes: raw.byteLength,
        gzipBytes: gzipSync(raw, { level: 6 }).byteLength,
      };
    })
    .filter(Boolean);
}

function buildReport() {
  const modelFiles = readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();
  const models = modelFiles.map((f) => inspectGlb(join(MODELS_DIR, f)));
  const portraits = collectFilesReport(PORTRAITS_DIR, (f) => /\.(png|webp|avif|jpg|jpeg)$/i.test(f));
  const basis = collectFilesReport(BASIS_DIR, (f) => /\.(js|wasm)$/i.test(f));
  const distBundles = collectFilesReport(DIST_ASSETS_DIR, (f) => /\.(js|css|wasm)$/i.test(f));

  const totals = {
    modelCount: models.length,
    modelsTotalBytes: models.reduce((s, m) => s + m.totalBytes, 0),
    modelsJsonBytes: models.reduce((s, m) => s + m.jsonBytes, 0),
    modelsGeometryBytes: models.reduce((s, m) => s + m.geometryBytes, 0),
    modelsTextureBytes: models.reduce((s, m) => s + m.textureBytes, 0),
    modelsAnimationBytes: models.reduce((s, m) => s + m.animationBytes, 0),
    bootBlockingGlbBytes: models
      .filter((m) => BOOT_BLOCKING_MODELS.has(m.file))
      .reduce((s, m) => s + m.totalBytes, 0),
    ktx2TotalCount: models.reduce((s, m) => s + m.ktx2Count, 0),
    ktx2SingleLevelCount: models.reduce((s, m) => s + m.ktx2SingleLevelCount, 0),
    animChannelsTotal: models.reduce((s, m) => s + m.animChannelsTotal, 0),
    animChannelsConstant: models.reduce((s, m) => s + m.animChannelsConstant, 0),
    portraitsTotalBytes: portraits.reduce((s, p) => s + p.rawBytes, 0),
    distJsRawBytes: distBundles
      .filter((b) => b.file.endsWith('.js') && !b.file.startsWith('basis_transcoder'))
      .reduce((s, b) => s + b.rawBytes, 0),
    distJsGzipBytes: distBundles
      .filter((b) => b.file.endsWith('.js') && !b.file.startsWith('basis_transcoder'))
      .reduce((s, b) => s + b.gzipBytes, 0),
    distCssRawBytes: distBundles
      .filter((b) => b.file.endsWith('.css'))
      .reduce((s, b) => s + b.rawBytes, 0),
  };

  return {
    schemaVersion: 1,
    recordedAtIso: new Date().toISOString(),
    totals,
    models,
    portraits,
    basis,
    distBundles,
  };
}

function fmtKb(bytes) {
  return `${round2(bytes / 1024).toFixed(1)} KB`;
}

function fmtDelta(curr, prev) {
  const diff = curr - prev;
  if (diff === 0) return '0';
  const sign = diff > 0 ? '+' : '';
  const pct = prev > 0 ? ` (${sign}${round2((diff / prev) * 100)}%)` : '';
  return `${sign}${fmtKb(diff)}${pct}`;
}

function printReport(report, prev) {
  console.log('\n=== AR Dino Pet — Static 3D Asset & Bundle Performance Report ===\n');
  console.log(
    'Model                    | Total      | JSON     | Geom     | Tex      | Anim     | KTX2 mips  | Const Anim | Prims/Mats(Phys)',
  );
  console.log(
    '-------------------------+------------+----------+----------+----------+----------+------------+------------+-----------------',
  );
  for (const m of report.models) {
    const mipStr = m.ktx2Count > 0 ? `${m.ktx2Count} (${m.ktx2MipMin}-${m.ktx2MipMax}L)` : '-';
    const animStr =
      m.animChannelsTotal > 0 ? `${m.animConstantPct.toFixed(0)}% (${m.animChannelsConstant}/${m.animChannelsTotal})` : '-';
    console.log(
      `${m.file.padEnd(24)} | ${fmtKb(m.totalBytes).padStart(10)} | ${fmtKb(m.jsonBytes).padStart(8)} | ${fmtKb(m.geometryBytes).padStart(8)} | ${fmtKb(m.textureBytes).padStart(8)} | ${fmtKb(m.animationBytes).padStart(8)} | ${mipStr.padStart(10)} | ${animStr.padStart(10)} | ${m.primitiveCount}/${m.materialCount} (${m.physicalMaterialCount} phys)`,
    );
  }

  const t = report.totals;
  console.log('\nTotals:');
  console.log(`  All ${t.modelCount} GLBs:            ${fmtKb(t.modelsTotalBytes)} (JSON ${fmtKb(t.modelsJsonBytes)}, Geom ${fmtKb(t.modelsGeometryBytes)}, Tex ${fmtKb(t.modelsTextureBytes)}, Anim ${fmtKb(t.modelsAnimationBytes)})`);
  console.log(`  Cold-start blocking:    ${fmtKb(t.bootBlockingGlbBytes)} (${BOOT_BLOCKING_MODELS.size} GLBs awaited before Entry Screen)`);
  console.log(`  KTX2 single-level:      ${t.ktx2SingleLevelCount} / ${t.ktx2TotalCount} textures lack mipmaps (levelCount=1)`);
  console.log(
    `  Constant anim channels: ${t.animChannelsConstant} / ${t.animChannelsTotal} (${t.animChannelsTotal > 0 ? round2((t.animChannelsConstant / t.animChannelsTotal) * 100) : 0}%)`,
  );
  console.log(`  Portraits:              ${fmtKb(t.portraitsTotalBytes)} (${report.portraits.length} files)`);
  if (report.distBundles.length > 0) {
    console.log(`  dist/ JS (app+three):   ${fmtKb(t.distJsRawBytes)} raw / ${fmtKb(t.distJsGzipBytes)} gzip`);
    console.log(`  dist/ CSS:              ${fmtKb(t.distCssRawBytes)} raw`);
    for (const b of report.distBundles) {
      console.log(`    - ${b.file.padEnd(36)} ${fmtKb(b.rawBytes).padStart(10)} raw | ${fmtKb(b.gzipBytes).padStart(9)} gzip`);
    }
  } else {
    console.log('  dist/ bundles:          (not built yet — run `pnpm run build` to measure)');
  }

  if (prev?.totals) {
    const pt = prev.totals;
    console.log('\nDelta vs Baseline:');
    console.log(`  All GLBs:               ${fmtDelta(t.modelsTotalBytes, pt.modelsTotalBytes)}`);
    console.log(`  Cold-start blocking:    ${fmtDelta(t.bootBlockingGlbBytes, pt.bootBlockingGlbBytes)}`);
    console.log(`  GLB JSON overhead:      ${fmtDelta(t.modelsJsonBytes, pt.modelsJsonBytes)}`);
    console.log(`  GLB Geometry buffers:   ${fmtDelta(t.modelsGeometryBytes, pt.modelsGeometryBytes)}`);
    console.log(`  GLB Animation buffers:  ${fmtDelta(t.modelsAnimationBytes, pt.modelsAnimationBytes)}`);
    console.log(`  KTX2 missing mipmaps:   ${t.ktx2SingleLevelCount - pt.ktx2SingleLevelCount} (${pt.ktx2SingleLevelCount} -> ${t.ktx2SingleLevelCount})`);
    console.log(`  Constant anim channels: ${t.animChannelsConstant - pt.animChannelsConstant} (${pt.animChannelsConstant} -> ${t.animChannelsConstant})`);
    console.log(`  dist/ JS raw:           ${fmtDelta(t.distJsRawBytes, pt.distJsRawBytes)}`);
    console.log(`  dist/ JS gzip:          ${fmtDelta(t.distJsGzipBytes, pt.distJsGzipBytes)}`);
  }
  console.log('');
}

const args = process.argv.slice(2);
let jsonOutPath = null;
let comparePath = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json' && args[i + 1]) {
    jsonOutPath = args[++i];
  } else if (args[i] === '--compare' && args[i + 1]) {
    comparePath = args[++i];
  }
}

const report = buildReport();
const prev = comparePath && existsSync(comparePath) ? JSON.parse(readFileSync(comparePath, 'utf8')) : null;

printReport(report, prev);

if (jsonOutPath) {
  const absOut = resolve(REPO_ROOT, jsonOutPath);
  mkdirSync(dirname(absOut), { recursive: true });
  writeFileSync(absOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Saved JSON asset baseline -> ${jsonOutPath}`);
}
