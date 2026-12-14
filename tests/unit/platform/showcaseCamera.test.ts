import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getWearableShowcaseHatExtraM } from '../../../src/core/domain/wearables.ts';
import {
  computeShowcaseCameraFrame,
  getSpeciesShowcaseExtents,
  isShowcasePortraitStacked,
  type ShowcaseStageRect,
} from '../../../src/core/hud/showcaseCamera.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../../../src/core/domain/species.ts';

function projectPointToCssPixels(
  camera: THREE.PerspectiveCamera,
  worldPoint: THREE.Vector3,
  viewportW: number,
  viewportH: number,
): { x: number; y: number; ndcZ: number } {
  const projected = worldPoint.clone().project(camera);
  return {
    x: (projected.x * 0.5 + 0.5) * viewportW,
    y: (0.5 - projected.y * 0.5) * viewportH,
    ndcZ: projected.z,
  };
}

function collectStageClipViolations(
  viewportW: number,
  viewportH: number,
  stageRect: ShowcaseStageRect,
  speciesId: SpeciesId,
  petScale: number,
  equippedHat: string | null = null,
): string[] {
  const isPortrait = isShowcasePortraitStacked(viewportW, viewportH);
  const hatExtra = getWearableShowcaseHatExtraM(equippedHat);
  const frame = computeShowcaseCameraFrame({
    viewportW,
    viewportH,
    isPortraitStacked: isPortrait,
    speciesId,
    petScale,
    floorY: 0,
    stageRect,
    hatExtraHeightM: hatExtra,
  });

  const camera = new THREE.PerspectiveCamera(frame.fovDeg, viewportW / viewportH, 0.05, 30);
  camera.setViewOffset(
    frame.viewOffset.fullWidth,
    frame.viewOffset.fullHeight,
    frame.viewOffset.offsetX,
    frame.viewOffset.offsetY,
    frame.viewOffset.width,
    frame.viewOffset.height,
  );
  camera.position.set(frame.camX, frame.camY, frame.camZ);
  camera.lookAt(frame.targetX, frame.targetY, frame.targetZ);
  camera.updateMatrixWorld(true);

  const ext = getSpeciesShowcaseExtents(speciesId);
  const halfW = 0.5 * ext.width * petScale;
  const halfD = 0.5 * ext.depth * petScale;
  const minY = 0;
  const maxY = (ext.height + ext.emoteTopMargin + hatExtra) * petScale;

  const violations: string[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [minY, maxY]) {
      for (const sz of [-1, 1]) {
        const pt = new THREE.Vector3(sx * halfW, sy, sz * halfD);
        const px = projectPointToCssPixels(camera, pt, viewportW, viewportH);
        const tag = `${speciesId}@${viewportW}x${viewportH}(scale=${petScale.toFixed(2)},hat=${equippedHat ?? 'none'})`;
        if (px.ndcZ <= -1 || px.ndcZ >= 1) {
          violations.push(`${tag}: z=${px.ndcZ.toFixed(3)} out of clip depth`);
        }
        if (px.x < stageRect.left || px.x > stageRect.left + stageRect.width) {
          violations.push(
            `${tag}: x=${px.x.toFixed(1)} outside [${stageRect.left}, ${stageRect.left + stageRect.width}]`,
          );
        }
        if (px.y < stageRect.top || px.y > stageRect.top + stageRect.height) {
          violations.push(
            `${tag}: y=${px.y.toFixed(1)} outside [${stageRect.top}, ${stageRect.top + stageRect.height}]`,
          );
        }
      }
    }
  }
  return violations;
}

describe('showcaseCamera', () => {
  it('classifies tablet, phone, and desktop orientations accurately', () => {
    // Vertical tablets (standard & large) + phones use stacked portrait layout
    expect(isShowcasePortraitStacked(768, 1024)).toBe(true); // iPad vertical
    expect(isShowcasePortraitStacked(800, 1280)).toBe(true); // Android tablet vertical
    expect(isShowcasePortraitStacked(820, 1180)).toBe(true); // iPad Air vertical
    expect(isShowcasePortraitStacked(900, 1280)).toBe(true); // Large Android tablet vertical
    expect(isShowcasePortraitStacked(1024, 1366)).toBe(true); // iPad Pro 12.9" vertical
    expect(isShowcasePortraitStacked(390, 844)).toBe(true); // iPhone vertical

    // Horizontal tablets, desktops, and landscape phones use side-by-side layout
    expect(isShowcasePortraitStacked(1024, 768)).toBe(false); // iPad horizontal
    expect(isShowcasePortraitStacked(1280, 800)).toBe(false); // Android tablet horizontal
    expect(isShowcasePortraitStacked(1440, 900)).toBe(false); // Desktop
    expect(isShowcasePortraitStacked(844, 390)).toBe(false); // iPhone horizontal (compact max-height: 460px)
  });

  it('keeps all 4 species 100% visible inside the open upper stage across vertical tablet & phone sizes', () => {
    const portraitViewports: Array<{ name: string; w: number; h: number; stage: ShowcaseStageRect }> = [
      {
        name: 'iPad vertical 768x1024',
        w: 768,
        h: 1024,
        stage: { left: 0, top: 0, width: 768, height: 430 },
      },
      {
        name: 'Android tablet vertical 800x1280',
        w: 800,
        h: 1280,
        stage: { left: 0, top: 0, width: 800, height: 640 },
      },
      {
        name: 'Compact tablet vertical 600x960',
        w: 600,
        h: 960,
        stage: { left: 0, top: 0, width: 600, height: 400 },
      },
      {
        name: 'Large tablet vertical 900x1280',
        w: 900,
        h: 1280,
        stage: { left: 0, top: 0, width: 900, height: 680 },
      },
      {
        name: 'iPad Pro vertical 1024x1366',
        w: 1024,
        h: 1366,
        stage: { left: 0, top: 0, width: 1024, height: 750 },
      },
      {
        name: 'iPhone vertical 390x844',
        w: 390,
        h: 844,
        stage: { left: 0, top: 0, width: 390, height: 320 },
      },
    ];

    const violations: string[] = [];
    for (const vp of portraitViewports) {
      for (const sid of ALL_SPECIES_IDS) {
        const cfg = getSpeciesConfig(sid);
        violations.push(
          ...collectStageClipViolations(vp.w, vp.h, vp.stage, sid, cfg.scaleByBondLevel[1], null),
        );
        violations.push(
          ...collectStageClipViolations(vp.w, vp.h, vp.stage, sid, cfg.scaleByBondLevel[8], 'wizard_hat'),
        );
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps all 4 species 100% visible inside the left hero stage in horizontal tablet & desktop layouts', () => {
    const landscapeViewports: Array<{ name: string; w: number; h: number; stage: ShowcaseStageRect }> = [
      {
        name: 'iPad horizontal 1024x768',
        w: 1024,
        h: 768,
        stage: { left: 22, top: 20, width: 528, height: 728 },
      },
      {
        name: 'Android tablet horizontal 1280x800',
        w: 1280,
        h: 800,
        stage: { left: 22, top: 20, width: 784, height: 760 },
      },
      { name: 'Desktop 1440x900', w: 1440, h: 900, stage: { left: 22, top: 20, width: 944, height: 860 } },
      {
        name: 'iPhone horizontal 844x390',
        w: 844,
        h: 390,
        stage: { left: 12, top: 10, width: 430, height: 370 },
      },
    ];

    const violations: string[] = [];
    for (const vp of landscapeViewports) {
      for (const sid of ALL_SPECIES_IDS) {
        const cfg = getSpeciesConfig(sid);
        violations.push(
          ...collectStageClipViolations(vp.w, vp.h, vp.stage, sid, cfg.scaleByBondLevel[3], null),
        );
        violations.push(
          ...collectStageClipViolations(vp.w, vp.h, vp.stage, sid, cfg.scaleByBondLevel[8], 'wizard_hat'),
        );
      }
    }
    expect(violations).toEqual([]);
  });

  it('centers OrbitControls target on the dinosaur body (above floor) so orbit spinning pivots smoothly', () => {
    const frame = computeShowcaseCameraFrame({
      viewportW: 768,
      viewportH: 1024,
      isPortraitStacked: true,
      speciesId: 'trike_baby',
      petScale: 1.0,
      floorY: 0,
      stageRect: { left: 0, top: 0, width: 768, height: 430 },
    });

    expect(frame.targetX).toBe(0);
    expect(frame.targetY).toBeGreaterThan(0.12);
    expect(frame.targetZ).toBe(0);
    // Positive vertical lens-shift pushes the dinosaur upward into the top stage window
    expect(frame.viewOffset.offsetY).toBeGreaterThan(200);
  });
});
