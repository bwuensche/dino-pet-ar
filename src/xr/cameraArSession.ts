import * as THREE from 'three';
import { computeDeviceOrientationQuaternion, computeYawAlignmentOffset } from '../core/cameraArMath.ts';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface CameraArStartResult {
  gyroActive: boolean;
}

/**
 * Self-contained "Magic Window" 3DoF Camera AR session for iPhone, iPad,
 * and mobile browsers without WebXR `immersive-ar`.
 *
 * Mounts a full-screen rear-camera `<video playsinline muted>` behind the
 * transparent Three.js WebGL canvas and drives the Three.js PerspectiveCamera
 * via smoothed W3C `DeviceOrientationEvent` (with touch-look fallback if
 * motion permission is unavailable or declined).
 */
export class CameraArSession {
  private readonly container: HTMLElement;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private active = false;
  private gyroListening = false;
  private hasGyroSample = false;

  // Latest raw W3C DeviceOrientation angles
  private rawAlpha = 0;
  private rawBeta = 68;
  private rawGamma = 0;
  private yawOffsetRad = 0;
  private needsYawCalibration = true;

  // Fallback manual look angles when gyro is unavailable/denied
  private fallbackYaw = 0;
  private fallbackPitch = -0.34; // ~ -19 deg looking gently down toward floor
  private readonly eyeHeight = 1.22;

  // Zero-GC scratch objects for render loop
  private readonly targetQuat = new THREE.Quaternion();
  private readonly fallbackEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly onDeviceOrientation = (ev: DeviceOrientationEvent): void => {
    if (ev.alpha === null || ev.beta === null || ev.gamma === null) return;
    this.rawAlpha = ev.alpha;
    this.rawBeta = ev.beta;
    this.rawGamma = ev.gamma;

    if (this.needsYawCalibration) {
      const rawQ = computeDeviceOrientationQuaternion(
        this.rawAlpha,
        this.rawBeta,
        this.rawGamma,
        this.getScreenOrientationDeg(),
        0,
      );
      this.yawOffsetRad = computeYawAlignmentOffset(rawQ);
      this.needsYawCalibration = false;
    }
    this.hasGyroSample = true;
  };

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isGyroActive(): boolean {
    return this.active && this.hasGyroSample;
  }

  public getEyeHeight(): number {
    return this.eyeHeight;
  }

  public recenterYaw(): void {
    this.needsYawCalibration = true;
    this.fallbackYaw = 0;
    this.fallbackPitch = -0.34;
  }

  /**
   * Starts rear camera passthrough + motion orientation tracking.
   * MUST be called directly from a user tap/click handler so iOS Safari
   * permits `DeviceOrientationEvent.requestPermission()`!
   */
  public async start(): Promise<CameraArStartResult> {
    if (this.active) {
      return { gyroActive: this.hasGyroSample };
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS in Safari or Chrome.');
    }

    // Kick off iOS 13+ motion permission synchronously inside the user gesture
    // BEFORE awaiting getUserMedia so Safari preserves transient user activation.
    const motionPermPromise = this.requestMotionPermission();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
    } catch {
      // Fallback for single-camera devices (e.g. iPads/desktop webcams rejecting constraints)
      stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }

    const motionGranted = await motionPermPromise;

    const video = document.createElement('video');
    video.className = 'camera-ar-video';
    video.playsInline = true;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.muted = true;
    video.autoplay = true;
    video.srcObject = stream;

    // Insert behind the WebGL canvas inside #app
    this.container.insertBefore(video, this.container.firstChild);
    try {
      await video.play();
    } catch {
      // Safari muted+playsinline auto-plays immediately; ignore transient play promise error
    }

    this.stream = stream;
    this.videoEl = video;
    this.active = true;
    this.hasGyroSample = false;
    this.needsYawCalibration = true;
    this.fallbackYaw = 0;
    this.fallbackPitch = -0.34;

    if (motionGranted && typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      window.addEventListener('deviceorientation', this.onDeviceOrientation, true);
      this.gyroListening = true;
    }

    return { gyroActive: motionGranted };
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.videoEl;
  }

  public stop(): void {
    if (this.gyroListening && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.onDeviceOrientation, true);
      this.gyroListening = false;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl.remove();
      this.videoEl = null;
    }
    this.active = false;
    this.hasGyroSample = false;
  }

  /**
   * Gentle touch-drag fallback when the device lacks a gyroscope or motion access was declined.
   */
  public applyTouchLook(deltaXPx: number, deltaYPx: number, viewportMinDim: number): void {
    if (!this.active || this.hasGyroSample) return;
    const denom = Math.max(240, viewportMinDim);
    this.fallbackYaw += (deltaXPx / denom) * 1.4;
    this.fallbackPitch = Math.max(
      -Math.PI * 0.42,
      Math.min(Math.PI * 0.25, this.fallbackPitch + (deltaYPx / denom) * 1.1),
    );
  }

  /**
   * Zero-GC per-frame camera pose update while Camera AR is active.
   */
  public updateCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    if (!this.active) return;

    camera.position.set(0, this.eyeHeight, 0);

    if (this.hasGyroSample) {
      const q = computeDeviceOrientationQuaternion(
        this.rawAlpha,
        this.rawBeta,
        this.rawGamma,
        this.getScreenOrientationDeg(),
        this.yawOffsetRad,
      );
      this.targetQuat.set(q.x, q.y, q.z, q.w);
    } else {
      this.fallbackEuler.set(this.fallbackPitch, this.fallbackYaw, 0, 'YXZ');
      this.targetQuat.setFromEuler(this.fallbackEuler);
    }

    // Smooth handheld jitter slightly while staying crisp and responsive
    const blend = Math.min(1, dt * 18);
    camera.quaternion.slerp(this.targetQuat, blend);
    camera.updateMatrixWorld();
  }

  private getScreenOrientationDeg(): number {
    if (typeof window === 'undefined') return 0;
    const screenAngle = window.screen?.orientation?.angle;
    if (typeof screenAngle === 'number' && Number.isFinite(screenAngle)) {
      return screenAngle;
    }
    const legacy = (window as unknown as { orientation?: number }).orientation;
    return typeof legacy === 'number' && Number.isFinite(legacy) ? legacy : 0;
  }

  private async requestMotionPermission(): Promise<boolean> {
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      return false;
    }
    const DOE = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        return res === 'granted';
      } catch {
        return false;
      }
    }
    return true;
  }
}
