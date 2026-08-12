/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createWorkshopPackageGovernanceHttpHandlers,
} from '@/app/workshop/api/admin/packages/_lib/governance-handlers';
import { WorkshopDataError } from '@/modules/client-data';
import { WorkshopIdentityError } from '@/modules/identity/domain';

import {
  AdministrationDataFailure,
  getAdministrationPackages,
} from '@/modules/administration/ui';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not found');
  }),
}));
vi.mock('@/modules/shell/ui', () => ({
  StatePanel: () => <div>管理数据暂时不可用</div>,
  WorkshopDataFailure: ({
    forbiddenActions,
  }: {
    forbiddenActions?: ComponentProps<'div'>['children'];
  }) => (
    <>
      <h2>当前账号没有管理权限</h2>
      {forbiddenActions}
    </>
  ),
  WorkshopNavigationLink: ({ children, ...props }: ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('administration forbidden integration', () => {
  it('projects the backend 403 into the permission-specific management copy', async () => {
    const handlers = createWorkshopPackageGovernanceHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      requirePrimarySession: vi.fn(async () => undefined),
      getRequestService: () => ({
        async listPublishedPackages() {
          throw new WorkshopIdentityError('FORBIDDEN', 'private role state');
        },
      }),
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' || input instanceof URL
        ? new URL(input, 'https://preview.daoyuan.mayuworld.com')
        : new URL(input.url);
      return handlers.listPublishedPackages(new Request(url));
    }));

    let failure: unknown;
    try {
      await getAdministrationPackages({
        packageType: 'all',
        deletion: 'all',
        cursor: null,
        limit: 50,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(WorkshopDataError);
    expect(failure).toMatchObject({ status: 403 });
    render(
      <AdministrationDataFailure
        error={failure}
        reset={vi.fn()}
        returnTo="/workshop/admin/packages"
      />,
    );

    expect(screen.getByRole('heading', { name: '当前账号没有管理权限' }))
      .toBeInTheDocument();
    expect(screen.queryByText('这里没有可公开的内容'))
      .not.toBeInTheDocument();
    expect(screen.queryByText('private role state')).not.toBeInTheDocument();
  });
});
