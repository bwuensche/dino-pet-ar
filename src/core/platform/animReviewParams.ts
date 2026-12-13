import { ALL_SPECIES_IDS, type SpeciesId } from '../domain/species.ts';

export interface AnimReviewTarget {
  active: boolean;
  speciesId: SpeciesId;
  clipName: string;
}

const SPECIES_SET = new Set<string>(ALL_SPECIES_IDS);

function isSpeciesId(value: string): value is SpeciesId {
  return SPECIES_SET.has(value);
}

/**
 * Parses developer/QA URL query parameters for the live Three.js Animation Review Studio:
 * - `?animReview=1` -> rex_baby / idle
 * - `?animReview=ptero_mini` -> ptero_mini / idle
 * - `?animReview=trike_baby:photo_pose` -> trike_baby / photo_pose
 * - `?animReview=brachio_baby&clip=stomp_dance` -> brachio_baby / stomp_dance
 */
export function parseAnimReviewParams(search: string): AnimReviewTarget {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const raw = params.get('animReview');
  if (raw === null || raw === '' || raw === '0' || raw === 'false') {
    return { active: false, speciesId: 'rex_baby', clipName: 'idle' };
  }

  let speciesId: SpeciesId = 'rex_baby';
  let clipName = params.get('clip')?.trim() || 'idle';

  if (raw !== '1' && raw !== 'true') {
    const colonIdx = raw.indexOf(':');
    if (colonIdx > 0) {
      const sp = raw.slice(0, colonIdx).trim();
      const cl = raw.slice(colonIdx + 1).trim();
      if (isSpeciesId(sp)) speciesId = sp;
      if (cl) clipName = cl;
    } else if (isSpeciesId(raw.trim())) {
      speciesId = raw.trim() as SpeciesId;
    } else {
      clipName = raw.trim();
    }
  }

  return { active: true, speciesId, clipName };
}

export function formatAnimReviewQuery(speciesId: SpeciesId, clipName: string): string {
  return `?animReview=${encodeURIComponent(`${speciesId}:${clipName}`)}`;
}
