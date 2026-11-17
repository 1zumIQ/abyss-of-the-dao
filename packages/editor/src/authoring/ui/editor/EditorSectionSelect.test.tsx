/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftSection,
} from '../state';
import { AutosaveStatus } from './AutosaveStatus';
import { EditorSectionSelect } from './EditorSectionSelect';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const sectionSelect = () => screen.getByRole('combobox', { name: t('editorsectionselect.switchEditorSection') });

const mockUsePathname = vi.hoisted(
  () => vi.fn(() => '/workshop/drafts/draft-1/basic'),
);
const mockPrefetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
const mockSave = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ prefetch: mockPrefetch, push: mockPush }),
}));

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function EditableSectionProbe() {
  const controller = useDraftSection('basic', {
    revision: 1,
    value: 'initial',
  }, {
    load: async () => ({ revision: 1, value: 'initial' }),
    save: mockSave,
  });
  return (
    <button type="button" onClick={() => controller.update('changed')}>
      {"Modify draft"}</button>
  );
}

function renderSelect() {
  return render(
    <DraftEditorProvider draftId="draft-1" revision={1}>
      <EditorSectionSelect draftId="draft-1" />
      <EditableSectionProbe />
      <AutosaveStatus compact />
    </DraftEditorProvider>,
  );
}

describe('EditorSectionSelect', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    mockPrefetch.mockClear();
    mockPush.mockClear();
    mockSave.mockReset();
    mockSave.mockResolvedValue({ revision: 2, changed: true });
  });

  it('waits for pending edits before switching sections', async () => {
    const pendingSave = deferred<Readonly<{ revision: number; changed: boolean }>>();
    mockSave.mockReturnValueOnce(pendingSave.promise);
    renderSelect();
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    fireEvent.change(sectionSelect(), {
      target: { value: 'readme' },
    });
    await flushPendingUpdates();

    expect(mockSave).toHaveBeenCalledOnce();
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => pendingSave.resolve({ revision: 2, changed: true }));
    await flushPendingUpdates();

    expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
  });

  it('keeps the current section when saving finds a revision conflict', async () => {
    mockSave.mockRejectedValueOnce(new DraftRevisionConflictError());
    renderSelect();
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    fireEvent.change(sectionSelect(), {
      target: { value: 'readme' },
    });
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: t('autosavestatus.versionConflict') })).toBeVisible();
  });

  it('keeps the current section when saving fails', async () => {
    mockSave.mockRejectedValueOnce(new Error('save unavailable'));
    renderSelect();
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    const select = sectionSelect();
    fireEvent.change(select, { target: { value: 'readme' } });
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalled();
    expect(select).toHaveValue('basic');
    expect(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).toBeVisible();
  });
});
