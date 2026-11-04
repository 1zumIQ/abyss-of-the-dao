import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { checkDymodContentWriterLimits } from '@daoyuan/domain/dymod/compiler';
import { projectValidationSnapshotToSubmissionContent } from '@daoyuan/domain/submission/content';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { packageLocator, ruleFinding } from '../findings';
import { analyzeSnapshotResourceReferences } from '../resource-analysis';

/**
 * The release payload budget over the complete materialized content: every
 * entry kind, the README and styles. It runs the content compiler's own
 * writer limits on the submission publication will compile, so content that
 * passes cannot fail publication on size. Input another rule rejects is left
 * to that rule.
 */
export const archivePayloadRule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
  ruleId: 'archive.payload-limits',
  ruleVersion: '1',
  target: 'archive',
  evaluate(snapshot) {
    const resources = analyzeSnapshotResourceReferences(snapshot);
    const projection = projectValidationSnapshotToSubmissionContent(snapshot);
    if (!projection.success || !resources.complete || resources.findings.length > 0) return [];
    // Publication compiles only the referenced assets, as the submission candidate keeps.
    const assets = Object.fromEntries(Object.entries(projection.data.assets)
      .filter(([assetId]) => resources.referencedAssetIds.has(assetId)));
    if (checkDymodContentWriterLimits({ ...projection.data, assets }) !== 'exceeded') return [];
    return [ruleFinding(
      'archive_payload_exceeded',
      'Release content exceeds the archive size limits',
      packageLocator('/entries'),
    )];
  },
});
