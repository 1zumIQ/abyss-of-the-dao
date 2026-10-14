/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, expect, it, vi } from 'vitest';

import { createWorkshopConsumerRegistrySession } from '@/modules/registry/client/consumer-session';
import { createWorkshopRegistrySnapshotClient } from '@/modules/registry/client';
import { consumerDirectoryPageCodec } from '@/modules/registry/domain';
import { WorkshopPreviewSessionBoundary } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { WorkshopPreviewConsumerDirectoryPage as ConsumerDirectoryPage } from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage';

import { WorkshopConsumerRegistrySessionBoundary } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryProvider';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('./DirectoryMobileChrome', () => ({ DirectoryMobileChrome: () => null }));
vi.mock('./use-package-download-counts', () => ({ usePackageDownloadCounts: () => ({ counts: new Map(), failed: false, retry: vi.fn() }) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  { content: 'missing', serverReported: true },
  { content: 'server', serverReported: true },
  { content: 'missing', serverReported: false },
] as const)('passes current 503 through client/session to $content content and clipboard (server report: $serverReported)', async ({ content, serverReported }) => {
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY', JSON.stringify({
    schemaVersion: 1,
    data: { trustDomain: 'preview', keys: { 'preview-v1': {
      algorithm: 'Ed25519', format: 'raw', encoding: 'base64url',
      value: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
    } } },
  }));
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL', 'https://content.example/');
  const failureId = '69a0ae69-c45e-4e80-9e12-06e81c594f08';
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const writeText = vi.fn(async (_text: string) => undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const session = createWorkshopConsumerRegistrySession({
    createSnapshotClient: () => createWorkshopRegistrySnapshotClient({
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
        <WorkshopPreviewSessionBoundary createSession={() => {
          throw new Error('Reading registry failures must not activate a preview worker');
        }}>
          <ConsumerDirectoryPage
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
          />
        </WorkshopPreviewSessionBoundary>
      </WorkshopConsumerRegistrySessionBoundary>
    </NuqsTestingAdapter>,
    { wrapper: WorkshopNoticeRegion },
  );

  await waitFor(() => expect(session.getSnapshot().status).toBe('failed'));
  const displayedId = serverReported ? failureId : session.getSnapshot().failureId;
  expect(displayedId).toEqual(expect.any(String));
  await waitFor(() => expect(screen.getByText(new RegExp(displayedId!))).toBeInTheDocument());
  expect(session.getSnapshot()).toMatchObject({
    status: 'failed', failureId: displayedId, failureReason: 'DESCRIPTOR_SOURCE_UNAVAILABLE', readOnly: true,
  });
  if (content === 'server') {
    expect(screen.getByRole('heading', { name: "Public directory", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("Installation adjustments paused");
    expect(screen.getByRole('heading', { name: /可浏览的首屏内容/ })).toBeVisible();
    await waitFor(() => expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument());
    expect(screen.queryByText("Loading more content…")).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: "Sort by downloads" })).toBeDisabled();
    expect(screen.queryByRole('button', { name: "Retry loading" })).not.toBeInTheDocument();
  } else {
    expect(screen.getByRole('alert')).toHaveTextContent(/public directory/i);
  }
  fireEvent.click(screen.getByText("Diagnostics"));
  fireEvent.click(screen.getByRole('button', { name: "Copy diagnostics" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(displayedId!)));
  expect(writeText.mock.calls[0]?.[0]).not.toContain('https://');
  expect(log).toHaveBeenCalledTimes(serverReported ? 0 : 1);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
