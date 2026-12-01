import * as THREE from 'three';

export type HandSide = 'left' | 'right';

export interface HandSnapshot {
  side: HandSide;
  tracked: boolean;
  isController: boolean;
  tipPos: THREE.Vector3;
  palmPos: THREE.Vector3;
  rayOrigin: THREE.Vector3;
  rayDir: THREE.Vector3;
  pinching: boolean;
  pinchJustStarted: boolean;
  pinchJustEnded: boolean;
  velocity: THREE.Vector3;
  speed: number;
  palmUpHeld: boolean;
  menuButtonPressed: boolean;
}

const PINCH_START_DIST = 0.025; // Per docs/LEARNINGS.md hysteresis guardrail
const PINCH_END_DIST = 0.040;
const VELOCITY_WINDOW = 5;

class SideTracker {
  public readonly snapshot: HandSnapshot;
  private readonly prevPos = new THREE.Vector3();
  private hasPrev = false;
  private readonly velRing: THREE.Vector3[] = [];
  private velIndex = 0;
  private velCount = 0;
  private palmUpTimer = 0;
  private prevMenuBtn = false;

  // Scratch vectors (zero GC)
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vNormal = new THREE.Vector3();
  private readonly vToHead = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();

  constructor(side: HandSide) {
    this.snapshot = {
      side,
      tracked: false,
      isController: false,
      tipPos: new THREE.Vector3(),
      palmPos: new THREE.Vector3(),
      rayOrigin: new THREE.Vector3(),
      rayDir: new THREE.Vector3(0, 0, -1),
      pinching: false,
      pinchJustStarted: false,
      pinchJustEnded: false,
      velocity: new THREE.Vector3(),
      speed: 0,
      palmUpHeld: false,
      menuButtonPressed: false,
    };
    for (let i = 0; i < VELOCITY_WINDOW; i++) {
      this.velRing.push(new THREE.Vector3());
    }
  }

  public beginFrame(): void {
    this.snapshot.tracked = false;
    this.snapshot.pinchJustStarted = false;
    this.snapshot.pinchJustEnded = false;
    this.snapshot.menuButtonPressed = false;
  }

  public updateFromXrHand(
    hand: XRHand,
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    headWorld: THREE.Vector3,
    dt: number,
  ): void {
    const indexTip = hand.get('index-finger-tip');
    const thumbTip = hand.get('thumb-tip');
    const wrist = hand.get('wrist');
    const midMeta = hand.get('middle-finger-metacarpal');
    const idxMeta = hand.get('index-finger-metacarpal');
    const pinkyMeta = hand.get('pinky-finger-metacarpal');

    if (!indexTip || !thumbTip || !wrist || !frame.getJointPose) return;

    const idxPose = frame.getJointPose(indexTip, refSpace);
    const thumbPose = frame.getJointPose(thumbTip, refSpace);
    const wristPose = frame.getJointPose(wrist, refSpace);
    if (!idxPose || !thumbPose || !wristPose) return;

    this.snapshot.tracked = true;
    this.snapshot.isController = false;

    const ip = idxPose.transform.position;
    const tp = thumbPose.transform.position;
    const wp = wristPose.transform.position;

    // Pinch point sits neatly midway between thumb and index tip
    this.snapshot.tipPos.set((ip.x + tp.x) * 0.5, (ip.y + tp.y) * 0.5, (ip.z + tp.z) * 0.5);

    const midPose = midMeta ? frame.getJointPose(midMeta, refSpace) : null;
    if (midPose) {
      const mp = midPose.transform.position;
      this.snapshot.palmPos.set(mp.x, mp.y, mp.z);
    } else {
      this.snapshot.palmPos.set(wp.x, wp.y, wp.z);
    }

    // Ray from wrist through index finger tip for firefly aiming / floor beckoning
    this.snapshot.rayOrigin.copy(this.snapshot.tipPos);
    this.snapshot.rayDir.set(ip.x - wp.x, ip.y - wp.y, ip.z - wp.z).normalize();

    // Pinch hysteresis
    const pinchDist = Math.hypot(ip.x - tp.x, ip.y - tp.y, ip.z - tp.z);
    const wasPinching = this.snapshot.pinching;
    if (!wasPinching && pinchDist < PINCH_START_DIST) {
      this.snapshot.pinching = true;
      this.snapshot.pinchJustStarted = true;
    } else if (wasPinching && pinchDist > PINCH_END_DIST) {
      this.snapshot.pinching = false;
      this.snapshot.pinchJustEnded = true;
    }

    // Palm-up detection (palm normal facing user's headset eyes)
    let isPalmUp = false;
    const idxMPose = idxMeta ? frame.getJointPose(idxMeta, refSpace) : null;
    const pinkyMPose = pinkyMeta ? frame.getJointPose(pinkyMeta, refSpace) : null;
    if (idxMPose && pinkyMPose) {
      const pIdx = idxMPose.transform.position;
      const pPinky = pinkyMPose.transform.position;
      this.vA.set(pIdx.x - wp.x, pIdx.y - wp.y, pIdx.z - wp.z);
      this.vB.set(pPinky.x - wp.x, pPinky.y - wp.y, pPinky.z - wp.z);
      // Cross order depends on handedness so palm normal always points OUT of the palm!
      if (this.snapshot.side === 'left') {
        this.vNormal.crossVectors(this.vB, this.vA).normalize();
      } else {
        this.vNormal.crossVectors(this.vA, this.vB).normalize();
      }
      this.vToHead.subVectors(headWorld, this.snapshot.palmPos).normalize();
      if (this.vNormal.dot(this.vToHead) > 0.62 && this.vNormal.y > 0.35) {
        isPalmUp = true;
      }
    }

    if (isPalmUp) {
      this.palmUpTimer = Math.min(0.6, this.palmUpTimer + dt);
    } else {
      this.palmUpTimer = Math.max(0, this.palmUpTimer - dt * 2.0);
    }
    this.snapshot.palmUpHeld = this.palmUpTimer >= 0.25;

    this.pushVelocitySample(this.snapshot.tipPos, dt);
  }

  public updateFromController(
    source: XRInputSource,
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    dt: number,
  ): void {
    const space = source.gripSpace ?? source.targetRaySpace;
    const pose = frame.getPose(space, refSpace);
    if (!pose) return;

    this.snapshot.tracked = true;
    this.snapshot.isController = true;

    const p = pose.transform.position;
    const q = pose.transform.orientation;
    this.snapshot.tipPos.set(p.x, p.y, p.z);
    this.snapshot.palmPos.set(p.x, p.y, p.z);
    this.snapshot.rayOrigin.set(p.x, p.y, p.z);

    this.scratchQuat.set(q.x, q.y, q.z, q.w);
    this.snapshot.rayDir.set(0, 0, -1).applyQuaternion(this.scratchQuat).normalize();

    const gp = source.gamepad;
    const triggerPressed = Boolean(gp?.buttons[0]?.pressed || gp?.buttons[1]?.pressed);
    const wasPinching = this.snapshot.pinching;
    this.snapshot.pinching = triggerPressed;
    this.snapshot.pinchJustStarted = !wasPinching && triggerPressed;
    this.snapshot.pinchJustEnded = wasPinching && !triggerPressed;

    // Y / B button (index 4 or 5 on Quest Touch Plus) toggles Palm Quick Ring
    const menuBtn = Boolean(gp?.buttons[4]?.pressed || gp?.buttons[5]?.pressed);
    this.snapshot.menuButtonPressed = menuBtn && !this.prevMenuBtn;
    this.prevMenuBtn = menuBtn;
    this.snapshot.palmUpHeld = false;

    this.pushVelocitySample(this.snapshot.tipPos, dt);
  }

  private pushVelocitySample(currentPos: THREE.Vector3, dt: number): void {
    if (!this.hasPrev || dt <= 1e-4) {
      this.prevPos.copy(currentPos);
      this.hasPrev = true;
      this.snapshot.velocity.set(0, 0, 0);
      this.snapshot.speed = 0;
      return;
    }

    this.vC.subVectors(currentPos, this.prevPos).divideScalar(dt);
    this.prevPos.copy(currentPos);

    this.velRing[this.velIndex].copy(this.vC);
    this.velIndex = (this.velIndex + 1) % VELOCITY_WINDOW;
    this.velCount = Math.min(VELOCITY_WINDOW, this.velCount + 1);

    this.snapshot.velocity.set(0, 0, 0);
    for (let i = 0; i < this.velCount; i++) {
      this.snapshot.velocity.add(this.velRing[i]);
    }
    this.snapshot.velocity.divideScalar(Math.max(1, this.velCount));
    this.snapshot.speed = this.snapshot.velocity.length();
  }
}

/**
 * Unified Quest 3 Hand Tracking + Touch Plus Controller input adapter.
 * Includes pinch hysteresis, 5-frame rolling throw velocity smoothing, palm-up menu
 * gesture detection, and controller haptic pulses.
 */
export class XrInputAdapter {
  public readonly left = new SideTracker('left');
  public readonly right = new SideTracker('right');

  private leftSource: XRInputSource | null = null;
  private rightSource: XRInputSource | null = null;
  private controllerRingToggle = false;

  public update(frame: XRFrame, refSpace: XRReferenceSpace, headWorld: THREE.Vector3, dt: number): void {
    this.left.beginFrame();
    this.right.beginFrame();
    this.leftSource = null;
    this.rightSource = null;

    for (const source of frame.session.inputSources) {
      const side: HandSide = source.handedness === 'left' ? 'left' : 'right';
      const tracker = side === 'left' ? this.left : this.right;
      if (side === 'left') this.leftSource = source;
      else this.rightSource = source;

      if (source.hand) {
        tracker.updateFromXrHand(source.hand, frame, refSpace, headWorld, dt);
      } else {
        tracker.updateFromController(source, frame, refSpace, dt);
      }
    }

    if (this.left.snapshot.menuButtonPressed || this.right.snapshot.menuButtonPressed) {
      this.controllerRingToggle = !this.controllerRingToggle;
    }
  }

  public isQuickRingRequested(): boolean {
    if (this.left.snapshot.tracked && !this.left.snapshot.isController) {
      return this.left.snapshot.palmUpHeld;
    }
    return this.controllerRingToggle && this.left.snapshot.tracked;
  }

  public closeControllerRing(): void {
    this.controllerRingToggle = false;
  }

  public pulseHaptics(side: HandSide, intensity = 0.35, durationMs = 45): void {
    const src = side === 'left' ? this.leftSource : this.rightSource;
    const actuator = src?.gamepad?.hapticActuators?.[0] as
      | { pulse?: (value: number, duration: number) => Promise<boolean> }
      | undefined;
    if (actuator && typeof actuator.pulse === 'function') {
      void actuator.pulse(intensity, durationMs);
    }
  }
}
