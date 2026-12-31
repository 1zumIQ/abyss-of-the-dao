import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { projectReviewDiffDataTransport, reviewDiffDataSchemaV1, reviewDiffDataTransportSchemaV2 } from '@daoyuan/domain/content-diff';
import { submissionContentCodec, type StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import {
  createReleaseBaselineTestFixture,
  privateAssetSource,
  validationTestIds,
  validWorldbook,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { createReviewDiff } from './diff-engine';

const id = (kind: 'entry' | 'asset', suffix: string) => `${kind}_01890d57-02d8-7cc1-98a1-123456789${suffix}`;
const worldbookIds = [id('entry', 'ac1'), id('entry', 'ac2'), id('entry', 'ac3')];
const scriptId = id('entry', 'ac4');
const replacementId = id('entry', 'ac5');
const presetIds = [id('entry', 'ac6'), id('entry', 'ac7')];
const assetId = id('asset', 'ac8');
const stylePaths = ['assets/a.css', 'assets/b.css', 'assets/c.css'];

const packageContent = createReleaseBaselineTestFixture().content;

const text = fc.constantFrom('', '\n', 'one', 'one\n', 'one\ntwo\n', '# 雪\n\n"quoted"\n');
const digest = fc.constantFrom('a'.repeat(64), 'b'.repeat(64));
const worldbooks = fc.uniqueArray(fc.tuple(fc.constantFrom(...worldbookIds), text), { selector: ([entryId]) => entryId, minLength: 1 });
const styles = fc.uniqueArray(fc.tuple(fc.constantFrom(...stylePaths), text), { selector: ([path]) => path });

/** The members every SubmissionContent version has. */
const shared = fc.record({
  version: fc.constantFrom('1.0.0', '1.1.0'),
  summary: fc.constantFrom('First', '第二'),
  tags: fc.subarray(['story', 'visual'] as const),
  dependencies: fc.constantFrom({ 'daoyuan.core': '^5.2.0' }, { 'daoyuan.core': '^5.7.0', 'mod:example.library': '^1.0.0' }),
  conflicts: fc.constantFrom({}, { 'mod:example.old': '^1.0.0' }),
  readme: fc.option(text),
  worldbooks,
  styles,
}).map(({ version, worldbooks: bodies, styles: files, ...content }) => ({
  ...content,
  package: { ...packageContent.package, version },
  styles: Object.fromEntries(files),
  assets: {},
  entries: Object.fromEntries(bodies.map(([entryId, body]) => [entryId, {
    type: 'worldbook', content: { displayName: 'Snow', worldbook: { ...validWorldbook(), content: body || 'Empty' }, images: [] },
  }])),
  ordering: { worldbookOrder: bodies.map(([entryId]) => entryId), regexOrder: [], styleOrder: files.map(([path]) => path) },
}));

/** What the shipped v1 writer froze, read through the lineage's reader. */
const historical = shared.map((data) => submissionContentCodec.decode({ schemaVersion: 1, data }).data);

const current = fc.record({
  content: historical,
  asset: fc.option(fc.record({ label: fc.constantFrom('Snow', '雪'), path: fc.constantFrom('assets/snow.webp', 'assets/ice.webp'), sha256: digest })),
  script: fc.option(fc.record({ name: fc.constantFrom('Counter', 'Timer'), enabled: fc.boolean(), sha256: digest })),
  replacement: fc.option(text),
  presets: fc.uniqueArray(fc.constantFrom(...presetIds)),
  race: fc.constantFrom('狐族', '人族'),
}).map(({ content, asset, script, replacement, presets, race }): StoredSubmissionContentData => ({
  ...content,
  entries: {
    ...content.entries,
    ...(script && { [scriptId]: {
      type: 'script', operation: 'add', name: script.name, enabled: script.enabled,
      source: { kind: 'draft_private', privateObjectId: validationTestIds.privateObjectId, blobId: `sha256:${script.sha256}`, byteLength: 40 },
    } }),
    ...(replacement !== null && { [replacementId]: {
      type: 'worldbook', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
      patch: [{ op: 'replace', path: '/worldbook/content', value: replacement }],
    } }),
  },
  assets: asset === null ? {} : { [assetId]: {
    label: asset.label, path: asset.path, blobId: `sha256:${asset.sha256}`, source: privateAssetSource({ sha256: asset.sha256 }),
  } },
  openingPresets: Object.fromEntries(presets.map((presetId) => [presetId, {
    displayName: '青丘', scope: 'partial', values: { protagonist: { race } },
  }])),
  ordering: { ...content.ordering, scriptOrder: script === null ? [] : [scriptId], openingPresetOrder: presets },
}));

describe('createReviewDiff', () => {
  it('returns its declared model and a transport within every limit, whichever contents it compares', () => {
    fc.assert(fc.property(fc.option(fc.oneof(historical, current)), current, (baseline, target) => {
      const diff = createReviewDiff({ baseline, current: target });
      expect(reviewDiffDataSchemaV1.parse(diff)).toEqual(diff);
      const transport = projectReviewDiffDataTransport(diff);
      expect(reviewDiffDataTransportSchemaV2.parse(transport)).toEqual(transport);
    }), { seed: 20261225, numRuns: 200 });
  });
});
