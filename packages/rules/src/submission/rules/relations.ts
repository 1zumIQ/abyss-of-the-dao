import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { hasExplicitPrereleaseComparator } from '@daoyuan/domain/mod-content/semver-policy';
import { packageVersionSchema, semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import { isWorkshopReplacementEntry, workshopEntryDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import {
  isHistoricalCardComponentId,
  prePublicationPackageCandidateSchemaV1,
  resolvePrePublicationCandidate,
  DAOYUAN_CORE_ID,
} from '@daoyuan/domain/resolution';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';

import {
  packageLocator,
  relationLocator,
  ruleFinding,
} from '../findings';
import { snapshotTrustedCatalog, type WorkshopValidationRuleInput } from '../replacements';

/**
 * Version 4: relations name only the core and packages, and the resolver
 * candidate carries replacements as well as additions. Earlier versions also
 * admitted the card components a frozen catalog listed.
 */
export const relationsGraphRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'relations.graph',
  ruleVersion: '4',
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

    // The exact card is one core; card components are no longer nodes, so
    // only the core and catalog packages are known targets.
    const knownTargets = new Set<string>([
      ...(snapshot.trustedCatalog.data.cardManifests.length > 0 ? [DAOYUAN_CORE_ID] : []),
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
        } else if (isHistoricalCardComponentId(targetId)) {
          relationsAreStructurallyValid = false;
          findings.push(ruleFinding(
            'relation_target_card_component',
            `Card components no longer take part in relationships. Depend on ${DAOYUAN_CORE_ID} instead, or on ${WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId} for character-pool participation`,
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
      // Both operations make a release runtime content; only an addition has a switch.
      entries: Object.entries(entries).map(([entryId, entry]) => (isWorkshopReplacementEntry(entry)
        ? { entryId, kind: entry.type, operation: 'replace' as const, target: entry.target }
        : { entryId, kind: entry.type, operation: 'add' as const, defaultEnabled: workshopEntryDefaultEnabled(entry) })),
    });
    if (!candidate.success) {
      return [...findings, ruleFinding(
        'dependency_candidate_invalid',
        'The submission candidate cannot be represented in the resolver catalog',
        packageLocator('/dependencies'),
      )];
    }

    if (!resolvePrePublicationCandidate(candidate.data, snapshotTrustedCatalog(snapshot)).resolvable) {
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
