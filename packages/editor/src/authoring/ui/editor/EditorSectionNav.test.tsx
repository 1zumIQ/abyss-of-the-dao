/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { getEditorSectionGroups } from '../routes';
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
  return <button type="button" onClick={() => controller.update('changed')}>{"Modify character content"}</button>;
}

function renderNavigation(singleCharacter: boolean) {
  render(
    <DraftEditorProvider draftId="draft-1" revision={1}>
      <EditorSectionNav draftId="draft-1" groups={singleCharacter ? getEditorSectionGroups('en', 'single_character') : undefined} />
      <EditCharacter />
    </DraftEditorProvider>,
  );
}

describe('editor navigation status', () => {
  it('shows character edits and entry/image issues on the combined character destination', () => {
    renderNavigation(true);
    const destination = screen.getByRole('link', { name: /Character content/i });
    expect(within(destination).getByLabelText("2 issues")).toBeInTheDocument();
    expect(within(destination).queryByLabelText("Unsaved changes")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Modify character content" }));
    expect(within(destination).getByLabelText("Unsaved changes")).toBeInTheDocument();
  });

  it('keeps full-editor statuses on their individual destinations', () => {
    renderNavigation(false);
    fireEvent.click(screen.getByRole('button', { name: "Modify character content" }));
    expect(within(screen.getByRole('link', { name: /Content entries/i })).getByLabelText("Unsaved changes")).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Content entries/i })).getByLabelText("1 issues")).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Images and styles/i })).getByLabelText("1 issues")).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: "Basic information" })).queryByLabelText("Unsaved changes")).not.toBeInTheDocument();
  });
});
