import { getSpeciesConfig, type SpeciesId } from './species.ts';

export interface ShowcaseStageRect {
  /** Open 3D stage bounds in CSS pixels inside the full viewport. */
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ShowcaseCameraInput {
  viewportW: number;
  viewportH: number;
  /** True when the entry overlay uses the vertical stacked layout (3D stage on top, launch sheet below). */
  isPortraitStacked: boolean;
  speciesId: SpeciesId;
  /** Current pet scale from getPetScale(profile) (typically 0.80 .. 1.196). */
  petScale: number;
  /** Floor Y where the showcase dino stands (usually nestPos.y = 0). */
  floorY: number;
  /** Optional measured open stage rect (e.g. `.menu-stage-hud.getBoundingClientRect()`). */
  stageRect?: ShowcaseStageRect | null;
  /** Optional extra top clearance for tall equipped hats (meters at scale 1.0). */
  hatExtraHeightM?: number;
}

export interface ShowcaseViewOffset {
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export interface ShowcaseCameraFrame {
  fovDeg: number;
  /** Camera position in world meters. */
  camX: number;
  camY: number;
  camZ: number;
  /** OrbitControls target in world meters (centered on the dinosaur body). */
  targetX: number;
  targetY: number;
  targetZ: number;
  /**
   * Lens-shift offsets for `PerspectiveCamera.setViewOffset(...)`.
   * Centers the dinosaur cleanly inside the unobstructed stage region while keeping
   * OrbitControls pivoting naturally around the dinosaur itself.
   */
  viewOffset: ShowcaseViewOffset;
  /** Recommended cozy nest offset beside the showcase dino. */
  nestOffsetX: number;
  nestOffsetZ: number;
}

export interface SpeciesShowcaseExtents {
  /** Standing height at scale 1.0 (meters). */
  height: number;
  /** Extra top headroom for idle/greet emotes at scale 1.0 (meters). */
  emoteTopMargin: number;
  /** Full horizontal silhouette width at scale 1.0 (meters, including outstretched wings). */
  width: number;
  /** Front-to-back depth at scale 1.0 (meters). */
  depth: number;
}

const SPECIES_SHOWCASE_EXTENTS: Record<SpeciesId, SpeciesShowcaseExtents> = {
  rex_baby: {
    height: 0.42,
    emoteTopMargin: 0.05,
    width: 0.36,
    depth: 0.38,
  },
  ptero_mini: {
    height: 0.33,
    emoteTopMargin: 0.11,
    width: 0.72,
    depth: 0.34,
  },
  trike_baby: {
    height: 0.35,
    emoteTopMargin: 0.045,
    width: 0.38,
    depth: 0.42,
  },
  brachio_baby: {
    height: 0.47,
    emoteTopMargin: 0.055,
    width: 0.36,
    depth: 0.4,
  },
};

const SHOWCASE_FOV_DEG = 50;
const SHOWCASE_ELEV_RAD = (13.5 * Math.PI) / 180;
const SHOWCASE_AZIM_LANDSCAPE_RAD = (-4 * Math.PI) / 180;
const SHOWCASE_AZIM_PORTRAIT_RAD = 0;

/**
 * Matches the CSS portrait-stacked start screen media query:
 * `@media (max-width: 859px), (orientation: portrait) and (max-width: 1100px)`
 * with the `@media (max-height: 460px)` compact landscape override.
 */
export function isShowcasePortraitStacked(viewportW: number, viewportH: number): boolean {
  if (viewportH <= 460) return false;
  return viewportW <= 859 || (viewportH >= viewportW && viewportW <= 1100);
}

/**
 * Extra vertical headroom (in meters at scale 1.0) for equipped hats on the showcase stage.
 */
export function getShowcaseHatExtraHeightM(equippedHat: string | null | undefined): number {
  switch (equippedHat) {
    case 'wizard_hat':
      return 0.13;
    case 'santa_hat':
      return 0.11;
    case 'explorer_hat':
      return 0.07;
    case 'crown':
      return 0.05;
    default:
      return 0;
  }
}

export function getSpeciesShowcaseExtents(speciesId: SpeciesId): SpeciesShowcaseExtents {
  return SPECIES_SHOWCASE_EXTENTS[speciesId] ?? SPECIES_SHOWCASE_EXTENTS.rex_baby;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes exact, zero-overlap perspective camera placement & lens-shift (`setViewOffset`)
 * so the active 3D dinosaur is 100% visible head-to-toe and wingtip-to-wingtip inside the
 * unobstructed stage area on vertical tablets, phones, horizontal tablets, and desktops.
 */
export function computeShowcaseCameraFrame(input: ShowcaseCameraInput): ShowcaseCameraFrame {
  const vw = Math.max(240, Number.isFinite(input.viewportW) ? input.viewportW : 1024);
  const vh = Math.max(240, Number.isFinite(input.viewportH) ? input.viewportH : 768);
  const scale = clamp(Number.isFinite(input.petScale) ? input.petScale : 1, 0.65, 1.45);
  const floorY = Number.isFinite(input.floorY) ? input.floorY : 0;
  const hatExtra = clamp(Number.isFinite(input.hatExtraHeightM) ? (input.hatExtraHeightM ?? 0) : 0, 0, 0.25);

  const cfg = getSpeciesConfig(input.speciesId);
  const ext = getSpeciesShowcaseExtents(cfg.id);

  // Resolve the open stage rectangle (prefer measured `.menu-stage-hud` bounds when valid).
  let stageLeft: number;
  let stageTop: number;
  let stageWidth: number;
  let stageHeight: number;
  const rect = input.stageRect;
  if (
    rect &&
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width >= 100 &&
    rect.height >= 100
  ) {
    stageLeft = clamp(rect.left, 0, vw - 100);
    stageTop = clamp(rect.top, 0, vh - 100);
    stageWidth = clamp(rect.width, 100, vw - stageLeft);
    stageHeight = clamp(rect.height, 100, vh - stageTop);
  } else if (input.isPortraitStacked) {
    stageLeft = 0;
    stageTop = 0;
    stageWidth = vw;
    stageHeight = vh * 0.42;
  } else {
    const deckW = Math.min(432, vw * 0.43);
    stageLeft = 22;
    stageTop = 20;
    stageWidth = Math.max(200, vw - deckW - 64);
    stageHeight = Math.max(200, vh - 40);
  }

  // Reserve comfortable inner breathing room for overlays inside the stage window.
  let padLeft: number;
  let padRight: number;
  let padTop: number;
  let padBottom: number;
  if (input.isPortraitStacked) {
    padLeft = Math.max(16, stageWidth * 0.055);
    padRight = Math.max(16, stageWidth * 0.055);
    padTop = Math.max(12, stageHeight * 0.045);
    padBottom = Math.max(14, stageHeight * 0.06);
  } else {
    // In landscape side-by-side mode, keep clear of the top brand badge and bottom spotlight card.
    padLeft = Math.max(16, stageWidth * 0.04);
    padRight = Math.max(16, stageWidth * 0.04);
    padTop = vh <= 460 ? 14 : Math.min(82, stageHeight * 0.115);
    padBottom = vh <= 460 ? 18 : Math.min(134, stageHeight * 0.185);
  }

  const safeLeft = stageLeft + padLeft;
  const safeRight = Math.max(safeLeft + 96, stageLeft + stageWidth - padRight);
  const safeTop = stageTop + padTop;
  const safeBottom = Math.max(safeTop + 96, stageTop + stageHeight - padBottom);

  const safeW = safeRight - safeLeft;
  const safeH = safeBottom - safeTop;
  const safeCx = 0.5 * (safeLeft + safeRight);
  const safeCy = 0.5 * (safeTop + safeBottom);

  // World-space bounding box of the dinosaur centered at (0, targetY, 0).
  const minY = floorY - 0.015;
  const maxY = floorY + (ext.height + ext.emoteTopMargin + hatExtra) * scale;
  const targetY = 0.5 * (minY + maxY);
  const halfH = 0.5 * (maxY - minY);
  const halfW = 0.5 * ext.width * scale;
  const halfD = 0.5 * ext.depth * scale;

  const tanHalfV = Math.tan(((SHOWCASE_FOV_DEG * Math.PI) / 180) * 0.5);
  const cosElev = Math.cos(SHOWCASE_ELEV_RAD);
  const sinElev = Math.sin(SHOWCASE_ELEV_RAD);

  // Project bounding-box half extents onto camera up/right/forward axes so no corner clips.
  const yProj = halfH * cosElev + halfD * sinElev;
  const azimRad = input.isPortraitStacked ? SHOWCASE_AZIM_PORTRAIT_RAD : SHOWCASE_AZIM_LANDSCAPE_RAD;
  const absSinAzim = Math.abs(Math.sin(azimRad));
  const cosAzim = Math.cos(azimRad);
  const xProj = halfW * cosAzim + halfD * absSinAzim;
  const nearShift = halfD * cosElev + halfH * sinElev;

  // Note: horizontal world half-span of the safe box at depth z is `z * tanHalfV * aspect * (safeW / vw) = z * tanHalfV * (safeW / vh)`.
  const fracH = safeH / vh;
  const fracWAsHeight = safeW / vh;

  const distVert = yProj / (tanHalfV * fracH) + nearShift;
  const distHoriz = xProj / (tanHalfV * fracWAsHeight) + nearShift;
  const minDist = input.isPortraitStacked ? 1.18 : 1.08;
  const dist = clamp(Math.max(distVert, distHoriz, minDist), 0.95, 3.25);

  const horizDist = dist * cosElev;
  const targetX = 0;
  const targetZ = 0;
  const camX = targetX + horizDist * Math.sin(azimRad);
  const camY = targetY + dist * sinElev;
  const camZ = targetZ + horizDist * Math.cos(azimRad);

  // Shift the optical center so (targetX, targetY, targetZ) lands directly at (safeCx, safeCy).
  const offsetX = vw * 0.5 - safeCx;
  const offsetY = vh * 0.5 - safeCy;

  return {
    fovDeg: SHOWCASE_FOV_DEG,
    camX,
    camY,
    camZ,
    targetX,
    targetY,
    targetZ,
    viewOffset: {
      fullWidth: vw,
      fullHeight: vh,
      offsetX,
      offsetY,
      width: vw,
      height: vh,
    },
    nestOffsetX: input.isPortraitStacked ? -0.27 : -0.29,
    nestOffsetZ: -0.26,
  };
}
