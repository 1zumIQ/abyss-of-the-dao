// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { translate } from '@daoyuan/i18n/core';
import { lazyPart } from '@daoyuan/ui/lazy-part';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';

type PartProps = Readonly<{ open: boolean; onOpenChange(open: boolean): void }>;

const unavailable = translate(uiMessages, 'en', 'partUnavailable');
const reportError = vi.fn();

beforeEach(() => { vi.stubGlobal('reportError', reportError); });
afterEach(() => {
  vi.unstubAllGlobals();
  reportError.mockClear();
});

function Part({ open }: PartProps) {
  return open ? <div role="dialog" /> : null;
}

/** A page whose button opens the part; the first `failures` imports of its chunk fail. */
function renderPage(failures: number) {
  let remaining = failures;
  const LazyPart = lazyPart<PartProps>(async () => {
    remaining -= 1;
    if (remaining >= 0) throw new TypeError('Failed to fetch dynamically imported module');
    return { default: Part };
  });
  function Page() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(true)}>open</button>
        <LazyPart open={open} onOpenChange={setOpen} />
      </>
    );
  }
  render(<ToastProvider><Page /></ToastProvider>);
}

const opener = () => screen.getByRole('button', { name: 'open' });

it('loads again on the open after a failed load', async () => {
  renderPage(1);
  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());

  fireEvent.click(opener());

  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});

it('closes and says so when the part a person opened cannot load', async () => {
  renderPage(2);
  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());

  fireEvent.click(opener());

  expect((await screen.findAllByText(unavailable)).length).toBeGreaterThan(0);
  expect(opener()).toHaveAttribute('aria-expanded', 'false');
  expect(reportError).toHaveBeenCalledTimes(2);
});

it('stays quiet about a failed load nobody asked for', async () => {
  renderPage(1);

  await waitFor(() => expect(reportError).toHaveBeenCalledOnce());
  expect(screen.queryByText(unavailable)).not.toBeInTheDocument();
});
