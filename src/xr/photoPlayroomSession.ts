import * as THREE from 'three';
import {
  analyzeRoomPhoto,
  computePhotoCameraParams,
  sanitizePhotoCalibration,
  type PhotoRoomCalibration,
} from '../core/photoRoomScanner.ts';

const MAX_PHOTO_DIM = 2048;
const SCAN_W = 160;
const SCAN_H = 120;

export interface ScannedPhotoRoomAsset {
  imageDataUrl: string;
  calibration: PhotoRoomCalibration;
}

/**
 * Self-contained "Photo Playroom" session for Tablets, Smartphones, and Desktop.
 *
 * Mounts a crisp, locked full-screen room photo `<img>` behind the transparent Three.js
 * WebGL canvas (`z-index: 0`, `object-fit: cover`) and locks the Three.js PerspectiveCamera
 * mathematically to the photo's scanned horizon & aspect ratio — so kids with small hands can
 * lay the tablet flat on a table and play comfortably with both hands on the touchscreen!
 */
export class PhotoPlayroomSession {
  private readonly container: HTMLElement;
  private imgEl: HTMLImageElement | null = null;
  private active = false;
  private imageDataUrl: string | null = null;
  private calibration: PhotoRoomCalibration | null = null;
  private readonly camEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getImageElement(): HTMLImageElement | null {
    return this.imgEl;
  }

  public getCalibration(): PhotoRoomCalibration | null {
    return this.calibration;
  }

  public getImageDataUrl(): string | null {
    return this.imageDataUrl;
  }

  public start(imageDataUrl: string, calibration: PhotoRoomCalibration): void {
    const cleanCal = sanitizePhotoCalibration(calibration);
    this.imageDataUrl = imageDataUrl;
    this.calibration = cleanCal;
    this.ensureBackdropElement(imageDataUrl, false);
    this.active = true;
  }

  /**
   * Displays the saved room photo behind the transparent WebGL canvas on the Entry Showcase
   * without locking the camera to Photo Playroom gameplay (so players can still spin the dino!).
   */
  public showShowcaseBackdrop(imageDataUrl: string): void {
    this.imageDataUrl = imageDataUrl;
    this.ensureBackdropElement(imageDataUrl, true);
    this.active = false;
  }

  private ensureBackdropElement(imageDataUrl: string, isShowcase: boolean): void {
    if (!this.imgEl) {
      const img = document.createElement('img');
      img.className = 'photo-playroom-backdrop';
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      this.container.insertBefore(img, this.container.firstChild);
      this.imgEl = img;
    }
    this.imgEl.classList.toggle('is-showcase', isShowcase);
    if (this.imgEl.src !== imageDataUrl) {
      this.imgEl.src = imageDataUrl;
    }
  }

  public updateCalibration(calibration: PhotoRoomCalibration): void {
    this.calibration = sanitizePhotoCalibration(calibration);
  }

  public stop(): void {
    this.active = false;
    if (this.imgEl) {
      this.imgEl.remove();
      this.imgEl = null;
    }
  }

  /**
   * Zero-GC perspective camera lock: keeps the 3D floor, nest, couches, tables, and shelves
   * pixel-aligned to the `object-fit: cover` room photo across any screen aspect ratio or rotation!
   */
  public updateCamera(camera: THREE.PerspectiveCamera, viewportW: number, viewportH: number): void {
    if (!this.active || !this.calibration) return;
    if (camera.view) {
      camera.clearViewOffset();
    }
    const params = computePhotoCameraParams(this.calibration, viewportW, viewportH);
    const aspect = Math.max(0.25, viewportW / Math.max(1, viewportH));
    let projDirty = false;
    if (Math.abs(camera.fov - params.fovYDeg) > 0.01) {
      camera.fov = params.fovYDeg;
      projDirty = true;
    }
    if (Math.abs(camera.aspect - aspect) > 0.001) {
      camera.aspect = aspect;
      projDirty = true;
    }
    if (projDirty) {
      camera.updateProjectionMatrix();
    }
    camera.position.set(params.camX, params.camY, params.camZ);
    this.camEuler.set(params.pitchRad, 0, 0, 'YXZ');
    camera.quaternion.setFromEuler(this.camEuler);
    camera.updateMatrixWorld();
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener('load', () => resolve(img), { once: true });
    img.addEventListener('error', () => reject(new Error('Could not decode room photo image.')), {
      once: true,
    });
    img.src = src;
  });
}

function runCanvasScan(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  encodePhoto: boolean,
): { dataUrl: string | null; calibration: PhotoRoomCalibration } {
  const safeSrcW = Math.max(64, Math.round(srcW));
  const safeSrcH = Math.max(64, Math.round(srcH));

  let outW = safeSrcW;
  let outH = safeSrcH;
  if (Math.max(outW, outH) > MAX_PHOTO_DIM) {
    const scale = MAX_PHOTO_DIM / Math.max(outW, outH);
    outW = Math.max(64, Math.round(outW * scale));
    outH = Math.max(64, Math.round(outH * scale));
  }

  let dataUrl: string | null = null;
  if (encodePhoto) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) throw new Error('Canvas 2D context unavailable.');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(source, 0, 0, outW, outH);

    // Encode crisp high-quality JPEG (0.92), stepping gently down only if needed for localStorage safety
    dataUrl = outCanvas.toDataURL('image/jpeg', 0.92);
    if (dataUrl.length > 1_350_000) {
      dataUrl = outCanvas.toDataURL('image/jpeg', 0.85);
    }
    if (dataUrl.length > 1_650_000) {
      const smaller = document.createElement('canvas');
      smaller.width = Math.round(outW * 0.8);
      smaller.height = Math.round(outH * 0.8);
      const sCtx = smaller.getContext('2d');
      if (sCtx) {
        sCtx.imageSmoothingEnabled = true;
        sCtx.imageSmoothingQuality = 'high';
        sCtx.drawImage(outCanvas, 0, 0, smaller.width, smaller.height);
        dataUrl = smaller.toDataURL('image/jpeg', 0.82);
        outW = smaller.width;
        outH = smaller.height;
      }
    }
  }

  // Downsample proportionally into a crisp ~160px CV analysis buffer
  const aspect = outW / outH;
  const scanW = aspect >= 1 ? SCAN_W : Math.max(72, Math.round(SCAN_H * aspect));
  const scanH = aspect >= 1 ? Math.max(72, Math.round(SCAN_W / aspect)) : SCAN_H;
  const scanCanvas = document.createElement('canvas');
  scanCanvas.width = scanW;
  scanCanvas.height = scanH;
  const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
  if (!scanCtx) throw new Error('Scan canvas 2D context unavailable.');
  scanCtx.imageSmoothingEnabled = true;
  scanCtx.imageSmoothingQuality = 'high';
  scanCtx.drawImage(source, 0, 0, scanW, scanH);
  const pixels = scanCtx.getImageData(0, 0, scanW, scanH).data;

  const calibration = analyzeRoomPhoto(pixels, scanW, scanH, outW, outH);
  return { dataUrl, calibration };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener(
      'load',
      () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Could not read gallery photo.'));
      },
      { once: true },
    );
    reader.addEventListener('error', () => reject(new Error('Could not read gallery photo.')), {
      once: true,
    });
    reader.readAsDataURL(file);
  });
}

/**
 * Decodes a gallery-picked or camera-captured room photo File (respecting EXIF orientation),
 * compresses it cleanly at high quality (up to 2048px, JPEG 0.92) for offline local persistence,
 * and runs the CV room scanner. Includes 3-tier decoding fallback (`createImageBitmap` ->
 * `ObjectURL` -> `FileReader`) for rock-solid Android Gallery & iOS/iPadOS Photo Library support!
 */
export async function decodeAndScanRoomPhotoFile(file: File): Promise<ScannedPhotoRoomAsset> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        const res = runCanvasScan(bitmap, bitmap.width, bitmap.height, true);
        if (res.dataUrl) {
          return { imageDataUrl: res.dataUrl, calibration: res.calibration };
        }
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to ObjectURL + HTMLImageElement decoding
    }
  }

  try {
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objUrl);
      const res = runCanvasScan(img, img.naturalWidth || img.width, img.naturalHeight || img.height, true);
      if (res.dataUrl) {
        return { imageDataUrl: res.dataUrl, calibration: res.calibration };
      }
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    // Fall through to FileReader DataURL decoding (handles iOS Safari / iCloud Photos edge cases)
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);
  const res = runCanvasScan(img, img.naturalWidth || img.width, img.naturalHeight || img.height, true);
  if (!res.dataUrl) throw new Error('Could not encode room photo.');
  return { imageDataUrl: res.dataUrl, calibration: res.calibration };
}

/**
 * Re-runs the automatic CV room scanner on an already-stored room photo data URL.
 */
export async function scanPhotoDataUrl(imageDataUrl: string): Promise<PhotoRoomCalibration> {
  const img = await loadImageElement(imageDataUrl);
  const res = runCanvasScan(img, img.naturalWidth || img.width, img.naturalHeight || img.height, false);
  return res.calibration;
}

/**
 * Returns true if the current browser context supports live camera snapshot capture (`getUserMedia`).
 */
export function isLiveCameraSnapshotSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

/**
 * Captures a crisp snapshot frame from an active `<video>` element (live camera viewfinder or
 * Camera AR stream), compresses cleanly at high quality (up to 2048px, JPEG 0.92), and runs
 * the CV room scanner!
 */
export function captureAndScanVideoFrame(video: HTMLVideoElement): ScannedPhotoRoomAsset {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('Camera is still warming up — try snapping again in a moment!');
  }
  const res = runCanvasScan(video, vw, vh, true);
  if (!res.dataUrl) {
    throw new Error('Could not encode camera snapshot.');
  }
  return { imageDataUrl: res.dataUrl, calibration: res.calibration };
}

interface ImageCaptureCtor {
  new (track: MediaStreamTrack): { takePhoto: () => Promise<Blob> };
}

/**
 * Captures the highest possible photo quality from an active camera stream:
 * uses the native `ImageCapture.takePhoto()` still-photo ISP pipeline when supported
 * (full sensor resolution + HDR/autofocus on Android Chrome!), gracefully falling back to
 * the high-resolution live `<video>` frame on iOS Safari & desktop browsers.
 */
export async function captureHighResCameraSnapshot(
  video: HTMLVideoElement,
  stream: MediaStream | null,
): Promise<ScannedPhotoRoomAsset> {
  const track = stream?.getVideoTracks?.()[0];
  const ImgCap =
    typeof globalThis !== 'undefined'
      ? (globalThis as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture
      : undefined;

  if (track && ImgCap) {
    try {
      const cap = new ImgCap(track);
      const blob = await cap.takePhoto();
      if (blob && blob.size > 0) {
        if (typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
          try {
            const res = runCanvasScan(bitmap, bitmap.width, bitmap.height, true);
            if (res.dataUrl) {
              return { imageDataUrl: res.dataUrl, calibration: res.calibration };
            }
          } finally {
            bitmap.close();
          }
        } else {
          const url = URL.createObjectURL(blob);
          try {
            const img = await loadImageElement(url);
            const res = runCanvasScan(
              img,
              img.naturalWidth || img.width,
              img.naturalHeight || img.height,
              true,
            );
            if (res.dataUrl) {
              return { imageDataUrl: res.dataUrl, calibration: res.calibration };
            }
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      }
    } catch {
      // Gracefully fall back to high-res video frame capture if takePhoto() is unsupported/busy
    }
  }

  return captureAndScanVideoFrame(video);
}

/**
 * Generates a warm, realistic sunlit living-room sample photo (1280×720) with perspective
 * floorboards, a terracotta sofa, an open-legged wooden coffee table, a sunlit window, and a
 * floating wall shelf — then runs our real `analyzeRoomPhoto()` scanner on it so families and
 * testers can experience Photo Playroom in 1 tap before taking a photo of their own room!
 */
export function generateSampleRoomPhoto(): ScannedPhotoRoomAsset {
  const w = 1280;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const floorY = Math.round(h * 0.56);
  const vpX = w * 0.5;
  const vpY = h * 0.36;

  // 1. Back wall (warm sunlit cream plaster, slightly shaded on left away from the right-side window)
  const wallGrad = ctx.createLinearGradient(0, 0, w, floorY);
  wallGrad.addColorStop(0, '#d8cebf');
  wallGrad.addColorStop(0.65, '#e2d8c9');
  wallGrad.addColorStop(1, '#eae1d3');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, floorY);

  // Subtle side walls with perspective corners
  ctx.fillStyle = '#d3c8b8';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.08, 0);
  ctx.lineTo(w * 0.08, floorY);
  ctx.lineTo(0, h * 0.72);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#d8cdbe';
  ctx.beginPath();
  ctx.moveTo(w, 0);
  ctx.lineTo(w * 0.92, 0);
  ctx.lineTo(w * 0.92, floorY);
  ctx.lineTo(w, h * 0.72);
  ctx.closePath();
  ctx.fill();

  // White baseboard along back wall
  ctx.fillStyle = '#f6f2ea';
  ctx.fillRect(w * 0.08, floorY - 22, w * 0.84, 22);
  ctx.strokeStyle = '#bfb3a1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.08, floorY);
  ctx.lineTo(w * 0.92, floorY);
  ctx.stroke();

  // 2. Warm oak hardwood floor with converging perspective plank seams
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, h);
  floorGrad.addColorStop(0, '#c8a57c');
  floorGrad.addColorStop(0.55, '#d5b48c');
  floorGrad.addColorStop(1, '#c29c72');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, w, h - floorY);

  ctx.strokeStyle = 'rgba(118, 82, 48, 0.22)';
  ctx.lineWidth = 2;
  for (let i = -8; i <= 8; i++) {
    const bx = vpX + i * 135;
    ctx.beginPath();
    ctx.moveTo(vpX + i * 44, floorY);
    ctx.lineTo(bx, h);
    ctx.stroke();
  }

  // Soft sunlit area rug in the center floor
  ctx.fillStyle = 'rgba(244, 238, 224, 0.65)';
  ctx.beginPath();
  ctx.moveTo(w * 0.26, floorY + 72);
  ctx.lineTo(w * 0.74, floorY + 72);
  ctx.lineTo(w * 0.84, h - 38);
  ctx.lineTo(w * 0.16, h - 38);
  ctx.closePath();
  ctx.fill();

  // 3. Sunlit framed window on upper-right wall (bright daylight glow!)
  const winGrad = ctx.createLinearGradient(w * 0.67, h * 0.09, w * 0.87, h * 0.37);
  winGrad.addColorStop(0, '#f4fbff');
  winGrad.addColorStop(0.55, '#e6f6ff');
  winGrad.addColorStop(1, '#ffffff');
  ctx.fillStyle = winGrad;
  ctx.fillRect(w * 0.67, h * 0.09, w * 0.2, h * 0.28);
  ctx.strokeStyle = '#f8f5ef';
  ctx.lineWidth = 10;
  ctx.strokeRect(w * 0.67, h * 0.09, w * 0.2, h * 0.28);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(w * 0.77, h * 0.09);
  ctx.lineTo(w * 0.77, h * 0.37);
  ctx.moveTo(w * 0.67, h * 0.23);
  ctx.lineTo(w * 0.87, h * 0.23);
  ctx.stroke();

  // 4. Floating wooden wall shelf above the couch (for Pterodactyl High Roost!)
  ctx.fillStyle = 'rgba(42, 30, 18, 0.18)';
  ctx.fillRect(w * 0.2, h * 0.245, w * 0.32, 16);
  ctx.fillStyle = '#7e5232';
  ctx.fillRect(w * 0.19, h * 0.22, w * 0.34, 20);
  ctx.fillStyle = '#9a6842';
  ctx.fillRect(w * 0.19, h * 0.214, w * 0.34, 8);
  // Small potted plant & picture frame on the shelf
  ctx.fillStyle = '#538a62';
  ctx.beginPath();
  ctx.arc(w * 0.24, h * 0.185, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c97c5d';
  ctx.fillRect(w * 0.225, h * 0.192, 30, 22);
  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(w * 0.36, h * 0.135, 62, 78);
  ctx.strokeStyle = '#6c4930';
  ctx.lineWidth = 4;
  ctx.strokeRect(w * 0.36, h * 0.135, 62, 78);

  // 5. Cozy terracotta living-room sofa (left-center, solid base -> HopSurface!)
  const sofaX = Math.round(w * 0.12);
  const sofaW = Math.round(w * 0.43);
  const sofaTopY = Math.round(h * 0.38);
  const sofaBotY = Math.round(h * 0.62);
  // Ground shadow
  ctx.fillStyle = 'rgba(45, 32, 20, 0.24)';
  ctx.fillRect(sofaX + 8, sofaBotY - 6, sofaW - 16, 16);
  // Sofa backrest
  ctx.fillStyle = '#a8644d';
  ctx.fillRect(sofaX + 18, sofaTopY, sofaW - 36, Math.round(h * 0.12));
  // Seat cushions
  ctx.fillStyle = '#c47b62';
  ctx.fillRect(sofaX + 14, sofaTopY + Math.round(h * 0.1), sofaW - 28, Math.round(h * 0.08));
  // Lower solid base
  ctx.fillStyle = '#8f523e';
  ctx.fillRect(
    sofaX + 12,
    sofaTopY + Math.round(h * 0.17),
    sofaW - 24,
    sofaBotY - (sofaTopY + Math.round(h * 0.17)),
  );
  // Armrests
  ctx.fillStyle = '#9b5a45';
  ctx.fillRect(sofaX, sofaTopY + Math.round(h * 0.06), 34, sofaBotY - (sofaTopY + Math.round(h * 0.06)));
  ctx.fillRect(
    sofaX + sofaW - 34,
    sofaTopY + Math.round(h * 0.06),
    34,
    sofaBotY - (sofaTopY + Math.round(h * 0.06)),
  );
  // Cushion divider highlight
  ctx.strokeStyle = '#7c4332';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sofaX + sofaW * 0.5, sofaTopY + Math.round(h * 0.02));
  ctx.lineTo(sofaX + sofaW * 0.5, sofaTopY + Math.round(h * 0.18));
  ctx.stroke();

  // 6. Open-underneath wooden coffee/side table (right side -> BOTH HopSurface & HideoutSpot!)
  const tblX = Math.round(w * 0.64);
  const tblW = Math.round(w * 0.24);
  const tblTopY = Math.round(h * 0.49);
  const tblBotY = Math.round(h * 0.68);
  // Soft shadow underneath table (floor shows through open underside!)
  ctx.fillStyle = 'rgba(55, 38, 22, 0.28)';
  ctx.beginPath();
  ctx.ellipse(tblX + tblW * 0.5, tblBotY, tblW * 0.46, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  // 4 slender wooden legs
  ctx.fillStyle = '#6c472c';
  ctx.fillRect(tblX + 18, tblTopY + 18, 12, tblBotY - tblTopY - 18);
  ctx.fillRect(tblX + tblW - 30, tblTopY + 18, 12, tblBotY - tblTopY - 18);
  ctx.fillRect(tblX + 42, tblTopY + 18, 10, tblBotY - tblTopY - 34);
  ctx.fillRect(tblX + tblW - 52, tblTopY + 18, 10, tblBotY - tblTopY - 34);
  // Tabletop slab
  ctx.fillStyle = '#8b5e3c';
  ctx.fillRect(tblX, tblTopY, tblW, 20);
  ctx.fillStyle = '#a8764f';
  ctx.beginPath();
  ctx.moveTo(tblX + 16, tblTopY - 14);
  ctx.lineTo(tblX + tblW - 16, tblTopY - 14);
  ctx.lineTo(tblX + tblW, tblTopY);
  ctx.lineTo(tblX, tblTopY);
  ctx.closePath();
  ctx.fill();

  // Soft sunlit beam from window onto floor
  const sunGrad = ctx.createLinearGradient(w * 0.72, h * 0.35, w * 0.42, h * 0.92);
  sunGrad.addColorStop(0, 'rgba(255, 248, 220, 0.18)');
  sunGrad.addColorStop(1, 'rgba(255, 248, 220, 0.0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.67, h * 0.37);
  ctx.lineTo(w * 0.87, h * 0.37);
  ctx.lineTo(w * 0.68, h);
  ctx.lineTo(w * 0.32, h);
  ctx.closePath();
  ctx.fill();

  // Subtle ambient vignette for realistic camera lens depth
  const vig = ctx.createRadialGradient(vpX, vpY + 80, w * 0.25, vpX, h * 0.5, w * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(32,24,18,0.16)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  const res = runCanvasScan(canvas, w, h, true);
  if (!res.dataUrl) throw new Error('Could not encode sample room photo.');
  return { imageDataUrl: res.dataUrl, calibration: res.calibration };
}
