/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import type { WorkshopAuthoringEditorRelationsV1 } from '@daoyuan/editor/authoring/domain';

import { DraftEditorProvider, useDraftSection } from '../../state';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const setDependency = t('characterdependencynotice.setCharacterPoolDependency');
const reloadDependencies = t('characterdependencynotice.reloadDependencies');

const api = vi.hoisted(() => ({ getRelationsSection: vi.fn() }));
vi.mock('../../api/relations', () => api);

const draftId = '019f7920-0000-7000-8000-000000000001';
const dlcId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const savedRelations: WorkshopAuthoringEditorRelationsV1 = {
  draftId, revision: 1, dependencies: { [dlcId]: '^5.6.0' }, conflicts: {},
};
type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;

function LocalRelationsEditor() {
  const controller = useDraftSection<RelationsValue>('relations', {
    revision: 1, value: { dependencies: {}, conflicts: {} },
  }, {
    load: async () => ({ revision: 1, value: savedRelations }),
    save: async () => ({ revision: 2, changed: true }),
  });
  return (
    <>
      <button onClick={() => controller.update(savedRelations)} type="button">Declare character pool dependency</button>
      <button onClick={() => controller.update({ dependencies: {}, conflicts: {} })} type="button">Remove character pool dependency</button>
    </>
  );
}

function renderNotice(localEditor = false) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <DraftEditorProvider draftId={draftId} revision={1}>
        {localEditor ? <LocalRelationsEditor /> : null}
        <CharacterDependencyNotice draftId={draftId} />
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

beforeEach(() => {
  api.getRelationsSection.mockReset();
  api.getRelationsSection.mockResolvedValue(savedRelations);
});

describe('CharacterDependencyNotice current declarations', () => {
  it('withdraws the link once an unsaved declaration adds the dependency', async () => {
    const user = userEvent.setup();
    renderNotice(true);
    expect(await screen.findByRole('link', { name: setDependency })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Declare character pool dependency' }));

    expect(screen.queryByRole('link', { name: setDependency })).not.toBeInTheDocument();
  });

  it('follows an unsaved removal instead of the older saved declaration', async () => {
    const user = userEvent.setup();
    renderNotice(true);
    await screen.findByRole('link', { name: setDependency });
    await user.click(screen.getByRole('button', { name: 'Declare character pool dependency' }));

    await user.click(screen.getByRole('button', { name: 'Remove character pool dependency' }));

    expect(screen.getByRole('link', { name: setDependency })).toBeVisible();
  });

  it('withdraws nothing for the retired injection component, which no longer supplies the character pool', async () => {
    api.getRelationsSection.mockResolvedValue({
      ...savedRelations,
      dependencies: { [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: '^5.3.0', 'daoyuan.core': '^5.3.0' },
    });
    renderNotice();

    expect(await screen.findByRole('link', { name: setDependency })).toBeVisible();
    expect(screen.getByText(t('characterdependencynotice.characterPoolDlcRequired'))).toBeVisible();
  });

  it('offers a retry instead of the dependency link when the read fails', async () => {
    api.getRelationsSection.mockRejectedValueOnce(new Error('Unavailable'));
    renderNotice();

    expect(await screen.findByRole('button', { name: reloadDependencies })).toBeVisible();
    expect(screen.queryByRole('link', { name: setDependency })).not.toBeInTheDocument();
  });

  it('links to the relations section once a retried read confirms the dependency is missing', async () => {
    const user = userEvent.setup();
    api.getRelationsSection
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ ...savedRelations, dependencies: {} });
    renderNotice();

    await user.click(await screen.findByRole('button', { name: reloadDependencies }));

    expect(await screen.findByRole('link', { name: setDependency }))
      .toHaveAttribute('href', `/workshop/drafts/${draftId}/relations`);
    expect(screen.queryByRole('button', { name: reloadDependencies })).not.toBeInTheDocument();
  });

  it('does not report a missing dependency from a different draft revision', async () => {
    api.getRelationsSection.mockResolvedValue({ ...savedRelations, revision: 2, dependencies: {} });
    renderNotice();

    expect(await screen.findByRole('button', { name: reloadDependencies })).toBeVisible();
    expect(screen.queryByRole('link', { name: setDependency })).not.toBeInTheDocument();
  });
});
