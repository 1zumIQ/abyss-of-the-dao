/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { useSWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import WorkshopPrivateLayout from './layout';

const cacheIdentities: Map<unknown, unknown>[] = [];

function PrivateRouteProbe({ route }: Readonly<{ route: string }>) {
  const { cache } = useSWRConfig();
  useEffect(() => {
    cacheIdentities.push(cache as Map<unknown, unknown>);
  }, [cache]);
  return <span>{route}</span>;
}

describe('WorkshopPrivateLayout', () => {
  beforeEach(() => {
    cacheIdentities.length = 0;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('keeps one SWR cache across private child navigation', () => {
    const view = render(
      <WorkshopBrowserAuthProvider>
        <WorkshopPrivateLayout>
          <PrivateRouteProbe route="dashboard" />
        </WorkshopPrivateLayout>
      </WorkshopBrowserAuthProvider>,
    );
    const dashboardCache = cacheIdentities.at(-1);

    view.rerender(
      <WorkshopBrowserAuthProvider>
        <WorkshopPrivateLayout>
          <PrivateRouteProbe route="review" />
        </WorkshopPrivateLayout>
      </WorkshopBrowserAuthProvider>,
    );
    view.rerender(
      <WorkshopBrowserAuthProvider>
        <WorkshopPrivateLayout>
          <PrivateRouteProbe route="drafts" />
        </WorkshopPrivateLayout>
      </WorkshopBrowserAuthProvider>,
    );

    expect(screen.getByText('drafts')).toBeInTheDocument();
    expect(cacheIdentities).toEqual([dashboardCache]);
  });
});
