/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ListWorkshopPackageGovernanceQueryV1,
  WorkshopPackageGovernanceReadModelV1,
} from '@/modules/moderation/domain';

import { AdministrationPackagesData } from './AdministrationPackagesData';

const mocks = vi.hoisted(() => ({
  governance: vi.fn(),
  mutate: vi.fn(),
  queries: [] as ListWorkshopPackageGovernanceQueryV1[],
  state: {
    data: {
      items: [],
      nextCursor: null,
    } as WorkshopPackageGovernanceReadModelV1,
    error: new Error('refresh unavailable') as Error | undefined,
    isLoading: false,
  },
}));

vi.mock('./hooks', () => ({
  useAdministrationPackages: (query: ListWorkshopPackageGovernanceQueryV1) => {
    mocks.queries.push(query);
    return { ...mocks.state, mutate: mocks.mutate };
  },
}));

vi.mock('../admin-page', () => ({
  AdministrationPage: ({ children }: Readonly<{ children: ReactNode }>) => children,
}));

vi.mock('../package-governance', () => ({
  PackageGovernance: (props: unknown) => {
    mocks.governance(props);
    const { pager } = props as { pager?: ReactNode };
    return (
      <>
        <input aria-label="Administration filter" defaultValue="" />
        {pager}
        <button type="button">{"Unlist package"}</button>
      </>
    );
  },
}));

const query = { packageType: 'all', deletion: 'all', cursor: null, limit: 50 } as const;

beforeEach(() => {
  mocks.state.error = new Error('refresh unavailable');
  mocks.state.isLoading = false;
  mocks.state.data = { items: [], nextCursor: null };
  mocks.governance.mockReset();
  mocks.mutate.mockReset();
  mocks.queries.length = 0;
});

describe('AdministrationPackagesData stale revalidation state', () => {
  it('preserves the mounted controls across fresh, stale, and recovered data', () => {
    mocks.state.error = undefined;
    const view = render(<AdministrationPackagesData query={query} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Administration filter' }), { target: { value: '保留筛选' } });
    mocks.state.error = new Error('refresh unavailable');
    view.rerender(<AdministrationPackagesData query={query} />);
    expect(screen.getByRole('textbox', { name: 'Administration filter' })).toHaveValue('保留筛选');
    expect(screen.getByRole('button', { name: "Unlist package" })).toBeDisabled();
    mocks.state.error = undefined;
    view.rerender(<AdministrationPackagesData query={query} />);
    expect(screen.getByRole('textbox', { name: 'Administration filter' })).toHaveValue('保留筛选');
    expect(screen.getByRole('button', { name: "Unlist package" })).toBeEnabled();
  });

  it('keeps stale data visible, announces the error, and disables dangerous controls', () => {
    render(<AdministrationPackagesData query={query} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      /Paused/ui,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('refresh unavailable');
    expect(screen.getByRole('button', { name: "Unlist package" })).toBeDisabled();
    expect(mocks.governance).toHaveBeenCalledWith(expect.objectContaining({
      actionsDisabled: true,
    }));

    fireEvent.click(screen.getByRole('button', { name: "Reload latest state" }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });
});

describe('AdministrationPackagesData cursor paging', () => {
  it('pages client-side through the cursor stack and syncs the route', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const nextCursor = {
      firstPublishedAt: '2026-07-19T00:00:00.000Z',
      packageId: 'dlc:daoyuan.snow',
    };
    mocks.state.error = undefined;
    mocks.state.data = { items: [], nextCursor };
    render(<AdministrationPackagesData query={query} />);

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));

    expect(mocks.queries.at(-1)?.cursor).toEqual(nextCursor);
    expect(replaceState).toHaveBeenCalledWith(
      window.history.state,
      '',
      expect.stringContaining('/workshop/admin/packages?cursorFirstPublishedAt='),
    );

    fireEvent.click(screen.getByRole('button', { name: "Previous page" }));

    expect(mocks.queries.at(-1)?.cursor).toBeNull();
  });

  it('keeps the pager mounted and pending while the next page is read', () => {
    const nextCursor = {
      firstPublishedAt: '2026-07-19T00:00:00.000Z',
      packageId: 'dlc:daoyuan.snow',
    };
    mocks.state.error = undefined;
    mocks.state.data = { items: [], nextCursor };
    mocks.state.isLoading = true;
    render(<AdministrationPackagesData query={query} />);

    expect(screen.getByRole('button', { name: "Previous page" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Next page" })).toBeDisabled();
  });
});
