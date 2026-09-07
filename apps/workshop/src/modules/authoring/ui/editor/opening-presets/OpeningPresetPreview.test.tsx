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
    const atoms = within(screen.getByRole('region', { name: '各步骤可选内容' }));
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText('阿离')).toBeTruthy();
    expect(atoms.getByText('人物 · 种族')).toBeTruthy();
    expect(atoms.queryByText('人物 · 容貌')).toBeNull();
    fireEvent.click(atoms.getByText('功法 1'));
    expect(atoms.getByText('归元诀')).toBeTruthy();
    expect(atoms.getByText('0')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '预览玩家模式' }), { target: { value: 'normal' } });
    const skipped = within(screen.getByRole('region', { name: '模式跳过项' }));
    expect(skipped.getByText(/灵根须由本次抽取/u)).toBeTruthy();
    expect(skipped.getByText(/不允许手动气运/u)).toBeTruthy();
    expect(skipped.getByText(/不允许添加道侣/u)).toBeTruthy();
    expect(atoms.getByText('人物 · 灵根')).toBeTruthy();
    expect(atoms.getByText('气运 1')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '载入效果' })).queryByText('阿离')).toBeNull();
  });

  it('previews companion-only partial data without inventing a name and explains the missing target', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } }} />);
    expect(within(screen.getByRole('region', { name: '模式跳过项' })).getByText(/请先选择当前道侣/u)).toBeTruthy();
    const atoms = within(screen.getByRole('region', { name: '各步骤可选内容' }));
    fireEvent.click(atoms.getByText('道侣 · 衣着'));
    expect(within(atoms.getByRole('group', { name: '道侣 · 衣着' })).getByText('月白长衫')).toBeTruthy();
    expect(atoms.queryByText('道侣 · 姓名')).toBeNull();
  });

  it('reports a duplicate business name instead of presenting an unpublishable projection', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } }} />);
    expect(screen.getByText(/功法名称重复/u)).toBeTruthy();
    expect(screen.queryByRole('region', { name: '各步骤可选内容' })).toBeNull();
  });
});
