/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { messages as authoringMessages } from '../messages';
import { getEditorSectionGroups } from '../routes';
import { DraftEditorProvider, useDraftSection } from '../state';
import { AuthoringIssuesProvider } from './AuthoringIssues';
import { EditorSectionNav } from './EditorSectionNav';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const route = (key: keyof typeof authoringMessages.en) => translate(authoringMessages, 'en', key);
const issues = (count: number) => (count === 1 ? t('authoringissuesdrawer.issuesOne') : t('authoringissuesdrawer.issues', { value1: String(count) }));
const unsaved = () => t('editorsectionnav.unsavedChanges');

vi.mock('next/navigation', () => ({ usePathname: () => '/workshop/drafts/draft-1/basic' }));

const draftId = 'draft-1';
/** Review feedback on one entry and one image: issues the editor shows without a validation run. */
const editor = {
  draft: { draftId },
  validation: null,
  rejection: {
    feedback: [
      {
        feedbackId: 'feedback-entry',
        message: 'Entry needs work',
        code: 'review_entry',
        locator: { area: 'entries', target: { kind: 'entry', entryId: 'entry-1' }, pointer: '/content' },
      },
      {
        feedbackId: 'feedback-asset',
        message: 'Image needs work',
        code: 'review_asset',
        locator: { area: 'assets', target: { kind: 'asset', assetId: 'asset-1' } },
      },
    ],
  },
} as unknown as WorkshopAuthoringEditorReadModelV1;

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
    <DraftEditorProvider draftId={draftId} revision={1}>
      <AuthoringIssuesProvider editor={editor}>
        <EditorSectionNav draftId={draftId} groups={singleCharacter ? getEditorSectionGroups('en', 'single_character') : undefined} />
        <EditCharacter />
      </AuthoringIssuesProvider>
    </DraftEditorProvider>,
  );
}

function destination(label: string) {
  return screen.getByRole('link', { name: (name) => name.startsWith(label) });
}

function editCharacter() {
  fireEvent.click(screen.getByRole('button', { name: 'Modify character content' }));
}

describe('editor navigation status', () => {
  it('counts entry and image issues on the combined character destination', () => {
    renderNavigation(true);

    expect(within(destination(route('route.character'))).getByLabelText(issues(2))).toBeInTheDocument();
  });

  it('marks the combined character destination unsaved once character content changes', () => {
    renderNavigation(true);
    const character = destination(route('route.character'));
    expect(within(character).queryByLabelText(unsaved())).not.toBeInTheDocument();

    editCharacter();

    expect(within(character).getByLabelText(unsaved())).toBeInTheDocument();
  });

  it('keeps full-editor statuses on their individual destinations', () => {
    renderNavigation(false);
    editCharacter();

    const entries = destination(route('route.entries'));
    expect(within(entries).getByLabelText(unsaved())).toBeInTheDocument();
    expect(within(entries).getByLabelText(issues(1))).toBeInTheDocument();
    expect(within(destination(route('route.assets'))).getByLabelText(issues(1))).toBeInTheDocument();
    expect(within(destination(route('route.basic'))).queryByLabelText(unsaved())).not.toBeInTheDocument();
  });
});
