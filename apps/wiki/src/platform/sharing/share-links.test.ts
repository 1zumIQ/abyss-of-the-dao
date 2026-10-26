import { describe, expect, it } from 'vitest';
import { resolveWikiShareSubject } from './share-links';

describe('resolveWikiShareSubject', () => {
  it('names the catalog character of a normalized published version', async () => {
    await expect(resolveWikiShareSubject({ name: '林若悠', version: 'V51' }))
      .resolves.toEqual({ name: '林若悠', version: 'v51' });
  });

  it('reports missing characters and rejects unpublished versions', async () => {
    await expect(resolveWikiShareSubject({ name: '不存在的角色', version: 'v51' }))
      .resolves.toBeNull();
    await expect(resolveWikiShareSubject({ name: '林若悠', version: 'latest' }))
      .rejects.toThrow();
  });
});
