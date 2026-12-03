import { describe, expect, it } from 'vitest';
import {
  computePwaInstallUiState,
  detectPwaPlatform,
  getPwaInstallGuide,
  isPrivateLanHostname,
  isRunningAsInstalledApp,
} from '../src/core/pwaInstall.ts';

describe('PWA Platform Detection & Install Guide', () => {
  it('detects Meta Quest Browser separately from Android and Desktop', () => {
    const questUa =
      'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/36.0 Chrome/130.0.0.0 VR Safari/537.36';
    expect(detectPwaPlatform({ userAgent: questUa })).toBe('meta_quest');

    const state = computePwaInstallUiState({
      userAgent: questUa,
      isSecureContext: true,
      hostname: 'boris.github.io',
      hasNativePrompt: true,
    });
    expect(state.defaultTab).toBe('meta_quest');
    expect(state.showInstallButton).toBe(true);
    expect(state.buttonLabel).toBe('📲 Install to Quest');
  });

  it('detects iPhone Safari, iPadOS 13+ desktop UA, and third-party iOS browsers', () => {
    const iphoneSafari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    expect(detectPwaPlatform({ userAgent: iphoneSafari })).toBe('ios_safari');

    const ipadDesktopUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect(
      detectPwaPlatform({
        userAgent: ipadDesktopUa,
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe('ios_safari');

    const iphoneChrome =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1';
    expect(detectPwaPlatform({ userAgent: iphoneChrome })).toBe('ios_other');
    const chromeGuide = getPwaInstallGuide('ios', { isIosNonSafari: true, isSecureContext: true });
    expect(chromeGuide.steps[0].title).toContain('Safari');
  });

  it('detects Android phones & tablets and hides install button once running standalone', () => {
    const androidUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    expect(detectPwaPlatform({ userAgent: androidUa })).toBe('android');

    const inBrowser = computePwaInstallUiState({
      userAgent: androidUa,
      displayModeStandalone: false,
      hasNativePrompt: true,
    });
    expect(inBrowser.showInstallButton).toBe(true);
    expect(inBrowser.buttonLabel).toBe('📲 Install App');

    const installed = computePwaInstallUiState({
      userAgent: androidUa,
      displayModeStandalone: true,
      hasNativePrompt: true,
    });
    expect(installed.isInstalled).toBe(true);
    expect(installed.showInstallButton).toBe(false);
    expect(installed.hasNativePrompt).toBe(false);
    expect(isRunningAsInstalledApp({ userAgent: androidUa, appleStandalone: true })).toBe(true);
  });

  it('flags private LAN dev hostnames so users get a clear HTTPS install tip', () => {
    expect(isPrivateLanHostname('192.168.1.42')).toBe(true);
    expect(isPrivateLanHostname('10.0.0.5')).toBe(true);
    expect(isPrivateLanHostname('172.20.10.2')).toBe(true);
    expect(isPrivateLanHostname('boris-macbook.local')).toBe(true);
    expect(isPrivateLanHostname('localhost')).toBe(false);
    expect(isPrivateLanHostname('example.github.io')).toBe(false);

    const questLanGuide = getPwaInstallGuide('meta_quest', {
      isSecureContext: true,
      isPrivateLanHost: true,
    });
    expect(questLanGuide.tip).toContain('trusted HTTPS');
  });

  it('produces complete actionable install guides for every target platform tab', () => {
    for (const tab of ['android', 'ios', 'meta_quest', 'desktop'] as const) {
      const guide = getPwaInstallGuide(tab, { isSecureContext: true, isPrivateLanHost: false });
      expect(guide.tab).toBe(tab);
      expect(guide.steps.length).toBeGreaterThanOrEqual(2);
      expect(guide.title.length).toBeGreaterThan(5);
    }
  });
});
