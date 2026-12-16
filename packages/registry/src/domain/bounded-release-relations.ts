import { z } from 'zod';

import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  publicReleaseIneligibleComponentIdsSchema,
  publicReleaseRelationProjectionItemSchema,
} from './contracts';

const boundedReleaseRelationItemsSchemaV1 = z.array(
  publicReleaseRelationProjectionItemSchema,
).max(MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS).superRefine((items, context) => {
  const targetIds = new Set<string>();
  items.forEach(({ targetId }, index) => {
    if (targetIds.has(targetId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Release relation preview targets must be unique',
      });
    }
    targetIds.add(targetId);
    if (index > 0 && compareBinaryText(items[index - 1].targetId, targetId) >= 0) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Release relation previews must use ascending target ID order',
      });
    }
  });
});

/**
 * A bounded preview of one exact release's signed relations, each beside the
 * node resolution reads it as, and every card component the release
 * conflicts with. `ineligibleComponentIds` covers all signed conflicts, not
 * only the previewed ones, so a truncated preview never hides that the
 * release cannot be installed.
 */
export const boundedReleaseRelationsSchemaV1 = z.object({
  dependencies: boundedReleaseRelationItemsSchemaV1,
  conflicts: boundedReleaseRelationItemsSchemaV1,
  ineligibleComponentIds: publicReleaseIneligibleComponentIdsSchema,
  totalCount: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  const visibleCount = projection.dependencies.length + projection.conflicts.length;
  if (visibleCount > MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS) {
    context.addIssue({
      code: 'custom',
      message: 'Release relation preview exceeds its combined item limit',
    });
  }
  const dependencyIds = new Set(
    projection.dependencies.map(({ targetId }) => targetId),
  );
  projection.conflicts.forEach(({ targetId, interpretedTargetId }, index) => {
    if (interpretedTargetId !== null) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', index, 'interpretedTargetId'],
        message: 'A conflict reads as declared',
      });
    }
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A release target cannot be both required and conflicting',
    });
  });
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
 * The node resolution reads one signed dependency as, or null when that is
 * the declared target: a historical card-component dependency names
 * `daoyuan.core` or the official character-pool DLC instead.
 */
export function interpretedDependencyTargetId(targetId: string, range: string): string | null {
  const [interpreted] = normalizeReleaseRelations({
    dependencies: { [targetId]: range },
    conflicts: {},
  }).dependencies;
  return interpreted === undefined || interpreted.targetId === targetId ? null : interpreted.targetId;
}

/**
 * The card components one release's signed conflicts name, by ascending
 * binary ID: any of them makes the release ineligible for installation.
 */
export function releaseIneligibleComponentIds(
  conflicts: Readonly<Record<string, string>>,
): string[] {
  return [...normalizeReleaseRelations({ dependencies: {}, conflicts }).ineligibleComponentIds]
    .sort(compareBinaryText);
}

export function projectBoundedReleaseRelations(
  dependencies: Readonly<Record<string, string>>,
  conflicts: Readonly<Record<string, string>>,
): BoundedReleaseRelationsV1 {
  const candidates = [
    ...Object.entries(dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
      interpretedTargetId: interpretedDependencyTargetId(targetId, range),
    })),
    ...Object.entries(conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
      interpretedTargetId: null,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    if (byTargetId !== 0) return byTargetId;
    return left.kind === 'dependency' ? -1 : 1;
  });
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  const item = ({ targetId, range, interpretedTargetId }: (typeof candidates)[number]) => (
    { targetId, range, interpretedTargetId }
  );
  return boundedReleaseRelationsSchemaV1.parse({
    dependencies: preview.filter(({ kind }) => kind === 'dependency').map(item),
    conflicts: preview.filter(({ kind }) => kind === 'conflict').map(item),
    ineligibleComponentIds: releaseIneligibleComponentIds(conflicts),
    totalCount: candidates.length,
    truncated: preview.length < candidates.length,
  });
}
