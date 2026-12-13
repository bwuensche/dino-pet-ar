/**
 * Zero-GC Android Chrome ARCore CPU Depth reader (`XRCPUDepthInformation`) alongside Three.js r187+.
 * Handles `luminance-alpha` / `unsigned-short` (`Uint16Array`) and `float32` (`Float32Array`),
 * `depthType` (`'raw'` vs `'smooth'`), `matchDepthView: false` (`depthInfo.transform`),
 * and Chrome 139+ runtime `pauseDepthSensing()` / `resumeDepthSensing()`.
 */

import type { SpatialCpuDepthSample } from '../../core/spatial/sensorFrame.ts';

interface XRSessionDepthExt extends XRSession {
  depthUsage?: 'cpu-optimized' | 'gpu-optimized';
  depthDataFormat?: 'luminance-alpha' | 'float32' | 'unsigned-short';
  depthType?: 'raw' | 'smooth';
  depthActive?: boolean;
  pauseDepthSensing?: () => void;
  resumeDepthSensing?: () => void;
}

interface XRCPUDepthInfoExt {
  width: number;
  height: number;
  rawValueToMeters: number;
  data: ArrayBuffer;
  normDepthBufferFromNormView: { matrix: Float32Array };
  transform?: { matrix: Float32Array };
  projectionMatrix?: Float32Array;
}

export class AndroidCpuDepthSampler {
  private readonly uvMat = new Float32Array(16);
  private readonly projMat = new Float32Array(16);
  private readonly camMat = new Float32Array(16);
  private lastSampleMs = 0;

  /**
   * Extracts a `SpatialCpuDepthSample` from the current `XRFrame` at up to `10 Hz`
   * when `session.depthUsage === 'cpu-optimized'`. Returns `null` if unavailable or throttled.
   */
  public sample(
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    nowMs: number,
    minIntervalMs = 100,
  ): SpatialCpuDepthSample | null {
    if (nowMs - this.lastSampleMs < minIntervalMs) return null;
    const session = frame.session as XRSessionDepthExt;
    if (session.depthUsage !== 'cpu-optimized') return null;
    if ('depthActive' in session && session.depthActive === false) return null;

    if (typeof frame.getDepthInformation !== 'function') return null;

    const pose = frame.getViewerPose(refSpace);
    if (!pose || pose.views.length === 0) return null;
    const view = pose.views[0];

    let depthInfo: XRCPUDepthInfoExt | null = null;
    try {
      depthInfo = (frame.getDepthInformation(view) as unknown as XRCPUDepthInfoExt | null) ?? null;
    } catch {
      return null;
    }
    if (!depthInfo || depthInfo.width <= 0 || depthInfo.height <= 0 || !depthInfo.data) return null;

    this.lastSampleMs = nowMs;
    const isFloat = session.depthDataFormat === 'float32';
    const isRaw = session.depthType === 'raw';

    // Per W3C WebXR Depth spec, both 'luminance-alpha' and 'unsigned-short' map to Uint16Array
    const data = isFloat ? new Float32Array(depthInfo.data) : new Uint16Array(depthInfo.data);
    this.uvMat.set(depthInfo.normDepthBufferFromNormView.matrix);
    this.projMat.set(depthInfo.projectionMatrix ?? view.projectionMatrix);
    this.camMat.set((depthInfo.transform ?? view.transform).matrix);

    return {
      width: depthInfo.width,
      height: depthInfo.height,
      rawValueToMeters: depthInfo.rawValueToMeters,
      isFloat,
      isRaw,
      data,
      uvMat: this.uvMat,
      projMatrix: this.projMat,
      camMatrix: this.camMat,
    };
  }
}

/** Feature-detected Chrome 139+ runtime depth pause to save battery & thermals once scanning converges. */
export function pauseDepthSensingSafely(session: XRSession | null): boolean {
  if (!session) return false;
  const ext: XRSessionDepthExt = session;
  if (typeof ext.pauseDepthSensing !== 'function') return false;
  if (ext.depthActive === false) return true;
  try {
    ext.pauseDepthSensing();
    return true;
  } catch {
    return false;
  }
}

/** Feature-detected Chrome 139+ runtime depth resume when the user starts a fresh room scan. */
export function resumeDepthSensingSafely(session: XRSession | null): boolean {
  if (!session) return false;
  const ext: XRSessionDepthExt = session;
  if (typeof ext.resumeDepthSensing !== 'function') return false;
  if (ext.depthActive === true) return true;
  try {
    ext.resumeDepthSensing();
    return true;
  } catch {
    return false;
  }
}
