import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/content/character/domain';

import {
  GalleryFilterControls,
} from "./FilterPanel";

function StatefulControls() {
  const [genders, onGendersChange] = useState(new Set(GENDERS));
  const [worlds, onWorldsChange] = useState(new Set(WORLDS));
  const [realms, onRealmsChange] = useState(new Set(REALM_TIERS));
  const [affiliations, onAffiliationsChange] = useState(new Set(AFFILIATIONS));
  return <GalleryFilterControls {...{ genders, onGendersChange, worlds, onWorldsChange, realms, onRealmsChange, affiliations, onAffiliationsChange }} />;
}

describe('GalleryFilterControls', () => {
  it('keeps selections across faction searches and independent realm groups', async () => {
    const user = userEvent.setup();
    render(<StatefulControls />);
    await user.click(screen.getByRole('tab', { name: 'Sect / faction' }));
    const search = screen.getByRole('searchbox', { name: 'Find a sect or faction' });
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
