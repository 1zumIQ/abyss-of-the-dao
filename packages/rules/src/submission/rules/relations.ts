import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import {
  prePublicationPackageCandidateSchemaV1,
  resolveParsedPrePublicationCandidate,
} from '@daoyuan/domain/resolution';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import {
  packageLocator,
  relationLocator,
  ruleFinding,
} from '../findings';

export const relationsGraphRule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
  ruleId: 'relations.graph',
  ruleVersion: '3',
  target: 'relations',
  evaluate(snapshot) {
    const { dependencies, conflicts, entries } = snapshot.draft.data;
    const findings: ValidationRuleFindingV1[] = [];

    if (Object.keys(entries).length > 0 && Object.keys(dependencies).length === 0) {
      findings.push(ruleFinding(
        'dependency_required',
        'A release must declare at least one dependency path to daoyuan.core',
        packageLocator('/dependencies'),
      ));
    }

    const candidate = prePublicationPackageCandidateSchemaV1.safeParse({
      id: snapshot.packageId,
      type: snapshot.packageType,
      version: snapshot.draft.data.version,
      dependencies,
      conflicts,
      entries: Object.entries(entries).map(([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        defaultEnabled: workshopEntryDefaultEnabled(entry),
      })),
    });
    // Keep field-level diagnostics even when more than one declaration is invalid.
    const invalidRanges = new Set<string>();
    let invalidVersion = false;
    for (const issue of candidate.error?.issues ?? []) {
      const [field, targetId] = issue.path;
      if (field === 'version') invalidVersion = true;
      if ((field !== 'dependencies' && field !== 'conflicts') || typeof targetId !== 'string') continue;
      const relation = field === 'dependencies' ? 'dependency' : 'conflict';
      const locator = relationLocator(relation, targetId);
      switch (issue.code === 'custom' ? issue.params?.relation : undefined) {
        case 'target':
          // Catalog membership below reports unknown targets, including malformed IDs.
          break;
        case 'self':
          findings.push(ruleFinding(
            'relation_self_reference',
            'A package cannot depend on or conflict with itself',
            locator,
          ));
          break;
        case 'prerelease':
          findings.push(ruleFinding(
            'relation_prerelease_forbidden',
            'Relationship ranges cannot contain prerelease comparators',
            locator,
          ));
          break;
        case 'overlap':
          findings.push(ruleFinding(
            'relation_overlap',
            'The same target cannot be both a dependency and a conflict',
            locator,
            { relatedLocators: [relationLocator('conflict', targetId)] },
          ));
          break;
        default: {
          const key = relation + ':' + targetId;
          if (invalidRanges.has(key)) break;
          invalidRanges.add(key);
          findings.push(ruleFinding(
            'relation_range_invalid',
            'Relationship range must be a valid SemVer range',
            locator,
          ));
        }
      }
    }

    const knownTargets = new Set<string>([
      ...snapshot.trustedCatalog.data.cardManifests.flatMap(({ components }) => (
        components.map(({ id }) => id)
      )),
      ...snapshot.trustedCatalog.data.packages.map(({ id }) => id),
    ]);
    for (const [relation, declarations] of [
      ['dependency', dependencies],
      ['conflict', conflicts],
    ] as const) {
      for (const targetId of Object.keys(declarations)) {
        if (targetId !== snapshot.packageId && !knownTargets.has(targetId)) {
          findings.push(ruleFinding(
            'relation_target_unknown',
            'Relationship target is not present in the frozen trusted catalog',
            relationLocator(relation, targetId),
          ));
        }
      }
    }

    if (findings.length || invalidVersion || Object.keys(entries).length === 0) return findings;
    if (!candidate.success) {
      return [...findings, ruleFinding(
        'dependency_candidate_invalid',
        'The submission candidate cannot be represented in the resolver catalog',
        packageLocator('/dependencies'),
      )];
    }

    if (!resolveParsedPrePublicationCandidate(
      candidate.data,
      snapshot.trustedCatalog.schemaVersion === 2
        ? snapshot.trustedCatalog.data
        : trustedCatalogSnapshotCodec.decode(snapshot.trustedCatalog).data,
    ).resolvable) {
      findings.push(ruleFinding(
        'dependency_graph_unresolvable',
        'Dependencies cannot resolve to any core version in the frozen trusted catalog',
        packageLocator('/dependencies'),
        {
          relatedLocators: Object.keys(dependencies)
            .sort(compareBinaryText)
            .map((targetId) => relationLocator('dependency', targetId)),
        },
      ));
    }

    return findings;
  },
});
