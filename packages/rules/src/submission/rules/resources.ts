import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';

import { assetLocator, packageLocator, ruleFinding } from '../findings';
import { analyzeSnapshotResourceReferences } from '../resource-analysis';
import type { WorkshopValidationRuleInput } from '../replacements';

/** Version 3 counts the declaring package's assets that replacement patches name. */
export const resourceReferencesRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'resources.references',
  ruleVersion: '3',
  target: 'resources',
  evaluate(snapshot) {
    const analysis = analyzeSnapshotResourceReferences(snapshot);
    const findings: ValidationRuleFindingV1[] = [...analysis.findings];
    const referenced = [...analysis.referencedAssetIds]
      .filter((assetId) => assetId in snapshot.assetSources);

    if (referenced.length > WORKSHOP_DYMOD_LIMITS.imageCount) {
      findings.push(ruleFinding(
        'resource_count_exceeded',
        `A release can reference at most ${WORKSHOP_DYMOD_LIMITS.imageCount} managed images`,
        packageLocator('/assets'),
      ));
    }

    const distinctBlobs = new Map<string, number>();
    referenced.forEach((assetId) => {
      const source = snapshot.assetSources[assetId];
      if (source) distinctBlobs.set(source.blobId, source.byteLength);
    });
    const totalBytes = [...distinctBlobs.values()].reduce((sum, bytes) => sum + bytes, 0);
    if (totalBytes > WORKSHOP_DYMOD_LIMITS.releaseImageBytes) {
      findings.push(ruleFinding(
        'resource_bytes_exceeded',
        `Distinct referenced image content cannot exceed ${WORKSHOP_DYMOD_LIMITS.releaseImageBytes / (1024 * 1024)} MiB`,
        packageLocator('/assets'),
      ));
    }
    return findings;
  },
});

/** Version 2: an asset a replacement patch names is used. */
export const unusedAssetsRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'resources.unused-assets',
  ruleVersion: '2',
  target: 'resources',
  evaluate(snapshot) {
    const analysis = analyzeSnapshotResourceReferences(snapshot);
    if (!analysis.complete) return [];
    return Object.keys(snapshot.draft.data.assets)
      .filter((assetId) => !analysis.referencedAssetIds.has(assetId))
      .map((assetId) => ruleFinding(
        'asset_unused',
        'Unused managed image will not be included in the release',
        assetLocator(assetId),
      ));
  },
});
