/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdministrationPackagesData } from './AdministrationPackagesData';

const mocks = vi.hoisted(() => ({
  governance: vi.fn(),
  mutate: vi.fn(),
  state: {
    data: {
      items: [],
      nextCursor: null,
    },
    error: new Error('refresh unavailable') as Error | undefined,
  },
}));

vi.mock('./hooks', () => ({
  useAdministrationPackages: () => ({
    ...mocks.state,
    mutate: mocks.mutate,
  }),
}));

vi.mock('../admin-page', () => ({
  AdministrationPage: ({ children }: Readonly<{ children: ReactNode }>) => children,
}));

vi.mock('../package-governance', () => ({
  PackageGovernance: (props: unknown) => {
    mocks.governance(props);
    return <><input aria-label="管理筛选" defaultValue="" /><button type="button">下架内容包</button></>;
  },
}));

beforeEach(() => {
  mocks.state.error = new Error('refresh unavailable');
  mocks.governance.mockReset();
  mocks.mutate.mockReset();
});

describe('AdministrationPackagesData stale revalidation state', () => {
  it('preserves the mounted controls across fresh, stale, and recovered data', () => {
    mocks.state.error = undefined;
    const query = { packageType: 'all', deletion: 'all', cursor: null, limit: 50 } as const;
    const view = render(<AdministrationPackagesData query={query} />);
    fireEvent.change(screen.getByRole('textbox', { name: '管理筛选' }), { target: { value: '保留筛选' } });
    mocks.state.error = new Error('refresh unavailable');
    view.rerender(<AdministrationPackagesData query={query} />);
    expect(screen.getByRole('textbox', { name: '管理筛选' })).toHaveValue('保留筛选');
    expect(screen.getByRole('button', { name: '下架内容包' })).toBeDisabled();
    mocks.state.error = undefined;
    view.rerender(<AdministrationPackagesData query={query} />);
    expect(screen.getByRole('textbox', { name: '管理筛选' })).toHaveValue('保留筛选');
    expect(screen.getByRole('button', { name: '下架内容包' })).toBeEnabled();
  });

  it('keeps stale data visible, announces the error, and disables dangerous controls', () => {
    render(
      <AdministrationPackagesData
        query={{
          packageType: 'all',
          deletion: 'all',
          cursor: null,
          limit: 50,
        }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /操作已暂停/u,
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('refresh unavailable');
    expect(screen.getByRole('button', { name: '下架内容包' })).toBeDisabled();
    expect(mocks.governance).toHaveBeenCalledWith(expect.objectContaining({
      actionsDisabled: true,
    }));

    fireEvent.click(screen.getByRole('button', { name: '重新读取最新状态' }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });
});
