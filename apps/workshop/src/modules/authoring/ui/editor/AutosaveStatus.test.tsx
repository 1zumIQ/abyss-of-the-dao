/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  DraftEditorProvider,
  useDraftSection,
} from '../state';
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
      <button type="button" onClick={() => basic.update('basic-changed')}>修改基本信息</button>
      <button type="button" onClick={() => readme.update('readme-changed')}>修改 README</button>
    </>
  );
}

describe('AutosaveStatus', () => {
  it('opens quota recovery guidance instead of immediately retrying the same save', async () => {
    let attempts = 0;
    render(<DraftEditorProvider draftId="draft-1" revision={1}>
      <EditableSections saveBasic={async () => {
        attempts += 1;
        throw new WorkshopAuthoringApiError(413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private usage', '01890d57-02d8-7cc1-98a1-123456789aff');
      }} saveReadme={async (_value, revision) => ({ revision, changed: false })} />
      <AutosaveStatus compact />
    </DraftEditorProvider>);
    fireEvent.click(screen.getByRole('button', { name: '修改基本信息' }));
    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));
    fireEvent.click(await screen.findByRole('button', { name: /额度/u }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('未发布内容额度');
    expect(screen.getByRole('dialog')).toHaveTextContent(/缩减|删除/u);
    expect(screen.getByRole('dialog')).toHaveTextContent('未保存');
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

    fireEvent.click(screen.getByRole('button', { name: '修改基本信息' }));
    fireEvent.click(screen.getByRole('button', { name: '修改 README' }));
    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('已保存');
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

    fireEvent.click(screen.getByRole('button', { name: '修改基本信息' }));
    fireEvent.click(screen.getByRole('button', { name: '修改 README' }));
    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));

    await waitFor(() => {
      expect(basicAttempts).toBe(1);
      expect(readmeAttempts).toBe(1);
    });
    await flushPendingUpdates();
    const retry = screen.getByRole('button', { name: '保存失败，点击重试' });
    expect(savedBasic).toBe('basic-initial');
    expect(savedReadme).toBe('readme-initial');

    fireEvent.click(retry);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('已保存');
    });
    expect(savedBasic).toBe('basic-changed');
    expect(savedReadme).toBe('readme-changed');
  });
});
