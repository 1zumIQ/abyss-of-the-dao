import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { measureDymodContentExcess } from '@daoyuan/domain/dymod/compiler';
import type { DymodLimitExcess } from '@daoyuan/domain/dymod/payload-limits';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';
import { projectValidationSnapshotToSubmissionContent } from '@daoyuan/domain/submission/content';
import type { ValidationLocatorV1, ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

import { entryLocator, packageLocator, readmeLocator, ruleFinding, styleLocator } from '../findings';
import { analyzeSnapshotResourceReferences, withReferencedAssets } from '../resource-analysis';
import type { WorkshopValidationRuleInput } from '../replacements';

const EXCESS_FINDINGS = {
  file: ['archive_file_exceeded', 'A compiled release file exceeds its size limit'],
  files: ['archive_file_count_exceeded', 'Release content has more files than an archive holds'],
  payload: ['archive_payload_exceeded', 'Release files exceed the archive payload limit'],
  manifest: ['archive_manifest_exceeded', 'The release manifest exceeds its size limit'],
  archive: ['archive_size_exceeded', 'The complete release exceeds the archive size limit'],
} as const satisfies Record<DymodLimitExcess['budget'], readonly [code: string, message: string]>;

function fileLocator(path: string, entries: WorkshopValidationRuleInput['draft']['data']['entries']): ValidationLocatorV1 {
  if (path === 'README.md') return readmeLocator();
  const entry = Object.entries(entries).find(([entryId, { type }]) => workshopEntryArchivePath(type, entryId) === path);
  return entry === undefined ? styleLocator(path) : entryLocator(entry[0]);
}

/**
 * The size of the release publication will build: every compiled file, the
 * manifest that lists them and the archive that holds both. It runs the
 * content compiler and the writer's own limits on the submission, so content
 * that passes cannot fail the archive build on size. Input another rule
 * rejects is left to that rule. Version 2 keeps the assets replacement
 * patches name; version 3 measures the manifest and bounds image links by the
 * release URLs publication can produce.
 */
export const archivePayloadRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'archive.payload-limits',
  ruleVersion: '3',
  target: 'archive',
  evaluate(snapshot) {
    const resources = analyzeSnapshotResourceReferences(snapshot);
    if (!resources.complete || resources.findings.length > 0) return [];
    const projection = projectValidationSnapshotToSubmissionContent(snapshot);
    if (!projection.success) return [];
    const excesses = measureDymodContentExcess(withReferencedAssets(projection.data, resources));
    return (excesses ?? []).map((excess) => {
      const [code, message] = EXCESS_FINDINGS[excess.budget];
      return ruleFinding(
        code,
        message,
        excess.budget === 'file' ? fileLocator(excess.path, snapshot.draft.data.entries) : packageLocator('/entries'),
        { measurement: { unit: excess.budget === 'files' ? 'files' : 'bytes', used: excess.used, limit: excess.limit } },
      );
    });
  },
});
