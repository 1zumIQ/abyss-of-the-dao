import { vi } from 'vitest';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model/empty-projection';

/** UI fixtures own only presentation state; Worker and Provider suites use their real boundaries. */
export function createPreviewContextFixture(
  state: Partial<WorkshopPreviewContextValue['state']> = {},
  overrides: Partial<Omit<WorkshopPreviewContextValue, 'state' | 'actions'>> = {},
) {
  return {
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      captureTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => 'applied' as const),
      undo: vi.fn(async () => true),
      resetChanges: vi.fn(async () => true),
      hydrateReleaseDocuments: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      selectComponent: vi.fn(async () => true),
      applyPackageContent: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
    localDetails: {
      loadNode: vi.fn(async () => { throw new Error('No node detail supplied by this UI fixture'); }),
      loadEntryContent: vi.fn(async () => { throw new Error('No entry detail supplied by this UI fixture'); }),
    },
    actionError: null,
    revision: 1,
    registry: { status: 'available', source: 'current', error: null },
    tavern: {
      bridge: { status: 'unavailable' },
      operation: { status: 'idle' },
      snapshotAvailable: false,
    },
    ...overrides,
    state: {
      analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
      readOnly: false,
      card: null,
      undoDepth: 0,
      packageIntentDirection: null,
      projection: createEmptyLocalPreviewProjectionV1(),
      ...state,
    },
  } satisfies WorkshopPreviewContextValue;
}
