import { TRICK_CATALOG } from '../core/domain/petState.ts';
import { COSTUME_SETS } from '../core/domain/wearables.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { getOrderedWearablesBySlot, WEARABLE_SLOT_ORDER } from '../core/hud/kidMenu.ts';
import {
  getActionIconHtml,
  getCostumeSetIconHtml,
  getToolIconHtml,
  getTrickIconHtml,
  getWearableIconHtml,
  getWearableSlotMeta,
} from './itemIcons.ts';

export type PlayroomHudLayout = 'desktop' | 'handheld';

export function shortSpeciesLabel(sid: SpeciesId): string {
  return getSpeciesConfig(sid).compactShortName;
}

/**
 * Renders the 3 fixed Dress-Up body-part rows (`hat`, `neck`, `face`) directly from
 * `getOrderedWearablesBySlot()` in `src/core/hud/kidMenu.ts` so desktop and handheld
 * drawers preserve exact A5 Spatial Permanence and ascending Bond unlock ordering.
 */
export function buildOrderedWearableRowsHtml(): string {
  const bySpecies = ALL_SPECIES_IDS.map((sid) => ({
    sid,
    slots: getOrderedWearablesBySlot(sid, true),
  }));
  const sharedTail = bySpecies[0].slots;

  return WEARABLE_SLOT_ORDER.map((slot) => {
    const slotMeta = getWearableSlotMeta(slot);
    const speciesPieces = bySpecies.flatMap(({ sid, slots }) =>
      slots[slot].filter((w) => w.speciesOnly === sid),
    );
    const sharedPieces = sharedTail[slot].filter((w) => !w.speciesOnly);
    const ordered = [...speciesPieces, ...sharedPieces];
    const chipsHtml = ordered
      .map(
        (w) =>
          `<button type="button" class="tab-chip-btn${w.speciesOnly ? ' is-species-signature' : ''}" data-hud-wearable="${w.id}" aria-label="${w.label}"><span class="tab-chip-emoji">${getWearableIconHtml(w.id)}</span><span class="tab-chip-text">${w.label}</span></button>`,
      )
      .join('');
    return `
      <div class="tab-drawer-section dressup-slot-section" data-hud-wearable-row="${slot}">
        <div class="tab-drawer-title"><span class="drawer-sec-badge">${slotMeta.icon}</span><span class="drawer-sec-text">${slotMeta.label}</span></div>
        <div class="tab-drawer-grid dressup-slot-grid">${chipsHtml}</div>
      </div>
    `;
  }).join('');
}

export function buildFunDrawerHtml(layout: PlayroomHudLayout): string {
  const isDesktop = layout === 'desktop';
  const k = (key: string): string => (isDesktop ? ` (${key})` : '');

  const tricksHtml = TRICK_CATALOG.map(
    (t) =>
      `<button type="button" class="tab-chip-btn" data-hud-trick="${t.id}" aria-label="${t.label}"><span class="tab-chip-emoji">${getTrickIconHtml(t.id)}</span><span class="tab-chip-text">${t.label}</span></button>`,
  ).join('');

  const costumeSetsHtml = COSTUME_SETS.map(
    (s) =>
      `<button type="button" class="tab-chip-btn dressup-set-btn${s.speciesOnly ? ' is-species-signature' : ''}" data-hud-costume-set="${s.id}" aria-label="${s.label}"><span class="tab-chip-emoji">${getCostumeSetIconHtml(s.id)}</span><span class="tab-chip-text">${s.label}</span></button>`,
  ).join('');

  const pteroCfg = getSpeciesConfig('ptero_mini');
  const trikeCfg = getSpeciesConfig('trike_baby');
  const brachioCfg = getSpeciesConfig('brachio_baby');

  const perchButtonsHtml = isDesktop
    ? `
      <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="perch_right" aria-label="Right Hand Perch"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Right Hand (H)</span></button>
      <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="perch_left" aria-label="Left Hand Perch"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand_left')}</span><span class="tab-chip-text">Left Hand (L)</span></button>
    `
    : `<button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="screen_perch" aria-label="Perch Close"><span class="tab-chip-emoji">${getActionIconHtml('perch_hand')}</span><span class="tab-chip-text">Perch Close</span></button>`;

  const roomTabBtnHtml = isDesktop
    ? ''
    : `<button type="button" class="fun-tab-btn" data-hud-fun-tab="room" data-hud-el="room-tab-btn" role="tab" aria-selected="false" aria-label="Room"><span class="fun-tab-icon">🏠</span><span class="fun-tab-text">Room</span></button>`;

  const roomPanelHtml = isDesktop
    ? ''
    : `
      <div class="fun-tab-panel hidden" data-hud-fun-panel="room">
        <div class="tab-drawer-section">
          <div class="tab-drawer-title">🏠 Room &amp; Camera</div>
          <div class="tab-drawer-grid">
            <button type="button" class="tab-chip-btn hidden" data-hud-el="snap-photo"><span>📷</span><span>Save Photo</span></button>
            <button type="button" class="tab-chip-btn hidden" data-hud-el="snap-playroom"><span>📸</span><span>Snap Playroom</span></button>
            <button type="button" class="tab-chip-btn hidden" data-hud-el="edit-photo-room"><span>🖼️</span><span>Edit Room Photo</span></button>
            <button type="button" class="tab-chip-btn hidden" data-hud-el="toggle-photo-bg"><span>🏠</span><span>3D Mock Room</span></button>
            <button type="button" class="tab-chip-btn" data-hud-el="room-scan"><span>🔍</span><span>Room Scan: Off</span></button>
            <button type="button" class="tab-chip-btn tab-chip-danger hidden" data-hud-el="clear-room"><span>🗑️</span><span>Clear Saved Room</span></button>
            <button type="button" class="tab-chip-btn tab-chip-danger" data-hud-el="reset-egg"><span>🥚</span><span>New Egg</span></button>
          </div>
        </div>
      </div>
    `;

  return `
    <div class="tab-fun-drawer${isDesktop ? ' desktop-fun-drawer' : ''} hidden" data-hud-el="fun-drawer">
      <div class="fun-tab-bar" role="tablist">
        <button type="button" class="fun-tab-btn active" data-hud-fun-tab="play" role="tab" aria-selected="true" aria-label="Play and Tricks"><span class="fun-tab-icon">🎪</span><span class="fun-tab-text">${isDesktop ? 'Play &amp; Tricks' : 'Play'}</span></button>
        <button type="button" class="fun-tab-btn" data-hud-fun-tab="dressup" role="tab" aria-selected="false" aria-label="Dress-Up"><span class="fun-tab-icon">👑</span><span class="fun-tab-text">Dress-Up</span></button>
        ${roomTabBtnHtml}
      </div>

      <div class="fun-tab-panel" data-hud-fun-panel="play">
        <div class="tab-drawer-section hidden" data-hud-el="playdate-sec">
          <div class="tab-drawer-title"><span class="drawer-sec-badge">🐾</span><span class="drawer-sec-text">Playdate Party</span></div>
          <div class="tab-drawer-grid">
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="band_jam" aria-label="Dino Band Jam"><span class="tab-chip-emoji">${getActionIconHtml('band_jam')}</span><span class="tab-chip-text">Band Jam${k('Z')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="picnic" aria-label="Picnic Snacks"><span class="tab-chip-emoji">${getActionIconHtml('picnic')}</span><span class="tab-chip-text">${isDesktop ? 'Picnic (K)' : 'Picnic Snacks'}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="gather" aria-label="Gather Pose"><span class="tab-chip-emoji">${getActionIconHtml('gather_pose')}</span><span class="tab-chip-text">Gather Pose${k('J')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="party" aria-label="Party Dance"><span class="tab-chip-emoji">${getActionIconHtml('party_dance')}</span><span class="tab-chip-text">Party Dance</span></button>
          </div>
        </div>

        <div class="tab-drawer-section hidden" data-hud-el="aerial-sec">
          <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-ptero_mini"><img src="${pteroCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Sky &amp; Flight</span></div>
          <div class="tab-drawer-grid">
            ${perchButtonsHtml}
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="clap" aria-label="Call Back"><span class="tab-chip-emoji">${getActionIconHtml('clap_recall')}</span><span class="tab-chip-text">${isDesktop ? 'Clap Recall (C)' : 'Call Back'}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="thermal" aria-label="Wind Spiral"><span class="tab-chip-emoji">${getActionIconHtml('thermal')}</span><span class="tab-chip-text">${isDesktop ? 'Thermal (T)' : 'Wind Spiral'}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="hoops" aria-label="Sky Hoops"><span class="tab-chip-emoji">${getActionIconHtml('hoops')}</span><span class="tab-chip-text">Sky Hoops${k('G')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="groom_ptero" aria-label="Groom Crest"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Groom Crest${k('P')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight hidden" data-hud-action="high_roost" aria-label="High Roost"><span class="tab-chip-emoji">${getActionIconHtml('high_roost')}</span><span class="tab-chip-text">High Roost${k('R')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight hidden" data-hud-action="wall_cling" aria-label="Wall Cling"><span class="tab-chip-emoji">${getActionIconHtml('wall_cling')}</span><span class="tab-chip-text">Wall Cling${k('W')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="takeoff" aria-label="Take Off"><span class="tab-chip-emoji">${getActionIconHtml('takeoff')}</span><span class="tab-chip-text">Take Off${k('F')}</span></button>
          </div>
        </div>

        <div class="tab-drawer-section hidden" data-hud-el="trike-sec">
          <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-trike_baby"><img src="${trikeCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Triceratops Play</span></div>
          <div class="tab-drawer-grid">
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="spar" aria-label="Play-Spar"><span class="tab-chip-emoji">${getActionIconHtml('play_spar')}</span><span class="tab-chip-text">Play-Spar${k('B')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="melon" aria-label="Melon Bowl"><span class="tab-chip-emoji">${getActionIconHtml('melon_bowl')}</span><span class="tab-chip-text">Melon Bowl${k('N')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="groom_trike" aria-label="Scratch Frill"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Scratch Frill${k('P')}</span></button>
          </div>
        </div>

        <div class="tab-drawer-section hidden" data-hud-el="brachio-sec">
          <div class="tab-drawer-title"><span class="drawer-sec-badge drawer-sec-portrait species-ring-brachio_baby"><img src="${brachioCfg.portraitPath}" alt="" /></span><span class="drawer-sec-text">Brachiosaurus Play</span></div>
          <div class="tab-drawer-grid">
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="brachio_peek" aria-label="Peek Table"><span class="tab-chip-emoji">${getActionIconHtml('table_peek')}</span><span class="tab-chip-text">Peek Table${k('E')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="brachio_hug" aria-label="Neck Hug"><span class="tab-chip-emoji">${getActionIconHtml('neck_hug')}</span><span class="tab-chip-text">Neck Hug${k('Q')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="brachio_stomp" aria-label="Stomp Dance"><span class="tab-chip-emoji">${getActionIconHtml('stomp_dance')}</span><span class="tab-chip-text">Stomp Dance${k('S')}</span></button>
            <button type="button" class="tab-chip-btn tab-chip-flight" data-hud-action="groom_brachio" aria-label="Rub Neck"><span class="tab-chip-emoji">${getActionIconHtml('groom')}</span><span class="tab-chip-text">Rub Neck${k('P')}</span></button>
          </div>
        </div>

        <div class="tab-drawer-section">
          <div class="tab-drawer-title"><span class="drawer-sec-badge">⭐</span><span class="drawer-sec-text">Tricks &amp; Moves</span></div>
          <div class="tab-drawer-grid">
            <button type="button" class="tab-chip-btn" data-hud-action="hop" aria-label="Happy Hop"><span class="tab-chip-emoji">${getActionIconHtml('happy_hop')}</span><span class="tab-chip-text">Happy Hop</span></button>
            <button type="button" class="tab-chip-btn" data-hud-action="nap" aria-label="Cozy Nap"><span class="tab-chip-emoji">${getActionIconHtml('cozy_nap')}</span><span class="tab-chip-text">Cozy Nap</span></button>
            <button type="button" class="tab-chip-btn hidden" data-hud-action="couch" aria-label="Hop Couch"><span class="tab-chip-emoji">${getActionIconHtml('hop_couch')}</span><span class="tab-chip-text">Hop Couch</span></button>
            <button type="button" class="tab-chip-btn" data-hud-action="table_hide" aria-label="Table Hide"><span class="tab-chip-emoji">${getActionIconHtml('table_hide')}</span><span class="tab-chip-text">${isDesktop ? 'Hide Table (X)' : 'Table Hide'}</span></button>
            <button type="button" class="tab-chip-btn" data-hud-action="toy_basket" aria-label="Toy Basket"><span class="tab-chip-emoji">${getActionIconHtml('toy_basket')}</span><span class="tab-chip-text">Toy Basket</span></button>
            <button type="button" class="tab-chip-btn hidden" data-hud-action="xylophone" aria-label="Xylophone"><span class="tab-chip-emoji">${getActionIconHtml('xylophone')}</span><span class="tab-chip-text">Xylophone${k('Y')}</span></button>
            ${tricksHtml}
            <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" data-hud-el="mystery-trick" aria-label="Next Surprise"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Surprise!</span></button>
          </div>
        </div>
      </div>

      <div class="fun-tab-panel hidden" data-hud-fun-panel="dressup">
        <div class="tab-drawer-section dressup-sets-section" data-hud-el="dressup-sets-sec">
          <div class="tab-drawer-title"><span class="drawer-sec-badge">✨</span><span class="drawer-sec-text">Full Outfits</span></div>
          <div class="tab-drawer-grid dressup-sets-grid">
            ${costumeSetsHtml}
            <button type="button" class="tab-chip-btn dressup-clear-btn hidden" data-hud-el="clear-wearables" aria-label="Take Off All"><span class="tab-chip-emoji">🧼</span><span class="tab-chip-text">Take Off</span></button>
          </div>
        </div>
        ${buildOrderedWearableRowsHtml()}
        <div class="dressup-mystery-row">
          <button type="button" class="tab-chip-btn mystery-surprise-btn hidden" data-hud-el="mystery-wearable" aria-label="Next Outfit"><span class="tab-chip-emoji">🎁</span><span class="tab-chip-text">Next Outfit!</span></button>
        </div>
        <div class="dressup-empty-note hidden" data-hud-el="dressup-empty">
          <span class="dressup-empty-icons">🤚 🦖 ➡️ 🎁</span>
          <span class="dressup-empty-text">Play &amp; pet your dino to discover cozy hats &amp; scarves! ✨</span>
        </div>
      </div>

      ${roomPanelHtml}
    </div>
  `;
}

export function buildToyDockHtml(layout: PlayroomHudLayout): string {
  const dockClass = layout === 'desktop' ? 'toy-dock-5 desktop-toy-dock' : 'tab-dock toy-dock-5';
  const dockId = layout === 'desktop' ? 'desktop-tool-dock' : 'tab-dock';
  return `
    <div class="${dockClass}" id="${dockId}" data-hud-el="dock">
      <button type="button" class="tab-tool-btn active" data-hud-slot="hand" aria-label="Pet and Call">
        <span class="tab-tool-emoji">🤚</span>
        <span class="tab-tool-label">Pet</span>
      </button>
      <button type="button" class="tab-tool-btn has-subtray" data-hud-slot="treats" aria-label="Treats">
        <span class="tab-tool-emoji" data-hud-slot-emoji="treats">🦴</span>
        <span class="tab-tool-label" data-hud-slot-label="treats">Biscuit</span>
        <span class="slot-sub-dot" aria-hidden="true">•••</span>
      </button>
      <button type="button" class="tab-tool-btn has-subtray" data-hud-slot="play_toy" aria-label="Play Toy">
        <span class="tab-tool-emoji" data-hud-slot-emoji="play_toy">${getToolIconHtml('ball')}</span>
        <span class="tab-tool-label" data-hud-slot-label="play_toy">Ball</span>
        <span class="slot-sub-dot" aria-hidden="true">••</span>
      </button>
      <button type="button" class="tab-tool-btn has-subtray" data-hud-slot="magic" aria-label="Bubbles and Magic">
        <span class="tab-tool-emoji" data-hud-slot-emoji="magic">🫧</span>
        <span class="tab-tool-label" data-hud-slot-label="magic">Bubbles</span>
        <span class="slot-sub-dot" aria-hidden="true">••</span>
      </button>
      <button type="button" class="tab-tool-btn tab-fun-btn" data-hud-el="fun-toggle" aria-label="Tricks and Dress-Up">
        <span class="tab-tool-emoji">🎭</span>
        <span class="tab-tool-label">Fun</span>
      </button>
    </div>
  `;
}

export function buildHandheldMarkup(initialSpeciesId: SpeciesId): string {
  const initCfg = getSpeciesConfig(initialSpeciesId);
  const speciesHtml = ALL_SPECIES_IDS.map((sid) => {
    const cfg = getSpeciesConfig(sid);
    return `<button type="button" class="tab-species-btn${sid === initialSpeciesId ? ' active' : ''}" data-hud-species="${sid}" aria-label="${cfg.shortName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="portrait-micro-badge hidden" data-hud-portrait-badge="${sid}"></span></span><span class="tab-label" data-hud-species-name="${sid}">${shortSpeciesLabel(sid)}</span></button>`;
  }).join('');

  return `
      <div class="tab-top-bar">
        <div class="tab-top-left">
          <button type="button" class="tab-mobile-species-pill" id="tab-mobile-species-toggle" aria-expanded="false" aria-label="Switch dino">
            <span class="portrait-orb-img-wrap species-ring-${initialSpeciesId}" id="tab-mobile-species-ring">
              <img id="tab-mobile-species-img" src="${initCfg.portraitPath}" alt="${initCfg.shortName}" />
              <span class="portrait-micro-badge hidden" id="tab-mobile-portrait-badge"></span>
            </span>
            <span class="tab-mobile-species-name" id="tab-mobile-species-label">${shortSpeciesLabel(initialSpeciesId)}</span>
            <span class="tab-mobile-caret" aria-hidden="true">▾</span>
          </button>

          <div class="tab-species-group" id="tab-species-group">
            ${speciesHtml}
            <button type="button" class="tab-species-btn tab-playdate-btn" data-hud-el="playdate-btn" aria-expanded="false" aria-label="Playdate Friends">
              <span class="portrait-orb-emoji">🐾</span>
              <span class="tab-label" data-hud-el="playdate-label">Friends</span>
            </button>
          </div>

          <button type="button" class="tab-bond-badge" data-hud-el="bond-badge" aria-label="Open Dino Stamp Card">
            <span class="tab-bond-label" data-hud-el="bond-label">💛 Lv 1</span>
            <span class="tab-bond-bar"><span class="tab-bond-bar-fill" data-hud-el="bond-fill"></span></span>
          </button>
        </div>

        <div class="tab-hint-pill hint-faded" id="tab-hint-pill"></div>

        <div class="tab-top-right">
          <button type="button" class="tab-icon-btn hidden" data-hud-el="time-of-day" title="Room Time of Day: Morning Sun" aria-label="Room Time of Day">☀️</button>
          <button type="button" class="tab-icon-btn hidden" data-hud-el="top-photo" title="Save Photo" aria-label="Save Photo">📷</button>
          <button type="button" class="tab-icon-btn" id="tab-move-nest" title="Move Nest" aria-label="Move Nest">📍</button>
          <button type="button" class="tab-icon-btn" data-hud-el="mute" title="Sound" aria-label="Toggle Sound">🔊</button>
          <button type="button" class="tab-icon-btn tab-exit-btn" data-hud-el="exit" title="Back to Menu" aria-label="Back to Menu">🏠</button>
        </div>
      </div>

      <div data-hud-friends-slot></div>

      <div class="tab-bond-toast hidden" id="tab-bond-toast"></div>

      <div class="egg-tap-lure hidden" data-hud-el="egg-lure" aria-hidden="true">
        <span class="egg-tap-lure-egg">🥚</span>
        <span class="egg-tap-lure-hand">👆</span>
      </div>

      <div class="tab-scan-banner hidden" id="tab-scan-banner">
        <div class="tab-scan-title" id="tab-scan-title">🔍 Step 2/2: Scan Your Room</div>
        <div class="tab-scan-sub" id="tab-scan-status">Slowly look around couches, tables &amp; walls…</div>
        <button type="button" class="tab-place-btn" id="tab-scan-done">✅ Done Scanning &amp; Save Room</button>
      </div>

      <div class="tab-place-banner hidden" id="tab-place-banner">
        <span id="tab-place-prompt">🎯 Aim at a flat floor spot, then tap the floor or here:</span>
        <button type="button" class="tab-place-btn" id="tab-place-confirm">📍 Place Nest Here</button>
      </div>

      <div class="tab-bottom-area" id="tab-bottom-area">
        ${buildFunDrawerHtml('handheld')}
        <div class="tool-mini-tray hidden" data-hud-el="tool-tray" role="group" aria-label="Choose toy"></div>
        <div class="tab-dock-row">
          ${buildToyDockHtml('handheld')}
          <button type="button" class="tab-collapse-btn" id="tab-dock-toggle" title="Show/Hide Toys" aria-label="Toggle Dock">🐾</button>
        </div>
      </div>
    `;
}

export function buildDesktopMarkup(initialSpeciesId: SpeciesId): string {
  const speciesHtml = ALL_SPECIES_IDS.map((sid) => {
    const cfg = getSpeciesConfig(sid);
    return `<button type="button" class="desktop-species-orb${sid === initialSpeciesId ? ' active' : ''}" data-hud-species="${sid}" title="${cfg.displayName}" aria-label="${cfg.displayName}"><span class="portrait-orb-img-wrap species-ring-${sid}"><img src="${cfg.portraitPath}" alt="${cfg.shortName}" /><span class="portrait-micro-badge hidden" data-hud-portrait-badge="${sid}"></span></span><span class="desktop-species-name" data-hud-species-name="${sid}">${cfg.shortName}</span></button>`;
  }).join('');

  return `
      <div class="desktop-top-bar">
        <div class="desktop-top-left">
          <div class="desktop-species-strip">
            ${speciesHtml}
            <button type="button" class="desktop-species-orb desktop-playdate-orb" data-hud-el="playdate-btn" aria-expanded="false" title="Playdate Friends (V)">
              <span class="portrait-orb-emoji">🐾</span>
              <span class="desktop-species-name" data-hud-el="playdate-label">Friends</span>
            </button>
          </div>
          <button type="button" class="tab-bond-badge desktop-bond-badge" data-hud-el="bond-badge" title="Open Dino Stamp Card">
            <span class="tab-bond-label" data-hud-el="bond-label">🥚 Egg</span>
            <span class="tab-bond-bar"><span class="tab-bond-bar-fill" data-hud-el="bond-fill"></span></span>
          </button>
        </div>

        <div class="desktop-top-right">
          <button type="button" class="tab-icon-btn" data-hud-el="time-of-day" title="Room Time of Day (I): Morning Sun" aria-label="Room Time of Day">☀️</button>
          <button type="button" class="tab-icon-btn desktop-photo-btn hidden" data-hud-el="top-photo" title="Save Group Photo" aria-label="Save Group Photo">📷</button>
          <button type="button" class="tab-icon-btn" data-hud-el="mute" title="Toggle Sound" aria-label="Toggle Sound">🔊</button>
          <button type="button" class="tab-icon-btn" id="hud-dev-toggle" title="Room Tools & Keyboard Shortcuts" aria-label="Room Tools and Keyboard Shortcuts">🛠️</button>
          <button type="button" class="tab-icon-btn tab-exit-btn" data-hud-el="exit" title="Back to Menu" aria-label="Back to Menu">🏠</button>
        </div>
      </div>

      <div data-hud-friends-slot></div>

      <div class="desktop-dev-popover hidden" id="desktop-dev-popover">
        <div class="desktop-dev-title">🛠️ Room &amp; Preview Tools</div>
        <div class="desktop-dev-grid">
          <button type="button" class="tab-chip-btn" id="hud-photo-bg"><span>🖼️</span><span>Room Photo</span></button>
          <button type="button" class="tab-chip-btn" id="hud-mesh"><span>🔍</span><span>Room Mesh: Off</span></button>
          <a class="tab-chip-btn" id="hud-spatial-lab" href="?testground=1" style="text-decoration:none;"><span>🧪</span><span>Spatial Lab</span></a>
          <button type="button" class="tab-chip-btn tab-chip-danger" data-hud-el="reset-egg"><span>🥚</span><span>Reset Egg</span></button>
        </div>
        <div class="desktop-dev-keys">
          <span><strong>1–6</strong> Pet/Treats/Ball/Firefly</span>
          <span><strong>U</strong> Bubbles · <strong>O</strong> Snow · <strong>Y</strong> Xylo</span>
          <span><strong>V</strong> Playdate · <strong>Z</strong> Band Jam · <strong>K</strong> Picnic · <strong>J</strong> Pose</span>
          <span><strong>I</strong> Day/Night · <strong>X</strong> Hide · <strong>M</strong> Mesh · <strong>Right-drag</strong> Orbit</span>
        </div>
      </div>

      <div class="egg-tap-lure hidden" data-hud-el="egg-lure" aria-hidden="true">
        <span class="egg-tap-lure-egg">🥚</span>
        <span class="egg-tap-lure-hand">👆</span>
      </div>

      <div class="desktop-bottom-stage">
        ${buildFunDrawerHtml('desktop')}
        <div class="tool-mini-tray hidden" data-hud-el="tool-tray" role="group" aria-label="Choose toy"></div>
        ${buildToyDockHtml('desktop')}
        <span class="desktop-state-pill" id="dino-state-readout">Egg Ready</span>
      </div>
    `;
}
