/**
 * Optional Dev-Only Live DinoMind & Playdate Story Inspector (`?aiDebug=1`).
 *
 * Dynamically code-split out of the production bundle unless `?aiDebug=1` is passed in the URL.
 * Displays each active dino's state, active `AUTONOMOUS_BEAT` / `MindDecisionTrace` top candidates,
 * and active `PlaydateStoryTrace` at 4 Hz with diff-cached DOM writes (zero kid/XR impact).
 */

import type { SpeciesId } from '../core/domain/species.ts';
import type { PetBrain } from '../core/brain/petBrain.ts';
import type { PlaydateDirector } from '../core/gameplay/playdateDirector.ts';

export interface AiDebugSlotView {
  readonly speciesId: SpeciesId;
  readonly brain: PetBrain;
}

export interface AiDebugPoolView {
  readonly activeSlots: readonly AiDebugSlotView[];
}

export interface AiDebugOverlayHandle {
  dispose(): void;
}

export function mountAiDebugOverlay(
  pool: AiDebugPoolView,
  playdateDirector: PlaydateDirector,
): AiDebugOverlayHandle {
  const el = document.createElement('pre');
  el.id = 'ai-debug-overlay';
  el.setAttribute('aria-live', 'off');
  el.style.cssText =
    'position:fixed;top:56px;left:12px;z-index:9999;pointer-events:none;margin:0;padding:8px 10px;' +
    'border-radius:10px;background:rgba(14,22,28,0.82);color:#e6f7f5;font:11px/1.4 ui-monospace,monospace;' +
    'max-width:340px;white-space:pre-wrap;box-shadow:0 4px 16px rgba(0,0,0,0.35);';
  document.body.appendChild(el);

  let lastText = '';
  let disposed = false;

  const render = (): void => {
    if (disposed) return;
    const lines: string[] = ['DinoMind (?aiDebug=1)'];
    const story = playdateDirector.getStoryTrace();
    if (story.activeStoryId) {
      lines.push(`Story: ${story.activeStoryId} (${story.elapsedSec.toFixed(1)}s) cast=${story.castCount}`);
    } else if (story.lastStoryId) {
      lines.push(`Story: idle (last: ${story.lastStoryId})`);
    }

    for (let i = 0; i < pool.activeSlots.length; i++) {
      const slot = pool.activeSlots[i];
      const b = slot.brain;
      const tr = b.getMindDecisionTrace();
      const beatInfo =
        b.state === 'AUTONOMOUS_BEAT' && tr.chosenId
          ? `${tr.chosenId} [${tr.beatIndex + 1}/${tr.beatCount} ${tr.beatKind ?? ''}]`
          : b.state;
      lines.push(`${slot.speciesId}: ${beatInfo}`);
      if (tr.candidateCount > 0 && tr.chosenId) {
        const top0 = tr.topCandidates[0];
        const top1 = tr.candidateCount > 1 ? tr.topCandidates[1] : null;
        const c1 = top0?.activityId ? `${top0.activityId}=${top0.score.toFixed(2)}` : '';
        const c2 = top1?.activityId ? `, ${top1.activityId}=${top1.score.toFixed(2)}` : '';
        lines.push(`  top: ${c1}${c2} (${tr.reason})`);
      }
    }

    const nextText = lines.join('\n');
    if (nextText !== lastText) {
      lastText = nextText;
      el.textContent = nextText;
    }
  };

  render();
  const timerId = window.setInterval(render, 250);
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    window.clearInterval(timerId);
    window.removeEventListener('beforeunload', dispose);
    el.remove();
  };
  window.addEventListener('beforeunload', dispose);
  return { dispose };
}
