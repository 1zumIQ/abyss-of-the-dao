/** @vitest-environment jsdom */

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { useSearchShortcut } from './search-shortcut';

function Page() {
  const search = useRef<HTMLInputElement>(null);
  useSearchShortcut(search);
  return <>
    <input ref={search} aria-label="Search" />
    <button type="button">Row</button>
    <textarea aria-label="Note" />
    <div role="dialog" aria-label="Details"><button type="button">Confirm</button></div>
  </>;
}

afterEach(cleanup);

describe('useSearchShortcut', () => {
  it('focuses the search field from the page and keeps the slash out of it', () => {
    render(<Page />);
    const notPrevented = fireEvent.keyDown(screen.getByRole('button', { name: 'Row' }), { key: '/' });
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
    expect(notPrevented).toBe(false);
  });

  it.each([
    ['text is being typed', () => screen.getByRole('textbox', { name: 'Note' }), {}],
    ['a modifier is held', () => screen.getByRole('button', { name: 'Row' }), { ctrlKey: true }],
    ['focus is inside a dialog', () => screen.getByRole('button', { name: 'Confirm' }), {}],
  ])('leaves the key alone when %s', (_case, target, modifiers) => {
    render(<Page />);
    const notPrevented = fireEvent.keyDown(target(), { key: '/', ...modifiers });
    expect(screen.getByRole('textbox', { name: 'Search' })).not.toHaveFocus();
    expect(notPrevented).toBe(true);
  });
});
