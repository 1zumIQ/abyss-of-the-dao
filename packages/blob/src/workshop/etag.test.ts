import { describe, expect, it } from 'vitest';

import { normalizeWorkshopBlobEtag, sameWorkshopBlobEtag } from './etag';

describe('Workshop Blob ETag normalization', () => {
  it('strips leading and trailing double quotes', () => {
    expect(normalizeWorkshopBlobEtag('"abc123"')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('abc123')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('W/"abc123"')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('""')).toBe('');
  });

  it('rejects genuinely different ETags', () => {
    expect(sameWorkshopBlobEtag('"etag-1"', '"etag-2"')).toBe(false);
    expect(sameWorkshopBlobEtag('etag-1', 'etag-2')).toBe(false);
  });
});
