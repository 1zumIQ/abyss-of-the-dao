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
    error: new Error('refresh unavailable'),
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
    return <button type="button">下架内容包</button>;
  },
}));

beforeEach(() => {
  mocks.governance.mockReset();
  mocks.mutate.mockReset();
});

describe('AdministrationPackagesData stale revalidation state', () => {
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
      '当前显示的是上次成功读取的数据',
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
