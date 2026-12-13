/**
 * Real-device `.ardtrace.gz` recorder & browser gzip helper.
 * Captures up to 15 seconds of live `SpatialSensorFrame`s on Meta Quest 3 or Android Tablet,
 * compresses via native `CompressionStream('gzip')`, and uploads to the local Vite dev server
 * (`POST /api/dev-trace` -> `tests/fixtures/traces/*.ardtrace.gz`) or downloads locally.
 */

import type { SpatialSensorFrame } from '../../core/spatial/sensorFrame.ts';
import {
  decodeTrace,
  encodeTrace,
  type DecodedTrace,
  type TraceMetadata,
} from '../../core/spatial/traceCodec.ts';

export async function gzipBytes(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return raw;
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  await writer.write(copy);
  await writer.close();
  const buf = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
  // Check gzip magic header 0x1f 0x8b
  if (
    bytes.byteLength >= 2 &&
    bytes[0] === 0x1f &&
    bytes[1] === 0x8b &&
    typeof DecompressionStream !== 'undefined'
  ) {
    const stream = new DecompressionStream('gzip');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writer.write(copy);
    await writer.close();
    const buf = await new Response(stream.readable).arrayBuffer();
    return new Uint8Array(buf);
  }
  return bytes;
}

export async function decodeTraceFileBytes(bytes: Uint8Array): Promise<DecodedTrace> {
  const raw = await gunzipIfNeeded(bytes);
  return decodeTrace(raw);
}

export class SpatialTraceRecorder {
  private recording = false;
  private startMs = 0;
  private maxDurationMs = 15_000;
  private metadata: TraceMetadata | null = null;
  private frames: SpatialSensorFrame[] = [];

  public isRecording(): boolean {
    return this.recording;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public getElapsedSec(nowMs = performance.now()): number {
    if (!this.recording) return 0;
    return Math.max(0, (nowMs - this.startMs) * 0.001);
  }

  public start(meta: Omit<TraceMetadata, 'recordedAtIso'>, maxDurationSec = 15): void {
    this.frames = [];
    this.startMs = performance.now();
    this.maxDurationMs = maxDurationSec * 1000;
    this.metadata = {
      ...meta,
      recordedAtIso: new Date().toISOString(),
    };
    this.recording = true;
  }

  /** Appends a snapshot of a live `SpatialSensorFrame`. Returns true when max duration is reached. */
  public pushFrame(frame: SpatialSensorFrame): boolean {
    if (!this.recording) return false;
    // Clone typed arrays that live XR loops reuse across frames
    const clone: SpatialSensorFrame = {
      timestampMs: frame.timestampMs,
      cameraPose: { ...frame.cameraPose },
      cameraMatrix: new Float32Array(frame.cameraMatrix),
      projMatrix: new Float32Array(frame.projMatrix),
      planes: frame.planes.map((p) => ({
        ...p,
        pose: { ...p.pose },
        worldPolygon: new Float32Array(p.worldPolygon),
      })),
      removedPlaneIds: frame.removedPlaneIds ? [...frame.removedPlaneIds] : undefined,
      meshes: frame.meshes.map((m) => ({
        ...m,
        pose: { ...m.pose },
        vertices: new Float32Array(m.vertices),
        indices: new Uint32Array(m.indices),
      })),
      removedMeshIds: frame.removedMeshIds ? [...frame.removedMeshIds] : undefined,
      hits: frame.hits.map((h) => ({ ...h })),
      cpuDepth: frame.cpuDepth
        ? {
            ...frame.cpuDepth,
            data:
              frame.cpuDepth.data instanceof Float32Array
                ? new Float32Array(frame.cpuDepth.data)
                : new Uint16Array(frame.cpuDepth.data),
            uvMat: new Float32Array(frame.cpuDepth.uvMat),
            projMatrix: new Float32Array(frame.cpuDepth.projMatrix),
            camMatrix: new Float32Array(frame.cpuDepth.camMatrix),
          }
        : null,
    };
    this.frames.push(clone);
    return performance.now() - this.startMs >= this.maxDurationMs;
  }

  /** Stops recording, encodes `.ardtrace.gz`, and uploads to Vite `/api/dev-trace` (or triggers browser download). */
  public async stopAndExport(): Promise<{ savedPath?: string; byteLength: number; frameCount: number }> {
    this.recording = false;
    const frameCount = this.frames.length;
    if (frameCount === 0 || !this.metadata) {
      return { byteLength: 0, frameCount: 0 };
    }

    const raw = encodeTrace(this.metadata, this.frames, { downsampleDepth2x: true });
    const gz = await gzipBytes(raw);
    const isGz = gz.byteLength >= 2 && gz[0] === 0x1f && gz[1] === 0x8b;
    const safeDevice = this.metadata.device.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${safeDevice}_${stamp}.${isGz ? 'ardtrace.gz' : 'ardtrace'}`;

    // Try uploading directly to Vite dev server middleware (`tests/fixtures/traces/<filename>`)
    // Strictly gated to DEV builds so production bundles contain zero upload code.
    if (import.meta.env.DEV) {
      try {
        const payload = new Uint8Array(gz.byteLength);
        payload.set(gz);
        const res = await fetch(`/api/dev-trace?name=${encodeURIComponent(filename)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: payload,
        });
        if (res.ok) {
          const json = (await res.json()) as { path?: string };
          this.frames = [];
          return { savedPath: json.path, byteLength: gz.byteLength, frameCount };
        }
      } catch {
        // Fallback to local file download if dev middleware is unavailable
      }
    }

    const dlPayload = new Uint8Array(gz.byteLength);
    dlPayload.set(gz);
    const blob = new Blob([dlPayload], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.frames = [];
    return { byteLength: gz.byteLength, frameCount };
  }
}
