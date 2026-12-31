/** @vitest-environment jsdom */

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LazyMarkdownEditorHandle } from './LazyMarkdownEditor';

const text = 'Line one\nLine two';
/** Lets the editor's chunk arrive, or fail with an error. */
let deliver!: (error?: Error) => void;

function holdEditorChunk() {
  const arrived = new Promise<void>((resolve, reject) => {
    deliver = (error) => { if (error) reject(error); else resolve(); };
  });
  vi.doMock('@daoyuan/ui/text-code-editor/markdown', async (importOriginal) => {
    await arrived;
    return importOriginal();
  });
}

beforeEach(() => {
  // Each test starts as a page that has not loaded the editor.
  vi.resetModules();
  holdEditorChunk();
});
afterEach(() => { vi.doUnmock('@daoyuan/ui/text-code-editor/markdown'); });

async function renderEditor() {
  const { LazyMarkdownEditor } = await import('./LazyMarkdownEditor');
  const ref = createRef<LazyMarkdownEditorHandle>();
  const { container } = render(
    <>
      <span id="content-label">Content</span>
      <LazyMarkdownEditor ref={ref} id="entry-content" aria-labelledby="content-label" value={text} onChange={() => {}} />
      <button type="button">Next field</button>
    </>,
  );
  return { ref, content: () => screen.getByRole('textbox', { name: 'Content' }), editor: () => container.querySelector('.cm-content') };
}

describe('the Markdown editor before its code arrives', () => {
  it('shows the text read-only under the same ID and name', async () => {
    const { content, editor } = await renderEditor();
    expect(content()).toHaveValue(text);
    expect(content()).toHaveAttribute('readonly');
    expect(content()).toHaveAttribute('id', 'entry-content');

    await act(async () => { deliver(); });
    await waitFor(() => expect(editor()).toBe(content()));
    expect(content()).toHaveAttribute('id', 'entry-content');
    expect(content()).toHaveTextContent('Line oneLine two');
  });

  it('moves the cursor to the place asked for while it loaded', async () => {
    const { ref, content, editor } = await renderEditor();
    act(() => { ref.current!.focus({ line: 2, column: 6 }); });
    expect(content()).toHaveFocus();

    await act(async () => { deliver(); });
    await waitFor(() => expect(editor()).toHaveFocus());
    const selection = document.getSelection()!;
    expect(selection.anchorNode?.textContent).toBe('Line two');
    expect(selection.anchorOffset).toBe(5);
  });

  it('does not take focus back from a field the author moved on to', async () => {
    const user = userEvent.setup();
    const { content, editor } = await renderEditor();
    await user.click(content());
    await user.tab();

    await act(async () => { deliver(); });
    await waitFor(() => expect(editor()).toBeInTheDocument());
    await act(() => new Promise((resolve) => { requestAnimationFrame(() => resolve(undefined)); }));
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
  });

  it('keeps the text and offers another try when the code does not arrive', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { content, editor } = await renderEditor();
    await act(async () => { deliver(new TypeError('Failed to fetch')); });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(content()).toHaveValue(text);
    expect(reported).toHaveBeenCalledOnce();
    reported.mockRestore();

    holdEditorChunk();
    deliver();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(editor()).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
