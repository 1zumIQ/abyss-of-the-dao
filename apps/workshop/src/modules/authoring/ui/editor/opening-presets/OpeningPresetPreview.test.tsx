/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OpeningPresetPreview } from './OpeningPresetPreview';

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const source = { packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' };

describe('OpeningPresetPreview', () => {
  it('keeps restricted choices visible and previews skipped fields with the shared mode rules', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '修行组合', scope: 'partial', values: {
      protagonist: { race: '狐族', appearance: '', spiritRoot: '火灵根', fortunes: [{ name: '天生剑骨', description: '剑道修行顺遂' }], techniques: [{ name: '归元诀', description: '凝气归元', proficiency: 0 }] },
      companions: [{ name: '阿离' }],
    } }} />);
    const atoms = within(screen.getByRole('region', { name: "Options at each step" }));
    expect(within(screen.getByRole('region', { name: "Loaded result" })).getByText('阿离')).toBeTruthy();
    expect(atoms.getByText("Character · Race")).toBeTruthy();
    expect(atoms.queryByText("Character · Appearance")).toBeNull();
    fireEvent.click(atoms.getByText("Technique 1"));
    expect(atoms.getByText('归元诀')).toBeTruthy();
    expect(atoms.getByText('0')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: "Preview player mode" }), { target: { value: 'normal' } });
    const skipped = within(screen.getByRole('region', { name: "Items skipped by mode" }));
    expect(skipped.getByText(/Spirit roots must be rolled/ui)).toBeTruthy();
    expect(skipped.getByText(/Manual fortunes are not allowed/u)).toBeTruthy();
    expect(skipped.getByText(/Adding companions is not allowed/u)).toBeTruthy();
    expect(atoms.getByText("Character · Spiritual root")).toBeTruthy();
    expect(atoms.getByText("Fortune 1")).toBeTruthy();
    expect(within(screen.getByRole('region', { name: "Loaded result" })).queryByText('阿离')).toBeNull();
  });

  it('previews companion-only partial data without inventing a name and explains the missing target', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } }} />);
    expect(within(screen.getByRole('region', { name: "Items skipped by mode" })).getByText(/Select the current companion/ui)).toBeTruthy();
    const atoms = within(screen.getByRole('region', { name: "Options at each step" }));
    fireEvent.click(atoms.getByText("Dao companion · Clothing"));
    expect(within(atoms.getByRole('group', { name: "Dao companion · Clothing" })).getByText('月白长衫')).toBeTruthy();
    expect(atoms.queryByText("Dao companion · 姓名")).toBeNull();
  });

  it('reports a duplicate business name instead of presenting an unpublishable projection', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } }} />);
    expect(screen.getByText(/Duplicate technique name/ui)).toBeTruthy();
    expect(screen.queryByRole('region', { name: "Options at each step" })).toBeNull();
  });
});
