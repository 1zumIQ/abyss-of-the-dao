import { describe, expect, it } from 'vitest';

import { compareImageIndexSnapshots, upstreamImageIndexUrl } from './image-index-snapshot';

function snapshot(entities: Readonly<Record<string, readonly string[]>>): Uint8Array {
  return new Uint8Array(Buffer.from(JSON.stringify({
    schemaVersion: 2,
    data: {
      entities: Object.fromEntries(Object.entries(entities).map(([name, urls]) => [
        name,
        { type: 'character', images: urls.map((url) => ({ url, theme: '默认', tags: [] })) },
      ])),
    },
  })));
}

describe('compareImageIndexSnapshots', () => {
  it('separates changed image sources from unchanged entities', () => {
    const current = snapshot({ 苏灿灿: ['https://example.com/a.png'], 韩立: ['https://example.com/b.png'] });
    const next = snapshot({ 苏灿灿: ['https://example.com/a.png', 'https://example.com/c.png'], 南宫婉: ['https://example.com/d.png'] });
    expect(compareImageIndexSnapshots(current, next)).toEqual({
      identical: false,
      entities: { added: ['南宫婉'], removed: ['韩立'], changed: ['苏灿灿'] },
      sourceUrls: { added: ['https://example.com/c.png', 'https://example.com/d.png'], removed: ['https://example.com/b.png'] },
      entityCount: 2,
    });
  });

  it('reuses an identical snapshot', () => {
    const current = snapshot({ 苏灿灿: ['https://example.com/a.png'] });
    const comparison = compareImageIndexSnapshots(current, new Uint8Array(current));
    expect(comparison.identical).toBe(true);
    expect(comparison.sourceUrls).toEqual({ added: [], removed: [] });
  });

  it('pins upstream fetches to a full commit', () => {
    expect(() => upstreamImageIndexUrl('main')).toThrow(/full commit SHA/u);
    expect(upstreamImageIndexUrl('7c0dadde703dbe2c6eb19ae01ad40dfcfe44863b'))
      .toBe('https://raw.githubusercontent.com/YttriumCarbide/Daoyuan/7c0dadde703dbe2c6eb19ae01ad40dfcfe44863b/images.json');
  });
});
