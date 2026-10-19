/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorRelationsV1 } from '@/modules/authoring/domain/editor-read-model';

import { DraftEditorProvider, useDraftSection } from '../../state';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';

const api = vi.hoisted(() => ({ getRelationsSection: vi.fn() }));
vi.mock('../../api/relations', () => api);

const draftId = '019f7920-0000-7000-8000-000000000001';
const componentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const savedRelations: WorkshopAuthoringEditorRelationsV1 = {
  draftId, revision: 1, dependencies: { [componentId]: '^5.3.0' }, conflicts: {},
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
  it('follows unsaved relations instead of an older saved declaration', async () => {
    const user = userEvent.setup();
    renderNotice(true);
    expect(await screen.findByRole('link', { name: "Set character pool dependency" })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Declare character pool dependency' }));
    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove character pool dependency' }));
    expect(screen.getByRole('link', { name: "Set character pool dependency" })).toBeVisible();
  });

  it('distinguishes a failed read from a missing dependency and supports retry', async () => {
    const user = userEvent.setup();
    api.getRelationsSection
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce({ ...savedRelations, dependencies: {} });
    renderNotice();
    const retry = await screen.findByRole('button', { name: "Reload dependencies" });
    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();

    await user.click(retry);
    const declaration = await screen.findByRole('link', { name: "Set character pool dependency" });
    expect(declaration).toBeVisible();
    expect(declaration).toHaveAttribute('href', `/workshop/drafts/${draftId}/relations`);
    expect(screen.queryByRole('button', { name: "Reload dependencies" })).not.toBeInTheDocument();
  });

  it('does not report a missing dependency from a different draft revision', async () => {
    api.getRelationsSection.mockResolvedValue({ ...savedRelations, revision: 2, dependencies: {} });
    renderNotice();

    expect(await screen.findByRole('button', { name: "Reload dependencies" })).toBeVisible();
    expect(screen.queryByRole('link', { name: "Set character pool dependency" })).not.toBeInTheDocument();
  });
});
