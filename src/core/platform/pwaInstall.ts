/**
 * Pure TypeScript PWA installability state, platform detection, and
 * cross-device "Save as Web App" guide builders (zero Three.js or DOM globals).
 *
 * Covers Android phones/tablets, iPhone/iPad (iOS/iPadOS), Meta Quest Browser
 * (Horizon OS), and Desktop browsers cleanly from a single web app.
 */

import { isAppleMobilePlatform } from './cameraArMath.ts';

export type PwaPlatform = 'meta_quest' | 'android' | 'ios_safari' | 'ios_other' | 'desktop';
export type PwaGuideTab = 'android' | 'ios' | 'meta_quest' | 'desktop';
export type NativeInstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

/** Placeholder token in public/sw.js stamped with a deterministic content hash during Vite build. */
export const SW_BUILD_VERSION_PLACEHOLDER = '__AR_DINO_BUILD_VERSION__';
/** Minimum interval between visibility/online Service Worker update checks (1 minute). */
export const SW_UPDATE_CHECK_MIN_INTERVAL_MS = 60_000;
/** Periodic background update check interval while the PWA stays open (30 minutes). */
export const SW_UPDATE_POLL_INTERVAL_MS = 30 * 60_000;

export interface PwaEnvironmentInput {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  displayModeStandalone?: boolean;
  appleStandalone?: boolean;
  isSecureContext?: boolean;
  hostname?: string;
  hasNativePrompt?: boolean;
  updateAvailable?: boolean;
  updateApplying?: boolean;
}

export interface PwaInstallStep {
  icon: string;
  title: string;
  detail: string;
}

export interface PwaInstallGuide {
  tab: PwaGuideTab;
  badge: string;
  title: string;
  subtitle: string;
  steps: PwaInstallStep[];
  tip: string | null;
}

export interface PwaInstallUiState {
  platform: PwaPlatform;
  defaultTab: PwaGuideTab;
  isInstalled: boolean;
  hasNativePrompt: boolean;
  showInstallButton: boolean;
  buttonLabel: string;
  isIosNonSafari: boolean;
  isSecureContext: boolean;
  isPrivateLanHost: boolean;
  updateAvailable: boolean;
  updateApplying: boolean;
}

export function detectPwaPlatform(input: PwaEnvironmentInput): PwaPlatform {
  const ua = input.userAgent || '';
  if (/OculusBrowser|Quest/i.test(ua)) return 'meta_quest';

  if (isAppleMobilePlatform(input)) {
    // Non-Safari iOS browsers embed WebKit and require different Share/Safari guidance
    if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)) {
      return 'ios_other';
    }
    return 'ios_safari';
  }

  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function isRunningAsInstalledApp(input: PwaEnvironmentInput): boolean {
  return Boolean(input.displayModeStandalone || input.appleStandalone);
}

/**
 * Returns true for private LAN IP / mDNS hostnames (e.g., 192.168.x.x, 10.x.x.x, *.local)
 * where Vite uses a self-signed dev certificate that browsers won't treat as installable.
 */
export function isPrivateLanHostname(hostname: string | undefined): boolean {
  if (!hostname) return false;
  const h = hostname.trim().toLowerCase();
  if (!h || h === 'localhost' || h === '127.0.0.1' || h === '[::1]') return false;
  if (h.endsWith('.local')) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  return false;
}

export function platformToGuideTab(platform: PwaPlatform): PwaGuideTab {
  if (platform === 'meta_quest') return 'meta_quest';
  if (platform === 'ios_safari' || platform === 'ios_other') return 'ios';
  if (platform === 'android') return 'android';
  return 'desktop';
}

export function shouldTriggerSwUpdateCheck(
  nowMs: number,
  lastCheckedMs: number,
  isOnline: boolean,
  minIntervalMs = SW_UPDATE_CHECK_MIN_INTERVAL_MS,
): boolean {
  if (!isOnline) return false;
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastCheckedMs)) return true;
  if (lastCheckedMs <= 0) return true;
  return nowMs - lastCheckedMs >= minIntervalMs;
}

export function computePwaInstallUiState(input: PwaEnvironmentInput): PwaInstallUiState {
  const platform = detectPwaPlatform(input);
  const isInstalled = isRunningAsInstalledApp(input);
  const hasNativePrompt = Boolean(input.hasNativePrompt) && !isInstalled;
  const isSecureContext = input.isSecureContext ?? true;
  const isPrivateLanHost = isPrivateLanHostname(input.hostname);
  const updateAvailable = Boolean(input.updateAvailable);
  const updateApplying = Boolean(input.updateApplying) && updateAvailable;

  const buttonLabel = hasNativePrompt
    ? platform === 'meta_quest'
      ? '📲 Install to Quest'
      : '📲 Install App'
    : '📲 Save as App';

  return {
    platform,
    defaultTab: platformToGuideTab(platform),
    isInstalled,
    hasNativePrompt,
    showInstallButton: !isInstalled,
    buttonLabel,
    isIosNonSafari: platform === 'ios_other',
    isSecureContext,
    isPrivateLanHost,
    updateAvailable,
    updateApplying,
  };
}

export function getPwaInstallGuide(
  tab: PwaGuideTab,
  context: {
    isIosNonSafari?: boolean;
    isSecureContext?: boolean;
    isPrivateLanHost?: boolean;
    hasNativePrompt?: boolean;
  } = {},
): PwaInstallGuide {
  const lanWarning =
    !context.isSecureContext || context.isPrivateLanHost
      ? 'Heads up: Browser app installation requires a trusted HTTPS URL (like the GitHub Pages link) rather than a self-signed local Wi-Fi dev address.'
      : null;

  if (tab === 'ios') {
    const steps: PwaInstallStep[] = context.isIosNonSafari
      ? [
          {
            icon: '🧭',
            title: 'Open in Safari (Recommended)',
            detail: 'Safari gives you the cleanest full-screen web app icon on iPhone & iPad.',
          },
          {
            icon: '⬆️',
            title: 'Tap the Share Button',
            detail: 'Tap the square-with-arrow Share icon in the browser toolbar.',
          },
          {
            icon: '➕',
            title: 'Choose "Add to Home Screen"',
            detail: 'Scroll down in the Share menu, tap Add to Home Screen, then tap Add!',
          },
        ]
      : [
          {
            icon: '⬆️',
            title: 'Tap the Share Button',
            detail: 'Tap the square-with-arrow Share icon at the bottom (iPhone) or top (iPad) of Safari.',
          },
          {
            icon: '➕',
            title: 'Tap "Add to Home Screen"',
            detail: 'Scroll down in the Share sheet and tap Add to Home Screen.',
          },
          {
            icon: '🦖',
            title: 'Tap "Add" to Save',
            detail: 'Dino Pet joins your Home Screen with its own icon and opens full-screen!',
          },
        ];

    return {
      tab: 'ios',
      badge: '🍎 iPhone & iPad',
      title: 'Save to Your Home Screen',
      subtitle: 'Launches full-screen with Camera AR & Touch 3D Room, plus cached 3D dinos.',
      steps,
      tip: lanWarning ?? 'Tip: Your kid profiles, hatched dinos, and Bond XP stay saved on this device.',
    };
  }

  if (tab === 'meta_quest') {
    return {
      tab: 'meta_quest',
      badge: '🥽 Meta Quest 3 / Horizon OS',
      title: 'Save to Your Quest App Library',
      subtitle: 'Launch AR Dino Pet straight from your Quest Universal Menu like a native app.',
      steps: [
        {
          icon: '🌐',
          title: 'Open Over Trusted HTTPS',
          detail: 'Visit the hosted HTTPS link (e.g. GitHub Pages) in Meta Quest Browser.',
        },
        {
          icon: '📥',
          title: context.hasNativePrompt ? 'Tap "Install Now" Below' : 'Choose "Add to Library" or Install',
          detail:
            'In Meta Quest Browser’s top bar or ••• menu (Horizon OS v74+), pick Add to Library / Install — or Bookmark on older OS versions.',
        },
        {
          icon: '🥽',
          title: 'Open & Tap Enter Living Room AR',
          detail: 'Launch Dino Pet from your Quest App Library, then jump right into Color Passthrough AR!',
        },
      ],
      tip:
        lanWarning ??
        'Works natively on Horizon OS v74+! (Developers can also package this manifest as a Quest Store/sideload TWA with Bubblewrap CLI.)',
    };
  }

  if (tab === 'android') {
    return {
      tab: 'android',
      badge: '📱 Android Phone & Tablet',
      title: 'Install as a Full-Screen App',
      subtitle: 'Adds Dino Pet to your home screen with offline 3D models & WebXR Room AR.',
      steps: context.hasNativePrompt
        ? [
            {
              icon: '📲',
              title: 'Tap "Install Now" Below',
              detail: 'Confirm the Chrome install dialog to add Dino Pet directly to your home screen.',
            },
            {
              icon: '🦖',
              title: 'Open Anytime Like a Native App',
              detail: 'Launches without browser bars and keeps your dinos cached for quick loading!',
            },
          ]
        : [
            {
              icon: '⋮',
              title: 'Open the Browser Menu',
              detail: 'Tap the ⋮ menu in the top-right corner of Chrome (or ≡ in Samsung Internet).',
            },
            {
              icon: '📲',
              title: 'Tap "Install app" or "Add to Home screen"',
              detail: 'Confirm Install to save Dino Pet as an app icon on your home screen.',
            },
            {
              icon: '✨',
              title: 'Play Full-Screen with Room AR',
              detail: 'Launches without browser bars and caches your 3D dinos for fast startup!',
            },
          ],
      tip: lanWarning ?? 'Tip: Chrome on Android gives the smoothest WebXR Room AR + offline caching.',
    };
  }

  return {
    tab: 'desktop',
    badge: '💻 Mac & PC',
    title: 'Install as a Desktop App',
    subtitle: 'Opens in its own clean standalone app view — great for the 3D Living Room!',
    steps: context.hasNativePrompt
      ? [
          {
            icon: '📲',
            title: 'Click "Install Now" Below',
            detail: 'Confirm the browser prompt to pin AR Dino Pet to your Dock / Start Menu.',
          },
          {
            icon: '🏠',
            title: 'Launch Anytime Offline',
            detail: 'Opens as a standalone desktop app with your 3D dinos cached locally.',
          },
        ]
      : [
          {
            icon: '📥',
            title: 'Use Your Browser’s Install Action',
            detail:
              'In Chrome/Edge, click the Install icon in the address bar. In macOS Safari, choose File → Add to Dock…',
          },
          {
            icon: '🏠',
            title: 'Open From Dock or Desktop',
            detail: 'Launches as a standalone desktop app with offline 3D room support.',
          },
        ],
    tip: lanWarning ?? 'Switch tabs above to see how to save AR Dino Pet on your Phone, iPad, or Meta Quest!',
  };
}
