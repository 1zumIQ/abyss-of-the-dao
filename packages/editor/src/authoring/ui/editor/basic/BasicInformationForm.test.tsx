/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import type {
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorBasicV1,
  WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { DraftEditorProvider, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { BasicInformationForm } from './BasicInformationForm';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

const api = vi.hoisted(() => ({
  getBasicSection: vi.fn(),
  saveBasicSection: vi.fn(),
}));

vi.mock('../../api/basic', () => ({
  getBasicSection: api.getBasicSection,
  saveBasicSection: api.saveBasicSection,
}));

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const initial = {
  draftId,
  revision: 7,
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A package',
  tags: [],
  updatedAt: '2030-01-01T00:00:00.000Z',
} satisfies WorkshopAuthoringEditorBasicV1;
const initialAssets = {
  draftId,
  revision: 7,
  assets: [],
} satisfies WorkshopAuthoringAssetsReadModelV1;
const editor = {
  draft: { draftId },
  validation: null,
  rejection: null,
} as unknown as WorkshopAuthoringEditorReadModelV1;

const clock = installEffectTestClock();

function renderForm(variant?: 'single_character') {
  render(
    <clock.Provider>
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <AuthoringIssuesProvider editor={editor}>
          <BasicInformationForm editable initial={initial} initialAssets={initialAssets} variant={variant} />
        </AuthoringIssuesProvider>
      </DraftEditorProvider>
    </clock.Provider>,
  );
}

async function waitForAutosave() {
  await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
}

describe('BasicInformationForm', () => {
  beforeEach(() => {
    api.getBasicSection.mockReset();
    api.saveBasicSection.mockReset();
    api.saveBasicSection.mockResolvedValue({ revision: 8, changed: true });
  });

  it('leaves name and tags out of single-character editing', async () => {
    renderForm('single_character');

    expect(screen.queryByRole('textbox', { name: t('basicinformationform.workName') })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('autosaves a single-character summary with the unchanged fields', async () => {
    renderForm('single_character');
    fireEvent.change(screen.getByRole('textbox', { name: t('basicinformationform.shortDescription') }), { target: { value: '角色简介' } });
    await waitForAutosave();

    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: '1.0.0', displayName: 'Snow', summary: '角色简介', tags: [],
    });
  });

  it('counts a supplementary character once when editing and saving the title', async () => {
    renderForm();
    const input = screen.getByRole('textbox', { name: t('basicinformationform.workName') });
    const title = '书'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH - 1) + '𠮷';
    fireEvent.change(input, { target: { value: title } });
    expect(screen.getByText(`${WORKSHOP_PACKAGE_TITLE_MAX_LENGTH} / ${WORKSHOP_PACKAGE_TITLE_MAX_LENGTH}`)).toBeVisible();
    fireEvent.change(input, { target: { value: title + '字' } });
    await waitForAutosave();
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, expect.objectContaining({ displayName: title }));
  });

  it('associates invalid version feedback with the field', async () => {
    renderForm();
    const input = screen.getByRole('textbox', { name: t('basicinformationform.version') });
    fireEvent.change(input, { target: { value: 'v1' } });
    fireEvent.blur(input);

    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(t('basicinformationform.enterAThreePartVersionNumberWithoutAPrefix'));
  });

  it('keeps autosaving an entered version that is invalid', async () => {
    renderForm();
    const input = screen.getByRole('textbox', { name: t('basicinformationform.version') });
    fireEvent.change(input, { target: { value: 'v1' } });
    fireEvent.blur(input);
    await waitForAutosave();

    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: 'v1', displayName: 'Snow', summary: 'A package', tags: [],
    });
  });

  it('autosaves selected tags once, in catalog order, ten seconds after the latest change', async () => {
    renderForm();

    fireEvent.click(screen.getByRole('checkbox', { name: workshopPackageTagLabel('other', 'en') }));
    fireEvent.click(screen.getByRole('checkbox', { name: workshopPackageTagLabel('story', 'en') }));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(api.saveBasicSection).not.toHaveBeenCalled();

    await clock.advance(1);
    expect(api.saveBasicSection).toHaveBeenCalledOnce();
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, {
      version: '1.0.0',
      displayName: 'Snow',
      summary: 'A package',
      tags: ['story', 'other'],
    });
  });
});
