/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistryTargetV1 } from '@daoyuan/registry/domain/contracts';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { DraftEditorProvider } from '../../state';
import { WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state/use-autosave';
import { messages } from './messages';
import { RelationsEditor, type RelationsValue } from './RelationsEditor';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => (
  translate(uiMessages, 'en', key, parameters)
);
const errorFeedback = (label: string) => ({ label, tone: ui('error') });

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
const coreName = t('relationspreview.daoyuanCore');
const characterName = t('commonRelations.workshopCharacterPoolInjection');
const statusbarName = t('commonRelations.builtInMvuStatusBar');

function component(targetId: string, version = '5.3.0'): RegistryTargetV1 {
  return {
    kind: 'component', targetId, displayName: targetId,
    availableVersions: [version, '5.2.0'], availableVersionsTruncated: false,
    knownCoreDependencyPath: [],
  };
}

const clock = installEffectTestClock();

/** The directory search waits this long after the last keystroke before it asks. */
const SEARCH_DEBOUNCE_MS = 280;

function renderEditor(
  value: RelationsValue = { dependencies: {}, conflicts: {} },
  editable = true,
  focusPointer: string | null = null,
) {
  return render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
        <DraftEditorProvider draftId={draftId} revision={1}>
          <RelationsEditor
            editable={editable}
            focusPointer={focusPointer}
            initial={{ draftId, revision: 1, ...value }}
            packageId="mod:publisher.example"
          />
        </DraftEditorProvider>
      </SWRConfig>
    </clock.Provider>,
  );
}

/** A common-relation shortcut: its name is the target's label followed by its status. */
function shortcut(label: string) {
  return screen.getByRole('button', { name: (name) => name.startsWith(label) });
}

function rangeFor(label: string) {
  return screen.getByRole('textbox', { name: t('relationseditor.applicableVersionRangeFor', { value1: label }) });
}

function dependencyList() {
  return screen.getByRole('region', { name: t('commonrelationshortcuts.dependency') });
}

/** Opens the dependency add form and types a query into the directory search. */
function typeDependencySearch(query: string) {
  const list = dependencyList();
  fireEvent.click(within(list).getByRole('button', { name: t('relationseditor.addDependency'), expanded: false }));
  const search = within(list).getByRole('combobox', { name: t('relationseditor.searchPublicDirectory') });
  fireEvent.change(search, { target: { value: query } });
  return { list, search };
}

/** Searches the directory for a query once typing has settled. */
async function searchDependency(query: string) {
  const typed = typeDependencySearch(query);
  await clock.advance(SEARCH_DEBOUNCE_MS);
  return typed;
}

/** The add form's submit action, as opposed to the list's add-form toggle. */
function submitDependency(list: HTMLElement) {
  const toggle = within(list).getByRole('button', { name: t('relationseditor.addDependency'), expanded: true });
  const submit = within(list).getAllByRole('button', { name: t('relationseditor.addDependency') })
    .find((button) => button !== toggle);
  if (!submit) throw new TypeError('Expected the add form submit action');
  return submit;
}

function searchStatus(list: HTMLElement) {
  return within(list).queryByRole('status', { name: t('relationseditor.publicDirectorySearch') });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getDraftResolutionPreview.mockImplementation(() => new Promise(() => {}));
  api.searchRegistryTargets.mockImplementation(async (query: string) => [component(query)]);
  api.saveRelationsSection.mockImplementation(async (_id, revision) => ({ revision: revision + 1, changed: true }));
});
afterEach(async () => {
  // Shortcut version lookups answer after synchronous assertions; let them reach the screen before unmounting.
  await waitFor(() => expect(screen.queryAllByText(t('commonrelationshortcut.loadingVersions'))).toEqual([]));
});

describe('common relation shortcuts', () => {
  it('focuses the dependency list when opening a missing-dependency issue', async () => {
    renderEditor(undefined, true, '/dependencies');
    await waitFor(() => expect(dependencyList()).toHaveFocus());
  });

  it('does not allow adding a component without a published version', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [{ ...component(query), availableVersions: [] }]);
    renderEditor();
    const core = shortcut(coreName);
    await waitFor(() => expect(core).toHaveTextContent(t('commonrelationshortcut.unavailable')));
    expect(core).toBeDisabled();
  });

  it('adds a wildcard dependency by keyboard and focuses the editable range', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`, '9.0.0'), component(query, '6.4.2'),
    ]);
    renderEditor();
    const core = shortcut(coreName);
    await waitFor(() => expect(core).toBeEnabled());
    expect(core).toHaveTextContent(t('commonrelationshortcut.allVersions'));
    core.focus();
    await userEvent.setup().keyboard('{Enter}');

    const range = rangeFor(coreName);
    expect(range).toHaveValue('*');
    await waitFor(() => expect(range).toHaveFocus());
  });

  it('autosaves wildcard core and character dependencies with the statusbar conflict', async () => {
    renderEditor();
    const shortcuts = [shortcut(coreName), shortcut(characterName), shortcut(statusbarName)];
    for (const item of shortcuts) await waitFor(() => expect(item).toBeEnabled());
    for (const item of shortcuts) fireEvent.click(item);
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '*', [characterId]: '*' }, conflicts: { [statusbarId]: '*' },
    });
  });

  it('preserves an existing custom range and disables the same-group shortcut', () => {
    renderEditor({ dependencies: { 'daoyuan.core': '>=5.2.0 <7' }, conflicts: {} });
    const core = shortcut(coreName);
    expect(core).toBeDisabled();
    expect(core).toHaveTextContent(t('commonrelationshortcut.added'));
    fireEvent.click(core);
    expect(rangeFor(coreName)).toHaveValue('>=5.2.0 <7');
  });

  it('explains opposite-group declarations without moving or overwriting them', () => {
    renderEditor({ dependencies: { [statusbarId]: '^5.2.0' }, conflicts: { [characterId]: '*' } });
    const character = shortcut(characterName);
    const statusbar = shortcut(statusbarName);
    expect(character).toBeDisabled();
    expect(character).toHaveAccessibleDescription(t(
      'commonrelationshortcut.alreadyDeclaredAsRemoveTheOriginalDeclarationBeforeChanging',
      { value1: t('relation.conflict') },
    ));
    expect(statusbar).toBeDisabled();
    expect(statusbar).toHaveAccessibleDescription(t(
      'commonrelationshortcut.alreadyDeclaredAsRemoveTheOriginalDeclarationBeforeChanging',
      { value1: t('relation.dependency') },
    ));
    expect(rangeFor(characterName)).toHaveValue('*');
  });

  it('keeps shortcuts disabled in a readonly draft with a visible explanation', () => {
    renderEditor(undefined, false);
    expect(shortcut(coreName)).toBeDisabled();
    expect(screen.getByText(t('relationseditor.theCurrentDraftIsReadOnlyAndCannotBe'))).toBeVisible();
  });

  it('does not accept a similarly named component or a package with the same id', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`),
      { ...component(query), kind: 'package', latestRelease: { displayName: '同名作品' } },
    ]);
    renderEditor();
    const core = shortcut(coreName);
    await waitFor(() => expect(core).toHaveTextContent(t('commonrelationshortcut.unavailable')));
    expect(core).toBeDisabled();
    expect(core).toHaveAccessibleDescription(t('commonrelationshortcut.thePublicDirectoryHasNoAvailableComponentVersionsTry'));
  });

  it('keeps a target disabled while its published versions are loading', async () => {
    let finish: ((value: readonly RegistryTargetV1[]) => void) | undefined;
    api.searchRegistryTargets.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderEditor();
    const core = shortcut(coreName);
    expect(core).toBeDisabled();
    expect(core).toHaveTextContent(t('commonrelationshortcut.loadingVersions'));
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
    const retry = await screen.findByRole('button', { name: t('commonrelationshortcut.retryLoading', { value1: coreName }) });
    expect(shortcut(coreName)).toBeDisabled();
    failed = false;
    fireEvent.click(retry);
    await waitFor(() => expect(shortcut(coreName)).toBeEnabled());
    fireEvent.click(shortcut(coreName));
    expect(rangeFor(coreName)).toHaveValue('*');
  });
});

describe('manual relation input', () => {
  it('waits for two code points and clears results when the query becomes too short', async () => {
    renderEditor();
    const { list, search } = await searchDependency('𠮷');
    expect(api.searchRegistryTargets).not.toHaveBeenCalledWith('𠮷');
    expect(searchStatus(list)).toBeNull();

    fireEvent.change(search, { target: { value: '𠮷野' } });
    await clock.advance(SEARCH_DEBOUNCE_MS);
    expect(await within(list).findByRole('option', { name: /𠮷野/u })).toBeVisible();

    fireEvent.change(search, { target: { value: '𠮷' } });
    expect(search).toHaveAttribute('aria-expanded', 'false');
    expect(searchStatus(list)).toBeNull();
  });

  it('waits for the debounced search response before showing an empty result', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => (
      query === 'missing.target' ? [] : [component(query)]
    ));
    renderEditor();
    const { list } = typeDependencySearch('missing.target');

    expect(searchStatus(list)).toHaveTextContent(t('relationseditor.searching'));
    await clock.advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() => {
      expect(searchStatus(list)).toHaveTextContent(t('relationseditor.noMatchingPublishedWorkOrComponentTryAnotherName'));
    });
  });

  it.each([
    { mode: 'fixed', expected: '5.2.0' },
    { mode: 'compatible', expected: '^5.2.0' },
    { mode: 'custom', expected: '>=5.2.0 <7.0.0' },
  ])('keeps the $mode version workflow available', async ({ mode, expected }) => {
    renderEditor();
    const { list } = await searchDependency('daoyuan.extra');
    fireEvent.click(await within(list).findByRole('option', { name: /daoyuan.extra/u }));
    fireEvent.change(within(list).getByRole('combobox', { name: t('relationseditor.versionSelectionMethod') }), { target: { value: mode } });
    if (mode === 'custom') {
      fireEvent.change(within(list).getByRole('textbox', { name: t('relationseditor.applicableVersionRange') }), { target: { value: expected } });
    } else {
      fireEvent.change(within(list).getByRole('combobox', { name: t('relationseditor.applicableVersions') }), { target: { value: '5.2.0' } });
    }
    fireEvent.click(submitDependency(list));
    expect(rangeFor('daoyuan.extra')).toHaveValue(expected);
  });

  it('autosaves an unfinished existing range without overwriting unrelated declarations', async () => {
    renderEditor({
      dependencies: { 'daoyuan.core': '^5.2.0', 'daoyuan.extra': '^1.0.0' },
      conflicts: { [statusbarId]: '*' },
    });
    const range = rangeFor(coreName);
    fireEvent.change(range, { target: { value: '^' } });
    fireEvent.blur(range);
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription(t('relationseditor.theVersionRangeCannotBeParsedTheDraftKeeps'));

    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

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
    const viewError = { name: ui('viewFeedback', errorFeedback(t('relationseditor.publicDirectorySearch'))) };
    const list = dependencyList();
    await user.click(within(list).getByRole('button', { name: t('relationseditor.addDependency'), expanded: false }));
    const search = within(list).getByRole('combobox', { name: t('relationseditor.searchPublicDirectory') });
    fireEvent.change(search, { target: { value: 'retry.target' } });
    await clock.advance(SEARCH_DEBOUNCE_MS);
    await user.click(await screen.findByRole('button', viewError));
    expect(search).toHaveAccessibleDescription();
    failed = false;
    await user.click(screen.getByRole('button', { name: t('relationseditor.retrySearch') }));
    await waitFor(() => expect(screen.queryByRole('button', viewError)).not.toBeInTheDocument());
    await user.click(search);
    expect(await screen.findByRole('option', { name: /retry.target/u })).toBeVisible();
  });

  async function chooseDeclaredCoreWithCustomRange(customRange: string) {
    renderEditor({ dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} });
    const { list } = await searchDependency('daoyuan.core');
    fireEvent.click(await within(list).findByRole('option', { name: /daoyuan.core/u }));
    fireEvent.change(within(list).getByRole('combobox', { name: t('relationseditor.versionSelectionMethod') }), { target: { value: 'custom' } });
    const range = within(list).getByRole('textbox', { name: t('relationseditor.applicableVersionRange') });
    fireEvent.change(range, { target: { value: customRange } });
    return { list, range };
  }

  it('explains a custom range that cannot be parsed', async () => {
    const { range } = await chooseDeclaredCoreWithCustomRange('invalid-range');

    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription(t('relationseditor.enterARangeThatSemverCanParse'));
  });

  it('blocks a repeated declaration without treating its valid custom range as invalid', async () => {
    const { list, range } = await chooseDeclaredCoreWithCustomRange('>=5.2.0 <7.0.0');

    expect(range).not.toBeInvalid();
    expect(within(list).getByText(t('relationseditor.alreadyDeclaredInThisListEditTheVersionRange'))).toBeVisible();
    expect(submitDependency(list)).toBeDisabled();
  });
});

describe('dependency preview feedback', () => {
  function previewRegion() {
    return screen.getByRole('region', { name: t('relationspreview.dependencyChecks') });
  }

  it('reports a completed dependency graph failure as a problem', async () => {
    const declaration = { declaredById: 'mod:pub.parent', targetId: 'mod:pub.child', range: '^1.0.0' };
    api.getDraftResolutionPreview.mockResolvedValue({
      draftId, revision: 1, version: { status: 'valid', value: '1.0.0' },
      resolvable: false, compatibleCoreVersions: [],
      attempts: [{
        coreVersion: '5.3.0', status: 'failed',
        issues: [{
          code: 'DEPENDENCY_TARGET_UNAVAILABLE', message: 'Private resolver diagnostic',
          decisionTrail: [], dependencyPath: [], declaration,
        }],
      }],
    });
    renderEditor();
    const preview = previewRegion();
    expect(await within(preview).findByText(t('relationspreview.issuesFound'))).toBeVisible();
    expect(within(preview).getByText(t('DEPENDENCY_TARGET_UNAVAILABLE', declaration))).toBeVisible();
    expect(within(preview).queryByText('Private resolver diagnostic')).not.toBeInTheDocument();
  });

  it('shows pending preview as checking, without reporting a dependency error', () => {
    renderEditor();
    const preview = previewRegion();
    expect(within(preview).getByText(t('relationspreview.checking'))).toBeVisible();
    expect(within(preview).queryByText(t('relationspreview.issuesFound'))).not.toBeInTheDocument();
  });

  it('distinguishes an unavailable check from a completed graph failure and supports retry', async () => {
    api.getDraftResolutionPreview.mockRejectedValue(new Error('Offline'));
    renderEditor();
    const preview = previewRegion();
    expect(await within(preview).findByText(t('relationspreview.checksUnavailable'))).toBeVisible();
    expect(within(preview).queryByText(t('relationspreview.issuesFound'))).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: t('relationspreview.retryChecks') })).toBeEnabled();
  });
});
