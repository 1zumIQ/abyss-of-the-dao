/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import type { WorkshopConsumerReleaseContentClient } from '@daoyuan/registry/client';
import type {
  ConsumerReleaseContentV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import type {
  ConsumerExactReleaseV1,
  ConsumerPackagePageV1,
} from '@daoyuan/registry/domain/public-index-query';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { registryMessages } from '@daoyuan/registry/messages';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import {
  PackageWithoutInstallableReleaseView,
  ReleaseView,
} from './ReleaseView';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) => (
  translate(registryMessages, 'en', key, parameters)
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
      operation: 'add',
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
  relations: { dependencies: [], conflicts: [], ineligibleComponentIds: [], totalCount: 0, truncated: false },
};

const back = { fallbackHref: '/workshop' as Route, label: t('back_to_directory') };

/** The release content service: opens with the given overview, or never when none; detail reads never settle. */
function registrySession(document: ConsumerReleaseContentV1 | null) {
  const releaseContent: WorkshopConsumerReleaseContentClient = {
    matchesEntries: () => Promise.resolve(false),
    open: () => (document ? Promise.resolve(document) : new Promise(() => undefined)),
    query: () => new Promise(() => undefined),
  };
  const session = { releaseContent } as unknown as WorkshopConsumerRegistryContextValue;
  return function RegistrySession({ children }: Readonly<{ children: ReactNode }>) {
    return <WorkshopConsumerRegistryContext.Provider value={session}>{children}</WorkshopConsumerRegistryContext.Provider>;
  };
}

function renderReleaseView(
  document: ConsumerReleaseContentV1 | null,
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
    { wrapper: registrySession(document) },
  );
}

async function settleShowcase(): Promise<void> {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  await screen.findByRole('heading', { name: 'Verified README' });
}

/** The element an in-page link points at. */
function targetOf(link: HTMLElement): HTMLElement | null {
  return document.getElementById(link.getAttribute('href')!.slice(1));
}

describe('ReleaseView preset-only releases', () => {
  const presetOnlyDocument: ConsumerReleaseContentV1 = {
    ...overview,
    entries: { ...overview.entries, items: [], totalCount: 0 },
    openingPresets: [
      { entryId: 'entry_018f0000-0000-7000-8000-000000000011', displayName: '青丘来客', scope: 'complete' },
      { entryId: 'entry_018f0000-0000-7000-8000-000000000012', displayName: '山门旧友', scope: 'partial' },
    ],
  };
  const presetOnly = {
    contentCounts: { worldbook: 0, character: 0, regex: 0, script: 0, styles: 0, assets: 0, openingPresets: 2 },
    relationCounts: { dependencies: 0, conflicts: 0 },
  } as const;

  it('points to the opening presets instead of offering installation', async () => {
    renderReleaseView(presetOnlyDocument, presetOnly);
    await settleShowcase();

    const usage = screen.getByRole('link', { name: t('view_usage') });
    expect(targetOf(usage)).toBe(screen.getByRole('region', { name: entryKindLabel('openingPreset', 'en') }));
    expect(screen.queryByRole('button', { name: '安装 v1.0.0' })).not.toBeInTheDocument();
  });

  it('says the presets need no installation and lists them', async () => {
    renderReleaseView(presetOnlyDocument, presetOnly);
    await settleShowcase();

    const presets = screen.getByRole('region', { name: entryKindLabel('openingPreset', 'en') });
    expect(within(presets).getByRole('status'))
      .toHaveTextContent(t('contains_only_presets_and_no_installable_content_selected_presets_are_'));
    expect(within(presets).getAllByRole('button')).toHaveLength(2);
  });
});

describe('ReleaseView releases that only change existing entries', () => {
  it('offers installation, since a change to an existing entry is installable content', async () => {
    const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' };
    const patchOnlyDocument: ConsumerReleaseContentV1 = {
      ...overview,
      entries: {
        items: [{
          entryId: 'entry_018f0000-0000-7000-8000-000000000021',
          kind: 'regex',
          operation: 'replace',
          target: coreTarget,
          label: coreTarget.entryId,
        }],
        totalCount: 1,
        truncated: false,
      },
      openingPresets: [
        { entryId: 'entry_018f0000-0000-7000-8000-000000000011', displayName: '青丘来客', scope: 'complete' },
      ],
    };
    renderReleaseView(patchOnlyDocument, {
      contentCounts: { worldbook: 0, character: 0, regex: 1, script: 0, styles: 1, assets: 1, openingPresets: 1 },
    });
    await settleShowcase();

    expect(screen.getByRole('button', { name: '安装 v1.0.0' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t('view_usage') })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: t('changes_to_existing_entries') })).toHaveTextContent(coreTarget.entryId);
  });
});

describe('ReleaseView content index', () => {
  const chipSections = [
    { count: 1, label: t('image_assets'), section: t('image_assets') },
    { count: 1, label: entryKindLabel('worldbook', 'en'), section: t('entries') },
    { count: 1, label: entryKindLabel('style', 'en'), section: entryKindLabel('style', 'en') },
  ];

  it('lists the release themes', () => {
    renderReleaseView(null);

    const themes = screen.getByRole('list', { name: t('theme_tags') });
    expect(within(themes).getAllByRole('listitem').map((item) => item.textContent))
      .toEqual([workshopPackageTagLabel('character', 'en'), workshopPackageTagLabel('gameplay', 'en')]);
  });

  it('breaks the content down from the release counts before the document loads', () => {
    renderReleaseView(null);

    const chips = within(screen.getByRole('navigation', { name: t('content_breakdown') })).getAllByRole('link');
    expect(chips).toHaveLength(chipSections.length);
    chipSections.forEach(({ count, label }, index) => {
      expect(within(chips[index]!).getByText(label)).toBeInTheDocument();
      expect(within(chips[index]!).getByText(String(count))).toBeInTheDocument();
    });
  });

  it('links each chip to its showcase section', async () => {
    renderReleaseView(overview);
    await settleShowcase();

    const chips = within(screen.getByRole('navigation', { name: t('content_breakdown') })).getAllByRole('link');
    chipSections.forEach(({ section }, index) => {
      expect(screen.getByRole('region', { name: section }).contains(targetOf(chips[index]!))).toBe(true);
    });
  });

  it('jumps to a section in place without adding a history entry', async () => {
    renderReleaseView(overview);
    await settleShowcase();
    const chip = within(screen.getByRole('navigation', { name: t('content_breakdown') }))
      .getByRole('link', { name: new RegExp(entryKindLabel('worldbook', 'en'), 'u') });
    const target = targetOf(chip)!;
    target.scrollIntoView = vi.fn();
    const historyLength = window.history.length;

    fireEvent.click(chip);

    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(target).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(window.history.length).toBe(historyLength);
  });

  it('shows images, release notes, entries and styles in that order', async () => {
    renderReleaseView(overview);
    await settleShowcase();

    const sections = [t('image_assets'), t('release_notes'), t('entries'), entryKindLabel('style', 'en')];
    const shown = screen.getAllByRole('region')
      .map((region) => sections.find((name) => region === screen.getByRole('region', { name })))
      .filter((name) => name !== undefined);
    expect(shown).toEqual(sections);
  });
});

describe('ReleaseView historical relations', () => {
  const relationsPanel = () => screen.getByRole('region', { name: t('dependencies_and_conflicts') });

  it('lists a historical component dependency beside the node it now reads as', () => {
    renderReleaseView(null, {
      relationCounts: { dependencies: 2, conflicts: 0 },
      relations: {
        dependencies: [
          { targetId: 'daoyuan.realm.xuantian', range: '^5.5.0', interpretedTargetId: 'daoyuan.core' },
          {
            targetId: 'daoyuan.regex.workshop_character_injection',
            range: '^5.5.0',
            interpretedTargetId: 'dlc:daoyuan.workshop_character_pool',
          },
        ],
        conflicts: [],
        ineligibleComponentIds: [],
        totalCount: 2,
        truncated: false,
      },
    });

    const declared = within(relationsPanel()).getByText('daoyuan.regex.workshop_character_injection');
    expect(declared.parentElement).toHaveTextContent(
      t('read_as_value', { value1: 'dlc:daoyuan.workshop_character_pool' }),
    );
    expect(within(relationsPanel()).getByText('daoyuan.realm.xuantian').parentElement)
      .toHaveTextContent(t('read_as_value', { value1: 'daoyuan.core' }));
    expect(screen.queryByText(t('historical_conflicts'))).not.toBeInTheDocument();
  });

  it('keeps a release that conflicts with a card component listed, with a compatibility notice', () => {
    renderReleaseView(null, {
      relationCounts: { dependencies: 1, conflicts: 2 },
      relations: {
        dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0', interpretedTargetId: null }],
        conflicts: [
          { targetId: 'daoyuan.realm.immortal', range: '<5.4.0', interpretedTargetId: null },
          { targetId: 'daoyuan.regex.workshop_character_injection', range: '*', interpretedTargetId: null },
        ],
        ineligibleComponentIds: ['daoyuan.realm.immortal', 'daoyuan.regex.workshop_character_injection'],
        totalCount: 3,
        truncated: false,
      },
    });

    const notice = screen.getByText(t('historical_conflicts')).closest('section')!;
    expect(notice).toHaveTextContent(t('conflicts_with_retired_card_components_value', {
      value1: 'daoyuan.realm.immortal, daoyuan.regex.workshop_character_injection',
    }));
    expect(screen.getByRole('heading', { name: '消费者内容包' })).toBeInTheDocument();
    expect(within(relationsPanel()).getByText('daoyuan.realm.immortal')).toBeInTheDocument();
  });
});

describe('ReleaseView availability', () => {
  it('notes that a yanked release can still be used or uninstalled', () => {
    renderReleaseView(null, { availability: 'yanked' });

    expect(screen.getByText(t('this_version_was_withdrawn'))).toBeInTheDocument();
    expect(screen.getByText(t('this_version_cannot_be_installed_again_existing_installations_remain_u')))
      .toBeInTheDocument();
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

    expect(screen.getByRole('heading', { name: 'consumer_content' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      t('you_can_view_version_history_but_these_versions_cannot_be_installed_or'),
    );
    expect(screen.queryByRole('navigation', { name: t('content_breakdown') })).not.toBeInTheDocument();
  });
});
