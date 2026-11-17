import { describe, expect, it } from 'vitest';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { dymodManifestSchemaV1, type DymodManifestV1 } from '@daoyuan/domain/mod-content/manifest';
import { type WorldbookEntryV1 } from '@daoyuan/domain/entry-content/kind-content';

import { validationFindingSchemaV1 } from '@daoyuan/rules/findings';

import { validateManifestSemanticsV1 } from './index';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function createWorldbookEntry(): WorldbookEntryV1 {
  return {
    ...createDymodTestWorldbook(),
    content: '',
  };
}

function createManifest(): DymodManifestV1 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    schemaVersion: 1,
    payload: {
      package: {
        type: 'mod',
        id: `mod:${name}`,
        name,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId,
      },
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'worldbook',
          path: `worldbooks/${entryId}.json`,
          defaultEnabled: true,
        },
      },
      ordering: {
        worldbookOrder: [entryId],
        regexOrder: [],
        styleOrder: [],
      },
      files: [{
        path: `worldbooks/${entryId}.json`,
        sha256: 'b'.repeat(64),
        byteLength: 12,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519',
      keyId: 'workshop-v1',
      value: 'A'.repeat(86),
    },
  };
}

describe('Dymod V1 manifest semantics', () => {
  it('accepts a strict manifest and its entry-document closure', () => {
    const manifest = createManifest();
    expect(dymodManifestSchemaV1.safeParse(manifest).success).toBe(true);
    expect(validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    })).toEqual({ success: true, manifest });
  });

  it('rejects release-only unknown fields', () => {
    const invalidManifest = {
      ...createManifest(),
      unsignedMetadata: true,
    };
    expect(dymodManifestSchemaV1.safeParse(invalidManifest).success).toBe(false);
    const result = validateManifestSemanticsV1(invalidManifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings).toContainEqual(expect.objectContaining({
        code: 'manifest_invalid',
        severity: 'error',
      }));
      expect(result.findings.every((finding) => (
        validationFindingSchemaV1.safeParse(finding).success
      ))).toBe(true);
    }
  });

  it('reports cross-field identity, default, ordering, and path mismatches together', () => {
    const manifest = createManifest();
    manifest.payload.package.id = `mod:${manifest.payload.package.name}_wrong`;
    manifest.payload.entries[entryId].defaultEnabled = false;
    manifest.payload.entries[entryId].path = 'worldbooks/entry_01890d57-02d8-7cc1-98a1-abcdefabcdef.json';
    manifest.payload.ordering.worldbookOrder = [];

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toEqual(expect.arrayContaining([
        'package_identity_mismatch',
        'entry_path_mismatch',
        'entry_default_mismatch',
        'ordering_invalid',
      ]));
      expect(result.findings.every((finding) => (
        validationFindingSchemaV1.safeParse(finding).success
      ))).toBe(true);
    }
  });

  it('requires asset and blob content identities to agree one-to-one', () => {
    const manifest = createManifest();
    const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
    const blobId = `sha256:${'d'.repeat(64)}` as const;
    manifest.payload.assets[assetId] = {
      label: 'Snow',
      path: 'assets/snow.webp',
      blobId,
    };
    manifest.payload.blobs.push({
      blobId,
      url: 'https://assets.example.test/snow.webp',
      sha256: 'e'.repeat(64),
      mimeType: 'image/webp',
      width: 512,
      height: 512,
      byteLength: 128,
    });

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toContain('asset_blob_mismatch');
    }
  });

  it('does not accept a blob that has no logical asset', () => {
    const manifest = createManifest();
    const sha256 = 'f'.repeat(64);
    manifest.payload.blobs.push({
      blobId: `sha256:${sha256}`,
      url: 'https://assets.example.test/orphan.webp',
      sha256,
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 1,
    });

    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: {
        displayName: 'Snow',
        worldbook: createWorldbookEntry(),
        images: [],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map(({ code }) => code)).toContain('blob_unreferenced');
    }
  });
});
