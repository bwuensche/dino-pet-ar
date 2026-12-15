import * as THREE from 'three';
import {
  computeDeviceOrientationQuaternion,
  computeYawAlignmentOffset,
} from '../../core/platform/cameraArMath.ts';
import {
  DEFAULT_AR_FALLBACK_LIGHTING,
  estimateLightingFromCameraFrame,
  RoomLightSmoother,
  type CameraWorldBasis,
  type EstimatedRoomLighting,
} from '../../core/spatial/lightEstimation.ts';

const LIGHT_SAMPLE_W = 48;
const LIGHT_SAMPLE_H = 36;
// 1 Hz sampling eliminates 3.5 Hz synchronous GPU->CPU Metal/Skia readback stalls while remaining
// smooth for slow room lighting changes (further damped by RoomLightSmoother).
const LIGHT_SAMPLE_INTERVAL_SEC = 1.0;

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface CameraArStartResult {
  gyroActive: boolean;
  cancelled?: boolean;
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
  private requestSeq = 0;
  private pendingStart: Promise<CameraArStartResult> | null = null;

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
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchBasis: CameraWorldBasis = {
    rightX: 1,
    rightY: 0,
    rightZ: 0,
    upX: 0,
    upY: 1,
    upZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
  };
  private lightSampleCanvas: HTMLCanvasElement | null = null;
  private lightSampleCtx: CanvasRenderingContext2D | null = null;
  private lightSampleTimer = 0;
  private readonly lightSmoother = new RoomLightSmoother(DEFAULT_AR_FALLBACK_LIGHTING);
  private hasLightEstimate = false;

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

  public isStarting(): boolean {
    return this.pendingStart !== null;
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
   *
   * Protected by a monotonic `requestSeq` token so `stop()`, `dispose()`, or a
   * superseding `start()` cleans up any late-resolving stream or `<video>` without leaks.
   */
  public start(): Promise<CameraArStartResult> {
    if (this.active) {
      return Promise.resolve({ gyroActive: this.hasGyroSample });
    }
    const seq = ++this.requestSeq;
    const run = this.startInternal(seq).finally(() => {
      if (this.requestSeq === seq) {
        this.pendingStart = null;
      }
    });
    this.pendingStart = run;
    return run;
  }

  private async startInternal(seq: number): Promise<CameraArStartResult> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS in Safari or Chrome.');
    }

    // Kick off iOS 13+ motion permission synchronously inside the user gesture
    // BEFORE awaiting getUserMedia so Safari preserves transient user activation.
    const motionPermPromise = this.requestMotionPermission();

    let stream: MediaStream;
    try {
      stream = await openCameraStream({
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
    } catch (err) {
      if (seq !== this.requestSeq) {
        return { gyroActive: false, cancelled: true };
      }
      throw err;
    }

    if (seq !== this.requestSeq) {
      teardownCameraVideo(stream, null);
      return { gyroActive: false, cancelled: true };
    }

    const motionGranted = await motionPermPromise;
    if (seq !== this.requestSeq) {
      teardownCameraVideo(stream, null);
      return { gyroActive: false, cancelled: true };
    }

    const video = mountBackdropVideo(this.container, stream, 'camera-ar-video');
    try {
      await video.play();
    } catch {
      // Safari muted+playsinline auto-plays immediately; ignore transient play promise error
    }

    if (seq !== this.requestSeq) {
      teardownCameraVideo(stream, video);
      return { gyroActive: false, cancelled: true };
    }

    this.stream = stream;
    this.videoEl = video;
    this.active = true;
    this.hasGyroSample = false;
    this.needsYawCalibration = true;
    this.fallbackYaw = 0;
    this.fallbackPitch = -0.34;
    this.lightSampleTimer = 0;
    this.hasLightEstimate = false;
    this.lightSmoother.reset(DEFAULT_AR_FALLBACK_LIGHTING);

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
    this.requestSeq += 1;
    this.pendingStart = null;
    if (this.gyroListening && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this.onDeviceOrientation, true);
      this.gyroListening = false;
    }
    teardownCameraVideo(this.stream, this.videoEl);
    this.stream = null;
    this.videoEl = null;
    this.active = false;
    this.hasGyroSample = false;
    this.hasLightEstimate = false;
    this.lightSampleTimer = 0;
    this.lightSmoother.reset(DEFAULT_AR_FALLBACK_LIGHTING);
  }

  /**
   * Throttled (1 Hz), ultra-lightweight (`48×36` px) live rear-camera room lighting sampler.
   * Extracts real-world light direction, shadow contrast & warmth from the live video stream,
   * transforms it into world space via `camera.quaternion`, and smoothly damps against hand jitter!
   */
  public sampleRoomLighting(camera: THREE.PerspectiveCamera, dt: number): EstimatedRoomLighting | null {
    if (!this.active || !this.videoEl) return null;
    if (this.videoEl.readyState < 2 || this.videoEl.videoWidth <= 0 || this.videoEl.videoHeight <= 0) {
      return this.hasLightEstimate ? this.lightSmoother.getCurrent() : null;
    }

    this.lightSampleTimer -= dt;
    if (this.lightSampleTimer > 0 && this.hasLightEstimate) {
      return this.lightSmoother.getCurrent();
    }
    this.lightSampleTimer = LIGHT_SAMPLE_INTERVAL_SEC;

    if (!this.lightSampleCanvas && typeof document !== 'undefined') {
      this.lightSampleCanvas = document.createElement('canvas');
      this.lightSampleCanvas.width = LIGHT_SAMPLE_W;
      this.lightSampleCanvas.height = LIGHT_SAMPLE_H;
      this.lightSampleCtx = this.lightSampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.lightSampleCtx;
    if (!ctx) return null;

    try {
      ctx.drawImage(this.videoEl, 0, 0, LIGHT_SAMPLE_W, LIGHT_SAMPLE_H);
      const rgba = ctx.getImageData(0, 0, LIGHT_SAMPLE_W, LIGHT_SAMPLE_H).data;

      this.scratchCamRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
      this.scratchCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
      this.scratchCamFwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

      this.scratchBasis.rightX = this.scratchCamRight.x;
      this.scratchBasis.rightY = this.scratchCamRight.y;
      this.scratchBasis.rightZ = this.scratchCamRight.z;
      this.scratchBasis.upX = this.scratchCamUp.x;
      this.scratchBasis.upY = this.scratchCamUp.y;
      this.scratchBasis.upZ = this.scratchCamUp.z;
      this.scratchBasis.forwardX = this.scratchCamFwd.x;
      this.scratchBasis.forwardY = this.scratchCamFwd.y;
      this.scratchBasis.forwardZ = this.scratchCamFwd.z;

      const sample = estimateLightingFromCameraFrame(rgba, LIGHT_SAMPLE_W, LIGHT_SAMPLE_H, this.scratchBasis);
      if (!sample) {
        return this.hasLightEstimate ? this.lightSmoother.getCurrent() : null;
      }
      this.hasLightEstimate = true;
      return this.lightSmoother.update(sample, Math.max(dt, LIGHT_SAMPLE_INTERVAL_SEC));
    } catch {
      return this.hasLightEstimate ? this.lightSmoother.getCurrent() : null;
    }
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

  public dispose(): void {
    this.stop();
  }
}

/**
 * Lightweight live rear-camera preview backdrop for the Entry Screen showcase when
 * the user selects the Room AR (`📷`) mode pill on tablets, phones, or camera-equipped browsers.
 *
 * Strictly separate from full `CameraArSession` (no gyroscope takeover, no motion prompt,
 * thermal-friendly `960×540` ideal stream, race-safe monotonic cancellation token, and
 * synchronous `stop()` before WebXR / Camera AR / Photo Modal acquires camera hardware).
 */
export class ShowcaseCameraPreview {
  private readonly container: HTMLElement;
  private readonly onEnded?: () => void;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private active = false;
  private sessionPermissionGranted = false;
  private requestSeq = 0;
  private pendingPromise: Promise<boolean> | null = null;
  private pendingUserInitiated = false;

  constructor(container: HTMLElement, onEnded?: () => void) {
    this.container = container;
    this.onEnded = onEnded;
  }

  public isActive(): boolean {
    return this.active;
  }

  public markPermissionGranted(): void {
    this.sessionPermissionGranted = true;
  }

  public start(opts: { userInitiated: boolean }): Promise<boolean> {
    if (this.active) return Promise.resolve(true);
    if (this.pendingPromise && (!opts.userInitiated || this.pendingUserInitiated)) {
      return this.pendingPromise;
    }

    const seq = ++this.requestSeq;
    this.pendingUserInitiated = opts.userInitiated;
    const run = this.startInternal(seq, opts.userInitiated).finally(() => {
      if (this.requestSeq === seq) {
        this.pendingPromise = null;
        this.pendingUserInitiated = false;
      }
    });
    this.pendingPromise = run;
    return run;
  }

  public stop(): void {
    this.requestSeq += 1;
    this.pendingPromise = null;
    this.pendingUserInitiated = false;
    teardownCameraVideo(this.stream, this.videoEl);
    this.stream = null;
    this.videoEl = null;
    this.active = false;
  }

  public dispose(): void {
    this.stop();
  }

  private async startInternal(seq: number, userInitiated: boolean): Promise<boolean> {
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      typeof navigator === 'undefined' ||
      typeof navigator.mediaDevices?.getUserMedia !== 'function'
    ) {
      return false;
    }

    if (!userInitiated && !this.sessionPermissionGranted) {
      const granted = await this.isCameraPermissionGranted();
      if (!granted || seq !== this.requestSeq) return false;
    }

    let stream: MediaStream;
    try {
      stream = await openCameraStream({
        facingMode: { ideal: 'environment' },
        width: { ideal: 960 },
        height: { ideal: 540 },
      });
    } catch {
      return false;
    }

    if (seq !== this.requestSeq) {
      teardownCameraVideo(stream, null);
      return false;
    }

    const video = mountBackdropVideo(this.container, stream, 'camera-ar-video is-showcase');
    try {
      await video.play();
    } catch {
      // Muted + playsinline auto-plays immediately on Safari/Chrome; ignore transient play errors
    }

    if (seq !== this.requestSeq) {
      teardownCameraVideo(stream, video);
      return false;
    }

    this.stream = stream;
    this.videoEl = video;
    this.active = true;
    this.sessionPermissionGranted = true;

    for (const track of stream.getVideoTracks()) {
      track.addEventListener(
        'ended',
        () => {
          if (this.stream !== stream) return;
          this.stop();
          this.onEnded?.();
        },
        { once: true },
      );
    }

    return true;
  }

  private async isCameraPermissionGranted(): Promise<boolean> {
    if (typeof navigator === 'undefined' || typeof navigator.permissions?.query !== 'function') {
      return false;
    }
    try {
      const status = await navigator.permissions.query({ name: 'camera' });
      return status.state === 'granted';
    } catch {
      return false;
    }
  }
}

/**
 * Shared rear-camera stream opener with single-camera constraint fallback.
 * Placed after `CameraArSession` so static guardrails can verify `requestMotionPermission()`
 * precedes `getUserMedia()` in source order as well as at runtime.
 */
async function openCameraStream(videoConstraints: MediaTrackConstraints): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false,
    });
  } catch {
    // Fallback for single-camera devices (e.g. iPads/desktop webcams rejecting constraints)
    return await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false,
    });
  }
}

/**
 * Single source of truth for mounting an iOS Safari–safe muted inline backdrop `<video>`
 * behind the transparent Three.js WebGL canvas.
 */
function mountBackdropVideo(
  container: HTMLElement,
  stream: MediaStream,
  className: string,
): HTMLVideoElement {
  const video = document.createElement('video');
  video.className = className;
  video.playsInline = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.muted = true;
  video.autoplay = true;
  video.srcObject = stream;
  container.insertBefore(video, container.firstChild);
  return video;
}

/**
 * Single source of truth for stopping all MediaStream tracks and detaching `<video>`.
 */
function teardownCameraVideo(stream: MediaStream | null, videoEl: HTMLVideoElement | null): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (videoEl) {
    videoEl.srcObject = null;
    videoEl.remove();
  }
}
