import { describe, expect, it, vi } from 'vitest';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { buildDymodArchive, rebuildSignedDymodArchive, type BuildDymodArchiveInput } from './builder';
import { readDymodArchive } from './reader';
import {
  createDymodTestBuild,
  dymodTestEntryId,
  dymodTestSigningKeyId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';

const replacementEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const replacementPath = `worldbooks/${replacementEntryId}.json` as const;
const ownerPackageId = `mod:pub_v1_${'e'.repeat(32)}.owner` as const;
const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
const patch = [{ op: 'replace', path: '/worldbook/content', value: 'Patched snow.' }];

function bytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalizeJson(value));
}

type ReplacementBuildOptions = Readonly<{
  document?: unknown;
  documentBytes?: Uint8Array;
  /** Keep the fixture's Worldbook addition beside the replacement. */
  withAddition?: boolean;
  dependencies?: Readonly<Record<string, string>>;
  /** Also list the replacement in the Worldbook ordering. */
  orderReplacement?: boolean;
  assetCount?: number;
}>;

/** A Manifest v4 at entry-content 4 whose entries include one `replace` entry. */
function replacementBuild(options: ReplacementBuildOptions = {}) {
  const withAddition = options.withAddition ?? true;
  const fixture = createDymodTestBuild({ assetCount: options.assetCount ?? 0 });
  const source = fixture.input.manifestPayloadSource;
  const additionFiles = fixture.input.files.filter(({ path }) => withAddition || path.startsWith('README'));
  const input = {
    manifestPayloadSource: {
      ...source,
      contentVersion: 4,
      dependencies: options.dependencies ?? source.dependencies,
      entries: {
        ...(withAddition ? {
          [dymodTestEntryId]: { ...source.entries[dymodTestEntryId]!, operation: 'add' },
        } : {}),
        [replacementEntryId]: { type: 'worldbook', operation: 'replace', path: replacementPath },
      },
      ordering: {
        ...source.ordering,
        worldbookOrder: [
          ...(withAddition ? [dymodTestEntryId] : []),
          ...(options.orderReplacement === true ? [replacementEntryId] : []),
        ],
      },
    },
    files: [
      ...additionFiles,
      {
        path: replacementPath,
        bytes: options.documentBytes ?? bytes(options.document ?? { target: coreTarget, patch }),
      },
    ],
  } as unknown as BuildDymodArchiveInput;
  return { fixture, input };
}

async function expectRejectedBeforeSigning(options: ReplacementBuildOptions, code: string) {
  const { fixture, input } = replacementBuild(options);
  const sign = vi.fn(fixture.options.manifestSigner.sign);
  await expect(buildDymodArchive(input, {
    ...fixture.options,
    manifestSigner: { keyId: dymodTestSigningKeyId, sign },
  })).rejects.toMatchObject({ code });
  expect(sign).not.toHaveBeenCalled();
}

describe('replacement entries in signed Dymod archives', () => {
  it('signs, rebuilds and hostile-reads a replacement document beside an addition', async () => {
    const { fixture, input } = replacementBuild();
    const built = await buildDymodArchive(input, fixture.options);

    expect(built.manifest.schemaVersion).toBe(4);
    if (built.manifest.schemaVersion !== 4) throw new Error('Expected Manifest v4');
    expect(built.manifest.payload.contentVersion).toBe(4);
    expect(built.manifest.payload.entries[replacementEntryId]).toEqual({
      type: 'worldbook', operation: 'replace', path: replacementPath,
    });
    expect(built.manifest.payload.entries[dymodTestEntryId]).toMatchObject({ operation: 'add', defaultEnabled: true });

    const verified = await readDymodArchive(built.artifactBytes, fixture.options);
    expect(verified.manifest).toEqual(built.manifest);
    expect(verified.files.find(({ path }) => path === replacementPath)?.bytes)
      .toEqual(bytes({ target: coreTarget, patch }));

    const rebuilt = await rebuildSignedDymodArchive({ manifest: built.manifest, files: input.files }, fixture.options);
    expect(rebuilt.artifactBytes).toEqual(built.artifactBytes);
  });

  it('signs a patch-only release, which counts as runtime content', async () => {
    const { fixture, input } = replacementBuild({ withAddition: false });
    const built = await buildDymodArchive(input, fixture.options);
    expect(Object.keys(built.manifest.payload.entries)).toEqual([replacementEntryId]);
    await expect(readDymodArchive(built.artifactBytes, fixture.options)).resolves.toMatchObject({
      manifest: { payload: { ordering: { worldbookOrder: [] } } },
    });
  });

  it.each([
    ['an extra member', { target: coreTarget, patch, defaultEnabled: true }],
    ['the whole body of an addition', { displayName: 'Snow', worldbook: createDymodTestWorldbook(), images: [] }],
    ['a body instead of a patch', { target: coreTarget, content: 'Snow' }],
    ['an empty patch', { target: coreTarget, patch: [] }],
    ['an operation with an extra member', { target: coreTarget, patch: [{ ...patch[0], from: '/name' }] }],
    ['a target that is neither core nor a package', { target: { packageId: 'daoyuan.realm.xuantian', entryId: 'daoyuan.worldbook.snow' }, patch }],
  ])('rejects a replacement document with %s before signing', async (_case, document) => {
    await expectRejectedBeforeSigning({ document }, 'FILE_CONTENT_INVALID');
  });

  it('rejects a replacement document that is not canonical JSON', async () => {
    const canonical = canonicalizeJson({ target: coreTarget, patch });
    await expectRejectedBeforeSigning({ documentBytes: new TextEncoder().encode(`${canonical} `) }, 'FILE_CONTENT_INVALID');
  });

  it('rejects a replacement in an entry ordering, which holds additions only', async () => {
    const { fixture, input } = replacementBuild({ orderReplacement: true });
    await expect(buildDymodArchive(input, fixture.options)).rejects.toMatchObject({
      code: 'SEMANTIC_CLOSURE_INVALID',
      cause: [expect.objectContaining({ code: 'ordering_invalid' })],
    });
  });

  it('requires a direct dependency on the target owner and never its own package', async () => {
    const ownerTarget = { packageId: ownerPackageId, entryId: 'entry_01890d57-02d8-7cc1-98a1-1234567890aa' };
    await expectRejectedBeforeSigning({ document: { target: ownerTarget, patch } }, 'SEMANTIC_CLOSURE_INVALID');
    const ownPackage = createDymodTestBuild().packageIdentity.id;
    await expectRejectedBeforeSigning({
      document: { target: { packageId: ownPackage, entryId: dymodTestEntryId }, patch },
    }, 'SEMANTIC_CLOSURE_INVALID');
    // A core target needs core itself, not a path to it through another package.
    await expectRejectedBeforeSigning({
      dependencies: { [ownerPackageId]: '^1.0.0' },
    }, 'SEMANTIC_CLOSURE_INVALID');
  });

  it("counts the release's own images a patch value names toward its asset closure", async () => {
    const fixture = createDymodTestBuild({ assetCount: 1 });
    const blob = fixture.input.manifestPayloadSource.blobs[0]!;
    const imagePatch = [{ op: 'add', path: '/images/-', value: { url: blob.url, theme: 'Winter', tags: ['outdoor'] } }];
    // Without the README, only the patch names the asset.
    const { fixture: built, input } = replacementBuild({ assetCount: 1, document: { target: coreTarget, patch: imagePatch } });
    const withoutReadme = { ...input, files: input.files.filter(({ path }) => path !== 'README.md') };
    await expect(buildDymodArchive(withoutReadme, built.options)).resolves.toMatchObject({ manifest: { schemaVersion: 4 } });

    // A patch that names no image leaves the asset unreferenced.
    const { input: unreferenced } = replacementBuild({ assetCount: 1 });
    await expect(buildDymodArchive(
      { ...unreferenced, files: unreferenced.files.filter(({ path }) => path !== 'README.md') },
      built.options,
    )).rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });
  });
});
