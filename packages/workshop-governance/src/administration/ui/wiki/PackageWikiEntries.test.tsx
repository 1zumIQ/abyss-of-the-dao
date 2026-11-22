/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  WikiPackageEntriesFilter,
  WikiPackageEntriesView,
} from '@daoyuan/workshop-governance/administration/domain';

import { messages as sharedMessages } from '../shared-messages';
import { messages as workMessages } from '../work-messages';
import { messages } from './messages';
import { PackageWikiEntries } from './PackageWikiEntries';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tWork = (key: keyof typeof workMessages.en, parameters?: MessageParameters) =>
  translate(workMessages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }) }));

vi.mock('next/link', () => ({
  default: ({ prefetch: _prefetch, replace: _replace, scroll: _scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    replace?: boolean;
    scroll?: boolean;
  }) => <a {...props} />,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39c01';
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39c02';
const olderReleaseId = '019b1022-8a8e-7a86-96e8-3d458ac39c09';
const entryIds = {
  character: '019b1022-8a8e-7a86-96e8-3d458ac39c11',
  lore: '019b1022-8a8e-7a86-96e8-3d458ac39c12',
  unwritten: '019b1022-8a8e-7a86-96e8-3d458ac39c13',
  older: '019b1022-8a8e-7a86-96e8-3d458ac39c14',
} as const;
const base = `/workshop/admin/packages/${packageRecordId}/wiki`;

const view: WikiPackageEntriesView = {
  package: {
    packageRecordId,
    packageId: `mod:${publisherId}.azure_cloud_sect`,
    packageType: 'mod',
    title: '青云宗扩展',
    publisher: { publisherId, displayName: '清风', username: 'qingfeng' },
    firstPublishedAt: '2026-03-18T04:00:00.000Z',
    latestVersion: '0.9.4',
    releaseCount: 12,
    wikiEntryCount: 4,
    availability: 'available',
    availabilityRevision: 2,
    availabilityUpdatedAt: '2026-03-18T04:00:00.000Z',
    unlistedBy: null,
  },
  release: { releaseId, version: '0.9.4', displayName: '青云宗扩展' },
  entries: [{
    entryId: entryIds.character,
    kind: 'character',
    name: '云中子',
    head: { revisionId: entryIds.character, title: '云中子', visibility: 'listed', contentAuthor: 'human', sourceCurrent: true },
  }, {
    entryId: entryIds.lore,
    kind: 'lore',
    name: '青云宗',
    head: { revisionId: entryIds.lore, title: '青云宗', visibility: 'hidden', contentAuthor: 'agent', sourceCurrent: true },
  }, {
    entryId: entryIds.unwritten,
    kind: 'lore',
    name: '剑冢',
    head: null,
  }, {
    entryId: entryIds.older,
    kind: 'character',
    name: '萧逸尘',
    head: { revisionId: olderReleaseId, title: '萧逸尘', visibility: 'listed', contentAuthor: 'agent', sourceCurrent: false },
  }],
};

const search = {
  label: t('packages.searchLabel'),
  placeholder: t('packages.searchPlaceholder'),
  value: '',
  onValueChange: vi.fn(),
};

function renderTab(query: Partial<WikiPackageEntriesFilter> = {}, override: Partial<WikiPackageEntriesView> = {}) {
  const filter = { search: '', kind: 'all', show: 'all', ...query } as const;
  return render(
    <PackageWikiEntries
      query={filter}
      search={{ ...search, value: filter.search }}
      view={{ ...view, ...override }}
    />,
  );
}

function tableRows() {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1);
}

/** The value the fact bar gives beside `label`. */
function fact(label: string) {
  const term = screen.getAllByRole('term').find((candidate) => candidate.textContent === label);
  expect(term).toBeDefined();
  return term!.nextElementSibling;
}

/** What the live counts announce. */
const announced = () => screen.getAllByRole('status').map((status) => status.textContent);

/** One row's cells by column: the entry, its Wiki page, who wrote it, its source. */
function expectRow(row: HTMLElement, expected: Readonly<{
  entry: string;
  kind: string;
  page: string;
  author: string;
  source: string;
}>) {
  const [entry, page, author, source] = within(row).getAllByRole('cell');
  expect(within(entry!).getByText(expected.entry)).toBeInTheDocument();
  expect(within(entry!).getByText(expected.kind)).toBeInTheDocument();
  expect(page).toHaveTextContent(expected.page);
  expect(author).toHaveTextContent(expected.author);
  expect(source).toHaveTextContent(expected.source);
}

const shown = (count: number) => t('packages.shown', { version: '0.9.4', count });

describe('PackageWikiEntries head', () => {
  it('heads the entries with the work and its unlisting action', () => {
    renderTab();

    expect(screen.getByRole('heading', { level: 1, name: '青云宗扩展' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${tWork('packagemoderationaction.unlist')} 青云宗扩展` }))
      .toBeEnabled();
  });

  it('links both tabs with their counts and marks the Wiki tab current', () => {
    renderTab();

    const tabs = within(screen.getByRole('navigation', { name: '青云宗扩展' }));
    expect(tabs.getByRole('link', { name: `${tShared('packagegovernance.versions')} 12` }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}`);
    expect(tabs.getByRole('link', { name: `${tWork('packagegovernance.wikiEntries')} 4` }))
      .toHaveAttribute('aria-current', 'page');
  });

  it('gives the work’s facts', () => {
    renderTab();

    expect(fact(tWork('releasegovernance.latestVersion'))).toHaveTextContent('v0.9.4');
    expect(fact(tShared('releasegovernance.publishedVersions'))).toHaveTextContent('12');
  });
});

describe('PackageWikiEntries table', () => {
  it('heads the columns in reading order', () => {
    renderTab();

    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent))
      .toEqual([
        t('packages.entry'),
        t('packages.page'),
        t('packages.writtenBy'),
        t('packages.source'),
        t('packages.actions'),
      ]);
  });

  it('lists each entry with its page, author and source', () => {
    renderTab();

    const [character, lore, unwritten, older] = tableRows();
    expectRow(character!, {
      entry: '云中子',
      kind: t('kind.character'),
      page: t('visibility.listed'),
      author: t('author.human'),
      source: t('packages.sourceCurrent'),
    });
    expectRow(lore!, {
      entry: '青云宗',
      kind: t('kind.lore'),
      page: t('visibility.hidden'),
      author: t('author.agent'),
      source: t('packages.sourceCurrent'),
    });
    expectRow(unwritten!, {
      entry: '剑冢',
      kind: t('kind.lore'),
      page: t('packages.noPage'),
      author: '—',
      source: '—',
    });
    expect(within(older!).getAllByRole('cell')[3]).toHaveTextContent(t('packages.sourceAdvanced'));
  });

  it('offers Write for an entry without a page and Edit for one with a page', () => {
    renderTab();

    const [character, , unwritten] = tableRows();
    expect(within(unwritten!).getByRole('link', { name: t('packages.writeEntry', { title: '剑冢' }) }))
      .toHaveAttribute('href', `/workshop/admin/wiki/entries/${entryIds.unwritten}`);
    expect(within(character!).getByRole('link', { name: t('packages.editEntry', { title: '云中子' }) }))
      .toHaveAttribute('href', `/workshop/admin/wiki/entries/${entryIds.character}`);
  });

  it('announces how many entries of the release are shown', () => {
    renderTab();

    expect(announced()).toContain(shown(4));
    expect(within(screen.getByRole('list', { name: t('packages.title') })).getAllByRole('listitem'))
      .toHaveLength(4);
  });
});

describe('PackageWikiEntries filters', () => {
  it('offers the Kind filter as links that keep the search', () => {
    renderTab({ search: '云', kind: 'character' });

    const kind = within(screen.getByRole('group', { name: t('packages.kind') }));
    expect(kind.getByRole('link', { name: t('kind.character') })).toHaveAttribute('aria-current', 'page');
    expect(kind.getByRole('link', { name: t('kind.lore') })).toHaveAttribute('href', `${base}?q=%E4%BA%91&kind=lore`);
  });

  it('offers the Show filter as links that keep the search and kind', () => {
    renderTab({ search: '云', kind: 'character' });

    const show = within(screen.getByRole('group', { name: t('packages.show') }));
    expect(show.getByRole('link', { name: t('packages.all') })).toHaveAttribute('aria-current', 'page');
    expect(show.getByRole('link', { name: t('packages.noPage') }))
      .toHaveAttribute('href', `${base}?q=%E4%BA%91&kind=character&show=no-page`);
    expect(show.getByRole('link', { name: t('packages.olderRelease') }))
      .toHaveAttribute('href', `${base}?q=%E4%BA%91&kind=character&show=older-release`);
  });

  it.each([
    [{ kind: 'lore' } as const, ['青云宗', '剑冢']],
    [{ show: 'no-page' } as const, ['剑冢']],
    [{ show: 'older-release' } as const, ['萧逸尘']],
    [{ search: '青云' }, ['青云宗']],
  ])('shows only the entries the filter %j picks', (query, titles) => {
    renderTab(query);

    expect(tableRows().map((row) => within(row).getAllByRole('cell')[0]!.textContent))
      .toEqual(titles.map((title) => expect.stringContaining(title)));
    expect(announced()).toContain(shown(titles.length));
  });

  it('offers a way back to every entry when the filters leave none', () => {
    renderTab({ kind: 'character', show: 'no-page' });

    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(t('packages.noMatches'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tShared('administrationlist.clearFilters') }))
      .toHaveAttribute('href', base);
  });

  it('says when no release is available to write from', () => {
    renderTab({}, { release: null, entries: [] });

    expect(screen.getByText(t('packages.noRelease'))).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: t('packages.kind') })).toBeNull();
  });
});
