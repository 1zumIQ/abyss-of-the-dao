import { describe, expect, it } from 'vitest';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';

import { createCatalogReader } from '@/shared/catalog/reader';
import { resolveModalCharacterPage } from './route-resolution';

const catalog = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

describe('modal character route resolution', () => {
  it.each([
    ['renders a canonical name', { version: 'v53', name: '林若悠' }, { kind: 'render', data: { kind: 'found', version: 'v53' } }],
    ['renders the versions of a character this one lacks', { version: 'v49', name: '姜梦' }, { kind: 'render', data: { kind: 'missing-in-version' } }],
    ['redirects an alias to its character', { version: 'v53', name: '玉灵宫圣女' }, { kind: 'redirect', href: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0' }],
    ['refuses an unregistered version', { version: 'latest', name: '林若悠' }, { kind: 'not-found' }],
    ['refuses an unknown name', { version: 'v53', name: '不存在的人物' }, { kind: 'not-found' }],
  ])('%s', async (_case, params, expected) => {
    await expect(resolveModalCharacterPage(catalog, params)).resolves.toMatchObject(expected);
  });
});
