import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ToastProvider } from '@daoyuan/ui/toast';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  type ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import type {
  ConsumerReleaseContentV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import {
  RegistryActionsProvider,
} from './RegistryActionsProvider';
import type { WorkshopPreviewPackageSelection } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import {
  ConsumerDirectoryPage as DirectoryPage,
} from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';
import { ConsumerExactReleasePage as ExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';

/** Renders a Registry page bound to the preview's actions, as the consumer layout does. */
function withPreviewActions<Props extends object>(Page: (props: Props) => ReactNode) {
  return function PreviewBoundPage(props: Props) {
    return <RegistryActionsProvider><Page {...props} /></RegistryActionsProvider>;
  };
}

const ConsumerDirectoryPage = withPreviewActions(DirectoryPage);
const ConsumerExactReleasePage = withPreviewActions(ExactReleasePage);

const mockedPreview = vi.hoisted(() => ({
  packages: new Map<string, WorkshopPreviewPackageSelection>(),
  query: vi.fn(),
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));
const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  releaseContent: {
    open: vi.fn(),
    query: vi.fn(),
  },
  retry: vi.fn(),
  value: {} as Record<string, unknown>,
}));
const mockedNavigation = vi.hoisted(() => ({
  pathname: '/workshop',
  searchParams: new URLSearchParams(),
  router: {
    replace: () => undefined,
    push: () => undefined,
  },
}));

vi.mock('@daoyuan/previewer/workshop/session/WorkshopPreviewSession', () => ({
  useWorkshopPreviewPackageStore: () => ({
    subscribe: () => () => undefined,
    getCoreVersion: () => null,
    getPackageSelections: () => mockedPreview.packages,
  }),
  useWorkshopPreviewPackage: (packageId: string) => ({
    command: {
      execute: (intent: unknown) => (
        (mockedPreview.value as {
          actions: { setPackageIntent(id: string, value: unknown): unknown };
        }).actions.setPackageIntent(packageId, intent)
      ),
      retry: () => Promise.resolve(false),
      state: {
        lastIntent: null,
        status: 'idle',
        successToken: 0,
      },
    },
    selection: (mockedPreview.value as {
      selection: WorkshopPreviewPackageSelection;
    }).selection,
  }),
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.value,
  }),
);

// Download counts load through the public data plane; preview cases leave them pending.
vi.mock('@daoyuan/workshop-client/data', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/data')>(),
  requestWorkshopData: () => new Promise(() => undefined),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockedNavigation.pathname,
  useSearchParams: () => mockedNavigation.searchParams,
  useRouter: () => mockedNavigation.router,
}));

vi.mock('next/form', () => ({
  default: ({ children, ...props }: ComponentProps<'form'>) => (
    <form {...props}>{children}</form>
  ),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, replace: _replace, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean;
    replace?: boolean;
  }>) => <a {...props} href={href}>{children}</a>,
}));

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) => (
  translate(registryMessages, 'en', key, parameters)
);

function directoryPage(
  packageId: string,
  displayName: string,
  version: string,
): ConsumerDirectoryPageV1 {
  return {
    items: [{
      packageId,
      type: 'dlc',
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version,
        displayName,
        summary: `${displayName} summary`,
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

function previewSelection(
  overrides: Partial<WorkshopPreviewPackageSelection> = {},
): WorkshopPreviewPackageSelection {
  return Object.freeze({
    actualVersion: null,
    proposedVersion: null,
    actual: false,
    proposed: false,
    hardPinned: false,
    intent: null,
    unsupportedCard: false,
    ...overrides,
  });
}

function renderPage(element: ReactNode) {
  return render(<NuqsTestingAdapter>{element}</NuqsTestingAdapter>, { wrapper: ToastProvider });
}

const detailPackageId = 'dlc:daoyuan.recovery';
const releaseSummary = {
  version: '2.0.0',
  displayName: 'Recovered Release',
  summary: 'Recovered release summary',
  tags: ['story', 'visual'] as ['story', 'visual'],
  publishedAt: '2026-07-20T00:00:00.000Z',
} as const;
const exactRelease = {
  ...releaseSummary,
  packageId: detailPackageId,
  type: 'dlc' as const,
  publisher: null,
  availability: 'available' as const,
  contentCounts: {
    openingPresets: 0,
    worldbook: 1,
    character: 0,
    regex: 0,
    script: 0,
    styles: 0,
    assets: 0,
  },
  relationCounts: { dependencies: 1, conflicts: 0 },
  relations: {
    dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0', interpretedTargetId: null }],
    conflicts: [],
    ineligibleComponentIds: [],
    totalCount: 1,
    truncated: false,
  },
  artifact: {
    sha256: 'a'.repeat(64),
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
};
const releaseHistory = {
  packageId: detailPackageId,
  type: 'dlc' as const,
  releases: [{ ...releaseSummary, availability: 'available' as const }],
};
const yankedExactProjection = consumerExactReleasePageCodec.encode({
  package: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: null,
  },
  release: {
    ...exactRelease,
    availability: 'yanked',
  },
  history: {
    ...releaseHistory,
    releases: [{ ...releaseSummary, availability: 'yanked' }],
  },
});

// Release detail content reads the overview after mounting. Empty README and
// zero content counts render no sections that would interfere with page assertions.
const emptyReleaseContent: ConsumerReleaseContentV1 = {
  packageId: detailPackageId,
  version: '2.0.0',
  availability: 'available',
  readme: {
    preview: null,
    totalByteLength: 0,
    truncated: false,
    allowedImageUrls: [],
  },
  entries: { items: [], totalCount: 0, truncated: false },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: { dependencies: [], conflicts: [], ineligibleComponentIds: [], totalCount: 0, truncated: false },
};

describe('consumer Registry pages bound to preview actions', () => {
  afterEach(() => {
    // Unmount before the frame stub goes, so no deferred measurement outlives it.
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });
  beforeEach(() => {
    // The directory grid measures itself in animation frames; run them inside the act that scheduled them.
    installSynchronousAnimationFrame();
    mockedNavigation.pathname = '/workshop';
    mockedRegistry.query.mockReset();
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedRegistry.retry.mockReset();
    mockedRegistry.retry.mockResolvedValue(true);
    mockedRegistry.releaseContent.open.mockReset();
    mockedRegistry.releaseContent.open.mockResolvedValue(emptyReleaseContent);
    mockedRegistry.releaseContent.query.mockReset();
    mockedRegistry.value = {
      consumerRegistry: { query: mockedRegistry.query, collection: () => [], packageCover: () => null, packageName: () => null },
      failureReason: null,
      readOnly: false,
      releaseContent: mockedRegistry.releaseContent,
      retry: mockedRegistry.retry,
      status: 'ready',
    };
    mockedPreview.value = {
      actions: { setPackageIntent: mockedPreview.setPackageIntent },
      selection: previewSelection(),
    };
    mockedPreview.packages.clear();
  });

  it('filters actual installations while excluding pending installs', async () => {
    const installed = directoryPage('dlc:daoyuan.installed', 'Installed item', '1.0.0');
    const pending = directoryPage('dlc:daoyuan.pending', 'Pending item', '1.0.0');
    mockedPreview.packages.set(installed.items[0]!.packageId, previewSelection({ actual: true }));
    mockedPreview.packages.set(pending.items[0]!.packageId, previewSelection({ proposed: true }));
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode({
      items: [...installed.items, ...pending.items], nextCursor: null,
    })} />);

    const scope = screen.getByRole('radiogroup', { name: t('directory_scope') });
    fireEvent.click(within(scope).getByRole('radio', { name: t('installed') }));
    expect(screen.getByRole('heading', { name: 'Installed item' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pending item' })).not.toBeInTheDocument();
    fireEvent.click(within(scope).getByRole('radio', { name: t('all_works') }));
    expect(await screen.findByRole('heading', { name: 'Pending item' })).toBeInTheDocument();
  });

  it('favorites a card and filters the directory to favorites', async () => {
    const kept = directoryPage('dlc:daoyuan.kept', 'Kept item', '1.0.0');
    const other = directoryPage('dlc:daoyuan.other', 'Other item', '1.0.0');
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode({
      items: [...kept.items, ...other.items], nextCursor: null,
    })} />);

    const favorite = await screen.findByRole('button', { name: t('add_value_to_favorites', { value1: 'Kept item' }) });
    await waitFor(() => expect(favorite).toBeEnabled());
    fireEvent.click(favorite);
    expect(screen.getByRole('button', { name: t('remove_value_from_favorites', { value1: 'Kept item' }) }))
      .toHaveAttribute('aria-pressed', 'true');

    const scope = screen.getByRole('radiogroup', { name: t('directory_scope') });
    fireEvent.click(within(scope).getByRole('radio', { name: t('favorited') }));
    expect(screen.getByRole('heading', { name: 'Kept item' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Other item' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('remove_value_from_favorites', { value1: 'Kept item' }) }));
    expect(await screen.findByText(t('no_favorited_content_yet'))).toBeInTheDocument();
  });

  it('keeps candidate actions disabled for an unsupported imported card', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: previewSelection({ unsupportedCard: true }),
    };
    mockedRegistry.query.mockResolvedValue({
      kind: 'directory',
      projection: serverPage,
    });
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('status', { name: /This card version can't install extensions/ }))
        .toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: "Install" })).toBeDisabled();
  });

  it('keeps removal available for an unsupported card with an installed yanked release', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: previewSelection({
        actualVersion: '2.0.0',
        proposedVersion: '2.0.0',
        actual: true,
        proposed: true,
        unsupportedCard: true,
      }),
    };
    mockedRegistry.query.mockResolvedValue({
      kind: 'exact-release',
      projection: yankedExactProjection.data,
    });
    renderPage(
      <ConsumerExactReleasePage
        initialProjection={yankedExactProjection}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/This card version can't install extensions/))
        .toBeInTheDocument();
    });
    const remove = screen.getByRole('button', { name: "Uninstall" });
    expect(remove).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Install|Switch|Pin/ }))
      .not.toBeInTheDocument();

    fireEvent.click(remove);
    await waitFor(() => {
      expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
        detailPackageId,
        { operation: 'remove' },
      );
    });
  });


  it('atomically replaces the complete SSR A page with Registry B', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    const registryPage = directoryPage('dlc:daoyuan.beta', 'Beta', '2.0.0');
    let resolveQuery!: (value: unknown) => void;
    mockedRegistry.query.mockReturnValue(new Promise((resolve) => {
      resolveQuery = resolve;
    }));
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    expect(screen.getByRole('heading', { name: /^Alpha/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Beta/ })).not.toBeInTheDocument();

    await act(async () => {
      resolveQuery({
        kind: 'directory',
        projection: registryPage,
      });
    });

    expect(screen.getByRole('heading', { name: /^Beta/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Alpha/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'v2.0.0' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'v1.0.0' })).not.toBeInTheDocument();
  });

  it('retains the complete SSR projection read-only when Registry takeover fails', async () => {
    const alpha = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    const beta = directoryPage('dlc:daoyuan.beta', 'Beta', '2.0.0');
    const serverPage = {
      items: [...alpha.items, ...beta.items],
      nextCursor: null,
    };
    mockedRegistry.query.mockRejectedValue(new Error('registry unavailable'));
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Retry", hidden: true }))
        .toBeEnabled();
    });
    expect(screen.getByRole('heading', { name: /^Alpha/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Beta/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Install" }))
      .toHaveLength(2);
    expect(screen.getAllByRole('button', { name: "Install" })[0])
      .toBeDisabled();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    // The failure had no record of its own, so the page that shows it files one.
    expect(reported).toHaveBeenCalledOnce();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Retry", hidden: true }));
      await Promise.resolve();
    });
    expect(mockedRegistry.retry).toHaveBeenCalledTimes(1);
  });
});
