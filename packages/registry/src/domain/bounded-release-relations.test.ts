import { zodIssues } from '../../testing/zod-issues';
import { describe, expect, it } from 'vitest';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';

describe('bounded release relations', () => {
  it('uses one deterministic combined limit across dependencies and conflicts', () => {
    const dependencies: Record<string, string> = {};
    const conflicts: Record<string, string> = {};
    Array.from({ length: 60 }, (_, index) => {
      const targetId = `dlc:daoyuan.relation_${String(index).padStart(2, '0')}`;
      (index % 2 === 0 ? dependencies : conflicts)[targetId] = '^1.0.0';
    });

    const projection = projectBoundedReleaseRelations(dependencies, conflicts);

    expect(projection).toMatchObject({ totalCount: 60, truncated: true, ineligibleComponentIds: [] });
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
      dependencies: [{ targetId, range: '^1.0.0', interpretedTargetId: null }],
      conflicts: [{ targetId, range: '^1.0.0', interpretedTargetId: null }],
      ineligibleComponentIds: [],
      totalCount: 2,
      truncated: false,
    }))).toEqual([expect.objectContaining({ code: 'custom', path: ['conflicts', 0, 'targetId'] })]);
  });

  it('lists each historical card-component dependency beside the node resolution reads it as', () => {
    const projection = projectBoundedReleaseRelations({
      'daoyuan.core': '>=5.5.0',
      'daoyuan.realm.xuantian': '^5.5.0',
      'daoyuan.regex.workshop_character_injection': '^5.5.0',
      'dlc:daoyuan.costumes': '^1.0.0',
    }, {
      'dlc:daoyuan.rival': '*',
    });

    expect(projection.dependencies).toEqual([
      { targetId: 'daoyuan.core', range: '>=5.5.0', interpretedTargetId: null },
      { targetId: 'daoyuan.realm.xuantian', range: '^5.5.0', interpretedTargetId: 'daoyuan.core' },
      {
        targetId: 'daoyuan.regex.workshop_character_injection',
        range: '^5.5.0',
        interpretedTargetId: 'dlc:daoyuan.workshop_character_pool',
      },
      { targetId: 'dlc:daoyuan.costumes', range: '^1.0.0', interpretedTargetId: null },
    ]);
    expect(projection.conflicts).toEqual([
      { targetId: 'dlc:daoyuan.rival', range: '*', interpretedTargetId: null },
    ]);
    expect(projection.ineligibleComponentIds).toEqual([]);
  });

  it('names every card component a release conflicts with, even beyond the preview', () => {
    // Historical component dependencies that sort before both conflicts.
    const dependencies = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [
      `daoyuan.base.part_${String(index).padStart(2, '0')}`,
      '^5.5.0',
    ]));
    const projection = projectBoundedReleaseRelations(dependencies, {
      'daoyuan.realm.immortal': '<5.4.0',
      'daoyuan.regex.workshop_character_injection': '*',
    });

    expect(projection).toMatchObject({ totalCount: 52, truncated: true, conflicts: [] });
    expect(new Set(projection.dependencies.map(({ interpretedTargetId }) => interpretedTargetId))).toEqual(
      new Set(['daoyuan.core']),
    );
    expect(projection.ineligibleComponentIds).toEqual([
      'daoyuan.realm.immortal',
      'daoyuan.regex.workshop_character_injection',
    ]);
  });

  it('keeps a conflict as declared', () => {
    expect(zodIssues(() => boundedReleaseRelationsSchemaV1.parse({
      dependencies: [],
      conflicts: [{ targetId: 'daoyuan.realm.immortal', range: '*', interpretedTargetId: 'daoyuan.core' }],
      ineligibleComponentIds: ['daoyuan.realm.immortal'],
      totalCount: 1,
      truncated: false,
    }))).toEqual([expect.objectContaining({ code: 'custom', path: ['conflicts', 0, 'interpretedTargetId'] })]);
  });
});
