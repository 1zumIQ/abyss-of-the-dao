import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import type { EntryContentResolver } from '@daoyuan/domain/entry-content/resource';

import { submissionContentCodec } from './content';
import {
  collectLegacyEntryContentMarkers,
  frozenRecordHashMatches,
  frozenRecordIdentityMatches,
  legacyEntryContentMarker,
  normalizeLegacyEntryContentRecord,
  reconstructLegacyEntryContentRecord,
  verifyLegacyEntryContentRecord,
} from './legacy-entry-content-storage';
import { packageReleaseAuthoringSnapshotCodec } from './published-authoring-snapshot';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const modPackageId = `mod:${publisherId}.snow`;
const releaseId = '01890d57-02d8-7cc1-98a1-123456789a0c';
const source = { privateObjectId: '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f', blobId: `sha256:${'d'.repeat(64)}`, byteLength: 300 };

// The released body exactly as a shipped v1 SubmissionContent froze it.
const regexContent = {
  id: regexId, scriptName: '示例正则', disabled: false, runOnEdit: true, findRegex: '/门派/(.*)/', trimStrings: [],
  replaceString: '$1', placement: [1], substituteRegex: 0, minDepth: null, maxDepth: 0, markdownOnly: false, promptOnly: true,
};
const frozenContentV1 = {
  schemaVersion: 1,
  data: {
    package: { type: 'mod', id: modPackageId, name: `${publisherId}.snow`, version: '1.0.0', displayName: '示例 MOD', publisherId },
    summary: '一个用于夹具的最小 MOD',
    tags: ['story'],
    dependencies: { 'daoyuan.core': '^1.0.0' },
    conflicts: {},
    entries: { [entryId]: { type: 'regex', content: regexContent } },
    ordering: { worldbookOrder: [], regexOrder: [entryId], styleOrder: [] },
    readme: null,
    styles: {},
    assets: {},
  },
};

function marked<Value extends { data: object }>(record: Value, path: (data: never) => Record<string, unknown>): Value {
  const copy = structuredClone(record);
  const entries = path(copy.data as never);
  entries[entryId] = {
    type: 'regex',
    content: legacyEntryContentMarker(source, { name: '示例正则', enabled: true, localId: regexId }),
  };
  return copy;
}

function identify(value: unknown) {
  const canonical = canonicalizeJson(value);
  return { sha256: createHash('sha256').update(canonical).digest('hex'), payloadBytes: Buffer.byteLength(canonical) };
}

const resolver: EntryContentResolver = {
  read: async () => ({ contentVersion: 1, type: 'regex', content: regexContent }) as never,
};

describe('legacy entry content storage', () => {
  const markedContent = marked(frozenContentV1, (data: { entries: Record<string, unknown> }) => data.entries);

  it('reconstructs the exact historical canonical value', async () => {
    expect(collectLegacyEntryContentMarkers(markedContent)).toHaveLength(1);
    const reconstructed = await reconstructLegacyEntryContentRecord(markedContent, resolver);

    expect(canonicalizeJson(reconstructed)).toBe(canonicalizeJson(frozenContentV1));
  });

  it('normalizes marked content to current references without fetching', () => {
    const decoded = submissionContentCodec.decode(normalizeLegacyEntryContentRecord('submission_content', markedContent));

    expect(decoded.data.entries[entryId]).toEqual({
      type: 'regex', operation: 'add', name: '示例正则', enabled: true, localId: regexId, source: { kind: 'draft_private', ...source },
    });
    expect(decoded.data.openingPresets).toEqual({});
  });

  it('binds released markers to their own release', () => {
    const snapshot = {
      schemaVersion: 1,
      data: {
        releaseId,
        packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a02',
        packageId: modPackageId,
        version: '1.0.0',
        sourceSubmissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
        sourceContentHash: 'a'.repeat(64),
        environment: 'production',
        content: markedContent,
      },
    };
    const decoded = packageReleaseAuthoringSnapshotCodec.decode(
      normalizeLegacyEntryContentRecord('release_authoring_snapshot', snapshot),
    );

    expect(decoded.data.content.data.entries[entryId]).toMatchObject({
      source: { kind: 'inherited_release', releaseId, privateObjectId: source.privateObjectId },
    });
  });

  it('reads marked records through the current codecs without fetching', () => {
    const decoded = submissionContentCodec.decode(markedContent);

    expect(decoded.data.entries[entryId]).toMatchObject({ type: 'regex', source: { kind: 'draft_private', ...source } });
  });

  it('defers a marked record identity to full readers and verifies its reconstruction', async () => {
    const recorded = identify(frozenContentV1);

    expect(frozenRecordIdentityMatches(markedContent, identify(markedContent), recorded)).toBe(true);
    expect(frozenRecordIdentityMatches(frozenContentV1, identify(markedContent), recorded)).toBe(false);
    expect(frozenRecordHashMatches(markedContent, identify(markedContent).sha256, recorded.sha256)).toBe(true);
    expect(frozenRecordHashMatches(frozenContentV1, identify(markedContent).sha256, recorded.sha256)).toBe(false);
    expect(frozenRecordHashMatches(frozenContentV1, recorded.sha256, recorded.sha256)).toBe(true);
    const read = vi.fn(resolver.read);
    const verified = await verifyLegacyEntryContentRecord(markedContent, recorded, { read }, identify);
    expect(await verified?.read(source)).toMatchObject({ content: regexContent });
    expect(read).toHaveBeenCalledTimes(1);
    // A release authoring snapshot records its hash alone.
    const { sha256 } = recorded;
    expect(await verifyLegacyEntryContentRecord(markedContent, { sha256 }, resolver, identify)).not.toBeNull();
    expect(await verifyLegacyEntryContentRecord(markedContent, { sha256: 'f'.repeat(64) }, resolver, identify)).toBeNull();
    await expect(verifyLegacyEntryContentRecord(markedContent, recorded, {
      read: async () => ({ contentVersion: 1, type: 'regex', content: { ...regexContent, replaceString: '$2' } }) as never,
    }, identify)).resolves.toBeNull();
  });
});

describe('reconstructLegacyEntryContentRecord batching', () => {
  it('reads each object once with bounded concurrency', async () => {
    const source = (index: number) => ({
      privateObjectId: `object-${index}`,
      blobId: `blob-${index}`,
      byteLength: 1,
    });
    const marked = (index: number) => ({
      type: 'script',
      content: legacyEntryContentMarker(source(index), { name: 'Script', enabled: true, localId: null }),
    });
    let reading = 0;
    let peak = 0;
    const read = vi.fn(async () => {
      peak = Math.max(peak, ++reading);
      await Promise.resolve();
      reading -= 1;
      return { type: 'script', content: {} } as never;
    });
    await reconstructLegacyEntryContentRecord({
      entries: [...Array.from({ length: 20 }, (_, index) => marked(index)), marked(0)],
    }, { read });
    expect(read).toHaveBeenCalledTimes(20);
    expect(peak).toBeLessThanOrEqual(8);
  });
});
