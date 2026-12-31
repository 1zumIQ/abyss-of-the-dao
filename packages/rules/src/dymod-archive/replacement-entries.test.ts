import { describe, expect, it, vi } from 'vitest';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { buildDymodArchive, rebuildSignedDymodArchive, type BuildDymodArchiveInput } from './builder';
import { readDymodArchive } from './reader';
import { createPublishedReplacementMerger } from '@daoyuan/rules/entry/effective';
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

/**
 * A release signed on 86b335880, before patches had a copy budget. Its script
 * patch moves `/data/pages/1` … `/data/pages/32` one place up, past the first page.
 */
const frozenReorderArchive = 'UEsDBAoAAAgAAAAAIQCs08sI0QMAANEDAAANAAAAbWFuaWZlc3QuanNvbnsicGF5bG9hZCI6eyJhc3NldHMiOnt9LCJibG9icyI6W10sImNvbmZsaWN0cyI6e30sImNvbnRlbnRWZXJzaW9uIjo1LCJkZXBlbmRlbmNpZXMiOnsiZGFveXVhbi5jb3JlIjoiXjUuMi4wIn0sImVudHJpZXMiOnsiZW50cnlfMDE4OTBkNTctMDJkOC03Y2MxLTk4YTEtMTIzNDU2Nzg5YWJlIjp7Im9wZXJhdGlvbiI6InJlcGxhY2UiLCJwYXRoIjoic2NyaXB0cy9lbnRyeV8wMTg5MGQ1Ny0wMmQ4LTdjYzEtOThhMS0xMjM0NTY3ODlhYmUuanNvbiIsInR5cGUiOiJzY3JpcHQifX0sImZpbGVzIjpbeyJieXRlTGVuZ3RoIjoyMDQ4LCJwYXRoIjoic2NyaXB0cy9lbnRyeV8wMTg5MGQ1Ny0wMmQ4LTdjYzEtOThhMS0xMjM0NTY3ODlhYmUuanNvbiIsInNoYTI1NiI6ImYwOTVhMTk4ZTkzOWQ0NTY3ZGYyNDIxNTQ5NDE2MmU1OTE3YjRmMTViNWZmNTVkODg1OTI4ZjJjNzg3NmI3ZTMifV0sIm9wZW5pbmdQcmVzZXRzIjp7fSwib3JkZXJpbmciOnsib3BlbmluZ1ByZXNldE9yZGVyIjpbXSwicmVnZXhPcmRlciI6W10sInNjcmlwdE9yZGVyIjpbXSwic3R5bGVPcmRlciI6W10sIndvcmxkYm9va09yZGVyIjpbXX0sInBhY2thZ2UiOnsiZGlzcGxheU5hbWUiOiJTbm93IiwiaWQiOiJtb2Q6cHViX3YxX2FhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhLnNub3ciLCJuYW1lIjoicHViX3YxX2FhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhLnNub3ciLCJwdWJsaXNoZXJJZCI6InB1Yl92MV9hYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYWFhYSIsInR5cGUiOiJtb2QiLCJ2ZXJzaW9uIjoiMS4wLjAifX0sInNjaGVtYVZlcnNpb24iOjQsInNpZ25hdHVyZSI6eyJhbGdvcml0aG0iOiJFZDI1NTE5Iiwia2V5SWQiOiJyZmM4MDMyLXRlc3QtdjEiLCJ2YWx1ZSI6IjVENTFwT3NYVWwtckEzbU1LalEtSGlYWHRhQ05IRjFxSHNtLUVOcFgtZnNmejFyRDZielN2cXl4RmVSQXc3bWNFdHhLQkh2anV2VEI2NUhlVW0ycURBIn19UEsDBAoAAAgAAAAAIQB3EcP7AAgAAAAIAAA3AAAAc2NyaXB0cy9lbnRyeV8wMTg5MGQ1Ny0wMmQ4LTdjYzEtOThhMS0xMjM0NTY3ODlhYmUuanNvbnsicGF0Y2giOlt7ImZyb20iOiIvZGF0YS9wYWdlcy8xIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzAifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8yIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzEifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8zIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzIifSx7ImZyb20iOiIvZGF0YS9wYWdlcy80Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzMifSx7ImZyb20iOiIvZGF0YS9wYWdlcy81Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzQifSx7ImZyb20iOiIvZGF0YS9wYWdlcy82Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzUifSx7ImZyb20iOiIvZGF0YS9wYWdlcy83Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzYifSx7ImZyb20iOiIvZGF0YS9wYWdlcy84Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzcifSx7ImZyb20iOiIvZGF0YS9wYWdlcy85Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzgifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8xMCIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy85In0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMTEiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMTAifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8xMiIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8xMSJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzEzIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzEyIn0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMTQiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMTMifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8xNSIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8xNCJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzE2Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzE1In0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMTciLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMTYifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8xOCIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8xNyJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzE5Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzE4In0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMjAiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMTkifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8yMSIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8yMCJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzIyIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzIxIn0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMjMiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMjIifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8yNCIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8yMyJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzI1Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzI0In0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMjYiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMjUifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8yNyIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8yNiJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzI4Iiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzI3In0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMjkiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMjgifSx7ImZyb20iOiIvZGF0YS9wYWdlcy8zMCIsIm9wIjoibW92ZSIsInBhdGgiOiIvZGF0YS9wYWdlcy8yOSJ9LHsiZnJvbSI6Ii9kYXRhL3BhZ2VzLzMxIiwib3AiOiJtb3ZlIiwicGF0aCI6Ii9kYXRhL3BhZ2VzLzMwIn0seyJmcm9tIjoiL2RhdGEvcGFnZXMvMzIiLCJvcCI6Im1vdmUiLCJwYXRoIjoiL2RhdGEvcGFnZXMvMzEifV0sInRhcmdldCI6eyJlbnRyeUlkIjoiZGFveXVhbi5zY3JpcHQucmVhZGVyIiwicGFja2FnZUlkIjoiZGFveXVhbi5jb3JlIn19UEsBAhQDCgAACAAAAAAhAKzTywjRAwAA0QMAAA0AAAAAAAAAAAAAAKSBAAAAAG1hbmlmZXN0Lmpzb25QSwECFAMKAAAIAAAAACEAdxHD+wAIAAAACAAANwAAAAAAAAAAAAAApIH8AwAAc2NyaXB0cy9lbnRyeV8wMTg5MGQ1Ny0wMmQ4LTdjYzEtOThhMS0xMjM0NTY3ODlhYmUuanNvblBLBQYAAAAAAgACAKAAAABRDAAAAAA=';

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

  it('installs a signed reorder of small pages past a large one', async () => {
    const verified = await readDymodArchive(Buffer.from(frozenReorderArchive, 'base64'), createDymodTestBuild().options);
    const signed = JSON.parse(new TextDecoder().decode(
      verified.files.find(({ path }) => path === `scripts/${replacementEntryId}.json`)!.bytes,
    ));
    const appendix = { title: 'Appendix', text: 'x'.repeat(270_000) };
    const sections = Array.from({ length: 32 }, (_, index) => ({ title: `Section ${index + 1}` }));
    const reader = (pages: readonly Readonly<Record<string, string>>[]) => ({
      name: 'Reader', enabled: true, content: 'void 0;', info: '',
      button: { enabled: true, buttons: [] }, data: { pages: [...pages] }, export_with: { data: true, button: true },
    });
    const merge = createPublishedReplacementMerger('script', reader([appendix, ...sections]));
    expect(merge([{ packageId: ownerPackageId, version: '1.0.0', entryId: replacementEntryId, loadOrder: 0, patch: signed.patch }]))
      .toMatchObject({ status: 'merged', content: reader([...sections, appendix]) });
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
