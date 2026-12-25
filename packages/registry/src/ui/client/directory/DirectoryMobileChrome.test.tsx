/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { stubInertResizeObserver } from '@daoyuan/config/testing/resize-observer';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';
import { registryMessages } from '@daoyuan/registry/messages';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { uiMessages } from '@daoyuan/ui/messages';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { DirectorySortMenuProvider } from './DirectorySortMenuSlot';
import { messages as searchMessages } from './search-messages';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) =>
  translate(registryMessages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);
const tagLabel = (tag: 'character' | 'other') => workshopPackageTagLabel(tag);

/** No snapshot is pinned, so the empty directory below reads no download counts. */
const registry: WorkshopConsumerRegistryContextValue = {
  status: 'loading',
  failureReason: null,
  registrySnapshotSource: null,
  consumerRegistry: { query: vi.fn(), collection: vi.fn(), packageCover: vi.fn() },
  releaseContent: { matchesEntries: vi.fn(), open: vi.fn(), query: vi.fn() },
  retry: vi.fn(),
  copyPinnedBytesForPreview: vi.fn(),
  cardManifest: vi.fn(),
};

const listedWork: PublicPackageListItemV1 = {
  packageId: 'dlc:daoyuan.listed',
  type: 'dlc',
  publisher: null,
  thumbnail: null,
  latestRelease: {
    version: '1.0.0', displayName: 'Listed work', summary: 'Summary', tags: [], publishedAt: '2026-09-18T00:00:00.000Z',
  },
} as PublicPackageListItemV1;

function SortMenuHarness() {
  const [sort, setSort] = useState<PublicDirectorySort>('latest');
  return <DirectorySortMenuProvider>
    <DirectoryMobileChrome />
    <ConsumerPackageDirectory items={[]} sort={sort} onSortChange={setSort}
      title={t('public_content')} titleId="sort-test-title" />
  </DirectorySortMenuProvider>;
}

function BlockedRankingHarness({ session }: Readonly<{ session: WorkshopConsumerRegistryContextValue }>) {
  return <WorkshopConsumerRegistryContext.Provider value={session}>
    <DirectorySortMenuProvider>
      <DirectoryMobileChrome />
      <ConsumerPackageDirectory items={[listedWork]} sort="downloads" onSortChange={() => undefined}
        title={t('public_content')} titleId="sort-test-title" />
    </DirectorySortMenuProvider>
  </WorkshopConsumerRegistryContext.Provider>;
}

function ScopeMenuHarness() {
  const [scope, setScope] = useState<'all' | 'installed' | 'favorited'>('all');
  return <DirectoryMobileChrome scope={scope} onScopeChange={setScope} />;
}

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderInShell(children: ReactNode, searchParams = '', onUrlUpdate = vi.fn()) {
  return render(
    <WorkshopConsumerRegistryContext.Provider value={registry}>
      <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
        <LocaleProvider>
          <MobileShell tabs={[]} title={t('public_directory')} linkComponent={TestLink}>
            {children}
          </MobileShell>
        </LocaleProvider>
      </NuqsTestingAdapter>
    </WorkshopConsumerRegistryContext.Provider>,
  );
}

const menuTrigger = () => screen.getByRole('button', { name: ui('openSettings') });

async function openMenu() {
  fireEvent.pointerDown(menuTrigger(), { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
}

async function closeMenu(from: HTMLElement) {
  fireEvent.keyDown(from, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
}

async function openFilterSheet() {
  await openMenu();
  const filterActions = await screen.findByRole('group', { name: t('public_directory_filter_actions') });
  fireEvent.click(within(filterActions).getByRole('menuitem', { name: ui('filters') }));
  return screen.findByRole('dialog', { name: t('public_directory_filters') });
}

function lastUrl(onUrlUpdate: ReturnType<typeof vi.fn>) {
  return onUrlUpdate.mock.calls.at(-1)?.[0];
}

describe('DirectoryMobileChrome menu', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-workshop-directory-enhanced');
  });

  it('keeps the segmented sort inside the menu rather than the top bar', async () => {
    renderInShell(<SortMenuHarness />);
    expect(within(screen.getByRole('banner')).queryByRole('group', { name: t('directory_sort') })).not.toBeInTheDocument();

    const menu = await openMenu();
    const downloads = within(menu).getByRole('radio', { name: t('sort_by_downloads') });
    fireEvent.click(downloads);

    expect(downloads).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).getByRole('radio', { name: t('random_sort') })).toHaveAttribute('aria-checked', 'false');
    expect(menu).toBeInTheDocument();
  });

  it('retains the chosen sort when the menu reopens', async () => {
    renderInShell(<SortMenuHarness />);
    const menu = await openMenu();
    const downloads = within(menu).getByRole('radio', { name: t('sort_by_downloads') });
    fireEvent.click(downloads);
    await closeMenu(downloads);

    const reopened = await openMenu();

    expect(within(reopened).getByRole('radio', { name: t('sort_by_downloads') })).toHaveAttribute('aria-checked', 'true');
  });

  it('names a blocked download ranking under the page title and recovers it from there', async () => {
    stubInertResizeObserver();
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const retry = vi.fn(async () => true);
    // The Registry session failed, so no download count can be read.
    renderInShell(<BlockedRankingHarness session={{ ...registry, status: 'failed', retry }} />);
    const topBar = within(screen.getByRole('banner'));
    expect(topBar.getByRole('status')).toHaveTextContent(t('download_counts_did_not_load'));

    fireEvent.click(topBar.getByRole('button', { name: t('retry_download_counts') }));

    await waitFor(() => expect(retry).toHaveBeenCalledOnce());
  });

  it('keeps keyboard focus on the recovery action through a retry that fails again', async () => {
    stubInertResizeObserver();
    const answers: Array<() => void> = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => {
      answers.push(() => resolve(new Response(null, { status: 404 })));
    }));
    onTestFinished(() => { vi.unstubAllGlobals(); });
    renderInShell(<BlockedRankingHarness session={{ ...registry, status: 'ready', registrySnapshotSource: 'current' }} />);
    await waitFor(() => expect(answers).toHaveLength(1));
    answers[0]();
    const retry = await within(screen.getByRole('banner')).findByRole('button', { name: t('retry_download_counts') });
    await waitFor(() => expect(retry).not.toHaveAttribute('aria-disabled'));

    act(() => retry.focus());
    fireEvent.click(retry);
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(retry).toHaveFocus();
    // A second press while the first is still out asks for nothing.
    fireEvent.click(retry);
    answers[1]();

    await waitFor(() => expect(retry).not.toHaveAttribute('aria-disabled'));
    expect(retry).toHaveFocus();
    expect(answers).toHaveLength(2);
  });

  it('offers the installed and favorited scopes and retains the choice when the menu reopens', async () => {
    renderInShell(<ScopeMenuHarness />);
    const menu = await openMenu();
    expect(within(menu).getByRole('radio', { name: t('favorited') })).toBeEnabled();
    const installed = within(menu).getByRole('radio', { name: t('installed') });
    fireEvent.click(installed);
    await closeMenu(installed);

    const reopened = await openMenu();

    expect(within(reopened).getByRole('radio', { name: t('installed') })).toHaveAttribute('aria-checked', 'true');
  });

  it('resets search, type, and tag through the shared mobile menu action', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=character', onUrlUpdate);
    await openMenu();
    const filterActions = await screen.findByRole('group', { name: t('public_directory_filter_actions') });

    fireEvent.click(within(filterActions).getByRole('menuitem', { name: ui('resetFilters') }));

    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams() }));
    fireEvent.click(screen.getByRole('button', { name: t('search_public_content') }));
    expect(screen.getByRole('searchbox', { name: t('search_public_content') })).toHaveValue('');
  });
});

describe('DirectoryMobileChrome search', () => {
  afterEach(() => {
    act(() => setClientLocale('en'));
  });

  it.each(['en', 'zh'] as const)('names the search mode in the page language (%s)', (locale) => {
    act(() => setClientLocale(locale));
    renderInShell(<DirectoryMobileChrome />);
    fireEvent.click(screen.getByRole('button', { name: translate(registryMessages, locale, 'search_public_content') }));

    expect(screen.getByRole('button', {
      name: translate(uiMessages, locale, 'searchMode', { label: translate(searchMessages, locale, 'directorySearchModes.basic') }),
    })).toBeInTheDocument();
  });

  it('cuts pasted text to what the search reads, so a long query still searches', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '', onUrlUpdate);
    fireEvent.click(screen.getByRole('button', { name: t('search_public_content') }));

    fireEvent.change(screen.getByRole('searchbox', { name: t('search_public_content') }), { target: { value: 'a'.repeat(300) } });

    await waitFor(() => expect(lastUrl(onUrlUpdate)?.searchParams.get('query')).toBe('a'.repeat(256)));
  });
});

describe('DirectoryMobileChrome filter sheet', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-workshop-directory-enhanced');
  });

  it('groups content type and themes as separate choices', async () => {
    renderInShell(<DirectoryMobileChrome />);

    const sheet = await openFilterSheet();

    expect(within(sheet).getByRole('radiogroup', { name: t('content_type') })).toBeInTheDocument();
    expect(within(within(sheet).getByRole('radiogroup', { name: t('theme_tags') }))
      .getByRole('radio', { name: t('all_themes') })).toHaveAttribute('aria-checked', 'true');
  });

  it('moves and selects a theme with the arrow keys within its own group', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '', onUrlUpdate);
    const themes = within(await openFilterSheet()).getByRole('radiogroup', { name: t('theme_tags') });
    const other = within(themes).getByRole('radio', { name: tagLabel('other') });

    fireEvent.keyDown(within(themes).getByRole('radio', { name: t('all_themes') }), { key: 'ArrowLeft' });

    await waitFor(() => expect(other).toHaveFocus());
    await waitFor(() => expect(other).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams('tag=other') }));
  });

  it('writes a clicked theme to the URL', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '', onUrlUpdate);
    const themes = within(await openFilterSheet()).getByRole('radiogroup', { name: t('theme_tags') });

    fireEvent.click(within(themes).getByRole('radio', { name: tagLabel('character') }));

    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams('tag=character') }));
  });

  it('wraps the content type choice with the arrow keys in both directions', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '', onUrlUpdate);
    const sheet = await openFilterSheet();
    const all = within(sheet).getByRole('radio', { name: t('all_types') });
    const mod = within(sheet).getByRole('radio', { name: t('community_mod') });
    await waitFor(() => expect(sheet).toHaveFocus());

    fireEvent.keyDown(all, { key: 'ArrowLeft' });
    await waitFor(() => expect(mod).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams('type=mod') }));
    fireEvent.keyDown(mod, { key: 'ArrowRight' });

    await waitFor(() => expect(all).toHaveFocus());
    expect(all).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams() }));
  });

  it('writes a clicked content type to the URL and keeps the sheet open', async () => {
    const onUrlUpdate = vi.fn();
    renderInShell(<DirectoryMobileChrome />, '', onUrlUpdate);
    const sheet = await openFilterSheet();

    fireEvent.click(within(sheet).getByRole('radio', { name: t('official_dlc') }));

    await waitFor(() => expect(lastUrl(onUrlUpdate)).toMatchObject({ searchParams: new URLSearchParams('type=dlc') }));
    expect(sheet).toBeInTheDocument();
  });

  it.each([
    ['the view results action', () => t('view_results')],
    ['the drawer close button', () => ui('close')],
  ])('restores focus to the persistent menu trigger after %s', async (_, actionName) => {
    renderInShell(<DirectoryMobileChrome />);
    const trigger = menuTrigger();
    const sheet = await openFilterSheet();

    fireEvent.click(within(sheet).getByRole('button', { name: actionName() }));

    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
