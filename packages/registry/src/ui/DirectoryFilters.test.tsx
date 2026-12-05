/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { registryMessages } from '@daoyuan/registry/messages';

import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';

import { DirectoryFilters } from './DirectoryFilters';

const t = (key: keyof typeof registryMessages.en, locale: Locale = 'en') => translate(registryMessages, locale, key);
/** Theme labels come from the content-presentation catalog, read through its public tag accessor. */
const tag = workshopPackageTagLabel;

type Query = Parameters<typeof DirectoryFilters>[0]['query'];

function renderFilters(query: Query = { type: 'all', tag: null }) {
  const setType = vi.fn();
  const setTag = vi.fn();
  const view = render(<DirectoryFilters query={query} setTag={setTag} setType={setType} />);
  return {
    setTag,
    setType,
    types: within(screen.getByRole('group', { name: t('content_type') })),
    themes: within(screen.getByRole('group', { name: t('theme_tag_filters') })),
    rerender: (next: Query) => view.rerender(<DirectoryFilters query={next} setTag={setTag} setType={setType} />),
  };
}

describe('DirectoryFilters', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it.each(['en', 'zh'] as const)('labels types and themes in %s while reporting their stable ids', (locale) => {
    const setType = vi.fn();
    const setTag = vi.fn();
    act(() => setClientLocale(locale));
    render(<LocaleProvider>
      <DirectoryFilters query={{ type: 'all', tag: null }} setTag={setTag} setType={setType} />
    </LocaleProvider>);

    expect(screen.getByRole('radio', { name: t('official_dlc', locale) })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: t('community_mod', locale) }));
    fireEvent.click(screen.getByRole('radio', { name: tag('story', locale) }));

    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenCalledWith('story');
  });

  it('checks the type and theme the owning page chose', () => {
    const { themes, types } = renderFilters({ type: 'dlc', tag: 'story' });

    expect(types.getByRole('radio', { name: t('official_dlc') })).toBeChecked();
    expect(themes.getByRole('radio', { name: tag('story') })).toBeChecked();
    expect(themes.getByRole('radio', { name: t('all_themes') })).not.toBeChecked();
  });

  it('reports a chosen type to the owning page', () => {
    const { setType, types } = renderFilters({ type: 'dlc', tag: 'story' });

    fireEvent.click(types.getByRole('radio', { name: t('community_mod') }));

    expect(setType).toHaveBeenCalledWith('mod');
  });

  it('reports a chosen theme, and no theme for all themes', () => {
    const { setTag, themes } = renderFilters({ type: 'dlc', tag: 'story' });

    fireEvent.click(themes.getByRole('radio', { name: tag('character') }));
    fireEvent.click(themes.getByRole('radio', { name: t('all_themes') }));

    expect(setTag).toHaveBeenNthCalledWith(1, 'character');
    expect(setTag).toHaveBeenNthCalledWith(2, null);
  });

  it('offers no theme clear while no theme is chosen', () => {
    renderFilters();

    expect(screen.queryByRole('button', { name: t('clear_theme_filter') })).not.toBeInTheDocument();
  });

  it('clears only the theme while one is chosen', () => {
    const { rerender, setTag, setType } = renderFilters();
    rerender({ type: 'mod', tag: 'character' });

    fireEvent.click(screen.getByRole('button', { name: t('clear_theme_filter') }));

    expect(setTag).toHaveBeenCalledWith(null);
    expect(setType).not.toHaveBeenCalled();
  });
});
