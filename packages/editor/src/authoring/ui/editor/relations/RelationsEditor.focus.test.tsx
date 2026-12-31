/** @vitest-environment jsdom */

import { TooltipProvider } from '@daoyuan/ui/tooltip';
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

vi.mock('../../api/relations', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/relations')>(),
  ...api,
}));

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
        <TooltipProvider>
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
        </TooltipProvider>
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

function dependencyList() {
  return screen.getByRole('region', { name: t('list.dependencies') });
}

beforeEach(() => {
  vi.resetAllMocks();
  // Tooltips measure their trigger when focus opens them.
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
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
  it('focuses the added relation version type after adding from the directory', async () => {
    renderEditor({});
    fireEvent.change(screen.getByRole('searchbox', { name: t('add.searchLabel') }), {
      target: { value: 'core' },
    });
    const results = await screen.findByRole('list', { name: t('add.results') });
    fireEvent.click(within(results).getByRole('button', { name: t('add.addDependency') }));

    const row = within(dependencyList()).getByRole('listitem');
    const compatible = within(row).getByRole('button', { name: t('row.compatible'), pressed: true });
    await waitFor(() => expect(compatible).toHaveFocus());
    expect(within(row).getByText(t('row.compatibleUpdates', { version: '5.2.0' }))).toBeVisible();
  });

  it('focuses an adjacent row, then the directory search, after removals', async () => {
    renderEditor({
      'dlc:daoyuan.alpha': '^1.0.0',
      'dlc:daoyuan.beta': '^2.0.0',
    });

    const removeAlpha = within(dependencyList()).getByRole('button', { name: t('row.remove', { name: 'dlc:daoyuan.alpha' }) });
    const removeBeta = within(dependencyList()).getByRole('button', { name: t('row.remove', { name: 'dlc:daoyuan.beta' }) });

    fireEvent.click(removeAlpha);
    await waitFor(() => expect(removeBeta).toHaveFocus());

    fireEvent.click(removeBeta);
    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: t('add.searchLabel') })).toHaveFocus();
    });
    expect(screen.getByText(t('relations.removed', { name: 'dlc:daoyuan.beta' }))).toBeInTheDocument();
  });
});
