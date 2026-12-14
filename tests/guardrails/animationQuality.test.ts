import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS, SPECIES_REGISTRY, type SpeciesId } from '../../src/core/domain/species.ts';
import type { DinoClipName } from '../../src/core/brain/petBrain.ts';
import { AMBIENT_BLINK_SUPPRESSED_CLIPS, LOOPING_CLIPS } from '../../src/render/dino/dinoActor.ts';
import { SmoothClipBlender } from '../../src/render/dino/smoothClipBlender.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../..');

/** Grounded standing/curtsy poses whose standing feet must stay planted near Y = 0 (no accidental float!). */
const GROUNDED_STANDING_CLIPS = new Set([
  'idle',
  'wave_hello',
  'curious_tilt',
  'frill_groom',
  'neck_hug',
  'neck_stretch',
  'table_peek',
  'photo_pose',
  'cuddle_nuzzle',
]);

/** Triceratops grounded/cheer/pose clips checked against excessive backward head-to-chest frill pinch. */
const TRIKE_FRILL_GUARD_CLIPS = new Set([
  'idle',
  'walk',
  'run',
  'wave_hello',
  'buddy_boop',
  'buddy_cheer',
  'parade_march',
  'photo_pose',
  'startle_giggle',
  'cuddle_nuzzle',
  'pass_toss',
]);

/** Bones that DinoActor layers procedural look-at / wing / tail / jaw overlays onto every frame. */
const PROCEDURAL_OVERLAY_BONES = new Set([
  'neck',
  'neck_02',
  'neck_03',
  'head',
  'jaw',
  'tail_01',
  'tail1',
  'tail_02',
  'tail2',
  'wing_upper_L',
  'wing_upper_R',
  'wing_forearm_L',
  'wing_forearm_R',
]);

/** Strictly airborne clips where mid-air wingbeats intentionally sweep below local origin. */
const AIRBORNE_CLIPS = new Set([
  'fly_flap',
  'fly_glide',
  'fish_dive_stoop',
  'fish_lunge_snap',
  'fish_gulp_soar',
  'talon_snatch',
]);

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
}

interface GltfBufferView {
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfNode {
  name?: string;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  mesh?: number;
  skin?: number;
}

interface GltfMesh {
  primitives: Array<{ attributes: Record<string, number> }>;
}

interface GltfSkin {
  joints: number[];
  inverseBindMatrices?: number;
}

interface GltfAnimation {
  name: string;
  channels: Array<{
    sampler: number;
    target: { node?: number; path: 'rotation' | 'translation' | 'scale' | 'weights' };
  }>;
  samplers: Array<{ input: number; output: number }>;
}

interface GltfJson {
  nodes: GltfNode[];
  meshes?: GltfMesh[];
  skins?: GltfSkin[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  animations: GltfAnimation[];
}

interface SkinnedSampleVertex {
  px: number;
  py: number;
  pz: number;
  j0: number;
  j1: number;
  j2: number;
  j3: number;
  w0: number;
  w1: number;
  w2: number;
  w3: number;
}

interface LoadedRig {
  root: THREE.Group;
  bones: THREE.Object3D[];
  jointNodes: THREE.Object3D[];
  inverseBindMatrices: THREE.Matrix4[];
  skinnedSamples: SkinnedSampleVertex[];
  restQuats: Map<string, THREE.Quaternion>;
  restPositions: Map<string, THREE.Vector3>;
  clips: Map<string, THREE.AnimationClip>;
  clipRotBoneSets: Map<string, Set<string>>;
  morphTracks: Array<{ clipName: string; nodeName: string; times: Float32Array; values: Float32Array }>;
}

function loadRigFromGlb(speciesId: SpeciesId): LoadedRig {
  const cfg = SPECIES_REGISTRY[speciesId];
  const fullPath = join(REPO_ROOT, 'public', cfg.modelPath);
  const buf = readFileSync(fullPath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as GltfJson;
  const binStart = 20 + jsonLen + 8;

  const readFloatAccessor = (idx: number): Float32Array => {
    const acc = gltf.accessors[idx];
    const bv = gltf.bufferViews[acc.bufferView];
    const baseOff = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const ncomp =
      acc.type === 'SCALAR'
        ? 1
        : acc.type === 'VEC2'
          ? 2
          : acc.type === 'VEC3'
            ? 3
            : acc.type === 'VEC4'
              ? 4
              : 16;
    const compSize = acc.componentType === 5121 ? 1 : acc.componentType === 5123 ? 2 : 4;
    const stride = bv.byteStride ?? ncomp * compSize;
    const out = new Float32Array(acc.count * ncomp);
    for (let i = 0; i < acc.count; i++) {
      const elemOff = baseOff + i * stride;
      for (let c = 0; c < ncomp; c++) {
        if (acc.componentType === 5121) {
          out[i * ncomp + c] = buf.readUInt8(elemOff + c) / 255;
        } else if (acc.componentType === 5123) {
          out[i * ncomp + c] = buf.readUInt16LE(elemOff + c * 2) / 65535;
        } else {
          out[i * ncomp + c] = buf.readFloatLE(elemOff + c * 4);
        }
      }
    }
    return out;
  };

  const readUintAccessor = (idx: number): Uint16Array => {
    const acc = gltf.accessors[idx];
    const bv = gltf.bufferViews[acc.bufferView];
    const baseOff = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const ncomp = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC4' ? 4 : 3;
    const compSize = acc.componentType === 5121 ? 1 : 2;
    const stride = bv.byteStride ?? ncomp * compSize;
    const out = new Uint16Array(acc.count * ncomp);
    for (let i = 0; i < acc.count; i++) {
      const elemOff = baseOff + i * stride;
      for (let c = 0; c < ncomp; c++) {
        out[i * ncomp + c] =
          acc.componentType === 5121 ? buf.readUInt8(elemOff + c) : buf.readUInt16LE(elemOff + c * 2);
      }
    }
    return out;
  };

  const nodes = gltf.nodes.map((n, i) => {
    const obj = new THREE.Object3D();
    obj.name = n.name ?? `node_${i}`;
    if (n.translation) obj.position.fromArray(n.translation);
    if (n.rotation) obj.quaternion.fromArray(n.rotation);
    if (n.scale) obj.scale.fromArray(n.scale);
    return obj;
  });

  const root = new THREE.Group();
  const hasParent = new Set<number>();
  gltf.nodes.forEach((n, i) => {
    n.children?.forEach((c) => {
      nodes[i].add(nodes[c]);
      hasParent.add(c);
    });
  });
  nodes.forEach((obj, i) => {
    if (!hasParent.has(i)) root.add(obj);
  });

  const meshNodeIdx = new Set<number>();
  gltf.nodes.forEach((n, i) => {
    if (n.mesh !== undefined) meshNodeIdx.add(i);
  });

  const bones: THREE.Object3D[] = [];
  const restQuats = new Map<string, THREE.Quaternion>();
  const restPositions = new Map<string, THREE.Vector3>();
  nodes.forEach((obj, i) => {
    if (!meshNodeIdx.has(i) && obj.name) {
      bones.push(obj);
      restQuats.set(obj.name, obj.quaternion.clone());
      restPositions.set(obj.name, obj.position.clone());
    }
  });

  const clips = new Map<string, THREE.AnimationClip>();
  const clipRotBoneSets = new Map<string, Set<string>>();
  const morphTracks: LoadedRig['morphTracks'] = [];

  for (const anim of gltf.animations) {
    const tracks: THREE.KeyframeTrack[] = [];
    const rotSet = new Set<string>();
    for (const ch of anim.channels) {
      if (ch.target.node === undefined) continue;
      const nodeName = nodes[ch.target.node].name;
      const samp = anim.samplers[ch.sampler];
      const times = readFloatAccessor(samp.input);
      const values = readFloatAccessor(samp.output);
      if (ch.target.path === 'rotation') {
        rotSet.add(nodeName);
        tracks.push(new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values));
      } else if (ch.target.path === 'translation') {
        tracks.push(new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, values));
      } else if (ch.target.path === 'scale') {
        tracks.push(new THREE.VectorKeyframeTrack(`${nodeName}.scale`, times, values));
      } else if (ch.target.path === 'weights') {
        morphTracks.push({ clipName: anim.name, nodeName, times, values });
      }
    }
    clipRotBoneSets.set(anim.name, rotSet);
    clips.set(anim.name, new THREE.AnimationClip(anim.name, -1, tracks));
  }

  // Extract skin joints, inverse bind matrices, and a compact exact-coverage vertex subset
  // (all lower-body vertices with rest y <= 0.16m + 6 axis-extremal vertices per joint so feet,
  // claws, belly, tail, snout, and wingtips are all covered during 60 FPS LBS floor-contact QA!)
  const skin = gltf.skins?.[0];
  const jointNodes: THREE.Object3D[] = skin ? skin.joints.map((ni) => nodes[ni]) : [];
  const inverseBindMatrices: THREE.Matrix4[] = [];
  if (skin && skin.inverseBindMatrices !== undefined) {
    const ibmFloats = readFloatAccessor(skin.inverseBindMatrices);
    for (let j = 0; j < jointNodes.length; j++) {
      const m = new THREE.Matrix4();
      m.fromArray(ibmFloats, j * 16);
      inverseBindMatrices.push(m);
    }
  } else {
    for (let j = 0; j < jointNodes.length; j++) {
      inverseBindMatrices.push(new THREE.Matrix4());
    }
  }

  const skinnedSamples: SkinnedSampleVertex[] = [];
  if (skin && gltf.meshes) {
    const meshNode = gltf.nodes.find((n) => n.mesh !== undefined && n.skin !== undefined);
    const meshDef = meshNode?.mesh !== undefined ? gltf.meshes[meshNode.mesh] : gltf.meshes[0];
    if (meshDef) {
      for (const prim of meshDef.primitives) {
        const posIdx = prim.attributes.POSITION;
        const jntIdx = prim.attributes.JOINTS_0;
        const wgtIdx = prim.attributes.WEIGHTS_0;
        if (posIdx === undefined || jntIdx === undefined || wgtIdx === undefined) continue;
        const pos = readFloatAccessor(posIdx);
        const jnt = readUintAccessor(jntIdx);
        const wgt = readFloatAccessor(wgtIdx);
        const vCount = Math.floor(pos.length / 3);

        // Track 6 axis-extremal vertices per dominant bone so any limb/snout/tail dip is captured
        const boneExtremes = new Map<
          number,
          { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
        >();
        const selected = new Set<number>();

        for (let v = 0; v < vCount; v++) {
          const px = pos[v * 3];
          const py = pos[v * 3 + 1];
          const pz = pos[v * 3 + 2];
          if (py <= 0.16) selected.add(v);

          // Dominant joint
          let domJ = jnt[v * 4];
          let domW = wgt[v * 4];
          for (let k = 1; k < 4; k++) {
            if (wgt[v * 4 + k] > domW) {
              domW = wgt[v * 4 + k];
              domJ = jnt[v * 4 + k];
            }
          }
          let ex = boneExtremes.get(domJ);
          if (!ex) {
            ex = { minX: v, maxX: v, minY: v, maxY: v, minZ: v, maxZ: v };
            boneExtremes.set(domJ, ex);
          } else {
            if (px < pos[ex.minX * 3]) ex.minX = v;
            if (px > pos[ex.maxX * 3]) ex.maxX = v;
            if (py < pos[ex.minY * 3 + 1]) ex.minY = v;
            if (py > pos[ex.maxY * 3 + 1]) ex.maxY = v;
            if (pz < pos[ex.minZ * 3 + 2]) ex.minZ = v;
            if (pz > pos[ex.maxZ * 3 + 2]) ex.maxZ = v;
          }
        }
        for (const ex of boneExtremes.values()) {
          selected.add(ex.minX);
          selected.add(ex.maxX);
          selected.add(ex.minY);
          selected.add(ex.maxY);
          selected.add(ex.minZ);
          selected.add(ex.maxZ);
        }
        for (const v of selected) {
          skinnedSamples.push({
            px: pos[v * 3],
            py: pos[v * 3 + 1],
            pz: pos[v * 3 + 2],
            j0: jnt[v * 4],
            j1: jnt[v * 4 + 1],
            j2: jnt[v * 4 + 2],
            j3: jnt[v * 4 + 3],
            w0: wgt[v * 4],
            w1: wgt[v * 4 + 1],
            w2: wgt[v * 4 + 2],
            w3: wgt[v * 4 + 3],
          });
        }
      }
    }
  }

  return {
    root,
    bones,
    jointNodes,
    inverseBindMatrices,
    skinnedSamples,
    restQuats,
    restPositions,
    clips,
    clipRotBoneSets,
    morphTracks,
  };
}

/** Evaluates exact GPU-equivalent Linear Blend Skinning world-space minY for a loaded rig. */
function computeSkinnedMinY(rig: LoadedRig, bonePalette: Float32Array): number {
  rig.root.updateMatrixWorld(true);
  const tmpMat = new THREE.Matrix4();
  const nJoints = rig.jointNodes.length;
  for (let j = 0; j < nJoints; j++) {
    tmpMat.multiplyMatrices(rig.jointNodes[j].matrixWorld, rig.inverseBindMatrices[j]);
    // Store only row 1 (world Y row: elements 1, 5, 9, 13 in column-major THREE.Matrix4!)
    const e = tmpMat.elements;
    bonePalette[j * 4] = e[1];
    bonePalette[j * 4 + 1] = e[5];
    bonePalette[j * 4 + 2] = e[9];
    bonePalette[j * 4 + 3] = e[13];
  }

  let minY = Infinity;
  const samples = rig.skinnedSamples;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const b0 = s.j0 * 4;
    let y =
      s.w0 *
      (bonePalette[b0] * s.px +
        bonePalette[b0 + 1] * s.py +
        bonePalette[b0 + 2] * s.pz +
        bonePalette[b0 + 3]);
    if (s.w1 > 0) {
      const b1 = s.j1 * 4;
      y +=
        s.w1 *
        (bonePalette[b1] * s.px +
          bonePalette[b1 + 1] * s.py +
          bonePalette[b1 + 2] * s.pz +
          bonePalette[b1 + 3]);
    }
    if (s.w2 > 0) {
      const b2 = s.j2 * 4;
      y +=
        s.w2 *
        (bonePalette[b2] * s.px +
          bonePalette[b2 + 1] * s.py +
          bonePalette[b2 + 2] * s.pz +
          bonePalette[b2 + 3]);
    }
    if (s.w3 > 0) {
      const b3 = s.j3 * 4;
      y +=
        s.w3 *
        (bonePalette[b3] * s.px +
          bonePalette[b3 + 1] * s.py +
          bonePalette[b3 + 2] * s.pz +
          bonePalette[b3 + 3]);
    }
    if (y < minY) minY = y;
  }
  return minY;
}

describe('All-Species Runtime Animation & Crossfade Quality Suite (60 FPS Three.js)', () => {
  describe.each(ALL_SPECIES_IDS)('%s', (speciesId) => {
    const rig = loadRigFromGlb(speciesId);

    it('every clip animates a consistent bone set and has smooth finite morph-target tracks', () => {
      const unionBones = new Set<string>();
      for (const bset of rig.clipRotBoneSets.values()) {
        for (const b of bset) unionBones.add(b);
      }

      const missingSummaries: string[] = [];
      for (const [clipName, bset] of rig.clipRotBoneSets.entries()) {
        const missing = [...unionBones].filter((b) => !bset.has(b));
        if (missing.length > 0) {
          missingSummaries.push(`${clipName} missing [${missing.join(', ')}]`);
        }
      }
      expect(missingSummaries).toEqual([]);

      // Verify all morph-target keyframes are finite and free of jarring single-step jumps
      let worstMorphJump = 0;
      let worstMorphInfo = 'ok';
      for (const mt of rig.morphTracks) {
        const numTargets = Math.max(1, Math.round(mt.values.length / Math.max(1, mt.times.length)));
        for (let i = 0; i < mt.values.length; i++) {
          expect(Number.isFinite(mt.values[i])).toBe(true);
        }
        for (let k = 1; k < mt.times.length; k++) {
          const dt = Math.max(1 / 60, mt.times[k] - mt.times[k - 1]);
          const perFrameScale = 1 / 60 / dt;
          for (let t = 0; t < numTargets; t++) {
            const delta =
              Math.abs(mt.values[k * numTargets + t] - mt.values[(k - 1) * numTargets + t]) * perFrameScale;
            if (delta > worstMorphJump) {
              worstMorphJump = delta;
              worstMorphInfo = `${mt.clipName}:${mt.nodeName}[t${t}]@k${k} delta=${delta.toFixed(3)}/frame`;
            }
          }
        }
      }
      expect(worstMorphJump <= 0.35 ? 'ok' : worstMorphInfo).toBe('ok');
    });

    it('all clips play cleanly at 60 FPS with active procedural overlays (zero snaps, pops, or loop seams)', () => {
      const mixer = new THREE.AnimationMixer(rig.root);
      const overlayBones = rig.bones.filter((b) => PROCEDURAL_OVERLAY_BONES.has(b.name));
      const animQuats = new Map<string, THREE.Quaternion>();
      const overlayQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.11, 0.08, -0.06, 'XYZ'));

      let worstRotDeg = 0;
      let worstRotInfo = 'ok';
      let worstPosCm = 0;
      let worstPosInfo = 'ok';
      let worstSeamDeg = 0;
      let worstSeamInfo = 'ok';

      const dt = 1 / 60;
      for (const [clipName, clip] of rig.clips.entries()) {
        mixer.stopAllAction();
        for (const b of rig.bones) {
          b.quaternion.copy(rig.restQuats.get(b.name)!);
          b.position.copy(rig.restPositions.get(b.name)!);
        }

        const isLoop = LOOPING_CLIPS.has(clipName as DinoClipName);
        const action = mixer.clipAction(clip);
        action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
        action.clampWhenFinished = !isLoop;
        action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        mixer.update(0);

        for (const b of overlayBones) {
          animQuats.set(b.name, b.quaternion.clone());
        }

        const prevQ = new Map<string, THREE.Quaternion>();
        const prevP = new Map<string, THREE.Vector3>();
        const oneCycle = Math.max(1, Math.round(clip.duration * 60));
        const totalFrames = isLoop ? oneCycle * 2 + 4 : oneCycle + 6;

        for (let f = 0; f < totalFrames; f++) {
          // Mirror DinoActor.update(): restore post-mixer animQuat -> mixer.update -> capture -> layer overlays
          for (const b of overlayBones) {
            b.quaternion.copy(animQuats.get(b.name)!);
          }
          mixer.update(dt);
          for (const b of overlayBones) {
            animQuats.get(b.name)!.copy(b.quaternion);
            b.quaternion.multiply(overlayQ);
          }

          if (f > 0) {
            for (const b of rig.bones) {
              const deg = THREE.MathUtils.radToDeg(prevQ.get(b.name)!.angleTo(b.quaternion));
              const cm = prevP.get(b.name)!.distanceTo(b.position) * 100;
              if (deg > worstRotDeg) {
                worstRotDeg = deg;
                worstRotInfo = `${clipName} f${f}/${oneCycle} ${b.name} jumped ${deg.toFixed(1)} deg`;
              }
              if (cm > worstPosCm) {
                worstPosCm = cm;
                worstPosInfo = `${clipName} f${f}/${oneCycle} ${b.name} jumped ${cm.toFixed(2)} cm`;
              }
              if (isLoop && f === oneCycle && deg > worstSeamDeg) {
                worstSeamDeg = deg;
                worstSeamInfo = `${clipName} loop seam ${b.name} jumped ${deg.toFixed(1)} deg`;
              }
            }
          }
          for (const b of rig.bones) {
            prevQ.set(b.name, b.quaternion.clone());
            prevP.set(b.name, b.position.clone());
          }
        }
      }

      expect(worstRotDeg < 25 ? 'ok' : worstRotInfo).toBe('ok');
      expect(worstPosCm < 4.0 ? 'ok' : worstPosInfo).toBe('ok');
      expect(worstSeamDeg < 18 ? 'ok' : worstSeamInfo).toBe('ok');
    });

    it('SmoothClipBlender handles crossfades and rapid mid-blend interruptions with continuous weights and zero bone snaps', () => {
      const mixer = new THREE.AnimationMixer(rig.root);
      const actions = new Map<string, THREE.AnimationAction>();
      for (const [name, clip] of rig.clips.entries()) {
        const action = mixer.clipAction(clip);
        const isLoop = LOOPING_CLIPS.has(name as DinoClipName);
        action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
        action.clampWhenFinished = !isLoop;
        actions.set(name, action);
      }

      const blender = new SmoothClipBlender();
      blender.bind(actions);

      const fadeSec = speciesId === 'ptero_mini' ? 0.22 : 0.16;
      // Build a realistic + adversarial transition schedule covering:
      //  - floor-tap ground transitions (idle <-> walk <-> run <-> curious_tilt)
      //  - rapid 3-way mid-crossfade interruptions (83ms / 5 frames into a 220ms blend!)
      //  - every species clip transitioning from/to idle (including folded <-> spread wings)
      const schedule: Array<{ clip: string; frames: number }> = [
        { clip: 'idle', frames: 20 },
        { clip: 'walk', frames: 5 }, // interrupted mid-crossfade!
        { clip: 'curious_tilt', frames: 5 }, // 3-way interrupted mid-crossfade!
        { clip: 'idle', frames: 6 }, // rapid bounce back to idle while still fading out!
        { clip: 'walk', frames: 18 },
        { clip: 'run', frames: 8 },
        { clip: 'idle', frames: 20 },
      ];
      if (speciesId === 'ptero_mini') {
        schedule.push(
          { clip: 'takeoff', frames: 6 },
          { clip: 'fly_flap', frames: 6 },
          { clip: 'fish_dive_stoop', frames: 18 },
          { clip: 'talon_snatch', frames: 16 },
          { clip: 'fly_flap', frames: 14 },
          { clip: 'fish_dive_stoop', frames: 18 },
          { clip: 'fish_lunge_snap', frames: 14 },
          { clip: 'fish_gulp_soar', frames: 30 },
          { clip: 'fly_glide', frames: 16 },
          { clip: 'idle', frames: 6 },
          { clip: 'fly_flap', frames: 20 },
          { clip: 'land', frames: 16 },
          { clip: 'idle', frames: 20 },
        );
      }
      let clipIdx = 0;
      for (const name of rig.clips.keys()) {
        if (name === 'idle') continue;
        // Alternate full blends (24 frames) and mid-crossfade interrupts (7 frames)
        schedule.push({ clip: name, frames: clipIdx % 3 === 0 ? 7 : 24 });
        schedule.push({ clip: 'idle', frames: clipIdx % 4 === 0 ? 7 : 24 });
        clipIdx++;
      }

      // Start cleanly in idle at weight 1.0
      blender.play('idle', 0, true, 0);
      mixer.update(0);

      const prevQ = new Map<string, THREE.Quaternion>();
      for (const b of rig.bones) prevQ.set(b.name, b.quaternion.clone());

      const bonePalette = new Float32Array(rig.jointNodes.length * 4);
      let worstRotDeg = 0;
      let worstRotInfo = 'ok';
      let worstWeightDrift = 0;
      let worstWeightInfo = 'ok';
      let worstBlendMinY = Infinity;
      let worstBlendMinYInfo = 'ok';
      const dt = 1 / 60;
      let nonce = 1;

      let prevClipName = 'idle';
      let recentAirborneFrames = 0;
      for (let stepIdx = 0; stepIdx < schedule.length; stepIdx++) {
        const step = schedule[stepIdx];
        const isLoop = LOOPING_CLIPS.has(step.clip as DinoClipName);
        if (AIRBORNE_CLIPS.has(step.clip) || AIRBORNE_CLIPS.has(prevClipName)) {
          recentAirborneFrames = 24;
        }
        blender.play(step.clip, fadeSec, isLoop, nonce++);

        for (let f = 0; f < step.frames; f++) {
          blender.step(dt);
          mixer.update(dt);

          const totalWeight = blender.getTotalActiveWeight();
          const wDrift = Math.abs(totalWeight - 1);
          if (wDrift > worstWeightDrift) {
            worstWeightDrift = wDrift;
            worstWeightInfo = `step ${stepIdx} (${prevClipName}->${step.clip}) f${f} totalWeight=${totalWeight.toFixed(4)}`;
          }

          for (const b of rig.bones) {
            const deg = THREE.MathUtils.radToDeg(prevQ.get(b.name)!.angleTo(b.quaternion));
            if (deg > worstRotDeg) {
              worstRotDeg = deg;
              worstRotInfo = `step ${stepIdx} (${prevClipName}->${step.clip}) f${f} ${b.name} jumped ${deg.toFixed(1)} deg`;
            }
            prevQ.set(b.name, b.quaternion.clone());
          }

          if (recentAirborneFrames > 0) {
            recentAirborneFrames--;
          } else {
            const minY = computeSkinnedMinY(rig, bonePalette);
            if (minY < worstBlendMinY) {
              worstBlendMinY = minY;
              worstBlendMinYInfo = `step ${stepIdx} (${prevClipName}->${step.clip}) f${f} minY=${(minY * 1000).toFixed(2)}mm`;
            }
          }
        }
        prevClipName = step.clip;
      }

      expect(worstWeightDrift < 0.015 ? 'ok' : worstWeightInfo).toBe('ok');
      expect(worstRotDeg < 25 ? 'ok' : worstRotInfo).toBe('ok');
      expect(worstBlendMinY >= -0.009 ? 'ok' : worstBlendMinYInfo).toBe('ok');
    });

    it('all non-airborne clips keep skinned feet and body cleanly above floor Y=0 at 60 FPS (zero ground clipping)', () => {
      expect(rig.skinnedSamples.length).toBeGreaterThan(200);
      const mixer = new THREE.AnimationMixer(rig.root);
      const bonePalette = new Float32Array(rig.jointNodes.length * 4);
      const dt = 1 / 60;

      let worstMinY = Infinity;
      let worstInfo = 'ok';

      for (const [clipName, clip] of rig.clips.entries()) {
        if (AIRBORNE_CLIPS.has(clipName)) continue;

        mixer.stopAllAction();
        for (const b of rig.bones) {
          b.quaternion.copy(rig.restQuats.get(b.name)!);
          b.position.copy(rig.restPositions.get(b.name)!);
        }

        const isLoop = LOOPING_CLIPS.has(clipName as DinoClipName);
        const action = mixer.clipAction(clip);
        action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
        action.clampWhenFinished = !isLoop;
        action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        mixer.update(0);

        const totalFrames = Math.max(2, Math.round(clip.duration * 60)) + 2;
        for (let f = 0; f < totalFrames; f++) {
          if (f > 0) mixer.update(dt);
          const minY = computeSkinnedMinY(rig, bonePalette);
          if (minY < worstMinY) {
            worstMinY = minY;
            worstInfo = `${clipName} f${f}/${totalFrames} minY=${(minY * 1000).toFixed(2)}mm`;
          }
        }
      }

      // Every ground/perch clip must stay >= -2.5 mm across every 60 FPS frame!
      expect(worstMinY >= -0.0025 ? 'ok' : worstInfo).toBe('ok');
    });

    it('enforces animation craft guardrails (grounded-pose hover, single-eye wink purity, Trike frill clearance, loop parity)', () => {
      const mixer = new THREE.AnimationMixer(rig.root);
      const bonePalette = new Float32Array(rig.jointNodes.length * 4);
      const dt = 1 / 60;

      // 1. Python is_loop=True parity with DinoActor LOOPING_CLIPS
      const scriptBySpecies: Record<SpeciesId, string> = {
        rex_baby: 'blender/scripts/rex_animations.py',
        ptero_mini: 'blender/scripts/ptero_animations.py',
        trike_baby: 'blender/scripts/trike_animations.py',
        brachio_baby: 'blender/scripts/brachio_animations.py',
      };
      const pySrc = readFileSync(join(REPO_ROOT, scriptBySpecies[speciesId]), 'utf8');
      const blocks = pySrc.split('\n    _build_clip(').slice(1);
      expect(blocks.length).toBeGreaterThanOrEqual(30);
      for (const block of blocks) {
        const nameMatch = /^\s*arm_obj,\s*"([a-z0-9_]+)"/.exec(block);
        if (!nameMatch) continue;
        const pyClip = nameMatch[1];
        const loopMatch = /is_loop=(True|False)/.exec(block);
        const pyIsLoop = loopMatch ? loopMatch[1] === 'True' : false;
        expect(
          LOOPING_CLIPS.has(pyClip as DinoClipName),
          `${speciesId}:${pyClip} is_loop=${pyIsLoop} in Python does not match DinoActor LOOPING_CLIPS`,
        ).toBe(pyIsLoop);
      }

      const eyelidL = rig.bones.find((b) => b.name === 'eyelid_L') ?? null;
      const eyelidR = rig.bones.find((b) => b.name === 'eyelid_R') ?? null;
      const neckBone = rig.bones.find((b) => b.name === 'neck') ?? null;
      const headBone = rig.bones.find((b) => b.name === 'head') ?? null;
      const restEyeL = eyelidL ? rig.restQuats.get('eyelid_L')! : null;
      const restEyeR = eyelidR ? rig.restQuats.get('eyelid_R')! : null;
      const restNeckInv = neckBone ? rig.restQuats.get('neck')!.clone().invert() : null;
      const restHeadInv = headBone ? rig.restQuats.get('head')!.clone().invert() : null;

      // Locate blink_crescent morph target index from GLB JSON
      const glbBuf = readFileSync(join(REPO_ROOT, 'public', SPECIES_REGISTRY[speciesId].modelPath));
      const chunk0Len = glbBuf.readUInt32LE(12);
      const glbJson = JSON.parse(glbBuf.subarray(20, 20 + chunk0Len).toString('utf8')) as {
        meshes?: Array<{ extras?: { targetNames?: string[] } }>;
      };
      let blinkCrescentIdx = -1;
      for (const mesh of glbJson.meshes ?? []) {
        const idx = (mesh.extras?.targetNames ?? []).indexOf('blink_crescent');
        if (idx >= 0) {
          blinkCrescentIdx = idx;
          break;
        }
      }

      const scratchQ1 = new THREE.Quaternion();
      const scratchE1 = new THREE.Euler(0, 0, 0, 'XYZ');

      let worstHoverInfo = 'ok';
      let worstHoverMm = 0;
      let winkError = 'ok';
      let frillError = 'ok';

      for (const [clipName, clip] of rig.clips.entries()) {
        mixer.stopAllAction();
        for (const b of rig.bones) {
          b.quaternion.copy(rig.restQuats.get(b.name)!);
          b.position.copy(rig.restPositions.get(b.name)!);
        }

        const isLoop = LOOPING_CLIPS.has(clipName as DinoClipName);
        const action = mixer.clipAction(clip);
        action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
        action.clampWhenFinished = !isLoop;
        action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
        mixer.update(0);

        // Find morph track for this clip (if any) to sample blink_crescent at each 60 FPS frame
        const morphTrack = rig.morphTracks.find((mt) => mt.clipName === clipName) ?? null;
        const morphCount =
          morphTrack && morphTrack.times.length > 0
            ? Math.round(morphTrack.values.length / morphTrack.times.length)
            : 0;

        const totalFrames = Math.max(2, Math.round(clip.duration * 60));
        const checkHover =
          GROUNDED_STANDING_CLIPS.has(clipName) && !(speciesId === 'ptero_mini' && clipName === 'photo_pose');

        for (let f = 0; f <= totalFrames; f++) {
          if (f > 0) mixer.update(dt);
          const tSec = f * dt;

          // 2. Grounded standing-pose hover guard (catches floating feet!)
          if (checkHover) {
            const minY = computeSkinnedMinY(rig, bonePalette);
            const mm = minY * 1000;
            if (mm > worstHoverMm) {
              worstHoverMm = mm;
              worstHoverInfo = `${clipName} f${f}/${totalFrames} floats +${mm.toFixed(1)}mm off floor`;
            }
          }

          // 3. Single-eye wink purity & DinoActor ambient-blink suppression parity
          if (eyelidL && eyelidR && restEyeL && restEyeR) {
            const degL = THREE.MathUtils.radToDeg(restEyeL.angleTo(eyelidL.quaternion));
            const degR = THREE.MathUtils.radToDeg(restEyeR.angleTo(eyelidR.quaternion));
            if (Math.abs(degL - degR) >= 35) {
              if (!AMBIENT_BLINK_SUPPRESSED_CLIPS.has(clipName as DinoClipName)) {
                winkError = `${clipName} has single-eye wink (L=${degL.toFixed(0)}°/R=${degR.toFixed(0)}°) but is missing from AMBIENT_BLINK_SUPPRESSED_CLIPS`;
              }
              if (morphTrack && blinkCrescentIdx >= 0 && morphCount > blinkCrescentIdx) {
                // Linearly sample blink_crescent at tSec
                let k = 0;
                while (k + 1 < morphTrack.times.length && morphTrack.times[k + 1] < tSec) k++;
                const t0 = morphTrack.times[k];
                const t1 = morphTrack.times[Math.min(k + 1, morphTrack.times.length - 1)];
                const w0 = morphTrack.values[k * morphCount + blinkCrescentIdx];
                const w1 =
                  morphTrack.values[
                    Math.min(k + 1, morphTrack.times.length - 1) * morphCount + blinkCrescentIdx
                  ];
                const alpha = t1 > t0 ? Math.max(0, Math.min(1, (tSec - t0) / (t1 - t0))) : 0;
                const blinkVal = w0 + (w1 - w0) * alpha;
                if (blinkVal > 0.05 && winkError === 'ok') {
                  winkError = `${clipName} f${f} single-eye wink blurred by bilateral blink_crescent=${blinkVal.toFixed(2)}`;
                }
              }
            }
          }

          // 4. Triceratops scalloped-frill backward-pitch clearance guard (roll-decoupled local neck + head X pitch!)
          if (
            speciesId === 'trike_baby' &&
            TRIKE_FRILL_GUARD_CLIPS.has(clipName) &&
            neckBone &&
            headBone &&
            restNeckInv &&
            restHeadInv
          ) {
            scratchQ1.copy(restNeckInv).multiply(neckBone.quaternion);
            scratchE1.setFromQuaternion(scratchQ1, 'XYZ');
            const neckBackDeg = -THREE.MathUtils.radToDeg(scratchE1.x);
            scratchQ1.copy(restHeadInv).multiply(headBone.quaternion);
            scratchE1.setFromQuaternion(scratchQ1, 'XYZ');
            const headBackDeg = -THREE.MathUtils.radToDeg(scratchE1.x);
            const totalBackPitchDeg = neckBackDeg + headBackDeg;
            if (totalBackPitchDeg > 18.0 && frillError === 'ok') {
              frillError = `${clipName} f${f} neck+head pitched -${totalBackPitchDeg.toFixed(1)}° backward (risks scalloped frill pinching into neck/back)`;
            }
          }
        }
      }

      expect(worstHoverMm <= 16.0 ? 'ok' : worstHoverInfo).toBe('ok');
      expect(winkError).toBe('ok');
      expect(frillError).toBe('ok');
    });
  });
});
