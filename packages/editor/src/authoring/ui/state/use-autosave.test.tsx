/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AutosaveStatus } from '../editor/AutosaveStatus';
import { messages } from '../editor/messages';
import {
  DraftEditorProvider,
  useDraftSection,
  type DraftSectionController,
} from './draft-editor-provider';
import { useAutosave, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from './use-autosave';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

describe('useAutosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('for a section edited by a person', () => {
    /** The section's persisted values, in save order. */
    let persisted: string[];

    async function renderAutosavedSection() {
      persisted = [];
      const view = renderHook(() => {
        const controller = useDraftSection('readme', { revision: 1, value: 'initial' }, {
          load: async () => ({ revision: 1, value: 'initial' }),
          save: async (value: string, revision: number) => {
            persisted.push(value);
            return { revision: revision + 1, changed: true };
          },
        });
        useAutosave(controller);
        return controller;
      }, {
        wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
          <DraftEditorProvider draftId="draft-1" revision={1}>
            {children}
            <AutosaveStatus compact />
          </DraftEditorProvider>
        ),
      });
      await act(async () => undefined);
      act(() => view.result.current.update('first'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      act(() => view.result.current.update('latest'));
      return view;
    }

    it('waits ten seconds after the final change and offers Save now meanwhile', async () => {
      await renderAutosavedSection();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS - 1);
      });

      expect(persisted).toEqual([]);
      expect(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') })).toBeVisible();
    });

    it('saves only the latest value once ten seconds pass', async () => {
      await renderAutosavedSection();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
      });

      expect(persisted).toEqual(['latest']);
      expect(screen.getByRole('status')).toHaveTextContent(t('compactStateCopy.saved'));
    });
  });

  it.each([
    ['does not schedule', 'agent', 0],
    ['schedules', 'human', 1],
  ] as const)('%s %s-origin dirty work', async (_label, dirtyOrigin, flushes) => {
    const flush = vi.fn(async () => undefined);
    const snapshot = {
      value: 'changed',
      generation: 1,
      savedGeneration: 0,
      state: 'dirty' as const,
      message: null,
      dirtyOrigin,
    };
    const controller: DraftSectionController<string> = {
      snapshot,
      readSnapshot: () => snapshot,
      update: () => undefined,
      flush,
      structural: async () => undefined,
    };
    renderHook(() => useAutosave(controller));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    });

    expect(flush).toHaveBeenCalledTimes(flushes);
  });
});
