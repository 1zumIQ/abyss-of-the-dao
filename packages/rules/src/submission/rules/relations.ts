import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { hasExplicitPrereleaseComparator } from '@daoyuan/domain/mod-content/semver-policy';
import { packageVersionSchema, semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import { workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import {
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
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

    const knownTargets = new Set<string>([
      ...snapshot.trustedCatalog.data.cardManifests.flatMap(({ components }) => (
        components.map(({ id }) => id)
      )),
      ...snapshot.trustedCatalog.data.packages.map(({ id }) => id),
    ]);
    let relationsAreStructurallyValid = Object.keys(entries).length === 0 || Object.keys(dependencies).length > 0;
    for (const [relation, declarations] of [
      ['dependency', dependencies],
      ['conflict', conflicts],
    ] as const) {
      for (const [targetId, range] of Object.entries(declarations)) {
        const locator = relationLocator(relation, targetId);
        if (!semverRangeSchema.safeParse(range).success) {
          relationsAreStructurallyValid = false;
          findings.push(ruleFinding(
            'relation_range_invalid',
            'Relationship range must be a valid SemVer range',
            locator,
          ));
        } else if (hasExplicitPrereleaseComparator(range)) {
          relationsAreStructurallyValid = false;
          findings.push(ruleFinding(
            'relation_prerelease_forbidden',
            'Relationship ranges cannot contain prerelease comparators',
            locator,
          ));
        }
        if (targetId === snapshot.packageId) {
          relationsAreStructurallyValid = false;
          findings.push(ruleFinding(
            'relation_self_reference',
            'A package cannot depend on or conflict with itself',
            locator,
          ));
        } else if (!knownTargets.has(targetId)) {
          relationsAreStructurallyValid = false;
          findings.push(ruleFinding(
            'relation_target_unknown',
            'Relationship target is not present in the frozen trusted catalog',
            locator,
          ));
        }
      }
    }

    for (const targetId of Object.keys(dependencies)) {
      if (!(targetId in conflicts)) continue;
      relationsAreStructurallyValid = false;
      findings.push(ruleFinding(
        'relation_overlap',
        'The same target cannot be both a dependency and a conflict',
        relationLocator('dependency', targetId),
        { relatedLocators: [relationLocator('conflict', targetId)] },
      ));
    }

    const version = snapshot.draft.data.version;
    if (!relationsAreStructurallyValid || !packageVersionSchema.safeParse(version).success) {
      return findings;
    }

    if (Object.keys(entries).length === 0) return findings;

    const candidate = prePublicationPackageCandidateSchemaV1.safeParse({
      id: snapshot.packageId,
      type: snapshot.packageType,
      version,
      dependencies: { ...dependencies },
      conflicts: { ...conflicts },
      entries: Object.entries(entries).map(([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        defaultEnabled: workshopEntryDefaultEnabled(entry),
      })),
    });
    if (!candidate.success) {
      return [...findings, ruleFinding(
        'dependency_candidate_invalid',
        'The submission candidate cannot be represented in the resolver catalog',
        packageLocator('/dependencies'),
      )];
    }

    if (!resolvePrePublicationCandidate(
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
