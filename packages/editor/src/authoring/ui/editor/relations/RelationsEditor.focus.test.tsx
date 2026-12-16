/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';

import { DraftEditorProvider } from '../../state';
import { messages } from './messages';
import { RelationsEditor } from './RelationsEditor';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

const api = vi.hoisted(() => ({
  getRelationsSection: vi.fn(),
  saveRelationsSection: vi.fn(),
  getDraftResolutionPreview: vi.fn(),
  searchRegistryTargets: vi.fn(),
}));

vi.mock('../../api/relations', () => api);

const draftId = '019f7920-0000-7000-8000-000000000001';
const core: RegistryTarget = {
  kind: 'core',
  targetId: 'daoyuan.core',
  availableVersions: ['5.2.0'],
  availableVersionsTruncated: false,
  knownCoreDependencyPath: [],
};

function renderEditor(
  dependencies: Readonly<Record<string, string>>,
) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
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
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

function dependencyList() {
  return screen.getByRole('region', { name: t('commonrelationshortcuts.dependency') });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getDraftResolutionPreview.mockImplementation(() => new Promise(() => {}));
  api.searchRegistryTargets.mockImplementation(async (query: string) => (
    query === 'core' || query === 'daoyuan.core' ? [core] : []
  ));
  api.getRelationsSection.mockResolvedValue({
    draftId,
    revision: 2,
    dependencies: {},
    conflicts: {},
  });
  api.saveRelationsSection.mockResolvedValue({ revision: 2, changed: true });
});

describe('RelationsEditor focus handoff', () => {
  it('focuses the added relation range after the add form closes', async () => {
    renderEditor({});
    const list = dependencyList();
    const toggle = within(list).getByRole('button', { name: t('relationseditor.addDependency'), expanded: false });
    fireEvent.click(toggle);

    fireEvent.change(within(list).getByRole('combobox', { name: t('relationseditor.searchPublicDirectory') }), {
      target: { value: 'core' },
    });
    fireEvent.click(await within(list).findByRole('option', { name: new RegExp(t('relationspreview.daoyuanCore'), 'u') }));
    const submit = within(list).getAllByRole('button', { name: t('relationseditor.addDependency') })
      .find((button) => button !== toggle);
    fireEvent.click(submit!);

    const range = screen.getByRole('textbox', {
      name: t('relationseditor.applicableVersionRangeFor', { value1: t('relationspreview.daoyuanCore') }),
    });
    await waitFor(() => expect(range).toHaveFocus());
  });

  it('focuses an adjacent row, then the add control, after removals', async () => {
    renderEditor({
      'daoyuan.alpha': '^1.0.0',
      'daoyuan.beta': '^2.0.0',
    });

    const [removeAlpha, removeBeta] = within(dependencyList()).getAllByRole('button', { name: t('packagecovercontrol.remove') });
    if (!removeAlpha || !removeBeta) throw new TypeError('Expected both relation removal actions');

    fireEvent.click(removeAlpha);
    await waitFor(() => expect(removeBeta).toHaveFocus());

    fireEvent.click(removeBeta);
    await waitFor(() => {
      expect(within(dependencyList()).getByRole('button', { name: t('relationseditor.addDependency') })).toHaveFocus();
    });
  });
});
