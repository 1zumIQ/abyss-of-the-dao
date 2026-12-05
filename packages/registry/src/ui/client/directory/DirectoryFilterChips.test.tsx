/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { DirectoryFilterChips } from './DirectoryFilterChips';

type RegistryMessageKey = keyof typeof registryMessages.en;
const t = (key: RegistryMessageKey, parameters?: MessageParameters, locale: Locale = 'en') =>
  translate(registryMessages, locale, key, parameters);
const tagLabel = (tag: 'story' | 'character', locale: Locale = 'en') =>
  workshopPackageTagLabel(tag, locale);
const removeName = (label: string, locale: Locale = 'en') => t('remove_filter_value', { value1: label }, locale);

function controls(query: { query: string | null; type: 'all' | 'dlc' | 'mod'; tag: 'story' | 'character' | null }) {
  return { query, setQuery: vi.fn(), setType: vi.fn(), setTag: vi.fn() };
}

function renderChips(query: Parameters<typeof controls>[0]) {
  const props = controls(query);
  render(<DirectoryFilterChips {...props} />);
  return { props, chips: within(screen.getByRole('group', { name: t('active_filters') })) };
}

describe('DirectoryFilterChips', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it('renders nothing while no type, theme or search filter is active', () => {
    render(<DirectoryFilterChips {...controls({ query: null, type: 'all', tag: null })} />);

    expect(screen.queryByRole('group', { name: t('active_filters') })).not.toBeInTheDocument();
  });

  it.each([
    ['type', () => t('official_dlc'), 'setType', 'all'],
    ['theme', () => tagLabel('story'), 'setTag', null],
    ['search', () => t('quoted_search_query', { value1: 'sword' }), 'setQuery', null],
  ] as const)('removes the %s filter on its own', (_, label, setter, cleared) => {
    const { props, chips } = renderChips({ query: 'sword', type: 'dlc', tag: 'story' });

    fireEvent.click(chips.getByRole('button', { name: removeName(label()) }));

    expect(props[setter]).toHaveBeenCalledWith(cleared);
    for (const other of (['setType', 'setTag', 'setQuery'] as const).filter((name) => name !== setter)) {
      expect(props[other]).not.toHaveBeenCalled();
    }
  });

  it('clears every filter together', () => {
    const { props, chips } = renderChips({ query: 'sword', type: 'dlc', tag: 'story' });

    fireEvent.click(chips.getByRole('button', { name: t('clear_all_filters') }));

    expect(props.setQuery).toHaveBeenCalledWith(null);
    expect(props.setType).toHaveBeenCalledWith('all');
    expect(props.setTag).toHaveBeenCalledWith(null);
  });

  it.each(['en', 'zh'] as const)('localizes chip labels and their removal names in %s', (locale) => {
    act(() => setClientLocale(locale));
    render(<LocaleProvider><DirectoryFilterChips {...controls({ query: null, type: 'mod', tag: 'character' })} /></LocaleProvider>);

    const chips = within(screen.getByRole('group', { name: t('active_filters', undefined, locale) }));
    expect(chips.getByRole('button', { name: removeName(t('community_mod', undefined, locale), locale) })).toBeInTheDocument();
    expect(chips.getByRole('button', { name: removeName(tagLabel('character', locale), locale) })).toBeInTheDocument();
    expect(chips.getByRole('button', { name: t('clear_all_filters', undefined, locale) })).toBeInTheDocument();
  });
});
