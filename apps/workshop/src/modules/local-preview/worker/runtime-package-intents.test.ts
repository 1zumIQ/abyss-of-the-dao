import { describe, expect, it } from 'vitest';

import {
  WorkshopPreviewPackageIntentCoordinator,
} from './runtime-package-intents';

describe('WorkshopPreviewPackageIntentCoordinator', () => {
  it('coalesces a newer clear against the committed overlay', () => {
    const coordinator = new WorkshopPreviewPackageIntentCoordinator();

    coordinator.stage('mod:alpha', {
      operation: 'add-unlocked',
    });
    expect(coordinator.desiredMatchesCurrent('mod:alpha')).toBe(false);

    coordinator.stage('mod:alpha', { operation: 'clear' });
    expect(coordinator.desiredMatchesCurrent('mod:alpha')).toBe(true);
    expect(coordinator.current.size).toBe(0);
  });

  it('captures and restores intent, lock, exclusion, and desired state together', () => {
    const coordinator = new WorkshopPreviewPackageIntentCoordinator();
    coordinator.commit('mod:alpha', {
      operation: 'pin',
      version: '1.2.3',
    });
    coordinator.commit('mod:beta', { operation: 'remove' });
    const checkpoint = coordinator.capture();

    coordinator.commit('mod:alpha', { operation: 'clear' });
    coordinator.commit('mod:beta', { operation: 'clear' });
    coordinator.restore(checkpoint);

    expect([...coordinator.current]).toEqual([
      ['mod:alpha', { operation: 'pin', version: '1.2.3' }],
      ['mod:beta', { operation: 'remove', version: null }],
    ]);
    expect([...coordinator.locks]).toEqual([['mod:alpha', '1.2.3']]);
    expect([...coordinator.exclusions]).toEqual(['mod:beta']);
    expect(coordinator.desiredMatchesCurrent('mod:alpha')).toBe(true);
    expect(coordinator.desiredMatchesCurrent('mod:beta')).toBe(true);
  });

  it('restores one undo record without leaving stale desired state', () => {
    const coordinator = new WorkshopPreviewPackageIntentCoordinator();
    coordinator.commit('mod:alpha', {
      operation: 'pin',
      version: '2.0.0',
    });
    coordinator.stage('mod:alpha', { operation: 'remove' });

    coordinator.restoreUndo({
      packageId: 'mod:alpha',
      previousIntent: undefined,
      previousLock: undefined,
      previousExcluded: false,
    });

    expect(coordinator.current.size).toBe(0);
    expect(coordinator.locks.size).toBe(0);
    expect(coordinator.exclusions.size).toBe(0);
    expect(coordinator.desiredMatchesCurrent('mod:alpha')).toBe(true);
  });
});
