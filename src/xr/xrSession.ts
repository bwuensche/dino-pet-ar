export interface XrCapabilityReport {
  isSecureContext: boolean;
  hasWebXr: boolean;
  arSupported: boolean;
  reason: string;
}

export async function probeXrCapabilities(): Promise<XrCapabilityReport> {
  const isSecureContext = window.isSecureContext;
  if (!isSecureContext) {
    return {
      isSecureContext: false,
      hasWebXr: false,
      arSupported: false,
      reason: 'WebXR requires HTTPS. Open via https://<your-mac-ip>:5173 on Quest 3.',
    };
  }

  const xr = navigator.xr;
  if (!xr) {
    return {
      isSecureContext: true,
      hasWebXr: false,
      arSupported: false,
      reason: 'No WebXR headset detected in this browser — use Desktop Preview Mode.',
    };
  }

  try {
    const arSupported = await xr.isSessionSupported('immersive-ar');
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported,
      reason: arSupported
        ? 'Meta Quest 3 Color Passthrough AR ready!'
        : 'Browser supports WebXR, but immersive-ar is unavailable — use Desktop Preview Mode.',
    };
  } catch (err) {
    return {
      isSecureContext: true,
      hasWebXr: true,
      arSupported: false,
      reason: `Could not query AR support (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}

export async function requestArSession(): Promise<XRSession> {
  if (!navigator.xr) {
    throw new Error('WebXR is not available in this browser.');
  }

  // Per docs/LEARNINGS.md: ONLY 'local-floor' in requiredFeatures so denied spatial
  // permissions never hard-crash the AR session.
  const sessionInit: XRSessionInit = {
    requiredFeatures: ['local-floor'],
    optionalFeatures: [
      'hand-tracking',
      'hit-test',
      'plane-detection',
      'mesh-detection',
      'anchors',
    ],
  };

  return navigator.xr.requestSession('immersive-ar', sessionInit);
}
