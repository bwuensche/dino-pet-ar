/**
 * Procedural Anatomical Body-Contact Animation Overlay (`src/render/dino/contactReactionOverlay.ts`).
 *
 * Translates unified `BodyContactSignal` descriptors (from `DinoContactSolver` or direct player touch)
 * into subtle, damped, photosensitive-safe (`<= 1.5 Hz`) post-mixer bone reactions strictly over
 * `*AnimQuat`-restored bones (`head`, `neck`, `tail_01`, `tail_02`, `wing_upper_L/R`) so zero
 * quaternion drift can ever occur across clips (`LEARNINGS.md` §1.1).
 */

import * as THREE from 'three';
import type { BodyContactSignal } from '../../core/domain/dinoBody.ts';
import type { BrainSnapshot, BrainState } from '../../core/brain/types.ts';
import { applyPlayFlourishOverlay, overlayBone } from './playFlourishOverlays.ts';

/** Combined post-mixer flourish & body-contact overlay entry point for `DinoActor`. */
export function applyDinoReactiveOverlays(
  snapshot: BrainSnapshot,
  elapsedSec: number,
  spineBone: THREE.Object3D | null,
  neckBone: THREE.Object3D | null,
  headBone: THREE.Object3D | null,
  tailBone1: THREE.Object3D | null,
  tailBone2: THREE.Object3D | null,
  wingUpperL: THREE.Object3D | null,
  wingUpperR: THREE.Object3D | null,
): void {
  applyPlayFlourishOverlay(
    snapshot.playFlourish,
    elapsedSec,
    spineBone,
    neckBone,
    headBone,
    tailBone1,
    tailBone2,
  );
  applyBodyContactOverlay(
    snapshot.contactReaction,
    snapshot.state,
    headBone,
    neckBone,
    tailBone1,
    tailBone2,
    wingUpperL,
    wingUpperR,
  );
}

/**
 * Applies a subtle, directional, zero-GC anatomical contact reaction onto post-mixer bones.
 * Supports both dino-to-dino contacts and direct player touches (`source: 'player'`).
 */
export function applyBodyContactOverlay(
  contact: Readonly<BodyContactSignal> | null,
  state: BrainState,
  headBone: THREE.Object3D | null,
  neckBone: THREE.Object3D | null,
  tailBone1: THREE.Object3D | null,
  tailBone2: THREE.Object3D | null,
  wingUpperL: THREE.Object3D | null,
  wingUpperR: THREE.Object3D | null,
): void {
  if (!contact || contact.intensity <= 0.02) return;
  if (state === 'SLEEPING' || state === 'SNEEZING' || state === 'EGG_HATCHING') return;

  const w = Math.max(0, Math.min(1, contact.intensity));
  // Positive localDirX = contact is on dino's left (+X); negative = dino's right (-X)
  const side = Math.max(-1, Math.min(1, contact.localDirX));

  switch (contact.kind) {
    case 'nose_boop':
    case 'head_nudge': {
      overlayBone(headBone, -0.14 * w, side * 0.14 * w, -side * 0.06 * w);
      overlayBone(neckBone, -0.07 * w, side * 0.08 * w, 0);
      break;
    }
    case 'tail_bump': {
      const flickDir = side >= 0 ? -1 : 1;
      overlayBone(tailBone1, 0.06 * w, flickDir * 0.24 * w, 0);
      overlayBone(tailBone2, 0.04 * w, flickDir * 0.18 * w, 0);
      overlayBone(headBone, 0, side * 0.18 * w, side * 0.05 * w);
      break;
    }
    case 'wing_brush': {
      const tuck = 0.2 * w;
      if (contact.myZone === 'wing_left' || side > 0) {
        overlayBone(wingUpperL, -tuck * 0.4, 0, tuck * 0.7, 'XYZ');
      } else {
        overlayBone(wingUpperR, -tuck * 0.4, 0, -tuck * 0.7, 'XYZ');
      }
      overlayBone(headBone, 0, side * 0.14 * w, 0);
      break;
    }
    case 'cuddle_press': {
      overlayBone(neckBone, 0.04 * w, side * 0.08 * w, side * 0.08 * w);
      overlayBone(headBone, 0.05 * w, side * 0.12 * w, side * 0.08 * w);
      break;
    }
    case 'overhead_swoop': {
      overlayBone(headBone, -0.18 * w, side * 0.12 * w, 0);
      break;
    }
    case 'flank_brush': {
      overlayBone(neckBone, 0, side * 0.08 * w, -side * 0.08 * w);
      overlayBone(headBone, 0, side * 0.16 * w, -side * 0.04 * w);
      break;
    }
    case 'player_touch': {
      // Affectionate lean INTO player's hand/touch side (gentle so it layers cleanly over pet_purr/grooming!)
      const lean = Math.abs(side) > 0.05 ? side : 0;
      if (contact.myZone === 'wing_left') {
        overlayBone(wingUpperL, 0.08 * w, 0, -0.1 * w, 'XYZ');
      } else if (contact.myZone === 'wing_right') {
        overlayBone(wingUpperR, 0.08 * w, 0, 0.1 * w, 'XYZ');
      }
      overlayBone(neckBone, 0.03 * w, lean * 0.08 * w, lean * 0.06 * w);
      overlayBone(headBone, -0.04 * w, lean * 0.12 * w, lean * 0.08 * w);
      break;
    }
  }
}
