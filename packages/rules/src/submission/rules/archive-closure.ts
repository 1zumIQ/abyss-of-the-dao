import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { compareBinaryText } from '@daoyuan/domain/resolution';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import {
  assetLocator,
  packageLocator,
  ruleFinding,
} from '../findings';
import { analyzeSnapshotResourceReferences } from '../resource-analysis';

function sameExactMembers(actual: readonly string[], expected: readonly string[]): boolean {
  const expectedSet = new Set(expected);
  return actual.length === expected.length
    && new Set(actual).size === actual.length
    && actual.every((value) => expectedSet.has(value));
}

// Known defect, reported separately and kept byte-identical until its own
// fix: v2 counts script entries as Worldbook entries and gives them `regex/`
// archive paths, so every Draft with a script fails `worldbook_order_incomplete`.
// Its kind narrowing is explicitly exempt from the kind-behavior lint rule.
export const archiveClosureRule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
  ruleId: 'archive.submission-closure',
  ruleVersion: '2',
  target: 'archive',
  evaluate(snapshot) {
    const findings: ValidationRuleFindingV1[] = [];
    const { data: draft } = snapshot.draft;
    const worldbookEntryIds = Object.entries(draft.entries)
      // eslint-disable-next-line daoyuan-boundaries/entry-kind-narrowing -- Known archive.submission-closure defect, see the note above the rule.
      .filter(([, entry]) => entry.type !== 'regex')
      .map(([entryId]) => entryId);
    const regexEntryIds = Object.entries(draft.entries)
      // eslint-disable-next-line daoyuan-boundaries/entry-kind-narrowing -- Known archive.submission-closure defect, see the note above the rule.
      .filter(([, entry]) => entry.type === 'regex')
      .map(([entryId]) => entryId);

    if (!sameExactMembers(draft.ordering.worldbookOrder, worldbookEntryIds)) {
      findings.push(ruleFinding(
        'worldbook_order_incomplete',
        'Worldbook order must be a complete duplicate-free entry permutation',
        packageLocator('/ordering/worldbookOrder'),
      ));
    }
    if (!sameExactMembers(draft.ordering.regexOrder, regexEntryIds)) {
      findings.push(ruleFinding(
        'regex_order_incomplete',
        'Regex order must be a complete duplicate-free entry permutation',
        packageLocator('/ordering/regexOrder'),
      ));
    }
    if (!sameExactMembers(draft.ordering.styleOrder, Object.keys(draft.styles))) {
      findings.push(ruleFinding(
        'style_order_incomplete',
        'Style order must be a complete duplicate-free file permutation',
        packageLocator('/ordering/styleOrder'),
      ));
    }

    const archivePaths = [
      ...Object.entries(draft.entries).map(([entryId, entry]) => (
        // eslint-disable-next-line daoyuan-boundaries/entry-kind-narrowing -- Known archive.submission-closure defect, see the note above the rule.
        `${entry.type === 'worldbook' ? 'worldbooks' : entry.type === 'character' ? 'characters' : 'regex'}/${entryId}.json`
      )),
      ...(draft.readme === null ? [] : ['README.md']),
      ...Object.keys(draft.styles),
    ];
    if (new Set(archivePaths).size !== archivePaths.length) {
      findings.push(ruleFinding(
        'archive_path_duplicate',
        'Submission archive paths must be unique',
        packageLocator('/ordering'),
      ));
    }
    const canonicalInventory = [...archivePaths].sort(compareBinaryText);
    if (canonicalInventory.length === 0 && Object.keys(draft.openingPresets).length === 0) {
      findings.push(ruleFinding(
        'archive_empty',
        'A submission archive must contain runtime content or an opening preset',
        packageLocator('/entries'),
      ));
    }

    const resources = analyzeSnapshotResourceReferences(snapshot);
    if (resources.complete) {
      const blobOwners = new Map<string, string>();
      [...resources.referencedAssetIds].sort(compareBinaryText).forEach((assetId) => {
        const source = snapshot.assetSources[assetId];
        if (!source) return;
        const previousAssetId = blobOwners.get(source.blobId);
        if (previousAssetId) {
          findings.push(ruleFinding(
            'asset_blob_duplicate',
            'Different asset identities cannot map to the same Blob in one release',
            assetLocator(assetId),
            { relatedLocators: [assetLocator(previousAssetId)] },
          ));
        } else {
          blobOwners.set(source.blobId, assetId);
        }
      });
    }

    return findings;
  },
});
