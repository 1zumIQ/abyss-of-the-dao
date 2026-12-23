/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@daoyuan/ui/toast';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { translate } from '@daoyuan/i18n/core';
import { registryMessages } from '@daoyuan/registry/messages';

import { createWorkshopConsumerRegistrySession } from '@daoyuan/registry/client/consumer-session';
import { createWorkshopRegistrySnapshotClient } from '@daoyuan/registry/client';
import { WorkshopRegistrySnapshotUnavailableError } from '@daoyuan/domain/registry/consumer-failure';
import { consumerDirectoryPageCodec } from '@daoyuan/registry/domain/public-index-query';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';
import { WorkshopPreviewSessionBoundary } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { RegistryActionsProvider } from './RegistryActionsProvider';

import { ConsumerDirectoryPage } from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';

import { WorkshopConsumerRegistrySessionBoundary } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryProvider';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// Download counts load through the public data plane; this case leaves them pending.
vi.mock('@daoyuan/workshop-client/data', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/data')>(),
  requestWorkshopData: () => new Promise(() => undefined),
}));

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);
const failureId = '69a0ae69-c45e-4e80-9e12-06e81c594f08';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Renders the directory over a Registry whose current pointer answers 503, with the console and clipboard captured. */
function renderUnavailableDirectory({ content, serverReported, notYetValid = false }: Readonly<{
  content: 'missing' | 'server';
  serverReported: boolean;
  /** The descriptor verified but starts after this device's clock. */
  notYetValid?: boolean;
}>) {
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY', JSON.stringify({
    schemaVersion: 1,
    data: { trustDomain: 'preview', keys: { 'preview-v1': {
      algorithm: 'Ed25519', format: 'raw', encoding: 'base64url',
      value: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
    } } },
  }));
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL', 'https://content.example/');
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const writeText = vi.fn(async (_text: string) => undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => notYetValid ? {
      load: () => Promise.reject(new WorkshopRegistrySnapshotUnavailableError('DESCRIPTOR_NOT_YET_VALID')),
    } : createWorkshopRegistrySnapshotClient({
      currentUrl: 'https://workshop.example/workshop-static/registry/v1/current.json',
      cacheStorage: null,
      fetch: async () => new Response(null, {
        status: 503,
        headers: serverReported ? { 'X-Workshop-Failure-Id': failureId } : {},
      }),
    }),
  });
  render(
    <NuqsTestingAdapter>
      <WorkshopConsumerRegistrySessionBoundary createSession={() => session}>
        <WorkshopPreviewSessionBoundary reportingAvailable={false} presentRegistryFailure={presentWorkshopRegistryFailure}
      artifactAuthorization={{ require: vi.fn(), fetchCapability: vi.fn() }} createSession={() => {
          throw new Error('Reading registry failures must not activate a preview worker');
        }}>
          <RegistryActionsProvider><ConsumerDirectoryPage
            initialProjection={content === 'missing' ? null : consumerDirectoryPageCodec.encode({
              items: [{
                packageId: 'dlc:daoyuan.fallback',
                type: 'dlc',
                publisher: null,
                thumbnail: null,
                latestRelease: {
                  version: '1.0.0',
                  displayName: '可浏览的首屏内容',
                  summary: 'Registry 暂不可用时保留只读首屏',
                  tags: [],
                  publishedAt: '2026-07-20T00:00:00.000Z',
                },
                recentAvailableVersions: ['1.0.0'],
              }],
              nextCursor: 'page_two',
            })}
          /></RegistryActionsProvider>
        </WorkshopPreviewSessionBoundary>
      </WorkshopConsumerRegistrySessionBoundary>
    </NuqsTestingAdapter>,
    { wrapper: ToastProvider },
  );
  return { log, session, writeText };
}

it('keeps server-rendered directory content browsable and read-only when Registry answers 503', async () => {
  renderUnavailableDirectory({ content: 'server', serverReported: true });

  const alert = await screen.findByRole('alert');
  expect(screen.getByRole('heading', { name: t('public_directory'), level: 1 })).toBeInTheDocument();
  // PackageIntentActions' catalog is not exported by @daoyuan/previewer.
  expect(alert).toHaveTextContent('Installation adjustments paused');
  expect(screen.getByRole('heading', { name: /可浏览的首屏内容/ })).toBeVisible();
  await waitFor(() => expect(screen.queryByText(t('arranging_directory_content'))).not.toBeInTheDocument());
  expect(screen.queryByText(t('loading_more_content'))).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: t('sort_by_downloads') })).toBeDisabled();
  expect(screen.queryByRole('button', { name: t('retry_loading') })).not.toBeInTheDocument();
});

it.each([
  { content: 'missing', serverReported: true },
  { content: 'server', serverReported: true },
  { content: 'missing', serverReported: false },
] as const)('passes current 503 through client/session to $content content and clipboard (server report: $serverReported)', async ({ content, serverReported }) => {
  const { log, session, writeText } = renderUnavailableDirectory({ content, serverReported });

  const alert = await screen.findByRole('alert');
  const displayedId = serverReported ? failureId : session.getSnapshot().failure?.failureId;
  expect(displayedId).toEqual(expect.any(String));
  // The shared diagnostics catalog is private to @daoyuan/ui.
  const detailsScope = content === 'server'
    ? within(screen.getByRole('alertdialog', { hidden: true }))
    : within(alert);
  if (content === 'missing') {
    fireEvent.click(detailsScope.getByText('Diagnostics'));
  }
  await act(async () => {
    fireEvent.click(detailsScope.getByRole('button', {
      name: content === 'server' ? 'Copy error' : 'Copy diagnostics',
      hidden: true,
    }));
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining(displayedId!));
  expect(writeText.mock.calls[0]?.[0]).not.toContain('https://');
  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0]?.[0]).toContain(displayedId!);
});

it.each(['missing', 'server'] as const)('asks to correct the device clock for a not-yet-valid directory with %s content', async (content) => {
  // #1201: the descriptor was signed after the device's clock, so a reload alone fails again.
  renderUnavailableDirectory({ content, serverReported: false, notYetValid: true });

  expect(await screen.findAllByText(t('registryClockBehindDescription'), { exact: false }, { timeout: 3_000 })).not.toHaveLength(0);
  expect(screen.queryByText(t('the_current_directory_expired_or_is_temporarily_unavailable_reload_it_'))).not.toBeInTheDocument();
});
