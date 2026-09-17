import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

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
    }],
  },
};

describe('CardManifest administration response codec', () => {
  it('writes only the current Envelope and projects undeclared fields out', () => {
    const encoded = cardManifestAdministrationResponseCodec.encode(view);
    const entry = encoded.data.selected.components[0]?.entries[0];

    expect(encoded.schemaVersion).toBe(1);
    expect(entry?.provenance).toBe('source-backed');
    if (entry?.provenance !== 'source-backed') {
      throw new Error('Expected a source-backed administration entry');
    }
    expect(entry.sourceBinding).toEqual({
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

  it('accepts build-generated Regex entries without inventing a source binding', () => {
    const generatedView = {
      ...view,
      selected: {
        ...view.selected,
        components: [{
          ...view.selected.components[0],
          entries: [{
            entryId: 'daoyuan.regex.generated',
            kind: 'regex' as const,
            provenance: 'build-generated' as const,
            defaultEnabled: true,
            derivedFromEntryId: 'daoyuan.regex.source',
            targetIdentity: {
              id: 'a6165a82-343c-478f-8307-b89717b05373',
              scriptName: 'Workshop Character Injection',
            },
          }],
        }],
      },
    };

    const encoded = cardManifestAdministrationResponseCodec.encode(generatedView);

    expect(encoded.data.selected.components[0]?.entries[0]).toMatchObject({
      provenance: 'build-generated',
      derivedFromEntryId: 'daoyuan.regex.source',
    });
    expect(encoded.data.selected.components[0]?.entries[0])
      .not.toHaveProperty('sourceBinding');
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

  it('reads the shipped frozen v1 administration bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 writer; the codec is
    // single-version, so the fixture pins the current reader against them.
    expect(decodeFrozenBytes(
      cardManifestAdministrationResponseCodec,
      '{"schemaVersion":1,"data":{"schemaVersion":1,"items":[{"coreVersion":"5.2.0","cardManifestHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":{"catalogVersion":"v52","formalName":"DaoYuan","aliases":["道渊"],"contentHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"componentCount":1,"entryCount":1}],"selected":{"coreVersion":"5.2.0","cardManifestHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":{"catalogVersion":"v52","formalName":"DaoYuan","aliases":["道渊"],"contentHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"componentCount":1,"entryCount":1,"validation":"loader-and-codec-valid","components":[]}}}',
    ).data.selected).toMatchObject({
      validation: 'loader-and-codec-valid',
      components: [],
    });
  });
});
