import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  getLivingRoomAtmosphere,
  LIVING_ROOM_SHADOW_BOUNDS,
  ROOM_TIME_OF_DAY_ORDER,
} from '../../../src/core/gameplay/livingRoom.ts';
import { SceneLightingRig } from '../../../src/render/scene/lightingRig.ts';

function createMockRenderer(maxTextureSize = 4096): THREE.WebGLRenderer {
  return {
    shadowMap: {
      enabled: false,
      type: THREE.BasicShadowMap,
      autoUpdate: false,
    },
    toneMappingExposure: 1,
    capabilities: {
      maxTextureSize,
    },
  } as unknown as THREE.WebGLRenderer;
}

const LIVING_ROOM_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
  [LIVING_ROOM_SHADOW_BOUNDS.minX, LIVING_ROOM_SHADOW_BOUNDS.minY, LIVING_ROOM_SHADOW_BOUNDS.minZ],
  [LIVING_ROOM_SHADOW_BOUNDS.maxX, LIVING_ROOM_SHADOW_BOUNDS.minY, LIVING_ROOM_SHADOW_BOUNDS.minZ],
  [LIVING_ROOM_SHADOW_BOUNDS.minX, LIVING_ROOM_SHADOW_BOUNDS.minY, LIVING_ROOM_SHADOW_BOUNDS.maxZ],
  [LIVING_ROOM_SHADOW_BOUNDS.maxX, LIVING_ROOM_SHADOW_BOUNDS.minY, LIVING_ROOM_SHADOW_BOUNDS.maxZ],
  [LIVING_ROOM_SHADOW_BOUNDS.minX, LIVING_ROOM_SHADOW_BOUNDS.maxY, LIVING_ROOM_SHADOW_BOUNDS.minZ],
  [LIVING_ROOM_SHADOW_BOUNDS.maxX, LIVING_ROOM_SHADOW_BOUNDS.maxY, LIVING_ROOM_SHADOW_BOUNDS.minZ],
  [LIVING_ROOM_SHADOW_BOUNDS.minX, LIVING_ROOM_SHADOW_BOUNDS.maxY, LIVING_ROOM_SHADOW_BOUNDS.maxZ],
  [LIVING_ROOM_SHADOW_BOUNDS.maxX, LIVING_ROOM_SHADOW_BOUNDS.maxY, LIVING_ROOM_SHADOW_BOUNDS.maxZ],
];

describe('SceneLightingRig 3D Living Room shadow stability', () => {
  it('keeps shadow camera & rim light stationary and covers all 8 room corners as the dino moves', () => {
    const scene = new THREE.Scene();
    const renderer = createMockRenderer();
    const rig = new SceneLightingRig(scene, renderer);
    rig.setQualityTier('living_room');
    rig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);

    expect(rig.keyLight.shadow.mapSize.x).toBe(2048);
    expect(rig.keyLight.shadow.mapSize.y).toBe(2048);

    for (const tod of ROOM_TIME_OF_DAY_ORDER) {
      const atmo = getLivingRoomAtmosphere(tod, true, false);
      rig.setTargetLighting(atmo.lighting, true);
      rig.update(0.016, 0, 0, 0, 0.85);

      const initialPos = rig.keyLight.position.clone();
      const initialTarget = rig.keyLight.target.position.clone();
      const initialRimPos = rig.rimLight.position.clone();
      const initialRight = rig.keyLight.shadow.camera.right;
      expect(initialRight).toBeCloseTo(LIVING_ROOM_SHADOW_BOUNDS.halfExtent, 5);

      // Simulate dino walking across the entire living room while expanding nest+dino radius
      for (let i = 1; i <= 30; i++) {
        const t = i / 30;
        rig.update(0.016, -0.9 + t * 1.8, 0, -0.7 + t * 1.5, 0.75 + t * 1.25);
      }

      // Shadow frustum & light transforms must stay bit-for-bit stable so static wall shadows never flicker
      expect(rig.keyLight.position.distanceTo(initialPos)).toBeLessThan(1e-6);
      expect(rig.keyLight.target.position.distanceTo(initialTarget)).toBeLessThan(1e-6);
      expect(rig.rimLight.position.distanceTo(initialRimPos)).toBeLessThan(1e-6);
      expect(rig.keyLight.shadow.camera.right).toBe(initialRight);
      expect(rig.keyLight.shadow.intensity).toBe(1.0);
      expect(Number.isFinite(rig.getKeyLightAzimuthRad())).toBe(true);

      // Every corner of the 4.56m x 4.56m x 2.45m living room must project strictly inside [-1, 1] NDC
      rig.keyLight.updateMatrixWorld(true);
      rig.keyLight.target.updateMatrixWorld(true);
      rig.keyLight.shadow.updateMatrices(rig.keyLight);
      const cam = rig.keyLight.shadow.camera;
      const ndc = new THREE.Vector3();
      for (const [x, y, z] of LIVING_ROOM_CORNERS) {
        ndc.set(x, y, z).project(cam);
        expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1.0);
        expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1.0);
        expect(Math.abs(ndc.z)).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it('resumes tight dino-tracking shadow frustum in AR/Photo modes and respects quality tier caps', () => {
    const scene = new THREE.Scene();
    const renderer = createMockRenderer(1024);
    const rig = new SceneLightingRig(scene, renderer);

    // Clamps living_room tier cleanly to GPU maxTextureSize
    rig.setQualityTier('living_room');
    expect(rig.keyLight.shadow.mapSize.x).toBe(1024);

    // Quest stereo stays locked at 512x512
    rig.setQualityTier('quest_stereo');
    expect(rig.keyLight.shadow.mapSize.x).toBe(512);

    // Clearing fixed frustum restores tight dino-focused tracking
    rig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
    rig.update(0.016, 0, 0, 0, 0.8);
    expect(rig.keyLight.shadow.camera.right).toBeCloseTo(LIVING_ROOM_SHADOW_BOUNDS.halfExtent, 5);

    rig.setFixedShadowFrustum(null);
    for (let i = 0; i < 60; i++) {
      rig.update(0.05, 1.4, 0, -0.8, 0.8);
    }
    expect(rig.keyLight.shadow.camera.right).toBeLessThan(2.1);
    expect(rig.keyLight.shadow.intensity).toBe(1.0);
    expect(
      Math.hypot(rig.keyLight.target.position.x - 1.4, rig.keyLight.target.position.z + 0.8),
    ).toBeLessThan(0.1);

    // Full 9-band WebXR SH LightProbe activates cleanly and resets to 0 when detached
    expect(rig.lightProbe.intensity).toBe(0);
    const sh = new Float32Array(27);
    sh[0] = 0.6;
    sh[1] = 0.55;
    sh[2] = 0.48;
    sh[3] = 0.12;
    rig.setSphericalHarmonics(sh, 0.28);
    expect(rig.lightProbe.intensity).toBeCloseTo(0.28, 5);
    expect(rig.lightProbe.sh.coefficients[0].x).toBeCloseTo(0.6, 5);
    rig.setSphericalHarmonics(null);
    expect(rig.lightProbe.intensity).toBe(0);

    // Handheld max shadow cap cleanly clamps 3D Living Room to 1024 while keeping Quest at 512
    const desktopRig = new SceneLightingRig(new THREE.Scene(), createMockRenderer(4096));
    desktopRig.setQualityTier('living_room');
    expect(desktopRig.keyLight.shadow.mapSize.x).toBe(2048);
    desktopRig.setMaxShadowMapSize(1024);
    expect(desktopRig.keyLight.shadow.mapSize.x).toBe(1024);
    desktopRig.setQualityTier('quest_stereo');
    expect(desktopRig.keyLight.shadow.mapSize.x).toBe(512);
  });
});
