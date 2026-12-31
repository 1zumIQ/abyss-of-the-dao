import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import WorldMap, { type WorldMapProps } from './index';
import { messages } from './messages';
// The page loads the map only when it opens, which no test is to wait for.
import './stage/map';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'zh', key, parameters);

/** Vitest gives an empty text for a stylesheet that is imported. */
const STYLES = readFileSync(`${import.meta.dirname}/world-map.css`, 'utf8');

const characters = [
  { name: '白薇', affiliations: ['蜀山剑门'] },
  { name: '玄虚', affiliations: ['昆仑道门'] },
  { name: '玖柒', affiliations: ['云上瑶池'] },
  { name: '万金柝', affiliations: ['万宝楼'] },
  { name: '韩立', affiliations: ['散修'] },
  ...['血神宫', '血神宫', '太阳神宫'].map((sect, index) => ({ name: `弟子${index}`, affiliations: [sect] })),
];

function setup({ size = 'mini', selected = [] }: { size?: WorldMapProps['size']; selected?: string[] } = {}) {
  const calls = { onReady: vi.fn(), onSizeChange: vi.fn(), onSelect: vi.fn(), onOpen: vi.fn() };
  render(
    <LocaleProvider initialLocale="zh">
      <WorldMap size={size} characters={characters} selected={new Set(selected)} resultCount={1}
        residentsOf={(id) => (id === 'shushan' ? [{ name: '白薇', href: '/v57/characters/白薇', onOpen: calls.onOpen, onIntent: vi.fn() }] : [])}
        onReady={calls.onReady} onSizeChange={calls.onSizeChange} onSelect={calls.onSelect} />
    </LocaleProvider>,
  );
  return { ...calls, map: within(screen.getByRole('group', { name: t('mapHelp') })) };
}

describe('WorldMap', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    // jsdom has no graphics; the map then leaves its names and marks to the page.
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

  it.each(['mini', 'full'] as const)('offers map details only in full screen (size %s)', (size) => {
    setup({ size });
    const button = screen.queryByRole('button', { name: t('details') });
    if (size === 'full') expect(button).toBeInTheDocument();
    else expect(button).not.toBeInTheDocument();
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
    /** Opens the map on a full screen, in its own styles. `point` says where some ground shows on it, as two of the marks tell. */
    async function open(selected: string[] = []) {
      const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure(this: Element) {
        return this.getAttribute('role') === 'group' ? new DOMRect(0, 0, 1600, 1000) : new DOMRect();
      });
      const dress = document.createElement('style');
      dress.textContent = STYLES;
      onTestFinished(() => {
        box.mockRestore();
        dress.remove();
      });
      // jsdom has no transitions either, and nothing to capture a pointer with.
      Element.prototype.getAnimations = () => [];
      Element.prototype.setPointerCapture = () => {};
      const { map, onSelect } = setup({ size: 'full', selected });
      const marks = ['昆仑道门', '蜀山剑门'].map((name) => map.getByRole('button', { name }));
      // Every role that is asked for afterwards would take the styles into account, which is slow.
      document.head.append(dress);
      const places = () => marks.map(({ style }) => /translate\((.+)px, (.+)px\)/.exec(style.transform)?.slice(1).map(Number) ?? []);
      await waitFor(() => { expect(places()[0]).toHaveLength(2); });
      const [[x, y], [beside]] = places();
      const scale = (beside - x) / 300;
      const stage = screen.getByRole('group', { name: t('mapHelp') });
      const point = (east: number, north: number) => ({ clientX: x + (east + 1000) * scale, clientY: y - (north + 283) * scale });
      /** Presses the mouse on a spot, moves it over others and lets go where it is by then. */
      const press = (...spots: readonly (readonly [east: number, north: number])[]) => {
        const [first, ...others] = spots.map((spot) => point(...spot));
        fireEvent.pointerDown(stage, first);
        for (const each of others) fireEvent.pointerMove(stage, { ...each, buttons: 1 });
        const last = others.at(-1) ?? first;
        fireEvent.pointerUp(stage, last);
        fireEvent.click(stage, { ...last, detail: 1 });
      };
      return { stage, point, click: (east: number, north: number) => { press([east, north]); }, press, onSelect, nameOf: (name: string) => map.getByText(name) };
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

    it('lets go of the chosen place when its mark is clicked', async () => {
      const { click, onSelect } = await open(['kunlun']);
      click(-1000, -283);
      expect(onSelect).toHaveBeenLastCalledWith(null);
    });

    it('takes a press that has moved the map for no click, wherever it ends', async () => {
      const { press, click, onSelect } = await open();
      press([-940, -260], [-700, -260], [-940, -260]);
      expect(onSelect).not.toHaveBeenCalled();
      click(-940, -260);
      expect(onSelect).toHaveBeenCalledWith('kunlun');
    });

    it('names a crowded place while the reader points at its picture', async () => {
      const { stage, point, nameOf } = await open();
      await waitFor(() => { expect(nameOf('太阳神宫')).not.toBeVisible(); });
      fireEvent.pointerMove(stage, point(-60, -2095));
      await waitFor(() => { expect(nameOf('太阳神宫')).toBeVisible(); });
      fireEvent.pointerOut(stage, { relatedTarget: document.body });
      await waitFor(() => { expect(nameOf('太阳神宫')).not.toBeVisible(); });
    });

    it.each([['place', '五色孔雀族', [2717, -728]], ['land', '西漠佛国', [-3000, 600]]] as const)('names a %s without characters only while the reader points at it', async (_, name, [east, north]) => {
      const { stage, point, click, onSelect, nameOf } = await open();
      await waitFor(() => { expect(nameOf(name)).not.toBeVisible(); });
      fireEvent.pointerMove(stage, point(east, north));
      await waitFor(() => { expect(nameOf(name)).toBeVisible(); });
      fireEvent.pointerOut(stage, { relatedTarget: document.body });
      await waitFor(() => { expect(nameOf(name)).not.toBeVisible(); });
      // A finger points at nothing, so a tap tells the name.
      click(east, north);
      await waitFor(() => { expect(nameOf(name)).toBeVisible(); });
      click(-7000, 6000);
      await waitFor(() => { expect(nameOf(name)).not.toBeVisible(); });
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('lets go of a place that the map moves away from under a resting mouse', async () => {
      const { stage, point, nameOf } = await open();
      fireEvent.pointerMove(stage, point(-60, -2095));
      await waitFor(() => { expect(nameOf('太阳神宫')).toBeVisible(); });
      fireEvent.keyDown(stage, { key: 'ArrowRight' });
      await waitFor(() => { expect(nameOf('太阳神宫')).not.toBeVisible(); });
    });

    it('shows a hand on the mark of the chosen place, but not on its picture', async () => {
      const { stage, point } = await open(['kunlun']);
      fireEvent.pointerMove(stage, point(-1000, -283));
      await waitFor(() => { expect(stage).toHaveStyle({ cursor: 'pointer' }); });
      fireEvent.pointerMove(stage, point(-940, -260));
      await waitFor(() => { expect(stage).not.toHaveStyle({ cursor: 'pointer' }); });
    });

    it('shows a hand where a click chooses', async () => {
      const { stage, point } = await open();
      fireEvent.pointerMove(stage, point(-940, -260));
      await waitFor(() => { expect(stage).toHaveStyle({ cursor: 'pointer' }); });
      fireEvent.pointerMove(stage, point(5600, -60));
      await waitFor(() => { expect(stage).not.toHaveStyle({ cursor: 'pointer' }); });
    });
  });

  describe('at full screen', () => {
    const tale = () => within(screen.getByRole('article', { name: '蜀山剑门' }));

    it('tells where the chosen place lies and who lives there', () => {
      const { onOpen } = setup({ size: 'full', selected: ['shushan'] });
      expect(tale().getByRole('heading', { name: '蜀山剑门' })).toHaveTextContent(/^蜀山剑门$/);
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
