import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';

/** The issues of a rejected parse, with union branches flattened. */
function zodIssues(run: () => unknown): z.core.$ZodIssue[] {
  try {
    run();
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    const flatten = (issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] => issues.flatMap((issue) => (
      issue.code === 'invalid_union'
        ? issue.errors.flatMap((branch) => flatten(branch).map((nested) => ({
          ...nested,
          path: [...issue.path, ...nested.path],
        })))
        : [issue]
    ));
    return flatten(error.issues);
  }
  throw new Error('Expected a ZodError');
}

describe('bounded release relations', () => {
  it('uses one deterministic combined limit across dependencies and conflicts', () => {
    const dependencies: Record<string, string> = {};
    const conflicts: Record<string, string> = {};
    Array.from({ length: 60 }, (_, index) => {
      const targetId = `dlc:daoyuan.relation_${String(index).padStart(2, '0')}`;
      (index % 2 === 0 ? dependencies : conflicts)[targetId] = '^1.0.0';
    });

    const projection = projectBoundedReleaseRelations(dependencies, conflicts);

    expect(projection).toMatchObject({ totalCount: 60, truncated: true });
    expect(projection.dependencies).toHaveLength(25);
    expect(projection.conflicts).toHaveLength(25);
    expect([
      ...projection.dependencies,
      ...projection.conflicts,
    ].map(({ targetId }) => targetId).sort()).toEqual(
      Array.from({ length: 50 }, (_, index) => (
        `dlc:daoyuan.relation_${String(index).padStart(2, '0')}`
      )),
    );
  });

  it('rejects a target that is both required and conflicting', () => {
    const targetId = 'dlc:daoyuan.duplicate';
    expect(zodIssues(() => projectBoundedReleaseRelations(
      { [targetId]: '^1.0.0' },
      { [targetId]: '^1.0.0' },
    ))).toEqual([expect.objectContaining({ code: 'custom', path: ['conflicts', 0, 'targetId'] })]);
    expect(zodIssues(() => boundedReleaseRelationsSchemaV1.parse({
      dependencies: [{ targetId, range: '^1.0.0' }],
      conflicts: [{ targetId, range: '^1.0.0' }],
      totalCount: 2,
      truncated: false,
    }))).toEqual([expect.objectContaining({ code: 'custom', path: ['conflicts', 0, 'targetId'] })]);
  });
});
