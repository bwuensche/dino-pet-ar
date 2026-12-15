import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SPECIES_IDS } from '../../src/core/domain/species.ts';
import { DESKTOP_SHORTCUTS } from '../../src/core/input/desktopShortcuts.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const PUBLIC_DIR = join(REPO_ROOT, 'public');

function stripJsComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function walkExt(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkExt(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

function walkTs(dir: string): string[] {
  return walkExt(dir, '.ts');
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
    'CONTEXT.md',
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

  it('keeps all relative markdown file links across README.md, AGENTS.md, CONTEXT.md, docs/**/*.md, and .agents/skills/**/*.md valid', () => {
    const skillMdFiles = walkExt(join(REPO_ROOT, '.agents/skills'), '.md').map((abs) =>
      toPosix(relative(REPO_ROOT, abs)),
    );
    const adrMdFiles = walkExt(join(REPO_ROOT, 'docs/adr'), '.md').map((abs) =>
      toPosix(relative(REPO_ROOT, abs)),
    );
    expect(
      skillMdFiles.length,
      'Expected project skill markdown files under .agents/skills/',
    ).toBeGreaterThan(0);
    expect(adrMdFiles.length, 'Expected ADR markdown files under docs/adr/').toBeGreaterThan(0);
    const markdownFiles = [
      ...REQUIRED_DOC_FILES.filter((f) => f.endsWith('.md')),
      ...adrMdFiles,
      ...skillMdFiles,
    ];
    const linkPattern = /!?\[[^\]]*\]\(([^)]+)\)/g;
    let checkedLinkCount = 0;

    for (const relPath of markdownFiles) {
      const absFile = join(REPO_ROOT, relPath);
      const content = readFileSync(absFile, 'utf8')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`+[^`\n]*`+/g, '');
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
        checkedLinkCount += 1;
        const resolvedTarget = resolve(baseDir, pathWithoutAnchor);
        expect(
          existsSync(resolvedTarget),
          `Broken link "${rawTarget}" inside ${relPath} (resolved to ${resolvedTarget})`,
        ).toBe(true);
      }
    }
    expect(checkedLinkCount).toBeGreaterThan(50);
  });

  it('enforces sequential NNNN-slug.md naming and valid structure across docs/adr/', () => {
    const adrDir = join(REPO_ROOT, 'docs/adr');
    const files = readdirSync(adrDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => e.name);
    files.sort();
    expect(files.length, 'Expected ADRs under docs/adr/').toBeGreaterThanOrEqual(1);

    const adrNameRe = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
    for (let i = 0; i < files.length; i++) {
      const name = files[i];
      const match = name.match(adrNameRe);
      expect(match, `ADR filename "${name}" must match NNNN-kebab-slug.md`).not.toBeNull();
      const expectedNum = String(i + 1).padStart(4, '0');
      expect(match![1], `ADR numbering must be sequential without gaps or duplicates (${name})`).toBe(
        expectedNum,
      );
      const body = readFileSync(join(adrDir, name), 'utf8').trim();
      const lines = body.split('\n').filter((l) => l.trim().length > 0);
      expect(lines[0], `${name} must begin with an H1 title`).toMatch(/^#\s+\S+/);
      expect(lines.length, `${name} must include a decision rationale paragraph`).toBeGreaterThanOrEqual(2);
    }
  });

  it('enforces zero-network client-only privacy across src/ (ADR-0006) and routes AudioEngine cues through a master soft limiter', () => {
    const networkCallRe =
      /\b(?:fetch\s*\(|XMLHttpRequest\b|sendBeacon\s*\(|new\s+WebSocket\s*\(|new\s+EventSource\s*\()/;
    const unexpectedNetworkFiles: string[] = [];
    for (const abs of walkTs(join(REPO_ROOT, 'src'))) {
      const rel = toPosix(relative(REPO_ROOT, abs));
      const code = stripJsComments(readFileSync(abs, 'utf8'));
      if (networkCallRe.test(code) && rel !== 'src/xr/spatial/traceRecorder.ts') {
        unexpectedNetworkFiles.push(rel);
      }
    }
    expect(
      unexpectedNetworkFiles,
      'Production src/ must stay 100% client-side with zero network calls outside DEV-gated traceRecorder.ts (ADR-0006)',
    ).toEqual([]);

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
    const modalShellCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/ui/modals/modalShell.ts'), 'utf8'),
    );
    expect(modalShellCode).toContain("'beforexrselect'");
    expect(hudCode).toContain('attachXrDomOverlayGuard(');
    expect(hudCode).toContain('public dispose(');
    expect(hudCode).toContain('public setActiveLayout(');
    expect(hudCode).toContain('public getHandheldOverlayRoot(');

    // Single Playroom HUD seam & PlayroomRuntime port hygiene: no dual HUDs, no getBindings() closure bags, no raw DOM overlays in src/app/
    for (const file of [join(REPO_ROOT, 'src/main.ts'), ...walkTs(join(REPO_ROOT, 'src/app'))]) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must use unified PlayroomHud instead of dual desktopHud/handheldHud`).not.toMatch(
        /\b(?:desktopHud|handheldHud|getDesktopHud|getHandheldHud)\b/,
      );
      expect(
        code,
        `${file} must use PlayroomRuntime ports instead of getBindings() closure bags`,
      ).not.toMatch(/\bgetBindings\s*\(/);
      expect(code, `${file} must route transient overlays through src/ui/screenOverlays.ts`).not.toMatch(
        /photo-flash-overlay|frost-splash-overlay/,
      );
    }

    const entryCode = stripJsComments(readFileSync(join(REPO_ROOT, 'src/ui/entryScreen.ts'), 'utf8'));
    expect(entryCode).toContain('public dispose(');
    expect(entryCode).not.toContain('syncProfileUnlocks');

    const viteCode = stripJsComments(readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8'));
    expect(viteCode).toContain('host: true');
    expect(viteCode).toMatch(/port:\s*disableSsl\s*\?\s*5175\s*:\s*5174/);
  });

  it('enforces centralized GimmickCoordinator teardowns (narrows ToyManager to dismissGimmick & bans bypasses in main.ts & src/app/)', () => {
    const coordCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/gameplay/gimmickCoordinator.ts'), 'utf8'),
    );
    const adapterCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/gimmickAdapter.ts'), 'utf8'),
    );
    const toyManagerCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/render/toys/toyManager.ts'), 'utf8'),
    );

    // Pure-TS src/core/gameplay/gimmickCoordinator.ts must never import Three.js, DOM, or WebXR
    expect(coordCode).not.toMatch(/from\s+['"]three['"]/);
    expect(coordCode).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);

    // Narrowed ToyManager must expose ONLY `dismissGimmick(id: GimmickId)` — never the 11 legacy per-toy public teardown pass-throughs
    expect(toyManagerCode).toMatch(/public\s+dismissGimmick\s*\(\s*id:\s*GimmickId\s*\)/);
    const removedToyManagerTeardowns = [
      'clearThermal',
      'clearHoops',
      'hideTreasure',
      'hideBall',
      'hideTambourine',
      'hideBandInstruments',
      'clearMelonBowling',
      'clearXylophone',
      'clearWelcomeGift',
      'clearFlowerRing',
      'hideTugRope',
    ];
    for (const method of removedToyManagerTeardowns) {
      expect(
        toyManagerCode,
        `ToyManager must not re-expose public teardown pass-through ${method}()`,
      ).not.toMatch(new RegExp(`public\\s+${method}\\s*\\(`));
    }

    // Ban legacy ad-hoc dismissal helpers & direct teardown bypasses across src/main.ts AND every file in src/app/
    const orchestrationFiles = [join(REPO_ROOT, 'src/main.ts'), ...walkTs(join(REPO_ROOT, 'src/app'))];
    expect(orchestrationFiles.length).toBeGreaterThan(1);
    const bannedDirectTeardowns = [
      /toys\.dismissGimmick\s*\(/,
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
      /toySims\.clearAll\s*\(/,
      /toySims\.clearGimmick\s*\(/,
      /\.bubbles\.clear\s*\(/,
      /\.snowball\.clearAll\s*\(/,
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

    // Confirm production adapter owns the exhaustive teardown table and routes through toys.dismissGimmick()
    expect(adapterCode).toContain('Record<GimmickId, (reason: DismissReason) => void>');
    expect(adapterCode).toContain('toys.dismissGimmick(');
  });

  it('enforces layer boundaries, zero-GC render hot loops, audio setTimeout ban, Quest thermal caps & skin/light ceilings', () => {
    // 1. Strict layer direction: src/ui/ is DOM-only (zero Three.js, zero xr/render/app/dev/sim), src/render/ never imports ui/xr/app/dev/sim, src/xr/ never imports render/ui/app/dev/sim
    for (const file of walkTs(join(REPO_ROOT, 'src/ui'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} (src/ui/) must stay DOM-only with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(
        code,
        `${file} (src/ui/) must not import src/xr/, src/render/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:xr|render|app|dev|sim)\//);
    }
    for (const file of walkTs(join(REPO_ROOT, 'src/render'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(
        code,
        `${file} (src/render/) must not import src/ui/, src/xr/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:ui|xr|app|dev|sim)\//);
      expect(
        code,
        `${file} must route animation transitions through SmoothClipBlender instead of Three.js fadeOut()/crossFadeTo() (ADR-0007)`,
      ).not.toMatch(/\.(?:fadeOut|crossFadeTo)\s*\(/);
    }
    for (const file of walkTs(join(REPO_ROOT, 'src/xr'))) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(
        code,
        `${file} (src/xr/) must not import src/render/, src/ui/, src/app/, src/dev/, or src/sim/`,
      ).not.toMatch(/from\s+['"](?:\.\.\/)+(?:render|ui|app|dev|sim)\//);
    }

    // 2. Zero per-frame Three.js math/raycaster allocations inside hot-loop update*/sync*/step* methods in src/render/, src/xr/{spatial,sessions}/, & src/app/{playroomLoop,sessionController}.ts
    const hotAllocRe =
      /\bnew\s+THREE\.(?:Vector[234]|Quaternion|Matrix[34]|Euler|Box3|Color|Raycaster|Sphere|Ray|Plane)\b/;
    const hotMethodStartRe =
      /^\s{2}(?:public|private|protected)?\s*(?:async\s+)?(?:update|sync|step)\w*\s*\(/;
    const hotLoopAllocs: string[] = [];
    for (const file of [
      ...walkTs(join(REPO_ROOT, 'src/render')),
      ...walkTs(join(REPO_ROOT, 'src/xr/spatial')),
      ...walkTs(join(REPO_ROOT, 'src/xr/sessions')),
      join(REPO_ROOT, 'src/app/playroomLoop.ts'),
      join(REPO_ROOT, 'src/app/sessionController.ts'),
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
      'Hot-loop Three.js allocations found in src/render/, src/xr/{spatial,sessions}/, or src/app/{playroomLoop,sessionController}.ts',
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
    expect(sessionCode).toContain('resolveTargetPixelRatio(');
    expect(sessionCode).toContain('setFramebufferScaleFactor(');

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

    // 8. src/core/brain/*, src/core/sims/*, and src/core/navigation/* runtime hot paths stay 100% pure TS with zero Map/Set hot allocations
    const mapSetAllocRe = /\bnew\s+(?:Map|Set)\s*[(<]/;
    const indentedMapSetAllocRe = /^\s{2,}.*\bnew\s+(?:Map|Set)\s*[(<]/;
    const brainFiles = [
      ...walkTs(join(REPO_ROOT, 'src/core/brain')),
      ...walkTs(join(REPO_ROOT, 'src/core/mind')),
    ];
    expect(brainFiles.length).toBeGreaterThanOrEqual(18);
    const brainHotMapSetAllocs: string[] = [];
    for (const file of brainFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must stay pure TS with zero Three.js imports`).not.toMatch(
        /from\s+['"]three(?:\/|['"])/,
      );
      expect(code, `${file} must stay DOM/WebXR-free`).not.toMatch(/\b(window|document|XRSession|XRFrame)\b/);
      const lines = code.split('\n');
      for (let i = 0; i < lines.length; i++) {
        // Module-level static clip Sets (e.g. AMBIENT_BLINK_SUPPRESSED_CLIPS) are allowed; function/method-body Map/Set allocations are banned!
        if (indentedMapSetAllocRe.test(lines[i])) {
          brainHotMapSetAllocs.push(`${file}:${i + 1}: ${lines[i].trim()}`);
        }
      }
    }
    expect(
      brainHotMapSetAllocs,
      'Must not allocate Map/Set inside src/core/brain/ runtime functions',
    ).toEqual([]);
    const simFiles = walkTs(join(REPO_ROOT, 'src/core/sims'));
    expect(simFiles.length).toBeGreaterThanOrEqual(6);
    for (const file of simFiles) {
      const code = stripJsComments(readFileSync(file, 'utf8'));
      expect(code, `${file} must avoid Map/Set allocations in sim hot paths`).not.toMatch(mapSetAllocRe);
    }
    const navFiles = walkTs(join(REPO_ROOT, 'src/core/navigation'));
    expect(navFiles.length).toBeGreaterThanOrEqual(7);
    const navHotMapSetAllocs: string[] = [];
    for (const file of navFiles) {
      const lines = stripJsComments(readFileSync(file, 'utf8')).split('\n');
      for (let i = 0; i < lines.length; i++) {
        // Module-level static label Sets are allowed; function/method-body Map/Set allocations are banned!
        if (indentedMapSetAllocRe.test(lines[i])) {
          navHotMapSetAllocs.push(`${file}:${i + 1}: ${lines[i].trim()}`);
        }
      }
    }
    expect(
      navHotMapSetAllocs,
      'Must not allocate Map/Set inside src/core/navigation/ runtime functions',
    ).toEqual([]);
    const registryCode = stripJsComments(
      readFileSync(join(REPO_ROOT, 'src/core/brain/stateRegistry.ts'), 'utf8'),
    );
    expect(registryCode).toContain('STATE_SPECS: Record<BrainState, StateSpec>');
    expect(registryCode).toContain('CLEAR_GIMMICK_HANDLERS: Record<');
  });
});

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function walkDirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [dir];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      out.push(...walkDirs(join(dir, entry.name)));
    }
  }
  return out;
}

function findStronglyConnectedComponents(graph: Map<string, Set<string>>): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  const strongConnect = (node: string): void => {
    indices.set(node, index);
    lowlink.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);

    const neighbors = graph.get(node);
    if (neighbors) {
      for (const next of neighbors) {
        if (!indices.has(next)) {
          strongConnect(next);
          lowlink.set(node, Math.min(lowlink.get(node)!, lowlink.get(next)!));
        } else if (onStack.has(next)) {
          lowlink.set(node, Math.min(lowlink.get(node)!, indices.get(next)!));
        }
      }
    }

    if (lowlink.get(node) === indices.get(node)) {
      const comp: string[] = [];
      let w = '';
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== node);
      if (comp.length > 1) {
        comp.sort();
        sccs.push(comp);
      }
    }
  };

  const sortedNodes = [...graph.keys()];
  sortedNodes.sort();
  for (const node of sortedNodes) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }
  return sccs;
}

function extractRelativeSpecifiers(source: string): string[] {
  const code = stripJsComments(source);
  const specs: string[] = [];
  // Separate non-overlapping patterns so statements cannot cross `;` boundaries:
  // 1) `import/export ... from '...'`, 2) bare side-effect `import '...'`, 3) dynamic `import('...')`
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[^;'"]*\s+from\s+['"](\.[^'"]+)['"]/g,
    /\bimport\s+['"](\.[^'"]+)['"]/g,
    /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) {
      specs.push(m[1]);
    }
  }
  return specs;
}

function extractMethodBody(source: string, methodStartRe: RegExp): string | null {
  const lines = stripJsComments(source).split('\n');
  let startIdx = -1;
  let sawOpeningBrace = false;
  let braceDepth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (startIdx < 0) {
      if (!methodStartRe.test(line)) continue;
      startIdx = i;
    }
    const noStrings = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
    for (const ch of noStrings) {
      if (ch === '{') {
        braceDepth++;
        sawOpeningBrace = true;
      } else if (ch === '}') {
        braceDepth--;
      }
    }
    if (sawOpeningBrace && braceDepth <= 0) {
      return lines.slice(startIdx, i + 1).join('\n');
    }
  }
  return null;
}

describe('Folder Architecture, DAG, Naming, Lifecycle & Test-Tree Guardrails', () => {
  it('enforces max directory depth <= 3, root hygiene, zero index.ts barrels, max 14 files/dir, and strict naming taxonomy', () => {
    const srcRoot = join(REPO_ROOT, 'src');
    const allSrcFiles = walkTs(srcRoot);
    expect(allSrcFiles.length).toBeGreaterThan(100);

    // 1. Max depth <= 3 (src/<layer>/<domain>/<file>.ts) & zero anonymous index.ts barrels
    for (const abs of allSrcFiles) {
      const relFromSrc = toPosix(relative(srcRoot, abs));
      const segments = relFromSrc.split('/');
      expect(segments.length, `${relFromSrc} exceeds max folder depth <= 3 under src/`).toBeLessThanOrEqual(
        3,
      );
      expect(basename(abs), `${relFromSrc} must not use an anonymous index.ts barrel`).not.toBe('index.ts');
    }

    // 2. Root hygiene: zero stray .ts files in src/core/ & src/render/; src/xr/ root allows ONLY inputAdapter.ts
    const listRootTs = (relDir: string): string[] => {
      const names = readdirSync(join(REPO_ROOT, relDir), { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.ts'))
        .map((e) => e.name);
      names.sort();
      return names;
    };

    expect(listRootTs('src/core'), 'src/core/ root must contain zero stray .ts files').toEqual([]);
    expect(listRootTs('src/render'), 'src/render/ root must contain zero stray .ts files').toEqual([]);
    expect(listRootTs('src/xr'), 'src/xr/ root must contain only inputAdapter.ts').toEqual([
      'inputAdapter.ts',
    ]);

    // 3. Strict naming suffix gates per folder
    for (const name of listRootTs('src/core/persistence')) {
      expect(name, `src/core/persistence/${name} must end with Store.ts`).toMatch(/Store\.ts$/);
    }
    for (const name of listRootTs('src/core/sims')) {
      expect(name, `src/core/sims/${name} must be toyPhysics.ts or end with Sim.ts`).toMatch(
        /^(?:toyPhysics|.*Sim)\.ts$/,
      );
    }
    for (const name of listRootTs('src/render/xrUi')) {
      expect(name, `src/render/xrUi/${name} must end with 3D.ts`).toMatch(/3D\.ts$/);
    }
    for (const name of listRootTs('src/render/audio')) {
      expect(
        name,
        `src/render/audio/${name} must be audioEngine.ts, audioInstruments.ts, types.ts, or end with Cues.ts`,
      ).toMatch(/^(?:audioEngine|audioInstruments|types|.*Cues)\.ts$/);
    }

    // 4. Max files per directory under src/ <= 14
    for (const dir of walkDirs(srcRoot)) {
      const filesInDir = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
      const relDir = toPosix(relative(REPO_ROOT, dir));
      expect(
        filesInDir.length,
        `${relDir} has ${filesInDir.length} files (exceeds max 14 files/directory cap)`,
      ).toBeLessThanOrEqual(14);
    }
  });

  it('enforces 0 file-level cycles, 0 domain-folder-level cycles, and 0 unresolved relative imports across src/', () => {
    const srcRoot = join(REPO_ROOT, 'src');
    const allSrcFiles = walkTs(srcRoot).map((f) => toPosix(relative(REPO_ROOT, f)));
    const fileSet = new Set(allSrcFiles);
    const fileGraph = new Map<string, Set<string>>();
    const domainGraph = new Map<string, Set<string>>();
    const unresolved: string[] = [];

    for (const relFile of allSrcFiles) {
      fileGraph.set(relFile, new Set());
      const fromDomain = toPosix(dirname(relFile));
      if (!domainGraph.has(fromDomain)) domainGraph.set(fromDomain, new Set());

      const absFile = join(REPO_ROOT, relFile);
      const specs = extractRelativeSpecifiers(readFileSync(absFile, 'utf8'));
      for (const spec of specs) {
        // Ignore non-TS static asset imports (e.g. ./style.css)
        if (spec.endsWith('.css')) continue;
        const resolvedBase = resolve(dirname(absFile), spec);
        const candidates = spec.endsWith('.ts') ? [resolvedBase] : [resolvedBase, `${resolvedBase}.ts`];
        const foundAbs = candidates.find((c) => existsSync(c));
        if (!foundAbs) {
          unresolved.push(`${relFile} -> ${spec}`);
          continue;
        }
        const targetRel = toPosix(relative(REPO_ROOT, foundAbs));
        if (!fileSet.has(targetRel)) continue;

        fileGraph.get(relFile)!.add(targetRel);

        const toDomain = toPosix(dirname(targetRel));
        if (fromDomain !== toDomain) {
          // Single explicitly documented leaf edge: src/core/navigation/* -> src/core/spatial/obb.ts
          const isAllowedLeafObbEdge =
            fromDomain === 'src/core/navigation' && targetRel === 'src/core/spatial/obb.ts';
          if (!isAllowedLeafObbEdge) {
            if (!domainGraph.has(toDomain)) domainGraph.set(toDomain, new Set());
            domainGraph.get(fromDomain)!.add(toDomain);
          }
        }
      }
    }

    expect(unresolved, 'Unresolved relative imports found in src/').toEqual([]);
    expect(findStronglyConnectedComponents(fileGraph), 'File-level import cycles found in src/').toEqual([]);
    expect(
      findStronglyConnectedComponents(domainGraph),
      'Domain-folder-level import cycles found in src/',
    ).toEqual([]);
  });

  it('enforces src/main.ts <= 620 LOC and soft-cap LOC ratchet across all src/**/*.ts files', () => {
    const mainLoc = readFileSync(join(REPO_ROOT, 'src/main.ts'), 'utf8').split('\n').length;
    expect(mainLoc, 'src/main.ts must remain a thin <= 620-LOC composition root').toBeLessThanOrEqual(620);

    const DEFAULT_SOFT_CAP = 950;
    const LEGACY_LARGE_FILE_CAPS: Record<string, number> = {
      'src/app/brainEventRouter.ts': 1545,
      'src/app/companionPool.ts': 1350,
      'src/app/inputDirector.ts': 1920,
      'src/app/playroomActions.ts': 1290,
      'src/app/playroomLoop.ts': 1750,
      'src/app/sessionController.ts': 2220,
      'src/app/xrInteractionController.ts': 1450,
      'src/core/brain/coreStateHandlers.ts': 2485,
      'src/core/brain/flightHandlers.ts': 1275,
      'src/core/brain/petBrain.ts': 1825,
      'src/core/brain/playdateHandlers.ts': 1315,
      'src/core/brain/speciesGimmickHandlers.ts': 990,
      'src/core/brain/types.ts': 1855,
      'src/core/domain/bondingV3.ts': 1180,
      'src/core/gameplay/playdateDirector.ts': 1160,
      'src/core/sims/snowballSim.ts': 1010,
      'src/core/spatial/lightEstimation.ts': 1045,
      'src/core/spatial/photoRoomScanner.ts': 1180,
      'src/core/spatial/spatialMapper.ts': 1325,
      'src/core/spatial/strataGrid.ts': 1235,
      'src/render/audio/audioInstruments.ts': 990,
      'src/render/dino/dinoActor.ts': 1465,
      'src/render/dino/wearableMount.ts': 1000,
      'src/render/scene/eggNestActor.ts': 1685,
      'src/render/scene/livingRoomActor.ts': 1405,
      'src/render/xrUi/thoughtBubble3D.ts': 1070,
      'src/ui/entryScreen.ts': 1080,
      'src/ui/photoPlayroomModal.ts': 1380,
      'src/ui/playroomHud.ts': 2030,
      'src/xr/spatial/roomWorld.ts': 1025,
    };

    const allSrcFiles = walkTs(join(REPO_ROOT, 'src'));
    const existingSet = new Set(allSrcFiles.map((f) => toPosix(relative(REPO_ROOT, f))));

    for (const [relPath, cap] of Object.entries(LEGACY_LARGE_FILE_CAPS)) {
      expect(
        existingSet.has(relPath),
        `Stale entry "${relPath}" in LEGACY_LARGE_FILE_CAPS — remove or update it`,
      ).toBe(true);
      expect(
        cap,
        `LEGACY_LARGE_FILE_CAPS["${relPath}"] (${cap}) must exceed DEFAULT_SOFT_CAP (${DEFAULT_SOFT_CAP})`,
      ).toBeGreaterThan(DEFAULT_SOFT_CAP);
      const actualLoc = readFileSync(join(REPO_ROOT, relPath), 'utf8').split('\n').length;
      expect(
        actualLoc,
        `"${relPath}" is now ${actualLoc} LOC (<= DEFAULT_SOFT_CAP ${DEFAULT_SOFT_CAP}) — remove it from LEGACY_LARGE_FILE_CAPS`,
      ).toBeGreaterThan(DEFAULT_SOFT_CAP);
    }

    for (const abs of allSrcFiles) {
      const relPath = toPosix(relative(REPO_ROOT, abs));
      const loc = readFileSync(abs, 'utf8').split('\n').length;
      const cap = LEGACY_LARGE_FILE_CAPS[relPath] ?? DEFAULT_SOFT_CAP;
      expect(
        loc,
        `${relPath} is ${loc} LOC (exceeds soft cap of ${cap} LOC — decompose into a focused module instead of growing a monolith)`,
      ).toBeLessThanOrEqual(cap);
    }
  });

  it('enforces automatic dispose(), InstancedMesh cleanup, and late-async GLB cancellation guards', () => {
    const srcFiles = walkTs(join(REPO_ROOT, 'src'));
    const lifecycleFileRe =
      /(?:Actor|Renderer|Session|3D|Hud|Modal)\.ts$|^(?:toyManager|roomWorld|particlePool|pwaController|audioEngine)\.ts$/;
    const checkedLifecycleFiles: string[] = [];
    const missingDispose: string[] = [];
    const missingInstancedDispose: string[] = [];
    const missingAsyncCancel: string[] = [];

    for (const abs of srcFiles) {
      const relPath = toPosix(relative(REPO_ROOT, abs));
      const code = stripJsComments(readFileSync(abs, 'utf8'));

      // 1. Every stateful class matching GPU/DOM/Audio/Modal lifecycle suffixes must expose a dispose() method
      if (lifecycleFileRe.test(basename(abs)) && /\bexport\s+class\b/.test(code)) {
        checkedLifecycleFiles.push(relPath);
        if (!/^\s*(?:public\s+)?dispose\s*\(/m.test(code)) {
          missingDispose.push(relPath);
        }
      }

      // 2. Every file constructing new THREE.InstancedMesh must dispose its instance buffers
      if (code.includes('new THREE.InstancedMesh(')) {
        const disposesInstanced =
          code.includes('disposeObject3DTree(') ||
          code.includes('instanceof THREE.InstancedMesh') ||
          /\b\w*inst(?:anced)?\w*\s*\.\s*dispose\s*\(\s*\)/i.test(code);
        if (!disposesInstanced) {
          missingInstancedDispose.push(relPath);
        }
      }

      // 3. Every stateful consumer file loading a GLB via loadAsync() / loader.load() must track a `disposed` cancellation flag
      if (
        relPath !== 'src/render/scene/gltfLoaders.ts' &&
        /(?:loader|Loader|gltf|Gltf)[^\n]*\.(?:loadAsync|load)\s*\(|\bloadAsync\s*\(/.test(code)
      ) {
        if (!/\bdisposed\b/.test(code)) {
          missingAsyncCancel.push(relPath);
        }
      }
    }

    expect(
      missingDispose,
      'Stateful GPU/DOM/Audio/Modal lifecycle classes missing a dispose() method',
    ).toEqual([]);
    expect(checkedLifecycleFiles).toContain('src/ui/pwaController.ts');
    expect(checkedLifecycleFiles).toContain('src/render/audio/audioEngine.ts');
    const uiModalFiles = walkTs(join(REPO_ROOT, 'src/ui/modals'))
      .map((abs) => toPosix(relative(REPO_ROOT, abs)))
      .filter((rel) => rel.endsWith('Modal.ts'));
    expect(uiModalFiles.length).toBeGreaterThanOrEqual(5);
    for (const modalFile of uiModalFiles) {
      expect(
        checkedLifecycleFiles,
        `${modalFile} must be covered by the dispose() lifecycle guardrail`,
      ).toContain(modalFile);
    }
    expect(
      missingInstancedDispose,
      'Files constructing new THREE.InstancedMesh without disposing instance buffers',
    ).toEqual([]);
    expect(
      missingAsyncCancel,
      'Files loading GLBs via loadAsync()/.load() must track a `disposed` guard to dispose late-arriving GLBs',
    ).toEqual([]);
  });

  it('enforces single StorageLike ownership, zero-GC OffscreenBubbleHud/ParticlePool updates & CameraArSession requestSeq guards', () => {
    // 1. Single canonical `interface StorageLike` owned strictly by src/core/persistence/saveStore.ts
    const storageDeclFiles: string[] = [];
    for (const abs of walkTs(join(REPO_ROOT, 'src'))) {
      const code = stripJsComments(readFileSync(abs, 'utf8'));
      if (/\b(?:interface|type)\s+StorageLike\b/.test(code)) {
        storageDeclFiles.push(toPosix(relative(REPO_ROOT, abs)));
      }
    }
    expect(
      storageDeclFiles,
      'interface StorageLike must be declared ONLY in src/core/persistence/saveStore.ts',
    ).toEqual(['src/core/persistence/saveStore.ts']);

    // 2. Zero per-frame Map/Set allocations inside OffscreenBubbleHud.update() and ParticlePool.update()
    const mapSetRe = /\bnew\s+(?:Map|Set)\s*[(<]/;
    for (const relPath of ['src/ui/offscreenBubbleHud.ts', 'src/render/scene/particlePool.ts']) {
      const source = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      const updateBody = extractMethodBody(source, /^\s{2}(?:public\s+)?update\s*\(/);
      expect(updateBody, `Expected update() method in ${relPath}`).not.toBeNull();
      expect(updateBody!, `${relPath} update() must not allocate new Map()/new Set()`).not.toMatch(mapSetRe);
    }

    // 3. CameraArSession maintains monotonic requestSeq cancellation guards across its async start() flow
    const camSource = readFileSync(join(REPO_ROOT, 'src/xr/sessions/cameraArSession.ts'), 'utf8');
    const camClassStart = camSource.indexOf('export class CameraArSession');
    const previewClassStart = camSource.indexOf('export class ShowcaseCameraPreview');
    expect(camClassStart).toBeGreaterThan(-1);
    expect(previewClassStart).toBeGreaterThan(camClassStart);
    const camClassCode = stripJsComments(camSource.slice(camClassStart, previewClassStart));
    expect(camClassCode).toMatch(/\bprivate\s+requestSeq\s*=\s*0\b/);

    const startBody = extractMethodBody(camClassCode, /^\s{2}public\s+start\s*\(/);
    const stopBody = extractMethodBody(camClassCode, /^\s{2}public\s+stop\s*\(/);
    const startInternalBody = extractMethodBody(camClassCode, /^\s{2}private\s+async\s+startInternal\s*\(/);
    expect(startBody, 'Expected CameraArSession.start()').not.toBeNull();
    expect(stopBody, 'Expected CameraArSession.stop()').not.toBeNull();
    expect(startInternalBody, 'Expected CameraArSession.startInternal()').not.toBeNull();
    expect(startBody!, 'CameraArSession.start() must advance requestSeq').toMatch(
      /\+\+this\.requestSeq|this\.requestSeq\s*\+=\s*1/,
    );
    expect(stopBody!, 'CameraArSession.stop() must advance requestSeq to cancel in-flight starts').toMatch(
      /\+\+this\.requestSeq|this\.requestSeq\s*\+=\s*1/,
    );

    const postAwaitSegments = startInternalBody!.split(/\bawait\b/).slice(1);
    expect(
      postAwaitSegments.length,
      'CameraArSession.startInternal() should await camera stream, motion permission, and video.play()',
    ).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < postAwaitSegments.length; i++) {
      const seg = postAwaitSegments[i];
      expect(
        seg,
        `CameraArSession.startInternal() await #${i + 1} must check seq !== this.requestSeq`,
      ).toMatch(/seq\s*!==\s*this\.requestSeq/);
      expect(
        seg,
        `CameraArSession.startInternal() await #${i + 1} must tear down camera/video on cancellation`,
      ).toContain('teardownCameraVideo(');
    }
  });

  it('enforces test tree hygiene (zero root .test.ts) and 1:1 test mirroring for core/sims & core/persistence', () => {
    const testsRoot = join(REPO_ROOT, 'tests');
    const rootTestFiles = readdirSync(testsRoot, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.test.ts'))
      .map((e) => e.name);
    expect(rootTestFiles, 'Zero stray .test.ts files allowed at tests/ root').toEqual([]);

    const allowedTopDirs = new Set(['unit', 'integration', 'guardrails', 'benchmarks']);
    for (const abs of walkTs(testsRoot)) {
      if (!abs.endsWith('.test.ts')) continue;
      const rel = toPosix(relative(testsRoot, abs));
      const top = rel.split('/')[0];
      expect(
        allowedTopDirs.has(top),
        `tests/${rel} must live inside tests/{unit,integration,guardrails,benchmarks}/`,
      ).toBe(true);
    }

    // 1:1 mirror: every src/core/sims/<name>.ts has tests/unit/sims/<name>.test.ts
    for (const abs of walkTs(join(REPO_ROOT, 'src/core/sims'))) {
      const stem = basename(abs, '.ts');
      const expectedTest = join(REPO_ROOT, 'tests/unit/sims', `${stem}.test.ts`);
      expect(
        existsSync(expectedTest),
        `src/core/sims/${stem}.ts must have matching tests/unit/sims/${stem}.test.ts`,
      ).toBe(true);
    }

    // Persistence store coverage mapping
    const PERSISTENCE_TEST_COVERAGE: Record<string, string> = {
      'saveStore.ts': 'tests/unit/platform/playerProfiles.test.ts',
      'grownUpPrefsStore.ts': 'tests/unit/platform/corePolicies.test.ts',
      'photoRoomStore.ts': 'tests/unit/spatial/photoRoomScanner.test.ts',
      'roomScanStore.ts': 'tests/unit/spatial/roomScanStore.test.ts',
      'adaptiveQualityStore.ts': 'tests/unit/platform/adaptiveQuality.test.ts',
    };
    for (const abs of walkTs(join(REPO_ROOT, 'src/core/persistence'))) {
      const name = basename(abs);
      const stem = basename(abs, '.ts');
      const mapped = PERSISTENCE_TEST_COVERAGE[name];
      const directMatch = walkTs(join(REPO_ROOT, 'tests/unit')).some(
        (t) => basename(t) === `${stem}.test.ts`,
      );
      const mappedExists = mapped ? existsSync(join(REPO_ROOT, mapped)) : false;
      expect(
        directMatch || mappedExists,
        `src/core/persistence/${name} must have a matching *.test.ts or mapped test suite`,
      ).toBe(true);
    }
  });
});
