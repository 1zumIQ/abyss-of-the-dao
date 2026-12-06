/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { ManagementNavigationAccessProvider } from '@daoyuan/workshop-administration/ui/administration-navigation';
import ConfigurationError from './(consumer)/configurations/error';
import WorkshopAdministrationError from './(private)/admin/error';
import CreatePackageError from './(private)/create/error';
import AuthoringDashboardError from './(private)/dashboard/error';
import DraftEditorError from './(private)/drafts/error';
import WorkshopReviewError from './(private)/review/error';
import WorkshopError from './error';
import { messages } from '@/app/workshop/_lib/application-messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

// The administration boundary renders inside the management frame, whose rail and menu navigate.
vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop/admin/packages',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean | null }) => <a {...props} />,
}));

function createSensitiveError(): Error {
  return Object.assign(
    new Error('sensitive database connection detail'),
    { digest: 'private-digest' },
  );
}

const cases: readonly {
  name: string;
  title: string;
  actionLabel: string;
  renderBoundary: (retry: () => void) => ReactElement;
}[] = [
  {
    name: 'Workshop root',
    title: t('workshoperror.workshopCouldNotBeOpened'),
    actionLabel: t('workshoperror.reload'),
    renderBoundary: retry => (
      <WorkshopError error={createSensitiveError()} unstable_retry={retry} />
    ),
  },
  {
    name: 'configurations',
    title: t('configurationerror.theLocalPreviewCouldNotBeDisplayed'),
    actionLabel: t('workshopembedaccessgate.tryAgain'),
    renderBoundary: retry => (
      <ConfigurationError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'administration',
    title: t('workshopadministrationerror.theAdministrationAreaIsTemporarilyUnavailable'),
    actionLabel: t('workshopadministrationerror.reload'),
    renderBoundary: retry => (
      <WorkshopAdministrationError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'create',
    title: t('createpackageerror.theCreationFormCouldNotBeOpened'),
    actionLabel: t('createpackageerror.retry'),
    renderBoundary: retry => (
      <CreatePackageError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'dashboard',
    title: t('authoringdashboarderror.theCreationCenterCouldNotBeOpened'),
    actionLabel: t('createpackageerror.retry'),
    renderBoundary: retry => (
      <AuthoringDashboardError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'drafts',
    title: t('drafteditorerror.theDraftCouldNotBeOpened'),
    actionLabel: t('workshopadministrationerror.reload'),
    renderBoundary: retry => (
      <DraftEditorError error={createSensitiveError()} reset={retry} />
    ),
  },
  {
    name: 'review',
    title: t('workshopreviewerror.reviewDataIsTemporarilyUnavailable'),
    actionLabel: t('workshopadministrationerror.reload'),
    renderBoundary: retry => (
      <WorkshopReviewError error={createSensitiveError()} reset={retry} />
    ),
  },
];

describe.each(cases)('$name route error', ({
  title,
  actionLabel,
  renderBoundary,
}) => {
  it('renders a safe accessible state and retries its own segment', async () => {
    const retry = vi.fn();
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(renderBoundary(retry));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(alert).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(alert).not.toHaveTextContent('sensitive database connection detail');
    expect(alert).not.toHaveTextContent('private-digest');

    fireEvent.click(screen.getByRole('button', { name: actionLabel }));

    expect(retry).toHaveBeenCalledOnce();
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ digest: 'private-digest' }),
    ));
  });
});

describe('administration route error', () => {
  it('keeps the management rail around the failed page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <ManagementNavigationAccessProvider value={{
        access: 'reviewer', destinations: ['review', 'packages', 'wiki'],
        counts: { pendingReviews: 0, stalledCleanup: null, failedWikiRuns: 0 },
      }}>
        <WorkshopAdministrationError error={createSensitiveError()} reset={vi.fn()} />
      </ManagementNavigationAccessProvider>,
    );

    // The management navigation catalog is private to @daoyuan/workshop-administration.
    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Works' })).toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.getByRole('alert')).toHaveTextContent(t('workshopadministrationerror.theAdministrationAreaIsTemporarilyUnavailable'));
  });
});
