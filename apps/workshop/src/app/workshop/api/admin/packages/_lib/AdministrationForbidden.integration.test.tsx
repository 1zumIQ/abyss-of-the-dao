/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createPackageGovernanceHandlers,
} from '@/app/workshop/api/admin/packages/_lib/governance-handlers';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import { AdministrationDataFailure } from '@daoyuan/workshop-governance/administration/ui/data/AdministrationDataState';
import { getAdministrationPackages } from '@daoyuan/workshop-governance/administration/ui/data/client';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
  }) => (
    <a {...props}>{children}</a>
  ),
}));

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { status: 'authenticated' } }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('administration forbidden integration', () => {
  it('projects the backend 403 into the permission-specific management copy', async () => {
    const handlers = createPackageGovernanceHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      requirePrimarySession: vi.fn(async () => undefined),
      requestIdentity: {
        readActor: vi.fn(async () => null),
        withExistingActor: vi.fn(async () => {
          throw new WorkshopIdentityError('FORBIDDEN', 'private role state');
        }),
        withMutationActor: vi.fn(async () => {
          throw new Error('Mutation identity must not be used for governance reads');
        }),
      },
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
        search: '',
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

    expect(screen.getByRole('heading', { name: /for administrators/iu }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent(/sign in/iu);
    expect(screen.getByRole('alert')).not.toHaveTextContent('private role state');
  });
});
