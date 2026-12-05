/**
 * Compact, dependency-free length-prefixed binary trace format (`.ardtrace`) for recording
 * real Meta Quest 3 / Android ARCore WebXR spatial sessions and replaying them deterministically
 * in Vitest and the Desktop Spatial Test Ground.
 *
 * Pure TypeScript — zero Three.js or DOM imports.
 */

import {
  poseToMatrix4,
  type RigidPose,
  type SpatialCpuDepthSample,
  type SpatialHitEntityType,
  type SpatialHitSample,
  type SpatialMeshSample,
  type SpatialPlaneSample,
  type SpatialSensorFrame,
} from './sensorFrame.ts';

export const ARDTRACE_MAGIC = 0x54445241; // "ARDT" little-endian
export const ARDTRACE_VERSION = 1;

export const TAG_POSE = 0x01;
export const TAG_PLANE_DELTA = 0x02;
export const TAG_MESH_DELTA = 0x03;
export const TAG_HIT_BATCH = 0x04;
export const TAG_DEPTH_FRAME = 0x05;
export const TAG_ENTITY_REMOVED = 0x06;

export interface TraceMetadata {
  device: string;
  userAgent?: string;
  depthUsage?: string;
  depthType?: string;
  depthFormat?: string;
  rawValueToMeters?: number;
  recordedAtIso: string;
  note?: string;
}

export interface DecodedTrace {
  metadata: TraceMetadata;
  frames: SpatialSensorFrame[];
}

const KNOWN_LABELS = [
  'other',
  'floor',
  'ceiling',
  'wall',
  'wall_face',
  'wall face',
  'couch',
  'sofa',
  'table',
  'desk',
  'bed',
  'chair',
  'storage',
  'cabinet',
  'shelf',
  'window frame',
  'door frame',
  'global mesh',
  'furniture',
] as const;

function labelToId(label: string): number {
  const norm = label.toLowerCase().trim();
  const idx = (KNOWN_LABELS as readonly string[]).indexOf(norm);
  return idx >= 0 ? idx : 0;
}

function idToLabel(id: number): string {
  return KNOWN_LABELS[id] ?? 'other';
}

function entityTypeToByte(t: SpatialHitEntityType): number {
  if (t === 'plane') return 0;
  if (t === 'point') return 1;
  return 2;
}

function byteToEntityType(b: number): SpatialHitEntityType {
  if (b === 0) return 'plane';
  if (b === 1) return 'point';
  return 'mesh';
}

/**
 * 2x min-pooling for depth frames so thin obstacle edges (chair/table legs) are preserved
 * while cutting recorded trace payload size by 4x (e.g. 160x90 -> 80x45).
 */
export function minPoolDepth2x(
  src: Uint16Array | Float32Array,
  srcW: number,
  srcH: number,
  rawValueToMeters: number,
): { width: number; height: number; data: Uint16Array; rawValueToMeters: number } {
  const dstW = Math.max(1, srcW >> 1);
  const dstH = Math.max(1, srcH >> 1);
  const dst = new Uint16Array(dstW * dstH);
  const isFloat = src instanceof Float32Array;
  // Store quantized millimeters (rawValueToMeters = 0.001) when converting float32 -> uint16
  const outScale = isFloat ? 0.001 : rawValueToMeters;
  const toUnit = isFloat ? 1000.0 : 1.0;

  for (let y = 0; y < dstH; y++) {
    const sy0 = y * 2;
    const sy1 = Math.min(srcH - 1, sy0 + 1);
    for (let x = 0; x < dstW; x++) {
      const sx0 = x * 2;
      const sx1 = Math.min(srcW - 1, sx0 + 1);
      const v0 = src[sy0 * srcW + sx0];
      const v1 = src[sy0 * srcW + sx1];
      const v2 = src[sy1 * srcW + sx0];
      const v3 = src[sy1 * srcW + sx1];
      let minV = Infinity;
      if (v0 > 0 && v0 < minV) minV = v0;
      if (v1 > 0 && v1 < minV) minV = v1;
      if (v2 > 0 && v2 < minV) minV = v2;
      if (v3 > 0 && v3 < minV) minV = v3;
      if (Number.isFinite(minV)) {
        const q = Math.round(minV * toUnit);
        dst[y * dstW + x] = q > 65535 ? 65535 : q;
      }
    }
  }
  return { width: dstW, height: dstH, data: dst, rawValueToMeters: outScale };
}

class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initialCapacity = 65536) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const need = this.pos + extra;
    if (need <= this.buf.byteLength) return;
    let next = this.buf.byteLength * 2;
    while (next < need) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(this.buf.subarray(0, this.pos));
    this.buf = grown;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.view.setUint8(this.pos, v);
    this.pos += 1;
  }

  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }

  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, v, true);
    this.pos += 4;
  }

  f32(v: number): void {
    this.ensure(4);
    this.view.setFloat32(this.pos, v, true);
    this.pos += 4;
  }

  f64(v: number): void {
    this.ensure(8);
    this.view.setFloat64(this.pos, v, true);
    this.pos += 8;
  }

  bytes(src: Uint8Array): void {
    this.ensure(src.byteLength);
    this.buf.set(src, this.pos);
    this.pos += src.byteLength;
  }

  pose(p: RigidPose): void {
    this.f32(p.px);
    this.f32(p.py);
    this.f32(p.pz);
    this.f32(p.qx);
    this.f32(p.qy);
    this.f32(p.qz);
    this.f32(p.qw);
  }

  f32Array(arr: ArrayLike<number>, count = arr.length): void {
    this.ensure(count * 4);
    for (let i = 0; i < count; i++) {
      this.view.setFloat32(this.pos, arr[i], true);
      this.pos += 4;
    }
  }

  u16Array(arr: ArrayLike<number>, count = arr.length): void {
    this.ensure(count * 2);
    for (let i = 0; i < count; i++) {
      this.view.setUint16(this.pos, arr[i], true);
      this.pos += 2;
    }
  }

  u32Array(arr: ArrayLike<number>, count = arr.length): void {
    this.ensure(count * 4);
    for (let i = 0; i < count; i++) {
      this.view.setUint32(this.pos, arr[i], true);
      this.pos += 4;
    }
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

class BinaryReader {
  private readonly view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  remaining(): number {
    return this.buf.byteLength - this.pos;
  }

  u8(): number {
    const v = this.view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  u16(): number {
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  u32(): number {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f32(): number {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64(): number {
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  bytes(len: number): Uint8Array {
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  pose(): RigidPose {
    return {
      px: this.f32(),
      py: this.f32(),
      pz: this.f32(),
      qx: this.f32(),
      qy: this.f32(),
      qz: this.f32(),
      qw: this.f32(),
    };
  }

  f32Array(count: number): Float32Array {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = this.view.getFloat32(this.pos, true);
      this.pos += 4;
    }
    return out;
  }

  u16Array(count: number): Uint16Array {
    const out = new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = this.view.getUint16(this.pos, true);
      this.pos += 2;
    }
    return out;
  }

  u32Array(count: number): Uint32Array {
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = this.view.getUint32(this.pos, true);
      this.pos += 4;
    }
    return out;
  }
}

/** Encodes a sequence of `SpatialSensorFrame`s into the compact binary `.ardtrace` format. */
export function encodeTrace(
  metadata: TraceMetadata,
  frames: readonly SpatialSensorFrame[],
  options: { downsampleDepth2x?: boolean } = {},
): Uint8Array {
  const w = new BinaryWriter();
  w.u32(ARDTRACE_MAGIC);
  w.u16(ARDTRACE_VERSION);
  const metaBytes = new TextEncoder().encode(JSON.stringify(metadata));
  w.u32(metaBytes.byteLength);
  w.bytes(metaBytes);

  const downsample = options.downsampleDepth2x ?? true;

  for (const frame of frames) {
    // 0x01 POSE starts a frame boundary
    w.u8(TAG_POSE);
    w.f64(frame.timestampMs);
    w.pose(frame.cameraPose);
    w.f32Array(frame.projMatrix, 16);

    // 0x06 ENTITY_REMOVED
    if (frame.removedPlaneIds) {
      for (const id of frame.removedPlaneIds) {
        w.u8(TAG_ENTITY_REMOVED);
        w.u8(0); // plane
        w.u32(id);
      }
    }
    if (frame.removedMeshIds) {
      for (const id of frame.removedMeshIds) {
        w.u8(TAG_ENTITY_REMOVED);
        w.u8(1); // mesh
        w.u32(id);
      }
    }

    // 0x02 PLANE_DELTA
    for (const p of frame.planes) {
      w.u8(TAG_PLANE_DELTA);
      w.u32(p.id);
      w.u8(p.orientation === 'horizontal' ? 0 : 1);
      w.u8(labelToId(p.label));
      w.pose(p.pose);
      w.f64(p.lastChangedTime);
      const vertCount = Math.floor(p.worldPolygon.length / 3);
      w.u16(vertCount);
      w.f32Array(p.worldPolygon, vertCount * 3);
    }

    // 0x03 MESH_DELTA
    for (const m of frame.meshes) {
      w.u8(TAG_MESH_DELTA);
      w.u32(m.id);
      w.u8(labelToId(m.label));
      w.u8(m.isBounded ? 1 : 0);
      w.pose(m.pose);
      w.f64(m.lastChangedTime);
      w.u32(m.vertices.length);
      w.u32(m.indices.length);
      w.f32Array(m.vertices);
      w.u32Array(m.indices);
    }

    // 0x04 HIT_BATCH
    if (frame.hits.length > 0) {
      const count = Math.min(255, frame.hits.length);
      w.u8(TAG_HIT_BATCH);
      w.u8(count);
      for (let i = 0; i < count; i++) {
        const h = frame.hits[i];
        w.u8(h.rayId & 0xff);
        w.u8(entityTypeToByte(h.entityType));
        w.f32(h.originX);
        w.f32(h.originY);
        w.f32(h.originZ);
        w.f32(h.dirX);
        w.f32(h.dirY);
        w.f32(h.dirZ);
        w.f32(h.hitX);
        w.f32(h.hitY);
        w.f32(h.hitZ);
        w.f32(h.normalX);
        w.f32(h.normalY);
        w.f32(h.normalZ);
        w.f32(h.distance);
      }
    }

    // 0x05 DEPTH_FRAME
    if (frame.cpuDepth) {
      const d = frame.cpuDepth;
      w.u8(TAG_DEPTH_FRAME);
      w.u8(d.isRaw ? 1 : 0);
      if (downsample && d.width >= 64 && d.height >= 36) {
        const pooled = minPoolDepth2x(d.data, d.width, d.height, d.rawValueToMeters);
        w.u16(pooled.width);
        w.u16(pooled.height);
        w.f32(pooled.rawValueToMeters);
        w.f32Array(d.uvMat, 16);
        w.f32Array(d.projMatrix, 16);
        w.f32Array(d.camMatrix, 16);
        w.u16Array(pooled.data);
      } else {
        const u16 =
          d.data instanceof Uint16Array
            ? d.data
            : Uint16Array.from(d.data, (v) => Math.max(0, Math.min(65535, Math.round(v * 1000))));
        const scale = d.data instanceof Uint16Array ? d.rawValueToMeters : 0.001;
        w.u16(d.width);
        w.u16(d.height);
        w.f32(scale);
        w.f32Array(d.uvMat, 16);
        w.f32Array(d.projMatrix, 16);
        w.f32Array(d.camMatrix, 16);
        w.u16Array(u16);
      }
    }
  }

  return w.finish();
}

/** Decodes a binary `.ardtrace` payload back into metadata and deterministic `SpatialSensorFrame`s. */
export function decodeTrace(bytes: Uint8Array): DecodedTrace {
  const r = new BinaryReader(bytes);
  const magic = r.u32();
  if (magic !== ARDTRACE_MAGIC) {
    throw new Error(`Invalid .ardtrace magic: 0x${magic.toString(16)}`);
  }
  const version = r.u16();
  if (version !== ARDTRACE_VERSION) {
    throw new Error(`Unsupported .ardtrace version: ${version}`);
  }
  const metaLen = r.u32();
  const metaText = new TextDecoder().decode(r.bytes(metaLen));
  const metadata = JSON.parse(metaText) as TraceMetadata;

  const frames: SpatialSensorFrame[] = [];
  let current: SpatialSensorFrame | null = null;

  while (r.remaining() > 0) {
    const tag = r.u8();
    switch (tag) {
      case TAG_POSE: {
        const timestampMs = r.f64();
        const cameraPose = r.pose();
        const projMatrix = r.f32Array(16);
        const cameraMatrix = poseToMatrix4(cameraPose, new Float32Array(16));
        current = {
          timestampMs,
          cameraPose,
          cameraMatrix,
          projMatrix,
          planes: [],
          removedPlaneIds: [],
          meshes: [],
          removedMeshIds: [],
          hits: [],
          cpuDepth: null,
        };
        frames.push(current);
        break;
      }
      case TAG_PLANE_DELTA: {
        const id = r.u32();
        const orientation = r.u8() === 0 ? 'horizontal' : 'vertical';
        const label = idToLabel(r.u8());
        const pose = r.pose();
        const lastChangedTime = r.f64();
        const vertCount = r.u16();
        const worldPolygon = r.f32Array(vertCount * 3);
        const sample: SpatialPlaneSample = {
          id,
          orientation,
          label,
          pose,
          worldPolygon,
          lastChangedTime,
        };
        current?.planes.push(sample);
        break;
      }
      case TAG_MESH_DELTA: {
        const id = r.u32();
        const label = idToLabel(r.u8());
        const isBounded = r.u8() === 1;
        const pose = r.pose();
        const lastChangedTime = r.f64();
        const vLen = r.u32();
        const iLen = r.u32();
        const vertices = r.f32Array(vLen);
        const indices = r.u32Array(iLen);
        const sample: SpatialMeshSample = {
          id,
          label,
          isBounded,
          pose,
          vertices,
          indices,
          lastChangedTime,
        };
        current?.meshes.push(sample);
        break;
      }
      case TAG_HIT_BATCH: {
        const count = r.u8();
        for (let i = 0; i < count; i++) {
          const hit: SpatialHitSample = {
            rayId: r.u8(),
            entityType: byteToEntityType(r.u8()),
            originX: r.f32(),
            originY: r.f32(),
            originZ: r.f32(),
            dirX: r.f32(),
            dirY: r.f32(),
            dirZ: r.f32(),
            hitX: r.f32(),
            hitY: r.f32(),
            hitZ: r.f32(),
            normalX: r.f32(),
            normalY: r.f32(),
            normalZ: r.f32(),
            distance: r.f32(),
          };
          current?.hits.push(hit);
        }
        break;
      }
      case TAG_DEPTH_FRAME: {
        const isRaw = r.u8() === 1;
        const width = r.u16();
        const height = r.u16();
        const rawValueToMeters = r.f32();
        const uvMat = r.f32Array(16);
        const projMatrix = r.f32Array(16);
        const camMatrix = r.f32Array(16);
        const data = r.u16Array(width * height);
        const depth: SpatialCpuDepthSample = {
          width,
          height,
          rawValueToMeters,
          isFloat: false,
          isRaw,
          data,
          uvMat,
          projMatrix,
          camMatrix,
        };
        if (current) current.cpuDepth = depth;
        break;
      }
      case TAG_ENTITY_REMOVED: {
        const kind = r.u8();
        const id = r.u32();
        if (current) {
          if (kind === 0) current.removedPlaneIds?.push(id);
          else current.removedMeshIds?.push(id);
        }
        break;
      }
      default:
        throw new Error(`Unknown .ardtrace record tag: 0x${tag.toString(16)}`);
    }
  }

  return { metadata, frames };
}
