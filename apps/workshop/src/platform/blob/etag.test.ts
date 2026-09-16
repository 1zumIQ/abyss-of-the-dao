import { describe, expect, it } from 'vitest';

import { normalizeWorkshopBlobEtag, sameWorkshopBlobEtag } from './etag';

describe('Workshop Blob ETag normalization', () => {
  it('strips leading and trailing double quotes', () => {
    expect(normalizeWorkshopBlobEtag('"abc123"')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('abc123')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('W/"abc123"')).toBe('abc123');
    expect(normalizeWorkshopBlobEtag('""')).toBe('');
  });

  it('correctly compares equivalent ETags regardless of quotes or weak prefix', () => {
    expect(sameWorkshopBlobEtag('"etag-1"', 'etag-1')).toBe(true);
    expect(sameWorkshopBlobEtag('etag-1', '"etag-1"')).toBe(true);
    expect(sameWorkshopBlobEtag('"etag-1"', '"etag-1"')).toBe(true);
    expect(sameWorkshopBlobEtag('etag-1', 'etag-1')).toBe(true);
    expect(sameWorkshopBlobEtag('W/"etag-1"', 'etag-1')).toBe(true);
    expect(sameWorkshopBlobEtag('W/"etag-1"', '"etag-1"')).toBe(true);
  });

  it('rejects genuinely different ETags', () => {
    expect(sameWorkshopBlobEtag('"etag-1"', '"etag-2"')).toBe(false);
    expect(sameWorkshopBlobEtag('etag-1', 'etag-2')).toBe(false);
  });
});
