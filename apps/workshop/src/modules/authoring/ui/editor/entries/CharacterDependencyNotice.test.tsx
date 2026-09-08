/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { render, screen, waitFor } from '@testing-library/react';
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
      <button onClick={() => controller.update(savedRelations)} type="button">声明角色池依赖</button>
      <button onClick={() => controller.update({ dependencies: {}, conflicts: {} })} type="button">移除角色池依赖</button>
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
    expect(await screen.findByRole('link', { name: '设置角色池依赖' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: '声明角色池依赖' }));
    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '移除角色池依赖' }));
    expect(screen.getByRole('link', { name: '设置角色池依赖' })).toBeVisible();
  });

  it('distinguishes a failed read from a missing dependency and supports retry', async () => {
    const user = userEvent.setup();
    api.getRelationsSection.mockRejectedValueOnce(new Error('Unavailable'));
    renderNotice();
    const retry = await screen.findByRole('button', { name: '重新读取依赖' });
    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();

    await user.click(retry);
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it('does not report a missing dependency from a different draft revision', async () => {
    api.getRelationsSection.mockResolvedValue({ ...savedRelations, revision: 2, dependencies: {} });
    renderNotice();

    expect(await screen.findByRole('button', { name: '重新读取依赖' })).toBeVisible();
    expect(screen.queryByRole('link', { name: '设置角色池依赖' })).not.toBeInTheDocument();
  });
});
