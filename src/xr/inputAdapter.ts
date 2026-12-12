import * as THREE from 'three';

export type HandSide = 'left' | 'right';

export interface HandSnapshot {
  side: HandSide;
  tracked: boolean;
  isController: boolean;
  tipPos: THREE.Vector3;
  palmPos: THREE.Vector3;
  /** World-space perch landing point cleanly on top of the player's upturned palm/controller. */
  perchPos: THREE.Vector3;
  palmNormal: THREE.Vector3;
  rayOrigin: THREE.Vector3;
  rayDir: THREE.Vector3;
  pinching: boolean;
  pinchJustStarted: boolean;
  pinchJustEnded: boolean;
  velocity: THREE.Vector3;
  speed: number;
  palmUpHeld: boolean;
  /** True when the player holds an open, relatively flat & steady hand up to invite a flying dino to land! */
  perchOfferHeld: boolean;
  /** True when the player holds an open vertical "shield palm" out to invite Baby Triceratops Play-Spar! */
  sparOfferHeld: boolean;
  /** One-frame impulse when an open palm sweeps briskly upward to conjure a Thermal Updraft! */
  updraftJustSwiped: boolean;
  menuButtonPressed: boolean;
}

const PINCH_START_DIST = 0.025; // Per docs/LEARNINGS.md hysteresis guardrail (adult baseline)
const PINCH_END_DIST = 0.04;
const ADULT_TIP_RADIUS_SUM = 0.018;
const VELOCITY_WINDOW = 5;

class SideTracker {
  public readonly snapshot: HandSnapshot;
  private readonly prevPos = new THREE.Vector3();
  private hasPrev = false;
  private smoothedFingerRadiusSum = ADULT_TIP_RADIUS_SUM;
  private readonly velRing: THREE.Vector3[] = [];
  private velIndex = 0;
  private velCount = 0;
  private palmUpTimer = 0;
  private perchOfferTimer = 0;
  private sparOfferTimer = 0;
  private updraftCooldown = 0;
  private prevMenuBtn = false;
  private prevThumbstickBtn = false;
  public controllerClapJustPressed = false;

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
      perchPos: new THREE.Vector3(),
      palmNormal: new THREE.Vector3(0, 1, 0),
      rayOrigin: new THREE.Vector3(),
      rayDir: new THREE.Vector3(0, 0, -1),
      pinching: false,
      pinchJustStarted: false,
      pinchJustEnded: false,
      velocity: new THREE.Vector3(),
      speed: 0,
      palmUpHeld: false,
      perchOfferHeld: false,
      sparOfferHeld: false,
      updraftJustSwiped: false,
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
    this.snapshot.updraftJustSwiped = false;
    this.snapshot.menuButtonPressed = false;
    this.controllerClapJustPressed = false;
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

    const ip = idxPose.transform.position;
    const tp = thumbPose.transform.position;
    const wp = wristPose.transform.position;
    if (
      !Number.isFinite(ip.x) ||
      !Number.isFinite(ip.y) ||
      !Number.isFinite(ip.z) ||
      !Number.isFinite(tp.x) ||
      !Number.isFinite(tp.y) ||
      !Number.isFinite(tp.z) ||
      !Number.isFinite(wp.x) ||
      !Number.isFinite(wp.y) ||
      !Number.isFinite(wp.z)
    ) {
      return;
    }

    this.snapshot.tracked = true;
    this.snapshot.isController = false;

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

    // Child-aware pinch hysteresis calibrated gently by XRJointPose.radius (ages 3-6 small fingers -> adult hands)
    const idxRadius =
      typeof idxPose.radius === 'number' && Number.isFinite(idxPose.radius) ? idxPose.radius : 0;
    const thumbRadius =
      typeof thumbPose.radius === 'number' && Number.isFinite(thumbPose.radius) ? thumbPose.radius : 0;
    if (idxRadius > 0.003 && thumbRadius > 0.003) {
      const rawSum = Math.max(0.01, Math.min(0.026, idxRadius + thumbRadius));
      this.smoothedFingerRadiusSum += (rawSum - this.smoothedFingerRadiusSum) * Math.min(1, dt * 4.0);
    }
    const radiusScale = Math.max(0.76, Math.min(1.12, this.smoothedFingerRadiusSum / ADULT_TIP_RADIUS_SUM));
    const pinchStartDist = PINCH_START_DIST * radiusScale;
    const pinchEndDist = Math.max(pinchStartDist + 0.012, PINCH_END_DIST * radiusScale);

    const pinchDist = Math.hypot(ip.x - tp.x, ip.y - tp.y, ip.z - tp.z);
    const wasPinching = this.snapshot.pinching;
    if (!wasPinching && pinchDist < pinchStartDist) {
      this.snapshot.pinching = true;
      this.snapshot.pinchJustStarted = true;
    } else if (wasPinching && pinchDist > pinchEndDist) {
      this.snapshot.pinching = false;
      this.snapshot.pinchJustEnded = true;
    }

    // Palm-up detection (palm normal facing user's headset eyes) + Falconry flat-hand perch offer!
    let isPalmUp = false;
    let isFlatPerchPose = false;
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
      this.snapshot.palmNormal.copy(this.vNormal);
      this.vToHead.subVectors(headWorld, this.snapshot.palmPos).normalize();
      if (this.vNormal.dot(this.vToHead) > 0.62 && this.vNormal.y > 0.35) {
        isPalmUp = true;
      }
      // Open hand held flat/palm-up and not pinching invites landing!
      // On left hand, keep palm-up facing headset dedicated to Quick Ring; holding left palm outward/flat enables Two-Hand Shuttle!
      const leftMenuConflict = this.snapshot.side === 'left' && isPalmUp;
      if (!this.snapshot.pinching && !leftMenuConflict && this.vNormal.y > 0.55) {
        isFlatPerchPose = true;
      }
    }

    if (isPalmUp) {
      this.palmUpTimer = Math.min(0.6, this.palmUpTimer + dt);
    } else {
      this.palmUpTimer = Math.max(0, this.palmUpTimer - dt * 2.0);
    }
    this.snapshot.palmUpHeld = this.palmUpTimer >= 0.25;

    this.pushVelocitySample(this.snapshot.tipPos, dt);

    if (this.updraftCooldown > 0) this.updraftCooldown = Math.max(0, this.updraftCooldown - dt);
    // Open palm sweeping briskly upward conjures a rising Thermal Updraft!
    if (
      !this.snapshot.pinching &&
      this.snapshot.palmNormal.y > 0.35 &&
      this.snapshot.velocity.y > 0.85 &&
      this.updraftCooldown <= 0
    ) {
      this.snapshot.updraftJustSwiped = true;
      this.updraftCooldown = 1.8;
    }

    // Perch spot sits neatly ~2.2cm above the open palm center so talons rest right on your hand
    this.snapshot.perchPos.set(
      this.snapshot.palmPos.x,
      this.snapshot.palmPos.y + 0.022,
      this.snapshot.palmPos.z,
    );

    const steadyEnough = this.snapshot.perchOfferHeld
      ? this.snapshot.speed < 0.95
      : this.snapshot.speed < 0.38;
    if (isFlatPerchPose && steadyEnough) {
      this.perchOfferTimer = Math.min(0.8, this.perchOfferTimer + dt);
    } else {
      this.perchOfferTimer = Math.max(0, this.perchOfferTimer - dt * 2.4);
    }
    this.snapshot.perchOfferHeld = this.perchOfferTimer >= 0.3;

    // Open vertical "shield palm" (palm normal mostly horizontal, not pinching, below headset) invites Triceratops Play-Spar!
    const isVerticalShieldPose =
      !this.snapshot.pinching &&
      !isPalmUp &&
      Math.abs(this.snapshot.palmNormal.y) < 0.48 &&
      this.snapshot.palmPos.y < headWorld.y - 0.12 &&
      this.snapshot.speed < 0.45;
    if (isVerticalShieldPose) {
      this.sparOfferTimer = Math.min(0.8, this.sparOfferTimer + dt);
    } else {
      this.sparOfferTimer = Math.max(0, this.sparOfferTimer - dt * 2.4);
    }
    this.snapshot.sparOfferHeld = this.sparOfferTimer >= 0.28;
  }

  public updateFromController(
    source: XRInputSource,
    frame: XRFrame,
    refSpace: XRReferenceSpace,
    headWorld: THREE.Vector3,
    dt: number,
  ): void {
    const space = source.gripSpace ?? source.targetRaySpace;
    const pose = frame.getPose(space, refSpace);
    if (!pose) return;

    const p = pose.transform.position;
    const q = pose.transform.orientation;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return;

    this.snapshot.tracked = true;
    this.snapshot.isController = true;

    this.snapshot.tipPos.set(p.x, p.y, p.z);
    this.snapshot.palmPos.set(p.x, p.y, p.z);
    this.snapshot.perchPos.set(p.x, p.y + 0.045, p.z);
    this.snapshot.rayOrigin.set(p.x, p.y, p.z);

    this.scratchQuat.set(q.x, q.y, q.z, q.w);
    this.snapshot.rayDir.set(0, 0, -1).applyQuaternion(this.scratchQuat).normalize();
    this.snapshot.palmNormal.set(0, 1, 0).applyQuaternion(this.scratchQuat).normalize();

    const gp = source.gamepad;
    const triggerPressed = Boolean(gp?.buttons[0]?.pressed || gp?.buttons[1]?.pressed);
    const gripPressed = Boolean(gp?.buttons[1]?.pressed);
    const wasPinching = this.snapshot.pinching;
    this.snapshot.pinching = triggerPressed;
    this.snapshot.pinchJustStarted = !wasPinching && triggerPressed;
    this.snapshot.pinchJustEnded = wasPinching && !triggerPressed;

    // Y / B button (index 5 on Quest Touch Plus, fallback to 4 on 5-button controllers) toggles Quick Ring
    const hasSecondaryFaceBtn = Boolean(gp && gp.buttons.length > 5);
    const menuBtn = hasSecondaryFaceBtn ? Boolean(gp?.buttons[5]?.pressed) : Boolean(gp?.buttons[4]?.pressed);
    this.snapshot.menuButtonPressed = menuBtn && !this.prevMenuBtn;
    this.prevMenuBtn = menuBtn;
    this.snapshot.palmUpHeld = false;

    // Thumbstick press (index 3) triggers Clap Recall / Playdate Gather without banging plastic controllers!
    const thumbBtn = Boolean(gp?.buttons[3]?.pressed);
    this.controllerClapJustPressed = thumbBtn && !this.prevThumbstickBtn;
    this.prevThumbstickBtn = thumbBtn;

    this.pushVelocitySample(this.snapshot.tipPos, dt);

    // Brisk upward controller flick conjures a rising Thermal Updraft (controller parity for ages 7–11!)
    if (this.updraftCooldown > 0) this.updraftCooldown = Math.max(0, this.updraftCooldown - dt);
    if (!triggerPressed && this.snapshot.velocity.y > 0.95 && this.updraftCooldown <= 0) {
      this.snapshot.updraftJustSwiped = true;
      this.updraftCooldown = 1.8;
    }

    // Touch Plus controller perch offer: hold controller upright & steady (supports both hands & Two-Hand Shuttle!)
    const controllerUpright =
      !triggerPressed && !gripPressed && this.snapshot.palmNormal.y > 0.72 && this.snapshot.speed < 0.35;
    if (controllerUpright) {
      this.perchOfferTimer = Math.min(0.8, this.perchOfferTimer + dt);
    } else {
      this.perchOfferTimer = Math.max(0, this.perchOfferTimer - dt * 2.2);
    }
    this.snapshot.perchOfferHeld = this.perchOfferTimer >= 0.45;

    // Touch Plus Triceratops Play-Spar parity: hold X / A (buttons[4]) OR hold controller steady forward below head!
    const primaryFaceHeld = hasSecondaryFaceBtn && Boolean(gp?.buttons[4]?.pressed);
    const shieldHold =
      !triggerPressed &&
      !gripPressed &&
      Math.abs(this.snapshot.palmNormal.y) < 0.5 &&
      this.snapshot.palmPos.y < headWorld.y - 0.12 &&
      this.snapshot.speed < 0.4;
    if (primaryFaceHeld || shieldHold) {
      this.sparOfferTimer = Math.min(0.8, this.sparOfferTimer + dt);
    } else {
      this.sparOfferTimer = Math.max(0, this.sparOfferTimer - dt * 2.4);
    }
    this.snapshot.sparOfferHeld = primaryFaceHeld || this.sparOfferTimer >= 0.32;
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
  /** One-frame impulse when the player claps both bare hands together (zero mic permissions!). */
  public clapJustDetected = false;

  private leftSource: XRInputSource | null = null;
  private rightSource: XRInputSource | null = null;
  private controllerRingToggle = false;
  private prevPalmDist = -1;
  private clapCooldown = 0;

  public update(frame: XRFrame, refSpace: XRReferenceSpace, headWorld: THREE.Vector3, dt: number): void {
    this.left.beginFrame();
    this.right.beginFrame();
    this.leftSource = null;
    this.rightSource = null;
    this.clapJustDetected = false;
    if (this.clapCooldown > 0) this.clapCooldown = Math.max(0, this.clapCooldown - dt);

    for (const source of frame.session.inputSources) {
      const side: HandSide = source.handedness === 'left' ? 'left' : 'right';
      const tracker = side === 'left' ? this.left : this.right;
      if (side === 'left') this.leftSource = source;
      else this.rightSource = source;

      if (source.hand) {
        tracker.updateFromXrHand(source.hand, frame, refSpace, headWorld, dt);
      } else {
        tracker.updateFromController(source, frame, refSpace, headWorld, dt);
      }
    }

    // Touch Plus thumbstick-click triggers Clap Recall / Playdate Gather cleanly without banging controllers
    if (
      (this.left.controllerClapJustPressed || this.right.controllerClapJustPressed) &&
      this.clapCooldown <= 0
    ) {
      this.clapJustDetected = true;
      this.clapCooldown = 1.0;
    }

    // Two-hand bare-palm clap detector (closing speed > 0.85 m/s into < 8.5cm separation)
    if (this.left.snapshot.tracked && this.right.snapshot.tracked) {
      const palmDist = this.left.snapshot.palmPos.distanceTo(this.right.snapshot.palmPos);
      if (this.prevPalmDist > 0 && dt > 1e-4) {
        const closingSpeed = (this.prevPalmDist - palmDist) / dt;
        if (
          closingSpeed > 0.85 &&
          palmDist < 0.088 &&
          !this.left.snapshot.pinching &&
          !this.right.snapshot.pinching &&
          this.clapCooldown <= 0
        ) {
          this.clapJustDetected = true;
          this.clapCooldown = 1.0;
        }
      }
      this.prevPalmDist = palmDist;
    } else {
      this.prevPalmDist = -1;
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
    const gamepad = src?.gamepad as
      | (Gamepad & {
          hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> }>;
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: { duration: number; strongMagnitude: number; weakMagnitude: number },
            ) => Promise<string>;
          };
        })
      | undefined;
    const actuator = gamepad?.hapticActuators?.[0];
    if (actuator && typeof actuator.pulse === 'function') {
      void actuator.pulse(intensity, durationMs);
      return;
    }
    if (gamepad?.vibrationActuator && typeof gamepad.vibrationActuator.playEffect === 'function') {
      void gamepad.vibrationActuator.playEffect('dual-rumble', {
        duration: durationMs,
        strongMagnitude: intensity,
        weakMagnitude: intensity * 0.7,
      });
    }
  }
}
