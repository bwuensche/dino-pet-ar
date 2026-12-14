/**
 * Three.js visual renderer for Baby T-Rex's signature Dino Tug-of-War Rope (`TugRopeSim`).
 * Manages both the sculpted resting/carried prop (`toy_tug_rope`) and the live zero-GC
 * 14-segment Bishop-frame braided catenary cord + twin monkey-fist knot caps (`toy_tug_knot`).
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import { sampleTugRopeCurve, TUG_CURVE_SEGMENTS, TugRopeSim } from '../../core/sims/tugRopeSim.ts';
import { disposeObject3DTree, type GpuDisposalRegistry } from '../scene/gltfLoaders.ts';
import { enableCastShadow } from './toyShaders.ts';

const TUG_BLOOM_DURATION_SEC = 0.42;

export class TugRopeRenderer {
  private readonly tugSim: TugRopeSim;
  private readonly tugPropRoot = new THREE.Group();
  private tugPropMesh: THREE.Object3D | null = null;
  private readonly tugLiveGroup = new THREE.Group();
  private tugKnotA: THREE.Object3D | null = null;
  private tugKnotB: THREE.Object3D | null = null;
  private readonly tugTubeGeo: THREE.BufferGeometry;
  private readonly tugTubePosAttr: THREE.BufferAttribute;
  private readonly tugTubeMesh: THREE.Mesh;
  private tugBloomAge = TUG_BLOOM_DURATION_SEC;
  private tugFloorHighlighted = false;
  private wasActive = false;

  // Pre-allocated zero-GC Bishop-frame math buffers
  private readonly tugCurveFlat = new Float32Array((TUG_CURVE_SEGMENTS + 1) * 3);
  private readonly tugScratchP0 = new THREE.Vector3();
  private readonly tugScratchP1 = new THREE.Vector3();
  private readonly tugScratchTang = new THREE.Vector3();
  private readonly tugScratchPrevTang = new THREE.Vector3();
  private readonly tugScratchNorm = new THREE.Vector3();
  private readonly tugScratchBinorm = new THREE.Vector3();
  private readonly tugScratchQuat = new THREE.Quaternion();
  private readonly tugScratchZAxis = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene, sim: TugRopeSim = new TugRopeSim()) {
    this.tugSim = sim;
    this.tugPropRoot.name = 'tug_rope_prop_root';
    this.tugPropRoot.visible = false;
    scene.add(this.tugPropRoot);

    this.tugLiveGroup.name = 'tug_rope_live_group';
    this.tugLiveGroup.visible = false;
    scene.add(this.tugLiveGroup);

    const radialSegs = 6;
    const ringCount = TUG_CURVE_SEGMENTS + 1;
    const vertCount = ringCount * radialSegs;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    // Spiral 3-strand braided hemp / coral / teal vertex colors matching sculpted toy_tug_rope!
    const strandCols = [
      [0.9, 0.71, 0.42], // hemp gold
      [0.92, 0.4, 0.29], // coral
      [0.26, 0.75, 0.69], // lagoon teal
    ];
    for (let i = 0; i < ringCount; i++) {
      for (let s = 0; s < radialSegs; s++) {
        const vi = i * radialSegs + s;
        const stripeIdx = (((s + Math.floor(i * 0.65)) % 3) + 3) % 3;
        const c = strandCols[stripeIdx];
        colors[vi * 3] = c[0];
        colors[vi * 3 + 1] = c[1];
        colors[vi * 3 + 2] = c[2];
      }
      if (i < TUG_CURVE_SEGMENTS) {
        for (let s = 0; s < radialSegs; s++) {
          const sn = (s + 1) % radialSegs;
          const a = i * radialSegs + s;
          const b = i * radialSegs + sn;
          const c = (i + 1) * radialSegs + sn;
          const d = (i + 1) * radialSegs + s;
          indices.push(a, b, c, a, c, d);
        }
      }
    }

    this.tugTubeGeo = new THREE.BufferGeometry();
    this.tugTubePosAttr = new THREE.BufferAttribute(positions, 3);
    this.tugTubePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.tugTubeGeo.setAttribute('position', this.tugTubePosAttr);
    this.tugTubeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.tugTubeGeo.setIndex(indices);
    const tugTubeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.tugTubeMesh = new THREE.Mesh(this.tugTubeGeo, tugTubeMat);
    this.tugTubeMesh.name = 'tug_rope_live_cord';
    this.tugTubeMesh.castShadow = true;
    this.tugTubeMesh.receiveShadow = false;
    this.tugTubeMesh.frustumCulled = false;
    this.tugLiveGroup.add(this.tugTubeMesh);
  }

  public mountPrototypes(
    tugRopeProto: THREE.Object3D | undefined,
    tugKnotProto: THREE.Object3D | undefined,
  ): void {
    if (tugRopeProto) {
      this.tugPropMesh = tugRopeProto.clone(true);
      this.tugPropMesh.name = 'toy_tug_rope_prop';
      enableCastShadow(this.tugPropMesh);
      this.tugPropRoot.clear();
      this.tugPropRoot.add(this.tugPropMesh);
    }
    if (tugKnotProto) {
      this.tugKnotA = tugKnotProto.clone(true);
      this.tugKnotA.name = 'toy_tug_knot_a';
      enableCastShadow(this.tugKnotA);
      this.tugLiveGroup.add(this.tugKnotA);

      this.tugKnotB = tugKnotProto.clone(true);
      this.tugKnotB.name = 'toy_tug_knot_b';
      enableCastShadow(this.tugKnotB);
      this.tugLiveGroup.add(this.tugKnotB);
    }
  }

  public setFloorTugRopeHighlighted(highlighted: boolean): void {
    this.tugFloorHighlighted = highlighted;
  }

  public hideAll(): void {
    this.tugPropRoot.visible = false;
    this.tugLiveGroup.visible = false;
    this.tugFloorHighlighted = false;
    this.wasActive = false;
  }

  public sync(dt: number, floorY: number, rexMouth: THREE.Vector3 | null, rexYaw: number): void {
    const active = this.tugSim.isActive();
    if (!active) {
      if (this.wasActive || this.tugPropRoot.visible || this.tugLiveGroup.visible) {
        this.hideAll();
      }
      return;
    }
    if (!this.wasActive) {
      this.wasActive = true;
      this.tugBloomAge = 0;
    }
    if (Number.isFinite(dt) && dt > 0 && this.tugBloomAge < TUG_BLOOM_DURATION_SEC) {
      this.tugBloomAge = Math.min(TUG_BLOOM_DURATION_SEC, this.tugBloomAge + dt);
    }
    const bloom = Math.max(0.01, evaluateBloomScale(this.tugBloomAge / TUG_BLOOM_DURATION_SEC));

    if (this.tugSim.mode === 'floor_rest' || this.tugSim.mode === 'carried_rex') {
      this.tugLiveGroup.visible = false;
      this.tugPropRoot.visible = true;
      const highlightMul = this.tugSim.mode === 'floor_rest' && this.tugFloorHighlighted ? 1.14 : 1.0;
      this.tugPropRoot.scale.setScalar(bloom * highlightMul);
      if (this.tugSim.mode === 'floor_rest') {
        this.tugPropRoot.position.set(this.tugSim.floorPos.x, this.tugSim.floorPos.y, this.tugSim.floorPos.z);
        this.tugPropRoot.rotation.set(0, this.tugSim.floorYaw, 0);
      } else if (rexMouth) {
        this.tugPropRoot.position.copy(rexMouth);
        this.tugPropRoot.rotation.set(0.12, rexYaw, 0.08, 'YXZ');
      }
      return;
    }

    // Live catenary / taut braided cord rendering for held_invite, tug_player, and tug_buddy!
    this.tugPropRoot.visible = false;
    this.tugLiveGroup.visible = true;
    sampleTugRopeCurve(
      this.tugSim.endA,
      this.tugSim.endB,
      this.tugSim.tension01,
      floorY,
      this.tugSim.twangPhase,
      this.tugSim.twangAmp,
      this.tugCurveFlat,
      TUG_CURVE_SEGMENTS,
    );
    this.rebuildLiveTugTube(bloom);
  }

  private rebuildLiveTugTube(bloom: number): void {
    const radialSegs = 6;
    const ringCount = TUG_CURVE_SEGMENTS + 1;
    const radius = 0.0108 * (1 - this.tugSim.tension01 * 0.16) * bloom;
    const posArr = this.tugTubePosAttr.array as Float32Array;
    const flat = this.tugCurveFlat;

    this.tugScratchP0.set(flat[0], flat[1], flat[2]);
    this.tugScratchP1.set(flat[3], flat[4], flat[5]);
    this.tugScratchPrevTang.subVectors(this.tugScratchP1, this.tugScratchP0);
    if (this.tugScratchPrevTang.lengthSq() < 1e-8) {
      this.tugScratchPrevTang.set(0, 1, 0);
    } else {
      this.tugScratchPrevTang.normalize();
    }
    if (Math.abs(this.tugScratchPrevTang.y) < 0.9) {
      this.tugScratchNorm.set(0, 1, 0).cross(this.tugScratchPrevTang).normalize();
    } else {
      this.tugScratchNorm.set(1, 0, 0).cross(this.tugScratchPrevTang).normalize();
    }

    for (let i = 0; i < ringCount; i++) {
      const bi = i * 3;
      const cx = flat[bi];
      const cy = flat[bi + 1];
      const cz = flat[bi + 2];

      if (i === 0) {
        this.tugScratchTang.set(flat[3] - cx, flat[4] - cy, flat[5] - cz);
      } else if (i === ringCount - 1) {
        const pi = (i - 1) * 3;
        this.tugScratchTang.set(cx - flat[pi], cy - flat[pi + 1], cz - flat[pi + 2]);
      } else {
        const pi = (i - 1) * 3;
        const ni = (i + 1) * 3;
        this.tugScratchTang.set(
          flat[ni] - flat[pi],
          flat[ni + 1] - flat[pi + 1],
          flat[ni + 2] - flat[pi + 2],
        );
      }
      if (this.tugScratchTang.lengthSq() < 1e-8) {
        this.tugScratchTang.copy(this.tugScratchPrevTang);
      } else {
        this.tugScratchTang.normalize();
      }

      if (i > 0) {
        this.tugScratchQuat.setFromUnitVectors(this.tugScratchPrevTang, this.tugScratchTang);
        this.tugScratchNorm.applyQuaternion(this.tugScratchQuat);
        const dot = this.tugScratchNorm.dot(this.tugScratchTang);
        this.tugScratchNorm.addScaledVector(this.tugScratchTang, -dot);
        if (this.tugScratchNorm.lengthSq() > 1e-8) {
          this.tugScratchNorm.normalize();
        }
        this.tugScratchPrevTang.copy(this.tugScratchTang);
      }
      this.tugScratchBinorm.crossVectors(this.tugScratchTang, this.tugScratchNorm).normalize();

      for (let s = 0; s < radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const ca = Math.cos(ang) * radius;
        const sa = Math.sin(ang) * radius;
        const vi = (i * radialSegs + s) * 3;
        posArr[vi] = cx + this.tugScratchNorm.x * ca + this.tugScratchBinorm.x * sa;
        posArr[vi + 1] = cy + this.tugScratchNorm.y * ca + this.tugScratchBinorm.y * sa;
        posArr[vi + 2] = cz + this.tugScratchNorm.z * ca + this.tugScratchBinorm.z * sa;
      }
    }
    this.tugTubePosAttr.needsUpdate = true;
    this.tugTubeGeo.computeVertexNormals();

    if (this.tugKnotA) {
      this.tugKnotA.position.set(flat[0], flat[1], flat[2]);
      this.tugScratchTang.set(flat[0] - flat[3], flat[1] - flat[4], flat[2] - flat[5]);
      if (this.tugScratchTang.lengthSq() > 1e-8) {
        this.tugScratchTang.normalize();
        this.tugKnotA.quaternion.setFromUnitVectors(this.tugScratchZAxis, this.tugScratchTang);
      }
      this.tugKnotA.scale.setScalar(bloom);
    }
    if (this.tugKnotB) {
      const li = (ringCount - 1) * 3;
      const pi = (ringCount - 2) * 3;
      this.tugKnotB.position.set(flat[li], flat[li + 1], flat[li + 2]);
      this.tugScratchTang.set(flat[li] - flat[pi], flat[li + 1] - flat[pi + 1], flat[li + 2] - flat[pi + 2]);
      if (this.tugScratchTang.lengthSq() > 1e-8) {
        this.tugScratchTang.normalize();
        this.tugKnotB.quaternion.setFromUnitVectors(this.tugScratchZAxis, this.tugScratchTang);
      }
      this.tugKnotB.scale.setScalar(bloom);
    }
  }

  public dispose(registry: GpuDisposalRegistry): void {
    this.hideAll();
    disposeObject3DTree(this.tugPropRoot, { registry, detachFromParent: true });
    disposeObject3DTree(this.tugLiveGroup, { registry, detachFromParent: true });
    this.tugPropMesh = null;
    this.tugKnotA = null;
    this.tugKnotB = null;
  }
}
