import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatAnimReviewQuery, parseAnimReviewParams } from '../../../src/core/platform/animReviewParams.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');

describe('Animation Review Studio URL Params & Tooling Contract', () => {
  it('parses ?animReview query variants cleanly', () => {
    expect(parseAnimReviewParams('')).toEqual({
      active: false,
      speciesId: 'rex_baby',
      clipName: 'idle',
    });
    expect(parseAnimReviewParams('?animReview=0')).toEqual({
      active: false,
      speciesId: 'rex_baby',
      clipName: 'idle',
    });
    expect(parseAnimReviewParams('?animReview=1')).toEqual({
      active: true,
      speciesId: 'rex_baby',
      clipName: 'idle',
    });
    expect(parseAnimReviewParams('?animReview=ptero_mini')).toEqual({
      active: true,
      speciesId: 'ptero_mini',
      clipName: 'idle',
    });
    expect(parseAnimReviewParams('?animReview=trike_baby:photo_pose')).toEqual({
      active: true,
      speciesId: 'trike_baby',
      clipName: 'photo_pose',
    });
    expect(parseAnimReviewParams('?animReview=brachio_baby&clip=stomp_dance')).toEqual({
      active: true,
      speciesId: 'brachio_baby',
      clipName: 'stomp_dance',
    });
    expect(parseAnimReviewParams('?animReview=happy_dance')).toEqual({
      active: true,
      speciesId: 'rex_baby',
      clipName: 'happy_dance',
    });
  });

  it('formats canonical ?animReview query links', () => {
    expect(formatAnimReviewQuery('ptero_mini', 'sky_boop_hover')).toBe(
      '?animReview=ptero_mini%3Asky_boop_hover',
    );
  });

  it('keeps animation-review output gitignored and generator scripts wired', () => {
    const gitignore = readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8');
    expect(gitignore).toContain('animation-review/');

    expect(existsSync(join(REPO_ROOT, 'blender/scripts/generate_anim_review.py'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, 'blender/scripts/anim_review_worker.py'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, 'blender/scripts/anim_review_gallery.py'))).toBe(true);
  });
});
