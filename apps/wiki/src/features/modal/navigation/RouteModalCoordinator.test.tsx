import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import type { ImageSource } from '@daoyuan/ui/image';
import { Profiler, StrictMode, useEffect, type ReactNode } from 'react';

import { ModalInteractionProvider, useModalInteractionActions, useModalInteractionSelector } from './ModalInteractionProvider';
import {
  RouteModalCoordinatorStateProvider,
  useRouteModalActions,
  useRouteModalHandoff,
  useHasRouteModal,
  useRouteModalBackgroundPath,
  useRouteModalOpeningState,
} from './RouteModalCoordinator';
import { MODAL_ROUTE_NAVIGATION_OPTIONS } from './route-path';
import { resolveRootSlotModalRoute } from './source-resolvers';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => router });
});

const TARGET = '/v51/characters/Lin';
const probe: {
  coordinator: ReturnType<typeof useRouteModalActions> | null;
  status: Readonly<{ opening: boolean; active: boolean }> | null;
} = { coordinator: null, status: null };

function Probe() {
  const coordinator = useRouteModalActions();
  const backgroundPath = useRouteModalBackgroundPath();
  const opening = useRouteModalOpeningState() !== null;
  const active = useHasRouteModal();
  useEffect(() => {
    probe.coordinator = coordinator;
    probe.status = { opening, active };
  });
  return <output>{backgroundPath ?? 'none'}</output>;
}

/** A mounted route modal, as its shell reports itself to the coordinator. */
function MountedModal() {
  const { isOpeningCancelled, openingImage } = useRouteModalHandoff({ href: TARGET });
  return isOpeningCancelled ? null : <span>{openingImage?.portrait.url}</span>;
}

function Coordinator({ children }: { children: ReactNode }) {
  return (
    <ModalInteractionProvider>
      <RouteModalCoordinatorStateProvider>
        <Probe />
        {children}
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>
  );
}

function renderCoordinator(children: ReactNode = null) {
  return render(<>{children}</>, { wrapper: Coordinator });
}

function open(portrait?: ImageSource) {
  act(() => {
    probe.coordinator!.openRouteModal({
      targetRoute: resolveRootSlotModalRoute(TARGET),
      portrait,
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

  it('keeps the ready dialog out of the commit that retires its loader', () => {
    const view = renderCoordinator();
    open({ url: '/lin.webp', width: 720, height: 1080 });
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');
    const commits = vi.fn();
    view.rerender(<Profiler id="dialog" onRender={commits}><MountedModal /></Profiler>);
    expect(probe.status).toEqual({ opening: false, active: true });
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');
    expect(screen.getByText('/lin.webp')).toBeInTheDocument();
    expect(commits).toHaveBeenCalledTimes(1);
  });

  it('keeps the background until the last instance of the same route leaves', async () => {
    const view = renderCoordinator();
    open();
    const paint = () => act(() => new Promise<void>((resolve) => { afterNextPaint(resolve); }));
    view.rerender(<><MountedModal /><MountedModal /></>);
    view.rerender(<><MountedModal /></>);
    await paint();
    expect(screen.getByRole('status')).toHaveTextContent('/changelog');
    view.rerender(<></>);
    await paint();
    expect(screen.getByRole('status')).toHaveTextContent('none');
  });

  it('redirects only once if a cancelled route arrives after the localized background stayed in place', () => {
    window.history.replaceState({}, '', '/zh/changelog');
    const view = renderCoordinator();
    open();
    act(() => {
      probe.coordinator!.cancelRouteModalOpen();
    });
    expect(screen.getByRole('status')).toHaveTextContent('none');
    expect(router.replace).not.toHaveBeenCalled();

    view.rerender(<StrictMode><MountedModal /></StrictMode>);
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/changelog', MODAL_ROUTE_NAVIGATION_OPTIONS);
    expect(probe.status?.active).toBe(false);
  });
});

describe('route modal subscriptions', () => {
  function ActionsOnly() {
    useRouteModalActions();
    return null;
  }

  function BackgroundOnly() {
    const background = useRouteModalBackgroundPath();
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
