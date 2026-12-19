import { describe, expect, it } from 'vitest';

import {
  WorkshopCardManifestAdministrationSchemaVersion,
  cardManifestAdministrationResponseCodec,
} from './contracts';

const hash = `sha256:${'a'.repeat(64)}`;
const summary = {
  coreVersion: '5.2.0',
  cardManifestHash: hash,
  publishedSchemaVersion: 1 as const,
  source: {
    catalogVersion: 'v52' as const,
    formalName: 'DaoYuan',
    aliases: ['道渊'],
    contentHash: hash,
  },
  entryCount: 1,
  entryGroupCount: 1,
};
const domainOnlyHash = `sha256:${'b'.repeat(64)}`;
const view = {
  schemaVersion: WorkshopCardManifestAdministrationSchemaVersion,
  items: [summary],
  selected: {
    ...summary,
    validation: 'loader-and-codec-valid' as const,
    coreId: 'daoyuan.core' as const,
    entries: [{
      entryId: 'daoyuan.worldbook.core',
      kind: 'worldbook' as const,
      provenance: 'source-backed' as const,
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook' as const,
        sourceId: 0,
        sourceName: 'Core',
        contentHash: hash,
        tavernObservableHash: domainOnlyHash,
      },
    }],
    entryGroups: [{
      id: 'daoyuan.realm.core',
      displayName: 'Core realm',
      description: 'Core entries',
      memberCounts: [{ kind: 'worldbook' as const, count: 1 }],
      members: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook' as const,
        defaultEnabled: true,
      }],
    }],
  },
};

describe('CardManifest administration response codec', () => {
  it('writes only the current Envelope and projects undeclared fields out', () => {
    const encoded = cardManifestAdministrationResponseCodec.encode(view);

    expect(encoded.schemaVersion).toBe(2);
    expect(encoded.data.selected.entries[0]).toEqual({
      entryId: 'daoyuan.worldbook.core',
      kind: 'worldbook',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 0,
        sourceName: 'Core',
        contentHash: hash,
      },
    });
    expect(JSON.stringify(encoded)).not.toContain('tavernObservableHash');
  });

  it('reads the current Envelope and strips unrelated additive fields', () => {
    const decoded = cardManifestAdministrationResponseCodec.decode({
      schemaVersion: 2,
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

  it('rejects known fields with invalid types', () => {
    expect(cardManifestAdministrationResponseCodec.safeDecode({
      schemaVersion: 2,
      data: {
        ...view,
        selected: {
          ...view.selected,
          entryGroupCount: '1',
        },
      },
    }).success).toBe(false);
  });

  it('rejects a core other than the single DaoYuan core', () => {
    expect(cardManifestAdministrationResponseCodec.safeDecode({
      schemaVersion: 2,
      data: {
        ...view,
        selected: { ...view.selected, coreId: 'daoyuan.characters' },
      },
    }).success).toBe(false);
  });

  it('rejects the shipped component-view v1 bytes, which an open page refreshes past', () => {
    // A current-only page projection (schema evolution §2.1): a page still holding v1 reloads
    // instead of being read.
    expect(cardManifestAdministrationResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":1,"data":{"schemaVersion":1,"items":[{"coreVersion":"5.2.0","cardManifestHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":{"catalogVersion":"v52","formalName":"DaoYuan","aliases":["道渊"],"contentHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"componentCount":1,"entryCount":1}],"selected":{"coreVersion":"5.2.0","cardManifestHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":{"catalogVersion":"v52","formalName":"DaoYuan","aliases":["道渊"],"contentHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"componentCount":1,"entryCount":1,"validation":"loader-and-codec-valid","components":[]}}}',
    )).success).toBe(false);
  });

  it('rejects an unknown future Envelope version', () => {
    expect(cardManifestAdministrationResponseCodec.safeDecode({
      schemaVersion: 3,
      data: { ...view, schemaVersion: 3 },
    }).success).toBe(false);
  });
});
