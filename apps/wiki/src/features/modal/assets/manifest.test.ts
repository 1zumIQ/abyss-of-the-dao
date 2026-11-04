import { describe, expect, it } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import { modalAssetsManifestSchema } from '@/features/modal/assets/contracts';
import { modalAssetsManifest } from './generated/manifest';
import {
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
} from './manifest';

describe('generated modal assets manifest', () => {
  it('is a valid current-only manifest with matching asset identities', () => {
    expect(modalAssetsManifestSchema.safeParse(modalAssetsManifest).success).toBe(true);

    const resolution = resolveModalCharacterAssetData('v53', '林若悠');
    expect(resolution).toMatchObject({
      kind: 'found',
      version: 'v53',
      canonicalName: '林若悠',
      matchedBy: 'name',
    });
    if (resolution?.kind !== 'found') throw new Error('Expected modal asset resolution');
    expect(resolution.characterAsset.identity.sourceVersion).toBe('v53');
    expect(resolution.linksAsset).toBe(modalAssetsManifest.versions.v53.linksAsset);
  });

  it('resolves aliases, missing versions, and unknown routes without projection work', () => {
    expect(resolveModalCharacterAssetData('v53', '玉灵宫圣女')).toMatchObject({
      kind: 'found',
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    expect(resolveModalCharacterAssetData('v52', '玄曦')).toEqual({
      kind: 'missing-in-version',
      version: 'v52',
      canonicalName: '玄曦',
      matchedBy: 'name',
      // Later releases may add versions; the published history stays.
      versionsWithCharacter: expect.arrayContaining(['v53', 'v54', 'v55']),
    });
    expect(resolveModalCharacterAssetData('v53', '不存在的人物')).toBeNull();
    for (const inheritedName of ['toString', 'constructor', '__proto__']) {
      expect(resolveModalCharacterAssetData('v53', inheritedName)).toBeNull();
    }
  });

  it('emits canonical static params for every version', () => {
    const params = getAllModalCharacterAssetRouteParams();
    expect(new Set(params.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
    expect(params).toContainEqual({ version: 'v53', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v53', name: '玉灵宫圣女' });
    expect(params).toContainEqual({ version: 'v54', name: '萝敏' });
  });
});
