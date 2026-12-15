import * as THREE from 'three';
import {
  clampLightDirection,
  DEFAULT_MOCK_ROOM_LIGHTING,
  lerpHexColor,
  type EstimatedRoomLighting,
} from '../../core/spatial/lightEstimation.ts';

export type ShadowQualityTier = 'high' | 'quest_stereo' | 'living_room';

export interface FixedShadowFrustum {
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  readonly halfExtent: number;
}

const SHADOW_MAP_SIZE_BY_TIER: Record<ShadowQualityTier, number> = {
  high: 1024,
  quest_stereo: 512,
  living_room: 2048,
};

const LIGHT_DISTANCE_M = 5.2;

/**
 * Zero-GC Adaptive Scene Lighting & Realistic Shadow Rig.
 *
 * Drives Three.js r187 soft `PCFShadowMap` directional shadows aligned to the detected
 * room photo, live Camera AR stream, WebXR `light-estimation` probe, or Desktop Mock Room window:
 * - Adaptive resolution (`2048×2048` 3D Living Room, `1024×1024` Photo Playroom, `512×512` Quest 3 / Live AR)
 * - Fixed full-room orthographic frustum in 3D Living Room mode so moving dinos NEVER flicker or clip wall shadows
 * - Tight dino-focused orthographic frustum with light-space texel snapping in AR / Photo Playroom modes
 * - Automatic complementary rim/bounce fill positioning opposite the key light azimuth
 * - Smooth exponential interpolation across lighting transitions (zero visual popping!)
 */
export class SceneLightingRig {
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly lightProbe: THREE.LightProbe;

  private readonly renderer: THREE.WebGLRenderer;
  private qualityTier: ShadowQualityTier = 'high';
  private maxShadowMapSize = 2048;
  private shadowMapSize = SHADOW_MAP_SIZE_BY_TIER.high;
  private fixedFrustum: FixedShadowFrustum | null = null;

  private current: EstimatedRoomLighting = { ...DEFAULT_MOCK_ROOM_LIGHTING };
  private target: EstimatedRoomLighting = { ...DEFAULT_MOCK_ROOM_LIGHTING };
  private smoothedHalfExtent = 1.65;
  private currentFrustumExtent = 1.65;

  // Scratch math objects reused every frame (zero GC!)
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchUp = new THREE.Vector3(0, 1, 0);
  private readonly scratchLightRight = new THREE.Vector3();
  private readonly scratchLightUp = new THREE.Vector3();
  private readonly scratchShadowStyle = { tintHex: 0x1a1e28, opacity: 0.34 };

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;

    // Three.js r187: PCFShadowMap IS the soft PCF shadow map (PCFSoftShadowMap was removed in r187!)
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = true;

    this.hemiLight = new THREE.HemisphereLight(
      this.current.hemiSkyHex,
      this.current.hemiGroundHex,
      this.current.hemiIntensity,
    );
    this.hemiLight.position.set(0, 3.2, 0);
    scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(this.current.keyHex, this.current.keyIntensity);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.014;
    this.keyLight.shadow.radius = this.current.shadowSoftness;

    const cam = this.keyLight.shadow.camera;
    cam.near = 0.5;
    cam.far = 12.5;
    cam.left = -this.currentFrustumExtent;
    cam.right = this.currentFrustumExtent;
    cam.top = this.currentFrustumExtent;
    cam.bottom = -this.currentFrustumExtent;
    cam.updateProjectionMatrix();

    scene.add(this.keyLight);
    scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xffe7c4, 0.52);
    scene.add(this.rimLight);

    // Optional real-world 9-band SH ambient bounce light probe (active when WebXR light-estimation streams SH)
    this.lightProbe = new THREE.LightProbe();
    this.lightProbe.intensity = 0;
    scene.add(this.lightProbe);

    this.applyLightsToThree(0, 0, 0, 1.5);
  }

  /**
   * Caps the maximum shadow map resolution across all tiers (e.g. `1024` on Smartphones & Tablets
   * so the 3D Living Room avoids rendering a `2048²` 4.19M-texel shadow map on mobile tile GPUs).
   */
  public setMaxShadowMapSize(maxSize: number): void {
    const nextMax = Number.isFinite(maxSize) && maxSize >= 512 ? Math.floor(maxSize) : 2048;
    if (this.maxShadowMapSize === nextMax) return;
    this.maxShadowMapSize = nextMax;
    this.applyShadowMapSizeForTier(this.qualityTier);
  }

  /**
   * Switches shadow map resolution cleanly between 3D Living Room (`2048²` desktop / `1024²` handheld),
   * Photo Playroom (`1024²`), and Meta Quest 3 / Live Mobile AR (`512²`) to stay locked at 60–90 FPS!
   */
  public setQualityTier(tier: ShadowQualityTier): void {
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    this.applyShadowMapSizeForTier(tier);
  }

  private applyShadowMapSizeForTier(tier: ShadowQualityTier): void {
    const maxTex = this.renderer.capabilities?.maxTextureSize;
    const desired = Math.min(SHADOW_MAP_SIZE_BY_TIER[tier], this.maxShadowMapSize);
    const resolved =
      typeof maxTex === 'number' && Number.isFinite(maxTex) && maxTex >= 512
        ? Math.min(desired, maxTex)
        : desired;
    if (this.shadowMapSize === resolved) return;
    this.shadowMapSize = resolved;
    this.keyLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  public getQualityTier(): ShadowQualityTier {
    return this.qualityTier;
  }

  /**
   * Returns the smoothed key-light azimuth (radians around world +Y) so `scene.environmentRotation.y`
   * can align IBL specular catchlights on dino eyes & scales with the detected real-room window/lamp!
   */
  public getKeyLightAzimuthRad(): number {
    return Math.atan2(this.current.dirX, this.current.dirZ);
  }

  /**
   * Feeds all 27 floats of WebXR L2 Spherical Harmonics into the scene's zero-GC `THREE.LightProbe`
   * so dinos pick up real colored ambient bounce from living-room walls/floors in ARCore sessions.
   */
  public setSphericalHarmonics(sh: Float32Array | null, intensity = 0.28): void {
    if (!sh || sh.length < 27) {
      this.lightProbe.intensity = 0;
      return;
    }
    this.lightProbe.sh.fromArray(sh);
    this.lightProbe.intensity = intensity;
  }

  /**
   * Locks the directional shadow frustum to a static world-space volume (used in 3D Living Room mode so
   * static walls, window frames, shelves, and furniture never flicker or clip shadow-frustum borders
   * as dinos walk around). Pass `null` in AR / Photo Playroom modes to resume tight dino tracking.
   */
  public setFixedShadowFrustum(frustum: FixedShadowFrustum | null): void {
    if (this.fixedFrustum === frustum) return;
    if (
      this.fixedFrustum !== null &&
      frustum !== null &&
      this.fixedFrustum.centerX === frustum.centerX &&
      this.fixedFrustum.centerY === frustum.centerY &&
      this.fixedFrustum.centerZ === frustum.centerZ &&
      this.fixedFrustum.halfExtent === frustum.halfExtent
    ) {
      return;
    }
    this.fixedFrustum = frustum;
    if (frustum !== null) {
      this.smoothedHalfExtent = frustum.halfExtent;
    } else {
      this.smoothedHalfExtent = Math.min(2.75, Math.max(1.45, this.smoothedHalfExtent));
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  public getFixedShadowFrustum(): FixedShadowFrustum | null {
    return this.fixedFrustum;
  }

  public getCurrentLighting(): Readonly<EstimatedRoomLighting> {
    return this.current;
  }

  public getShadowCatcherStyle(): { tintHex: number; opacity: number } {
    this.scratchShadowStyle.tintHex = this.current.shadowTintHex;
    this.scratchShadowStyle.opacity = this.current.shadowStrength;
    return this.scratchShadowStyle;
  }

  /**
   * Sets the target room lighting estimate. Pass `immediate = true` on mode switches (e.g. entering
   * a Photo Playroom or Desktop Mock Room) for instant visual snap, or `false` for silky smooth live blending.
   */
  public setTargetLighting(estimate: EstimatedRoomLighting, immediate = false): void {
    this.target = { ...estimate };
    if (immediate) {
      this.current = { ...estimate };
      this.applyImmediateColors();
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  /**
   * Per-frame zero-GC lighting blend and texel-snapped shadow frustum update around active dinos/nest.
   */
  public update(
    dt: number,
    focusCenterX: number,
    focusFloorY: number,
    focusCenterZ: number,
    focusRadiusM: number,
  ): void {
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    const blend = 1 - Math.exp(-safeDt * 4.5);

    const dx = this.target.dirX - this.current.dirX;
    const dy = this.target.dirY - this.current.dirY;
    const dz = this.target.dirZ - this.current.dirZ;
    const dirDeltaSq = dx * dx + dy * dy + dz * dz;
    const nextDir =
      dirDeltaSq < 1e-10
        ? clampLightDirection(this.target.dirX, this.target.dirY, this.target.dirZ)
        : clampLightDirection(
            this.current.dirX + dx * blend,
            this.current.dirY + dy * blend,
            this.current.dirZ + dz * blend,
          );
    this.current.source = this.target.source;
    this.current.dirX = nextDir.x;
    this.current.dirY = nextDir.y;
    this.current.dirZ = nextDir.z;
    this.current.keyHex = lerpHexColor(this.current.keyHex, this.target.keyHex, blend);
    this.current.keyIntensity += (this.target.keyIntensity - this.current.keyIntensity) * blend;
    this.current.hemiSkyHex = lerpHexColor(this.current.hemiSkyHex, this.target.hemiSkyHex, blend);
    this.current.hemiGroundHex = lerpHexColor(this.current.hemiGroundHex, this.target.hemiGroundHex, blend);
    this.current.hemiIntensity += (this.target.hemiIntensity - this.current.hemiIntensity) * blend;
    this.current.exposure += (this.target.exposure - this.current.exposure) * blend;
    this.current.warmth += (this.target.warmth - this.current.warmth) * blend;
    this.current.shadowStrength += (this.target.shadowStrength - this.current.shadowStrength) * blend;
    this.current.shadowSoftness += (this.target.shadowSoftness - this.current.shadowSoftness) * blend;
    this.current.shadowTintHex = lerpHexColor(this.current.shadowTintHex, this.target.shadowTintHex, blend);
    this.current.directness += (this.target.directness - this.current.directness) * blend;

    this.applyImmediateColors();

    if (this.fixedFrustum !== null) {
      this.applyFixedRoomLightsToThree(this.fixedFrustum);
      return;
    }

    const desiredExtent = Math.max(1.45, Math.min(2.75, focusRadiusM + 1.05));
    this.smoothedHalfExtent += (desiredExtent - this.smoothedHalfExtent) * (1 - Math.exp(-safeDt * 3.0));

    this.applyLightsToThree(
      Number.isFinite(focusCenterX) ? focusCenterX : 0,
      Number.isFinite(focusFloorY) ? focusFloorY : 0,
      Number.isFinite(focusCenterZ) ? focusCenterZ : 0,
      this.smoothedHalfExtent,
    );
  }

  private applyImmediateColors(): void {
    this.hemiLight.color.setHex(this.current.hemiSkyHex);
    this.hemiLight.groundColor.setHex(this.current.hemiGroundHex);
    this.hemiLight.intensity = this.current.hemiIntensity;

    this.keyLight.color.setHex(this.current.keyHex);
    this.keyLight.intensity = this.current.keyIntensity;
    this.keyLight.shadow.radius = this.current.shadowSoftness;

    // Complementary rim fill keeps shadowed side of Pixar dinos warm & readable without washing out floor shadows
    this.rimLight.color.setHex(this.current.warmth >= 0 ? 0xddeeff : 0xffe8c8);
    this.rimLight.intensity = 0.28 + (1 - this.current.directness) * 0.18;

    this.renderer.toneMappingExposure = this.current.exposure;
  }

  private applyFixedRoomLightsToThree(frustum: FixedShadowFrustum): void {
    if (Math.abs(frustum.halfExtent - this.currentFrustumExtent) > 1e-4) {
      this.currentFrustumExtent = frustum.halfExtent;
      const cam = this.keyLight.shadow.camera;
      cam.left = -frustum.halfExtent;
      cam.right = frustum.halfExtent;
      cam.top = frustum.halfExtent;
      cam.bottom = -frustum.halfExtent;
      cam.updateProjectionMatrix();
    }

    this.scratchDir.set(this.current.dirX, this.current.dirY, this.current.dirZ).normalize();
    this.scratchTarget.set(frustum.centerX, frustum.centerY, frustum.centerZ);

    this.keyLight.target.position.copy(this.scratchTarget);
    this.keyLight.target.updateMatrixWorld();

    this.keyLight.position.copy(this.scratchTarget).addScaledVector(this.scratchDir, LIGHT_DISTANCE_M);

    // Keep bounce rim light static with the room so wall shading never shifts as dinos walk
    this.rimLight.position.set(
      frustum.centerX - this.scratchDir.x * 2.6,
      1.9,
      frustum.centerZ - this.scratchDir.z * 2.6,
    );
  }

  private applyLightsToThree(cx: number, floorY: number, cz: number, halfExtent: number): void {
    // Only update ortho projection matrix when extent changed meaningfully (quantized to 4 cm steps)
    const quantExtent = Math.round(halfExtent * 25) / 25;
    if (Math.abs(quantExtent - this.currentFrustumExtent) >= 0.035) {
      this.currentFrustumExtent = quantExtent;
      const cam = this.keyLight.shadow.camera;
      cam.left = -quantExtent;
      cam.right = quantExtent;
      cam.top = quantExtent;
      cam.bottom = -quantExtent;
      cam.updateProjectionMatrix();
    }

    this.scratchDir.set(this.current.dirX, this.current.dirY, this.current.dirZ).normalize();
    this.scratchTarget.set(cx, floorY + 0.22, cz);

    // Texel-snap shadow camera target in light-view space so moving dinos NEVER cause shimmering shadow edges!
    this.scratchLightRight.crossVectors(this.scratchUp, this.scratchDir);
    if (this.scratchLightRight.lengthSq() < 1e-4) {
      this.scratchLightRight.set(1, 0, 0);
    } else {
      this.scratchLightRight.normalize();
    }
    this.scratchLightUp.crossVectors(this.scratchDir, this.scratchLightRight).normalize();

    const texelWorldSize = (this.currentFrustumExtent * 2) / this.shadowMapSize;
    const uProj = this.scratchTarget.dot(this.scratchLightRight);
    const vProj = this.scratchTarget.dot(this.scratchLightUp);
    const wProj = this.scratchTarget.dot(this.scratchDir);

    const uSnapped = Math.round(uProj / texelWorldSize) * texelWorldSize;
    const vSnapped = Math.round(vProj / texelWorldSize) * texelWorldSize;
    const wSnapped = Math.round(wProj / texelWorldSize) * texelWorldSize;

    this.scratchTarget
      .copy(this.scratchLightRight)
      .multiplyScalar(uSnapped)
      .addScaledVector(this.scratchLightUp, vSnapped)
      .addScaledVector(this.scratchDir, wSnapped);

    this.keyLight.target.position.copy(this.scratchTarget);
    this.keyLight.target.updateMatrixWorld();

    this.keyLight.position.copy(this.scratchTarget).addScaledVector(this.scratchDir, LIGHT_DISTANCE_M);

    // Position gentle bounce rim light opposite the key light azimuth
    this.rimLight.position.set(cx - this.scratchDir.x * 2.6, floorY + 1.9, cz - this.scratchDir.z * 2.6);
  }
}
