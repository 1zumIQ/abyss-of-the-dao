// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';

import { FilterSheet } from './filter-sheet';

const chunk = vi.hoisted(() => ({ available: false }));

vi.mock('./filter-sheet-surface', async (importOriginal) => {
  if (!chunk.available) throw new TypeError('Failed to fetch dynamically imported module');
  return importOriginal();
});

afterEach(() => { vi.unstubAllGlobals(); });

it('closes a sheet whose drawer cannot load, says so, and opens it once the drawer can load', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);
  function Filters() {
    const [open, setOpen] = useState(false);
    return (
      <ToastProvider>
        <button type="button" aria-expanded={open} onClick={() => setOpen(true)}>filter</button>
        <FilterSheet open={open} onOpenChange={setOpen} title="Filters" footer={null}>choices</FilterSheet>
      </ToastProvider>
    );
  }
  render(<Filters />);
  const opener = screen.getByRole('button', { name: 'filter' });

  fireEvent.click(opener);
  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());
  await waitFor(() => expect(opener).toHaveAttribute('aria-expanded', 'false'));
  expect((await screen.findAllByText(translate(uiMessages, 'en', 'partUnavailable'))).length).toBeGreaterThan(0);

  chunk.available = true;
  fireEvent.click(opener);
  expect(await screen.findByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
});
