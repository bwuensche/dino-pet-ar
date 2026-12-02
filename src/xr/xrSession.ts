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

interface XRSessionInitWithDomOverlay extends XRSessionInit {
  domOverlay?: { root: HTMLElement };
}

interface XRSessionWithOverlayState {
  interactionMode?: string;
  domOverlayState?: { type?: string } | null;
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
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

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

  // Per docs/LEARNINGS.md: ONLY 'local-floor' in requiredFeatures so denied spatial
  // permissions never hard-crash the AR session on Quest 3 OR Android ARCore tablets.
  const baseOptional = [
    'hand-tracking',
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'anchors',
  ];

  if (domOverlayRoot) {
    // Note: Do NOT request 'depth-sensing' with Three.js r170 — WebXRManager unconditionally
    // calls glBinding.getDepthInformation(views[0]) which throws TypeError/InvalidStateError
    // on XRWebGLLayer or cpu-optimized sessions and hangs the XR frame loop!
    const withOverlay: XRSessionInitWithDomOverlay = {
      requiredFeatures: ['local-floor'],
      optionalFeatures: [...baseOptional, 'dom-overlay'],
      domOverlay: { root: domOverlayRoot },
    };
    try {
      return await navigator.xr.requestSession('immersive-ar', withOverlay);
    } catch {
      // Graceful fallback if a browser rejects the domOverlay init dictionary
    }
  }

  const fallbackInit: XRSessionInit = {
    requiredFeatures: ['local-floor'],
    optionalFeatures: baseOptional,
  };
  return navigator.xr.requestSession('immersive-ar', fallbackInit);
}
