/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  DraftEditorProvider,
  useDraftSection,
} from '../state';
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
});
