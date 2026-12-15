/**
 * Lazy-Loaded Cross-Device Performance Benchmark & Telemetry Harness (`?perfBench=1`).
 *
 * Loaded ONLY when `?perfBench=` is present in the URL (zero production bundle cost for players).
 * Standalone `src/dev/` module (imports ONLY `three`) receiving a narrow `PerfBenchBridge`
 * from `src/main.ts` so it works identically on:
 *   - Desktop Preview (Mac/PC)
 *   - iPhone / iPad Safari (Touch 3D Room, Photo Playroom, 3DoF Camera AR)
 *   - Android Tablets & Phones (Chrome WebXR ARCore `:xr-overlay` & Touch 3D Room)
 *   - Meta Quest 3 Browser (World-Space Color Passthrough WebXR stereo)
 */

import type * as THREE from 'three';

export type PerfBenchPreset = 'living_room_playdate' | 'showcase_idle' | 'current_mode';

export interface PerfBootMarks {
  readonly bootStartMs: number;
  readonly pmremDoneMs: number;
  readonly assetsLoadedMs: number;
  readonly loopStartMs: number;
  readonly firstFrameMs: number | null;
}

export interface PerfBenchBridge {
  readonly renderer: THREE.WebGLRenderer;
  readonly bootMarks: PerfBootMarks;
  readonly getModeKind: () => string;
  readonly getActiveCompanionCount: () => number;
  readonly getShadowMapSize: () => number;
  readonly getShadowQualityTier: () => string;
  readonly getAdaptiveQualityTier?: () => number;
  readonly getOverlayHost?: () => HTMLElement;
  readonly setFrameObserver: (cb: ((frameDeltaMs: number, cpuMs: number) => void) | null) => void;
  readonly enterPlaydateStressScene: () => Promise<void>;
  readonly triggerStressToysAndBand: () => void;
  readonly returnToShowcase: () => void;
}

export interface PerfFrameSummary {
  readonly samples: number;
  readonly durationSec: number;
  readonly avgFps: number;
  readonly onePercentLowFps: number;
  readonly frameMsAvg: number;
  readonly frameMsP50: number;
  readonly frameMsP95: number;
  readonly frameMsP99: number;
  readonly frameMsMax: number;
  readonly cpuMsAvg: number;
  readonly cpuMsP50: number;
  readonly cpuMsP95: number;
  readonly cpuMsP99: number;
  readonly cpuMsMax: number;
  readonly droppedOver16_7MsPct: number;
  readonly droppedOver13_9MsPct: number;
  readonly droppedOver11_1MsPct: number;
}

export interface PerfRendererSnapshot {
  readonly mode: string;
  readonly activeCompanions: number;
  readonly pixelRatio: number;
  readonly drawingBufferWidth: number;
  readonly drawingBufferHeight: number;
  readonly shadowMapSize: number;
  readonly shadowTier: string;
  readonly adaptiveTier: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly programsCount: number;
  readonly geometries: number;
  readonly textures: number;
  readonly jsHeapUsedMb: number | null;
}

export interface PerfBenchReport {
  readonly schemaVersion: 1;
  readonly recordedAtIso: string;
  readonly preset: PerfBenchPreset;
  readonly device: {
    readonly userAgent: string;
    readonly devicePixelRatio: number;
    readonly hardwareConcurrency: number | null;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
  };
  readonly bootMs: {
    readonly pmremSetup: number;
    readonly blockingAssets: number;
    readonly toLoopStart: number;
    readonly toFirstFrame: number | null;
  };
  readonly frames: PerfFrameSummary;
  readonly startSnapshot: PerfRendererSnapshot;
  readonly endSnapshot: PerfRendererSnapshot;
  readonly peakDrawCalls: number;
  readonly peakTriangles: number;
  readonly programCountDelta: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function percentile(sorted: ArrayLike<number>, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function computePerfSummary(
  frameDeltasMs: readonly number[],
  cpuTimesMs: readonly number[],
): PerfFrameSummary {
  const n = frameDeltasMs.length;
  if (n === 0) {
    return {
      samples: 0,
      durationSec: 0,
      avgFps: 0,
      onePercentLowFps: 0,
      frameMsAvg: 0,
      frameMsP50: 0,
      frameMsP95: 0,
      frameMsP99: 0,
      frameMsMax: 0,
      cpuMsAvg: 0,
      cpuMsP50: 0,
      cpuMsP95: 0,
      cpuMsP99: 0,
      cpuMsMax: 0,
      droppedOver16_7MsPct: 0,
      droppedOver13_9MsPct: 0,
      droppedOver11_1MsPct: 0,
    };
  }

  const sortedFrame = [...frameDeltasMs];
  sortedFrame.sort((a, b) => a - b);
  const sortedCpu = [...cpuTimesMs];
  sortedCpu.sort((a, b) => a - b);

  let totalFrameMs = 0;
  let totalCpuMs = 0;
  let over167 = 0;
  let over139 = 0;
  let over111 = 0;
  for (let i = 0; i < n; i++) {
    const f = frameDeltasMs[i];
    totalFrameMs += f;
    totalCpuMs += cpuTimesMs[i] ?? 0;
    if (f > 16.7) over167 += 1;
    if (f > 13.9) over139 += 1;
    if (f > 11.1) over111 += 1;
  }

  const avgFrame = totalFrameMs / n;
  const p99Frame = percentile(sortedFrame, 0.99);
  const avgCpu = totalCpuMs / n;

  return {
    samples: n,
    durationSec: round2(totalFrameMs / 1000),
    avgFps: avgFrame > 0 ? round2(1000 / avgFrame) : 0,
    onePercentLowFps: p99Frame > 0 ? round2(1000 / p99Frame) : 0,
    frameMsAvg: round2(avgFrame),
    frameMsP50: round2(percentile(sortedFrame, 0.5)),
    frameMsP95: round2(percentile(sortedFrame, 0.95)),
    frameMsP99: round2(p99Frame),
    frameMsMax: round2(sortedFrame[n - 1]),
    cpuMsAvg: round2(avgCpu),
    cpuMsP50: round2(percentile(sortedCpu, 0.5)),
    cpuMsP95: round2(percentile(sortedCpu, 0.95)),
    cpuMsP99: round2(percentile(sortedCpu, 0.99)),
    cpuMsMax: round2(sortedCpu[sortedCpu.length - 1] ?? 0),
    droppedOver16_7MsPct: round2((over167 / n) * 100),
    droppedOver13_9MsPct: round2((over139 / n) * 100),
    droppedOver11_1MsPct: round2((over111 / n) * 100),
  };
}

function readJsHeapMb(): number | null {
  const perf = performance as unknown as { memory?: { usedJSHeapSize?: number } };
  const bytes = perf.memory?.usedJSHeapSize;
  return typeof bytes === 'number' && Number.isFinite(bytes) ? round2(bytes / (1024 * 1024)) : null;
}

function captureSnapshot(bridge: PerfBenchBridge): PerfRendererSnapshot {
  const { renderer } = bridge;
  const gl = renderer.getContext();
  const info = renderer.info;
  return {
    mode: bridge.getModeKind(),
    activeCompanions: bridge.getActiveCompanionCount(),
    pixelRatio: round2(renderer.getPixelRatio()),
    drawingBufferWidth: gl.drawingBufferWidth,
    drawingBufferHeight: gl.drawingBufferHeight,
    shadowMapSize: bridge.getShadowMapSize(),
    shadowTier: bridge.getShadowQualityTier(),
    adaptiveTier: bridge.getAdaptiveQualityTier ? bridge.getAdaptiveQualityTier() : 0,
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    programsCount: info.programs ? info.programs.length : 0,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    jsHeapUsedMb: readJsHeapMb(),
  };
}

interface BenchWindowExt {
  arDinoPerfReport?: PerfBenchReport;
  arDinoPerfRun?: (preset: PerfBenchPreset, durationSec?: number) => Promise<PerfBenchReport>;
}

function stopXrLeak(e: Event): void {
  e.stopPropagation();
}

function cancelBeforeXr(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

function makeBenchButton(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText =
    'flex:1 1 auto;background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:6px;padding:4px 6px;font:inherit;cursor:pointer;';
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onClick();
  });
  return b;
}

export interface PerfBenchHandle {
  dispose(): void;
}

export function attachPerfBenchHarness(bridge: PerfBenchBridge, rawQueryVal: string): PerfBenchHandle {
  let disposed = false;
  let collapsed = false;
  let running = false;
  let firstFrameAtMs: number | null = bridge.bootMarks.firstFrameMs;
  let lastReport: PerfBenchReport | null = null;

  // Rolling live HUD stats (updated at ~4 Hz to avoid DOM overhead skewing measurements)
  let rollingFrameSum = 0;
  let rollingCpuSum = 0;
  let rollingCount = 0;
  let lastHudPaintMs = 0;
  let initialProgramCount = bridge.renderer.info.programs?.length ?? 0;

  // Active recording state
  let recWarmupEndMs = 0;
  let recEndMs = 0;
  let recActive = false;
  let recStartedSampling = false;
  let recPreset: PerfBenchPreset = 'current_mode';
  let recStartSnap: PerfRendererSnapshot | null = null;
  let recPeakCalls = 0;
  let recPeakTris = 0;
  let recFrameDeltas: number[] = [];
  let recCpuTimes: number[] = [];
  let recResolve: ((report: PerfBenchReport) => void) | null = null;
  let autoRunTimerId = 0;

  // ---- Floating Overlay DOM (isolated from WebXR dom-overlay selectstart) ----
  const root = document.createElement('div');
  root.id = 'perf-bench-overlay';
  root.style.cssText = [
    'position:fixed',
    'top:8px',
    'right:8px',
    'z-index:99999',
    'width:308px',
    'max-width:calc(100vw - 16px)',
    'background:rgba(10,15,24,0.92)',
    'color:#e6edf6',
    'border:1px solid rgba(125,211,252,0.4)',
    'border-radius:10px',
    'padding:8px 10px',
    'font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
    'pointer-events:auto',
    'touch-action:manipulation',
    'box-sizing:border-box',
  ].join(';');

  root.addEventListener('beforexrselect', cancelBeforeXr);
  root.addEventListener('pointerdown', stopXrLeak);
  root.addEventListener('click', stopXrLeak);

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;';
  const titleEl = document.createElement('strong');
  titleEl.textContent = 'PERF BENCH';
  titleEl.style.color = '#7dd3fc';
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.textContent = 'Hide';
  toggleBtn.style.cssText =
    'background:#1e293b;color:#e6edf6;border:1px solid #334155;border-radius:6px;padding:2px 7px;font:inherit;cursor:pointer;';
  header.append(titleEl, toggleBtn);

  const body = document.createElement('div');
  body.style.cssText = 'display:flex;flex-direction:column;gap:6px;';

  const statsPre = document.createElement('pre');
  statsPre.style.cssText = 'margin:0;white-space:pre-wrap;color:#cbd5e1;';
  statsPre.textContent = 'Collecting live telemetry...';

  const statusLine = document.createElement('div');
  statusLine.style.cssText = 'color:#fde047;min-height:14px;';
  statusLine.textContent = 'Ready — run a preset or tap Record in AR.';

  const btnRow1 = document.createElement('div');
  btnRow1.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
  const btnRow2 = document.createElement('div');
  btnRow2.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';

  const buildReport = (
    preset: PerfBenchPreset,
    frameDeltas: readonly number[],
    cpuTimes: readonly number[],
    startSnap: PerfRendererSnapshot,
    endSnap: PerfRendererSnapshot,
    peakCalls: number,
    peakTris: number,
  ): PerfBenchReport => {
    const bm = bridge.bootMarks;
    return {
      schemaVersion: 1,
      recordedAtIso: new Date().toISOString(),
      preset,
      device: {
        userAgent: navigator.userAgent,
        devicePixelRatio: round2(window.devicePixelRatio || 1),
        hardwareConcurrency:
          typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      },
      bootMs: {
        pmremSetup: round2(bm.pmremDoneMs - bm.bootStartMs),
        blockingAssets: round2(bm.assetsLoadedMs - bm.bootStartMs),
        toLoopStart: round2(bm.loopStartMs - bm.bootStartMs),
        toFirstFrame: firstFrameAtMs !== null ? round2(firstFrameAtMs - bm.bootStartMs) : null,
      },
      frames: computePerfSummary(frameDeltas, cpuTimes),
      startSnapshot: startSnap,
      endSnapshot: endSnap,
      peakDrawCalls: peakCalls,
      peakTriangles: peakTris,
      programCountDelta: endSnap.programsCount - startSnap.programsCount,
    };
  };

  const buildEmptyReport = (preset: PerfBenchPreset): PerfBenchReport => {
    const snap = captureSnapshot(bridge);
    return buildReport(preset, [], [], snap, snap, snap.drawCalls, snap.triangles);
  };

  const finishRecording = (): void => {
    const endSnap = captureSnapshot(bridge);
    const startSnap = recStartSnap ?? endSnap;
    const report = buildReport(
      recPreset,
      recFrameDeltas,
      recCpuTimes,
      startSnap,
      endSnap,
      recPeakCalls,
      recPeakTris,
    );

    lastReport = report;
    recActive = false;
    running = false;
    (window as unknown as BenchWindowExt).arDinoPerfReport = report;
    console.info('[PERF-BENCH-REPORT]', JSON.stringify(report));
    statusLine.textContent = `Done (${report.preset}): ${report.frames.avgFps} FPS (1% low ${report.frames.onePercentLowFps}), calls ${report.peakDrawCalls}, Δprog +${report.programCountDelta}`;

    const resolveFn = recResolve;
    recResolve = null;
    resolveFn?.(report);
  };

  const runPreset = async (preset: PerfBenchPreset, durationSec = 10): Promise<PerfBenchReport> => {
    if (disposed || running) {
      return lastReport ?? buildEmptyReport(preset);
    }
    running = true;
    recPreset = preset;
    statusLine.textContent = `Preparing ${preset}...`;

    if (preset === 'living_room_playdate') {
      await bridge.enterPlaydateStressScene();
      if (disposed) {
        running = false;
        return buildEmptyReport(preset);
      }
      bridge.triggerStressToysAndBand();
    } else if (preset === 'showcase_idle') {
      bridge.returnToShowcase();
    }

    const now = performance.now();
    recFrameDeltas = [];
    recCpuTimes = [];
    recPeakCalls = 0;
    recPeakTris = 0;
    recStartSnap = null;
    recStartedSampling = false;
    recWarmupEndMs = now + 1500;
    recEndMs = recWarmupEndMs + Math.max(2, durationSec) * 1000;
    recActive = true;
    statusLine.textContent = `Warming up ${preset} (1.5s)...`;

    return new Promise<PerfBenchReport>((resolve) => {
      recResolve = resolve;
    });
  };

  const playdateBtn = makeBenchButton('4-Dino Stress (10s)', () => {
    void runPreset('living_room_playdate', 10);
  });
  const showcaseBtn = makeBenchButton('Showcase (8s)', () => {
    void runPreset('showcase_idle', 8);
  });
  const recordBtn = makeBenchButton('Record Here (10s)', () => {
    void runPreset('current_mode', 10);
  });
  const copyBtn = makeBenchButton('Copy JSON', () => {
    const payload = JSON.stringify(lastReport ?? buildEmptyReport('current_mode'), null, 2);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload).then(
        () => {
          if (!disposed) statusLine.textContent = 'Copied JSON report to clipboard!';
        },
        () => {
          if (!disposed)
            statusLine.textContent = 'Clipboard blocked — check DevTools console [PERF-BENCH-REPORT].';
        },
      );
    } else {
      statusLine.textContent = 'See DevTools console [PERF-BENCH-REPORT].';
    }
  });
  const saveBtn = makeBenchButton('Save .json', () => {
    const report = lastReport ?? buildEmptyReport('current_mode');
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `perf_${report.preset}_${Date.now()}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  btnRow1.append(playdateBtn, showcaseBtn);
  btnRow2.append(recordBtn, copyBtn, saveBtn);
  body.append(statsPre, statusLine, btnRow1, btnRow2);
  root.append(header, body);
  const syncOverlayMount = (): void => {
    const targetHost = bridge.getOverlayHost?.() ?? document.body;
    if (root.parentElement !== targetHost) {
      targetHost.appendChild(root);
    }
  };
  syncOverlayMount();

  toggleBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    collapsed = !collapsed;
    body.style.display = collapsed ? 'none' : 'flex';
    toggleBtn.textContent = collapsed ? 'Show' : 'Hide';
  });

  const onFrame = (frameDeltaMs: number, cpuMs: number): void => {
    if (disposed) return;
    const now = performance.now();
    if (firstFrameAtMs === null) {
      firstFrameAtMs = now;
      initialProgramCount = bridge.renderer.info.programs?.length ?? 0;
    }

    if (recActive) {
      if (now >= recWarmupEndMs) {
        if (!recStartedSampling) {
          recStartedSampling = true;
          recStartSnap = captureSnapshot(bridge);
          statusLine.textContent = `Recording ${recPreset}...`;
        }
        recFrameDeltas.push(frameDeltaMs);
        recCpuTimes.push(cpuMs);
        const r = bridge.renderer.info.render;
        if (r.calls > recPeakCalls) recPeakCalls = r.calls;
        if (r.triangles > recPeakTris) recPeakTris = r.triangles;
        if (now >= recEndMs) {
          finishRecording();
        }
      }
    }

    rollingFrameSum += frameDeltaMs;
    rollingCpuSum += cpuMs;
    rollingCount += 1;

    if (!collapsed && now - lastHudPaintMs >= 250 && rollingCount > 0) {
      syncOverlayMount();
      const avgF = rollingFrameSum / rollingCount;
      const avgC = rollingCpuSum / rollingCount;
      const fps = avgF > 0 ? 1000 / avgF : 0;
      const snap = captureSnapshot(bridge);
      const bm = bridge.bootMarks;
      const tti = firstFrameAtMs !== null ? round2(firstFrameAtMs - bm.bootStartMs) : null;
      statsPre.textContent = [
        `Mode: ${snap.mode} | Dinos: ${snap.activeCompanions} | QTier: ${snap.adaptiveTier}`,
        `FPS: ${fps.toFixed(1)} | Frame: ${avgF.toFixed(1)}ms | CPU: ${avgC.toFixed(1)}ms`,
        `Buf: ${snap.drawingBufferWidth}x${snap.drawingBufferHeight} (DPR ${snap.pixelRatio}) | Shdw: ${snap.shadowMapSize} (${snap.shadowTier})`,
        `Calls: ${snap.drawCalls} | Tris: ${snap.triangles} | Progs: ${snap.programsCount} (+${snap.programsCount - initialProgramCount})`,
        `Geo: ${snap.geometries} | Tex: ${snap.textures}${snap.jsHeapUsedMb !== null ? ` | Heap: ${snap.jsHeapUsedMb}MB` : ''}`,
        `Boot: assets ${round2(bm.assetsLoadedMs - bm.bootStartMs)}ms | TTI ${tti ?? '-'}ms`,
      ].join('\n');
      rollingFrameSum = 0;
      rollingCpuSum = 0;
      rollingCount = 0;
      lastHudPaintMs = now;
    }
  };

  bridge.setFrameObserver(onFrame);
  (window as unknown as BenchWindowExt).arDinoPerfRun = runPreset;

  // Optional auto-run via `?perfBench=playdate` or `?perfBench=showcase`
  const norm = rawQueryVal.trim().toLowerCase();
  if (norm === 'playdate' || norm === 'living_room') {
    autoRunTimerId = window.setTimeout(() => {
      if (!disposed) void runPreset('living_room_playdate', 10);
    }, 800);
  } else if (norm === 'showcase') {
    autoRunTimerId = window.setTimeout(() => {
      if (!disposed) void runPreset('showcase_idle', 8);
    }, 800);
  }

  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (autoRunTimerId) {
        window.clearTimeout(autoRunTimerId);
        autoRunTimerId = 0;
      }
      bridge.setFrameObserver(null);
      const winExt = window as unknown as BenchWindowExt;
      if (winExt.arDinoPerfRun === runPreset) delete winExt.arDinoPerfRun;
      if (recResolve) {
        const resolveFn = recResolve;
        recResolve = null;
        resolveFn(lastReport ?? buildEmptyReport(recPreset));
      }
      root.removeEventListener('beforexrselect', cancelBeforeXr);
      root.removeEventListener('pointerdown', stopXrLeak);
      root.removeEventListener('click', stopXrLeak);
      root.remove();
    },
  };
}
