import * as THREE from 'three';
import {
  computePhotoCameraParams,
  sanitizePhotoCalibration,
  type PhotoRoomCalibration,
} from '../../core/spatial/photoRoomScanner.ts';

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

  public dispose(): void {
    this.stop();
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
