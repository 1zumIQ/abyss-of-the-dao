/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CHARACTER_EDITOR_SECTION_GROUPS } from '../routes';
import { DraftEditorProvider, useDraftSection } from '../state';
import { EditorSectionNav } from './EditorSectionNav';

vi.mock('next/navigation', () => ({ usePathname: () => '/workshop/drafts/draft-1/basic' }));
vi.mock('./AuthoringIssues', () => ({
  useAuthoringValidation: () => ({ issues: [
    { locator: { area: 'entries', target: { kind: 'entry', entryId: 'entry-1' }, pointer: '/content' } },
    { locator: { area: 'assets', target: { kind: 'asset', assetId: 'asset-1' } } },
  ] }),
}));

const adapter = {
  load: async () => ({ revision: 1, value: 'initial' }),
  save: async () => ({ revision: 2, changed: true }),
};

function EditCharacter() {
  const controller = useDraftSection('entry:entry-1', { revision: 1, value: 'initial' }, adapter);
  return <button type="button" onClick={() => controller.update('changed')}>修改角色内容</button>;
}

function renderNavigation(singleCharacter: boolean) {
  render(
    <DraftEditorProvider draftId="draft-1" revision={1}>
      <EditorSectionNav draftId="draft-1" groups={singleCharacter ? CHARACTER_EDITOR_SECTION_GROUPS : undefined} />
      <EditCharacter />
    </DraftEditorProvider>,
  );
}

describe('editor navigation status', () => {
  it('shows character edits and entry/image issues on the combined character destination', () => {
    renderNavigation(true);
    const destination = screen.getByRole('link', { name: /角色内容/ });
    expect(within(destination).getByLabelText('2 个问题')).toBeInTheDocument();
    expect(within(destination).queryByLabelText('有未保存更改')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '修改角色内容' }));
    expect(within(destination).getByLabelText('有未保存更改')).toBeInTheDocument();
  });

  it('keeps full-editor statuses on their individual destinations', () => {
    renderNavigation(false);
    fireEvent.click(screen.getByRole('button', { name: '修改角色内容' }));
    expect(within(screen.getByRole('link', { name: /内容条目/ })).getByLabelText('有未保存更改')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /内容条目/ })).getByLabelText('1 个问题')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /图片与样式/ })).getByLabelText('1 个问题')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: '基本信息' })).queryByLabelText('有未保存更改')).not.toBeInTheDocument();
  });
});
