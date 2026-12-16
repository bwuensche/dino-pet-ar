/**
 * Zero-GC Post-Mixer Procedural Bone Overlays for Situational Play Flourishes.
 *
 * Applies expressive secondary acting (kitten butt-wiggle, fetch heel-skid brace,
 * firefly snout-stare, giant-bubble surprise giggle, Brachio cheek-puff inhale,
 * couch-hop launch coil, bowling follow-through crane, and curious floor sniff-walk)
 * strictly AFTER `mixer.update(dt)`.
 *
 * All rhythmic oscillations are strictly capped <= 1.45 Hz (<= 9.1 rad/s) per Kids XR
 * photosensitive comfort guardrails.
 */

import * as THREE from 'three';
import type { PlayFlourishKind } from '../../core/brain/types.ts';

const SCRATCH_EULER = new THREE.Euler(0, 0, 0, 'YXZ');
const SCRATCH_QUAT = new THREE.Quaternion();

export function overlayBone(
  bone: THREE.Object3D | null,
  rx: number,
  ry: number,
  rz: number,
  order: THREE.EulerOrder = 'YXZ',
): void {
  if (!bone || (rx === 0 && ry === 0 && rz === 0)) return;
  SCRATCH_EULER.set(rx, ry, rz, order);
  SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
  bone.quaternion.multiply(SCRATCH_QUAT);
  bone.quaternion.normalize();
}

export function applyPlayFlourishOverlay(
  flourish: PlayFlourishKind,
  elapsedSec: number,
  spineBone: THREE.Object3D | null,
  neckBone: THREE.Object3D | null,
  headBone: THREE.Object3D | null,
  tailBone1: THREE.Object3D | null,
  tailBone2: THREE.Object3D | null,
): void {
  switch (flourish) {
    case 'none':
      return;
    case 'butt_wiggle': {
      // 8.6 rad/s = 1.37 Hz (<= 1.45 Hz safe) kitten pounce coil!
      const wig = Math.sin(elapsedSec * 8.6);
      overlayBone(spineBone, 0.08, wig * 0.14, wig * 0.18, 'YXZ');
      overlayBone(tailBone1, 0.1, -wig * 0.28, 0, 'YXZ');
      overlayBone(tailBone2, 0.06, -wig * 0.24, 0, 'YXZ');
      return;
    }
    case 'skid_brake':
      overlayBone(spineBone, -0.16, 0, 0, 'XYZ');
      overlayBone(tailBone1, 0.12, Math.sin(elapsedSec * 8.4) * 0.22, 0, 'YXZ');
      return;
    case 'nose_stare':
      overlayBone(headBone, 0.14, 0, Math.sin(elapsedSec * 3.1) * 0.08, 'YXZ');
      return;
    case 'bubble_surprise': {
      // Comical "popped right on my nose!" quick surprised head-wiggle (1.15 Hz)
      const wobble = Math.sin(elapsedSec * 7.2);
      overlayBone(headBone, -0.12, wobble * 0.16, wobble * 0.14, 'YXZ');
      overlayBone(tailBone1, 0.08, -wobble * 0.18, 0, 'YXZ');
      return;
    }
    case 'bubble_puff_inhale':
      // Gentle skyward inhale lean right before Brachio puffs 3 giant bubbles!
      overlayBone(neckBone, -0.12, 0, 0, 'XYZ');
      overlayBone(headBone, -0.14, 0, 0, 'XYZ');
      return;
    case 'hop_coil': {
      // Crouched launch anticipation + excited 1.30 Hz tail wiggle before springing onto sofa/table!
      const coilWag = Math.sin(elapsedSec * 8.2);
      overlayBone(spineBone, 0.1, coilWag * 0.08, coilWag * 0.1, 'YXZ');
      overlayBone(tailBone1, 0.12, -coilWag * 0.26, 0, 'YXZ');
      overlayBone(tailBone2, 0.06, -coilWag * 0.2, 0, 'YXZ');
      return;
    }
    case 'bowl_watch':
      // Eager forward neck crane watching the rolling Prehistoric Melon head for the pins!
      overlayBone(spineBone, 0.08, 0, 0, 'XYZ');
      overlayBone(neckBone, 0.1, 0, Math.sin(elapsedSec * 4.2) * 0.05, 'YXZ');
      return;
    case 'sniff_explore': {
      // Unhurried nose-down floor-sniffing stroll (0.99 Hz bob + gentle curious tail sway)
      const sniffBob = Math.sin(elapsedSec * 6.2);
      overlayBone(spineBone, 0.07, 0, 0, 'XYZ');
      overlayBone(neckBone, 0.14 + sniffBob * 0.05, Math.sin(elapsedSec * 2.4) * 0.1, 0, 'YXZ');
      overlayBone(headBone, 0.1 + sniffBob * 0.06, 0, Math.sin(elapsedSec * 2.4) * 0.06, 'YXZ');
      overlayBone(tailBone1, 0.04, Math.sin(elapsedSec * 3.2) * 0.12, 0, 'YXZ');
      return;
    }
  }
}
