import { z } from 'zod';

import { interpretReleaseDependencyTargetId, isHistoricalCardComponentId } from '@daoyuan/domain/resolution/historical-relations';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  addReleaseRelationPreviewIssues,
  releaseRelationPreviewShape,
} from './contracts';

/**
 * A bounded preview of one exact release's signed relations, each beside the
 * node resolution reads it as, and every card component the release
 * conflicts with. `ineligibleComponentIds` covers all signed conflicts, not
 * only the previewed ones, so a truncated preview never hides that the
 * release cannot be installed.
 */
export const boundedReleaseRelationsSchemaV1 = z.object({
  ...releaseRelationPreviewShape,
  totalCount: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
}).superRefine(addReleaseRelationPreviewIssues).superRefine((projection, context) => {
  const visibleCount = projection.dependencies.length + projection.conflicts.length;
  if (
    visibleCount > projection.totalCount
    || projection.truncated !== (visibleCount < projection.totalCount)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Release relation preview bounds must match its total count',
    });
  }
});

type BoundedReleaseRelationsV1 = z.infer<
  typeof boundedReleaseRelationsSchemaV1
>;

/**
 * The card components one release's signed conflicts name, by ascending
 * binary ID: any of them makes the release ineligible for installation.
 */
export function releaseIneligibleComponentIds(
  conflicts: Readonly<Record<string, string>>,
): string[] {
  return Object.keys(conflicts).filter(isHistoricalCardComponentId)
    .sort(compareBinaryText);
}

/** Project verified relations. The enclosing page or API schema validates the result. */
export function projectBoundedReleaseRelations(
  dependencies: Readonly<Record<string, string>>,
  conflicts: Readonly<Record<string, string>>,
): BoundedReleaseRelationsV1 {
  const candidates = [
    ...Object.entries(dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
    })),
    ...Object.entries(conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    if (byTargetId !== 0) return byTargetId;
    return left.kind === 'dependency' ? -1 : 1;
  });
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  const item = ({ kind, targetId, range }: (typeof candidates)[number]) => {
    const interpreted = kind === 'dependency' ? interpretReleaseDependencyTargetId(targetId) : targetId;
    return { targetId, range, interpretedTargetId: interpreted === targetId ? null : interpreted };
  };
  return {
    dependencies: preview.filter(({ kind }) => kind === 'dependency').map(item),
    conflicts: preview.filter(({ kind }) => kind === 'conflict').map(item),
    ineligibleComponentIds: releaseIneligibleComponentIds(conflicts),
    totalCount: candidates.length,
    truncated: preview.length < candidates.length,
  };
}
