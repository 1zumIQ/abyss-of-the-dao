import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import WorldMap, { type WorldMapProps } from './index';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'zh', key, parameters);

const characters = [
  { name: '白薇', affiliations: ['蜀山剑门'] },
  { name: '玄虚', affiliations: ['昆仑道门'] },
  { name: '玖柒', affiliations: ['云上瑶池'] },
  { name: '万金柝', affiliations: ['万宝楼'] },
  { name: '韩立', affiliations: ['散修'] },
];

function setup({ size = 'mini', selected = [] }: { size?: WorldMapProps['size']; selected?: string[] } = {}) {
  const calls = { onSizeChange: vi.fn(), onSelect: vi.fn(), onOpen: vi.fn() };
  render(
    <LocaleProvider initialLocale="zh">
      <WorldMap size={size} characters={characters} selected={new Set(selected)} resultCount={1}
        residentsOf={(id) => (id === 'shushan' ? [{ name: '白薇', href: '/v57/characters/白薇', onOpen: calls.onOpen, onIntent: vi.fn() }] : [])}
        onSizeChange={calls.onSizeChange} onSelect={calls.onSelect} />
    </LocaleProvider>,
  );
  return { ...calls, map: within(screen.getByRole('group', { name: t('mapHelp') })) };
}

describe('WorldMap', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    // jsdom has no WebGL; the map then shows its names and marks without the painting.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('puts every land and every place on one map', () => {
    const { map } = setup();
    for (const { name } of [...LANDS, ...PLACES]) expect(map.getByRole('button', { name })).toBeInTheDocument();
  });

  it('chooses one place at a time and lets go of it when it is chosen again', () => {
    const { map, onSelect } = setup({ selected: ['kunlun'] });
    fireEvent.click(map.getByRole('button', { name: '蜀山剑门' }));
    expect(onSelect).toHaveBeenLastCalledWith('shushan');
    fireEvent.click(map.getByRole('button', { name: '昆仑道门', pressed: true }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('does not choose a place without characters', () => {
    const { map, onSelect } = setup();
    const empty = map.getByRole('button', { name: '蓬莱仙岛' });
    expect(empty).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(empty);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('offers no reset while no place is chosen', () => {
    setup();
    expect(screen.queryByRole('button', { name: t('resetMap') })).not.toBeInTheDocument();
  });

  it('lets go of the chosen place on the minimap', () => {
    const { onSelect } = setup({ selected: ['shushan'] });
    fireEvent.click(screen.getByRole('button', { name: t('resetMap') }));
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it.each([['mini', 'expand', 'full'], ['full', 'shrink', 'mini'], ['mini', 'fold', 'folded'], ['full', 'fold', 'folded']] as const)('goes from %s by %s to %s', (size, control, next) => {
    const { onSizeChange } = setup({ size });
    fireEvent.click(screen.getByRole('button', { name: t(control) }));
    expect(onSizeChange).toHaveBeenCalledWith(next);
  });

  describe('at full screen', () => {
    const tale = () => within(screen.getByRole('article', { name: '蜀山剑门' }));

    it('tells where the chosen place lies and who lives there', () => {
      const { onOpen } = setup({ size: 'full', selected: ['shushan'] });
      expect(tale().getByText('中央神州 蜀山群峰')).toBeInTheDocument();
      fireEvent.click(tale().getByRole('link', { name: '白薇' }));
      expect(onOpen).toHaveBeenCalledOnce();
    });

    it('folds away to show the characters', () => {
      const { onSizeChange } = setup({ size: 'full', selected: ['shushan'] });
      fireEvent.click(tale().getByRole('button', { name: t('showOne') }));
      expect(onSizeChange).toHaveBeenCalledWith('folded');
    });

    it('lets go of the place', () => {
      const { onSelect } = setup({ size: 'full', selected: ['shushan'] });
      fireEvent.click(tale().getByRole('button', { name: t('deselect') }));
      expect(onSelect).toHaveBeenCalledWith(null);
    });
  });
});
