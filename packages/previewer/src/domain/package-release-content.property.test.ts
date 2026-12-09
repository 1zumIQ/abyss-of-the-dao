import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { decodeReleaseDocumentWire } from '@daoyuan/domain/registry/release-document';

import { localCardSnapshot } from '../../testing/card';
import type { InstalledPackageReleaseRecognitionV1 } from './installed-package-recognition';
import {
  LocalPreviewPackageContentInvariantError,
  applyLocalPreviewPackageContentOperationV1,
  createLocalPreviewPackageContentStateV1,
  projectLocalPreviewPackageBodyIntentV1,
  projectLocalPreviewPackageContentInventoryV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  type LocalPreviewPackageContentStateV1,
} from './package-release-content';

const PACKAGE_ID = 'dlc:daoyuan.content_model';
const VERSION = '1.0.0';
const HASH = 'a'.repeat(64);

type EntryKind = 'worldbook' | 'regex';
/** How the captured local body relates to the signed one; `absent` has no claimed source. */
type LocalBody = 'exact' | 'modified' | 'unreadable' | 'absent';

type EntryCase = Readonly<{ kind: EntryKind; body: LocalBody; enabled: boolean; defaultEnabled: boolean }>;

type Operation =
  | Readonly<{ kind: 'restore-entry-original'; index: number }>
  | Readonly<{ kind: 'reset-entry-switch-default'; index: number }>
  | Readonly<{ kind: 'restore-package-original' }>
  | Readonly<{ kind: 'synchronize-switches'; enabled: readonly boolean[] }>;

function entryId(index: number): string {
  return `entry_018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
}

function signedWorldbook(index: number, enabled: boolean) {
  return { ...createDymodTestWorldbook(), id: 10 + index, keys: ['DaoYuan'], comment: 'Release title', content: `Signed body ${index}`, enabled };
}

function signedRegex(index: number, enabled: boolean) {
  return {
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    scriptName: 'Release title',
    disabled: !enabled,
    runOnEdit: false,
    findRegex: `pattern-${index}`,
    trimStrings: [],
    replaceString: `Signed replacement ${index}`,
    placement: [1],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
  };
}

function localSource(entry: EntryCase, index: number): Record<string, unknown> {
  const signed: Record<string, unknown> = entry.kind === 'worldbook'
    ? signedWorldbook(index, entry.defaultEnabled)
    : signedRegex(index, entry.defaultEnabled);
  const switchValue = entry.kind === 'worldbook' ? { enabled: entry.enabled } : { disabled: !entry.enabled };
  const body = entry.body === 'modified'
    ? (entry.kind === 'worldbook' ? { content: `Local body ${index}` } : { replaceString: `Local replacement ${index}` })
    : entry.body === 'unreadable'
      ? (entry.kind === 'worldbook' ? { keys: null } : { findRegex: null })
      : {};
  return { ...signed, ...switchValue, ...body, id: entry.kind === 'worldbook' ? 900 + index : signed.id, localOnly: 'kept' };
}

function createState(entries: readonly EntryCase[]): LocalPreviewPackageContentStateV1 {
  const worldbooks: unknown[] = [];
  const regexes: unknown[] = [];
  const claims: InstalledPackageReleaseRecognitionV1['entries'][number][] = [];
  entries.forEach((entry, index) => {
    if (entry.body === 'absent') return;
    const target = entry.kind === 'worldbook' ? worldbooks : regexes;
    claims.push({ entryId: entryId(index), sources: [{ kind: entry.kind, sourceIndex: target.length }] });
    target.push(localSource(entry, index));
  });
  const document = decodeReleaseDocumentWire({
    schemaVersion: 1,
    package: { type: 'dlc', id: PACKAGE_ID, name: 'daoyuan.content_model', version: VERSION, displayName: 'Content model' },
    summary: 'Content workspace model',
    tags: ['story'],
    artifact: { sha256: HASH, byteLength: 1_024, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: Object.fromEntries(entries.map((entry, index) => [entryId(index), entry.kind === 'worldbook'
      ? { type: 'worldbook', defaultEnabled: entry.defaultEnabled, content: { displayName: `Entry ${index}`, worldbook: signedWorldbook(index, entry.defaultEnabled), images: [] } }
      : { type: 'regex', defaultEnabled: entry.defaultEnabled, content: signedRegex(index, entry.defaultEnabled) }])),
    ordering: {
      worldbookOrder: entries.flatMap((entry, index) => (entry.kind === 'worldbook' ? [entryId(index)] : [])),
      regexOrder: entries.flatMap((entry, index) => (entry.kind === 'regex' ? [entryId(index)] : [])),
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  return createLocalPreviewPackageContentStateV1({
    snapshot: localCardSnapshot('Model card', worldbooks, regexes),
    recognition: {
      packageId: PACKAGE_ID,
      version: VERSION,
      artifactSha256Prefix: HASH.slice(0, 16),
      artifactSha256: HASH,
      status: 'available',
      analysisMode: 'full',
      entryVerification: 'release-document-required',
      entries: claims,
      diagnostics: [],
    },
    release: { packageId: PACKAGE_ID, version: VERSION, availability: 'available', document, canonicalByteLength: 2, canonicalBytes: new TextEncoder().encode('{}') },
  });
}

/** The independent model: one record per entry, updated by the documented operation rules. */
type ModelEntry = { readonly body: LocalBody; readonly actualEnabled: boolean; restored: boolean; proposedEnabled: boolean; readonly defaultEnabled: boolean };

function modelStatus(entry: ModelEntry, side: 'actual' | 'proposed') {
  if (entry.body === 'absent') return 'unverified';
  if (entry.body === 'exact' || (side === 'proposed' && entry.restored)) return 'exact';
  return 'modified-package-content';
}

const entryCase: fc.Arbitrary<EntryCase> = fc.record({
  kind: fc.constantFrom<EntryKind>('worldbook', 'regex'),
  body: fc.constantFrom<LocalBody>('exact', 'modified', 'unreadable', 'absent'),
  enabled: fc.boolean(),
  defaultEnabled: fc.boolean(),
});

const scenario = fc.array(entryCase, { minLength: 1, maxLength: 5 }).chain((entries) => fc.record({
  entries: fc.constant(entries),
  operations: fc.array(fc.oneof(
    fc.record({ kind: fc.constant('restore-entry-original' as const), index: fc.nat({ max: entries.length - 1 }) }),
    fc.record({ kind: fc.constant('reset-entry-switch-default' as const), index: fc.nat({ max: entries.length - 1 }) }),
    fc.constant({ kind: 'restore-package-original' as const }),
    fc.record({
      kind: fc.constant('synchronize-switches' as const),
      enabled: fc.array(fc.boolean(), { minLength: entries.length, maxLength: entries.length }),
    }),
  ), { maxLength: 8 }),
}));

function apply(state: LocalPreviewPackageContentStateV1, operation: Operation, model: ModelEntry[]): LocalPreviewPackageContentStateV1 {
  switch (operation.kind) {
    case 'restore-package-original':
      for (const entry of model) if (modelStatus(entry, 'proposed') === 'modified-package-content') entry.restored = true;
      return applyLocalPreviewPackageContentOperationV1(state, { kind: operation.kind });
    case 'synchronize-switches':
      model.forEach((entry, index) => { if (entry.body !== 'absent') entry.proposedEnabled = operation.enabled[index]!; });
      return synchronizeLocalPreviewPackageContentSwitchesV1(state, model.map((entry, index) => ({
        entryId: entryId(index),
        enabled: entry.body === 'absent' ? null : operation.enabled[index]!,
      })));
    default: {
      const entry = model[operation.index]!;
      const action = () => applyLocalPreviewPackageContentOperationV1(state, { kind: operation.kind, entryId: entryId(operation.index) });
      if (entry.body === 'absent') {
        expect(action).toThrow(LocalPreviewPackageContentInvariantError);
        return state;
      }
      if (operation.kind === 'restore-entry-original') entry.restored = true;
      else entry.proposedEnabled = entry.defaultEnabled;
      return action();
    }
  }
}

describe('PackageRelease content workspace', () => {
  it('keeps body and switch changes apart through any sequence of content actions', () => {
    fc.assert(fc.property(scenario, ({ entries, operations }) => {
      const model: ModelEntry[] = entries.map((entry) => ({
        body: entry.body,
        actualEnabled: entry.enabled,
        restored: false,
        proposedEnabled: entry.enabled,
        defaultEnabled: entry.defaultEnabled,
      }));
      let state = createState(entries);
      for (const operation of operations) state = apply(state, operation, model);

      const inventory = projectLocalPreviewPackageContentInventoryV1(state);
      expect(inventory.entries.map((entry) => ({
        actualContentStatus: entry.actualContentStatus,
        proposedContentStatus: entry.proposedContentStatus,
        contentChangedFromActual: entry.contentChangedFromActual,
        proposedEnabled: entry.proposedEnabled,
        switchChangedFromActual: entry.switchChangedFromActual,
      }))).toEqual(model.map((entry) => ({
        actualContentStatus: modelStatus(entry, 'actual'),
        proposedContentStatus: modelStatus(entry, 'proposed'),
        // Only a restored body that differed from the captured one is a body change.
        contentChangedFromActual: entry.restored && entry.body !== 'exact',
        proposedEnabled: entry.body === 'absent' ? null : entry.proposedEnabled,
        switchChangedFromActual: entry.body !== 'absent' && entry.proposedEnabled !== entry.actualEnabled,
      })));

      // A body intent leaves the Worker only when every captured body revalidates;
      // an unreadable captured body fails closed even after a signed restore.
      const intent = () => projectLocalPreviewPackageBodyIntentV1(state);
      if (model.some((entry) => entry.body === 'unreadable')) {
        expect(intent).toThrow(LocalPreviewPackageContentInvariantError);
      } else {
        expect(intent().entries.map(({ entryId: id, body }) => [id, body.mode])).toEqual(
          model.flatMap((entry, index) => (entry.body === 'absent'
            ? []
            : [[entryId(index), entry.restored ? 'restore-signed' : 'preserve-current']])),
        );
      }
    }), { numRuns: 150, seed: 0xc0_47e7 });
  });
});
