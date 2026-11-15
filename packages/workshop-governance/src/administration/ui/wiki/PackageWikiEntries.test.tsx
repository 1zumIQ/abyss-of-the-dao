/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  WikiPackageEntriesFilter,
  WikiPackageEntriesView,
} from '@daoyuan/workshop-governance/administration/domain';

import { PackageWikiEntries } from './PackageWikiEntries';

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

const search = { label: 'Search entries', placeholder: 'Search entry names', value: '', onValueChange: vi.fn() };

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

describe('PackageWikiEntries', () => {
  it('heads the entries with the work, its facts and both tabs with their counts', () => {
    renderTab();

    expect(screen.getByRole('heading', { level: 1, name: '青云宗扩展' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unlist 青云宗扩展' })).toBeEnabled();
    const tabs = within(screen.getByRole('navigation', { name: '青云宗扩展' }));
    expect(tabs.getByRole('link', { name: 'Versions 12' }))
      .toHaveAttribute('href', `/workshop/admin/packages/${packageRecordId}`);
    expect(tabs.getByRole('link', { name: 'Wiki entries 4' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Published versions').closest('dl')).toHaveTextContent('v0.9.4');
  });

  it('lists each entry with its page, author, source and its Write or Edit action', () => {
    renderTab();

    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent))
      .toEqual(['Entry', 'Wiki page', 'Written by', 'Source', 'Actions']);
    const [character, lore, unwritten, older] = tableRows();
    expect(character).toHaveTextContent('云中子CharacterListedHumanCurrent release');
    expect(lore).toHaveTextContent('青云宗LoreHiddenAgentCurrent release');
    expect(unwritten).toHaveTextContent('剑冢LoreNo Wiki page——');
    expect(older).toHaveTextContent('Written for an older release');
    expect(within(unwritten!).getByRole('link', { name: 'Write 剑冢' }))
      .toHaveAttribute('href', `/workshop/admin/wiki/entries/${entryIds.unwritten}`);
    expect(within(character!).getByRole('link', { name: 'Edit 云中子' }))
      .toHaveAttribute('href', `/workshop/admin/wiki/entries/${entryIds.character}`);
    expect(screen.getByText('Entries of v0.9.4 · 4 shown')).toHaveAttribute('role', 'status');
    expect(within(screen.getByRole('list', { name: 'Wiki entries' })).getAllByRole('listitem'))
      .toHaveLength(4);
  });

  it('offers the Kind and Show filters as links that keep the other choices', () => {
    renderTab({ search: '云', kind: 'character' });

    const kind = within(screen.getByRole('group', { name: 'Kind' }));
    expect(kind.getByRole('link', { name: 'Character' })).toHaveAttribute('aria-current', 'page');
    expect(kind.getByRole('link', { name: 'Lore' })).toHaveAttribute('href', `${base}?q=%E4%BA%91&kind=lore`);
    const show = within(screen.getByRole('group', { name: 'Show' }));
    expect(show.getByRole('link', { name: 'All' })).toHaveAttribute('aria-current', 'page');
    expect(show.getByRole('link', { name: 'No Wiki page' }))
      .toHaveAttribute('href', `${base}?q=%E4%BA%91&kind=character&show=no-page`);
    expect(show.getByRole('link', { name: 'Older release' }))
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
    expect(screen.getByText(`Entries of v0.9.4 · ${titles.length} shown`)).toBeInTheDocument();
  });

  it('offers a way back to every entry when the filters leave none', () => {
    renderTab({ kind: 'character', show: 'no-page' });

    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('No matching entries')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', base);
  });

  it('says when no release is available to write from', () => {
    renderTab({}, { release: null, entries: [] });

    expect(screen.getByText(/^No available release/u)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull();
  });
});
