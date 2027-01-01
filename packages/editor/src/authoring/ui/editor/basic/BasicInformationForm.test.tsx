/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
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

vi.mock('../../api/basic', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/basic')>(),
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
  permissions: { canEdit: true },
  validation: null,
  rejection: null,
} as unknown as WorkshopAuthoringEditorReadModelV1;

const clock = installEffectTestClock();

function renderForm(variant?: 'single_character', withEditor: WorkshopAuthoringEditorReadModelV1 | undefined = undefined) {
  render(
    <clock.Provider>
      <DraftEditorProvider draftId={draftId} revision={initial.revision} editor={withEditor}>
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
    expect(screen.queryByRole('group', { name: t('basicinformationform.topicTags') })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('basicinformationform.directoryCard') })).not.toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: workshopPackageTagLabel('other', 'en') }));
    fireEvent.click(screen.getByRole('button', { name: workshopPackageTagLabel('story', 'en') }));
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
  it('offers patch, minor and major versions after the published one', async () => {
    renderForm(undefined, {
      ...editor,
      package: { packageId: 'snow', packageType: 'mod' },
      latestRelease: { version: '1.1.0', publishedAt: '2029-12-01T00:00:00.000Z' },
    } as unknown as WorkshopAuthoringEditorReadModelV1);

    const bumps = screen.getByRole('group', { name: t('basicinformationform.versionBump') });
    const minor = within(bumps).getByRole('button', {
      name: t('basicinformationform.bumpOption', { label: t('basicinformationform.bumpMinor'), version: '1.2.0' }),
    });
    expect(within(bumps).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Patch · 1.1.1', 'Minor · 1.2.0', 'Major · 2.0.0',
    ]);
    expect(screen.getByRole('textbox', { name: t('basicinformationform.version') }))
      .toHaveAccessibleDescription(t('basicinformationform.publishedVersion', { version: '1.1.0' }));

    fireEvent.click(minor);
    expect(minor).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('textbox', { name: t('basicinformationform.version') })).toHaveValue('1.2.0');
    await waitForAutosave();
    expect(api.saveBasicSection).toHaveBeenCalledWith(draftId, 7, expect.objectContaining({ version: '1.2.0' }));
  });

  it('previews the directory card from the values being edited', () => {
    renderForm();
    const card = screen.getByRole('article');

    fireEvent.change(screen.getByRole('textbox', { name: t('basicinformationform.workName') }), { target: { value: '青云宗扩展' } });
    fireEvent.click(screen.getByRole('button', { name: workshopPackageTagLabel('story', 'en') }));

    expect(within(card).getByRole('heading', { name: '青云宗扩展' })).toBeVisible();
    expect(within(card).getByText('A package')).toBeVisible();
    expect(within(card).getByText(workshopPackageTagLabel('story', 'en'))).toBeVisible();
  });
});
