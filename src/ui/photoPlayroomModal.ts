import { computeShadowProjectionVector, lightDirectionFromPhotoUv } from '../core/spatial/lightEstimation.ts';
import {
  buildPlayAreaFromPhotoRoom,
  sanitizePhotoCalibration,
  worldToPhotoUv,
  type PhotoRoomCalibration,
  type PhotoRoomZone,
  type PhotoZoneKind,
} from '../core/spatial/photoRoomScanner.ts';
import {
  getActivePhotoRoom,
  MAX_ROOM_NAME_LENGTH,
  MAX_SAVED_PHOTO_ROOMS,
  sanitizeRoomName,
  type SavedPhotoRoom,
  type SavedPhotoRoomLibrary,
} from '../core/persistence/photoRoomStore.ts';
import {
  captureHighResCameraSnapshot,
  decodeAndScanRoomPhotoFile,
  generateSampleRoomPhoto,
  isLiveCameraSnapshotSupported,
  scanPhotoDataUrl,
} from './photoCapture.ts';
import { bindModalShell, type ModalShellHandle } from './modals/modalShell.ts';

export interface PhotoPlayroomModalCallbacks {
  /** Called immediately after capturing/uploading/editing a room snapshot so it persists for future sessions! */
  onPersistPhotoRoom: (
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ) => { library: SavedPhotoRoomLibrary; saved: SavedPhotoRoom } | null;
  onSelectSavedPhotoRoom: (roomId: string) => SavedPhotoRoomLibrary;
  onDeleteSavedPhotoRoom: (roomId: string) => SavedPhotoRoomLibrary;
  onStartPhotoPlayroom: (
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ) => void;
  onClose?: () => void;
}

type DragTarget =
  | { kind: 'floor_line' }
  | { kind: 'nest' }
  | { kind: 'light_source' }
  | { kind: 'zone_move'; zoneId: string; offsetU: number; offsetV: number }
  | { kind: 'zone_resize'; zoneId: string };

const ZONE_STYLE: Record<PhotoZoneKind, { stroke: string; fill: string; badge: string; emoji: string }> = {
  couch: {
    stroke: '#22d3ee',
    fill: 'rgba(34, 211, 238, 0.22)',
    badge: '#0e7490',
    emoji: '🛋️',
  },
  table: {
    stroke: '#c084fc',
    fill: 'rgba(192, 132, 252, 0.24)',
    badge: '#6b21a8',
    emoji: '🪑',
  },
  shelf: {
    stroke: '#fbbf24',
    fill: 'rgba(251, 191, 36, 0.24)',
    badge: '#92400e',
    emoji: '📚',
  },
};

/**
 * Friendly, tactile Photo Playroom Studio Modal with Live Camera Snapshot Viewfinder,
 * Photo Upload, On-Device CV Room Scanner, Interactive Zone Editor, and Saved Rooms Library.
 *
 * Lets a parent or kid take a live snapshot of their room (or upload an existing photo),
 * automatically scans & saves the floor perspective and furniture zones for future sessions,
 * and launches straight into hands-free tabletop play!
 */
export class PhotoPlayroomModal {
  private readonly backdrop: HTMLDivElement;
  private readonly fileInput: HTMLInputElement;
  private readonly emptyStage: HTMLDivElement;
  private readonly cameraStage: HTMLDivElement;
  private readonly editorStage: HTMLDivElement;
  private readonly cameraVideo: HTMLVideoElement;
  private readonly cameraStatusEl: HTMLDivElement;
  private readonly cameraSnapBtn: HTMLButtonElement;
  private readonly cameraFlipBtn: HTMLButtonElement;
  private readonly emptySnapBtn: HTMLButtonElement;
  private readonly emptyErrorEl: HTMLParagraphElement;
  private readonly savedStripWrap: HTMLDivElement;
  private readonly savedStripList: HTMLDivElement;
  private readonly roomNameInput: HTMLInputElement;
  private readonly canvasWrap: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly statusPill: HTMLDivElement;
  private readonly horizonSlider: HTMLInputElement;
  private readonly floorSlider: HTMLInputElement;
  private readonly scaleSlider: HTMLInputElement;
  private readonly deleteZoneBtn: HTMLButtonElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly adjustToggleBtn: HTMLButtonElement;
  private readonly adjustPanel: HTMLDivElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly editorSnapBtn: HTMLButtonElement;
  private readonly callbacks: PhotoPlayroomModalCallbacks;
  private readonly shell: ModalShellHandle;
  private adjustOpen = false;
  private disposed = false;

  private library: SavedPhotoRoomLibrary = { schemaVersion: 2, activeRoomId: null, rooms: [] };
  private editingRoomId: string | null = null;
  private editingRoomName = 'My Room';
  private imageDataUrl: string | null = null;
  private previewImg: HTMLImageElement | null = null;
  private calibration: PhotoRoomCalibration | null = null;
  private selectedZoneId: string | null = null;
  private dragTarget: DragTarget | null = null;
  private scanAnimStartMs = 0;
  private scanAnimRaf: number | null = null;
  private nextZoneSeq = 10;

  // Live Camera Viewfinder state
  private cameraStream: MediaStream | null = null;
  private cameraFacingMode: 'environment' | 'user' = 'environment';
  private cameraRequestSeq = 0;
  private cameraCapturing = false;

  // Rendered image rect inside the canvas (in CSS pixels)
  private imgRect = { x: 0, y: 0, w: 1, h: 1 };

  constructor(container: HTMLElement, callbacks: PhotoPlayroomModalCallbacks) {
    this.callbacks = callbacks;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'photo-room-modal-backdrop hidden';
    this.backdrop.id = 'photo-room-modal';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-labelledby', 'photo-room-modal-title');

    this.backdrop.innerHTML = `
      <div class="photo-room-modal-card">
        <div class="photo-room-modal-head">
          <div>
            <span class="photo-room-badge">🖐️ Tabletop Two-Hand Mode</span>
            <h2 id="photo-room-modal-title">🖼️ Photo Playroom</h2>
            <p class="photo-room-sub">Take a room snapshot or pick a photo from your gallery — it's scanned &amp; saved so kids can lay the tablet flat and play anytime!</p>
          </div>
          <button type="button" class="photo-room-close" id="btn-photo-room-close" aria-label="Close">✕</button>
        </div>

        <input type="file" accept="image/*" id="photo-room-file-input" class="photo-file-sr-only" tabindex="-1" aria-hidden="true" />

        <div class="photo-room-empty" id="photo-room-empty">
          <div class="photo-room-dropzone" id="photo-room-dropzone">
            <div class="photo-drop-icon" aria-hidden="true">📸🖼️</div>
            <h3>Snap or Choose a Room Photo</h3>
            <p>Show your floor &amp; furniture (couch, table, shelf) — we'll scan the 3D playroom and save it right on your device for future sessions!</p>
            <div class="photo-drop-actions">
              <button type="button" class="btn btn-hero photo-upload-btn" id="btn-photo-snap">
                <span class="btn-hero-main">📸 Take Room Snapshot</span>
                <span class="btn-hero-sub">Live Camera Viewfinder</span>
              </button>
              <label class="btn btn-hero photo-gallery-btn" for="photo-room-file-input" id="btn-photo-choose" role="button" tabindex="0">
                <span class="btn-hero-main">🖼️ Choose from Gallery</span>
                <span class="btn-hero-sub">Photos &amp; Albums</span>
              </label>
              <button type="button" class="btn btn-secondary photo-demo-btn" id="btn-photo-demo">
                ✨ Try Sample Room
              </button>
            </div>
            <p class="photo-camera-error hidden" id="photo-empty-error"></p>
            <p class="photo-privacy-note">🔒 100% Private — scanned &amp; saved locally on your device. Photos never leave your tablet or phone.</p>
          </div>
        </div>

        <div class="photo-room-camera hidden" id="photo-room-camera">
          <div class="photo-camera-stage">
            <video class="photo-camera-video" id="photo-camera-video" playsinline muted autoplay></video>
            <div class="photo-camera-guide" aria-hidden="true">
              <div class="photo-camera-guide-line"><span>Floor &amp; Back Wall Line</span></div>
              <div class="photo-camera-guide-tip">Aim at your room (floor &amp; furniture), not faces</div>
            </div>
          </div>
          <div class="photo-camera-status" id="photo-camera-status">📷 Aim at your room, then tap Snap &amp; Scan!</div>
          <div class="photo-camera-controls">
            <button type="button" class="btn btn-secondary photo-demo-btn" id="btn-camera-cancel">← Back</button>
            <button type="button" class="btn btn-hero photo-snap-shutter-btn" id="btn-camera-shutter">
              <span class="btn-hero-main">📸 Snap &amp; Scan Room</span>
              <span class="btn-hero-sub">High-res • Auto-saves for future play</span>
            </button>
            <label class="btn btn-secondary photo-demo-btn" for="photo-room-file-input" id="btn-camera-gallery" role="button" tabindex="0" title="Choose a photo from your gallery">🖼️ Gallery</label>
            <button type="button" class="btn btn-secondary photo-demo-btn" id="btn-camera-flip" title="Switch Front / Rear Camera">🔄 Flip</button>
          </div>
        </div>

        <div class="photo-room-editor hidden" id="photo-room-editor">
          <div class="photo-saved-strip hidden" id="photo-saved-strip">
            <span class="photo-saved-strip-label">Saved Rooms:</span>
            <div class="photo-saved-strip-list" id="photo-saved-strip-list"></div>
          </div>

          <div class="photo-scan-status-row">
            <div class="photo-scan-status" id="photo-scan-status">✅ Room Scanned &amp; Saved!</div>
            <div class="photo-scan-top-actions">
              <button type="button" class="photo-mini-btn photo-mini-accent" id="btn-photo-snap-new" title="Take a new room snapshot with camera">📸 Snap Room</button>
              <label class="photo-mini-btn photo-mini-accent" for="photo-room-file-input" id="btn-photo-replace" role="button" tabindex="0" title="Choose a room photo from your gallery">🖼️ Gallery</label>
              <button type="button" class="photo-mini-btn" id="btn-photo-rescan" title="Re-run auto scan">🔄 Re-Scan</button>
              <button type="button" class="photo-mini-btn photo-mini-danger" id="btn-photo-clear" title="Delete this saved room">🗑️ Delete</button>
            </div>
          </div>

          <div class="photo-canvas-wrap" id="photo-canvas-wrap">
            <canvas class="photo-scan-canvas" id="photo-scan-canvas"></canvas>
          </div>

          <div class="photo-adjust-panel hidden" id="photo-adjust-panel">
            <div class="photo-zone-toolbar">
              <label class="photo-name-field">
                <span>🏷️</span>
                <input type="text" id="photo-room-name" maxlength="${MAX_ROOM_NAME_LENGTH}" placeholder="Living Room" aria-label="Room name" />
              </label>
              <button type="button" class="photo-zone-pill photo-pill-couch" id="btn-add-couch">+ 🛋️ Couch</button>
              <button type="button" class="photo-zone-pill photo-pill-table" id="btn-add-table">+ 🪑 Table (Hide)</button>
              <button type="button" class="photo-zone-pill photo-pill-shelf" id="btn-add-shelf">+ 📚 Shelf</button>
              <button type="button" class="photo-zone-pill photo-pill-del hidden" id="btn-del-zone">✕ Delete Spot</button>
            </div>

            <div class="photo-sliders-row">
              <label class="photo-slider-field">
                <span>Floor Tilt</span>
                <input type="range" id="slider-photo-horizon" min="0.18" max="0.52" step="0.01" value="0.35" />
              </label>
              <label class="photo-slider-field">
                <span>Back Wall Line</span>
                <input type="range" id="slider-photo-floor" min="0.40" max="0.78" step="0.01" value="0.56" />
              </label>
              <label class="photo-slider-field">
                <span>Dino Size</span>
                <input type="range" id="slider-photo-scale" min="0.82" max="1.60" step="0.02" value="1.15" />
              </label>
            </div>
            <p class="photo-tip-inline">💡 Drag <strong>☀️ Light</strong>, <strong>🥚 Nest</strong>, <strong>Floor Line</strong>, or furniture boxes on the photo to fine-tune.</p>
          </div>

          <div class="photo-editor-footer">
            <button type="button" class="photo-adjust-toggle-btn" id="btn-photo-adjust-toggle" aria-expanded="false">
              🔧 Adjust Room
            </button>
            <button type="button" class="btn btn-hero photo-start-btn" id="btn-photo-start">
              <span class="btn-hero-main">🦖 Play in This Room!</span>
              <span class="btn-hero-sub">Lay tablet flat &amp; play hands-free</span>
            </button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.backdrop);

    this.fileInput = this.backdrop.querySelector('#photo-room-file-input') as HTMLInputElement;
    this.emptyStage = this.backdrop.querySelector('#photo-room-empty') as HTMLDivElement;
    this.cameraStage = this.backdrop.querySelector('#photo-room-camera') as HTMLDivElement;
    this.editorStage = this.backdrop.querySelector('#photo-room-editor') as HTMLDivElement;
    this.cameraVideo = this.backdrop.querySelector('#photo-camera-video') as HTMLVideoElement;
    this.cameraStatusEl = this.backdrop.querySelector('#photo-camera-status') as HTMLDivElement;
    this.cameraSnapBtn = this.backdrop.querySelector('#btn-camera-shutter') as HTMLButtonElement;
    this.cameraFlipBtn = this.backdrop.querySelector('#btn-camera-flip') as HTMLButtonElement;
    this.emptySnapBtn = this.backdrop.querySelector('#btn-photo-snap') as HTMLButtonElement;
    this.emptyErrorEl = this.backdrop.querySelector('#photo-empty-error') as HTMLParagraphElement;
    this.savedStripWrap = this.backdrop.querySelector('#photo-saved-strip') as HTMLDivElement;
    this.savedStripList = this.backdrop.querySelector('#photo-saved-strip-list') as HTMLDivElement;
    this.roomNameInput = this.backdrop.querySelector('#photo-room-name') as HTMLInputElement;
    this.canvasWrap = this.backdrop.querySelector('#photo-canvas-wrap') as HTMLDivElement;
    this.canvas = this.backdrop.querySelector('#photo-scan-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.statusPill = this.backdrop.querySelector('#photo-scan-status') as HTMLDivElement;
    this.horizonSlider = this.backdrop.querySelector('#slider-photo-horizon') as HTMLInputElement;
    this.floorSlider = this.backdrop.querySelector('#slider-photo-floor') as HTMLInputElement;
    this.scaleSlider = this.backdrop.querySelector('#slider-photo-scale') as HTMLInputElement;
    this.deleteZoneBtn = this.backdrop.querySelector('#btn-del-zone') as HTMLButtonElement;
    this.startBtn = this.backdrop.querySelector('#btn-photo-start') as HTMLButtonElement;
    this.adjustToggleBtn = this.backdrop.querySelector('#btn-photo-adjust-toggle') as HTMLButtonElement;
    this.adjustPanel = this.backdrop.querySelector('#photo-adjust-panel') as HTMLDivElement;
    this.clearBtn = this.backdrop.querySelector('#btn-photo-clear') as HTMLButtonElement;
    this.editorSnapBtn = this.backdrop.querySelector('#btn-photo-snap-new') as HTMLButtonElement;

    this.adjustToggleBtn.addEventListener('click', () => {
      this.setAdjustOpen(!this.adjustOpen);
    });

    const canSnap = isLiveCameraSnapshotSupported();
    this.emptySnapBtn.classList.toggle('hidden', !canSnap);
    this.editorSnapBtn.classList.toggle('hidden', !canSnap);

    this.shell = bindModalShell({
      backdrop: this.backdrop,
      closeButtons: [this.backdrop.querySelector<HTMLButtonElement>('#btn-photo-room-close')],
      isOpen: () => this.isOpen(),
      onClose: () => this.close(),
    });

    this.bindEvents();
  }

  private readonly onWindowResize = (): void => {
    if (this.isOpen() && !this.editorStage.classList.contains('hidden')) {
      this.resizeCanvasToWrap();
    }
  };

  public isOpen(): boolean {
    return !this.backdrop.classList.contains('hidden');
  }

  public open(library: SavedPhotoRoomLibrary, startInCamera = false): void {
    this.library = library;
    this.emptyErrorEl.classList.add('hidden');
    this.backdrop.classList.remove('hidden');

    if (startInCamera && isLiveCameraSnapshotSupported()) {
      void this.openCameraViewfinder();
      return;
    }

    const active = getActivePhotoRoom(library);
    if (active) {
      this.loadRoomIntoEditor(active, false);
    } else {
      this.showEmptyView();
    }
  }

  public close(): void {
    this.stopCameraStream();
    this.stopScanAnim();
    this.dragTarget = null;
    this.backdrop.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  private showEmptyView(): void {
    this.stopCameraStream();
    this.emptyStage.classList.remove('hidden');
    this.cameraStage.classList.add('hidden');
    this.editorStage.classList.add('hidden');
  }

  private showCameraView(): void {
    this.stopScanAnim();
    this.emptyStage.classList.add('hidden');
    this.editorStage.classList.add('hidden');
    this.cameraStage.classList.remove('hidden');
  }

  private setAdjustOpen(open: boolean): void {
    this.adjustOpen = open;
    this.adjustPanel.classList.toggle('hidden', !open);
    this.adjustToggleBtn.classList.toggle('active', open);
    this.adjustToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.adjustToggleBtn.textContent = open ? '✅ Hide Adjust' : '🔧 Adjust Room';
  }

  private showEditorView(): void {
    this.stopCameraStream();
    this.emptyStage.classList.add('hidden');
    this.cameraStage.classList.add('hidden');
    this.editorStage.classList.remove('hidden');
    this.setAdjustOpen(false);
    this.renderSavedRoomsStrip();
    this.syncSlidersFromCal();
    this.updateStatusText();
    this.resizeCanvasToWrap();
  }

  private async openCameraViewfinder(): Promise<void> {
    if (!isLiveCameraSnapshotSupported()) {
      this.emptyErrorEl.textContent =
        'Live camera snapshot requires HTTPS (or localhost). Tap 🖼️ Choose from Gallery instead!';
      this.emptyErrorEl.classList.remove('hidden');
      return;
    }

    this.showCameraView();
    this.cameraSnapBtn.disabled = true;
    this.cameraStatusEl.textContent = '📷 Starting camera… (allow camera access to snap your room)';

    this.stopCameraStream();
    const seq = ++this.cameraRequestSeq;

    try {
      let stream: MediaStream;
      try {
        // Request crisp high-resolution video stream (2560x1440 -> 1920x1080 -> fallback)
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: this.cameraFacingMode },
            width: { ideal: 2560 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: this.cameraFacingMode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }

      const isStaleRequest = (): boolean =>
        this.disposed ||
        seq !== this.cameraRequestSeq ||
        !this.isOpen() ||
        this.cameraStage.classList.contains('hidden');

      // If user closed modal, disposed, flipped camera, or switched views while awaiting permission, release camera immediately!
      if (isStaleRequest()) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      this.cameraStream = stream;
      this.cameraVideo.playsInline = true;
      this.cameraVideo.setAttribute('playsinline', 'true');
      this.cameraVideo.setAttribute('webkit-playsinline', 'true');
      this.cameraVideo.muted = true;
      this.cameraVideo.srcObject = stream;
      try {
        await this.cameraVideo.play();
      } catch {
        // Ignore transient Safari autoplay race
      }

      if (isStaleRequest()) {
        for (const t of stream.getTracks()) t.stop();
        if (this.cameraStream === stream) this.cameraStream = null;
        if (this.cameraVideo.srcObject === stream) this.cameraVideo.srcObject = null;
        return;
      }

      const trackSettings = stream.getVideoTracks()[0]?.getSettings?.();
      const resW = trackSettings?.width || this.cameraVideo.videoWidth || 0;
      const resH = trackSettings?.height || this.cameraVideo.videoHeight || 0;
      const resLabel = resW >= 1920 ? ` • HD ${resW}×${resH}` : resW > 0 ? ` • ${resW}×${resH}` : '';
      this.cameraSnapBtn.disabled = false;
      this.cameraStatusEl.textContent = `📷 Aim to show your floor & furniture, then tap Snap & Scan!${resLabel}`;
    } catch (err) {
      if (this.disposed || seq !== this.cameraRequestSeq) return;
      const msg = err instanceof Error ? err.message : String(err);
      if (this.imageDataUrl && this.calibration) {
        this.showEditorView();
        this.statusPill.textContent = `Camera unavailable (${msg}) — tap 🖼️ Gallery instead!`;
      } else {
        this.showEmptyView();
        this.emptyErrorEl.textContent = `Camera unavailable (${msg}) — tap 🖼️ Choose from Gallery instead!`;
        this.emptyErrorEl.classList.remove('hidden');
      }
    }
  }

  private stopCameraStream(): void {
    this.cameraRequestSeq += 1;
    if (this.cameraStream) {
      for (const track of this.cameraStream.getTracks()) {
        track.stop();
      }
      this.cameraStream = null;
    }
    if (this.cameraVideo.srcObject) {
      this.cameraVideo.srcObject = null;
    }
  }

  private loadRoomIntoEditor(room: SavedPhotoRoom, playScanAnim: boolean): void {
    this.editingRoomId = room.id;
    this.editingRoomName = room.name;
    this.roomNameInput.value = room.name;
    this.loadIntoEditor(room.imageDataUrl, room.calibration, playScanAnim);
  }

  private saveAndLoadNewSnapshot(
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    suggestedName?: string,
  ): void {
    const fallbackName =
      suggestedName ?? `Room ${Math.min(MAX_SAVED_PHOTO_ROOMS, this.library.rooms.length + 1)}`;
    const persisted = this.callbacks.onPersistPhotoRoom(imageDataUrl, calibration, {
      roomId: null,
      name: fallbackName,
    });
    if (persisted) {
      this.library = persisted.library;
      this.editingRoomId = persisted.saved.id;
      this.editingRoomName = persisted.saved.name;
      this.roomNameInput.value = persisted.saved.name;
      this.loadIntoEditor(persisted.saved.imageDataUrl, persisted.saved.calibration, true);
    } else {
      this.editingRoomId = null;
      this.editingRoomName = fallbackName;
      this.roomNameInput.value = fallbackName;
      this.loadIntoEditor(imageDataUrl, calibration, true);
    }
  }

  private persistCurrentEdits(): void {
    if (!this.imageDataUrl || !this.calibration) return;
    const cleanName = sanitizeRoomName(this.roomNameInput.value, this.editingRoomName || 'My Room');
    this.editingRoomName = cleanName;
    const persisted = this.callbacks.onPersistPhotoRoom(this.imageDataUrl, this.calibration, {
      roomId: this.editingRoomId,
      name: cleanName,
    });
    if (persisted) {
      this.library = persisted.library;
      this.editingRoomId = persisted.saved.id;
      this.renderSavedRoomsStrip();
    }
  }

  private renderSavedRoomsStrip(): void {
    const rooms = this.library.rooms;
    this.savedStripWrap.classList.toggle('hidden', rooms.length === 0);
    if (rooms.length === 0) return;

    this.savedStripList.innerHTML = '';
    for (const r of rooms) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `photo-saved-thumb-btn${r.id === this.editingRoomId ? ' active' : ''}`;
      btn.title = `Switch to ${r.name}`;

      const thumb = document.createElement('img');
      thumb.src = r.imageDataUrl;
      thumb.alt = r.name;
      thumb.className = 'photo-saved-thumb-img';

      const lbl = document.createElement('span');
      lbl.className = 'photo-saved-thumb-label';
      lbl.textContent = r.name;

      btn.append(thumb, lbl);
      btn.addEventListener('click', () => {
        if (r.id === this.editingRoomId) return;
        this.library = this.callbacks.onSelectSavedPhotoRoom(r.id);
        const picked = this.library.rooms.find((x) => x.id === r.id) ?? r;
        this.loadRoomIntoEditor(picked, false);
      });
      this.savedStripList.appendChild(btn);
    }
  }

  private loadIntoEditor(
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    playScanAnim: boolean,
  ): void {
    this.imageDataUrl = imageDataUrl;
    this.calibration = sanitizePhotoCalibration(calibration);
    this.selectedZoneId = null;
    this.showEditorView();

    const img = new Image();
    img.addEventListener(
      'load',
      () => {
        if (this.disposed || this.imageDataUrl !== imageDataUrl) return;
        this.previewImg = img;
        this.resizeCanvasToWrap();
        if (playScanAnim) {
          this.startScanAnim();
        } else {
          this.redraw();
        }
      },
      { once: true },
    );
    img.src = imageDataUrl;
  }

  private startScanAnim(): void {
    this.stopScanAnim();
    this.scanAnimStartMs = performance.now();
    this.statusPill.textContent = '🔍 Scanning floor perspective & furniture…';
    const tick = (): void => {
      if (this.disposed) {
        this.scanAnimRaf = null;
        return;
      }
      const elapsed = performance.now() - this.scanAnimStartMs;
      this.redraw();
      if (elapsed < 820) {
        this.scanAnimRaf = window.requestAnimationFrame(tick);
      } else {
        this.scanAnimRaf = null;
        this.updateStatusText();
        this.redraw();
      }
    };
    this.scanAnimRaf = window.requestAnimationFrame(tick);
  }

  private stopScanAnim(): void {
    if (this.scanAnimRaf !== null) {
      window.cancelAnimationFrame(this.scanAnimRaf);
      this.scanAnimRaf = null;
    }
  }

  private syncSlidersFromCal(): void {
    if (!this.calibration) return;
    this.horizonSlider.value = String(this.calibration.horizonY);
    this.floorSlider.value = String(this.calibration.floorLineY);
    const invScale = 2.42 - this.calibration.cameraHeightM;
    this.scaleSlider.value = String(Math.max(0.82, Math.min(1.6, invScale)));
    this.deleteZoneBtn.classList.toggle('hidden', !this.selectedZoneId);
  }

  private updateStatusText(): void {
    if (!this.calibration) return;
    let couches = 0;
    let tables = 0;
    let shelves = 0;
    for (const z of this.calibration.zones) {
      if (z.kind === 'couch') couches++;
      else if (z.kind === 'table') tables++;
      else if (z.kind === 'shelf') shelves++;
    }
    const parts: string[] = [];
    if (couches > 0) parts.push(`${couches} couch${couches > 1 ? 'es' : ''}`);
    if (tables > 0) parts.push(`${tables} table${tables > 1 ? 's' : ''}`);
    if (shelves > 0) parts.push(`${shelves} shelf${shelves > 1 ? 'ves' : ''}`);
    this.statusPill.textContent =
      parts.length > 0
        ? `✅ Scanned & Saved! Floor + ${parts.join(' • ')}`
        : '✅ Floor Scanned & Saved! Add spots below (optional)';
  }

  private resizeCanvasToWrap(): void {
    const rect = this.canvasWrap.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 560));
    const h = Math.max(190, Math.round(rect.height || 315));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.redraw();
  }

  private uvToCanvas(u: number, v: number): { x: number; y: number } {
    return {
      x: this.imgRect.x + u * this.imgRect.w,
      y: this.imgRect.y + v * this.imgRect.h,
    };
  }

  private canvasToUv(cssX: number, cssY: number): { u: number; v: number } {
    return {
      u: Math.max(0.02, Math.min(0.98, (cssX - this.imgRect.x) / Math.max(1, this.imgRect.w))),
      v: Math.max(0.02, Math.min(0.98, (cssY - this.imgRect.y) / Math.max(1, this.imgRect.h))),
    };
  }

  private redraw(): void {
    const ctx = this.ctx;
    if (!ctx || !this.calibration) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = this.canvas.width / dpr;
    const ch = this.canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cw, ch);

    ctx.fillStyle = '#0c161b';
    ctx.fillRect(0, 0, cw, ch);

    const imgW = this.previewImg?.naturalWidth || this.calibration.imageWidth;
    const imgH = this.previewImg?.naturalHeight || this.calibration.imageHeight;
    const scale = Math.min(cw / Math.max(1, imgW), ch / Math.max(1, imgH));
    const dw = imgW * scale;
    const dh = imgH * scale;
    const dx = (cw - dw) * 0.5;
    const dy = (ch - dh) * 0.5;
    this.imgRect = { x: dx, y: dy, w: dw, h: dh };

    if (this.previewImg) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.previewImg, dx, dy, dw, dh);
    }

    const cal = this.calibration;
    const built = buildPlayAreaFromPhotoRoom(cal);
    const area = built.playArea;

    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();

    const minX = -area.halfWidth;
    const maxX = area.halfWidth;
    const farZ = built.floorQuad.farZ;
    const nearZ = built.floorQuad.nearZ;

    const fl = worldToPhotoUv(cal, minX, 0, farZ);
    const fr = worldToPhotoUv(cal, maxX, 0, farZ);
    const nr = worldToPhotoUv(cal, maxX, 0, nearZ);
    const nl = worldToPhotoUv(cal, minX, 0, nearZ);
    if (fl.inFront && fr.inFront && nr.inFront && nl.inFront) {
      const pFL = this.uvToCanvas(fl.u, fl.v);
      const pFR = this.uvToCanvas(fr.u, fr.v);
      const pNR = this.uvToCanvas(nr.u, nr.v);
      const pNL = this.uvToCanvas(nl.u, nl.v);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
      ctx.beginPath();
      ctx.moveTo(pFL.x, pFL.y);
      ctx.lineTo(pFR.x, pFR.y);
      ctx.lineTo(pNR.x, pNR.y);
      ctx.lineTo(pNL.x, pNL.y);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(98, 217, 203, 0.55)';
    ctx.lineWidth = 1.25;
    const xSteps = 6;
    for (let i = 0; i <= xSteps; i++) {
      const wx = minX + ((maxX - minX) * i) / xSteps;
      const a = worldToPhotoUv(cal, wx, 0, farZ);
      const b = worldToPhotoUv(cal, wx, 0, nearZ);
      if (!a.inFront || !b.inFront) continue;
      const pa = this.uvToCanvas(a.u, a.v);
      const pb = this.uvToCanvas(b.u, b.v);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    const zSteps = 4;
    for (let i = 0; i <= zSteps; i++) {
      const wz = farZ + ((nearZ - farZ) * i) / zSteps;
      const a = worldToPhotoUv(cal, minX, 0, wz);
      const b = worldToPhotoUv(cal, maxX, 0, wz);
      if (!a.inFront || !b.inFront) continue;
      const pa = this.uvToCanvas(a.u, a.v);
      const pb = this.uvToCanvas(b.u, b.v);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    const floorPy = this.uvToCanvas(0.5, cal.floorLineY).y;
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(dx, floorPy);
    ctx.lineTo(dx + dw, floorPy);
    ctx.stroke();
    ctx.setLineDash([]);

    const pillX = dx + 10;
    const pillW = 92;
    const pillH = 22;
    ctx.fillStyle = 'rgba(13, 35, 39, 0.88)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(pillX, floorPy - pillH * 0.5, pillW, pillH, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⇕ Floor Line', pillX + pillW * 0.5, floorPy + 0.5);

    for (const z of cal.zones) {
      const st = ZONE_STYLE[z.kind];
      const p0 = this.uvToCanvas(z.u0, z.v0);
      const p1 = this.uvToCanvas(z.u1, z.v1);
      const zw = p1.x - p0.x;
      const zh = p1.y - p0.y;
      const isSel = z.id === this.selectedZoneId;

      ctx.fillStyle = st.fill;
      ctx.strokeStyle = isSel ? '#ffffff' : st.stroke;
      ctx.lineWidth = isSel ? 2.8 : 2;
      ctx.beginPath();
      ctx.roundRect(p0.x, p0.y, zw, zh, 8);
      ctx.fill();
      ctx.stroke();

      const tagLabel =
        z.kind === 'table'
          ? `${st.emoji} Table (Hide)`
          : z.kind === 'shelf'
            ? `${st.emoji} Shelf`
            : `${st.emoji} Couch`;
      ctx.font = '700 11px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(tagLabel).width + 14;
      ctx.fillStyle = st.badge;
      ctx.beginPath();
      ctx.roundRect(p0.x + 4, Math.max(dy + 4, p0.y + 4), tw, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagLabel, p0.x + 11, Math.max(dy + 14, p0.y + 14));

      ctx.fillStyle = isSel ? '#ffffff' : st.stroke;
      ctx.beginPath();
      ctx.arc(p1.x, p1.y, isSel ? 7 : 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const nestPx = this.uvToCanvas(cal.nestU, cal.nestV);
    const lightPx = this.uvToCanvas(cal.lighting.lightSourceU, cal.lighting.lightSourceV);

    // Live 3D perspective shadow cast preview under the Nest matching the detected/dragged room light!
    const shadowProj = computeShadowProjectionVector(cal.lighting.dirX, cal.lighting.dirY, cal.lighting.dirZ);
    const tipWorldX = built.nestPos.x + shadowProj.castX * 0.44;
    const tipWorldZ = built.nestPos.z + shadowProj.castZ * 0.44;
    const tipUv = worldToPhotoUv(cal, tipWorldX, 0, tipWorldZ);
    if (tipUv.inFront) {
      const tipPx = this.uvToCanvas(tipUv.u, tipUv.v);
      const sdx = tipPx.x - nestPx.x;
      const sdy = tipPx.y - nestPx.y;
      const sLen = Math.hypot(sdx, sdy);
      if (sLen > 4) {
        const sAng = Math.atan2(sdy, sdx);
        ctx.save();
        ctx.translate(nestPx.x + sdx * 0.48, nestPx.y + sdy * 0.48);
        ctx.rotate(sAng);
        const sGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, Math.min(72, sLen * 0.62));
        sGrad.addColorStop(0, `rgba(12, 18, 28, ${(cal.lighting.shadowStrength * 1.15).toFixed(2)})`);
        sGrad.addColorStop(1, 'rgba(12, 18, 28, 0)');
        ctx.fillStyle = sGrad;
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          Math.min(68, Math.max(20, sLen * 0.62)),
          Math.min(24, Math.max(10, sLen * 0.26)),
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }
    }

    // Subtle sun-ray guide connecting ☀️ Light handle -> 🥚 Nest
    ctx.save();
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(255, 224, 102, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lightPx.x, lightPx.y);
    ctx.lineTo(nestPx.x, nestPx.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Draggable ☀️ Light handle so users can see & optionally refine shadow direction!
    const sunGrad = ctx.createRadialGradient(lightPx.x, lightPx.y, 4, lightPx.x, lightPx.y, 24);
    sunGrad.addColorStop(0, 'rgba(255, 232, 118, 0.72)');
    sunGrad.addColorStop(1, 'rgba(255, 232, 118, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(lightPx.x, lightPx.y, 24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(28, 24, 14, 0.88)';
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(lightPx.x - 32, lightPx.y - 12, 64, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('☀️ Light', lightPx.x, lightPx.y + 0.5);

    ctx.fillStyle = 'rgba(255, 227, 125, 0.28)';
    ctx.strokeStyle = '#ffe37d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(nestPx.x, nestPx.y, 24, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(18, 30, 34, 0.9)';
    ctx.beginPath();
    ctx.roundRect(nestPx.x - 28, nestPx.y - 28, 56, 20, 10);
    ctx.fill();
    ctx.fillStyle = '#ffe37d';
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🥚 Nest', nestPx.x, nestPx.y - 18);

    if (this.scanAnimRaf !== null) {
      const t = Math.min(1, (performance.now() - this.scanAnimStartMs) / 820);
      const scanY = dy + dh * t;
      const grad = ctx.createLinearGradient(0, scanY - 46, 0, scanY + 6);
      grad.addColorStop(0, 'rgba(69, 183, 170, 0)');
      grad.addColorStop(0.85, 'rgba(69, 183, 170, 0.42)');
      grad.addColorStop(1, 'rgba(167, 243, 208, 0.95)');
      ctx.fillStyle = grad;
      ctx.fillRect(dx, scanY - 46, dw, 52);
    }

    ctx.restore();
    ctx.restore();
  }

  private addZone(kind: PhotoZoneKind): void {
    if (!this.calibration) return;
    const id = `photo_${kind}_${++this.nextZoneSeq}`;
    const fl = this.calibration.floorLineY;
    const hz = this.calibration.horizonY;
    const offset = ((this.calibration.zones.length % 3) - 1) * 0.14;
    let zone: PhotoRoomZone;
    if (kind === 'shelf') {
      zone = {
        id,
        kind: 'shelf',
        label: 'wall shelf',
        u0: Math.max(0.08, Math.min(0.62, 0.34 + offset)),
        v0: Math.max(0.1, hz - 0.14),
        u1: Math.max(0.32, Math.min(0.92, 0.66 + offset)),
        v1: Math.max(0.15, hz - 0.08),
        openUnderneath: false,
      };
    } else if (kind === 'table') {
      zone = {
        id,
        kind: 'table',
        label: 'table',
        u0: Math.max(0.08, Math.min(0.66, 0.58 + offset * 0.6)),
        v0: Math.max(hz, fl - 0.04),
        u1: Math.max(0.3, Math.min(0.92, 0.84 + offset * 0.6)),
        v1: Math.min(0.86, fl + 0.16),
        openUnderneath: true,
      };
    } else {
      zone = {
        id,
        kind: 'couch',
        label: 'couch',
        u0: Math.max(0.06, Math.min(0.56, 0.16 + offset * 0.6)),
        v0: Math.max(hz - 0.02, fl - 0.15),
        u1: Math.max(0.42, Math.min(0.92, 0.56 + offset * 0.6)),
        v1: Math.min(0.84, fl + 0.08),
        openUnderneath: false,
      };
    }
    this.calibration = sanitizePhotoCalibration({
      ...this.calibration,
      zones: [...this.calibration.zones, zone],
    });
    this.selectedZoneId = zone.id;
    this.persistCurrentEdits();
    this.syncSlidersFromCal();
    this.updateStatusText();
    this.redraw();
  }

  private bindEvents(): void {
    const handleGalleryFile = (file: File): void => {
      this.stopCameraStream();
      this.emptyErrorEl.textContent = '🔍 Scanning your gallery photo…';
      this.emptyErrorEl.classList.remove('hidden');
      this.statusPill.textContent = '🔍 Decoding & scanning your gallery photo…';
      void decodeAndScanRoomPhotoFile(file)
        .then((res) => {
          if (this.disposed) return;
          this.emptyErrorEl.classList.add('hidden');
          const baseName = file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          const niceName =
            baseName.length > 0 && !/^(img|pxl|dsc|photo|image|screenshot)\s*\d*/i.test(baseName)
              ? baseName
              : undefined;
          this.saveAndLoadNewSnapshot(res.imageDataUrl, res.calibration, niceName);
        })
        .catch((err) => {
          if (this.disposed) return;
          const msg = `Could not read photo (${err instanceof Error ? err.message : String(err)}). Try JPG, PNG, or WebP!`;
          this.statusPill.textContent = msg;
          this.emptyErrorEl.textContent = msg;
          this.emptyErrorEl.classList.remove('hidden');
        });
    };

    // Reset file input before label-triggered picker opens so selecting the same photo again still fires `change`!
    for (const labelId of ['#btn-photo-choose', '#btn-photo-replace', '#btn-camera-gallery']) {
      const labelEl = this.backdrop.querySelector<HTMLElement>(labelId);
      labelEl?.addEventListener('click', () => {
        this.fileInput.value = '';
      });
      labelEl?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          this.fileInput.value = '';
          this.fileInput.click();
        }
      });
    }

    // Also support drag-and-drop room photos right onto the dropzone on iPad Split View / Desktop!
    const dropzone = this.backdrop.querySelector<HTMLDivElement>('#photo-room-dropzone');
    if (dropzone) {
      dropzone.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('is-dragover');
      });
      dropzone.addEventListener('drop', (ev) => {
        ev.preventDefault();
        dropzone.classList.remove('is-dragover');
        const file = ev.dataTransfer?.files?.[0];
        if (file && file.type.startsWith('image/')) {
          handleGalleryFile(file);
        }
      });
    }

    this.emptySnapBtn.addEventListener('click', () => {
      void this.openCameraViewfinder();
    });
    this.editorSnapBtn.addEventListener('click', () => {
      void this.openCameraViewfinder();
    });

    this.backdrop.querySelector('#btn-camera-cancel')?.addEventListener('click', () => {
      this.stopCameraStream();
      if (this.imageDataUrl && this.calibration) {
        this.showEditorView();
      } else {
        this.showEmptyView();
      }
    });

    this.cameraFlipBtn.addEventListener('click', () => {
      this.cameraFacingMode = this.cameraFacingMode === 'environment' ? 'user' : 'environment';
      void this.openCameraViewfinder();
    });

    this.cameraSnapBtn.addEventListener('click', () => {
      if (this.cameraCapturing) return;
      this.cameraCapturing = true;
      this.cameraSnapBtn.disabled = true;
      this.cameraStatusEl.textContent = '✨ Capturing high-res room snapshot & scanning…';
      void captureHighResCameraSnapshot(this.cameraVideo, this.cameraStream)
        .then((scanned) => {
          if (this.disposed) return;
          this.stopCameraStream();
          this.saveAndLoadNewSnapshot(scanned.imageDataUrl, scanned.calibration);
        })
        .catch((err) => {
          if (this.disposed) return;
          this.cameraSnapBtn.disabled = false;
          this.cameraStatusEl.textContent =
            err instanceof Error ? err.message : 'Could not capture room snapshot — try again!';
        })
        .finally(() => {
          if (this.disposed) return;
          this.cameraCapturing = false;
        });
    });

    this.backdrop.querySelector('#btn-photo-demo')?.addEventListener('click', () => {
      try {
        const sample = generateSampleRoomPhoto();
        this.saveAndLoadNewSnapshot(sample.imageDataUrl, sample.calibration, 'Sample Room');
      } catch (err) {
        this.statusPill.textContent = `Could not create sample room: ${err instanceof Error ? err.message : String(err)}`;
      }
    });

    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (!file) return;
      handleGalleryFile(file);
    });

    this.backdrop.querySelector('#btn-photo-rescan')?.addEventListener('click', () => {
      if (!this.imageDataUrl) return;
      this.statusPill.textContent = '🔍 Re-scanning room photo…';
      void scanPhotoDataUrl(this.imageDataUrl).then((cal) => {
        if (this.disposed || !this.imageDataUrl) return;
        this.calibration = sanitizePhotoCalibration(cal);
        this.persistCurrentEdits();
        this.loadIntoEditor(this.imageDataUrl, this.calibration, true);
      });
    });

    this.clearBtn.addEventListener('click', () => {
      if (this.editingRoomId) {
        this.library = this.callbacks.onDeleteSavedPhotoRoom(this.editingRoomId);
      }
      const next = getActivePhotoRoom(this.library);
      if (next) {
        this.loadRoomIntoEditor(next, false);
      } else {
        this.editingRoomId = null;
        this.imageDataUrl = null;
        this.previewImg = null;
        this.calibration = null;
        this.selectedZoneId = null;
        this.showEmptyView();
      }
    });

    this.roomNameInput.addEventListener('change', () => {
      this.persistCurrentEdits();
    });

    this.backdrop.querySelector('#btn-add-couch')?.addEventListener('click', () => this.addZone('couch'));
    this.backdrop.querySelector('#btn-add-table')?.addEventListener('click', () => this.addZone('table'));
    this.backdrop.querySelector('#btn-add-shelf')?.addEventListener('click', () => this.addZone('shelf'));

    this.deleteZoneBtn.addEventListener('click', () => {
      if (!this.calibration || !this.selectedZoneId) return;
      this.calibration = sanitizePhotoCalibration({
        ...this.calibration,
        zones: this.calibration.zones.filter((z) => z.id !== this.selectedZoneId),
      });
      this.selectedZoneId = null;
      this.persistCurrentEdits();
      this.syncSlidersFromCal();
      this.updateStatusText();
      this.redraw();
    });

    this.horizonSlider.addEventListener('input', () => {
      if (!this.calibration) return;
      const nextH = Number(this.horizonSlider.value);
      this.calibration = sanitizePhotoCalibration({
        ...this.calibration,
        horizonY: nextH,
        floorLineY: Math.max(this.calibration.floorLineY, nextH + 0.08),
      });
      this.floorSlider.value = String(this.calibration.floorLineY);
      this.redraw();
    });
    this.horizonSlider.addEventListener('change', () => this.persistCurrentEdits());

    this.floorSlider.addEventListener('input', () => {
      if (!this.calibration) return;
      const nextF = Number(this.floorSlider.value);
      this.calibration = sanitizePhotoCalibration({
        ...this.calibration,
        floorLineY: nextF,
        horizonY: Math.min(this.calibration.horizonY, nextF - 0.08),
      });
      this.horizonSlider.value = String(this.calibration.horizonY);
      this.redraw();
    });
    this.floorSlider.addEventListener('change', () => this.persistCurrentEdits());

    this.scaleSlider.addEventListener('input', () => {
      if (!this.calibration) return;
      const sliderVal = Number(this.scaleSlider.value);
      const camH = Math.max(0.82, Math.min(1.6, 2.42 - sliderVal));
      this.calibration = sanitizePhotoCalibration({
        ...this.calibration,
        cameraHeightM: camH,
      });
      this.redraw();
    });
    this.scaleSlider.addEventListener('change', () => this.persistCurrentEdits());

    this.startBtn.addEventListener('click', () => {
      if (!this.imageDataUrl || !this.calibration) return;
      const img = this.imageDataUrl;
      const cal = sanitizePhotoCalibration(this.calibration);
      const cleanName = sanitizeRoomName(this.roomNameInput.value, this.editingRoomName || 'My Room');
      this.stopCameraStream();
      this.stopScanAnim();
      this.backdrop.classList.add('hidden');
      this.callbacks.onStartPhotoPlayroom(img, cal, { roomId: this.editingRoomId, name: cleanName });
    });

    this.canvas.addEventListener('pointerdown', (ev) => {
      if (!this.calibration) return;
      const rect = this.canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const { u, v } = this.canvasToUv(px, py);

      const lightPx = this.uvToCanvas(
        this.calibration.lighting.lightSourceU,
        this.calibration.lighting.lightSourceV,
      );
      if (Math.hypot(px - lightPx.x, py - lightPx.y) <= 34) {
        this.dragTarget = { kind: 'light_source' };
        this.selectedZoneId = null;
        this.syncSlidersFromCal();
        this.redraw();
        this.canvas.setPointerCapture(ev.pointerId);
        return;
      }

      const nestPx = this.uvToCanvas(this.calibration.nestU, this.calibration.nestV);
      if (Math.hypot(px - nestPx.x, py - nestPx.y) <= 30) {
        this.dragTarget = { kind: 'nest' };
        this.canvas.setPointerCapture(ev.pointerId);
        return;
      }

      for (let i = this.calibration.zones.length - 1; i >= 0; i--) {
        const z = this.calibration.zones[i];
        const p0 = this.uvToCanvas(z.u0, z.v0);
        const p1 = this.uvToCanvas(z.u1, z.v1);
        if (Math.hypot(px - p1.x, py - p1.y) <= 18) {
          this.selectedZoneId = z.id;
          this.dragTarget = { kind: 'zone_resize', zoneId: z.id };
          this.syncSlidersFromCal();
          this.redraw();
          this.canvas.setPointerCapture(ev.pointerId);
          return;
        }
        if (px >= p0.x && px <= p1.x && py >= p0.y && py <= p1.y) {
          this.selectedZoneId = z.id;
          this.dragTarget = {
            kind: 'zone_move',
            zoneId: z.id,
            offsetU: u - z.u0,
            offsetV: v - z.v0,
          };
          this.syncSlidersFromCal();
          this.redraw();
          this.canvas.setPointerCapture(ev.pointerId);
          return;
        }
      }

      const floorPy = this.uvToCanvas(0.5, this.calibration.floorLineY).y;
      if (Math.abs(py - floorPy) <= 18) {
        this.dragTarget = { kind: 'floor_line' };
        this.selectedZoneId = null;
        this.syncSlidersFromCal();
        this.redraw();
        this.canvas.setPointerCapture(ev.pointerId);
        return;
      }

      this.selectedZoneId = null;
      this.syncSlidersFromCal();
      this.redraw();
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.dragTarget || !this.calibration) return;
      const rect = this.canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const { u, v } = this.canvasToUv(px, py);

      if (this.dragTarget.kind === 'floor_line') {
        const nextF = Math.max(0.4, Math.min(0.78, v));
        this.calibration = sanitizePhotoCalibration({
          ...this.calibration,
          floorLineY: nextF,
          horizonY: Math.min(this.calibration.horizonY, nextF - 0.08),
        });
        this.syncSlidersFromCal();
        this.redraw();
      } else if (this.dragTarget.kind === 'light_source') {
        const nu = Math.max(0.05, Math.min(0.95, u));
        const maxV = Math.max(0.22, Math.min(0.52, this.calibration.floorLineY - 0.05));
        const nv = Math.max(0.05, Math.min(maxV, v));
        const nextDir = lightDirectionFromPhotoUv(nu, nv, this.calibration.floorLineY, 0.9);
        this.calibration = sanitizePhotoCalibration({
          ...this.calibration,
          lighting: {
            ...this.calibration.lighting,
            lightSourceU: nu,
            lightSourceV: nv,
            dirX: nextDir.x,
            dirY: nextDir.y,
            dirZ: nextDir.z,
          },
        });
        this.redraw();
      } else if (this.dragTarget.kind === 'nest') {
        this.calibration = sanitizePhotoCalibration({
          ...this.calibration,
          nestU: Math.max(0.14, Math.min(0.86, u)),
          nestV: Math.max(this.calibration.floorLineY + 0.05, Math.min(0.91, v)),
        });
        this.redraw();
      } else if (this.dragTarget.kind === 'zone_move') {
        const targetId = this.dragTarget.zoneId;
        const offU = this.dragTarget.offsetU;
        const offV = this.dragTarget.offsetV;
        this.calibration = sanitizePhotoCalibration({
          ...this.calibration,
          zones: this.calibration.zones.map((z) => {
            if (z.id !== targetId) return z;
            const w = z.u1 - z.u0;
            const h = z.v1 - z.v0;
            const nu0 = Math.max(0.02, Math.min(0.98 - w, u - offU));
            const nv0 = Math.max(0.05, Math.min(0.95 - h, v - offV));
            return { ...z, u0: nu0, v0: nv0, u1: nu0 + w, v1: nv0 + h };
          }),
        });
        this.redraw();
      } else if (this.dragTarget.kind === 'zone_resize') {
        const targetId = this.dragTarget.zoneId;
        this.calibration = sanitizePhotoCalibration({
          ...this.calibration,
          zones: this.calibration.zones.map((z) => {
            if (z.id !== targetId) return z;
            return {
              ...z,
              u1: Math.max(z.u0 + 0.08, Math.min(0.98, u)),
              v1: Math.max(z.v0 + 0.05, Math.min(0.95, v)),
            };
          }),
        });
        this.redraw();
      }
    });

    const endDrag = (): void => {
      if (this.dragTarget) {
        this.dragTarget = null;
        this.persistCurrentEdits();
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', this.onWindowResize);
    this.shell.addCleanup(() => window.removeEventListener('resize', this.onWindowResize));
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.isOpen()) {
      this.close();
    } else {
      this.stopCameraStream();
      this.stopScanAnim();
      this.dragTarget = null;
      this.backdrop.classList.add('hidden');
    }
    this.shell.dispose();
    this.backdrop.remove();
  }
}
