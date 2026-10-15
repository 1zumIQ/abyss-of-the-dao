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

  it('reports a duplicate business name instead of presenting an unpublishable projection', () => {
    render(<OpeningPresetPreview entryId={entryId} source={source} value={{ displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } }} />);
    expect(screen.getByText(/Technique names must be unique/ui)).toBeTruthy();
    expect(screen.queryByRole('region', { name: "Options at each step" })).toBeNull();
  });

  it.each(['normal', 'hard'])('localizes every mode restriction in the Chinese %s preview', (mode) => {
    renderChinesePreview({ displayName: '修行组合', scope: 'partial', values: {
      protagonist: { realm: '金丹', spiritRoot: '火灵根', fortunes: [{ name: '天生剑骨', description: '剑道修行顺遂' }] },
      companions: [{ name: '阿离' }],
      companion: { clothing: '月白长衫' },
    } });
    fireEvent.change(screen.getByRole('combobox', { name: '预览玩家模式' }), { target: { value: mode } });
    const skipped = screen.getByRole('region', { name: '模式跳过项' });
    expect(skipped).toHaveTextContent(/人物 · 灵根：.*抽取灵根/);
    expect(skipped).toHaveTextContent(/人物 · 境界：.*不支持此境界/);
    expect(skipped).toHaveTextContent(/气运：.*不支持自定义气运/);
    expect(skipped).toHaveTextContent(/同行道侣：.*不能添加道侣/);
    expect(skipped).toHaveTextContent(/当前道侣资料：.*不能修改道侣/);
    expect(skipped).not.toHaveTextContent(/Spirit roots|Realm is|Manual fortunes|Adding companions|Editing companions/);
    expect(within(screen.getByRole('region', { name: '载入效果' })).queryByText('阿离')).toBeNull();
  });

  it('explains the selected-companion requirement in Chinese while preserving the authored details', () => {
    renderChinesePreview({ displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } });
    expect(screen.getByRole('region', { name: '模式跳过项' })).toHaveTextContent(/当前道侣资料：.*先选中道侣.*才会生效/);
    const choices = within(screen.getByRole('region', { name: '各步骤可选内容' }));
    fireEvent.click(choices.getByText('道侣 · 衣着'));
    expect(choices.getByRole('group', { name: '道侣 · 衣着' })).toHaveTextContent('月白长衫');
  });

  it.each([
    {
      name: 'duplicate techniques', guidance: /功法：功法名称不能重复/,
      value: { displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } },
    },
    {
      name: 'duplicate fortunes', guidance: /气运：气运名称不能重复/,
      value: { displayName: '重复气运', scope: 'partial', values: { protagonist: { fortunes: [{ name: '天生剑骨', description: '第一份' }, { name: '天生剑骨', description: '第二份' }] } } },
    },
    {
      name: 'duplicate companions', guidance: /同行道侣：道侣名称不能重复/,
      value: { displayName: '重复道侣', scope: 'partial', values: { companions: [{ name: '阿离' }, { name: '阿离' }] } },
    },
    {
      name: 'reserved name', guidance: /姓名：请换一个名称/,
      value: { displayName: '人物资料', scope: 'partial', values: { protagonist: { name: 'constructor' } } },
    },
    {
      name: 'unsupported text characters', guidance: /容貌：.*重新输入.*字符/,
      value: { displayName: '人物资料', scope: 'partial', values: { protagonist: { appearance: '\uD800' } } },
    },
    {
      name: 'fixed opening markup', guidance: /开场正文：.*纯文本.*Markdown/,
      value: { displayName: '固定开场', scope: 'partial', values: { opening: { kind: 'fixed', text: '<div>山门初遇</div>' } } },
    },
    {
      name: 'empty partial preset', guidance: /预设内容：.*勾选至少一项.*添加条目/,
      value: { displayName: '局部组合', scope: 'partial', values: {} },
    },
    {
      name: 'oversized preset', guidance: /预设内容过大.*缩短文本.*减少条目/,
      value: { displayName: '人物资料', scope: 'partial', values: { protagonist: { appearance: '山'.repeat(8192), identity: '海'.repeat(8192), spiritRoot: '火'.repeat(8192) } } },
    },
    {
      name: 'unrecognized custom refinement', guidance: /预设名称：.*检查此项内容的格式/,
      value: { displayName: ' 首尾空格 ', scope: 'partial', values: { protagonist: { name: '林青' } } },
    },
  ] satisfies Array<{ name: string; guidance: RegExp; value: OpeningPresetContent }>)('localizes $name validation in Chinese', ({ value, guidance }) => {
    renderChinesePreview(value);
    const issue = screen.getByRole('status');
    expect(issue).toHaveTextContent(guidance);
    expect(issue).not.toHaveTextContent(/Duplicate|unsafe record|well-formed Unicode|64 KiB|Invalid input|fixed opening|partial preset/);
    expect(screen.queryByRole('region', { name: '各步骤可选内容' })).toBeNull();
  });
});
