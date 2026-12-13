import * as THREE from 'three';

export interface QuestScanPanelStatus {
  mode: string;
  obstacleCount: number;
  hopSurfaceCount: number;
  roostCount: number;
  isQuestNative: boolean;
  canSaveFallback: boolean;
}

/**
 * Lightweight stereo-safe 3D floating Room Scan panel for Meta Quest 3 passthrough AR.
 * Because Quest 3 runs in `world-space` without a 2D screen `dom-overlay`, this world-anchored
 * panel floats ~1.05m in front of the player showing live detected room stats (Quest OS Room Mesh
 * OR fallback hit-test scan) with a direct-poke & ray-pinch "✅ Done & Play" 3D button.
 */
export class RoomScanPanel3D {
  public readonly root = new THREE.Group();
  private readonly cardCanvas: HTMLCanvasElement | null;
  private readonly cardCtx: CanvasRenderingContext2D | null;
  private readonly cardTexture: THREE.CanvasTexture | null;
  private readonly doneButtonMesh: THREE.Mesh;
  private readonly doneButtonMat: THREE.MeshBasicMaterial;
  private readonly doneButtonWorldPos = new THREE.Vector3();

  private visible = false;
  private initializedPose = false;
  private lastDrawKey = '';
  private hovered = false;

  // Scratch math (zero per-frame GC)
  private readonly scratchTargetPos = new THREE.Vector3();
  private readonly scratchToPanel = new THREE.Vector3();
  private readonly scratchRayClosest = new THREE.Vector3();
  private readonly scratchFwdXZ = new THREE.Vector3();
  private readonly scratchPanelFwd = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.root.name = 'quest_room_scan_panel_3d';
    this.root.visible = false;

    if (typeof document !== 'undefined') {
      this.cardCanvas = document.createElement('canvas');
      this.cardCanvas.width = 840;
      this.cardCanvas.height = 480;
      this.cardCtx = this.cardCanvas.getContext('2d');
      this.cardTexture = new THREE.CanvasTexture(this.cardCanvas);
      this.cardTexture.colorSpace = THREE.SRGBColorSpace;
    } else {
      this.cardCanvas = null;
      this.cardCtx = null;
      this.cardTexture = null;
    }

    const panelGeo = new THREE.PlaneGeometry(0.6, 0.342);
    const panelMat = new THREE.MeshBasicMaterial({
      map: this.cardTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const panelMesh = new THREE.Mesh(panelGeo, panelMat);
    panelMesh.renderOrder = 20;
    this.root.add(panelMesh);

    // Subtle glowing 3D collider pill aligned over the canvas "✅ Done" button region
    const btnGeo = new THREE.PlaneGeometry(0.32, 0.076);
    this.doneButtonMat = new THREE.MeshBasicMaterial({
      color: 0x45d3c2,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.doneButtonMesh = new THREE.Mesh(btnGeo, this.doneButtonMat);
    this.doneButtonMesh.position.set(0, -0.106, 0.004);
    this.doneButtonMesh.renderOrder = 21;
    this.root.add(this.doneButtonMesh);

    scene.add(this.root);
    this.redraw({
      mode: 'Checking Room…',
      obstacleCount: 0,
      hopSurfaceCount: 0,
      roostCount: 0,
      isQuestNative: false,
      canSaveFallback: false,
    });
  }

  public setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.root.visible = visible;
    if (!visible) {
      this.initializedPose = false;
      this.hovered = false;
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setHovered(hovered: boolean): void {
    if (this.hovered === hovered) return;
    this.hovered = hovered;
    this.doneButtonMat.opacity = hovered ? 0.34 : 0.14;
    this.doneButtonMesh.scale.setScalar(hovered ? 1.04 : 1.0);
  }

  /**
   * Keeps the floating panel ~1.05m in front of the Quest 3 user, gently re-centering only when
   * they turn > 38° away so they can look around the whole room comfortably without UI nausea.
   */
  public update(
    dt: number,
    headPos: THREE.Vector3,
    headForward: THREE.Vector3,
    status: QuestScanPanelStatus,
  ): void {
    if (!this.visible) return;

    this.redraw(status);

    this.scratchFwdXZ.set(headForward.x, 0, headForward.z);
    if (this.scratchFwdXZ.lengthSq() < 1e-4) {
      this.scratchFwdXZ.set(0, 0, -1);
    } else {
      this.scratchFwdXZ.normalize();
    }

    const desiredY = Math.max(0.85, headPos.y - 0.12);
    this.scratchTargetPos.set(
      headPos.x + this.scratchFwdXZ.x * 1.05,
      desiredY,
      headPos.z + this.scratchFwdXZ.z * 1.05,
    );

    if (!this.initializedPose) {
      this.initializedPose = true;
      this.root.position.copy(this.scratchTargetPos);
    } else {
      this.scratchPanelFwd.set(this.root.position.x - headPos.x, 0, this.root.position.z - headPos.z);
      const distXZ = this.scratchPanelFwd.length();
      if (distXZ > 0.05) {
        this.scratchPanelFwd.divideScalar(distXZ);
      }
      const dot = this.scratchPanelFwd.dot(this.scratchFwdXZ);
      // Re-center gently if user turns > ~38° away or walks > 0.55m from the panel
      const needFollow = dot < 0.78 || Math.abs(distXZ - 1.05) > 0.55;
      const followRate = needFollow ? 4.2 : 1.1;
      const alpha = 1 - Math.exp(-followRate * Math.min(dt, 0.1));
      this.root.position.lerp(this.scratchTargetPos, alpha);
    }

    // Face the player cleanly on Y axis
    const lookYaw = Math.atan2(headPos.x - this.root.position.x, headPos.z - this.root.position.z);
    this.root.rotation.set(0, lookYaw, 0);
    this.doneButtonMesh.getWorldPosition(this.doneButtonWorldPos);
  }

  /** Direct fingertip poke check against the 3D "✅ Done" button. */
  public isPointTouchingDone(tipWorldPos: THREE.Vector3): boolean {
    if (!this.visible) return false;
    return tipWorldPos.distanceTo(this.doneButtonWorldPos) <= 0.125;
  }

  /** Hand/controller pointer ray check against the 3D "✅ Done" button. */
  public isRayHittingDone(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    if (!this.visible) return false;
    this.scratchToPanel.subVectors(this.doneButtonWorldPos, rayOrigin);
    const t = this.scratchToPanel.dot(rayDir);
    if (t < 0.15 || t > 3.2) return false;
    this.scratchRayClosest.copy(rayOrigin).addScaledVector(rayDir, t);
    return this.scratchRayClosest.distanceTo(this.doneButtonWorldPos) <= 0.135;
  }

  private redraw(status: QuestScanPanelStatus): void {
    if (!this.cardCtx || !this.cardCanvas || !this.cardTexture) return;
    const key = `${status.mode}|${status.obstacleCount}|${status.hopSurfaceCount}|${status.roostCount}|${status.isQuestNative ? 1 : 0}|${status.canSaveFallback ? 1 : 0}`;
    if (key === this.lastDrawKey) return;
    this.lastDrawKey = key;

    const ctx = this.cardCtx;
    const w = this.cardCanvas.width;
    const h = this.cardCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Rounded dark teal glass card
    const drawRoundRect = (x: number, y: number, rw: number, rh: number, r: number): void => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + rw - r, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
      ctx.lineTo(x + rw, y + rh - r);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
      ctx.lineTo(x + r, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };

    drawRoundRect(16, 16, w - 32, h - 32, 40);
    ctx.fillStyle = 'rgba(11, 28, 33, 0.94)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(67, 212, 194, 0.9)';
    ctx.stroke();

    // Title (~28 dmm at 1.05 m)
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('🔍 Check Your Room', w * 0.5, 92);

    // Mode pill (~19 dmm)
    const badgeText = status.isQuestNative ? '✨ Room Mesh Ready!' : `📡 ${status.mode}`;
    ctx.font = '700 36px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = status.isQuestNative ? '#7ff7e6' : '#ffe484';
    ctx.fillText(badgeText, w * 0.5, 152);

    // Live counts (~20 dmm)
    ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#f2fcfb';
    ctx.fillText(
      `${status.obstacleCount} Spots • ${status.hopSurfaceCount} Hops • ${status.roostCount} Roosts`,
      w * 0.5,
      216,
    );

    // Short, high-legibility guidance + play-space reminder (~19 dmm, <=6 words)
    ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#d8f6f2';
    const tip = status.isQuestNative ? 'Clear floor & overhead space!' : 'Look slowly around your room!';
    ctx.fillText(tip, w * 0.5, 276);

    // Done / Save Button Pill (matches doneButtonMesh y = -0.106 on 0.342 height card, >7:1 VST contrast)
    const btnW = 460;
    const btnH = 100;
    const btnX = (w - btnW) * 0.5;
    const btnY = 336;
    drawRoundRect(btnX, btnY, btnW, btnH, 28);
    const grad = ctx.createLinearGradient(btnX, btnY, btnX + btnW, btnY + btnH);
    grad.addColorStop(0, '#106068');
    grad.addColorStop(1, '#0a3f46');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffe88a';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const btnLabel = status.canSaveFallback ? '💾 Save & Play' : '✅ Done & Play';
    ctx.fillText(btnLabel, w * 0.5, btnY + 66);

    this.cardTexture.needsUpdate = true;
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
    this.cardTexture?.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}
