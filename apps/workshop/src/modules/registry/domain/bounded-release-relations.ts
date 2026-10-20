import { z } from 'zod';

import { compareBinaryText } from '@/modules/resolution/domain/graph';

import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  publicReleaseRelationItemSchemaV1,
} from './contracts';

export const boundedReleaseRelationItemsSchemaV1 = z.array(
  publicReleaseRelationItemSchemaV1,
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

export const boundedReleaseRelationsSchemaV1 = z.object({
  dependencies: boundedReleaseRelationItemsSchemaV1,
  conflicts: boundedReleaseRelationItemsSchemaV1,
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
  projection.conflicts.forEach(({ targetId }, index) => {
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

export type BoundedReleaseRelationsV1 = z.infer<
  typeof boundedReleaseRelationsSchemaV1
>;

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
  return boundedReleaseRelationsSchemaV1.parse({
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({ targetId, range })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range })),
    totalCount: candidates.length,
    truncated: preview.length < candidates.length,
  });
}
