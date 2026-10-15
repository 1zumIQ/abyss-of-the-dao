/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  DraftEditorProvider,
  useDraftSection,
} from '../state';
import { WorkshopDataError } from '@/modules/client-data';
import { DraftRevisionConflictError } from '../failures';
import { WorkshopAuthoringApiError } from '../api/request';
import { AutosaveStatus } from './AutosaveStatus';

function EditableSections({ saveBasic, saveReadme }: Readonly<{
  saveBasic: (value: string, revision: number) => Promise<{
    revision: number;
    changed: boolean;
  }>;
  saveReadme: (value: string, revision: number) => Promise<{
    revision: number;
    changed: boolean;
  }>;
}>) {
  const basic = useDraftSection('basic', {
    revision: 1,
    value: 'basic-initial',
  }, {
    load: async () => ({ revision: 1, value: 'basic-initial' }),
    save: saveBasic,
  });
  const readme = useDraftSection('readme', {
    revision: 1,
    value: 'readme-initial',
  }, {
    load: async () => ({ revision: 1, value: 'readme-initial' }),
    save: saveReadme,
  });

  return (
    <>
      <button type="button" onClick={() => basic.update('basic-changed')}>{"Modify basic information"}</button>
      <button type="button" onClick={() => readme.update('readme-changed')}>{"Modify README"}</button>
    </>
  );
}

function StructuralSection({ failure }: Readonly<{ failure: 'reload' | 'unclassified' | 'cas' }>) {
  const section = useDraftSection('basic', { revision: 1, value: 'initial' }, {
    load: async () => {
      if (failure === 'unclassified') throw new Error('private read detail');
      throw new WorkshopDataError('http', 'private read detail', 503, 'SERVICE_UNAVAILABLE');
    },
    save: async (_value, revision) => ({ revision, changed: false }),
  });
  return <button type="button" onClick={() => {
    void section.structural(async (revision) => {
      if (failure === 'cas') throw new DraftRevisionConflictError();
      return { revision: revision + 1 };
    }).catch(() => undefined);
  }}>{"Update structure"}</button>;
}

function StaleReadSection({ prefetched, onSave }: Readonly<{ prefetched: boolean; onSave: () => void }>) {
  const section = useDraftSection('basic', {
    revision: prefetched ? 1 : 2,
    value: 'Prefetched content',
  }, {
    load: async () => ({ revision: 1, value: 'Older content' }),
    save: async (_value, revision) => { onSave(); return { revision, changed: false }; },
  });
  return <>
    <input aria-label="Draft text" value={section.snapshot.value} onChange={(event) => section.update(event.currentTarget.value)} />
    <button type="button" onClick={() => { void section.reconcile().catch(() => undefined); }}>Read latest draft</button>
  </>;
}

describe('AutosaveStatus', () => {
  it.each([true, false])('shows Chinese stale-draft guidance and retains content without writing (prefetched=%s)', async (prefetched) => {
    let writes = 0;
    act(() => setClientLocale('zh'));
    try {
      render(<LocaleProvider>
        <DraftEditorProvider draftId="draft-1" revision={2}>
          <StaleReadSection prefetched={prefetched} onSave={() => { writes += 1; }} />
          <AutosaveStatus />
        </DraftEditorProvider>
      </LocaleProvider>);
      const input = screen.getByRole('textbox', { name: 'Draft text' });
      if (!prefetched) {
        fireEvent.change(input, { target: { value: 'Keep my changes' } });
        fireEvent.click(screen.getByRole('button', { name: 'Read latest draft' }));
      }
      fireEvent.click(await screen.findByRole('button', { name: '查看保存失败详情' }));
      const guidance = screen.getByRole('dialog', { name: '需要重新读取草稿' });
      expect(guidance).toHaveTextContent(/内容已过期/);
      expect(guidance).toHaveTextContent(/未保存的更改/);
      expect(input).toHaveValue(prefetched ? 'Prefetched content' : 'Keep my changes');
      expect(writes).toBe(0);
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('updates visible save recovery guidance when the language changes without retrying the save', async () => {
    let attempts = 0;
    render(<LocaleProvider>
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections saveBasic={async () => {
          attempts += 1;
          throw new WorkshopAuthoringApiError(413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private usage');
        }} saveReadme={async (_value, revision) => ({ revision, changed: false })} />
        <AutosaveStatus />
      </DraftEditorProvider>
    </LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Modify basic information' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes now' }));
    fireEvent.click(await screen.findByRole('button', { name: /quota/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/unpublished content/i);
    act(() => setClientLocale('zh'));
    try {
      const guidance = screen.getByRole('dialog', { name: '未发布内容额度不足' });
      expect(guidance).toHaveTextContent(/缩减当前草稿/);
      expect(guidance).toHaveTextContent(/未保存的更改/);
      expect(screen.getByRole('button', { name: '重试保存' })).toBeEnabled();
      expect(attempts).toBe(1);
    } finally {
      act(() => setClientLocale('en'));
    }
    expect(screen.getByRole('dialog', { name: 'Insufficient unpublished content quota' })).toHaveTextContent(/unpublished content/i);
    expect(attempts).toBe(1);
  });

  describe.each([false, true])('blocked status (compact=%s)', (compact) => {
    it.each(['reload', 'unclassified', 'cas'] as const)('uses honest %s guidance and keeps reload confirmation', async (failure) => {
      render(<DraftEditorProvider draftId="draft-1" revision={1}>
        <StructuralSection failure={failure} />
        <AutosaveStatus compact={compact} />
      </DraftEditorProvider>);
      fireEvent.click(screen.getByRole('button', { name: "Update structure" }));
      const label = failure === 'cas' ? "Version conflict" : "Reload required";
      const reload = await screen.findByRole('button', { name: label });
      if (failure !== 'cas') {
        expect(screen.queryByRole('button', { name: "Version conflict" })).not.toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole('button', { name: "View save failure details" }));
      const details = await screen.findByRole('dialog', { name: "Reload the draft" });
      if (failure !== 'cas') expect(details).toHaveTextContent(/Changes applied.*Reload/ui);
      expect(details).not.toHaveTextContent(/save did not complete|action did not complete|outcome is unconfirmed/ui);
      expect(screen.queryByRole('button', { name: "Save again" })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: "Continue editing" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: "Return to draft" }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      fireEvent.click(reload);
      const confirmation = await screen.findByRole('dialog', { name: "Reload the draft" });
      expect(confirmation).toHaveTextContent(/unsaved changes/ui);
      if (failure !== 'cas') expect(confirmation).not.toHaveTextContent(/elsewhere/ui);
      expect(screen.getByRole('button', { name: "Reload" })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: label })).toBeEnabled();
    });
  });

  it('opens quota recovery guidance instead of immediately retrying the same save', async () => {
    let attempts = 0;
    render(<DraftEditorProvider draftId="draft-1" revision={1}>
      <EditableSections saveBasic={async () => {
        attempts += 1;
        throw new WorkshopAuthoringApiError(413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private usage', '01890d57-02d8-7cc1-98a1-123456789aff');
      }} saveReadme={async (_value, revision) => ({ revision, changed: false })} />
      <AutosaveStatus compact />
    </DraftEditorProvider>);
    fireEvent.click(screen.getByRole('button', { name: "Modify basic information" }));
    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));
    fireEvent.click(await screen.findByRole('button', { name: /quota/i }));
    expect(await screen.findByRole('dialog')).toHaveTextContent("unpublished content quota");
    expect(screen.getByRole('dialog')).toHaveTextContent(/Shorten|delete/i);
    expect(screen.getByRole('dialog')).toHaveTextContent(/unsaved/i);
    expect(screen.getByRole('dialog')).toHaveTextContent('01890d57-02d8-7cc1-98a1-123456789aff');
    expect(screen.queryByText('private usage')).not.toBeInTheDocument();
    expect(attempts).toBe(1);
  });

  it('uses the dirty status itself to save every pending section immediately', async () => {
    let savedBasic = 'basic-initial';
    let savedReadme = 'readme-initial';
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections
          saveBasic={async (value, revision) => {
            savedBasic = value;
            return { revision: revision + 1, changed: true };
          }}
          saveReadme={async (value, revision) => {
            savedReadme = value;
            return { revision: revision + 1, changed: true };
          }}
        />
        <AutosaveStatus compact />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Modify basic information" }));
    fireEvent.click(screen.getByRole('button', { name: "Modify README" }));
    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent("Saved");
    });
    expect(savedBasic).toBe('basic-changed');
    expect(savedReadme).toBe('readme-changed');
  });

  it('keeps pending values and retries every failed section from the same status', async () => {
    let basicAttempts = 0;
    let readmeAttempts = 0;
    let savedBasic = 'basic-initial';
    let savedReadme = 'readme-initial';
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections
          saveBasic={async (value, revision) => {
            basicAttempts += 1;
            if (basicAttempts === 1) throw new Error('basic save failed');
            savedBasic = value;
            return { revision: revision + 1, changed: true };
          }}
          saveReadme={async (value, revision) => {
            readmeAttempts += 1;
            if (readmeAttempts === 1) throw new Error('readme save failed');
            savedReadme = value;
            return { revision: revision + 1, changed: true };
          }}
        />
        <AutosaveStatus compact />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Modify basic information" }));
    fireEvent.click(screen.getByRole('button', { name: "Modify README" }));
    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));

    await waitFor(() => {
      expect(basicAttempts).toBe(1);
      expect(readmeAttempts).toBe(1);
    });
    await flushPendingUpdates();
    const retry = screen.getByRole('button', { name: "Save failed; click to retry" });
    expect(savedBasic).toBe('basic-initial');
    expect(savedReadme).toBe('readme-initial');

    fireEvent.click(retry);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent("Saved");
    });
    expect(savedBasic).toBe('basic-changed');
    expect(savedReadme).toBe('readme-changed');
  });
});
