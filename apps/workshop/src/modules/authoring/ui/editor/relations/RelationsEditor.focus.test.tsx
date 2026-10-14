/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DraftEditorProvider } from '../../state';
import {
  relationFieldId,
  relationRemoveButtonId,
  RelationsEditor,
} from './RelationsEditor';

const api = vi.hoisted(() => ({
  getRelationsSection: vi.fn(),
  saveRelationsSection: vi.fn(),
}));

vi.mock('../../api/relations', () => api);
vi.mock('../data/projection-state', () => ({
  draftProjectionRevision: (snapshot: Readonly<{ revision: number }>) => (
    snapshot.revision
  ),
}));
vi.mock('../data/relations-data', () => ({
  useDraftResolutionPreviewProjection: () => ({
    data: null,
    error: null,
    isLoading: false,
  }),
  useRegistryTargetSearch: (query: string) => ({
    data: query.trim().length >= 2
      ? [{
          kind: 'component' as const,
          targetId: 'daoyuan.core',
          displayName: '道渊核心',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }]
      : [],
    error: null,
    isLoading: false,
    isValidating: false,
    normalizedQuery: query.normalize('NFC').trim(),
  }),
}));

const draftId = '019f7920-0000-7000-8000-000000000001';

function renderEditor(
  dependencies: Readonly<Record<string, string>>,
) {
  return render(
    <DraftEditorProvider draftId={draftId} revision={1}>
      <RelationsEditor
        editable
        initial={{
          draftId,
          revision: 1,
          dependencies,
          conflicts: {},
        }}
        packageId="mod:publisher.example"
      />
    </DraftEditorProvider>,
  );
}

beforeEach(() => {
  api.getRelationsSection.mockReset();
  api.getRelationsSection.mockResolvedValue({
    draftId,
    revision: 2,
    dependencies: {},
    conflicts: {},
  });
  api.saveRelationsSection.mockReset();
  api.saveRelationsSection.mockResolvedValue({ revision: 2, changed: true });
});

describe('RelationsEditor focus handoff', () => {
  it('focuses the added relation range after the add form closes', async () => {
    renderEditor({});
    fireEvent.click(screen.getByRole('button', { name: /Add dependency/i }));
    const addForm = document.getElementById('relation-add-dependencies');
    if (!(addForm instanceof HTMLElement)) throw new TypeError('Missing add form');

    fireEvent.change(within(addForm).getByRole('combobox', { name: "Search public directory" }), {
      target: { value: 'core' },
    });
    fireEvent.click(await within(addForm).findByRole('option', { name: /道渊核心/u }));
    fireEvent.click(within(addForm).getByRole('button', { name: /Add dependency/i }));

    const range = document.getElementById(relationFieldId({
      kind: 'dependency',
      targetId: 'daoyuan.core',
    }));
    await waitFor(() => expect(range).toHaveFocus());
  });

  it('focuses an adjacent row, then the add control, after removals', async () => {
    renderEditor({
      'daoyuan.alpha': '^1.0.0',
      'daoyuan.beta': '^2.0.0',
    });

    const removeAlpha = document.getElementById(
      relationRemoveButtonId('dependencies', 'daoyuan.alpha'),
    );
    const removeBeta = document.getElementById(
      relationRemoveButtonId('dependencies', 'daoyuan.beta'),
    );
    if (!(removeAlpha instanceof HTMLButtonElement)) throw new TypeError('Missing alpha');
    if (!(removeBeta instanceof HTMLButtonElement)) throw new TypeError('Missing beta');

    fireEvent.click(removeAlpha);
    await waitFor(() => expect(removeBeta).toHaveFocus());

    fireEvent.click(removeBeta);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Add dependency/i })).toHaveFocus();
    });
  });
});
