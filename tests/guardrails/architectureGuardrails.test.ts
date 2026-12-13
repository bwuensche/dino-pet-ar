import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS } from '../../src/core/domain/species.ts';
import { DESKTOP_SHORTCUTS } from '../../src/core/input/desktopShortcuts.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const PUBLIC_DIR = join(REPO_ROOT, 'public');

function stripJsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function walkTs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('Architecture & LEARNINGS.md Guardrails', () => {
  it('src/core/ (including subdirectories) stays 100% pure TypeScript (zero Three.js or DOM/WebXR dependencies)', () => {
    const coreDir = join(REPO_ROOT, 'src/core');
    const files = walkTs(coreDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must not import three`).not.toMatch(/from\s+['"]three(?:\/|['"])/);
      const codeWithoutStrings = code.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
      expect(codeWithoutStrings, `${file} must not reference browser DOM globals`).not.toMatch(
        /\b(?:window|document|navigator|localStorage|sessionStorage)\b/,
      );
    }
  });

  it('src/xr/sessions/xrSession.ts keeps only local-floor required and uses valid W3C depthTypeRequest enum values', () => {
    const code = stripJsComments(readFileSync(join(REPO_ROOT, 'src/xr/sessions/xrSession.ts'), 'utf8'));
    // Guardrail from docs/LEARNINGS.md: only 'local-floor' in requiredFeatures
    const requiredMatches = [...code.matchAll(/requiredFeatures\s*:\s*\[([^\]]*)\]/g)];
    expect(requiredMatches.length).toBeGreaterThan(0);
    for (const match of requiredMatches) {
      expect(match[1].trim()).toBe("'local-floor'");
    }
    // W3C XRDepthType enum values are 'raw' and 'smooth' — never 'raw-depth' or 'smooth-depth'
    expect(code).not.toContain('raw-depth');
    expect(code).not.toContain('smooth-depth');
    // Three.js must stay >= 0.186 so WebXRManager guards glBinding.getDepthInformation() on gpu-optimized
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const threeVer = pkg.dependencies?.three ?? '';
    const minorMatch = threeVer.match(/0\.(\d+)/);
    expect(minorMatch ? Number(minorMatch[1]) : 0).toBeGreaterThanOrEqual(186);
  });
});

describe('Documentation Freshness & Dev Process Guardrails', () => {
  const REQUIRED_DOC_FILES = [
    'README.md',
    'AGENTS.md',
    '.github/pull_request_template.md',
    'docs/HOW_TO_PLAY.md',
    'docs/DESIGN.md',
    'docs/SPECIES.md',
    'docs/INTERACTIONS.md',
    'docs/CONTROLS.md',
    'docs/ARCHITECTURE.md',
    'docs/ASSET_PIPELINE.md',
    'docs/ROADMAP.md',
    'docs/LEARNINGS.md',
  ] as const;

  it('ships complete player, engineering, and PR process documentation', () => {
    for (const relPath of REQUIRED_DOC_FILES) {
      expect(existsSync(join(REPO_ROOT, relPath)), `Missing required doc file: ${relPath}`).toBe(true);
    }
  });

  it('documents every registered dinosaur species across README, How to Play, Species, Interactions, Controls, and Asset Pipeline', () => {
    const speciesDocs = [
      'README.md',
      'docs/HOW_TO_PLAY.md',
      'docs/SPECIES.md',
      'docs/INTERACTIONS.md',
      'docs/CONTROLS.md',
      'docs/ASSET_PIPELINE.md',
    ];
    for (const relPath of speciesDocs) {
      const content = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      for (const speciesId of ALL_SPECIES_IDS) {
        expect(content, `${relPath} must document species "${speciesId}"`).toContain(speciesId);
      }
    }
  });

  it('documents every Desktop keyboard shortcut from DESKTOP_SHORTCUTS in docs/CONTROLS.md', () => {
    expect(DESKTOP_SHORTCUTS.length).toBeGreaterThanOrEqual(30);
    const controlsDoc = readFileSync(join(REPO_ROOT, 'docs/CONTROLS.md'), 'utf8');
    for (const shortcut of DESKTOP_SHORTCUTS) {
      expect(controlsDoc, `docs/CONTROLS.md must document Desktop shortcut key "${shortcut.key}"`).toContain(
        `| **\`${shortcut.key}\`**`,
      );
    }
  });

  it('keeps Three.js runtime version in README.md, AGENTS.md, and docs/ARCHITECTURE.md synced with package.json', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const threeVer = pkg.dependencies?.three ?? '';
    const minorMatch = threeVer.match(/0\.(\d+)/);
    expect(minorMatch).not.toBeNull();
    const expectedTag = `r${minorMatch![1]}`;

    for (const relPath of ['README.md', 'AGENTS.md', 'docs/ARCHITECTURE.md']) {
      const content = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      expect(content, `${relPath} must mention current Three.js version "${expectedTag}"`).toContain(
        expectedTag,
      );
    }
  });

  it('keeps all relative markdown file links across README.md, AGENTS.md, and docs/*.md valid', () => {
    const markdownFiles = REQUIRED_DOC_FILES.filter((f) => f.endsWith('.md'));
    const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;

    for (const relPath of markdownFiles) {
      const absFile = join(REPO_ROOT, relPath);
      const content = readFileSync(absFile, 'utf8').replace(/```[\s\S]*?```/g, '');
      const baseDir = dirname(absFile);

      for (const match of content.matchAll(linkPattern)) {
        const rawTarget = match[1].trim();
        if (
          rawTarget.startsWith('http://') ||
          rawTarget.startsWith('https://') ||
          rawTarget.startsWith('#') ||
          rawTarget.startsWith('mailto:')
        ) {
          continue;
        }
        const [pathWithoutAnchor] = rawTarget.split('#');
        if (!pathWithoutAnchor) continue;
        const resolvedTarget = resolve(baseDir, pathWithoutAnchor);
        expect(
          existsSync(resolvedTarget),
          `Broken link "${rawTarget}" inside ${relPath} (resolved to ${resolvedTarget})`,
        ).toBe(true);
      }
    }
  });

  it('routes AudioEngine cues through a master soft limiter and DEV-gates traceRecorder uploads', () => {
    const audioCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/audio/audioEngine.ts'), 'utf8'),
    );
    expect(audioCode).toContain('createDynamicsCompressor');
    expect(audioCode).toContain('getOutputNode()');
    const rawDestConnects = audioCode.match(/\.connect\(\s*this\.ctx\.destination\s*\)/g) ?? [];
    // Only the master limiter + fallback masterGain in unlock() may connect directly to ctx.destination
    expect(rawDestConnects.length).toBeLessThanOrEqual(2);

    const traceCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/spatial/traceRecorder.ts'), 'utf8'),
    );
    expect(traceCode).toContain('import.meta.env.DEV');

    const quickRingCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/xrUi/quickRing3D.ts'), 'utf8'),
    );
    expect(quickRingCode).toContain('coreIdx / SLOT_ORDER.length');
  });

  it('enforces Three.js r187 rendering, passthrough canvas, atomic load, flipY=false & shared KTX2 precache guardrails', () => {
    for (const file of walkTs(join(REPO_ROOT, 'src'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must use THREE.Timer instead of deprecated THREE.Clock`).not.toMatch(
        /\bTHREE\.Clock\b/,
      );
      expect(code, `${file} must use THREE.PCFShadowMap instead of removed PCFSoftShadowMap`).not.toMatch(
        /\bPCFSoftShadowMap\b/,
      );
      expect(code, `${file} must never call getDepthSensingMesh() (breaks Quest 3)`).not.toContain(
        'getDepthSensingMesh(',
      );
      expect(code, `${file} must keep ACESFilmicToneMapping (avoid over-bright AgX)`).not.toMatch(
        /\bAgXToneMapping\b/,
      );
      expect(code, `${file} must never use transmission > 0 (extra Quest 3 stereo pass)`).not.toMatch(
        /\btransmission\s*[:=]\s*(?!0(?:\.0+)?\b)/,
      );
    }

    const mainCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/main.ts'), 'utf8'));
    const sessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/app/sessionController.ts'), 'utf8'),
    );
    expect(mainCode).toMatch(/new THREE\.WebGLRenderer\(\{[\s\S]*?\balpha:\s*true\b[\s\S]*?\}\)/);
    expect(mainCode).toContain('renderer.setClearColor(0x000000, 0)');
    expect(mainCode).toContain('THREE.ACESFilmicToneMapping');
    expect(sessionCode).toContain('camera.clearViewOffset()');

    const photoSessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/sessions/photoPlayroomSession.ts'), 'utf8'),
    );
    expect(photoSessionCode).toContain('camera.clearViewOffset()');

    // DinoActor atomic load (await loadAsync BEFORE disposeCurrentModel), no diffuseRoughness, acne-free eyes/membranes
    const actorCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/render/dino/dinoActor.ts'), 'utf8'));
    const loadFnStart = actorCode.indexOf('public async load(');
    expect(loadFnStart).toBeGreaterThan(-1);
    const loadAsyncIdx = actorCode.indexOf('await this.loader.loadAsync(', loadFnStart);
    const disposeIdx = actorCode.indexOf('this.disposeCurrentModel()', loadFnStart);
    expect(loadAsyncIdx).toBeGreaterThan(loadFnStart);
    expect(disposeIdx).toBeGreaterThan(loadAsyncIdx);
    expect(actorCode).not.toMatch(/\bdiffuseRoughness\b/);
    expect(actorCode).toContain('!isEyeballMat');
    expect(actorCode).toContain('!isThinMembraneMat');

    // Runtime TextureLoader maps applied onto Blender glTF meshes must set flipY = false
    const roomActorCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/scene/livingRoomActor.ts'), 'utf8'),
    );
    expect(roomActorCode).toContain('tex.flipY = false');

    // Shared self-hosted KTX2 transcoder path + offline PWA precache
    const gltfLoadersCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/scene/gltfLoaders.ts'), 'utf8'),
    );
    expect(gltfLoadersCode).toContain("setTranscoderPath('./assets/basis/')");
    const swCode = readFileSync(join(PUBLIC_DIR, 'sw.js'), 'utf8');
    expect(swCode).toContain('./assets/basis/basis_transcoder.js');
    expect(swCode).toContain('./assets/basis/basis_transcoder.wasm');
  });

  it('enforces HUD CSS isolation, WebXR dom-overlay beforexrselect & dual-mode dev server ports (5174/5175)', () => {
    const css = readFileSync(join(REPO_ROOT, 'src/style.css'), 'utf8');
    expect(css).toMatch(/\.tool-btn\.hidden\s*\{[^}]*display:\s*none/);
    expect(css).toContain(':xr-overlay');
    expect(css).toMatch(/\.tab-fun-btn\s*\{[^}]*position:\s*sticky/);

    const hudCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/ui/playroomHud.ts'), 'utf8'));
    expect(hudCode).toContain("'beforexrselect'");
    expect(hudCode).toContain('public dispose(');
    const entryCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/ui/entryScreen.ts'), 'utf8'));
    expect(entryCode).toContain('public dispose(');
    expect(entryCode).not.toContain('syncProfileUnlocks');

    const viteCode = stripJsComments(readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8'));
    expect(viteCode).toContain('host: true');
    expect(viteCode).toMatch(/port:\s*disableSsl\s*\?\s*5175\s*:\s*5174/);
  });

  it('enforces centralized GimmickCoordinator teardowns (bans bypassed toys.hide*/clear* & ad-hoc dismiss*IfActive in main.ts & src/app/)', () => {
    const coordCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/gameplay/gimmickCoordinator.ts'), 'utf8'),
    );
    const adapterCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/gimmickAdapter.ts'), 'utf8'),
    );

    // Pure-TS src/core/gameplay/gimmickCoordinator.ts must never import Three.js, DOM, or WebXR
    expect(coordCode).not.toMatch(/from\s+['"]three['"]/);
    expect(coordCode).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);

    // Ban legacy ad-hoc dismissal helpers & direct teardown bypasses across src/main.ts AND every file in src/app/
    const orchestrationFiles = [join(REPO_ROOT, 'src/main.ts'), ...walkTs(join(REPO_ROOT, 'src/app'))];
    expect(orchestrationFiles.length).toBeGreaterThan(1);
    const bannedDirectTeardowns = [
      /toys\.hideBall\s*\(/,
      /toys\.hideTugRope\s*\(/,
      /toys\.clearMelonBowling\s*\(/,
      /toys\.clearXylophone\s*\(/,
      /toys\.clearFlowerRing\s*\(/,
      /toys\.clearHoops\s*\(/,
      /toys\.clearThermal\s*\(/,
      /toys\.hideTreasure\s*\(/,
      /toys\.hideBandInstruments\s*\(/,
      /toys\.hideTambourine\s*\(/,
      /toys\.clearWelcomeGift\s*\(/,
      /toys\.setFireflyActive\s*\(\s*false\s*\)/,
      /bubbleSim\.clear\s*\(/,
      /snowballSim\.clearAll\s*\(/,
    ];
    for (const file of orchestrationFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must not reintroduce dismissFetchBallIfActive`).not.toMatch(
        /\bdismissFetchBallIfActive\b/,
      );
      expect(code, `${file} must not reintroduce dismissTugRopeIfActive`).not.toMatch(
        /\bdismissTugRopeIfActive\b/,
      );
      expect(code, `${file} must not reintroduce dismissOngoingGimmicksForBedtime`).not.toMatch(
        /\bdismissOngoingGimmicksForBedtime\b/,
      );
      for (const re of bannedDirectTeardowns) {
        expect(code, `${file} must route ${re.source} through GimmickCoordinator`).not.toMatch(re);
      }
    }

    // Confirm production adapter owns the exhaustive teardown table
    expect(adapterCode).toContain('Record<GimmickId, (reason: DismissReason) => void>');
  });

  it('enforces layer boundaries, zero-GC render hot loops, audio setTimeout ban, Quest thermal caps & skin/light ceilings', () => {
    // 1. Strict layer direction: src/ui/ is DOM-only (zero Three.js, zero render/app/dev/sim), src/render/ never imports ui/xr/app/dev/sim
    for (const file of walkTs(join(REPO_ROOT, 'src/ui'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} (src/ui/) must stay DOM-only with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(
        code,
        `${file} (src/ui/) must not import src/render/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:render|app|dev|sim)\//);
    }
    for (const file of walkTs(join(REPO_ROOT, 'src/render'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(
        code,
        `${file} (src/render/) must not import src/ui/, src/xr/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:ui|xr|app|dev|sim)\//);
    }

    // 2. Zero per-frame Three.js math/raycaster allocations inside hot-loop update*/sync*/step* methods in src/render/ & src/app/playroomLoop.ts
    const hotAllocRe = /\bnew\s+THREE\.(?:Vector[234]|Quaternion|Matrix[34]|Euler|Box3|Color|Raycaster)\b/;
    const hotMethodStartRe =
      /^\s{2}(?:public|private|protected)?\s*(?:async\s+)?(?:update|sync|step)\w*\s*\(/;
    const hotLoopAllocs: string[] = [];
    for (const file of [
      ...walkTs(join(REPO_ROOT, 'src/render')),
      join(REPO_ROOT, 'src/app/playroomLoop.ts'),
    ]) {
      const lines = stripJsComments(readFileSync(file, 'utf8')).split('\n');
      let inHot = false;
      let sawOpeningBrace = false;
      let braceDepth = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const noStrings = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
        if (!inHot && hotMethodStartRe.test(line)) {
          inHot = true;
          sawOpeningBrace = false;
          braceDepth = 0;
        }
        if (inHot) {
          for (const ch of noStrings) {
            if (ch === '{') {
              braceDepth++;
              sawOpeningBrace = true;
            } else if (ch === '}') {
              braceDepth--;
            }
          }
          if (hotAllocRe.test(noStrings)) {
            hotLoopAllocs.push(`${file}:${i + 1}: ${line.trim()}`);
          }
          if (sawOpeningBrace && braceDepth <= 0) {
            inHot = false;
          }
        }
      }
    }
    expect(
      hotLoopAllocs,
      'Hot-loop Three.js allocations found in src/render/ or src/app/playroomLoop.ts',
    ).toEqual([]);

    // 3. AudioEngine & modular audio cue packs must never use setTimeout/setInterval, and cue packs must never allocate AudioBuffers or bypass master bus
    const audioFiles = walkTs(join(REPO_ROOT, 'src/render/audio'));
    const audioPackFiles = audioFiles.filter((f) => {
      const name = basename(f);
      return name !== 'audioEngine.ts' && name !== 'audioInstruments.ts';
    });
    for (const file of audioFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must use WebAudio clock scheduling, never setTimeout`).not.toMatch(
        /\bsetTimeout\s*\(/,
      );
      expect(code, `${file} must use WebAudio clock scheduling, never setInterval`).not.toMatch(
        /\bsetInterval\s*\(/,
      );
    }
    for (const file of audioPackFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must reuse pre-baked noiseBuffer instead of createBuffer()`).not.toMatch(
        /\bcreateBuffer\s*\(/,
      );
      expect(code, `${file} must route through AudioBusContext, never .destination`).not.toMatch(
        /\.destination\b/,
      );
    }

    // 4. Biological skin membrane ceilings (<= 0.35 SSS, <= 0.55 backlit) & near-ground PointLight caps (decay = 1.0, intensity <= 0.34)
    const profilesCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/dino/speciesRenderProfiles.ts'), 'utf8'),
    );
    const sssMatches = [...profilesCode.matchAll(/membraneSssStrength:\s*([\d.]+)/g)];
    const backMatches = [...profilesCode.matchAll(/membraneBackStrength:\s*([\d.]+)/g)];
    expect(sssMatches.length, 'Expected membraneSssStrength profile entries').toBeGreaterThan(0);
    expect(backMatches.length, 'Expected membraneBackStrength profile entries').toBeGreaterThan(0);
    for (const m of sssMatches) {
      expect(Number(m[1]), 'membraneSssStrength must stay <= 0.35').toBeLessThanOrEqual(0.35);
    }
    for (const m of backMatches) {
      expect(Number(m[1]), 'membraneBackStrength must stay <= 0.55').toBeLessThanOrEqual(0.55);
    }
    const toyFiles = walkTs(join(REPO_ROOT, 'src/render/toys'));
    const pointLights: RegExpExecArray[] = [];
    for (const file of toyFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      for (const m of code.matchAll(
        /new\s+THREE\.PointLight\(\s*[^,]+,\s*([\d.]+),\s*[\d.]+,\s*([\d.]+)\s*\)/g,
      )) {
        pointLights.push(m);
      }
    }
    expect(pointLights.length).toBeGreaterThan(0);
    for (const m of pointLights) {
      expect(Number(m[1]), 'Near-ground PointLight intensity must stay <= 0.34').toBeLessThanOrEqual(0.34);
      expect(Number(m[2]), 'Near-ground PointLight decay must be 1.0').toBe(1.0);
    }

    // 5. Global TextureLoader flipY = false, RoomEnvironment .dispose(), & InstancedMesh disposal audit
    const missingFlipY: string[] = [];
    const missingRoomEnvDispose: string[] = [];
    const missingInstancedDispose: string[] = [];
    for (const file of walkTs(join(REPO_ROOT, 'src'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      if (code.includes('TextureLoader') && !code.includes('flipY = false')) {
        missingFlipY.push(file);
      }
      if (code.includes('new RoomEnvironment(') && !code.includes('.dispose()')) {
        missingRoomEnvDispose.push(file);
      }
      if (
        code.includes('new THREE.InstancedMesh(') &&
        code.includes('.geometry.dispose()') &&
        !code.includes('instanceof THREE.InstancedMesh') &&
        !/\binstancedMesh\.dispose\s*\(/.test(code)
      ) {
        missingInstancedDispose.push(file);
      }
    }
    expect(missingFlipY, 'Files using TextureLoader must set flipY = false for glTF UVs').toEqual([]);
    expect(missingRoomEnvDispose, 'Files instantiating RoomEnvironment must call .dispose()').toEqual([]);
    expect(
      missingInstancedDispose,
      'Files disposing geometry alongside InstancedMesh must call InstancedMesh.dispose()',
    ).toEqual([]);

    // 6. Quest 3 foveation, shader precompile, mobile AR thermal caps & iOS motion permission ordering
    const mainCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/main.ts'), 'utf8'));
    const sessionCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/app/sessionController.ts'), 'utf8'),
    );
    expect(sessionCode).toContain('setFoveation(0.75)');
    expect(mainCode).toContain('compileAsync(');
    expect(sessionCode).toContain('Math.min(window.devicePixelRatio, 1.5)');

    const camArCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/xr/sessions/cameraArSession.ts'), 'utf8'),
    );
    expect(camArCode).toMatch(/height:\s*\{\s*ideal:\s*720\s*\}/);
    const reqPermIdx = camArCode.indexOf('this.requestMotionPermission()');
    const getUserMediaIdx = camArCode.indexOf('navigator.mediaDevices.getUserMedia(');
    expect(reqPermIdx).toBeGreaterThan(-1);
    expect(getUserMediaIdx).toBeGreaterThan(reqPermIdx);

    // 7. saveStore.ts preserves every PetRosterSave field via satisfies Required<PetRosterSave>
    const saveCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/persistence/saveStore.ts'), 'utf8'),
    );
    const satisfiesMatches = saveCode.match(/satisfies\s+Required<PetRosterSave>/g) ?? [];
    expect(satisfiesMatches.length).toBeGreaterThanOrEqual(2);

    // 8. src/core/brain/* (including petBrain.ts & facialMorphSolver.ts) remain 100% pure TS, zero Map/Set hot allocations, and exhaustive
    const brainFiles = walkTs(join(REPO_ROOT, 'src/core/brain'));
    expect(brainFiles.length).toBeGreaterThanOrEqual(11);
    for (const file of brainFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must stay pure TS with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(code, `${file} must stay DOM/WebXR-free`).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);
      expect(code, `${file} must avoid Map/Set allocations in brain hot paths`).not.toMatch(
        /\bnew\s+(?:Map|Set)\s*\(/,
      );
    }
    const registryCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/brain/stateRegistry.ts'), 'utf8'),
    );
    expect(registryCode).toContain('STATE_HANDLERS: Record<BrainState, StateStepFn>');
    expect(registryCode).toContain('CLEAR_GIMMICK_HANDLERS: Record<');
  });
});
