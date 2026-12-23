import { messages as filterCopy } from '@/features/gallery/components/messages';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { useBuiltinFilterGroups } from "./builtin-filter-groups.testing";
import { GalleryFilterControls } from "./FilterPanel";

function StatefulControls() {
  return <GalleryFilterControls groups={useBuiltinFilterGroups().groups} />;
}

describe('GalleryFilterControls', () => {
  it('keeps selections across faction searches and independent realm groups', async () => {
    const user = userEvent.setup();
    render(<StatefulControls />);
    await user.click(screen.getByRole('tab', { name: 'Sect / faction' }));
    const search = screen.getByRole('searchbox', { name: filterCopy.en.searchFactions });
    await user.type(search, '广寒宫');
    await user.click(screen.getByRole('button', { name: '广寒宫', exact: true }));
    expect(screen.getByRole('button', { name: '广寒宫', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await user.clear(search);
    expect(screen.getByRole('button', { name: '天庭', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '广寒宫', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await user.type(search, 'missing');
    expect(screen.getByRole('status')).toHaveTextContent('No matching sects or factions');
    await user.clear(search);
    await user.click(screen.getByRole('tab', { name: 'Realm', exact: true }));
    await user.click(within(screen.getByRole('group', { name: /^Xuantian realms/ })).getByRole('button', { name: 'Clear', exact: true }));
    expect(screen.getByRole('button', { name: '炼气期', exact: true })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '真仙境', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('tab', { name: 'Basics', exact: true }));
    await user.click(screen.getByRole('button', { name: '仙界', exact: true }));
    await user.click(screen.getByRole('tab', { name: 'Realm', exact: true }));
    expect(screen.getByRole('button', { name: '真仙境', exact: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: '真仙境', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});
