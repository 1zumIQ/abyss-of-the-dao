import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import WorldMap from './index';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'zh', key, parameters);
const visit = (name: string, people = t('characterCount', { p0: 0 })) => t('visit', { p0: name, p1: people });
const filterBy = (name: string) => t('filterBy', { p0: name });

const characters = [
  { name: '白薇', affiliations: ['蜀山剑门'] },
  { name: '玄虚', affiliations: ['昆仑道门'] },
  { name: '玖柒', affiliations: ['云上瑶池'] },
  { name: '万金柝', affiliations: ['万宝楼'] },
  { name: '韩立', affiliations: ['散修'] },
];

function setup(selected: string[] = []) {
  const onSelectedChange = vi.fn<(next: Set<string>) => void>();
  const onDone = vi.fn();
  render(
    <LocaleProvider initialLocale="zh">
      <WorldMap characters={characters} selected={new Set(selected)} onSelectedChange={onSelectedChange} resultCount={2} onDone={onDone} />
    </LocaleProvider>,
  );
  return { onSelectedChange, onDone, map: within(screen.getByRole('group', { name: t('map') })), panel: within(screen.getByRole('complementary')) };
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
    for (const { name } of [...LANDS, ...PLACES]) expect(map.getByRole('button', { name: (label) => label.startsWith(`${name}，`) })).toBeInTheDocument();
  });

  it('opens a place from the map and filters by it', () => {
    const { map, panel, onSelectedChange } = setup();
    fireEvent.click(map.getByRole('button', { name: visit('蜀山剑门', t('oneCharacter')) }));
    expect(panel.getByText('向东七百亿里为神都')).toBeInTheDocument();
    expect(panel.getByText('白薇')).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: (label) => label.startsWith(t('select')) }));
    expect(onSelectedChange).toHaveBeenCalledWith(new Set(['shushan']));
  });

  it('says what the lore leaves open', () => {
    const { map, panel } = setup();
    fireEvent.click(map.getByRole('button', { name: visit('蓬莱仙岛') }));
    expect(panel.getByText(t('openLatitude'))).toBeInTheDocument();
    fireEvent.click(map.getByRole('button', { name: visit('万宝楼', t('oneCharacter')) }));
    expect(panel.getByText(t('noPosition', { p0: '中域腹地' }))).toBeInTheDocument();
    fireEvent.click(map.getByRole('button', { name: visit('钧天仙域') }));
    expect(panel.getByText(t('directionsOnly'))).toBeInTheDocument();
  });

  it('finds a place by a character and filters by it without leaving the list', () => {
    const { panel, onSelectedChange } = setup();
    fireEvent.change(panel.getByRole('searchbox'), { target: { value: '玄虚' } });
    expect(panel.queryByRole('button', { name: filterBy('蜀山剑门') })).not.toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: filterBy('昆仑道门') }));
    expect(onSelectedChange).toHaveBeenCalledWith(new Set(['kunlun']));
    fireEvent.change(panel.getByRole('searchbox'), { target: { value: '无此地' } });
    expect(panel.getByText(t('noMatches'))).toBeInTheDocument();
  });

  it('removes a selected place and clears them all', () => {
    const { panel, onSelectedChange } = setup(['yaochi', 'shushan']);
    fireEvent.click(panel.getByRole('button', { name: t('remove', { p0: '云上瑶池' }) }));
    expect(onSelectedChange).toHaveBeenCalledWith(new Set(['shushan']));
    fireEvent.click(panel.getByRole('button', { name: t('clear') }));
    expect(onSelectedChange).toHaveBeenLastCalledWith(new Set());
  });

  it('selects the characters no lore entry places, and closes on done', () => {
    const { panel, onSelectedChange, onDone } = setup();
    fireEvent.click(panel.getByRole('button', { name: filterBy(t('unrecorded')) }));
    expect(onSelectedChange).toHaveBeenCalledWith(new Set(['unrecorded']));
    fireEvent.click(panel.getByRole('button', { name: t('show', { p0: 2 }) }));
    expect(onDone).toHaveBeenCalledOnce();
  });
});
