/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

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
      <button type="button" onClick={() => basic.update('basic-changed')}>修改基本信息</button>
      <button type="button" onClick={() => readme.update('readme-changed')}>修改 README</button>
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
  }}>更新结构</button>;
}

describe('AutosaveStatus', () => {
  describe.each([false, true])('blocked status (compact=%s)', (compact) => {
    it.each(['reload', 'unclassified', 'cas'] as const)('uses honest %s guidance and keeps reload confirmation', async (failure) => {
      render(<DraftEditorProvider draftId="draft-1" revision={1}>
        <StructuralSection failure={failure} />
        <AutosaveStatus compact={compact} />
      </DraftEditorProvider>);
      fireEvent.click(screen.getByRole('button', { name: '更新结构' }));
      const label = failure === 'cas' ? '版本冲突' : '需要重新读取';
      const reload = await screen.findByRole('button', { name: label });
      if (failure !== 'cas') {
        expect(screen.queryByRole('button', { name: '版本冲突' })).not.toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole('button', { name: '查看保存失败详情' }));
      const details = await screen.findByRole('dialog', { name: '需要重新读取草稿' });
      if (failure !== 'cas') expect(details).toHaveTextContent(/操作已经完成.*无法刷新/u);
      expect(details).not.toHaveTextContent(/保存未完成|操作未完成|操作结果尚未确认/u);
      expect(screen.queryByRole('button', { name: '重新保存' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '继续编辑' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '返回草稿' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      fireEvent.click(reload);
      const confirmation = await screen.findByRole('dialog', { name: '需要重新读取草稿' });
      expect(confirmation).toHaveTextContent(/未保存的更改会丢失/u);
      if (failure !== 'cas') expect(confirmation).not.toHaveTextContent(/其它|其他地方/u);
      expect(screen.getByRole('button', { name: '重新载入' })).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: '取消' }));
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
