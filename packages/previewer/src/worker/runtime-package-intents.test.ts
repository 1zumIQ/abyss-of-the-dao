import { describe, expect, it } from 'vitest';

import {
  WorkshopPreviewPackageIntentCoordinator,
} from './runtime-package-intents';

describe('WorkshopPreviewPackageIntentCoordinator', () => {
  it('restores the exact pins and removals after a failed action', () => {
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
  });
});
