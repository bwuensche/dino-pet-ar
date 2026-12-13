import {
  DEFAULT_AR_FALLBACK_LIGHTING,
  estimateLightingFromXrData,
  RoomLightSmoother,
  type EstimatedRoomLighting,
  type XrLightEstimateInput,
} from '../../core/spatial/lightEstimation.ts';

interface XRLightProbeLike {
  readonly probeSpace?: XRSpace;
}

interface XRLightEstimateLike {
  readonly primaryLightDirection?: DOMPointReadOnly;
  readonly primaryLightIntensity?: DOMPointReadOnly;
  readonly sphericalHarmonicsCoefficients?: Float32Array;
}

interface XRSessionWithLightEstimation extends XRSession {
  requestLightProbe?: (options?: { reflectionFormat?: 'srgba8' | 'rgba16f' }) => Promise<XRLightProbeLike>;
  enabledFeatures?: string[];
}

interface XRFrameWithLightEstimation extends XRFrame {
  getLightEstimate?: (probe: XRLightProbeLike) => XRLightEstimateLike | null;
}

/**
 * Safe, zero-GC WebXR `'light-estimation'` probe wrapper for Android ARCore Chrome & compatible headsets.
 * Gracefully no-ops when the browser/headset does not support WebXR Light Estimation so Meta Quest 3
 * and unsupported browsers fall back smoothly to cozy natural indoor shadows!
 */
export class XrLightEstimator {
  private probe: XRLightProbeLike | null = null;
  private active = false;
  private hasLiveEstimate = false;
  private readonly smoother = new RoomLightSmoother(DEFAULT_AR_FALLBACK_LIGHTING);
  private readonly smoothedSh = new Float32Array(27);
  private hasSh = false;
  private sampleCooldownSec = 0;

  // Reused scratch input object (zero per-frame GC!)
  private readonly scratchInput: XrLightEstimateInput = {
    dirX: 0,
    dirY: 1,
    dirZ: 0,
    intensityR: 1,
    intensityG: 1,
    intensityB: 1,
    shCoefficients: null,
  };

  public isReceivingLiveEstimates(): boolean {
    return this.active && this.hasLiveEstimate;
  }

  /**
   * Returns the smoothed 9-band (27-float) real-world WebXR spherical harmonics buffer for
   * `THREE.LightProbe` ambient color bounce, or `null` when unavailable. Zero per-frame GC.
   */
  public getSphericalHarmonics(): Float32Array | null {
    return this.active && this.hasSh ? this.smoothedSh : null;
  }

  public async attachToSession(session: XRSession): Promise<boolean> {
    this.detach();
    const ext = session as XRSessionWithLightEstimation;
    if (typeof ext.requestLightProbe !== 'function') {
      return false;
    }
    // Check enabledFeatures when exposed by Chromium so we don't log avoidable permission errors
    if (Array.isArray(ext.enabledFeatures) && !ext.enabledFeatures.includes('light-estimation')) {
      return false;
    }

    try {
      this.probe = await ext.requestLightProbe({ reflectionFormat: 'srgba8' });
      this.active = Boolean(this.probe);
      this.hasLiveEstimate = false;
      this.hasSh = false;
      this.smoothedSh.fill(0);
      this.sampleCooldownSec = 0;
      this.smoother.reset(DEFAULT_AR_FALLBACK_LIGHTING);
      return this.active;
    } catch {
      try {
        this.probe = await ext.requestLightProbe();
        this.active = Boolean(this.probe);
        this.hasLiveEstimate = false;
        this.sampleCooldownSec = 0;
        this.smoother.reset(DEFAULT_AR_FALLBACK_LIGHTING);
        return this.active;
      } catch {
        this.probe = null;
        this.active = false;
        return false;
      }
    }
  }

  public detach(): void {
    this.probe = null;
    this.active = false;
    this.hasLiveEstimate = false;
    this.hasSh = false;
    this.smoothedSh.fill(0);
    this.sampleCooldownSec = 0;
    this.smoother.reset(DEFAULT_AR_FALLBACK_LIGHTING);
  }

  /**
   * Samples the real-world WebXR light probe (~10 Hz to stay zero-overhead) and returns
   * smoothly damped world-space `EstimatedRoomLighting`, or `null` when unavailable.
   */
  public update(xrFrame: XRFrame, dt: number): EstimatedRoomLighting | null {
    if (!this.active || !this.probe) return null;
    const extFrame = xrFrame as XRFrameWithLightEstimation;
    if (typeof extFrame.getLightEstimate !== 'function') return null;

    this.sampleCooldownSec -= dt;
    if (this.sampleCooldownSec > 0 && this.hasLiveEstimate) {
      return this.smoother.getCurrent();
    }
    this.sampleCooldownSec = 0.1; // ~10 Hz probe sampling

    try {
      const est = extFrame.getLightEstimate(this.probe);
      if (!est || !est.primaryLightDirection || !est.primaryLightIntensity) {
        return this.hasLiveEstimate ? this.smoother.getCurrent() : null;
      }
      this.scratchInput.dirX = est.primaryLightDirection.x;
      this.scratchInput.dirY = est.primaryLightDirection.y;
      this.scratchInput.dirZ = est.primaryLightDirection.z;
      this.scratchInput.intensityR = est.primaryLightIntensity.x;
      this.scratchInput.intensityG = est.primaryLightIntensity.y;
      this.scratchInput.intensityB = est.primaryLightIntensity.z;
      this.scratchInput.shCoefficients = est.sphericalHarmonicsCoefficients ?? null;

      const rawSh = est.sphericalHarmonicsCoefficients;
      if (rawSh && rawSh.length >= 27) {
        let allFinite = true;
        for (let i = 0; i < 27; i++) {
          if (!Number.isFinite(rawSh[i])) {
            allFinite = false;
            break;
          }
        }
        if (allFinite) {
          if (!this.hasSh) {
            for (let i = 0; i < 27; i++) this.smoothedSh[i] = rawSh[i];
            this.hasSh = true;
          } else {
            const blend = 1 - Math.exp(-Math.max(dt, 0.1) * 3.5);
            for (let i = 0; i < 27; i++) {
              this.smoothedSh[i] += (rawSh[i] - this.smoothedSh[i]) * blend;
            }
          }
        }
      }

      const parsed = estimateLightingFromXrData(this.scratchInput);
      if (!parsed) {
        return this.hasLiveEstimate ? this.smoother.getCurrent() : null;
      }
      this.hasLiveEstimate = true;
      return this.smoother.update(parsed, Math.max(dt, 0.1));
    } catch {
      return this.hasLiveEstimate ? this.smoother.getCurrent() : null;
    }
  }
}
