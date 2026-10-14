/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { LanguageSelect } from '@daoyuan/ui/language-select';

import { DirectoryFilters } from './DirectoryFilters';

function defaultQuery() {
  return {
    query: null,
    type: 'all' as const,
    tag: null,
    cursor: null,
    limit: 30,
  };
}

describe('DirectoryFilters', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  it('localizes type and topic labels while preserving filter identifiers', () => {
    const setQuery = vi.fn();
    const setType = vi.fn();
    const setTag = vi.fn();
    render(<LocaleProvider>
      <LanguageSelect />
      <DirectoryFilters query={defaultQuery()} setQuery={setQuery} setTag={setTag} setType={setType} />
    </LocaleProvider>);
    expect(screen.getByRole('radio', { name: 'Community MOD' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Story' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'zh' } });
    fireEvent.click(screen.getByRole('radio', { name: '社区 MOD' }));
    fireEvent.click(screen.getByRole('radio', { name: '剧情' }));
    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenCalledWith('story');
    expect(setQuery).not.toHaveBeenCalled();
  });

  it('selects types and topics through the owning page state', () => {
    const setQuery = vi.fn();
    const setType = vi.fn();
    const setTag = vi.fn();
    render(
      <DirectoryFilters
        query={defaultQuery()}
        setQuery={setQuery}
        setTag={setTag}
        setType={setType}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: "Community MOD" }));
    fireEvent.click(screen.getByRole('radio', { name: "Story" }));

    expect(setType).toHaveBeenCalledWith('mod');
    expect(setTag).toHaveBeenCalledWith('story');
  });

  it('clears both filter keys from the owning page state', () => {
    const setQuery = vi.fn();
    const setType = vi.fn();
    const setTag = vi.fn();
    render(
      <DirectoryFilters
        query={{
          ...defaultQuery(),
          query: "Character card",
          type: 'mod',
          tag: 'character',
        }}
        setQuery={setQuery}
        setTag={setTag}
        setType={setType}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Clear filters" }));

    expect(setQuery).toHaveBeenCalledWith(null);
    expect(setType).toHaveBeenCalledWith('all');
    expect(setTag).toHaveBeenCalledWith(null);
  });
});
