/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';

import { OpeningPresetPreview } from './OpeningPresetPreview';

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const source = { packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' };

afterEach(() => { act(() => setClientLocale('en')); });

function renderChinesePreview(value: OpeningPresetContent) {
  act(() => setClientLocale('zh'));
  return render(<LocaleProvider><OpeningPresetPreview entryId={entryId} source={source} value={value} /></LocaleProvider>);
}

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
    expect(skipped.getByText(/Character · Spiritual root: Spiritual roots must be rolled/ui)).toBeTruthy();
    expect(skipped.getByText(/Custom fortunes are not available/u)).toBeTruthy();
    expect(skipped.getByText(/does not allow adding companions/u)).toBeTruthy();
    expect(atoms.getByText("Character · Spiritual root")).toBeTruthy();
    expect(atoms.getByText("Fortune 1")).toBeTruthy();
    expect(within(screen.getByRole('region', { name: "Loaded result" })).queryByText('阿离')).toBeNull();
  });

  it('previews companion-only partial data without inventing a name and explains the missing target', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } }} />);
    expect(within(screen.getByRole('region', { name: "Items skipped by mode" })).getByText(/player has selected a companion/ui)).toBeTruthy();
    const atoms = within(screen.getByRole('region', { name: "Options at each step" }));
    fireEvent.click(atoms.getByText("Dao companion · Clothing"));
    expect(within(atoms.getByRole('group', { name: "Dao companion · Clothing" })).getByText('月白长衫')).toBeTruthy();
    expect(atoms.queryByText("Dao companion · 姓名")).toBeNull();
  });

  it('shows a localized mode restriction while preserving selectable authored content', () => {
    renderChinesePreview({ displayName: '修行组合', scope: 'partial', values: {
      protagonist: { realm: '金丹', spiritRoot: '火灵根', fortunes: [{ name: '天生剑骨', description: '剑道修行顺遂' }] },
      companions: [{ name: '阿离' }],
      companion: { clothing: '月白长衫' },
    } });
    fireEvent.change(screen.getByRole('combobox', { name: '预览玩家模式' }), { target: { value: 'normal' } });
    const skipped = screen.getByRole('region', { name: '模式跳过项' });
    expect(skipped).toHaveTextContent(/人物 · 灵根：.*抽取灵根/);
    const choices = within(screen.getByRole('region', { name: '各步骤可选内容' }));
    fireEvent.click(choices.getByText('人物 · 灵根'));
    expect(choices.getByRole('group', { name: '人物 · 灵根' })).toHaveTextContent('火灵根');
    expect(within(screen.getByRole('region', { name: '载入效果' })).queryByText('阿离')).toBeNull();
  });

  it.each([
    {
      name: 'duplicate techniques', guidance: /功法：功法名称不能重复/,
      value: { displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } },
    },
    {
      name: 'unrecognized custom refinement', guidance: /预设名称：.*检查此项内容的格式/,
      value: { displayName: ' 首尾空格 ', scope: 'partial', values: { protagonist: { name: '林青' } } },
    },
  ] satisfies Array<{ name: string; guidance: RegExp; value: OpeningPresetContent }>)('localizes $name validation in Chinese', ({ value, guidance }) => {
    renderChinesePreview(value);
    const issue = screen.getByRole('status');
    expect(issue).toHaveTextContent(guidance);
    expect(screen.queryByRole('region', { name: '各步骤可选内容' })).toBeNull();
  });
});
