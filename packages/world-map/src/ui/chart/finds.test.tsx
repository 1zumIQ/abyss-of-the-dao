import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { EncounterId } from '../art/encounters';
import type { WorldMapProps } from '../index';
import { messages as mapMessages } from '../messages';
import { overlaysOf } from '../stage/overlays';
import type { createScene, Scene } from '../stage/scene';
import { descriptions, messages } from './messages';

/** The map on its own thread. It tells the page what is found, and hears where the reader wants to go. */
const map = vi.hoisted(() => ({ find: (_id: EncounterId) => {}, show: (_is: boolean) => {}, tellStay: (_stay: 'free' | 'entering' | 'held') => {}, sought: [] as string[], covered: false }));
vi.mock('../stage/scene', () => ({
  createScene: ((stage, { onFind, onShowing, onStay }) => {
    [map.find, map.show, map.tellStay] = [onFind, onShowing, onStay];
    const quiet = () => {};
    return {
      inspect: quiet, heed: quiet, visit: quiet, release: quiet, ascend: quiet, zoom: quiet, approach: quiet, hover: quiet, point: quiet, press: quiet, say: quiet, close: quiet, touch: quiet, beckon: quiet,
      seek: (id) => { map.sought.push(id); },
      arrange: () => { map.covered = overlaysOf(stage).chart; },
    } satisfies Scene;
  }) satisfies typeof createScene,
}));

/** What the browser keeps under this name was written by a release, so neither the name nor the shape may change by accident. */
const KEY = 'daoyuan_world_map_encounters';
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
const keep = (found: readonly string[], read = found.length, names = false) => { localStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, data: { found, read, names } })); };

const clock = installEffectTestClock();

/** Opens the map on a page that has just loaded. */
async function open({ size = 'full', locale = 'en' }: { size?: WorldMapProps['size']; locale?: Locale } = {}) {
  vi.resetModules();
  const [{ default: WorldMap }, { LocaleProvider: Locales }] = await Promise.all([import('../index'), import('@daoyuan/i18n/react')]) as [typeof import('../index'), { LocaleProvider: typeof LocaleProvider }];
  const { EffectRunnerProvider } = await import('@daoyuan/effect-kit/react');
  const onPageKey = vi.fn<(key: string) => void>();
  const page = (now: WorldMapProps['size']) => (
    <EffectRunnerProvider runner={clock.runner()}>
      <Locales initialLocale={locale}>
        <section aria-label="page" onKeyDown={({ key }) => { onPageKey(key); }}>
          <WorldMap size={now} characters={[]} selected={new Set()} resultCount={0} residentsOf={() => []} onReady={() => {}} onSizeChange={() => {}} onSelect={() => {}} />
        </section>
      </Locales>
    </EffectRunnerProvider>
  );
  const { rerender, unmount } = render(page(size));
  const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
  return {
    t, onPageKey, unmount, resize: (next: WorldMapProps['size']) => { rerender(page(next)); },
    nameOf: (id: EncounterId) => descriptions[id][locale].name,
    find: (...ids: readonly EncounterId[]) => { act(() => { for (const id of ids) map.find(id); }); },
    slip: () => within(screen.getByRole('status')).queryByRole('button'),
    chartButton: () => screen.queryByRole('button', { name: t('encounters') }),
    chart: () => within(screen.getByRole('dialog', { name: t('encounters') })),
    openChart: () => { fireEvent.click(screen.getByRole('button', { name: t('encounters') })); },
  };
}

beforeEach(() => {
  localStorage.clear();
  [map.sought, map.covered] = [[], false];
  // A screen on which things move.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the slip', () => {
  it('tells of a find with its name, place and number, and is gone after a while', async () => {
    keep(['kun']);
    const { find, slip, nameOf, t } = await open();
    expect(slip()).toBeNull();
    find('moons');
    expect(slip()).toHaveTextContent(nameOf('moons'));
    expect(slip()).toHaveTextContent(t('nth', { p0: 2, p1: 45 }));
    await clock.advance(6000);
    await clock.advance(1000);
    expect(slip()).toBeNull();
  });

  it('tells of one find after the other', async () => {
    const { find, slip, nameOf } = await open();
    find('moons', 'dragon');
    expect(slip()).toHaveTextContent(nameOf('moons'));
    await clock.advance(6000);
    await clock.advance(1000);
    expect(slip()).toHaveTextContent(nameOf('dragon'));
  });

  it('waits for whoever is reading it', async () => {
    const { find, slip } = await open();
    find('moons');
    fireEvent.pointerEnter(slip()!);
    await clock.advance(60_000);
    expect(slip()).toBeInTheDocument();
    fireEvent.pointerLeave(slip()!);
    await clock.advance(6000);
    await clock.advance(1000);
    expect(slip()).toBeNull();
  });

  it('says nothing of what was found before, on this page or an earlier one', async () => {
    keep(['kun']);
    const { find, slip } = await open();
    find('kun');
    expect(slip()).toBeNull();
    expect(stored()).toEqual({ schemaVersion: 1, data: { found: ['kun'], read: 1, names: false } });
  });

  it('makes way for a scene that takes the camera, and the next waits until that is over', async () => {
    const { find, slip, nameOf } = await open();
    find('moons', 'dragon');
    act(() => { map.show(true); });
    await clock.advance(1000);
    expect(slip()).toBeNull();
    find('kun');
    await clock.advance(20_000);
    expect(slip()).toBeNull();
    act(() => { map.show(false); });
    expect(slip()).toHaveTextContent(nameOf('dragon'));
  });

  it('waits on the minimap, though the find is kept at once', async () => {
    const { find, slip, resize, nameOf } = await open({ size: 'mini' });
    find('dragon');
    expect(slip).toThrow();
    expect(stored()).toMatchObject({ data: { found: ['dragon'] } });
    resize('full');
    expect(slip()).toHaveTextContent(nameOf('dragon'));
  });

  it('is not told again after the map was small for a while', async () => {
    const { find, slip, resize, nameOf } = await open();
    find('moons', 'dragon');
    await clock.advance(5000);
    resize('mini');
    await clock.advance(60_000);
    resize('full');
    expect(slip()).toHaveTextContent(nameOf('dragon'));
  });

  it('opens the chart at its star', async () => {
    const { find, slip, chart, nameOf } = await open();
    find('moons');
    fireEvent.click(slip()!);
    await clock.advance(1000);
    expect(chart().getByRole('heading', { name: nameOf('moons') })).toBeInTheDocument();
    expect(slip()).toBeNull();
  });
});

describe('the star chart', () => {
  it('has no way in on the minimap', async () => {
    const { chartButton, resize } = await open({ size: 'mini' });
    expect(chartButton()).toBeNull();
    resize('full');
    expect(chartButton()).toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('counts finds and shows the selected encounter’s summary and hint (%s)', async (locale) => {
    keep(['kun', 'moons']);
    const { openChart, chart, nameOf } = await open({ locale });
    openChart();
    expect(chart().getByText(locale === 'en' ? '2' : '二')).toBeInTheDocument();
    fireEvent.click(chart().getAllByRole('button', { name: nameOf('kun') })[0]);
    expect(chart().getByRole('heading', { name: nameOf('kun') })).toBeInTheDocument();
    expect(chart().getByText(descriptions.kun[locale].summary)).toBeInTheDocument();
    expect(chart().getByText(descriptions.kun[locale].hint)).toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('shows the hint before discovery but hides the summary and exact place (%s)', async (locale) => {
    const { openChart, chart, nameOf, t } = await open({ locale });
    openChart();
    fireEvent.click(chart().getAllByRole('button', { name: t('unmetStar', { p0: nameOf('moons') }) })[0]);
    expect(chart().getByText(t('unmet'))).toBeInTheDocument();
    expect(chart().queryByText(descriptions.moons[locale].summary)).not.toBeInTheDocument();
    expect(chart().getByText(descriptions.moons[locale].hint)).toBeInTheDocument();
    expect(chart().queryByText(descriptions.moons[locale].place)).not.toBeInTheDocument();
    expect(chart().queryByRole('button', { name: t('go') })).not.toBeInTheDocument();
  });

  it('takes the reader to what they have found', async () => {
    keep(['kun']);
    const { openChart, chart, nameOf, t } = await open();
    openChart();
    fireEvent.click(chart().getAllByRole('button', { name: nameOf('kun') })[0]);
    fireEvent.click(chart().getByRole('button', { name: t('go') }));
    await clock.advance(1000);
    expect(map.sought).toEqual(['kun']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lets go of a star and then closes on Escape, which nothing below it hears, and gives the focus back', async () => {
    const { openChart, chart, chartButton, nameOf, t, onPageKey } = await open();
    act(() => { map.tellStay('held'); });
    openChart();
    const star = chart().getAllByRole('button', { name: t('unmetStar', { p0: nameOf('moons') }) })[0];
    fireEvent.click(star);
    fireEvent.keyDown(star, { key: 'Escape' });
    expect(chart().getByRole('heading', { name: t('encounters') })).toBeInTheDocument();
    fireEvent.keyDown(star, { key: 'Escape' });
    await clock.advance(1000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(chartButton()).toHaveFocus();
    expect(onPageKey).not.toHaveBeenCalled();
  });

  it('hears Escape after what had the focus is gone', async () => {
    keep(['kun']);
    const { openChart, chart, nameOf, t } = await open();
    openChart();
    fireEvent.click(chart().getAllByRole('button', { name: nameOf('kun') })[0]);
    chart().getByRole('button', { name: t('go') }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await clock.advance(1000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('makes way for a login', async () => {
    const { openChart } = await open();
    openChart();
    act(() => { map.tellStay('entering'); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the map out of reach while it is open', async () => {
    const { openChart, chart, t } = await open();
    openChart();
    expect(screen.getByRole('group', { name: translate(mapMessages, 'en', 'mapHelp'), hidden: true })).toHaveAttribute('inert');
    fireEvent.click(chart().getByRole('button', { name: t('close') }));
    await clock.advance(1000);
    expect(screen.getByRole('group', { name: translate(mapMessages, 'en', 'mapHelp') })).not.toHaveAttribute('inert');
  });

  it('tells the map that it is covered, for as long as that is so', async () => {
    const { openChart, chart, t } = await open();
    openChart();
    expect(map.covered).toBe(true);
    fireEvent.click(chart().getByRole('button', { name: t('close') }));
    await clock.advance(1000);
    expect(map.covered).toBe(false);
  });

  it('lights a star that is found meanwhile, without a slip', async () => {
    const { openChart, chart, find, slip, nameOf } = await open();
    openChart();
    find('ghosts');
    expect(chart().getAllByRole('button', { name: nameOf('ghosts') })[0]).toBeInTheDocument();
    expect(slip()).toBeNull();
  });

  it('is remembered with the choice of names, for the next visit', async () => {
    const first = await open();
    first.find('kun');
    first.openChart();
    fireEvent.click(first.chart().getByRole('switch', { name: first.t('names') }));
    fireEvent.click(first.chart().getByRole('button', { name: first.t('close') }));
    await clock.advance(1000);
    expect(stored()).toEqual({ schemaVersion: 1, data: { found: ['kun'], read: 1, names: true } });
    first.unmount();
    const next = await open();
    next.openChart();
    expect(next.chart().getByRole('switch', { name: next.t('names') })).toBeChecked();
    expect(next.chart().getAllByRole('button', { name: next.nameOf('kun') })[0]).toBeInTheDocument();
  });
});

describe('what the browser keeps', () => {
  it('takes in what another tab has found, and an encounter that only another release knows', async () => {
    keep(['kun']);
    const { find } = await open();
    keep(['kun', 'phoenix', 'web'], 1);
    find('moons');
    expect(stored()).toEqual({ schemaVersion: 1, data: { found: ['kun', 'phoenix', 'web', 'moons'], read: 1, names: false } });
  });

  it('keeps to what it knew when a later release writes in another tab', async () => {
    keep(['kun', 'web']);
    const { find, slip, openChart, chart } = await open();
    const later = '{"schemaVersion":2,"data":{"stars":[]}}';
    localStorage.setItem(KEY, later);
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: KEY })); });
    find('kun');
    expect(slip()).toBeNull();
    openChart();
    expect(chart().getByText('2')).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe(later);
  });

  it.each([['broken', '{'], ['from a later release', '{"schemaVersion":2,"data":{"stars":[]}}'], ['of another shape', '{"schemaVersion":1,"data":{"found":"kun"}}']])('stays as it is where it is %s, and the page goes on by itself', async (_, bytes) => {
    localStorage.setItem(KEY, bytes);
    const { find, slip, openChart, chart, nameOf } = await open();
    find('kun');
    expect(slip()).toHaveTextContent(nameOf('kun'));
    openChart();
    expect(chart().getAllByRole('button', { name: nameOf('kun') })[0]).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe(bytes);
  });

  it('is not needed where the browser refuses its storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('', 'SecurityError'); });
    const { find, slip, nameOf } = await open();
    find('kun', 'kun');
    expect(slip()).toHaveTextContent(nameOf('kun'));
    vi.restoreAllMocks();
  });
});
