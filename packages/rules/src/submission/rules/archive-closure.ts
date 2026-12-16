import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { workshopEntryKindsAt } from '@daoyuan/domain/entry-content';
import {
  workshopAddedEntries,
  workshopEntryArchivePath,
  workshopEntryOrderGroup,
  workshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';

import {
  assetLocator,
  packageLocator,
  ruleFinding,
} from '../findings';
import { analyzeSnapshotResourceReferences } from '../resource-analysis';
import type { WorkshopValidationRuleInput } from '../replacements';

function sameExactMembers(actual: readonly string[], expected: readonly string[]): boolean {
  const expectedSet = new Set(expected);
  return actual.length === expected.length
    && new Set(actual).size === actual.length
    && actual.every((value) => expectedSet.has(value));
}

/**
 * Version 4: orderings close over additions only, since a replacement has no
 * ordering slot, and a release of replacements alone is runtime content.
 */
export const archiveClosureRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'archive.submission-closure',
  ruleVersion: '4',
  target: 'archive',
  evaluate(snapshot) {
    const findings: ValidationRuleFindingV1[] = [];
    const { data: draft } = snapshot.draft;
    // Each entry ordering of the Draft's version closes over the additions of
    // its kinds and reports under its release order group.
    const orderings = new Map(workshopEntryKindsAt(draft.contentVersion).map((kind) => [
      workshopEntryOrderingKey(kind),
      { group: workshopEntryOrderGroup(kind), entryIds: [] as string[] },
    ]));
    for (const [entryId, entry] of workshopAddedEntries(draft.entries)) {
      orderings.get(workshopEntryOrderingKey(entry.type))?.entryIds.push(entryId);
    }
    for (const [key, { group, entryIds }] of orderings) {
      if (!sameExactMembers(draft.ordering[key], entryIds)) {
        findings.push(ruleFinding(
          `${group}_order_incomplete`,
          `${group.charAt(0).toUpperCase()}${group.slice(1)} order must be a complete duplicate-free entry permutation`,
          packageLocator(`/ordering/${key}`),
        ));
      }
    }
    if (!sameExactMembers(draft.ordering.styleOrder, Object.keys(draft.styles))) {
      findings.push(ruleFinding(
        'style_order_incomplete',
        'Style order must be a complete duplicate-free file permutation',
        packageLocator('/ordering/styleOrder'),
      ));
    }

    // Every entry of either operation has its own signed document.
    const archivePaths = [
      ...Object.entries(draft.entries).map(([entryId, entry]) => workshopEntryArchivePath(entry.type, entryId)),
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
