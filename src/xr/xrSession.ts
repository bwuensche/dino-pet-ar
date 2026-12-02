export interface XrCapabilityReport {
  isSecureContext: boolean;
  hasWebXr: boolean;
  arSupported: boolean;
  isHandheldLikely: boolean;
  reason: string;
}

interface XRSessionInitWithDomOverlay extends XRSessionInit {
  domOverlay?: { root: HTMLElement };
}

interface XRSessionWithOverlayState {
  interactionMode?: string;
  domOverlayState?: { type?: string } | null;
}

function detectHandheldBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/OculusBrowser|Quest/i.test(ua)) return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return coarsePointer || /Android|Tablet|Mobile/i.test(ua);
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
  const isHandheldLikely = detectHandheldBrowser();
  const isSecureContext = window.isSecureContext;
  if (!isSecureContext) {
    return {
      isSecureContext: false,
      hasWebXr: false,
      arSupported: false,
      isHandheldLikely,
      reason: 'WebXR requires HTTPS. Open via https://<your-lan-ip>:5174 on Quest 3 or Android Tablet.',
    };
  }

  const xr = navigator.xr;
  if (!xr) {
    return {
      isSecureContext: true,
      hasWebXr: false,
      arSupported: false,
      isHandheldLikely,
      reason: 'No WebXR AR device detected in this browser — use Desktop Preview Mode.',
    };
  }

  try {
    const arSupported = await xr.isSessionSupported('immersive-ar');
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported,
      isHandheldLikely,
      reason: arSupported
        ? isHandheldLikely
          ? 'Tablet / Mobile AR ready! Tap below to bring your dino into your room.'
          : 'Meta Quest 3 Color Passthrough AR ready!'
        : 'Browser supports WebXR, but immersive-ar is unavailable — use Desktop Preview Mode.',
    };
  } catch (err) {
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported: false,
      isHandheldLikely,
      reason: `Could not query AR support (${err instanceof Error ? err.message : String(err)}).`,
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
