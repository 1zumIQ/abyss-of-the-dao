// @vitest-environment jsdom

import { render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { FilterSheet } from './filter-sheet';

// What a page kept open across a deployment gets for a chunk that no longer exists.
vi.mock('./filter-sheet-surface', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

afterEach(() => { vi.unstubAllGlobals(); });

it('closes the sheet and reports the failure when its drawer cannot load', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);
  const changes: boolean[] = [];
  function Filters() {
    const [open, setOpen] = useState(true);
    return (
      <FilterSheet open={open} onOpenChange={(next) => { changes.push(next); setOpen(next); }} title="Filters" footer={null}>
        choices
      </FilterSheet>
    );
  }

  render(<Filters />);

  await waitFor(() => expect(changes).toEqual([false]));
  expect(reportError).toHaveBeenCalledOnce();
});
