import { describe, expect, it } from 'vitest';
import { selectLatestIsoTimestamp } from './build-data';

describe('selectLatestIsoTimestamp', () => {
  it('uses the newest provided timestamp', () => {
    const generatedAt = selectLatestIsoTimestamp([
      '2026-06-01T00:00:00.000Z',
      '2026-06-08T00:00:00.000Z',
      '2026-06-07T12:00:00.000Z',
    ]);

    expect(generatedAt.toISOString()).toBe('2026-06-08T00:00:00.000Z');
  });
});
