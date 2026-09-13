/** @vitest-environment jsdom */

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistryTargetV1 } from '@/modules/registry/domain';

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
    await waitFor(() => expect(screen.getByRole('region', { name: '依赖' })).toHaveFocus());
  });

  it('does not allow adding a component without a published version', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [{ ...component(query), availableVersions: [] }]);
    renderEditor();
    const core = screen.getByRole('button', { name: /道渊核心/u });
    await waitFor(() => expect(core).toHaveTextContent(/暂不可用/u));
    expect(core).toBeDisabled();
  });

  it('adds the latest compatible component version by keyboard and focuses the editable range', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`, '9.0.0'), component(query, '6.4.2'),
    ]);
    renderEditor();
    const shortcut = screen.getByRole('button', { name: /道渊核心/u });
    await waitFor(() => expect(shortcut).toBeEnabled());
    expect(shortcut).toHaveTextContent('6.4.2');
    shortcut.focus();
    await userEvent.setup().keyboard('{Enter}');

    const range = screen.getByRole('textbox', { name: /道渊核心.*适用版本范围/u });
    expect(range).toHaveValue('^6.4.2');
    await waitFor(() => expect(range).toHaveFocus());
  });

  it('autosaves the latest compatible character component version and all statusbar versions', async () => {
    renderEditor();
    const character = screen.getByRole('button', { name: /Workshop 角色池注入/u });
    const statusbar = screen.getByRole('button', { name: /自带 MVU 状态栏/u });
    await waitFor(() => expect(character).toBeEnabled());
    await waitFor(() => expect(statusbar).toBeEnabled());
    vi.useFakeTimers();
    fireEvent.click(character);
    fireEvent.click(statusbar);
    await act(() => vi.advanceTimersByTimeAsync(WORKSHOP_AUTOSAVE_DEBOUNCE_MS));

    expect(api.saveRelationsSection).toHaveBeenCalledWith(draftId, 1, {
      dependencies: { [characterId]: '^5.3.0' }, conflicts: { [statusbarId]: '*' },
    });
  });

  it('preserves an existing custom range and disables the same-group shortcut', async () => {
    renderEditor({ dependencies: { 'daoyuan.core': '>=5.2.0 <7' }, conflicts: {} });
    const shortcut = screen.getByRole('button', { name: /道渊核心/u });
    expect(shortcut).toBeDisabled();
    expect(shortcut).toHaveTextContent(/已添加/u);
    fireEvent.click(shortcut);
    expect(screen.getByRole('textbox', { name: /道渊核心.*适用版本范围/u })).toHaveValue('>=5.2.0 <7');
  });

  it('explains opposite-group declarations without moving or overwriting them', async () => {
    renderEditor({ dependencies: { [statusbarId]: '^5.2.0' }, conflicts: { [characterId]: '*' } });
    const character = screen.getByRole('button', { name: /Workshop 角色池注入/u });
    const statusbar = screen.getByRole('button', { name: /自带 MVU 状态栏/u });
    expect(character).toBeDisabled();
    expect(character).toHaveAccessibleDescription(/已声明为冲突/u);
    expect(statusbar).toBeDisabled();
    expect(statusbar).toHaveAccessibleDescription(/已声明为依赖/u);
    expect(screen.getByRole('textbox', { name: /Workshop 角色池注入.*适用版本范围/u })).toHaveValue('*');
  });

  it('keeps shortcuts disabled in a readonly draft with a visible explanation', () => {
    renderEditor(undefined, false);
    expect(screen.getByRole('button', { name: /道渊核心/u })).toBeDisabled();
    expect(screen.getByText(/当前草稿为只读/u)).toBeVisible();
  });

  it('does not accept a similarly named component or a package with the same id', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => [
      component(`${query}.similar`),
      { ...component(query), kind: 'package', latestRelease: { displayName: '同名作品' } },
    ]);
    renderEditor();
    const shortcut = screen.getByRole('button', { name: /道渊核心/u });
    await waitFor(() => expect(shortcut).toHaveTextContent(/暂不可用/u));
    expect(shortcut).toBeDisabled();
    expect(shortcut).toHaveAccessibleDescription(/公开目录/u);
  });

  it('keeps a target disabled while its published versions are loading', async () => {
    let finish: ((value: readonly RegistryTargetV1[]) => void) | undefined;
    api.searchRegistryTargets.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    renderEditor();
    const core = screen.getByRole('button', { name: /道渊核心/u });
    expect(core).toBeDisabled();
    expect(core).toHaveTextContent(/读取版本/u);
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
    const retry = await screen.findByRole('button', { name: /重试.*道渊核心/u });
    expect(screen.getByRole('button', { name: /^道渊核心/u })).toBeDisabled();
    failed = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: /^道渊核心/u })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /^道渊核心/u }));
    expect(screen.getByRole('textbox', { name: /道渊核心.*适用版本范围/u })).toHaveValue('^6.5.1');
  });
});

describe('manual relation input', () => {
  it('waits for the debounced search response before showing an empty result', async () => {
    api.searchRegistryTargets.mockImplementation(async (query: string) => (
      query === 'missing.target' ? [] : [component(query)]
    ));
    renderEditor();
    const dependencies = screen.getByRole('region', { name: '依赖' });
    fireEvent.click(within(dependencies).getByRole('button', { name: '添加依赖' }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: '搜索公开目录' }), {
      target: { value: 'missing.target' },
    });

    expect(within(dependencies).queryByText(/没有找到匹配/u)).not.toBeInTheDocument();
    expect(within(dependencies).getByText(/正在搜索/u)).toBeVisible();
    expect(await within(dependencies).findByText(/没有找到匹配/u)).toBeVisible();
    expect(within(dependencies).queryByText(/正在搜索/u)).not.toBeInTheDocument();
  });


  it.each([
    { mode: 'fixed', expected: '5.2.0' },
    { mode: 'compatible', expected: '^5.2.0' },
    { mode: 'custom', expected: '>=5.2.0 <7.0.0' },
  ])('keeps the $mode version workflow available', async ({ mode, expected }) => {
    renderEditor();
    const dependencies = screen.getByRole('region', { name: '依赖' });
    fireEvent.click(within(dependencies).getByRole('button', { name: '添加依赖' }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: '搜索公开目录' }), {
      target: { value: 'daoyuan.extra' },
    });
    fireEvent.click(await within(dependencies).findByRole('option', { name: /daoyuan.extra/u }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: '适用版本方式' }), { target: { value: mode } });
    if (mode === 'custom') {
      fireEvent.change(within(dependencies).getByRole('textbox', { name: '适用版本范围' }), { target: { value: expected } });
    } else {
      fireEvent.change(within(dependencies).getByRole('combobox', { name: '适用版本' }), { target: { value: '5.2.0' } });
    }
    fireEvent.click(within(dependencies).getAllByRole('button', { name: '添加依赖' })[1]!);
    expect(screen.getByRole('textbox', { name: /daoyuan.extra.*适用版本范围/u })).toHaveValue(expected);
  });

  it('opens search failure details with a retry that restores results', async () => {
    const user = userEvent.setup();
    let failed = true;
    api.searchRegistryTargets.mockImplementation(async (query: string) => {
      if (query === 'retry.target' && failed) throw new Error('Offline');
      return [component(query)];
    });
    renderEditor();
    const dependencies = screen.getByRole('region', { name: '依赖' });
    await user.click(within(dependencies).getByRole('button', { name: '添加依赖' }));
    const search = within(dependencies).getByRole('combobox', { name: '搜索公开目录' });
    fireEvent.change(search, { target: { value: 'retry.target' } });
    await user.click(await screen.findByRole('button', { name: '查看公开目录搜索错误' }));
    expect(search).toHaveAccessibleDescription();
    failed = false;
    await user.click(screen.getByRole('button', { name: '重试搜索' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '查看公开目录搜索错误' })).not.toBeInTheDocument());
    await user.click(search);
    expect(await screen.findByRole('option', { name: /retry.target/u })).toBeVisible();
    expect(screen.queryByRole('button', { name: '查看公开目录搜索错误' })).not.toBeInTheDocument();
  });

  it('explains a repeated declaration without treating a valid custom range as invalid', async () => {
    renderEditor({ dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {} });
    const dependencies = screen.getByRole('region', { name: '依赖' });
    fireEvent.click(within(dependencies).getByRole('button', { name: '添加依赖' }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: '搜索公开目录' }), {
      target: { value: 'daoyuan.core' },
    });
    fireEvent.click(await within(dependencies).findByRole('option', { name: /daoyuan.core/u }));
    fireEvent.change(within(dependencies).getByRole('combobox', { name: '适用版本方式' }), { target: { value: 'custom' } });
    const range = within(dependencies).getByRole('textbox', { name: '适用版本范围' });
    fireEvent.change(range, { target: { value: 'invalid-range' } });
    expect(range).toBeInvalid();
    expect(range).toHaveAccessibleDescription('请输入 semver 可以解析的范围。');
    fireEvent.click(screen.getByRole('button', { name: '查看适用版本范围错误' }));
    expect(screen.getByRole('dialog', { name: '适用版本范围错误' })).toHaveTextContent('semver');
    fireEvent.change(range, { target: { value: '>=5.2.0 <7.0.0' } });
    expect(range).not.toBeInvalid();
    expect(within(dependencies).getByText(/已在此列表中声明/u)).toBeVisible();
    expect(within(dependencies).getAllByRole('button', { name: '添加依赖' })[1]).toBeDisabled();
  });
});

describe('dependency preview feedback', () => {
  it('reports a completed dependency graph failure as a problem', async () => {
    api.getDraftResolutionPreview.mockResolvedValue({
      draftId, revision: 1, version: { status: 'valid', value: '1.0.0' },
      resolvable: false, compatibleCoreVersions: [],
      attempts: [{
        coreVersion: '5.3.0', status: 'failed',
        issues: [{ code: 'DEPENDENCY_TARGET_UNAVAILABLE', message: '依赖的组件不可用', dependencyPath: [] }],
      }],
    });
    renderEditor();
    const preview = screen.getByRole('region', { name: '依赖检查' });
    expect(await within(preview).findByText('存在问题')).toBeVisible();
    expect(within(preview).getByText(/缺少依赖目标/u)).toBeVisible();
  });

  it('shows pending preview as checking, without reporting a dependency error', async () => {
    renderEditor();
    const preview = screen.getByRole('region', { name: '依赖检查' });
    expect(within(preview).getByText('检查中')).toBeVisible();
    expect(within(preview).queryByText(/需处理|存在问题/u)).not.toBeInTheDocument();
  });

  it('distinguishes an unavailable check from a completed graph failure and supports retry', async () => {
    api.getDraftResolutionPreview.mockRejectedValue(new Error('Offline'));
    renderEditor();
    const preview = screen.getByRole('region', { name: '依赖检查' });
    expect(await within(preview).findByText('检查暂不可用')).toBeVisible();
    expect(within(preview).queryByText('存在问题')).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', { name: '重试检查' })).toBeEnabled();
  });
});
