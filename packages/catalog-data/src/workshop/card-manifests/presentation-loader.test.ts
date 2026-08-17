import { describe, expect, it } from 'vitest';

import {
  createPublishedCardManifestLoader,
} from './loader';
import {
  InvalidPublishedCardManifestPresentationError,
  createPublishedCardManifestPresentationLoader,
} from './presentation-loader';
import {
  cardManifestPresentationCodec,
  type CardManifestPresentationEnvelopeV1,
} from './presentation';
import { cardManifestCodec } from './contracts';

function fixture() {
  const sourceContentHash = `sha256:${'a'.repeat(64)}` as const;
  const sourceBinding = {
    sourceType: 'worldbook' as const,
    sourceId: 227,
    sourceName: '[mvu_update]',
    contentHash: `sha256:${'b'.repeat(64)}` as const,
  };
  const manifest = cardManifestCodec.encode({
    coreVersion: '5.2.0',
    source: {
      catalogVersion: 'v52',
      formalName: '《道渊》v5.2',
      aliases: [],
      contentHash: sourceContentHash,
    },
    components: [{
      id: 'daoyuan.core',
      displayName: '道渊核心',
      description: '',
      required: true,
      memberEntryIds: [],
      dependencies: {},
      conflicts: {},
    }, {
      id: 'daoyuan.worldbook.core',
      displayName: '基础世界书',
      description: '',
      required: false,
      memberEntryIds: ['daoyuan.worldbook.mvu_update'],
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
    }],
    entries: [{
      entryId: 'daoyuan.worldbook.mvu_update',
      kind: 'worldbook',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding,
    }],
  });
  const presentation = cardManifestPresentationCodec.encode({
    coreVersion: '5.2.0',
    sourceContentHash,
    entries: [{
      entryId: 'daoyuan.worldbook.mvu_update',
      sourceBinding,
      managementPath: 'source.json#data.character_book.entries[id=227]',
      safePreview: 'protocol',
    }],
  });
  const manifestLoader = createPublishedCardManifestLoader({
    '5.2.0': () => manifest,
  });
  return { manifest, manifestLoader, presentation };
}

type MutatePresentation = (value: CardManifestPresentationEnvelopeV1) => void;
const stalePresentationCases: readonly (readonly [string, MutatePresentation])[] = [
  ['source hash', (value) => {
    value.data.sourceContentHash = `sha256:${'f'.repeat(64)}`;
  }],
  ['entry content hash', (value) => {
    value.data.entries[0]!.sourceBinding.contentHash = `sha256:${'f'.repeat(64)}`;
  }],
  ['management path', (value) => {
    value.data.entries[0]!.managementPath =
      'source.json#data.character_book.entries[id=228]';
  }],
];

describe('published CardManifest presentation loader', () => {
  it('loads a frozen projection only after exact manifest binding succeeds', async () => {
    const { manifestLoader, presentation } = fixture();
    const loader = createPublishedCardManifestPresentationLoader(manifestLoader, {
      '5.2.0': () => presentation,
    });

    const snapshot = await loader.loadSnapshot('5.2.0');

    expect(snapshot.cardManifestHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(snapshot.presentation.entries[0]).toMatchObject({
      entryId: 'daoyuan.worldbook.mvu_update',
      managementPath: 'source.json#data.character_book.entries[id=227]',
      safePreview: 'protocol',
    });
    expect(Object.isFrozen(snapshot.presentation)).toBe(true);
    expect(Object.isFrozen(snapshot.presentation.entries[0])).toBe(true);
    await expect(loader.loadSnapshot('5.2.0')).resolves.toBe(snapshot);
  });

  it.each(stalePresentationCases)(
    'fails closed when the generated %s is stale',
    async (_label, mutate) => {
      const { manifestLoader, presentation } = fixture();
      const changed = structuredClone(presentation);
      mutate(changed);
      const loader = createPublishedCardManifestPresentationLoader(manifestLoader, {
        '5.2.0': () => changed,
      });

      await expect(loader.loadSnapshot('5.2.0')).rejects.toBeInstanceOf(
        InvalidPublishedCardManifestPresentationError,
      );
    },
  );

  it('rejects incomplete registries and future envelopes', async () => {
    const { manifestLoader, presentation } = fixture();
    expect(() => createPublishedCardManifestPresentationLoader(manifestLoader, {}))
      .toThrow('presentation registry is incomplete');

    const loader = createPublishedCardManifestPresentationLoader(manifestLoader, {
      '5.2.0': () => ({ ...presentation, schemaVersion: 2 }),
    });
    await expect(loader.loadSnapshot('5.2.0')).rejects.toBeInstanceOf(
      InvalidPublishedCardManifestPresentationError,
    );
  });
});
