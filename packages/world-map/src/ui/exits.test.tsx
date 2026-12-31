import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import WorldMap, { type WorldMapProps } from './index';
import type { Stay } from './life/stay';
import { messages } from './messages';
import type { createScene, Scene } from './stage/scene';

/** The map on its own thread. It tells the page how the reader stands with the login, and hears what the page asks of it. */
const map = vi.hoisted(() => ({ tell: (_stay: Stay) => {}, touched: 0, beckoned: 0 }));
vi.mock('./stage/scene', () => ({
  createScene: ((_stage, { onStay }) => {
    map.tell = onStay;
    const quiet = () => {};
    return {
      inspect: quiet, heed: quiet, visit: quiet, seek: quiet, release: quiet, ascend: quiet, zoom: quiet, approach: quiet, hover: quiet, point: quiet, press: quiet, arrange: quiet, say: quiet, close: quiet,
      touch: () => { map.touched += 1; }, beckon: () => { map.beckoned += 1; },
    } satisfies Scene;
  }) satisfies typeof createScene,
}));

const LOCALES: readonly Locale[] = ['en', 'zh'];
const LOCKED: readonly Stay[] = ['entering', 'held', 'leaving'];

function setup({ locale = 'en', size = 'full' }: { locale?: Locale; size?: WorldMapProps['size'] } = {}) {
  const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
  const [onSizeChange, onPageKey, onSelect] = [vi.fn<WorldMapProps['onSizeChange']>(), vi.fn<(key: string) => void>(), vi.fn<WorldMapProps['onSelect']>()];
  render(
    <LocaleProvider initialLocale={locale}>
      <section aria-label="page" onKeyDown={({ key }) => { onPageKey(key); }}>
        <WorldMap size={size} characters={[{ name: '白薇', affiliations: ['蜀山剑门'] }]} selected={new Set(['shushan'])} resultCount={1} residentsOf={() => []} onReady={() => {}} onSizeChange={onSizeChange} onSelect={onSelect} />
      </section>
    </LocaleProvider>,
  );
  const enter = (...stays: readonly Stay[]) => { for (const stay of stays) act(() => { map.tell(stay); }); };
  const sealed = (key: 'fold' | 'shrink') => t('sealed', { p0: t(key) });
  const stage = () => screen.getByRole('group', { name: t('mapHelp') });
  return { t, enter, sealed, stage, onSizeChange, onPageKey, onSelect };
}
/** What a reader goes through until they stand so. */
const until = (stay: Stay): readonly Stay[] => (['entering', 'held', 'leaving'] as const).slice(0, LOCKED.indexOf(stay) + 1);

describe('the ways out of the map', () => {
  beforeEach(() => {
    [map.touched, map.beckoned] = [0, 0];
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  });

  describe.each(LOCALES)('in %s', (locale) => {
    it.each(LOCKED)('are all shut while the reader is %s, by pointer and by key', (stay) => {
      const { t, enter, sealed, stage, onSizeChange, onPageKey } = setup({ locale });
      enter(...until(stay));
      const exits = [sealed('fold'), sealed('shrink'), t('showOne')].map((name) => screen.getByRole('button', { name, hidden: true }));
      for (const exit of exits) {
        expect(exit).toHaveAttribute('aria-disabled', 'true');
        // A key clicks as well, and says so by counting no clicks.
        fireEvent.click(exit, { detail: 1 });
        fireEvent.click(exit, { detail: 0 });
        fireEvent.keyDown(exit, { key: 'Escape' });
      }
      fireEvent.keyDown(stage(), { key: 'Escape' });
      expect(onSizeChange).not.toHaveBeenCalled();
      expect(onPageKey).not.toHaveBeenCalled();
    });

    it.each(LOCKED)('send a spark only while the rift is reachable, without giving directions in text (%s)', (stay) => {
      const { enter, sealed } = setup({ locale });
      enter(...until(stay));
      fireEvent.click(screen.getByRole('button', { name: sealed('fold'), hidden: true }));
      expect(map.beckoned).toBe(stay === 'held' ? 1 : 0);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
  });

  it.each([['fold', 'folded'], ['shrink', 'mini']] as const)('are open before the first login and after the second: %s', (control, size) => {
    const { t, enter, onSizeChange } = setup();
    fireEvent.click(screen.getByRole('button', { name: t(control) }));
    enter('entering', 'held', 'leaving', 'free');
    const exit = screen.getByRole('button', { name: t(control) });
    expect(exit).not.toHaveAttribute('aria-disabled');
    fireEvent.click(exit);
    expect(onSizeChange.mock.calls).toEqual([[size], [size]]);
  });

  it('leave Escape to the page while the reader is free', () => {
    const { enter, stage, onPageKey } = setup();
    fireEvent.keyDown(stage(), { key: 'Escape' });
    enter('entering', 'free');
    fireEvent.keyDown(stage(), { key: 'Escape' });
    expect(onPageKey.mock.calls).toEqual([['Escape'], ['Escape']]);
  });

  it('keep all other keys for the page', () => {
    const { enter, stage, onPageKey } = setup();
    enter('entering', 'held');
    fireEvent.keyDown(stage(), { key: 'Tab' });
    expect(onPageKey).toHaveBeenCalledWith('Tab');
  });

  it('give a login the whole screen that begins just as the map shrinks', () => {
    const { enter, onSizeChange } = setup({ size: 'mini' });
    enter('entering');
    expect(onSizeChange.mock.calls).toEqual([['full']]);
  });

  it('lead through the rift with a key, after which the stage has the focus', () => {
    const { t, enter, stage } = setup();
    enter('entering', 'held');
    const rift = screen.getByRole('button', { name: t('rift'), hidden: true });
    rift.focus();
    fireEvent.click(rift, { detail: 0 });
    expect(map.touched).toBe(1);
    enter('leaving');
    expect(stage()).toHaveFocus();
  });
});

describe('a place on the map', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); });

  it('takes a choice by key only while no login plays', () => {
    const { enter, onSelect } = setup();
    const press = () => { fireEvent.click(screen.getByRole('button', { name: '蜀山剑门' }), { detail: 0 }); };
    enter('entering');
    press();
    expect(onSelect).not.toHaveBeenCalled();
    enter('held');
    press();
    expect(onSelect.mock.calls).toEqual([[null]]);
  });
});
