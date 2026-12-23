// @vitest-environment jsdom

import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
import { act, render, screen, within } from '@testing-library/react';
import { use, useState } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Beyond a progressive chunk, where React would send a boundary's content hidden.
const paragraphs = Array.from({ length: 400 }, (_, index) => `Paragraph ${index} of the stored page.`);

function StoredPage() {
  return (
    <NavigationSuspense fallback={<p role="status">Loading</p>}>
      <main>{paragraphs.map((text) => <p key={text}>{text}</p>)}</main>
    </NavigationSuspense>
  );
}

describe('NavigationSuspense', () => {
  it('puts a long page itself in the document, and hydration keeps it', async () => {
    const container = document.createElement('div');
    container.innerHTML = renderToString(<StoredPage />);
    const page = container.firstElementChild!;
    expect(page).toBe(within(container).getByRole('main'));
    expect(within(container).queryByRole('status')).toBeNull();

    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    try {
      await act(() => { root = hydrateRoot(container, <StoredPage />, { onRecoverableError }); });
      expect(within(container).getByRole('main')).toBe(page);
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      await act(() => root?.unmount());
    }
  });

  it('shows the fallback while a page opened by a client navigation loads', async () => {
    let arrive = (_text: string) => {};
    const text = new Promise<string>((resolve) => { arrive = resolve; });
    function Page() { return <main>{use(text)}</main>; }
    function App() {
      const [open, setOpen] = useState(false);
      return open
        ? <NavigationSuspense fallback={<p role="status">Loading</p>}><Page /></NavigationSuspense>
        : <button onClick={() => setOpen(true)}>Open</button>;
    }
    render(<App />);

    await act(async () => { screen.getByRole('button', { name: 'Open' }).click(); });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');

    await act(async () => { arrive('Lin Ruoyou'); });
    expect(screen.getByRole('main')).toHaveTextContent('Lin Ruoyou');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
