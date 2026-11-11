import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { LoreCategoryGroup } from '@daoyuan/content/lore/domain';
import { LoreDirectoryBrowser } from './LoreDirectoryBrowser';
import { builtinLoreSource } from './lore-source';

const groups: LoreCategoryGroup[] = [
  { category: '境界体系', count: 2, entries: [
    { id: 1, category: '境界体系', title: '炼气基础', keys: [] },
    { id: 2, category: '境界体系', title: '金丹规则', keys: [] },
  ] },
  { category: '宗门体系', count: 1, entries: [
    { id: 3, category: '宗门体系', title: '广寒宫入门', keys: [] },
  ] },
];

describe('LoreDirectoryBrowser', () => {
  it('browses one category at a time while keeping navigation and search query intact', async () => {
    const user = userEvent.setup();
    render(<LoreDirectoryBrowser source={builtinLoreSource('v53')} groups={groups} currentCategory="宗门体系" currentEntryId={3} searchQuery="moon" />);
    const entry = screen.getByRole('link', { name: '广寒宫入门' });
    expect(entry).toHaveAttribute('aria-current', 'page');
    expect(new URL(entry.getAttribute('href')!, 'https://example.com').searchParams.get('q')).toBe('moon');
    expect(screen.queryByRole('link', { name: '炼气基础' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /境界体系/ }));
    expect(screen.getByRole('link', { name: '炼气基础' })).toBeVisible();
    expect(screen.queryByRole('link', { name: '广寒宫入门' })).not.toBeInTheDocument();
    const search = screen.getByRole('searchbox', { name: 'Find a category or entry' });
    await user.type(search, '广寒');
    expect(screen.getByRole('link', { name: '广寒宫入门' })).toBeVisible();
    await user.clear(search);
    expect(screen.getByRole('link', { name: '炼气基础' })).toBeVisible();
    await user.type(search, 'missing');
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Lore overview' })).toBeVisible();
  });
});
