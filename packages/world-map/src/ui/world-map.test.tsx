import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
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

  describe('the picture', () => {
    /** Opens the map on a full screen. `point` says where some ground shows on it, as two of the marks tell. */
    async function open(selected: string[] = []) {
      const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1600, 1000));
      onTestFinished(() => { box.mockRestore(); });
      // jsdom has no transitions either.
      Element.prototype.getAnimations = () => [];
      const { map, onSelect } = setup({ size: 'full', selected });
      const markOf = (name: string) => map.getByRole('button', { name, hidden: true });
      const at = (name: string) => /translate\((.+)px, (.+)px\)/.exec(markOf(name).style.transform)?.slice(1).map(Number) ?? [];
      await waitFor(() => { expect(at('昆仑道门')).toHaveLength(2); });
      const [[x, y], [beside]] = [at('昆仑道门'), at('蜀山剑门')];
      const scale = (beside - x) / 300;
      const stage = screen.getByRole('group', { name: t('mapHelp') });
      const point = (east: number, north: number) => ({ clientX: x + (east + 1000) * scale, clientY: y - (north + 283) * scale });
      const click = (east: number, north: number) => {
        fireEvent.pointerDown(stage, point(east, north));
        fireEvent.click(stage, point(east, north));
      };
      return { stage, point, click, onSelect, markOf };
    }

    it('chooses the place that is painted where it is clicked, and between the places their land', async () => {
      const { click, onSelect } = await open();
      click(-940, -260);
      expect(onSelect).toHaveBeenLastCalledWith('kunlun');
      click(-900, 700);
      expect(onSelect).toHaveBeenLastCalledWith('zhongzhou');
    });

    it('chooses neither a place without characters nor the land it lies in', async () => {
      const { click, onSelect } = await open();
      click(5600, -60);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('keeps the chosen place when it is clicked, and lets go of it beside', async () => {
      const { click, onSelect } = await open(['kunlun']);
      click(-940, -260);
      expect(onSelect).not.toHaveBeenCalled();
      click(-1100, -380);
      expect(onSelect).toHaveBeenLastCalledWith(null);
    });

    it('answers the pointer with the name, and with a hand where it can be chosen', async () => {
      const { stage, point, markOf } = await open();
      const answers = () => [stage.hasAttribute('data-over'), ...['昆仑道门', '蓬莱仙岛'].map((name) => markOf(name).hasAttribute('data-pointed'))];
      fireEvent.pointerMove(stage, point(-940, -260));
      expect(answers()).toEqual([true, true, false]);
      fireEvent.pointerMove(stage, point(5600, -60));
      expect(answers()).toEqual([false, false, true]);
      fireEvent.pointerMove(markOf('昆仑道门'));
      expect(answers()).toEqual([true, true, false]);
      fireEvent.pointerOut(stage, { relatedTarget: document.body });
      expect(answers()).toEqual([false, false, false]);
    });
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
