import { isAppleMobilePlatform, isHandheldTouchDevice } from '../core/cameraArMath.ts';

export interface XrCapabilityReport {
  isSecureContext: boolean;
  hasWebXr: boolean;
  arSupported: boolean;
  isHandheldLikely: boolean;
  isAppleMobile: boolean;
  cameraArSupported: boolean;
  reason: string;
}

interface XRDepthSensingInit {
  usagePreference: Array<'cpu-optimized' | 'gpu-optimized'>;
  dataFormatPreference: Array<'luminance-alpha' | 'unsigned-short' | 'float32'>;
  depthTypeRequest?: Array<'raw' | 'smooth'>;
  matchDepthView?: boolean;
}

interface XRSessionInitWithExtras extends XRSessionInit {
  domOverlay?: { root: HTMLElement };
  depthSensing?: XRDepthSensingInit;
}

interface XRSessionWithOverlayState {
  interactionMode?: string;
  domOverlayState?: { type?: string } | null;
}

let androidProjectionGuardApplied = false;

/**
 * Defensive guard for Android Chrome 147–148 WebXR Layers regressions (`crbug.com/579302690`,
 * `mrdoob/three.js#33404`), where Three.js automatically creates an `XRProjectionLayer` on
 * Android Chrome causing blank AR overlays or crashes.
 * NEVER runs on Meta Quest Browser, where projection layers are required for stereo performance!
 */
function applyAndroidChromeProjectionLayerGuard(): void {
  if (androidProjectionGuardApplied || typeof navigator === 'undefined') return;
  const ua = navigator.userAgent || '';
  if (/OculusBrowser|Quest/i.test(ua)) return;
  if (!/Android/i.test(ua)) return;
  const chromeMatch = ua.match(/Chrome\/(\d+)/);
  const chromeMajor = chromeMatch ? Number(chromeMatch[1]) : 0;
  if (chromeMajor < 147 || chromeMajor > 148) return;

  androidProjectionGuardApplied = true;
  try {
    const g = globalThis as unknown as {
      XRRenderState?: { prototype: Record<string, unknown> };
      XRWebGLBinding?: { prototype: Record<string, unknown> };
    };
    if (g.XRWebGLBinding?.prototype && 'createProjectionLayer' in g.XRWebGLBinding.prototype) {
      delete g.XRWebGLBinding.prototype.createProjectionLayer;
    }
    if (g.XRRenderState?.prototype && 'layers' in g.XRRenderState.prototype) {
      Object.defineProperty(g.XRRenderState.prototype, 'layers', {
        get: () => undefined,
        configurable: true,
      });
    }
  } catch {
    // Ignore read-only prototype environments
  }
}

function getPlatformProbeInput() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { userAgent: '', platform: '', maxTouchPoints: 0, coarsePointer: false };
  }
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    coarsePointer,
  };
}

function detectHandheldBrowser(): boolean {
  return isHandheldTouchDevice(getPlatformProbeInput());
}

/**
 * Distinguishes Handheld Tablet/Phone AR (`screen-space` / screen `dom-overlay`)
 * from Meta Quest 3 Headset AR (`world-space`) so both run cleanly from one URL.
 */
export function isHandheldArSession(session: XRSession): boolean {
  const ext = session as unknown as XRSessionWithOverlayState;
  if (ext.interactionMode === 'screen-space') return true;
  if (ext.interactionMode === 'world-space') return false;
  if (ext.domOverlayState?.type === 'screen') return true;
  return detectHandheldBrowser();
}

export async function probeXrCapabilities(): Promise<XrCapabilityReport> {
  const probe = getPlatformProbeInput();
  const isAppleMobile = isAppleMobilePlatform(probe);
  const isHandheldLikely = isHandheldTouchDevice(probe);
  const isSecureContext = typeof window !== 'undefined' && window.isSecureContext;
  const cameraArSupported =
    isSecureContext &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';

  if (!isSecureContext) {
    return {
      isSecureContext: false,
      hasWebXr: false,
      arSupported: false,
      isHandheldLikely,
      isAppleMobile,
      cameraArSupported: false,
      reason: isAppleMobile
        ? 'Play in Touch 3D Living Room now, or open via HTTPS for Camera AR on iPhone & iPad.'
        : 'WebXR requires HTTPS. Open via https://<your-lan-ip>:5174 on Quest 3, Android, or iOS.',
    };
  }

  const xr = navigator.xr;
  if (!xr) {
    return {
      isSecureContext: true,
      hasWebXr: false,
      arSupported: false,
      isHandheldLikely,
      isAppleMobile,
      cameraArSupported,
      reason: isAppleMobile
        ? cameraArSupported
          ? 'iPhone & iPad ready! Try Camera AR or play in the Cozy 3D Living Room.'
          : 'iPhone & iPad Touch 3D Living Room ready!'
        : isHandheldLikely && cameraArSupported
          ? 'Touch 3D Living Room & Camera AR ready on this device!'
          : 'No WebXR AR device detected in this browser — use Desktop Preview Mode.',
    };
  }

  try {
    const arSupported = await xr.isSessionSupported('immersive-ar');
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported,
      isHandheldLikely,
      isAppleMobile,
      cameraArSupported,
      reason: arSupported
        ? isHandheldLikely
          ? 'Tablet / Mobile AR ready! Tap below to bring your dino into your room.'
          : 'Meta Quest 3 Color Passthrough AR ready!'
        : isAppleMobile && cameraArSupported
          ? 'iPhone & iPad ready! Try Camera AR or play in the Cozy 3D Living Room.'
          : 'Browser supports WebXR, but immersive-ar is unavailable — use Desktop Preview Mode.',
    };
  } catch (err) {
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported: false,
      isHandheldLikely,
      isAppleMobile,
      cameraArSupported,
      reason: isAppleMobile
        ? 'iPhone & iPad ready! Try Camera AR or play in the Cozy 3D Living Room.'
        : `Could not query AR support (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}

export async function requestArSession(domOverlayRoot?: HTMLElement): Promise<XRSession> {
  if (!navigator.xr) {
    throw new Error('WebXR is not available in this browser.');
  }

  // Defensive guard for Android Chrome 147–148 XRProjectionLayer bugs (never runs on Quest 3)
  applyAndroidChromeProjectionLayerGuard();

  // Per docs/LEARNINGS.md: ONLY 'local-floor' in requiredFeatures so denied spatial
  // permissions never hard-crash the AR session on Quest 3 OR Android ARCore tablets.
  const baseOptional = [
    'hand-tracking',
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'anchors',
    'light-estimation',
  ];
  const coreOptionalFallback = ['hand-tracking', 'hit-test', 'plane-detection', 'mesh-detection', 'anchors'];
  const isHandheld = detectHandheldBrowser();

  // Three.js r187+ fixes the r170 WebXRManager crash on cpu-optimized depth-sensing!
  // Request cpu-optimized depth on Android ARCore handhelds; on Quest 3, gate experimental
  // gpu-optimized depth behind `?questDepth=1` until per-material soft-occlusion shader is wired,
  // avoiding wasted OS GPU depth compute and WebXRDepthSensing.init() mutating cameraXR.far to Infinity.
  const wantQuestGpuDepth =
    !isHandheld &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('questDepth') === '1';
  const requestDepthSensing = isHandheld || wantQuestGpuDepth;

  const modernDepthInit: XRDepthSensingInit = isHandheld
    ? {
        usagePreference: ['cpu-optimized', 'gpu-optimized'],
        dataFormatPreference: ['luminance-alpha', 'unsigned-short', 'float32'],
        depthTypeRequest: ['raw', 'smooth'],
        matchDepthView: false,
      }
    : {
        usagePreference: ['gpu-optimized'],
        dataFormatPreference: ['float32', 'unsigned-short', 'luminance-alpha'],
        depthTypeRequest: ['smooth', 'raw'],
        matchDepthView: true,
      };

  const compatDepthInit: XRDepthSensingInit = {
    usagePreference: modernDepthInit.usagePreference,
    dataFormatPreference: modernDepthInit.dataFormatPreference,
  };

  const attempts: XRSessionInitWithExtras[] = [];
  if (domOverlayRoot) {
    if (requestDepthSensing) {
      attempts.push(
        {
          requiredFeatures: ['local-floor'],
          optionalFeatures: [...baseOptional, 'depth-sensing', 'dom-overlay'],
          domOverlay: { root: domOverlayRoot },
          depthSensing: modernDepthInit,
        },
        {
          requiredFeatures: ['local-floor'],
          optionalFeatures: [...baseOptional, 'depth-sensing', 'dom-overlay'],
          domOverlay: { root: domOverlayRoot },
          depthSensing: compatDepthInit,
        },
      );
    }
    attempts.push(
      {
        requiredFeatures: ['local-floor'],
        optionalFeatures: [...baseOptional, 'dom-overlay'],
        domOverlay: { root: domOverlayRoot },
      },
      {
        requiredFeatures: ['local-floor'],
        optionalFeatures: [...coreOptionalFallback, 'dom-overlay'],
        domOverlay: { root: domOverlayRoot },
      },
    );
  }
  if (requestDepthSensing) {
    attempts.push(
      {
        requiredFeatures: ['local-floor'],
        optionalFeatures: [...baseOptional, 'depth-sensing'],
        depthSensing: modernDepthInit,
      },
      {
        requiredFeatures: ['local-floor'],
        optionalFeatures: [...baseOptional, 'depth-sensing'],
        depthSensing: compatDepthInit,
      },
    );
  }
  attempts.push(
    {
      requiredFeatures: ['local-floor'],
      optionalFeatures: baseOptional,
    },
    {
      requiredFeatures: ['local-floor'],
      optionalFeatures: coreOptionalFallback,
    },
  );

  let lastErr: unknown = null;
  for (const init of attempts) {
    try {
      return await navigator.xr.requestSession('immersive-ar', init);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Could not start WebXR immersive-ar session.');
}
