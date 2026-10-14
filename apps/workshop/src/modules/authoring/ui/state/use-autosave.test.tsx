/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DraftEditorProvider,
  useDraftSection,
  type DraftSectionController,
} from './draft-editor-provider';
import { AutosaveStatus } from '../editor/AutosaveStatus';
import { useAutosave, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from './use-autosave';

function AutosaveProbe({ onSave }: Readonly<{
  onSave: (value: string, revision: number) => Promise<Readonly<{
    changed: boolean;
    revision: number;
  }>>;
}>) {
  const controller = useDraftSection('readme', {
    revision: 1,
    value: 'initial',
  }, {
    load: async () => ({ revision: 1, value: 'initial' }),
    save: onSave,
  });
  useAutosave(controller);

  return (
    <>
      <button type="button" onClick={() => controller.update('first')}>输入第一版</button>
      <button type="button" onClick={() => controller.update('latest')}>输入最终版</button>
    </>
  );
}

function DirtyOriginProbe({
  dirtyOrigin,
  flush,
}: Readonly<{
  dirtyOrigin: 'human' | 'agent';
  flush: () => Promise<void>;
}>) {
  const controller: DraftSectionController<string> = {
    snapshot: {
      value: 'changed',
      generation: 1,
      savedGeneration: 0,
      state: 'dirty',
      message: null,
      dirtyOrigin,
    },
    update: () => undefined,
    flush,
    reconcile: async () => ({ revision: 1, value: 'changed' }),
    structural: async () => undefined,
  };
  useAutosave(controller);
  return null;
}

describe('useAutosave', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves only the latest value ten seconds after the final change', async () => {
    vi.useFakeTimers();
    const persisted: string[] = [];
    const save = vi.fn(async (value: string, revision: number) => {
      persisted.push(value);
      return { revision: revision + 1, changed: true };
    });
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <AutosaveProbe onSave={save} />
        <AutosaveStatus compact />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);

    fireEvent.click(screen.getByRole('button', { name: '输入第一版' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: '输入最终版' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });

    expect(persisted).toEqual([]);
    expect(screen.getByRole('button', { name: "Save changes now" })).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(persisted).toEqual(['latest']);
    expect(screen.getByRole('status')).toHaveTextContent("Saved");
  });

  it('does not schedule Agent-origin dirty work', async () => {
    vi.useFakeTimers();
    const flush = vi.fn(async () => undefined);
    const { rerender } = render(
      <DirtyOriginProbe dirtyOrigin="agent" flush={flush} />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    });
    expect(flush).not.toHaveBeenCalled();

    rerender(<DirtyOriginProbe dirtyOrigin="human" flush={flush} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    });
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
