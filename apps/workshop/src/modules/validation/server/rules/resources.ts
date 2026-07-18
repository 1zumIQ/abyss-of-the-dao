import 'server-only';

import type { ValidationRuleFindingV1 } from '@/modules/validation/domain';

import { defineHashedValidationRule } from '../types';
import { assetLocator, packageLocator, ruleFinding } from './helpers';
import { analyzeSnapshotResourceReferences } from './resource-analysis';

const MAX_REFERENCED_IMAGE_COUNT = 100;
const MAX_REFERENCED_IMAGE_BYTES = 100 * 1024 * 1024;

export const resourceReferencesRule = defineHashedValidationRule({
  ruleId: 'resources.references',
  ruleVersion: '1',
  semanticFingerprint: 'remark-postcss-static-managed-image-closure-and-limits-v2',
  target: 'resources',
  evaluate(snapshot) {
    const analysis = analyzeSnapshotResourceReferences(snapshot);
    const findings: ValidationRuleFindingV1[] = [...analysis.findings];
    const referenced = [...analysis.referencedAssetIds]
      .filter((assetId) => assetId in snapshot.assetSources);

    if (referenced.length > MAX_REFERENCED_IMAGE_COUNT) {
      findings.push(ruleFinding(
        'resource_count_exceeded',
        `A release can reference at most ${MAX_REFERENCED_IMAGE_COUNT} managed images`,
        packageLocator('/assets'),
      ));
    }

    const distinctBlobs = new Map<string, number>();
    referenced.forEach((assetId) => {
      const source = snapshot.assetSources[assetId];
      if (source) distinctBlobs.set(source.blobId, source.byteLength);
    });
    const totalBytes = [...distinctBlobs.values()].reduce((sum, bytes) => sum + bytes, 0);
    if (totalBytes > MAX_REFERENCED_IMAGE_BYTES) {
      findings.push(ruleFinding(
        'resource_bytes_exceeded',
        'Distinct referenced image content cannot exceed 100 MiB',
        packageLocator('/assets'),
      ));
    }
    return findings;
  },
});

export const unusedAssetsRule = defineHashedValidationRule({
  ruleId: 'resources.unused-assets',
  ruleVersion: '1',
  semanticFingerprint: 'warn-and-exclude-unreferenced-managed-images-v1',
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
