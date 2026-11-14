/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistryTargetV1 } from '@daoyuan/registry/domain/contracts';

import { DraftEditorProvider } from '../../state';
import { WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state/use-autosave';
import { RelationsEditor, type RelationsValue } from './RelationsEditor';

const api = vi.hoisted(() => ({
  getRelationsSection: vi.fn(),
  saveRelationsSection: vi.fn(),
  getDraftResolutionPreview: vi.fn(),
  searchRegistryTargets: vi.fn(),
}));
vi.mock('../../api/relations', () => api);

const draftId = '019f7920-0000-7000-8000-000000000001';
const characterId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const statusbarId = 'daoyuan.regex.core.mvu.statusbar';

function component(targetId: string, version = '5.3.0'): RegistryTargetV1 {
  return {
    kind: 'component', targetId, displayName: targetId,
    availableVersions: [version, '5.2.0'], availableVersionsTruncated: false,
    knownCoreDependencyPath: [],
  };
}

function renderEditor(
  value: RelationsValue = { dependencies: {}, conflicts: {} },
  editable = true,
  focusPointer: string | null = null,
) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
      <DraftEditorProvider draftId={draftId} revision={1}>
        <RelationsEditor
          editable={editable}
          focusPointer={focusPointer}
          initial={{ draftId, revision: 1, ...value }}
          packageId="mod:publisher.example"
        />
      </DraftEditorProvider>
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getDraftResolutionPreview.mockImplementation(() => new Promise(() => {}));
  api.searchRegistryTargets.mockImplementation(async (query: string) => [component(query)]);
  api.saveRelationsSection.mockImplementation(async (_id, revision) => ({ revision: revision + 1, changed: true }));
});
afterEach(() => vi.useRealTimers());

describe('common relation shortcuts', () => {
  it('focuses the dependency list when opening a missing-dependency issue', async () => {
    renderEditor(undefined, true, '/dependencies');
    await waitFor(() => expect(screen.getByRole('region', { name: "Dependency" })).toHaveFocus());
  });

  it('does not allow adding a component without a published version', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [{ ...component(query), availableVersions: [] }]);
    renderEditor();
    const core = screen.getByRole('button', { name: /DaoYuan Core/ui });
    await waitFor(() => expect(core).toHaveTextContent(/Unavailable/ui));
    expect(core).toBeDisabled();
  });

  it('adds a wildcard dependency by keyboard and focuses the editable range', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`, '9.0.0'), component(query, '6.4.2'),
    ]);
    renderEditor();
    const shortcut = screen.getByRole('button', { name: /DaoYuan Core/ui });
    await waitFor(() => expect(shortcut).toBeEnabled());
    expect(shortcut).toHaveTextContent(/All versions/ui);
    shortcut.focus();
    await userEvent.setup().keyboard('{Enter}');

    const range = screen.getByRole('textbox', { name: /Applicable version range.*DaoYuan Core/i });
    expect(range).toHaveValue('*');
    await waitFor(() => expect(range).toHaveFocus());
  });

  it('autosaves wildcard core and character dependencies with the statusbar conflict', async () => {
    renderEditor();
    const core = screen.getByRole('button', { name: /DaoYuan Core/ui });
    const character = screen.getByRole('button', { name: /Workshop Character Pool Injection/ui });
    const statusbar = screen.getByRole('button', { name: /Built-in MVU status bar/ui });
    await waitFor(() => expect(core).toBeEnabled());
    await waitFor(() => expect(character).toBeEnabled());
    await waitFor(() => expect(statusbar).toBeEnabled());
    vi.useFakeTimers();
    fireEvent.click(core);
    fireEvent.click(character);
    fireEvent.click(statusbar);
    await act(() => vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS));

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '*', [characterId]: '*' }, conflicts: { [statusbarId]: '*' },
    });
  });

  it('preserves an existing custom range and disables the same-group shortcut', async () => {
    renderEditor({ dependencies: { 'daoyuan.core': '>=5.2.0 <7' }, conflicts: {} });
    const shortcut = screen.getByRole('button', { name: /DaoYuan Core/ui });
    expect(shortcut).toBeDisabled();
    expect(shortcut).toHaveTextContent(/Added/ui);
    fireEvent.click(shortcut);
    expect(screen.getByRole('textbox', { name: /Applicable version range.*DaoYuan Core/i })).toHaveValue('>=5.2.0 <7');
  });

  it('explains opposite-group declarations without moving or overwriting them', async () => {
    renderEditor({ dependencies: { [statusbarId]: '^5.2.0' }, conflicts: { [characterId]: '*' } });
    const character = screen.getByRole('button', { name: /Workshop Character Pool Injection/ui });
    const statusbar = screen.getByRole('button', { name: /Built-in MVU status bar/ui });
    expect(character).toBeDisabled();
    expect(character).toHaveAccessibleDescription(/Conflict.*Remove/ui);
    expect(statusbar).toBeDisabled();
    expect(statusbar).toHaveAccessibleDescription(/Dependency.*Remove/i);
    expect(screen.getByRole('textbox', { name: /Applicable version range.*Workshop Character Pool Injection/i })).toHaveValue('*');
  });

  it('keeps shortcuts disabled in a readonly draft with a visible explanation', () => {
    renderEditor(undefined, false);
    expect(screen.getByRole('button', { name: /DaoYuan Core/ui })).toBeDisabled();
    expect(screen.getByText(/current draft is read-only/ui)).toBeVisible();
  });

  it('does not accept a similarly named component or a package with the same id', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`),
      { ...component(query), kind: 'package', latestRelease: { displayName: '同名作品' } },
    ]);
    renderEditor();
    const shortcut = screen.getByRole('button', { name: /DaoYuan Core/ui });
    await waitFor(() => expect(shortcut).toHaveTextContent(/Unavailable/ui));
    expect(shortcut).toBeDisabled();
    expect(shortcut).toHaveAccessibleDescription(/No component versions/ui);
  });

  it('keeps a target disabled while its published versions are loading', async () => {
    let finish: ((value: readonly RegistryTargetV1[]) => void) | undefined;
    api.searchRegistryTargets.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderEditor();
    const core = screen.getByRole('button', { name: /DaoYuan Core/ui });
    expect(core).toBeDisabled();
    expect(core).toHaveTextContent(/Loading versions/ui);
    await act(async () => { finish?.([component('daoyuan.core')]); });
    await waitFor(() => expect(core).toBeEnabled());
  });

  it('recovers a failed target lookup when its retry button is pressed', async () => {
    let failed = true;
    api.searchRegistryTargets.mockImplementation(async (query: string) => {
      if (query === 'daoyuan.core' && failed) throw new Error('Offline');
      return [component(query, '6.5.1')];
    });
    renderEditor();
    const retry = await screen.findByRole('button', { name: /Retry.*DaoYuan Core/ui });
    expect(screen.getByRole('button', { name: /^DaoYuan Core/ui })).toBeDisabled();
    failed = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: /^DaoYuan Core/ui })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /^DaoYuan Core/ui }));
    expect(screen.getByRole('textbox', { name: /Applicable version range.*DaoYuan Core/i })).toHaveValue('*');
  });
});

describe('manual relation input', () => {
  it('waits for the debounced search response before showing an empty result', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => (
      query === 'missing.target' ? [] : [component(query)]
    ));
    renderEditor();
    const dependencies = screen.getByRole('region', { name: "Dependency" });
    fireEvent.click(within(dependencies).getByRole('button', { name: /Add dependency/i }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: "Search public directory" }), {
      target: { value: 'missing.target' },
    });

    expect(within(dependencies).queryByText(/No published works/i)).not.toBeInTheDocument();
    expect(within(dependencies).getByText(/Searching/i)).toBeVisible();
    expect(await within(dependencies).findByText(/No published works/i)).toBeVisible();
    expect(within(dependencies).queryByText(/Searching/i)).not.toBeInTheDocument();
  });


  it.each([
    { mode: 'fixed', expected: '5.2.0' },
    { mode: 'compatible', expected: '^5.2.0' },
    { mode: 'custom', expected: '>=5.2.0 <7.0.0' },
  ])('keeps the $mode version workflow available', async ({ mode, expected }) => {
    renderEditor();
    const dependencies = screen.getByRole('region', { name: "Dependency" });
    fireEvent.click(within(dependencies).getByRole('button', { name: /Add dependency/i }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: "Search public directory" }), {
      target: { value: 'daoyuan.extra' },
    });
    fireEvent.click(await within(dependencies).findByRole('option', { name: /daoyuan.extra/u }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: "Version selection method" }), { target: { value: mode } });
    if (mode === 'custom') {
      fireEvent.change(within(dependencies).getByRole('textbox', { name: "Applicable version range" }), { target: { value: expected } });
    } else {
      fireEvent.change(within(dependencies).getByRole('combobox', { name: "Applicable versions" }), { target: { value: '5.2.0' } });
    }
    fireEvent.click(within(dependencies).getAllByRole('button', { name: /Add dependency/i })[1]!);
    expect(screen.getByRole('textbox', { name: /Applicable version range.*daoyuan.extra/i })).toHaveValue(expected);
  });

  it('autosaves an unfinished existing range without overwriting unrelated declarations', async () => {
    renderEditor({
      dependencies: { 'daoyuan.core': '^5.2.0', 'daoyuan.extra': '^1.0.0' },
      conflicts: { [statusbarId]: '*' },
    });
    const range = screen.getByRole('textbox', { name: /Applicable version range.*DaoYuan Core/i });
    vi.useFakeTimers();
    fireEvent.change(range, { target: { value: '^' } });
    fireEvent.blur(range);
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription();

    await act(() => vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS));

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '^', 'daoyuan.extra': '^1.0.0' },
      conflicts: { [statusbarId]: '*' },
    });
    expect(range).toHaveValue('^');
  });

  it('opens search failure details with a retry that restores results', async () => {
    const user = userEvent.setup();
    let failed = true;
    api.searchRegistryTargets.mockImplementation(async (query: string) => {
      if (query === 'retry.target' && failed) throw new Error('Offline');
      return [component(query)];
    });
    renderEditor();
    const dependencies = screen.getByRole('region', { name: "Dependency" });
    await user.click(within(dependencies).getByRole('button', { name: /Add dependency/i }));
    const search = within(dependencies).getByRole('combobox', { name: "Search public directory" });
    fireEvent.change(search, { target: { value: 'retry.target' } });
    await user.click(await screen.findByRole('button', { name: "View Public directory search error" }));
    expect(search).toHaveAccessibleDescription();
    failed = false;
    await user.click(screen.getByRole('button', { name: "Retry search" }));
    await waitFor(() => expect(screen.queryByRole('button', { name: "View Public directory search error" })).not.toBeInTheDocument());
    await user.click(search);
    expect(await screen.findByRole('option', { name: /retry.target/u })).toBeVisible();
    expect(screen.queryByRole('button', { name: "View Public directory search error" })).not.toBeInTheDocument();
  });

  it('explains a repeated declaration without treating a valid custom range as invalid', async () => {
    renderEditor({ dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} });
    const dependencies = screen.getByRole('region', { name: "Dependency" });
    fireEvent.click(within(dependencies).getByRole('button', { name: /Add dependency/i }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: "Search public directory" }), {
      target: { value: 'daoyuan.core' },
    });
    fireEvent.click(await within(dependencies).findByRole('option', { name: /daoyuan.core/u }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: "Version selection method" }), { target: { value: 'custom' } });
    const range = within(dependencies).getByRole('textbox', { name: "Applicable version range" });
    fireEvent.change(range, { target: { value: 'invalid-range' } });
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription(/valid version range/);
    fireEvent.click(screen.getByRole('button', { name: "View Applicable version range error" }));
    expect(screen.getByRole('dialog', { name: "Applicable version range error" })).toHaveTextContent('valid version range');
    fireEvent.change(range, { target: { value: '>=5.2.0 <7.0.0' } });
    expect(range).not.toBeInvalid();
    expect(within(dependencies).getByText(/Already added/u)).toBeVisible();
    expect(within(dependencies).getAllByRole('button', { name: /Add dependency/i })[1]).toBeDisabled();
  });
});

describe('dependency preview feedback', () => {
  it('reports a completed dependency graph failure as a problem', async () => {
    api.getDraftResolutionPreview.mockResolvedValue({
      draftId, revision: 1, version: { status: 'valid', value: '1.0.0' },
      resolvable: false, compatibleCoreVersions: [],
      attempts: [{
        coreVersion: '5.3.0', status: 'failed',
        issues: [{
          code: 'DEPENDENCY_TARGET_UNAVAILABLE', message: 'Private resolver diagnostic',
          decisionTrail: [], dependencyPath: [],
          declaration: { declaredById: 'mod:pub.parent', targetId: 'mod:pub.child', range: '^1.0.0' },
        }],
      }],
    });
    renderEditor();
    const preview = screen.getByRole('region', { name: "Dependency checks" });
    expect(await within(preview).findByText("Issues found")).toBeVisible();
    expect(within(preview).getByText(/Dependency mod:pub.child.*missing/ui)).toBeVisible();
    expect(within(preview).queryByText('Private resolver diagnostic')).not.toBeInTheDocument();
  });

  it('shows pending preview as checking, without reporting a dependency error', async () => {
    renderEditor();
    const preview = screen.getByRole('region', { name: "Dependency checks" });
    expect(within(preview).getByText("Checking")).toBeVisible();
  });

  it('distinguishes an unavailable check from a completed graph failure and supports retry', async () => {
    api.getDraftResolutionPreview.mockRejectedValue(new Error('Offline'));
    renderEditor();
    const preview = screen.getByRole('region', { name: "Dependency checks" });
    expect(await within(preview).findByText("Checks unavailable")).toBeVisible();
    expect(within(preview).queryByText("Issues found")).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: "Retry checks" })).toBeEnabled();
  });
});
