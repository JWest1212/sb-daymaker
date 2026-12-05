import { describe, it, expect } from 'vitest';
import { storedPhotosMode, unusedEmailJpegsPresent, UNUSED_EMAIL_JPEGS } from './storedPhotos';

describe('stored photo delete (Wave 4, 6.4 step 4)', () => {
  it('runs only for dry-run or delete', () => {
    expect(storedPhotosMode('dry-run')).toBe('dry-run');
    expect(storedPhotosMode('delete')).toBe('delete');
    expect(storedPhotosMode('')).toBeNull();
    expect(storedPhotosMode(undefined)).toBeNull();
    expect(storedPhotosMode('yes')).toBeNull();
  });

  it('picks only the four named email JPEGs, never the S06 email art', () => {
    const names = ['acoustic-1-night-wide.jpg', 'dance-1-night-square.jpg', 's06', 'band-1-day-wide.jpg'];
    expect(unusedEmailJpegsPresent(names)).toEqual(['art/acoustic-1-night-wide.jpg', 'art/dance-1-night-square.jpg']);
    expect(UNUSED_EMAIL_JPEGS.some((p) => p.startsWith('art/s06/'))).toBe(false);
  });
});
