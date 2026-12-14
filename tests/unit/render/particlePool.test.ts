import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ParticlePool } from '../../../src/render/scene/particlePool.ts';

function getSceneInstancedMeshes(scene: THREE.Scene): THREE.InstancedMesh[] {
  return scene.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
}

function getMatrixScaleLen(mesh: THREE.InstancedMesh, index: number): number {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(index, m);
  const e = m.elements;
  const sx = Math.hypot(e[0], e[1], e[2]);
  const sy = Math.hypot(e[4], e[5], e[6]);
  const sz = Math.hypot(e[8], e[9], e[10]);
  return Math.hypot(sx, sy, sz);
}

describe('ParticlePool (src/render/scene/particlePool.ts)', () => {
  it('enforces idle visible = false zero-draw-call contract before bursts and after particles expire', () => {
    const scene = new THREE.Scene();
    const pool = new ParticlePool(scene);
    const meshes = getSceneInstancedMeshes(scene);
    expect(meshes).toHaveLength(6);

    // Initially all 6 instanced meshes are hidden (zero draw calls when idle)
    for (const mesh of meshes) {
      expect(mesh.visible).toBe(false);
    }

    pool.burstSparkles(new THREE.Vector3(0, 0.2, 0), undefined, 6);
    pool.update(0.05);
    // Sparkle mesh (index 0) is visible; all other 5 meshes remain hidden
    expect(meshes[0].visible).toBe(true);
    for (let i = 1; i < meshes.length; i++) {
      expect(meshes[i].visible).toBe(false);
    }

    // Advance well past max sparkle lifetime (<= 1.0s)
    pool.update(1.5);
    for (const mesh of meshes) {
      expect(mesh.visible).toBe(false);
    }
    // Expired slots must have zero-scaled matrices cleared cleanly
    for (let i = 0; i < 6; i++) {
      expect(getMatrixScaleLen(meshes[0], i)).toBe(0);
    }

    pool.dispose();
  });

  it('clears the previous style mesh matrix cleanly when the 144-slot ring buffer wraps around', () => {
    const scene = new THREE.Scene();
    const pool = new ParticlePool(scene);
    const meshes = getSceneInstancedMeshes(scene);
    const sparkleMesh = meshes[0];
    const heartMesh = meshes[2];

    // Fill all 144 slots with sparkles and tick once so slot 0 has a live non-zero sparkle matrix
    pool.burstSparkles(new THREE.Vector3(0, 0.5, 0), undefined, 144);
    pool.update(0.05);
    expect(getMatrixScaleLen(sparkleMesh, 0)).toBeGreaterThan(0.1);
    expect(getMatrixScaleLen(sparkleMesh, 1)).toBeGreaterThan(0.1);

    // Overwrite slots 0..3 with hearts via ring-buffer wraparound
    pool.burstHearts(new THREE.Vector3(0, 0.5, 0), 4);
    // Previous sparkle instances at indices 0..3 must be cleared to zero matrix immediately!
    for (let i = 0; i < 4; i++) {
      expect(getMatrixScaleLen(sparkleMesh, i)).toBe(0);
    }
    // Untouched sparkle slot 4 remains intact
    expect(getMatrixScaleLen(sparkleMesh, 4)).toBeGreaterThan(0.1);

    pool.update(0.05);
    expect(heartMesh.visible).toBe(true);
    expect(getMatrixScaleLen(heartMesh, 0)).toBeGreaterThan(0.1);
    expect(getMatrixScaleLen(sparkleMesh, 0)).toBe(0);

    pool.dispose();
  });

  it('honors negative-age stagger delays before activating glyph matrices', () => {
    const scene = new THREE.Scene();
    const pool = new ParticlePool(scene);
    const meshes = getSceneInstancedMeshes(scene);
    const zzzMesh = meshes[4];

    // spawnSleepZzz spawns 3 slots with ages 0, -0.22, -0.44
    pool.spawnSleepZzz(new THREE.Vector3(0, 0.3, 0));

    // Step 0.05s: slot 0 is active (age=0.05), slots 1 & 2 are still staggered (age < 0 -> zero matrix)
    pool.update(0.05);
    expect(zzzMesh.visible).toBe(true);
    expect(getMatrixScaleLen(zzzMesh, 0)).toBeGreaterThan(0.1);
    expect(getMatrixScaleLen(zzzMesh, 1)).toBe(0);
    expect(getMatrixScaleLen(zzzMesh, 2)).toBe(0);

    // Step another 0.25s (total 0.30s): slot 1 becomes active (age=0.08), slot 2 still waiting (age=-0.14)
    pool.update(0.25);
    expect(getMatrixScaleLen(zzzMesh, 1)).toBeGreaterThan(0.1);
    expect(getMatrixScaleLen(zzzMesh, 2)).toBe(0);

    // Step another 0.20s (total 0.50s): slot 2 is now active (age=0.06)
    pool.update(0.2);
    expect(getMatrixScaleLen(zzzMesh, 2)).toBeGreaterThan(0.1);

    pool.dispose();
  });

  it('orients billboard glyph particles (note, zzz, question) to cameraQuat with gentle view-axis sway', () => {
    const scene = new THREE.Scene();
    const pool = new ParticlePool(scene);
    const meshes = getSceneInstancedMeshes(scene);
    const noteMesh = meshes[3];

    pool.burstMusicalNotes(new THREE.Vector3(0, 0.4, 0), 1, true);
    const camQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, Math.PI * 0.5, 0, 'YXZ'));
    pool.update(0.1, camQuat);

    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    noteMesh.getMatrixAt(0, m);
    m.decompose(pos, quat, scale);

    // Expected orientation: cameraQuat * rotateZ(sin(0.1 * 5.5) * 0.16)
    const expected = camQuat
      .clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(0.55) * 0.16));
    expect(quat.angleTo(expected)).toBeLessThan(1e-4);

    pool.dispose();
  });

  it('disposes all 6 InstancedMeshes, geometries, and materials and detaches them from the scene', () => {
    const scene = new THREE.Scene();
    const pool = new ParticlePool(scene);
    const meshes = getSceneInstancedMeshes(scene);
    expect(meshes).toHaveLength(6);

    const instSpies = meshes.map((m) => vi.spyOn(m, 'dispose'));
    const matSpies = meshes.map((m) => vi.spyOn(m.material as THREE.Material, 'dispose'));
    const uniqueGeos = Array.from(new Set(meshes.map((m) => m.geometry)));
    const geoSpies = uniqueGeos.map((g) => vi.spyOn(g, 'dispose'));

    pool.dispose();

    expect(scene.children).toHaveLength(0);
    for (const spy of instSpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
    // Shared glyph PlaneGeometry is disposed cleanly once via createGpuDisposalRegistry()
    for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
