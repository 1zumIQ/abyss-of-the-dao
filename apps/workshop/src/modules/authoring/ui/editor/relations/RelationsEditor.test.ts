import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  DraftMutationCoordinator,
  DraftRevisionConflictError,
  type DraftSectionAdapter,
} from '../../state';
import {
  RegistryTargetCoreDependencyPath,
  relationFieldId,
  relationRangeShowsError,
  relationsEqual,
  updateRelationRangeValue,
  type RelationsValue,
} from './RelationsEditor';

describe('RelationsEditor navigation and reconciliation', () => {
  it('creates a deterministic form control id for an exact relation target', () => {
    expect(relationFieldId({
      kind: 'dependency',
      targetId: 'mod:example/tools',
    })).toBe('relation-dependency-mod%3Aexample%2Ftools');
  });

  it('compares relation records semantically instead of by insertion order', () => {
    expect(relationsEqual({
      dependencies: { 'mod:beta': '^2.0.0', 'mod:alpha': '^1.0.0' },
      conflicts: {},
    }, {
      dependencies: { 'mod:alpha': '^1.0.0', 'mod:beta': '^2.0.0' },
      conflicts: {},
    })).toBe(true);
  });

  it('renders the trusted Registry dependency path without deriving a replacement', () => {
    const markup = renderToStaticMarkup(
      createElement(RegistryTargetCoreDependencyPath, { target: {
        kind: 'component',
        targetId: 'daoyuan.lorebook',
        displayName: '世界书',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [{
          declaredById: 'daoyuan.lorebook',
          targetId: 'daoyuan.core',
          range: '5.2.0',
        }],
      } }),
    );

    expect(markup).toContain("DaoYuan base component dependencies");
    expect(markup).toContain('daoyuan.lorebook');
    expect(markup).toContain('daoyuan.core');
    expect(markup).toContain('5.2.0');
  });
});

function relationCoordinator(adapter: DraftSectionAdapter<RelationsValue>) {
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
  coordinator.register<RelationsValue>('relations', {
    revision: 3,
    value: { dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} },
  }, adapter);
  return coordinator;
}

describe('relation range Draft state', () => {
  it('writes empty, partial, and invalid strings directly to the coordinator', () => {
    const initial: RelationsValue = {
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
    };

    expect(updateRelationRangeValue(initial, 'dependencies', 'daoyuan.core', '^'))
      .toEqual({ dependencies: { 'daoyuan.core': '^' }, conflicts: {} });
    expect(updateRelationRangeValue(initial, 'dependencies', 'daoyuan.core', 'latest'))
      .toEqual({ dependencies: { 'daoyuan.core': 'latest' }, conflicts: {} });
    expect(updateRelationRangeValue(initial, 'dependencies', 'daoyuan.core', ''))
      .toEqual({ dependencies: { 'daoyuan.core': '' }, conflicts: {} });
  });

  it('derives feedback from the coordinator value and touched state only', () => {
    expect(relationRangeShowsError('^', false)).toBe(false);
    expect(relationRangeShowsError('^', true)).toBe(true);
    expect(relationRangeShowsError('^1.2.0', true)).toBe(false);
    expect(relationRangeShowsError('', true)).toBe(true);
  });

  it('autosaves an incomplete range and reloads the exact Draft string', async () => {
    let persisted: RelationsValue = {
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
    };
    let revision = 3;
    const adapter: DraftSectionAdapter<RelationsValue> = {
      load: async () => ({ revision, value: persisted }),
      save: async (value, expectedRevision) => {
        expect(expectedRevision).toBe(revision);
        persisted = value;
        revision += 1;
        return { revision, changed: true };
      },
    };
    const coordinator = relationCoordinator(adapter);
    const next = updateRelationRangeValue(
      coordinator.read<RelationsValue>('relations').value,
      'dependencies',
      'daoyuan.core',
      '^',
    );
    coordinator.update('relations', next);

    await coordinator.flush('relations');

    const reloaded = new DraftMutationCoordinator({ draftId: 'draft-1', revision });
    reloaded.register('relations', await adapter.load(), adapter);
    expect(reloaded.read<RelationsValue>('relations').value.dependencies['daoyuan.core'])
      .toBe('^');
  });

  it('keeps an incomplete range while navigating across all six editor areas', async () => {
    const saved: RelationsValue[] = [];
    const adapter: DraftSectionAdapter<RelationsValue> = {
      load: async () => ({
        revision: 3,
        value: { dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} },
      }),
      save: async (value, expectedRevision) => {
        saved.push(value);
        return { revision: expectedRevision + 1, changed: true };
      },
    };
    const coordinator = relationCoordinator(adapter);
    coordinator.update('relations', updateRelationRangeValue(
      coordinator.read<RelationsValue>('relations').value,
      'dependencies',
      'daoyuan.core',
      '>=',
    ));
    coordinator.unregister('relations');

    for (const sectionId of ['basic', 'entries', 'assets', 'readme', 'release']) {
      coordinator.register(sectionId, { revision: 3, value: sectionId }, {
        load: async () => ({ revision: 3, value: sectionId }),
        save: async (_value, expectedRevision) => ({
          revision: expectedRevision,
          changed: false,
        }),
      });
      coordinator.unregister(sectionId);
    }

    coordinator.register('relations', {
      revision: 3,
      value: { dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} },
    }, adapter);
    expect(coordinator.read<RelationsValue>('relations').value.dependencies['daoyuan.core'])
      .toBe('>=');
    await coordinator.flush('relations');
    expect(saved[0]?.dependencies['daoyuan.core']).toBe('>=');
  });

  it('retains the exact local range after a 409 conflict blocks autosave', async () => {
    const coordinator = relationCoordinator({
      load: async () => ({
        revision: 4,
        value: { dependencies: { 'daoyuan.core': '^6.0.0' }, conflicts: {} },
      }),
      save: async () => {
        throw new DraftRevisionConflictError();
      },
    });
    coordinator.update('relations', updateRelationRangeValue(
      coordinator.read<RelationsValue>('relations').value,
      'dependencies',
      'daoyuan.core',
      'latest',
    ));

    await expect(coordinator.flush('relations')).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.read<RelationsValue>('relations')).toMatchObject({
      state: 'conflict',
      value: { dependencies: { 'daoyuan.core': 'latest' }, conflicts: {} },
    });
  });
});
