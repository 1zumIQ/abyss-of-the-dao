/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { AutosaveStatus } from '../editor/AutosaveStatus';
import { messages } from '../editor/messages';
import {
  DraftEditorProvider,
  useDraftSection,
  type DraftSectionController,
} from './draft-editor-provider';
import { WorkshopAuthoringApiError } from '../failures';
import { useAutosave, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from './use-autosave';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

describe('useAutosave', () => {
  const { advance, Provider } = installEffectTestClock();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('for a section edited by a person', () => {
    /** The section's persisted values, in save order. */
    let persisted: string[];

    async function renderAutosavedSection(failure?: Error) {
      persisted = [];
      const view = renderHook(() => {
        const controller = useDraftSection('readme', { revision: 1, value: 'initial' }, {
          load: async () => ({ revision: 1, value: 'initial' }),
          save: async (value: string, revision: number) => {
            if (failure) throw failure;
            persisted.push(value);
            return { revision: revision + 1, changed: true };
          },
        });
        useAutosave(controller);
        return controller;
      }, {
        wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
          <Provider>
            <DraftEditorProvider draftId="draft-1" revision={1}>
              {children}
              <AutosaveStatus compact />
            </DraftEditorProvider>
          </Provider>
        ),
      });
      await act(async () => undefined);
      act(() => view.result.current.update('first'));
      await advance(5_000);
      act(() => view.result.current.update('latest'));
      return view;
    }

    it('waits ten seconds after the final change and offers Save now meanwhile', async () => {
      await renderAutosavedSection();

      await advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS - 1);

      expect(persisted).toEqual([]);
      expect(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') })).toBeVisible();
    });

    it('saves only the latest value once ten seconds pass', async () => {
      await renderAutosavedSection();

      await advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

      expect(persisted).toEqual(['latest']);
      expect(screen.getByRole('status')).toHaveTextContent(t('compactStateCopy.saved'));
    });

    it('shows a failed autosave with its retry instead of dropping it', async () => {
      // The page's failure reporter; jsdom has none.
      const reported = vi.fn();
      vi.stubGlobal('reportError', reported);
      await renderAutosavedSection(new WorkshopAuthoringApiError(503, 'SERVICE_UNAVAILABLE', 'unavailable'));

      await advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

      expect(await screen.findByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).toBeVisible();
      expect(reported).not.toHaveBeenCalled();
    });
  });

  it('raises a failed autosave the save status does not show', async () => {
    // The page's failure reporter; jsdom has none.
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    const failure = new Error('Draft section is not registered: readme');
    const snapshot = {
      value: 'changed',
      generation: 1,
      savedGeneration: 0,
      state: 'dirty' as const,
      message: null,
      dirtyOrigin: 'human' as const,
    };
    renderHook(() => useAutosave<string>({
      snapshot,
      readSnapshot: () => snapshot,
      update: () => undefined,
      flush: () => Promise.reject(failure),
      structural: async () => undefined,
    }), {
      wrapper: Provider,
    });

    await advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    await vi.waitFor(() => expect(reported).toHaveBeenCalledWith(failure));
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
    renderHook(() => useAutosave(controller), {
      wrapper: Provider,
    });

    await advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(flush).toHaveBeenCalledTimes(flushes);
  });
});
