import { vi } from 'vitest';
import { presentTestPreviewMessage } from './registry-presentation';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { localPreviewProjectionSchemaV1 } from '@daoyuan/previewer/view-model/projection-schema';
import { workshopPreviewWorkerViewStateHeaderSchema } from '@daoyuan/previewer/worker/protocol';

/** A whole view state as the Worker validates it, so a fixture cannot hold a projection the Worker would refuse. */
export const previewViewStateSchema = workshopPreviewWorkerViewStateHeaderSchema.extend({
  projection: localPreviewProjectionSchemaV1,
});

/** UI fixtures own only presentation state; Worker and Provider suites use their real boundaries. */
export function createPreviewContextFixture(
  state: Partial<WorkshopPreviewContextValue['state']> = {},
  overrides: Partial<Omit<WorkshopPreviewContextValue, 'state' | 'actions'>> = {},
) {
  return {
    presentMessage: presentTestPreviewMessage,
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      captureTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => 'applied' as const),
      undo: vi.fn(async () => true),
      resetChanges: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      applyPackageContent: vi.fn(async () => true),
      restoreReplacementTargets: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
    localDetails: {
      loadNode: vi.fn(async () => { throw new Error('No node detail supplied by this UI fixture'); }),
      reportFailure: () => 'No detail supplied by this UI fixture',
      loadEntryContent: vi.fn(async () => { throw new Error('No entry detail supplied by this UI fixture'); }),
      loadReplacementBody: vi.fn(async () => { throw new Error('No entry detail supplied by this UI fixture'); }),
      loadRestoreChanges: vi.fn(async () => { throw new Error('No entry detail supplied by this UI fixture'); }),
    },
    actionError: null,
    revision: 1,
    registry: { status: 'available', error: null },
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
      baseline: 0,
      undoDepth: 0,
      packageIntentDirection: null,
      projection: createEmptyLocalPreviewProjectionV1(),
      ...state,
    },
  } satisfies WorkshopPreviewContextValue;
}
