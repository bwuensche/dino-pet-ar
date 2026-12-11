import { KID_TOOL_META, type KidToolId } from '../core/kidMenu.ts';
import type { TrickId, WearableId } from '../core/petState.ts';

export type HudActionIconId = 'xylophone' | 'hoops' | 'stomp_dance' | 'groom' | 'table_hide' | 'happy_hop';

/**
 * Wraps crisp storybook vector paths in a consistent 48×48 inline SVG.
 * Uses pure layered vector fills/highlights (zero `<defs>` / `url(#id)` refs)
 * so duplicated icons across hidden Desktop/Tablet HUDs and open mini-trays
 * NEVER suffer browser SVG gradient-ID collisions!
 */
function svgIcon(body: string): string {
  return `<svg class="item-icon-svg" viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" focusable="false">${body}</svg>`;
}

/**
 * Custom storybook SVG icons for tools whose actual 3D model in `toys.glb` has no
 * accurate Unicode emoji (e.g. Brachio's green-vine Flower Toss Ring, glowing teal
 * Fetch Ball, golden Amber Gem, winged Firefly, striped Melon, Star-Fruit Leaf Branch,
 * and round frosty Snowball).
 */
const TOOL_SVG_ICONS: Partial<Record<KidToolId, string>> = {
  // Woven green vine toss ring with clear open center hole + pastel blossoms on the rim!
  flower_ring: svgIcon(
    '<circle cx="24" cy="24" r="16" fill="none" stroke="#1e7a41" stroke-width="9.5"/>' +
      '<circle cx="24" cy="24" r="16" fill="none" stroke="#42cf72" stroke-width="6.4"/>' +
      '<path d="M12.5 14.5 A15.5 15.5 0 0 1 35 14" fill="none" stroke="#8ff2ad" stroke-width="2.2" stroke-linecap="round"/>' +
      // 4 vibrant pastel blossoms seated neatly along the ring rim (keeping center hole wide open!)
      '<g transform="translate(24 7.5)">' +
      '<circle cx="-3.6" cy="0" r="3.1" fill="#ff7eb8"/><circle cx="3.6" cy="0" r="3.1" fill="#ff7eb8"/>' +
      '<circle cx="0" cy="-3.4" r="3.1" fill="#ff7eb8"/><circle cx="0" cy="3.4" r="3.1" fill="#ff7eb8"/>' +
      '<circle cx="0" cy="0" r="2.5" fill="#ffe46b"/>' +
      '</g>' +
      '<g transform="translate(40 24)">' +
      '<circle cx="-3.2" cy="0" r="2.8" fill="#70c0ff"/><circle cx="3.2" cy="0" r="2.8" fill="#70c0ff"/>' +
      '<circle cx="0" cy="-3.1" r="2.8" fill="#70c0ff"/><circle cx="0" cy="3.1" r="2.8" fill="#70c0ff"/>' +
      '<circle cx="0" cy="0" r="2.2" fill="#ffe46b"/>' +
      '</g>' +
      '<g transform="translate(24 40.5)">' +
      '<circle cx="-3.4" cy="0" r="2.9" fill="#ffe066"/><circle cx="3.4" cy="0" r="2.9" fill="#ffe066"/>' +
      '<circle cx="0" cy="-3.2" r="2.9" fill="#ffe066"/><circle cx="0" cy="3.2" r="2.9" fill="#ffe066"/>' +
      '<circle cx="0" cy="0" r="2.3" fill="#ff8ec4"/>' +
      '</g>' +
      '<g transform="translate(8 24)">' +
      '<circle cx="-3.2" cy="0" r="2.8" fill="#ff8ec4"/><circle cx="3.2" cy="0" r="2.8" fill="#ff8ec4"/>' +
      '<circle cx="0" cy="-3.1" r="2.8" fill="#ff8ec4"/><circle cx="0" cy="3.1" r="2.8" fill="#ff8ec4"/>' +
      '<circle cx="0" cy="0" r="2.2" fill="#ffe46b"/>' +
      '</g>',
  ),

  // Lagoon-Teal & Golden-Stripe glowing fetch ball (matches toy_ball in toys.glb!)
  ball: svgIcon(
    '<circle cx="24" cy="24" r="19" fill="#1d8f85"/>' +
      '<circle cx="23" cy="23" r="17.2" fill="#3ac8ba"/>' +
      '<path d="M6 21.5 Q24 27 42 21.5 L42 27.5 Q24 33 6 27.5 Z" fill="#ffe169"/>' +
      '<ellipse cx="24" cy="10.5" rx="6.2" ry="3.2" fill="#ffe169"/>' +
      '<ellipse cx="24" cy="38.2" rx="5.6" ry="2.8" fill="#f2c444"/>' +
      '<ellipse cx="16.5" cy="15.5" rx="4.6" ry="3" transform="rotate(-28 16.5 15.5)" fill="rgba(255,255,255,0.62)"/>' +
      '<circle cx="24" cy="24" r="19" fill="none" stroke="#156962" stroke-width="2"/>',
  ),

  // Faceted golden-honey prehistoric Amber Gem with fossil core (matches toy_amber!)
  amber: svgIcon(
    '<polygon points="24,4 39,15 36,36 24,44 12,36 9,15" fill="#d97a12" stroke="#854208" stroke-width="2" stroke-linejoin="round"/>' +
      '<polygon points="24,6 37,16 24,25 11,16" fill="#ffcb47"/>' +
      '<polygon points="11,16 24,25 24,42 13,35" fill="#f59e1d"/>' +
      '<polygon points="37,16 35,35 24,42 24,25" fill="#cf720e"/>' +
      '<polygon points="24,6 31,15 24,20 17,15" fill="#fff0a6"/>' +
      '<ellipse cx="24" cy="26" rx="3.4" ry="4.4" transform="rotate(-14 24 26)" fill="#6e320c" opacity="0.72"/>' +
      '<circle cx="17.5" cy="13.5" r="2.3" fill="#ffffff" opacity="0.82"/>',
  ),

  // Cute glowing golden-lantern Firefly bug with cyan wings (matches toy_firefly!)
  firefly: svgIcon(
    '<circle cx="26" cy="29" r="15" fill="#ffe45e" opacity="0.28"/>' +
      '<ellipse cx="14" cy="19" rx="9.5" ry="5.5" transform="rotate(-32 14 19)" fill="#c9f7ff" stroke="#4fb7cc" stroke-width="1.6"/>' +
      '<ellipse cx="34" cy="17" rx="9.5" ry="5.5" transform="rotate(28 34 17)" fill="#c9f7ff" stroke="#4fb7cc" stroke-width="1.6"/>' +
      '<ellipse cx="25" cy="30" rx="9" ry="10.5" transform="rotate(-14 25 30)" fill="#ffcf33" stroke="#b87609" stroke-width="1.8"/>' +
      '<ellipse cx="23.5" cy="29" rx="5.2" ry="6.5" transform="rotate(-14 23.5 29)" fill="#fff5a8"/>' +
      '<circle cx="21" cy="16.5" r="6.2" fill="#2c5960" stroke="#18383d" stroke-width="1.6"/>' +
      '<circle cx="19" cy="15.5" r="1.5" fill="#ffffff"/>' +
      '<circle cx="23.2" cy="15" r="1.3" fill="#ffffff"/>' +
      '<path d="M18 11 Q15 6 12 7" fill="none" stroke="#2c5960" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M23 10.5 Q24 5.5 27.5 6" fill="none" stroke="#2c5960" stroke-width="1.8" stroke-linecap="round"/>',
  ),

  // Plump dark-green & lime striped prehistoric bowling Melon (matches toy_melon!)
  melon: svgIcon(
    '<path d="M24 9 Q27 3 32 5" fill="none" stroke="#7a5230" stroke-width="3.2" stroke-linecap="round"/>' +
      '<ellipse cx="24" cy="26.5" rx="18.5" ry="16.5" fill="#2f8540" stroke="#1c5928" stroke-width="2"/>' +
      '<path d="M16 11.5 Q9 26.5 16 41.5" fill="none" stroke="#9ee368" stroke-width="3.6" stroke-linecap="round"/>' +
      '<path d="M24 10.5 L24 42.5" fill="none" stroke="#9ee368" stroke-width="3.8" stroke-linecap="round"/>' +
      '<path d="M32 11.5 Q39 26.5 32 41.5" fill="none" stroke="#9ee368" stroke-width="3.6" stroke-linecap="round"/>' +
      '<ellipse cx="16" cy="19" rx="4.2" ry="2.6" transform="rotate(-30 16 19)" fill="rgba(255,255,255,0.45)"/>',
  ),

  // Woody canopy twig with emerald leaves + golden star-fruit buds (matches toy_leaf_branch!)
  leaf_branch: svgIcon(
    '<path d="M7 38 Q22 28 40 13" fill="none" stroke="#7a5230" stroke-width="4.2" stroke-linecap="round"/>' +
      '<ellipse cx="15" cy="23" rx="8.5" ry="4.6" transform="rotate(-42 15 23)" fill="#39bf65" stroke="#1e7a41" stroke-width="1.5"/>' +
      '<ellipse cx="24" cy="33" rx="8.5" ry="4.6" transform="rotate(24 24 33)" fill="#39bf65" stroke="#1e7a41" stroke-width="1.5"/>' +
      '<ellipse cx="27" cy="15" rx="9" ry="4.8" transform="rotate(-35 27 15)" fill="#62de7d" stroke="#1e7a41" stroke-width="1.5"/>' +
      '<ellipse cx="37" cy="23" rx="8" ry="4.4" transform="rotate(18 37 23)" fill="#62de7d" stroke="#1e7a41" stroke-width="1.5"/>' +
      '<circle cx="20" cy="25" r="4.6" fill="#ffd84d" stroke="#c98412" stroke-width="1.5"/>' +
      '<circle cx="33" cy="16" r="4.3" fill="#ffd84d" stroke="#c98412" stroke-width="1.5"/>' +
      '<circle cx="18.6" cy="23.6" r="1.4" fill="#fff9d6"/>' +
      '<circle cx="31.8" cy="14.7" r="1.3" fill="#fff9d6"/>',
  ),

  // Plump hand-packed white-and-ice-blue winter Snowball (matches toy_snowball!)
  snowball: svgIcon(
    '<circle cx="24" cy="24" r="18" fill="#b7dff7" stroke="#5ca2cf" stroke-width="2"/>' +
      '<circle cx="22.5" cy="22.5" r="15.8" fill="#f3faff"/>' +
      '<ellipse cx="17" cy="16" rx="5.2" ry="3.3" transform="rotate(-28 17 16)" fill="#ffffff"/>' +
      '<circle cx="31" cy="29" r="3.4" fill="#d4effc"/>' +
      '<path d="M35 11 L36.5 14.5 L40 16 L36.5 17.5 L35 21 L33.5 17.5 L30 16 L33.5 14.5 Z" fill="#ffffff" stroke="#6cc2f0" stroke-width="1"/>' +
      '<circle cx="13" cy="31" r="2.2" fill="#d4effc"/>',
  ),
};

const WEARABLE_EMOJI_FALLBACK: Record<WearableId, string> = {
  santa_hat: '🎅',
  cozy_scarf: '🧣',
  explorer_hat: '🤠',
  bow_tie: '🎀',
  golden_crown: '👑',
  star_shades: '🕶️',
  superhero_cape: '🦸',
  wizard_hat: '🧙',
  aviator_goggles: '🥽',
};

/**
 * Custom storybook SVG icons for wearables whose emoji was a human face/person or
 * wrong item (Santa face, cowboy face, pink hair ribbon, plain shades, human hero/wizard).
 */
const WEARABLE_SVG_ICONS: Partial<Record<WearableId, string>> = {
  // Plush red Santa Hat with fluffy white brim & pom-pom (not Santa's bearded face!)
  santa_hat: svgIcon(
    '<path d="M9 32 Q14 10 31 11 Q38 11 40 20 Q33 17 29 22 L33 32 Z" fill="#e53935" stroke="#991b1b" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M15 27 Q18 16 28 15" fill="none" stroke="#ff7a75" stroke-width="2.4" stroke-linecap="round"/>' +
      '<rect x="6" y="30" width="31" height="9" rx="4.5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.8"/>' +
      '<circle cx="40" cy="21" r="5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.8"/>',
  ),

  // Tan Safari Explorer Hat with dark brown leather hatband (not a cowboy smiley face!)
  explorer_hat: svgIcon(
    '<ellipse cx="24" cy="33" rx="20" ry="6.5" fill="#b38246" stroke="#6e4a20" stroke-width="2"/>' +
      '<path d="M12 31 Q13 13 24 13 Q35 13 36 31 Z" fill="#deb376" stroke="#7a5324" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M12.5 28 Q24 31.5 35.5 28 L35 23.5 Q24 27 13 23.5 Z" fill="#6b4226"/>' +
      '<rect x="21" y="25" width="6" height="4.5" rx="1.2" fill="#f5c94c" stroke="#8a5e10" stroke-width="1"/>' +
      '<path d="M18 18 Q24 15.5 30 18" fill="none" stroke="#f2d6a7" stroke-width="2" stroke-linecap="round"/>',
  ),

  // Dapper Crimson & Gold Bow Tie (not a pink hair ribbon!)
  bow_tie: svgIcon(
    '<path d="M6 15 L22 22 L22 26 L6 33 Q4 24 6 15 Z" fill="#d9383a" stroke="#8c1d1f" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M42 15 L26 22 L26 26 L42 33 Q44 24 42 15 Z" fill="#d9383a" stroke="#8c1d1f" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M10 21 L18 23.5 M10 27 L18 24.5 M38 21 L30 23.5 M38 27 L30 24.5" stroke="#ff7a7c" stroke-width="1.8" stroke-linecap="round"/>' +
      '<rect x="19.5" y="18.5" width="9" height="11" rx="3.2" fill="#f7c948" stroke="#9c6c10" stroke-width="1.8"/>',
  ),

  // Glamorous Golden 5-Point Star Shades (not plain black rectangles!)
  star_shades: svgIcon(
    '<path d="M19 23 Q24 19 29 23" fill="none" stroke="#f5b82e" stroke-width="3.4" stroke-linecap="round"/>' +
      '<polygon points="13,10 15.7,17.2 23.4,17.5 17.4,22.3 19.4,29.8 13,25.5 6.6,29.8 8.6,22.3 2.6,17.5 10.3,17.2" fill="#2c3563" stroke="#ffd23f" stroke-width="2.8" stroke-linejoin="round"/>' +
      '<polygon points="35,10 37.7,17.2 45.4,17.5 39.4,22.3 41.4,29.8 35,25.5 28.6,29.8 30.6,22.3 24.6,17.5 32.3,17.2" fill="#2c3563" stroke="#ffd23f" stroke-width="2.8" stroke-linejoin="round"/>' +
      '<line x1="9.5" y1="18.5" x2="13.5" y2="15.5" stroke="#a6c8ff" stroke-width="2" stroke-linecap="round"/>' +
      '<line x1="31.5" y1="18.5" x2="35.5" y2="15.5" stroke="#a6c8ff" stroke-width="2" stroke-linecap="round"/>',
  ),

  // Flowing Crimson & Gold Superhero Cape (not a human person!)
  superhero_cape: svgIcon(
    '<path d="M15 11 L33 11 L42 39 Q32 35 24 41 Q16 35 6 39 Z" fill="#e53935" stroke="#8f1d1d" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M17 15 L11 35 M31 15 L37 35" stroke="#ff7370" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>' +
      '<path d="M14 11 Q24 16 34 11" fill="none" stroke="#ffd23f" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="15" cy="11.5" r="3" fill="#ffe169" stroke="#a16c08" stroke-width="1.3"/>' +
      '<circle cx="33" cy="11.5" r="3" fill="#ffe169" stroke="#a16c08" stroke-width="1.3"/>' +
      '<polygon points="24,18 25.9,22.4 30.6,22.8 27,25.9 28.1,30.5 24,28 19.9,30.5 21,25.9 17.4,22.8 22.1,22.4" fill="#ffe169"/>',
  ),

  // Midnight-Indigo Starry Wizard Hat (not a bearded wizard person!)
  wizard_hat: svgIcon(
    '<ellipse cx="24" cy="36" rx="19.5" ry="6" fill="#282a70" stroke="#141645" stroke-width="2"/>' +
      '<path d="M11 35 Q17 16 27 5 Q30 17 37 35 Z" fill="#3b3fa1" stroke="#181a52" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M12.5 34 Q24 37.5 35.5 34 L34.5 30 Q24 33 13.5 30 Z" fill="#f5c94c"/>' +
      '<path d="M25.5 16 A4.5 4.5 0 1 0 25.5 25 A3.5 3.5 0 1 1 25.5 16 Z" fill="#ffe46b"/>' +
      '<circle cx="19" cy="26" r="1.8" fill="#ffe46b"/>' +
      '<circle cx="29.5" cy="24.5" r="1.5" fill="#fff4b0"/>',
  ),
};

const TRICK_EMOJI_FALLBACK: Record<TrickId, string> = {
  trick_rawr: '🦖',
  trick_spin: '🌀',
  trick_highfive: '🙌',
  curious_tilt: '🤔',
  yawn_stretch: '🥱',
  happy_dance: '🎶',
  shy_peek: '🫣',
  trick_serenade: '🎵',
};

/**
 * Custom storybook SVG icons for tricks whose emoji was a mismatched animal/human
 * (Lion for dino Tiny Rawr, flamenco woman in red dress for Happy Dance).
 */
const TRICK_SVG_ICONS: Partial<Record<TrickId, string>> = {
  // Playful comic dino-roar sonic burst (fits all 4 dino species — no lion!)
  trick_rawr: svgIcon(
    '<polygon points="17,12 20.5,19 28,16.5 23,23.5 28,31 20,28.5 16,36 14.5,27.5 7,28 12.5,22 7.5,15.5 15.5,18" fill="#ff7c43" stroke="#b53b10" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<circle cx="17.5" cy="23.5" r="4.5" fill="#ffe46b"/>' +
      '<path d="M30 16 Q35.5 24 30 32" fill="none" stroke="#ff9f38" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M36 11 Q43.5 24 36 37" fill="none" stroke="#ffd24d" stroke-width="3.2" stroke-linecap="round"/>',
  ),

  // Cheerful bouncing musical star with dance wiggles (no flamenco lady!)
  happy_dance: svgIcon(
    '<path d="M6 21 Q9 16 12 21 M36 21 Q39 16 42 21" fill="none" stroke="#7dd3fc" stroke-width="2.6" stroke-linecap="round"/>' +
      '<polygon points="24,8 28.4,17.4 38.6,18.7 31.1,25.8 33,36 24,31 15,36 16.9,25.8 9.4,18.7 19.6,17.4" fill="#ffd84d" stroke="#c98412" stroke-width="2" stroke-linejoin="round"/>' +
      '<circle cx="20.5" cy="22.5" r="1.7" fill="#4a2e08"/>' +
      '<circle cx="27.5" cy="22.5" r="1.7" fill="#4a2e08"/>' +
      '<path d="M21 26.5 Q24 29.2 27 26.5" fill="none" stroke="#4a2e08" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M36 9 L36 15 M36 9 L41 7.5 L41 13.5" fill="none" stroke="#ff7eb8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="34.5" cy="15.2" r="2" fill="#ff7eb8"/>',
  ),
};

/**
 * Custom storybook SVG icons for Fun Drawer actions whose emoji didn't match the 3D
 * prop/action (piano for Rainbow Xylophone, red circle for Sky Hoops, drum for
 * Starlight Stomp Dance, generic sparkles for Grooming, duplicate monkey for Table Hide,
 * and kangaroo for Happy Hop).
 */
const ACTION_SVG_ICONS: Record<HudActionIconId, string> = {
  // 6-bar colorful Rainbow wooden Floor Mini-Xylophone (not a black-and-white piano!)
  xylophone: svgIcon(
    '<path d="M5 17 L43 13 L43 35 L5 39 Z" fill="#b87b3e" stroke="#73471c" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<rect x="7" y="13" width="4.6" height="26" rx="2" fill="#f05454"/>' +
      '<rect x="13" y="14" width="4.6" height="24" rx="2" fill="#ff9a3c"/>' +
      '<rect x="19" y="15" width="4.6" height="22" rx="2" fill="#ffe054"/>' +
      '<rect x="25" y="16" width="4.6" height="20" rx="2" fill="#4cc97a"/>' +
      '<rect x="31" y="17" width="4.6" height="18" rx="2" fill="#45b8e6"/>' +
      '<rect x="37" y="18" width="4.6" height="16" rx="2" fill="#a774f5"/>' +
      '<line x1="25" y1="6" x2="36" y2="14" stroke="#f5d7a1" stroke-width="2.4" stroke-linecap="round"/>' +
      '<circle cx="37" cy="14.5" r="3" fill="#ff6b8b" stroke="#991b3b" stroke-width="1.2"/>',
  ),

  // Glowing golden-cyan tilted 3D aerial Sky Hoop (distinct from Flower Ring!)
  hoops: svgIcon(
    '<ellipse cx="24" cy="24" rx="17" ry="12" transform="rotate(-18 24 24)" fill="none" stroke="#45d9cc" stroke-width="7.5" opacity="0.55"/>' +
      '<ellipse cx="24" cy="24" rx="17" ry="12" transform="rotate(-18 24 24)" fill="none" stroke="#f5be42" stroke-width="4.4"/>' +
      '<path d="M10 19 Q17 11 29 12" fill="none" stroke="#fff4b8" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M5 33 Q12 31 18 33" fill="none" stroke="#9ef7ee" stroke-width="2.2" stroke-linecap="round"/>' +
      '<circle cx="38" cy="12" r="2.4" fill="#fff3a8"/>',
  ),

  // Glowing pastel starlight floor ripples for Brachio Stomp Dance (matches QuickRing3D!)
  stomp_dance: svgIcon(
    '<ellipse cx="24" cy="33" rx="19" ry="8.5" fill="none" stroke="#60a5fa" stroke-width="3.2"/>' +
      '<ellipse cx="24" cy="33" rx="12" ry="5.2" fill="none" stroke="#fde047" stroke-width="2.8"/>' +
      '<ellipse cx="24" cy="31" rx="5.5" ry="4" fill="#7db3ff" stroke="#2563eb" stroke-width="1.5"/>' +
      '<circle cx="19" cy="26.5" r="2.1" fill="#7db3ff"/>' +
      '<circle cx="24" cy="25" r="2.3" fill="#7db3ff"/>' +
      '<circle cx="29" cy="26.5" r="2.1" fill="#7db3ff"/>' +
      '<path d="M12 14 L13.5 17.5 L17 19 L13.5 20.5 L12 24 L10.5 20.5 L7 19 L10.5 17.5 Z" fill="#ffe46b"/>' +
      '<path d="M36 10 L37.2 13 L40 14.2 L37.2 15.4 L36 18.4 L34.8 15.4 L32 14.2 L34.8 13 Z" fill="#f472b6"/>',
  ),

  // Cozy teal & warm-wood grooming brush (matches ThoughtBubble3D groom_brush!)
  groom: svgIcon(
    '<g transform="rotate(-36 24 24)">' +
      '<rect x="20.5" y="25" width="7" height="17" rx="3.5" fill="#d98a4e" stroke="#854b1e" stroke-width="1.8"/>' +
      '<ellipse cx="24" cy="17" rx="10.5" ry="12.5" fill="#3ec2aa" stroke="#1b7868" stroke-width="1.8"/>' +
      '<circle cx="19.5" cy="13" r="1.9" fill="#ffe58f"/>' +
      '<circle cx="24" cy="11" r="1.9" fill="#ffe58f"/>' +
      '<circle cx="28.5" cy="13" r="1.9" fill="#ffe58f"/>' +
      '<circle cx="20.5" cy="19" r="1.9" fill="#ffe58f"/>' +
      '<circle cx="27.5" cy="19" r="1.9" fill="#ffe58f"/>' +
      '</g>',
  ),

  // Wooden coffee table with cute peeking eyes underneath (zero duplicate monkey!)
  table_hide: svgIcon(
    '<rect x="5" y="13" width="38" height="7" rx="3" fill="#c98749" stroke="#75471c" stroke-width="2"/>' +
      '<rect x="9" y="20" width="4.5" height="20" rx="2" fill="#9c622d"/>' +
      '<rect x="34.5" y="20" width="4.5" height="20" rx="2" fill="#9c622d"/>' +
      '<path d="M15 34 Q24 22 33 34 Z" fill="#3ac2b5" stroke="#186e66" stroke-width="1.6"/>' +
      '<circle cx="20.5" cy="29" r="3.4" fill="#ffffff"/>' +
      '<circle cx="27.5" cy="29" r="3.4" fill="#ffffff"/>' +
      '<circle cx="21" cy="29.3" r="1.8" fill="#1e293b"/>' +
      '<circle cx="28" cy="29.3" r="1.8" fill="#1e293b"/>',
  ),

  // Bouncy joyful hop arc with upward star burst (no kangaroo!)
  happy_hop: svgIcon(
    '<path d="M9 37 Q24 14 39 37" fill="none" stroke="#62d9cb" stroke-width="3.6" stroke-dasharray="5 4" stroke-linecap="round"/>' +
      '<path d="M24 31 L24 11 M16.5 18.5 L24 10.5 L31.5 18.5" fill="none" stroke="#ffe169" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="11" cy="17" r="2.6" fill="#ff8ec4"/>' +
      '<circle cx="37" cy="17" r="2.6" fill="#7dd3fc"/>',
  ),
};

export function getToolIconHtml(toolId: KidToolId): string {
  return TOOL_SVG_ICONS[toolId] ?? KID_TOOL_META[toolId].emoji;
}

export function getWearableIconHtml(wearableId: WearableId): string {
  return WEARABLE_SVG_ICONS[wearableId] ?? WEARABLE_EMOJI_FALLBACK[wearableId];
}

export function getTrickIconHtml(trickId: TrickId): string {
  return TRICK_SVG_ICONS[trickId] ?? TRICK_EMOJI_FALLBACK[trickId];
}

export function getActionIconHtml(actionId: HudActionIconId): string {
  return ACTION_SVG_ICONS[actionId];
}
