import {
  computeOffscreenIndicator,
  separateIndicatorBubbles,
  type BubbleScreenSlot,
  type CameraBasis,
  type OffscreenDinoTarget,
  type ViewportSafeInsets,
} from '../core/hud/offscreenIndicator.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { attachXrDomOverlayGuard } from './modals/modalShell.ts';

export type { OffscreenDinoTarget };

interface BubbleDomSlot {
  speciesId: SpeciesId;
  btn: HTMLButtonElement;
  tailOrbit: HTMLSpanElement;
  portraitImg: HTMLImageElement;
  eggSpan: HTMLSpanElement;
  charmSpan: HTMLSpanElement;
  nickSpan: HTMLSpanElement;
  prevVisible: boolean;
  fade: number;
  lastSideSign: number;
  // Diff-cached DOM state (never rewrite interactive DOM every frame!)
  cachedShown: boolean;
  cachedHatched: boolean;
  cachedCharm: string;
  cachedNick: string;
  cachedBehind: boolean;
  cachedLively: boolean;
  cachedDesire: boolean;
  cachedAria: string;
  cachedTransform: string;
  cachedTailTransform: string;
  cachedOpacity: string;
}

/**
 * Kid-friendly 2D glossy "Peek-a-Boo" Off-Screen Dino Indicator Bubbles.
 *
 * Pre-allocates zero-GC DOM bubble buttons (one per registered species) so Playdate Mode
 * can indicate multiple off-screen dinos simultaneously without overlap.
 * Tapping a bubble calls that dino right over into view!
 */
export class OffscreenBubbleHud {
  public readonly root: HTMLDivElement;
  private readonly slots = new Map<SpeciesId, BubbleDomSlot>();
  private readonly targetMap = new Map<SpeciesId, OffscreenDinoTarget>();
  private readonly activeScreenSlots: BubbleScreenSlot[] = [];
  private readonly scratchTargetPos = { x: 0, y: 0, z: 0 };
  private readonly computedBySpecies = new Map<
    SpeciesId,
    {
      target: OffscreenDinoTarget;
      screenX: number;
      screenY: number;
      pointerAngleRad: number;
      isBehind: boolean;
      proximityScale: number;
    }
  >();
  private readonly cleanups: Array<() => void> = [];
  private clock = 0;
  private disposed = false;

  public setLittleExplorerMode(enabled: boolean): void {
    this.root.classList.toggle('is-little-explorer', enabled);
  }

  constructor(initialParent: HTMLElement, onTapDino: (speciesId: SpeciesId) => void) {
    this.root = document.createElement('div');
    this.root.className = 'offscreen-bubble-layer';
    this.root.setAttribute('aria-live', 'off');

    for (const sid of ALL_SPECIES_IDS) {
      const cfg = getSpeciesConfig(sid);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `offscreen-dino-bubble ob-species-${sid}`;
      btn.style.setProperty('--ob-accent', cfg.accentHex);
      btn.setAttribute('aria-label', `Call ${cfg.shortName} over`);
      btn.style.opacity = '0';
      btn.style.pointerEvents = 'none';
      btn.innerHTML = `
        <span class="ob-tail-orbit" aria-hidden="true">
          <span class="ob-tail"></span>
        </span>
        <span class="ob-orb">
          <img class="ob-portrait" src="${cfg.portraitPath}" alt="" draggable="false" />
          <span class="ob-egg-icon hidden" aria-hidden="true">🥚</span>
          <span class="ob-gloss" aria-hidden="true"></span>
        </span>
        <span class="ob-charm hidden" aria-hidden="true"></span>
        <span class="ob-nick hidden"></span>
      `;

      // WebXR dom-overlay & mobile touch guardrails (LEARNINGS.md)
      this.cleanups.push(attachXrDomOverlayGuard(btn));
      const onClick = (ev: MouseEvent): void => {
        ev.stopPropagation();
        btn.classList.remove('ob-tapped');
        void btn.offsetWidth;
        btn.classList.add('ob-tapped');
        onTapDino(sid);
      };
      btn.addEventListener('click', onClick);
      this.cleanups.push(() => btn.removeEventListener('click', onClick));

      this.root.appendChild(btn);
      this.slots.set(sid, {
        speciesId: sid,
        btn,
        tailOrbit: btn.querySelector('.ob-tail-orbit') as HTMLSpanElement,
        portraitImg: btn.querySelector('.ob-portrait') as HTMLImageElement,
        eggSpan: btn.querySelector('.ob-egg-icon') as HTMLSpanElement,
        charmSpan: btn.querySelector('.ob-charm') as HTMLSpanElement,
        nickSpan: btn.querySelector('.ob-nick') as HTMLSpanElement,
        prevVisible: false,
        fade: 0,
        lastSideSign: cfg.offscreenDefaultSide,
        cachedShown: false,
        cachedHatched: true,
        cachedCharm: '',
        cachedNick: '',
        cachedBehind: false,
        cachedLively: false,
        cachedDesire: false,
        cachedAria: `Call ${cfg.shortName} over`,
        cachedTransform: '',
        cachedTailTransform: '',
        cachedOpacity: '0',
      });
    }

    initialParent.appendChild(this.root);
  }

  /**
   * Moves the bubble container between `#xr-dom-overlay` (required for Android WebXR dom-overlay
   * & iOS Camera AR) and `#app` (Desktop Preview) with zero node recreation.
   */
  public mountInto(parent: HTMLElement): void {
    if (this.root.parentElement !== parent) {
      parent.appendChild(this.root);
    }
  }

  public hideAll(): void {
    for (const slot of this.slots.values()) {
      slot.prevVisible = false;
      slot.fade = 0;
      if (slot.cachedShown) {
        slot.cachedShown = false;
        slot.cachedOpacity = '0';
        slot.btn.style.opacity = '0';
        slot.btn.style.pointerEvents = 'none';
      }
    }
  }

  public update(
    dt: number,
    enabled: boolean,
    targets: readonly OffscreenDinoTarget[],
    cam: CameraBasis,
    viewport: ViewportSafeInsets,
  ): void {
    if (!enabled || targets.length === 0) {
      this.hideAll();
      return;
    }

    this.clock += dt;
    this.activeScreenSlots.length = 0;
    this.computedBySpecies.clear();
    this.targetMap.clear();
    for (let i = 0; i < targets.length; i++) {
      this.targetMap.set(targets[i].speciesId, targets[i]);
    }

    for (const [sid, slot] of this.slots.entries()) {
      const target = this.targetMap.get(sid);
      if (!target || target.suppressed) {
        slot.prevVisible = false;
        continue;
      }

      this.scratchTargetPos.x = target.worldX;
      this.scratchTargetPos.y = target.worldY;
      this.scratchTargetPos.z = target.worldZ;
      const res = computeOffscreenIndicator(
        this.scratchTargetPos,
        cam,
        viewport,
        slot.prevVisible,
        slot.lastSideSign,
      );
      slot.prevVisible = res.visible;
      if (res.visible) {
        slot.lastSideSign = res.screenX >= viewport.width * 0.5 ? 1 : -1;
        this.computedBySpecies.set(sid, {
          target,
          screenX: res.screenX,
          screenY: res.screenY,
          pointerAngleRad: res.pointerAngleRad,
          isBehind: res.isBehind,
          proximityScale: res.proximityScale,
        });
        this.activeScreenSlots.push({
          id: sid,
          screenX: res.screenX,
          screenY: res.screenY,
          pointerAngleRad: res.pointerAngleRad,
        });
      }
    }

    // Separate overlapping Playdate bubbles along the safe edge
    const minGap = viewport.width < 520 ? 64 : 74;
    if (this.activeScreenSlots.length > 1) {
      separateIndicatorBubbles(this.activeScreenSlots, minGap, viewport);
      for (let i = 0; i < this.activeScreenSlots.length; i++) {
        const s = this.activeScreenSlots[i];
        const comp = this.computedBySpecies.get(s.id as SpeciesId);
        if (comp) {
          comp.screenX = s.screenX;
          comp.screenY = s.screenY;
        }
      }
    }

    // Apply smooth GPU transforms + diff-cached DOM updates
    let slotIdx = 0;
    for (const [sid, slot] of this.slots.entries()) {
      slotIdx += 1;
      const comp = this.computedBySpecies.get(sid);
      const wantVisible = Boolean(comp);

      if (wantVisible) {
        slot.fade = Math.min(1, slot.fade + dt * 7.5);
      } else {
        slot.fade = Math.max(0, slot.fade - dt * 8.5);
      }

      const isRendered = slot.fade > 0.01;
      if (!isRendered) {
        if (slot.cachedShown) {
          slot.cachedShown = false;
          slot.cachedOpacity = '0';
          slot.btn.style.opacity = '0';
          slot.btn.style.pointerEvents = 'none';
        }
        continue;
      }

      if (!slot.cachedShown) {
        slot.cachedShown = true;
        slot.btn.style.pointerEvents = 'auto';
      }

      if (comp) {
        const { target } = comp;
        if (slot.cachedHatched !== target.hatched) {
          slot.cachedHatched = target.hatched;
          slot.portraitImg.classList.toggle('hidden', !target.hatched);
          slot.eggSpan.classList.toggle('hidden', target.hatched);
        }

        const effectiveCharm = target.charmEmoji ?? (comp.isBehind ? '↩' : '');
        if (slot.cachedCharm !== effectiveCharm) {
          slot.cachedCharm = effectiveCharm;
          slot.charmSpan.textContent = effectiveCharm;
          slot.charmSpan.classList.toggle('hidden', !effectiveCharm);
        }

        const nick = target.nickname ?? '';
        if (slot.cachedNick !== nick) {
          slot.cachedNick = nick;
          slot.nickSpan.textContent = nick;
          slot.nickSpan.classList.toggle('hidden', !nick);
        }

        if (slot.cachedBehind !== comp.isBehind) {
          slot.cachedBehind = comp.isBehind;
          slot.btn.classList.toggle('ob-behind', comp.isBehind);
        }

        if (slot.cachedLively !== target.lively) {
          slot.cachedLively = target.lively;
          slot.btn.classList.toggle('ob-lively', target.lively);
        }

        const wantDesire = Boolean(target.hasGoldenDesire);
        if (slot.cachedDesire !== wantDesire) {
          slot.cachedDesire = wantDesire;
          slot.btn.classList.toggle('ob-desire', wantDesire);
        }

        const cfg = getSpeciesConfig(sid);
        const labelName = nick || cfg.shortName;
        const aria = target.hatched ? `Call ${labelName} over` : `Find ${labelName} egg`;
        if (slot.cachedAria !== aria) {
          slot.cachedAria = aria;
          slot.btn.setAttribute('aria-label', aria);
        }

        // Cute gentle floating bob + lively wiggle (diff-cached to skip redundant style writes)
        const bobY =
          Math.sin(this.clock * (target.lively ? 5.2 : 2.9) + slotIdx * 2.1) * (target.lively ? 4.2 : 2.8);
        const popScale = (0.76 + 0.24 * slot.fade) * comp.proximityScale;
        const nextTransform = `translate3d(${comp.screenX.toFixed(1)}px, ${(comp.screenY + bobY).toFixed(1)}px, 0) translate(-50%, -50%) scale(${popScale.toFixed(3)})`;
        if (slot.cachedTransform !== nextTransform) {
          slot.cachedTransform = nextTransform;
          slot.btn.style.transform = nextTransform;
        }
        const angleDeg = (comp.pointerAngleRad * 180) / Math.PI;
        const nextTail = `rotate(${angleDeg.toFixed(1)}deg)`;
        if (slot.cachedTailTransform !== nextTail) {
          slot.cachedTailTransform = nextTail;
          slot.tailOrbit.style.transform = nextTail;
        }
      }

      const nextOpacity = slot.fade.toFixed(3);
      if (slot.cachedOpacity !== nextOpacity) {
        slot.cachedOpacity = nextOpacity;
        slot.btn.style.opacity = nextOpacity;
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hideAll();
    for (let i = this.cleanups.length - 1; i >= 0; i--) {
      this.cleanups[i]();
    }
    this.cleanups.length = 0;
    this.slots.clear();
    this.targetMap.clear();
    this.computedBySpecies.clear();
    this.activeScreenSlots.length = 0;
    this.root.remove();
  }
}
