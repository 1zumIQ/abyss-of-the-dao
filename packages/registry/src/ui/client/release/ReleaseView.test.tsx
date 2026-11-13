import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ConsumerReleaseContentV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import type {
  ConsumerExactReleaseV1,
  ConsumerPackagePageV1,
} from '@daoyuan/registry/domain/public-index-query';

import {
  PackageWithoutInstallableReleaseView,
  ReleaseView,
} from './ReleaseView';

const releaseContent = vi.hoisted(() => ({
  open: vi.fn(),
  query: vi.fn(),
}));

vi.mock(
  '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => ({ releaseContent }),
  }),
);

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, replace: _replace, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean | null;
    replace?: boolean;
  }>) => <a {...props} href={href}>{children}</a>,
}));

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';

const release: ConsumerExactReleaseV1 = {
  packageId,
  type: 'dlc',
  publisher: null,
  version,
  displayName: '消费者内容包',
  summary: '一段简介',
  tags: ['character', 'gameplay'],
  publishedAt: '2026-07-20T00:00:00.000000Z',
  availability: 'available',
  contentCounts: { openingPresets: 0, worldbook: 1, character: 0, regex: 0, script: 0, styles: 1, assets: 1 },
  relationCounts: { dependencies: 1, conflicts: 0 },
  relations: {
    dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0' }],
    conflicts: [],
    totalCount: 1,
    truncated: false,
  },
  artifact: {
    sha256: 'a'.repeat(64),
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
};

const history: ConsumerPackagePageV1['history'] = {
  packageId,
  type: 'dlc',
  releases: [{
    version,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    publishedAt: release.publishedAt,
    availability: 'available',
  }],
};

const overview: ConsumerReleaseContentV1 = {
  packageId,
  version,
  availability: 'available',
  readme: {
    preview: '# Verified README',
    totalByteLength: 17,
    truncated: false,
    allowedImageUrls: [],
  },
  entries: {
    items: [{
      entryId: 'entry_018f0000-0000-7000-8000-000000000001',
      kind: 'worldbook',
      ordinal: 0,
      defaultEnabled: true,
      label: '示例条目',
    }],
    totalCount: 1,
    truncated: false,
  },
  assets: {
    items: [{
      assetId: 'asset_018f0000-0000-7000-8000-000000000001',
      label: '封面',
      path: 'assets/cover.webp',
      blobId: `sha256:${'b'.repeat(64)}`,
      sha256: 'b'.repeat(64),
      mimeType: 'image/webp',
      width: 64,
      height: 96,
      byteLength: 128,
      url: 'https://workshop-content.example/assets/cover.webp',
    }],
    totalCount: 1,
    truncated: false,
  },
  styles: {
    items: [{ path: 'assets/style-000.css', ordinal: 0, byteLength: 128 }],
    totalCount: 1,
    truncated: false,
  },
  relations: { dependencies: [], conflicts: [], totalCount: 0, truncated: false },
};

const back = { fallbackHref: '/workshop' as Route, label: "Back to directory" };

function renderReleaseView(
  overrides: Readonly<Partial<ConsumerExactReleaseV1>> = {},
) {
  return render(
    <ReleaseView
      actions={<button type="button">安装 v1.0.0</button>}
      back={back}
      downloadCount={null}
      history={history}
      isLatest
      release={{ ...release, ...overrides }}
    />,
  );
}

describe('ReleaseView', () => {
  beforeEach(() => {
    releaseContent.open.mockReset();
    releaseContent.query.mockReset();
  });
  it('directs a pure preset release to opening configuration without offering installation', async () => {
    releaseContent.open.mockResolvedValue({...overview, entries: {...overview.entries, items: [], totalCount: 0}, openingPresets: [
      { entryId: 'entry_018f0000-0000-7000-8000-000000000011', displayName: '青丘来客', scope: 'complete' },
      { entryId: 'entry_018f0000-0000-7000-8000-000000000012', displayName: '山门旧友', scope: 'partial' },
    ]});
    render(<ReleaseView
      actions={<button type="button">安装此版本</button>}
      back={{fallbackHref: '/workshop' as Route, label: "Back to directory"}}
      downloadCount={null} history={history} isLatest
      release={{...release, contentCounts: {worldbook: 0, character: 0, regex: 0, script: 0, styles: 0, assets: 0, openingPresets: 2}, relationCounts: {dependencies: 0, conflicts: 0}}}
    />);
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await screen.findByRole('heading', {name: 'Verified README'});
    const usePreset = screen.getByRole('link', {name: "View usage"});
    expect(screen.queryByRole('button', {name: '安装此版本'})).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', {name: "Opening presets"})).getByRole('status')).toHaveTextContent("No installation needed");
    const openingSection = document.getElementById(usePreset.getAttribute('href')!.slice(1))!;
    expect(within(openingSection).getAllByRole('button')).toHaveLength(2);
  });

  it('renders a content index that jumps to live showcase anchors', async () => {
    releaseContent.open.mockResolvedValue(overview);
    renderReleaseView();

    const composition = screen.getByRole('navigation', { name: "Content breakdown" });
    expect(screen.getByRole('list', { name: "Theme tags" })).toHaveTextContent(/Character.*Gameplay/);
    const chips = within(composition).getAllByRole('link');
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "1Image assets",
      "1Worldbook",
      "1Styles",
    ]);

    // release.contentCounts supplies navigation chips before the document finishes loading.
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await screen.findByRole('heading', { name: 'Verified README' });
    for (const chip of chips) {
      const href = chip.getAttribute('href');
      expect(href).toMatch(/^#release-showcase-/u);
      expect(document.getElementById(href!.slice(1))).not.toBeNull();
    }
    // A chip jumps in place: no fragment entry for Back to revisit before leaving the page.
    const entries = window.history.length;
    const entriesTarget = document.getElementById(chips[1]!.getAttribute('href')!.slice(1))!;
    entriesTarget.scrollIntoView = vi.fn();
    fireEvent.click(chips[1]!);
    expect(entriesTarget.scrollIntoView).toHaveBeenCalledOnce();
    expect(entriesTarget).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(entries);
    // Sections follow images, release notes, entries and styles in document order.
    const sectionNames = screen
      .getAllByRole('heading')
      .map((heading) => heading.textContent)
      .filter((name) => ["Image assets", "Entries", "Styles", "Release notes"].includes(name ?? ''));
    expect(sectionNames).toEqual(["Image assets", "Release notes", "Entries", "Styles"]);
  });

  it('notifies the withdrawal with uninstall wording for the yanked release', () => {
    // The hint does not depend on release content; hold the read to contain asynchronous updates.
    releaseContent.open.mockReturnValue(new Promise(() => undefined));
    renderReleaseView({ availability: 'yanked' });

    expect(screen.getByText(/This version was withdrawn/)).toBeInTheDocument();
    expect(screen.getByText(/used or uninstalled/i)).toBeInTheDocument();
    expect(screen.queryByText(/remove.*local preview/i)).not.toBeInTheDocument();
  });

  it('shares the hero structure without chips when no release is installable', () => {
    render(
      <PackageWithoutInstallableReleaseView
        actions={<button type="button">返回</button>}
        back={back}
        downloadCount={null}
        history={history}
        packageId={packageId}
        publisher={null}
        type="dlc"
      />,
    );

    expect(screen.getByRole('heading', { name: packageId })).toBeInTheDocument();
    expect(screen.getByText(/no version can be installed or pinned/i)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: "Content breakdown" }))
      .not.toBeInTheDocument();
  });
});
