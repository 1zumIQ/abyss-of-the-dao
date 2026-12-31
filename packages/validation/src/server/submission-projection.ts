import 'server-only';

import {
  projectStoredValidationSnapshotToSubmissionContent,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import type { StoredValidationSnapshotData } from '@daoyuan/domain/submission/validation-snapshot';
import {
  analyzeSnapshotResourceReferences,
  withReferencedAssets,
} from '@daoyuan/rules/submission/resource-analysis';
import { compareBinaryText } from '@daoyuan/schema/text';

import { encodeSubmissionContent } from './canonical';

export type EncodedSubmissionCandidate = Readonly<ReturnType<typeof encodeSubmissionContent> & {
  data: StoredSubmissionContentData;
  assetIds: readonly string[];
}>;

/**
 * Builds the immutable submission candidate of a snapshot whose report passed,
 * or null when it has none. The caller has checked that report. Unused assets
 * are intentionally omitted; source evidence for every included asset remains
 * frozen for review and publication. Regex/script entries stay references to
 * the objects validation read, so the candidate is produced and re-verified
 * without fetching any resource. Finalization persists it; submission reads
 * compare stored content against this projection.
 */
export function encodeSubmissionCandidate(snapshot: StoredValidationSnapshotData): EncodedSubmissionCandidate | null {
  const projection = projectStoredValidationSnapshotToSubmissionContent(snapshot);
  const resources = analyzeSnapshotResourceReferences(snapshot);
  if (!projection.success || !resources.complete || resources.findings.length > 0) return null;

  const encoded = encodeSubmissionContent(withReferencedAssets(projection.data, resources));
  const { data } = encoded.envelope;
  return Object.freeze({
    ...encoded,
    data,
    assetIds: Object.freeze(Object.keys(data.assets).sort(compareBinaryText)),
  });
}
