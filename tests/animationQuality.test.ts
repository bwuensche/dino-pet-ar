import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS, SPECIES_REGISTRY, type SpeciesId } from '../src/core/species.ts';
import type { DinoClipName } from '../src/core/petBrain.ts';
import { LOOPING_CLIPS } from '../src/render/dinoActor.ts';
import { SmoothClipBlender } from '../src/render/smoothClipBlender.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..');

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

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
}

interface GltfBufferView {
  byteOffset?: number;
  byteLength: number;
}

interface GltfNode {
  name?: string;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  mesh?: number;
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
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  animations: GltfAnimation[];
}

interface LoadedRig {
  root: THREE.Group;
  bones: THREE.Object3D[];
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
    const off = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const ncomp = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4;
    const out = new Float32Array(acc.count * ncomp);
    for (let i = 0; i < acc.count * ncomp; i++) {
      out[i] = buf.readFloatLE(off + i * 4);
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

  return { root, bones, restQuats, restPositions, clips, clipRotBoneSets, morphTracks };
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

      let worstRotDeg = 0;
      let worstRotInfo = 'ok';
      let worstWeightDrift = 0;
      let worstWeightInfo = 'ok';
      const dt = 1 / 60;
      let nonce = 1;

      let prevClipName = 'idle';
      for (let stepIdx = 0; stepIdx < schedule.length; stepIdx++) {
        const step = schedule[stepIdx];
        const isLoop = LOOPING_CLIPS.has(step.clip as DinoClipName);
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
        }
        prevClipName = step.clip;
      }

      expect(worstWeightDrift < 0.015 ? 'ok' : worstWeightInfo).toBe('ok');
      expect(worstRotDeg < 25 ? 'ok' : worstRotInfo).toBe('ok');
    });
  });
});
