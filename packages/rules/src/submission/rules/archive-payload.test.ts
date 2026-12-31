import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { dymodArchiveFileCount } from '@daoyuan/domain/dymod/payload-limits';
import { WORKSHOP_LOCAL_JSON_MAX_ENTRIES } from '@daoyuan/domain/mod-content';
import {
  materializedAuthoringDraftDataSchema,
  type MaterializedAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { projectValidationSnapshotToSubmissionContent } from '@daoyuan/domain/submission/content';
import type { ValidationSnapshotDataV3 } from '@daoyuan/domain/submission/validation-snapshot';
import {
  createValidationAssetSourcesForDraft,
  createValidScriptValidationDraft,
  createValidTrustedCatalog,
  createValidValidationDraft,
  createValidValidationDraftWithAssets,
  createValidValidationSnapshot,
  validationTestIds,
  validWorldbook,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { buildDymodArchive, readDymodArchive } from '@daoyuan/rules/dymod-archive';
import { createDymodTestArchiveOptions } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { canonicalJsonByteLength } from '@daoyuan/schema/canonical-json';

import { packageLocator, styleLocator } from '../findings';
import { archivePayloadRule } from './archive-payload';

const PUBLIC_ORIGIN = 'https://workshop-public.example';
// The longest key ID, so a measured manifest is exactly the signed one.
const KEY_ID = 'k'.repeat(64);

function measured(code: string, unit: 'bytes' | 'files', used: number, limit: number, locator = packageLocator('/entries')) {
  return expect.objectContaining({ code, locator, measurement: { unit, used, limit } });
}

/** What publication does with approved content: compile, sign, then read the archive back. */
async function publish(snapshot: ValidationSnapshotDataV3) {
  const projected = projectValidationSnapshotToSubmissionContent(snapshot);
  if (!projected.success) throw new Error('The fixture must be a complete submission');
  const compiled = compileDymodContent({
    submissionContent: projected.data,
    verifiedPublicBlobs: Object.values(projected.data.assets).map(({ source }) => ({
      blobId: source.blobId,
      url: `${PUBLIC_ORIGIN}/packages/${snapshot.packageRecordId}/assets/${source.sha256}.webp`,
      sha256: source.sha256,
      mimeType: source.mimeType,
      width: source.width,
      height: source.height,
      byteLength: source.byteLength,
    })),
  });
  const options = createDymodTestArchiveOptions({
    keyId: KEY_ID,
    verificationContext: {
      schemaVersion: 1,
      expectedPackage: compiled.manifestPayloadSource.package,
      packageRecordId: snapshot.packageRecordId,
      publicBlobOrigin: PUBLIC_ORIGIN,
      trustedCatalog: createValidTrustedCatalog(),
    },
  });
  const sign = vi.fn(options.manifestSigner.sign);
  const build = () => buildDymodArchive(compiled, { ...options, manifestSigner: { keyId: KEY_ID, sign } });
  return { build, sign, read: (bytes: Uint8Array) => readDymodArchive(bytes, options) };
}

async function expectPublished(snapshot: ValidationSnapshotDataV3) {
  expect(await archivePayloadRule.evaluate(snapshot)).toEqual([]);
  const release = await publish(snapshot);
  const built = await release.build();
  const verified = await release.read(built.artifactBytes);
  expect(verified.artifactSha256).toBe(built.artifactSha256);
  return built;
}

async function expectBuilderRejects(snapshot: ValidationSnapshotDataV3) {
  const release = await publish(snapshot);
  await expect(release.build()).rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });
  expect(release.sign).not.toHaveBeenCalled();
}

function entryIds(count: number): string[] {
  return Array.from({ length: count }, (_, index) => (
    `entry_01890d57-02d8-7cc1-98a1-${(0xabc000 + index).toString(16).padStart(12, '0')}`
  ));
}

function draftWithPresets(texts: readonly string[], base = createValidValidationDraft()): MaterializedAuthoringDraftData {
  const ids = texts.map((_, index) => `entry_01890d57-02d8-7cc1-98a2-${index.toString(16).padStart(12, '0')}`);
  return materializedAuthoringDraftDataSchema.parse({
    ...base,
    openingPresets: Object.fromEntries(ids.map((id, index) => [id, {
      displayName: `Preset ${index}`,
      scope: 'partial',
      values: { opening: { kind: 'fixed', text: texts[index] } },
    }])),
    ordering: { ...base.ordering, openingPresetOrder: ids },
  });
}

/** The fixture with `count` small entries of three kinds in place of its own. */
function draftWithSmallEntries(count: number): MaterializedAuthoringDraftData {
  const base = createValidScriptValidationDraft();
  const script = base.entries[validationTestIds.scriptEntryId]!;
  const order = { worldbook: [] as string[], regex: [] as string[], script: [] as string[] };
  const entries = Object.fromEntries(entryIds(count).map((id, index) => {
    if (index % 3 === 0) {
      order.script.push(id);
      return [id, script];
    }
    if (index % 3 === 1) {
      order.regex.push(id);
      return [id, {
        type: 'regex',
        operation: 'add',
        content: {
          id: `123e4567-e89b-42d3-a456-${index.toString(16).padStart(12, '0')}`,
          scriptName: 'Snow',
          disabled: false,
          runOnEdit: false,
          findRegex: 'snow',
          trimStrings: [],
          replaceString: 'snow',
          placement: [1],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      }];
    }
    order.worldbook.push(id);
    return [id, {
      type: 'worldbook',
      operation: 'add',
      content: { displayName: 'Snow', worldbook: { ...validWorldbook(), id: index }, images: [] },
    }];
  }));
  return materializedAuthoringDraftDataSchema.parse({
    ...base,
    entries,
    ordering: {
      ...base.ordering, worldbookOrder: order.worldbook, regexOrder: order.regex, scriptOrder: order.script,
    },
  });
}

describe('archive payload rule', () => {
  // Several individually valid scripts can exhaust the aggregate payload budget.
  const scriptBody = 'x'.repeat(2_900_000);

  function snapshotWithScripts(count: number, extra: Readonly<{ readme?: string; css?: string }> = {}) {
    const base = createValidScriptValidationDraft();
    const script = base.entries[validationTestIds.scriptEntryId]!;
    const scriptIds = entryIds(count);
    const styles = extra.css === undefined ? {} : { 'assets/theme.css': extra.css };
    const draft = materializedAuthoringDraftDataSchema.parse({
      ...base,
      entries: {
        [validationTestIds.entryId]: base.entries[validationTestIds.entryId],
        ...Object.fromEntries(scriptIds.map((id) => [id, {
          ...script,
          content: { ...(script as { content: object }).content, content: scriptBody },
        }])),
      },
      ordering: { ...base.ordering, scriptOrder: scriptIds, styleOrder: Object.keys(styles) },
      readme: extra.readme ?? null,
      styles,
    });
    return createValidValidationSnapshot({ draft });
  }

  it('counts every kind of content toward the payload budget and reports the complete size', async () => {
    const readme = `${'a'.repeat(99)}\n`.repeat(19_000);
    const css = `.hero { color: white; }\n${'/* pad */\n'.repeat(45_000)}`;

    expect(await archivePayloadRule.evaluate(snapshotWithScripts(5, { readme }))).toEqual([]);
    const over = snapshotWithScripts(5, { readme, css });
    const payloadBytes = Object.values(over.draft.data.entries)
      .reduce((sum, entry) => sum + ('content' in entry ? canonicalJsonByteLength(entry.content) : 0), readme.length + css.length);
    expect(await archivePayloadRule.evaluate(over)).toEqual([
      measured('archive_payload_exceeded', 'bytes', payloadBytes, WORKSHOP_DYMOD_LIMITS.payloadBytes),
    ]);
  });
});

describe('release manifest budget', () => {
  it('publishes twelve long opening presets beside an entry, a stylesheet and an image', async () => {
    const draft = draftWithPresets(
      Array.from({ length: 12 }, () => '云'.repeat(58_192)),
      createValidValidationDraftWithAssets(['assets/snow.webp'], '.hero { background: url("./snow.webp"); }'),
    );
    const built = await expectPublished(createValidValidationSnapshot({
      draft, assetSources: createValidationAssetSourcesForDraft(draft),
    }));
    // The presets alone fill the 2 MiB that archive profile v2 gave the whole manifest.
    expect(canonicalJsonByteLength(built.manifest)).toBeGreaterThan(2 * 1024 * 1024);
  });

  it('admits a manifest that fills its budget and reports one byte more, or one more file', async () => {
    // A script keeps the content version in the signed manifest, so the measured one is exact.
    const presets = (texts: readonly string[]) => draftWithPresets(texts, createValidScriptValidationDraft());
    const text = 'x'.repeat(65_536);
    const texts = Array.from({ length: Math.floor(WORKSHOP_DYMOD_LIMITS.manifestBytes / 66_000) }, () => text);
    const small = await expectPublished(createValidValidationSnapshot({ draft: presets([...texts, 'x']) }));
    const room = WORKSHOP_DYMOD_LIMITS.manifestBytes - canonicalJsonByteLength(small.manifest);
    expect(room).toBeLessThan(text.length);

    const filled = presets([...texts, 'x'.repeat(1 + room)]);
    const built = await expectPublished(createValidValidationSnapshot({ draft: filled }));
    expect(canonicalJsonByteLength(built.manifest)).toBe(WORKSHOP_DYMOD_LIMITS.manifestBytes);

    const over = createValidValidationSnapshot({ draft: presets([...texts, 'x'.repeat(2 + room)]) });
    expect(await archivePayloadRule.evaluate(over)).toEqual([
      measured('archive_manifest_exceeded', 'bytes', WORKSHOP_DYMOD_LIMITS.manifestBytes + 1, WORKSHOP_DYMOD_LIMITS.manifestBytes),
    ]);
    await expectBuilderRejects(over);

    // The same presets no longer fit once the inventory lists a stylesheet.
    const listed = createValidValidationSnapshot({
      draft: materializedAuthoringDraftDataSchema.parse({
        ...filled,
        styles: { 'assets/theme.css': '.hero { color: white; }' },
        ordering: { ...filled.ordering, styleOrder: ['assets/theme.css'] },
      }),
    });
    expect(await archivePayloadRule.evaluate(listed)).toEqual([
      expect.objectContaining({ code: 'archive_manifest_exceeded' }),
    ]);
    await expectBuilderRejects(listed);
  });
});

describe('release image links', () => {
  function styledSnapshot(rules: number) {
    const draft = createValidValidationDraftWithAssets(
      ['assets/snow.webp'],
      Array.from({ length: rules }, (_, index) => `.pic${index} { background: url("./snow.webp"); }`).join('\n'),
    );
    return createValidValidationSnapshot({ draft, assetSources: createValidationAssetSourcesForDraft(draft) });
  }

  it('publishes a stylesheet whose repeated links stay small once published', async () => {
    await expectPublished(styledSnapshot(256));
  });

  it('reports a stylesheet that outgrows its file limit with its compiled size', async () => {
    const [finding, ...others] = await archivePayloadRule.evaluate(styledSnapshot(4_000));
    expect(others).toEqual([]);
    expect(finding).toEqual(expect.objectContaining({
      code: 'archive_file_exceeded',
      locator: styleLocator('assets/theme.css'),
      measurement: { unit: 'bytes', used: expect.any(Number), limit: WORKSHOP_DYMOD_LIMITS.cssBytes },
    }));
    // Every link takes the longest URL a configured store gives an image.
    expect(finding!.measurement!.used).toBeGreaterThan(4_000 * 300);
  });
});

describe('release opening presets', () => {
  it.each([65, 200])('publishes %i small presets in their authored order', async (count) => {
    const draft = draftWithPresets(Array.from({ length: count }, (_, index) => `Opening ${index}`));
    draft.ordering.openingPresetOrder.reverse();
    const release = await publish(createValidValidationSnapshot({ draft }));
    const { manifest } = await release.read((await release.build()).artifactBytes);
    expect(manifest.payload).toMatchObject({
      openingPresets: draft.openingPresets,
      ordering: { openingPresetOrder: draft.ordering.openingPresetOrder },
    });
  });
});

describe('release file count', () => {
  it.each([511, 512, WORKSHOP_LOCAL_JSON_MAX_ENTRIES])('publishes %i small mixed entries', async (count) => {
    const built = await expectPublished(createValidValidationSnapshot({ draft: draftWithSmallEntries(count) }));
    expect(built.files.length + 1).toBe(dymodArchiveFileCount({ entryCount: count, styleCount: 0, hasReadme: false }));
  });

  it('reports the files beyond the archive records without a byte excess', async () => {
    const limit = WORKSHOP_DYMOD_LIMITS.archiveEntries;
    // The manifest takes one record.
    expect(await archivePayloadRule.evaluate(
      createValidValidationSnapshot({ draft: draftWithSmallEntries(limit - 1) }),
    )).toEqual([]);
    expect(await archivePayloadRule.evaluate(
      createValidValidationSnapshot({ draft: draftWithSmallEntries(limit + 1) }),
    )).toEqual([measured('archive_file_count_exceeded', 'files', limit + 2, limit)]);
  });
});
