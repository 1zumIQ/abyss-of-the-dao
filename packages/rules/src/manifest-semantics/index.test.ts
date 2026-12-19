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

const replacementEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
const patch = [{ op: 'replace', path: '/worldbook/content', value: 'Patched snow.' }];

/** A Manifest v4 at entry-content 4: one addition and one replacement. */
function createReplacementManifest(dependencies: Record<string, string> = { 'daoyuan.core': '^5.2.0' }) {
  const { payload, signature } = createManifest();
  return {
    schemaVersion: 4 as const,
    payload: {
      ...payload,
      dependencies,
      openingPresets: {},
      contentVersion: 4 as const,
      entries: {
        [entryId]: { ...payload.entries[entryId]!, operation: 'add' as const },
        [replacementEntryId]: {
          type: 'worldbook' as const,
          operation: 'replace' as const,
          path: `worldbooks/${replacementEntryId}.json`,
        },
      },
      ordering: { ...payload.ordering, openingPresetOrder: [], scriptOrder: [] },
      files: [...payload.files, {
        path: `worldbooks/${replacementEntryId}.json`,
        sha256: 'c'.repeat(64),
        byteLength: 12,
      }].sort((left, right) => (left.path < right.path ? -1 : 1)),
    },
    signature,
  };
}

const addition = { displayName: 'Snow', worldbook: createWorldbookEntry(), images: [] };

describe('Dymod manifest semantics of replacement entries', () => {
  it('accepts a replacement document, which has no ordering slot or switch', () => {
    const manifest = createReplacementManifest();
    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: addition,
      [replacementEntryId]: { target: coreTarget, patch },
    });
    expect(result).toMatchObject({ success: true });
  });

  it.each([
    ['ordered like an addition', (manifest: ReturnType<typeof createReplacementManifest>) => {
      manifest.payload.ordering.worldbookOrder.push(replacementEntryId);
    }, { target: coreTarget, patch }, 'ordering_invalid'],
    ['given a body', () => undefined, addition, 'entry_content_invalid'],
    ['given an extra member', () => undefined, { target: coreTarget, patch, defaultEnabled: true }, 'entry_content_invalid'],
    ['targeting its own package', () => undefined, { target: { packageId: createManifest().payload.package.id, entryId }, patch }, 'replacement_self_target'],
    ['without a direct dependency on its owner', () => undefined, {
      target: { packageId: `mod:pub_v1_${'e'.repeat(32)}.owner`, entryId },
      patch,
    }, 'replacement_owner_dependency_missing'],
  ] as const)('rejects a replacement %s', (_case, change, document, code) => {
    const manifest = createReplacementManifest();
    change(manifest);
    const result = validateManifestSemanticsV1(manifest, {
      [entryId]: addition,
      [replacementEntryId]: document,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.findings.map((finding) => finding.code)).toContain(code);
      expect(result.findings.every((finding) => (
        finding.ruleVersion === '2' || finding.ruleId === 'dymod.manifest.schema'
      ))).toBe(true);
    }
  });
});
