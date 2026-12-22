/** @vitest-environment jsdom */

import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistryTarget } from '@daoyuan/registry/domain/contracts';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { DraftEditorProvider } from '../../state';
import { WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state/use-autosave';
import { messages } from './messages';
import type { AuthoringDraftRelationsValue } from '@daoyuan/domain/mod-content/draft';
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
const characterId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const injectionComponentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const statusbarId = 'daoyuan.regex.core.mvu.statusbar';
const snowId = 'dlc:daoyuan.snow';
const coreName = t('target.daoyuanCore');
const characterName = t('target.characterPool');

/** A Registry search result: the core, or a published package of that ID. */
function component(targetId: string, version = '5.3.0'): RegistryTarget {
  const versions = { availableVersions: [version, '5.2.0'], availableVersionsTruncated: false };
  if (targetId === 'daoyuan.core') {
    return { kind: 'core', targetId, ...versions, knownCoreDependencyPath: [] };
  }
  return {
    kind: 'package', targetId, type: 'dlc', publisher: null, ...versions,
    latestRelease: { version, displayName: targetId, summary: targetId, tags: [], publishedAt: '2026-01-01T00:00:00.000Z' },
    knownCoreDependencyPath: [{ declaredById: targetId, targetId: 'daoyuan.core', range: `^${version}` }],
  };
}

const clock = installEffectTestClock();

/** The directory search waits this long after the last keystroke before it asks. */
const SEARCH_DEBOUNCE_MS = 280;

function renderEditor(
  value: AuthoringDraftRelationsValue = { dependencies: {}, conflicts: {} },
  editable = true,
  focusPointer: string | null = null,
) {
  return render(
    <clock.Provider>
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
        <DraftEditorProvider draftId={draftId} revision={1}>
          <TooltipProvider>
            <RelationsEditor
              editable={editable}
              focusPointer={focusPointer}
              initial={{ draftId, revision: 1, ...value }}
              packageId="mod:publisher.example"
            />
          </TooltipProvider>
        </DraftEditorProvider>
      </SWRConfig>
    </clock.Provider>,
  );
}

/** A common-relation chip, named by its target. */
function shortcut(label: string) {
  return screen.getByRole('button', { name: label });
}

function dependencyList() {
  return screen.getByRole('region', { name: t('list.dependencies') });
}

function conflictList() {
  return screen.getByRole('region', { name: t('list.conflicts') });
}

/** The declaration row of a target in a list. */
function row(list: HTMLElement, targetId: string) {
  const item = within(list).getAllByRole('listitem')
    .find((candidate) => candidate.querySelector('code')?.textContent === targetId);
  if (!item) throw new TypeError(`Expected a declaration row for ${targetId}`);
  return item;
}

function searchBox() {
  return screen.getByRole('searchbox', { name: t('add.searchLabel') });
}

function addAs(kind: 'relation.dependency' | 'relation.conflict') {
  fireEvent.click(within(screen.getByRole('group', { name: t('add.as') })).getByRole('button', { name: t(kind) }));
}

/** Types a query into the directory search and lets the debounce settle. */
async function search(query: string) {
  fireEvent.change(searchBox(), { target: { value: query } });
  await clock.advance(SEARCH_DEBOUNCE_MS);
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
  api.searchRegistryTargets.mockImplementation(async (query: string) => [component(query)]);
  api.saveRelationsSection.mockImplementation(async (_id, revision) => ({ revision: revision + 1, changed: true }));
});

describe('common relation shortcuts', () => {
  it('focuses the dependency list when opening a missing-dependency issue', async () => {
    renderEditor(undefined, true, '/dependencies');
    await waitFor(() => expect(dependencyList()).toHaveFocus());
  });

  it('does not allow adding a component without a published version', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [{ ...component(query), availableVersions: [] }]);
    renderEditor();
    expect(await screen.findByRole('button', { name: t('shortcut.retry', { name: coreName }) })).toBeEnabled();
    expect(shortcut(coreName)).toBeDisabled();
  });

  it('adds a compatible dependency on the exact target and focuses its version type', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`, '9.0.0'), component(query, '6.4.2'),
    ]);
    renderEditor();
    const core = shortcut(coreName);
    await waitFor(() => expect(core).toBeEnabled());
    core.focus();
    await userEvent.setup().keyboard('{Enter}');

    const declared = row(dependencyList(), 'daoyuan.core');
    expect(within(declared).getByText(t('row.compatibleUpdates', { version: '6.4.2' }))).toBeVisible();
    await waitFor(() => expect(within(declared).getByRole('button', { name: t('row.compatible') })).toHaveFocus());
    expect(shortcut(coreName)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(t('relations.dependencyAdded'))).toBeInTheDocument();
  });

  it('autosaves core and character-pool DLC dependencies', async () => {
    renderEditor();
    for (const name of [coreName, characterName]) {
      await waitFor(() => expect(shortcut(name)).toBeEnabled());
      fireEvent.click(shortcut(name));
    }
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenLastCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '^5.3.0', [characterId]: '^5.3.0' }, conflicts: {},
    });
  });

  it('offers only dependency shortcuts, as card components are no relation targets', () => {
    renderEditor();
    addAs('relation.conflict');
    const common = screen.getByRole('group', { name: t('add.common') });
    expect(within(common).getAllByRole('button').map((button) => button.textContent)).toEqual([coreName, characterName]);
    expect(api.searchRegistryTargets).not.toHaveBeenCalledWith(statusbarId);
  });

  it('preserves an existing custom range and marks the shortcut as added', () => {
    renderEditor({ dependencies: { 'daoyuan.core': '>=5.2.0 <7' }, conflicts: {} });
    const core = shortcut(coreName);
    expect(core).toBeDisabled();
    expect(core).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(core);
    expect(screen.getByRole('textbox', { name: t('row.rangeFor', { name: coreName }) })).toHaveValue('>=5.2.0 <7');
    expect(within(row(dependencyList(), 'daoyuan.core')).getByRole('button', { name: t('row.custom') }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  it('marks opposite-group declarations as added without moving them', () => {
    renderEditor({ dependencies: {}, conflicts: { [characterId]: '*' } });
    expect(shortcut(characterName)).toBeDisabled();
    expect(shortcut(characterName)).toHaveAttribute('aria-pressed', 'true');
    expect(within(row(conflictList(), characterId)).getByText(t('row.allVersions'))).toBeVisible();
  });

  it('keeps shortcuts disabled in a readonly draft and says so', () => {
    renderEditor(undefined, false);
    expect(shortcut(coreName)).toBeDisabled();
    expect(searchBox()).toBeDisabled();
    expect(screen.getByText(t('relations.readOnly'))).toBeVisible();
  });

  it('keeps a target disabled while its published versions are loading', async () => {
    let finish: ((value: readonly RegistryTarget[]) => void) | undefined;
    api.searchRegistryTargets.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderEditor();
    const core = shortcut(coreName);
    expect(core).toBeDisabled();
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
    const retry = await screen.findByRole('button', { name: t('shortcut.retry', { name: coreName }) });
    expect(shortcut(coreName)).toBeDisabled();
    failed = false;
    fireEvent.click(retry);
    await waitFor(() => expect(shortcut(coreName)).toBeEnabled());
    fireEvent.click(shortcut(coreName));
    expect(within(row(dependencyList(), 'daoyuan.core')).getByText(t('row.compatibleUpdates', { version: '6.5.1' }))).toBeVisible();
  });
});

describe('directory search', () => {
  it('waits for two code points and returns to the shortcuts when the query becomes too short', async () => {
    renderEditor();
    await search('𠮷');
    expect(api.searchRegistryTargets).not.toHaveBeenCalledWith('𠮷');
    expect(screen.getByText(t('add.searchHint'))).toBeVisible();

    await search('𠮷野');
    const results = await screen.findByRole('list', { name: t('add.results') });
    expect(within(results).getByText('𠮷野')).toBeVisible();

    fireEvent.change(searchBox(), { target: { value: '𠮷' } });
    expect(screen.queryByRole('list', { name: t('add.results') })).not.toBeInTheDocument();
    expect(screen.getByText(t('add.searchHint'))).toBeVisible();
  });

  it('labels the core search result as the card core', async () => {
    renderEditor();
    await search('daoyuan.core');
    const results = await screen.findByRole('list', { name: t('add.results') });
    expect(within(results).getByText(coreName)).toBeVisible();
    expect(within(results).getByText(t('add.resultMeta', {
      id: 'daoyuan.core', publisher: t('add.cardCore'), version: '5.3.0',
    }))).toBeVisible();
  });

  it('waits for the debounced search response before showing an empty result', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => (
      query === 'missing.target' ? [] : [component(query)]
    ));
    renderEditor();
    fireEvent.change(searchBox(), { target: { value: 'missing.target' } });

    expect(screen.getByText(t('add.searching'))).toBeVisible();
    await clock.advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() => expect(screen.getByText(t('add.noResults'))).toBeVisible());
  });

  it('adds a dependency at the compatible range of the latest version', async () => {
    renderEditor();
    await search('dlc:daoyuan.extra');
    const results = await screen.findByRole('list', { name: t('add.results') });
    expect(within(results).getByText(t('add.resultMeta', {
      id: 'dlc:daoyuan.extra', publisher: t('add.platformPublisher'), version: '5.3.0',
    }))).toBeVisible();
    fireEvent.click(within(results).getByRole('button', { name: t('add.addDependency') }));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenLastCalledWith(draftId, 1, {
      dependencies: { 'dlc:daoyuan.extra': '^5.3.0' }, conflicts: {},
    });
    expect(searchBox()).toHaveValue('');
  });

  it('adds a conflict on every version', async () => {
    renderEditor();
    addAs('relation.conflict');
    await search('dlc:daoyuan.extra');
    const results = await screen.findByRole('list', { name: t('add.results') });
    fireEvent.click(within(results).getByRole('button', { name: t('add.addConflict') }));

    expect(within(row(conflictList(), 'dlc:daoyuan.extra')).getByText(t('row.allVersions'))).toBeVisible();
  });

  it('marks a declared result and blocks adding it again', async () => {
    renderEditor({ dependencies: { 'dlc:daoyuan.extra': '^1.0.0' }, conflicts: {} });
    addAs('relation.conflict');
    await search('dlc:daoyuan.extra');
    const results = await screen.findByRole('list', { name: t('add.results') });
    expect(within(results).getByText(t('add.addedAs', { kind: t('relation.dependency') }))).toBeVisible();
    expect(within(results).getByRole('button', { name: t('add.addConflict') })).toBeDisabled();
  });

  it('shows a search failure with a retry that restores results', async () => {
    let failed = true;
    api.searchRegistryTargets.mockImplementation(async (query: string) => {
      if (query === 'retry.target' && failed) throw new Error('Offline');
      return [component(query)];
    });
    renderEditor();
    await search('retry.target');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(searchBox()).toHaveAccessibleDescription();
    failed = false;
    fireEvent.click(screen.getByRole('button', { name: t('add.retry') }));
    const results = await screen.findByRole('list', { name: t('add.results') });
    expect(within(results).getByText('retry.target')).toBeVisible();
  });
});

describe('relations that still name a card component', () => {
  const creatorId = 'daoyuan.character_creator';
  const creatorDlcId = 'dlc:daoyuan.character_creator';

  it('shows a component dependency as no longer valid and replaces it with core in one step, keeping its range', async () => {
    renderEditor({ dependencies: { 'daoyuan.realm.xuantian': '^5.5.0' }, conflicts: {} });
    const retired = row(dependencyList(), 'daoyuan.realm.xuantian');
    expect(within(retired).getByText(t('row.compatibleUpdates', { version: '5.5.0' })))
      .toHaveAccessibleDescription(t('row.componentRetired', { name: coreName }));
    expect(within(retired).getByRole('button', { name: t('row.compatible') })).toBeDisabled();

    fireEvent.click(within(retired).getByRole('button', { name: t('row.replaceWith', { name: coreName }) }));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(within(row(dependencyList(), 'daoyuan.core')).getByText(t('row.compatibleUpdates', { version: '5.5.0' }))).toBeVisible();
    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '^5.5.0' }, conflicts: {},
    });
  });

  it('replaces the Workshop character injection dependency with the character-pool DLC', async () => {
    renderEditor({ dependencies: { [injectionComponentId]: '^5.5.0', 'daoyuan.core': '^5.5.0' }, conflicts: {} });
    fireEvent.click(within(row(dependencyList(), injectionComponentId))
      .getByRole('button', { name: t('row.replaceWith', { name: characterName }) }));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '^5.5.0', [characterId]: '^5.5.0' }, conflicts: {},
    });
  });

  it.each(['dependencies', 'conflicts'] as const)(
    'replaces creator %s with the built-in DLC every supported card reads it as, keeping the range',
    async (kind) => {
      const component = { [creatorId]: '*' };
      renderEditor({ dependencies: { 'daoyuan.core': '^5.6.0', ...kind === 'dependencies' && component }, conflicts: kind === 'conflicts' ? component : {} });
      const list = kind === 'dependencies' ? dependencyList() : conflictList();
      fireEvent.click(within(row(list, creatorId)).getByRole('button', { name: t('row.replaceWith', { name: creatorDlcId }) }));
      await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

      expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, kind === 'dependencies'
        ? { dependencies: { 'daoyuan.core': '^5.6.0', [creatorDlcId]: '*' }, conflicts: {} }
        : { dependencies: { 'daoyuan.core': '^5.6.0' }, conflicts: { [creatorDlcId]: '*' } });
    },
  );

  it('names the replacement locally without searching the directory for it', async () => {
    renderEditor({ dependencies: { 'daoyuan.core': '^5.6.0' }, conflicts: { [creatorId]: '*' } });
    expect(within(row(conflictList(), creatorId)).getByRole('button', { name: t('row.replaceWith', { name: creatorDlcId }) })).toBeVisible();
    await clock.advance(SEARCH_DEBOUNCE_MS);

    expect(api.searchRegistryTargets).not.toHaveBeenCalledWith(creatorDlcId);
  });

  it('offers no one-step fix where the meaning depends on the card', () => {
    // Without a core range, cards before the creator DLC read the dependency as the core.
    renderEditor({ dependencies: { [creatorId]: '*' }, conflicts: {} });
    const retired = row(dependencyList(), creatorId);
    expect(within(retired).getByText(t('row.componentCardDependent', { targets: `daoyuan.core, ${creatorDlcId}` }))).toBeVisible();
    expect(within(retired).queryByRole('button', { name: /^Replace with/u })).not.toBeInTheDocument();
  });

  it('never rewrites a component relation until the author applies the fix', async () => {
    renderEditor({ dependencies: { 'daoyuan.realm.xuantian': '>=5.5.0' }, conflicts: {} });
    const range = screen.getByRole('textbox', { name: t('row.rangeFor', { name: 'daoyuan.realm.xuantian' }) });
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription(t('row.componentRetired', { name: coreName }));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).not.toHaveBeenCalled();
  });

  it('asks to remove a component dependency whose replacement is already declared', () => {
    renderEditor({ dependencies: { 'daoyuan.realm.xuantian': '^5.5.0', 'daoyuan.core': '>=5.6.0' }, conflicts: {} });
    const retired = row(dependencyList(), 'daoyuan.realm.xuantian');
    expect(within(retired).getByText(t('row.componentReplacementDeclared', { name: coreName }))).toBeVisible();
    expect(within(retired).queryByRole('button', { name: t('row.replaceWith', { name: coreName }) })).not.toBeInTheDocument();
    expect(within(retired).getByRole('button', { name: t('row.remove', { name: 'daoyuan.realm.xuantian' }) })).toBeEnabled();
  });

  it('lists every status bar a status-bar conflict means, leaving the edit to the author', () => {
    renderEditor({ dependencies: { 'daoyuan.core': '^5.7.0' }, conflicts: { [statusbarId]: '*' } });
    const retired = row(conflictList(), statusbarId);
    expect(within(retired).getByText(t('row.componentCardDependent', {
      targets: 'dlc:daoyuan.chiyu_statusbar, dlc:daoyuan.mvu_statusbar, dlc:daoyuan.qiyue_statusbar',
    }))).toBeVisible();
    expect(within(retired).queryByRole('button', { name: /^Replace with/u })).not.toBeInTheDocument();
  });

  it('asks to remove a conflict with a component no supported card carries', () => {
    renderEditor({ dependencies: {}, conflicts: { 'daoyuan.removed.long_gone': '*' } });
    expect(within(row(conflictList(), 'daoyuan.removed.long_gone')).getByText(t('row.componentConflictRetired'))).toBeVisible();
  });
});

describe('version types', () => {
  it('reads stored ranges as fixed, compatible, custom and all', () => {
    renderEditor({
      dependencies: { 'dlc:daoyuan.fixed': '5.2.0', 'dlc:daoyuan.compatible': '^5.2.0', 'dlc:daoyuan.custom': '>=5 <7' },
      conflicts: { 'dlc:daoyuan.all': '*', 'dlc:daoyuan.some': '<2.0.0' },
    });
    const pressed = (list: HTMLElement, targetId: string) => (
      within(row(list, targetId)).getByRole('button', { pressed: true }).textContent
    );
    expect(pressed(dependencyList(), 'dlc:daoyuan.fixed')).toBe(t('row.fixed'));
    expect(pressed(dependencyList(), 'dlc:daoyuan.compatible')).toBe(t('row.compatible'));
    expect(pressed(dependencyList(), 'dlc:daoyuan.custom')).toBe(t('row.custom'));
    expect(pressed(conflictList(), 'dlc:daoyuan.all')).toBe(t('row.all'));
    expect(pressed(conflictList(), 'dlc:daoyuan.some')).toBe(t('row.custom'));
    expect(within(row(dependencyList(), 'dlc:daoyuan.fixed')).getByText(t('row.exactly', { version: '5.2.0' }))).toBeVisible();
  });

  it('switches between types keeping the version the range starts from', async () => {
    renderEditor({ dependencies: { 'dlc:daoyuan.extra': '>=5.2.0 <7.0.0' }, conflicts: {} });
    const declared = () => row(dependencyList(), 'dlc:daoyuan.extra');
    fireEvent.click(within(declared()).getByRole('button', { name: t('row.fixed') }));
    expect(within(declared()).getByText(t('row.exactly', { version: '5.2.0' }))).toBeVisible();
    fireEvent.click(within(declared()).getByRole('button', { name: t('row.compatible') }));
    expect(within(declared()).getByText(t('row.compatibleUpdates', { version: '5.2.0' }))).toBeVisible();

    fireEvent.click(within(declared()).getByRole('button', { name: t('row.custom') }));
    const range = within(declared()).getByRole('textbox', { name: t('row.rangeFor', { name: 'dlc:daoyuan.extra' }) });
    expect(range).toHaveValue('^5.2.0');
    await waitFor(() => expect(range).toHaveFocus());
    fireEvent.change(range, { target: { value: '~5.2.0' } });
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenLastCalledWith(draftId, 1, {
      dependencies: { 'dlc:daoyuan.extra': '~5.2.0' }, conflicts: {},
    });
  });

  it('autosaves an unfinished custom range without overwriting unrelated declarations', async () => {
    renderEditor({
      dependencies: { 'daoyuan.core': '>=5.2.0', 'dlc:daoyuan.extra': '^1.0.0' },
      conflicts: { [snowId]: '*' },
    });
    const range = screen.getByRole('textbox', { name: t('row.rangeFor', { name: coreName }) });
    fireEvent.change(range, { target: { value: '^' } });
    fireEvent.blur(range);
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription(t('row.invalidRange'));

    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { 'daoyuan.core': '^', 'dlc:daoyuan.extra': '^1.0.0' },
      conflicts: { [snowId]: '*' },
    });
    expect(range).toHaveValue('^');
  });
});

describe('dependency checks', () => {
  function checks() {
    return screen.getByRole('region', { name: t('checks.title') });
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
    const preview = checks();
    expect(await within(preview).findByText(t('checks.issuesFound'))).toBeVisible();
    expect(within(preview).getByText(t('DEPENDENCY_TARGET_UNAVAILABLE', declaration))).toBeVisible();
    expect(within(preview).getByText(t('checks.none'))).toBeVisible();
    expect(within(preview).queryByText('Private resolver diagnostic')).not.toBeInTheDocument();
  });

  it('shows pending checks as checking, without reporting a dependency error', () => {
    renderEditor();
    const preview = checks();
    expect(within(preview).getByText(t('checks.checking'))).toBeVisible();
    expect(within(preview).queryByText(t('checks.issuesFound'))).not.toBeInTheDocument();
  });

  it('distinguishes unavailable checks from a completed graph failure and supports retry', async () => {
    api.getDraftResolutionPreview.mockRejectedValue(new Error('Offline'));
    renderEditor();
    const preview = checks();
    expect(await within(preview).findByText(t('checks.unavailable'))).toBeVisible();
    expect(within(preview).queryByText(t('checks.issuesFound'))).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: t('checks.retry') })).toBeEnabled();
  });
});
