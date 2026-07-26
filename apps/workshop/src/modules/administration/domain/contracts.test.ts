import { describe, expect, it } from 'vitest';

import {
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationResponseCodec,
} from './contracts';

const hash = `sha256:${'a'.repeat(64)}`;
const summary = {
  coreVersion: '5.2.0',
  cardManifestHash: hash,
  source: {
    catalogVersion: 'v52' as const,
    formalName: 'DaoYuan',
    aliases: ['道渊'],
    contentHash: hash,
  },
  componentCount: 1,
  entryCount: 1,
};
const domainOnlyHash = `sha256:${'b'.repeat(64)}`;
const view = {
  schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
  items: [summary],
  selected: {
    ...summary,
    validation: 'loader-and-codec-valid' as const,
    components: [{
      id: 'daoyuan.core',
      displayName: 'DaoYuan Core',
      description: 'Core entries',
      required: true,
      dependencies: [],
      conflicts: [],
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook' as const,
        defaultEnabled: true,
        sourceBinding: {
          sourceType: 'worldbook' as const,
          sourceId: 0,
          sourceName: 'Core',
          contentHash: hash,
          tavernObservableHash: domainOnlyHash,
        },
      }],
    }],
  },
};

describe('CardManifest administration response codec', () => {
  it('writes only the current Envelope and projects undeclared fields out', () => {
    const encoded = cardManifestAdministrationResponseCodec.encode(view);

    expect(encoded.schemaVersion).toBe(1);
    expect(encoded.data.selected.components[0]?.entries[0]?.sourceBinding)
      .toEqual({
        sourceType: 'worldbook',
        sourceId: 0,
        sourceName: 'Core',
        contentHash: hash,
      });
    expect(JSON.stringify(encoded)).not.toContain('tavernObservableHash');
  });

  it('reads the current Envelope and strips unrelated additive fields', () => {
    const decoded = cardManifestAdministrationResponseCodec.decode({
      schemaVersion: 1,
      responseExtension: true,
      data: {
        ...view,
        viewExtension: true,
      },
    });

    expect(decoded).toEqual(
      cardManifestAdministrationResponseCodec.encode(view),
    );
  });

  it('migrates the explicitly supported flat view v1 reader shape', () => {
    expect(cardManifestAdministrationResponseCodec.decode(view)).toEqual(
      cardManifestAdministrationResponseCodec.encode(view),
    );
  });

  it('rejects known fields with invalid types', () => {
    expect(cardManifestAdministrationResponseCodec.safeDecode({
      schemaVersion: 1,
      data: {
        ...view,
        selected: {
          ...view.selected,
          componentCount: '1',
        },
      },
    }).success).toBe(false);
  });

  it('rejects an unknown future Envelope version', () => {
    expect(cardManifestAdministrationResponseCodec.safeDecode({
      schemaVersion: 2,
      data: view,
    }).success).toBe(false);
  });
});
