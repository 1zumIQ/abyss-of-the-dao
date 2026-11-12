import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Profiler, useEffect, type ReactNode } from 'react';

import { ModalInteractionProvider, useModalInteractionActions, useModalInteractionSelector } from './ModalInteractionProvider';
import {
  RouteModalCoordinatorStateProvider,
  useRouteModalActions,
  useRouteModalCoordinator,
  useRouteModalStatus,
} from './RouteModalCoordinator';
import { resolveRootSlotModalRoute } from './source-resolvers';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => router });
});

const TARGET = '/v51/characters/Lin';
const probe: { coordinator: ReturnType<typeof useRouteModalCoordinator> | null } = { coordinator: null };

function Probe() {
  const coordinator = useRouteModalCoordinator();
  useEffect(() => {
    probe.coordinator = coordinator;
  });
  return <output>{coordinator.routeModalBackgroundPath ?? 'none'}</output>;
}

/** A mounted route modal, as its shell reports itself to the coordinator. */
function MountedModal() {
  const { trackMountedRouteModal, completeRouteModalOpen } = useRouteModalCoordinator();
  useEffect(() => {
    const untrack = trackMountedRouteModal(TARGET);
    completeRouteModalOpen(TARGET);
    return untrack;
  }, [completeRouteModalOpen, trackMountedRouteModal]);
  return null;
}

function renderCoordinator(children: ReactNode = null) {
  return render(
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>
        <Probe />
        {children}
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>,
  );
}

function open() {
  act(() => {
    probe.coordinator!.openRouteModal({
      source: 'changelog',
      targetRoute: resolveRootSlotModalRoute(TARGET),
      backgroundPath: '/changelog',
      context: { variant: 'changelog' },
    });
  });
}

describe('the page a route modal is open over', () => {
  it('is none without a modal', () => {
    renderCoordinator();
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });

  it('is the opening\'s background from the click until the modal is gone', async () => {
    const view = renderCoordinator();
    open();
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');

    // The modal mounts and completes its opening: still the same background.
    view.rerender(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <Probe />
          <MountedModal />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );
    expect(probe.coordinator!.isRouteModalOpening).toBe(false);
    expect(probe.coordinator!.hasActiveRouteModal).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');
  });

  it('is forgotten when the opening is cancelled', () => {
    renderCoordinator();
    open();
    act(() => {
      probe.coordinator!.cancelRouteModalOpen();
    });
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });
});

describe('route modal subscriptions', () => {
  function ActionsOnly() {
    useRouteModalActions();
    return null;
  }

  function BackgroundOnly() {
    const background = useRouteModalStatus((status) => status.routeModalBackgroundPath);
    return <p>Opened over {background ?? 'nothing'}</p>;
  }

  function VariantOnly() {
    const variant = useModalInteractionSelector((state) => state.variant);
    const { patchModalInteractionState } = useModalInteractionActions();
    useEffect(() => {
      probe.patch = patchModalInteractionState;
    });
    return <p>Variant {variant}</p>;
  }

  const probe: { patch: ReturnType<typeof useModalInteractionActions>['patchModalInteractionState'] | null } = { patch: null };

  function renderCounted() {
    const renders = new Map<string, number>();
    const count = (id: string) => renders.set(id, (renders.get(id) ?? 0) + 1);
    renderCoordinator(
      <>
        <Profiler id="actions" onRender={count}><ActionsOnly /></Profiler>
        <Profiler id="background" onRender={count}><BackgroundOnly /></Profiler>
        <Profiler id="variant" onRender={count}><VariantOnly /></Profiler>
      </>,
    );
    renders.clear();
    return renders;
  }

  it('re-renders only the slices a modal opening changes', () => {
    const renders = renderCounted();
    open();

    expect(screen.getByText('Opened over /changelog')).toBeInTheDocument();
    expect(renders.get('background')).toBe(1);
    expect(renders.has('actions')).toBe(false);
    // The opening patched the variant to changelog.
    expect(screen.getByText('Variant changelog')).toBeInTheDocument();
    expect(renders.get('variant')).toBe(1);
  });

  it('does not re-render a field\'s readers for another field\'s patch', () => {
    const renders = renderCounted();
    act(() => {
      probe.patch!({ characterSequenceEntries: [], backgroundSearch: '?q=Lin' });
    });

    expect(renders.has('variant')).toBe(false);
    expect(renders.has('background')).toBe(false);
    expect(renders.has('actions')).toBe(false);
  });
});
