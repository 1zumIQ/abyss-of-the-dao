import type { WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopTavernBridgeActionError } from '@daoyuan/previewer/workshop/client/errors';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import type {
  WorkshopTavernBridgeClient,
  WorkshopTavernBridgeState,
  WorkshopTavernMutationTerminal,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';

import { createWorkshopTavernMaintenanceStore } from './maintenance-store';

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: vi.fn(() => 'failure_0123456789'),
}));

function inspection(inspectionId = 'inspection_0123456789'): WorkshopTavernInstallationInspectionV1 {
  return {
    inspectionId,
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Alice', managedHandle: null, ownershipBlocked: false },
    records: [],
    omittedRecordCount: 0,
  };
}

function createBridge() {
  let state: WorkshopTavernBridgeState = {
    status: 'ready',
    releaseId: 'release-1',
    generation: 1,
    dismissible: true,
    installationMaintenance: true,
  };
  const listeners = new Set<() => void>();
  const terminals = new Set<(terminal: WorkshopTavernMutationTerminal) => void>();
  const cancellations = new Set<() => void>();
  const bridge = {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeMutationTerminals: (listener: (terminal: WorkshopTavernMutationTerminal) => void) => {
      terminals.add(listener);
      return () => terminals.delete(listener);
    },
    subscribeCancellations: (listener: () => void) => {
      cancellations.add(listener);
      return () => cancellations.delete(listener);
    },
    inspectInstallations: vi.fn(async () => inspection()),
    prepareMaintenance: vi.fn(async (inspectionId: string) => ({
      inspectionId,
      previewId: 'preview_0123456789',
      planHash: 'c'.repeat(64),
      summary: { bind: 1, unbind: 0, detach: 0, delete: 0 },
    })),
    applyMaintenance: vi.fn<WorkshopTavernBridgeClient['applyMaintenance']>(async (previewId, _planHash, onState) => {
      onState?.({ state: 'mutating' });
      // The bridge notifies terminals before the apply's own continuation runs.
      for (const listener of terminals) listener({ kind: 'maintenance', outcome: 'result' });
      return { previewId, inspection: inspection('inspection_after_0123456789') };
    }),
  };
  return {
    bridge: bridge as unknown as WorkshopTavernBridgeClient,
    fake: bridge,
    cancel() {
      for (const listener of cancellations) listener();
    },
    publish(next: WorkshopTavernBridgeState) {
      state = next;
      for (const listener of listeners) listener();
    },
    terminal(terminal: WorkshopTavernMutationTerminal) {
      for (const listener of terminals) listener(terminal);
    },
  };
}

describe('Workshop Tavern maintenance store', () => {
  it('inspects, prepares and applies, keeping the verifying inspection', async () => {
    const { bridge, fake } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();

    await store.inspect();
    expect(store.getSnapshot().inspection?.inspectionId).toBe('inspection_0123456789');

    await store.prepare({ kind: 'repair', keepHandle: null }, [{ op: 'bind', handle: 'record_0123456789' }]);
    expect(fake.prepareMaintenance).toHaveBeenCalledWith(
      'inspection_0123456789',
      [{ op: 'bind', handle: 'record_0123456789' }],
    );
    expect(store.getSnapshot().operation).toMatchObject({ status: 'prepared' });

    await store.apply();
    expect(store.getSnapshot()).toMatchObject({
      operation: { status: 'idle' },
      completed: { kind: 'repair' },
      inspection: { inspectionId: 'inspection_after_0123456789' },
    });
  });

  it('drops its handles when another mutation ends or the session changes', async () => {
    const harness = createBridge();
    const store = createWorkshopTavernMaintenanceStore(harness.bridge);
    store.activate();
    await store.inspect();

    harness.terminal({ kind: 'apply', outcome: 'result' });
    expect(store.getSnapshot().inspection).toBeNull();

    await store.inspect();
    harness.publish({
      status: 'ready',
      releaseId: 'release-1',
      generation: 2,
      dismissible: true,
      installationMaintenance: true,
    });
    expect(store.getSnapshot().inspection).toBeNull();
  });

  const repair = { kind: 'repair', keepHandle: 'record_0123456789' } as const;
  const repairs = [{ op: 'bind', handle: repair.keepHandle }] as const;

  it.each(['inspect', 'prepare-maintenance'] as const)('clears a previous %s failure on cancellation', async (action) => {
    const { bridge, fake, cancel } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    const error = new WorkshopTavernBridgeActionError('stale', false);
    if (action === 'inspect') {
      fake.inspectInstallations.mockRejectedValueOnce(error);
      await store.inspect();
    } else {
      await store.inspect();
      fake.prepareMaintenance.mockRejectedValueOnce(error);
      await store.prepare(repair, repairs);
    }
    expect(store.getSnapshot().failure?.action).toBe(action);

    cancel();

    expect(store.getSnapshot()).toMatchObject({ inspection: null, failure: null });
  });

  it('drops a prepared repair and its inspection when the host accepts a cancel', async () => {
    const { bridge, cancel } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    await store.prepare(repair, repairs);

    cancel();

    expect(store.getSnapshot()).toMatchObject({ operation: { status: 'idle' }, inspection: null });
  });

  it.each(['inspect', 'prepare'] as const)('ignores a late %s result after cancellation', async (action) => {
    const { bridge, cancel } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    const pending = action === 'inspect' ? store.inspect() : store.prepare(repair, repairs);

    cancel();
    expect(store.getSnapshot()).toMatchObject({ operation: { status: 'idle' }, inspection: null });
    await pending;
    expect(store.getSnapshot()).toMatchObject({ operation: { status: 'idle' }, inspection: null });
  });

  it('keeps an applying repair until its verifying inspection arrives despite cancellation', async () => {
    const { bridge, cancel } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    await store.prepare(repair, repairs);
    const applying = store.apply();

    cancel();
    expect(store.getSnapshot().operation.status).toBe('applying');
    await applying;
    expect(store.getSnapshot()).toMatchObject({
      completed: repair, inspection: { inspectionId: 'inspection_after_0123456789' },
    });
  });

  it('records a reportable failure with its diagnostic and drops handles after a failed repair', async () => {
    const { bridge, fake, cancel } = createBridge();
    fake.applyMaintenance.mockRejectedValueOnce(new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-write',
    }, 'action_0123456789', null));
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    await store.prepare({ kind: 'delete', handle: 'record_0123456789', worldbookName: 'Book' }, [
      { op: 'delete', handle: 'record_0123456789' },
    ]);

    await store.apply();

    const { failure, inspection: current, operation } = store.getSnapshot();
    expect(current).toBeNull();
    expect(operation).toEqual({ status: 'idle' });
    expect(failure).toMatchObject({
      action: 'apply-maintenance',
      diagnostic: {
        code: 'partial-apply',
        failureId: 'failure_0123456789',
        operation: 'tavern_apply_maintenance',
        outcome: 'possibly-partial',
      },
    });
    cancel();
    expect(store.getSnapshot().failure).toEqual(failure);
  });

  it('copies the comparison that refused a repair, its write and the Scripts release', async () => {
    const { bridge, fake } = createBridge();
    fake.applyMaintenance.mockRejectedValueOnce(new WorkshopTavernBridgeActionError('stale', false, {
      stage: 'apply-write', field: 'worldbook', reason: 'conflict-target-changed',
    }, 'action_0123456789', {
      persistence: {
        status: 'recorded',
        completion: 'not-submitted',
        confirmedWriteCount: 0,
        writes: [{ target: 'worldbook-deletion', outcome: 'conflict-not-applied', elapsedMs: 2 }],
        omittedWriteCount: 0,
      },
    }));
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    await store.prepare({ kind: 'delete', handle: 'record_0123456789', worldbookName: 'Book' }, [
      { op: 'delete', handle: 'record_0123456789' },
    ]);

    await store.apply();

    const report = formatWorkshopLocalPreviewFailureDetails([store.getSnapshot().failure!.diagnostic]);
    expect(report).toContain('Error code：stale');
    expect(report).toContain('Reason：conflict-target-changed');
    expect(report).toContain('Tavern write 1: worldbook-deletion conflict-not-applied (2 ms)');
    expect(report).toContain('Tavern Scripts release: release-1');
  });

  it('forgets a prepared repair locally without contacting the host', async () => {
    const { bridge, fake } = createBridge();
    const store = createWorkshopTavernMaintenanceStore(bridge);
    store.activate();
    await store.inspect();
    await store.prepare({ kind: 'repair', keepHandle: null }, [{ op: 'unbind', handle: 'record_0123456789' }]);

    store.discardPrepared();

    expect(store.getSnapshot().operation).toEqual({ status: 'idle' });
    expect(store.getSnapshot().inspection).not.toBeNull();
    expect(fake.applyMaintenance).not.toHaveBeenCalled();
  });
});
