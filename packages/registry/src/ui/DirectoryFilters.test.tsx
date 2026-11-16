/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { DirectoryFilters } from './DirectoryFilters';

function defaultQuery() {
  return {
    type: 'all' as const,
    tag: null,
  };
}

describe('DirectoryFilters', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it('localizes type and topic labels while preserving filter identifiers', () => {
    const setType = vi.fn();
    const setTag = vi.fn();
    act(() => setClientLocale('zh'));
    render(<LocaleProvider>
      <DirectoryFilters query={defaultQuery()} setTag={setTag} setType={setType} />
    </LocaleProvider>);
    expect(screen.getByRole('radio', { name: 'DLC' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'MOD' }));
    fireEvent.click(screen.getByRole('radio', { name: '剧情' }));
    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenCalledWith('story');
  });

  it('groups types and topics as radio sets driven by the owning page state', () => {
    const setType = vi.fn();
    const setTag = vi.fn();
    render(<DirectoryFilters query={{ type: 'dlc', tag: 'story' }} setTag={setTag} setType={setType} />);

    const types = within(screen.getByRole('group', { name: "Content type" }));
    expect(types.getByRole('radio', { name: "DLC" })).toBeChecked();
    const themes = within(screen.getByRole('group', { name: "Themes" }));
    expect(themes.getByRole('radio', { name: "Story" })).toBeChecked();

    fireEvent.click(types.getByRole('radio', { name: "MOD" }));
    fireEvent.click(themes.getByRole('radio', { name: "Character" }));
    fireEvent.click(themes.getByRole('radio', { name: "All themes" }));

    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenNthCalledWith(1, 'character');
    expect(setTag).toHaveBeenNthCalledWith(2, null);
  });

  it('offers a theme clear only while a theme is chosen', () => {
    const setType = vi.fn();
    const setTag = vi.fn();
    const { rerender } = render(<DirectoryFilters query={defaultQuery()} setTag={setTag} setType={setType} />);
    expect(screen.queryByRole('button', { name: "Clear theme filter" })).not.toBeInTheDocument();

    rerender(<DirectoryFilters query={{ type: 'mod', tag: 'character' }} setTag={setTag} setType={setType} />);
    fireEvent.click(screen.getByRole('button', { name: "Clear theme filter" }));

    expect(setTag).toHaveBeenCalledWith(null);
    expect(setType).not.toHaveBeenCalled();
  });
});
