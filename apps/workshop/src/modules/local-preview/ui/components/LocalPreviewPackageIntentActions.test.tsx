/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewPackageIntentActions } from './LocalPreviewPackageIntentActions';

const PACKAGE_ID = 'dlc:daoyuan.package_actions';
const VERSION = '1.2.3';

function packageNode(
  overrides: Partial<LocalPreviewInteractionNodeV1> = {},
): LocalPreviewInteractionNodeV1 {
  return {
    nodeId: `package:${PACKAGE_ID}`,
    kind: 'package',
    ownerId: PACKAGE_ID,
    label: { kind: 'named', name: '测试扩展' },
    packageType: 'dlc',
    versions: { installed: VERSION, next: VERSION },
    membership: { installed: true, next: true },
    hardPinned: false,
    hardExcluded: false,
    canPinVersion: true,
    canChangeMembership: true,
    required: false,
    runtimeStatus: { installed: 'enabled', next: 'enabled' },
    editable: true,
    canResetSwitchDefaults: false,
    canRestoreAllOriginal: false,
    contentStatus: 'exact',
    notice: null,
    entries: [],
    ...overrides,
  };
}

describe('LocalPreviewPackageIntentActions', () => {
  it('allows updating a retired installed release even though that release cannot be pinned', async () => {
    const setPackageIntent = vi.fn(async () => true);
    render(
      <LocalPreviewPackageIntentActions
        availableUpdateVersion="1.2.4"
        disabled={false}
        node={packageNode({ canPinVersion: false })}
        runMutation={async (_id, operation) => { await operation(); }}
        setPackageIntent={setPackageIntent}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: "Update to v1.2.4" }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      PACKAGE_ID, { operation: 'pin', version: '1.2.4' },
    ));
    expect(screen.queryByRole('button', { name: `Pin v${VERSION}` })).not.toBeInTheDocument();
  });

  it('maps pin and unpin states to their existing intents', async () => {
    const setPackageIntent = vi.fn(async () => true);
    const runMutation = vi.fn(async (
      _operationId: string,
      operation: () => Promise<boolean>,
    ) => {
      await operation();
    });
    const view = render(
      <LocalPreviewPackageIntentActions
        disabled={false}
        node={packageNode({ canChangeMembership: false })}
        runMutation={runMutation}
        setPackageIntent={setPackageIntent}
      />,
    );

    const pin = screen.getByRole('button', { name: `Pin v${VERSION}` });
    expect(pin).toHaveTextContent(`v${VERSION}`);
    fireEvent.click(pin);
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(
      PACKAGE_ID,
      { operation: 'pin', version: VERSION },
    ));

    view.rerender(
      <LocalPreviewPackageIntentActions
        disabled={false}
        node={packageNode({ hardPinned: true, canChangeMembership: false })}
        runMutation={runMutation}
        setPackageIntent={setPackageIntent}
      />,
    );
    const unpin = screen.getByRole('button', {
      name: `Unpin v${VERSION}`,
    });
    expect(unpin).toHaveTextContent("Unlock");
    fireEvent.click(unpin);
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(
      PACKAGE_ID,
      { operation: 'add-unlocked' },
    ));
  });

  it('uses separate removal, cancellation, and recovery actions', async () => {
    const setPackageIntent = vi.fn(async () => true);
    const runMutation = vi.fn(async (
      _operationId: string,
      operation: () => Promise<boolean>,
    ) => {
      await operation();
    });
    const view = render(
      <LocalPreviewPackageIntentActions
        disabled={false}
        node={packageNode({ canPinVersion: false })}
        runMutation={runMutation}
        setPackageIntent={setPackageIntent}
      />,
    );

    const remove = screen.getByRole('button', { name: "Remove 测试扩展" });
    expect(remove).toHaveAttribute('title', "Remove 测试扩展");
    fireEvent.click(remove);
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(
      PACKAGE_ID,
      { operation: 'remove' },
    ));

    view.rerender(
      <LocalPreviewPackageIntentActions
        disabled={false}
        node={packageNode({
          canPinVersion: false,
          membership: { installed: false, next: true },
          versions: { installed: null, next: VERSION },
        })}
        runMutation={runMutation}
        setPackageIntent={setPackageIntent}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: "Cancel pending installation" }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(
      PACKAGE_ID,
      { operation: 'clear' },
    ));

    view.rerender(
      <LocalPreviewPackageIntentActions
        disabled={false}
        node={packageNode({
          canPinVersion: false,
          hardExcluded: true,
          membership: { installed: true, next: false },
        })}
        runMutation={runMutation}
        setPackageIntent={setPackageIntent}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: "Keep" }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenLastCalledWith(
      PACKAGE_ID,
      { operation: 'clear' },
    ));
  });

  it('keeps every available package action disabled during a mutation', () => {
    render(
      <LocalPreviewPackageIntentActions
        disabled
        node={packageNode()}
        runMutation={vi.fn()}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByRole('button', { name: `Pin v${VERSION}` }))
      .toBeDisabled();
    expect(screen.getByRole('button', { name: "Remove 测试扩展" }))
      .toBeDisabled();
  });
});
