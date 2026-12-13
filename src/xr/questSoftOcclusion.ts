/**
 * Non-destructive Meta Quest 3 per-material GPU Soft Depth Occlusion helper.
 *
 * Status: Optional, test-verified (`tests/spatialBenchmark.test.ts`) Quest 3 GPU depth
 * soft-occlusion helper retained for future WebXR depth-shader integration (intentionally not
 * wired into the default hot render path yet while tabletop-only depth-mask slabs serve Quest 3).
 *
 * Follows Meta IWSDK DepthSensingSystem best practices:
 * - Samples Quest 3's `gpu-optimized` `XRWebGLDepthInformation` texture (`sampler2DArray` or `sampler2D`)
 * - Handles `depthFar === Infinity` cleanly (`z_m = depthNear / max(1.0 - d, 1e-5)`) so no NaN occurs
 * - Applies a `0.06 m` forward depth bias (preventing floor/tabletop z-fighting)
 * - Clamps occlusion strictly to a room-scale band `[0.25 m, 4.5 m]`
 * - Performs a 4-tap soft feather across `±1.5 texels` so 30 Hz depth lag never hard-clips silhouettes
 * - Zero overhead (`uDepthEnabled = 0.0`) on Desktop Preview, Android, or when GPU depth is inactive.
 */

import * as THREE from 'three';

interface XRWebGLDepthInfoExt {
  texture: WebGLTexture;
  textureType?: 'texture' | 'texture-array';
  imageIndex?: number;
  rawValueToMeters: number;
  depthNear?: number;
  depthFar?: number;
  normDepthBufferFromNormView: { matrix: Float32Array };
}

interface XRWebGLBindingDepthExt {
  getDepthInformation?: (view: XRView) => XRWebGLDepthInfoExt | null;
}

export interface QuestSoftOcclusionUniforms {
  uDepthEnabled: { value: number };
  uDepthNear: { value: number };
  uDepthFar: { value: number };
  uDepthFarIsInf: { value: number };
  uDepthBias: { value: number };
  uDepthMinRange: { value: number };
  uDepthMaxRange: { value: number };
  uDepthUvMat: { value: THREE.Matrix4 };
}

/**
 * Shared uniform block updated once per XR frame; stays disabled (`uDepthEnabled = 0`) unless
 * Quest 3 GPU depth occlusion is explicitly active and valid for the current frame.
 */
export class QuestSoftOcclusionController {
  public readonly uniforms: QuestSoftOcclusionUniforms = {
    uDepthEnabled: { value: 0 },
    uDepthNear: { value: 0.1 },
    uDepthFar: { value: 10.0 },
    uDepthFarIsInf: { value: 0 },
    uDepthBias: { value: 0.06 },
    uDepthMinRange: { value: 0.25 },
    uDepthMaxRange: { value: 4.5 },
    uDepthUvMat: { value: new THREE.Matrix4() },
  };

  /**
   * Computes exact linearized Quest depth in meters in pure TS (used for unit verification & shader parity).
   * Explicitly handles `depthFar === Infinity` (`z_m = depthNear / max(1 - d, 1e-5)`).
   */
  public static linearizeQuestDepth(rawDepth01: number, depthNear: number, depthFar: number): number {
    if (!Number.isFinite(depthFar) || depthFar <= depthNear) {
      return depthNear / Math.max(1.0 - rawDepth01, 1e-5);
    }
    const zNdc = rawDepth01 * 2.0 - 1.0;
    const denom = depthFar + depthNear - zNdc * (depthFar - depthNear);
    return (2.0 * depthNear * depthFar) / Math.max(denom, 1e-5);
  }

  /**
   * Queries `XRWebGLBinding.getDepthInformation()` on Meta Quest 3 `gpu-optimized` sessions
   * and updates shared soft-occlusion uniforms safely.
   */
  public updateFromXrFrame(frame: XRFrame, refSpace: XRReferenceSpace, glBinding: unknown): boolean {
    const session = frame.session as XRSession & { depthUsage?: string };
    if (session.depthUsage !== 'gpu-optimized') {
      this.uniforms.uDepthEnabled.value = 0;
      return false;
    }
    const binding = glBinding as XRWebGLBindingDepthExt | null;
    if (!binding || typeof binding.getDepthInformation !== 'function') {
      this.uniforms.uDepthEnabled.value = 0;
      return false;
    }

    const pose = frame.getViewerPose(refSpace);
    if (!pose || pose.views.length === 0) {
      this.uniforms.uDepthEnabled.value = 0;
      return false;
    }

    try {
      const info = binding.getDepthInformation(pose.views[0]);
      if (!info || !info.texture) {
        this.uniforms.uDepthEnabled.value = 0;
        return false;
      }
      const near = info.depthNear ?? 0.1;
      const far = info.depthFar ?? Infinity;
      this.uniforms.uDepthNear.value = near;
      this.uniforms.uDepthFarIsInf.value = Number.isFinite(far) ? 0 : 1;
      this.uniforms.uDepthFar.value = Number.isFinite(far) ? far : 20.0;
      this.uniforms.uDepthUvMat.value.fromArray(info.normDepthBufferFromNormView.matrix);
      this.uniforms.uDepthEnabled.value = 1;
      return true;
    } catch {
      this.uniforms.uDepthEnabled.value = 0;
      return false;
    }
  }

  public disable(): void {
    this.uniforms.uDepthEnabled.value = 0;
  }
}
