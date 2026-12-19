import { translate, type Locale } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import type { LocalPreviewUnifiedNodeDiffItemV1 } from '@daoyuan/previewer/view-model';

import { nodeStatusText, versionTransition } from './diff-text';

function translator(locale: Locale) {
  return (key: keyof typeof localPreviewWorkspaceMessages.en, params?: Parameters<typeof translate>[3]) => (
    translate(localPreviewWorkspaceMessages, locale, key, params)
  );
}

const versionChange: LocalPreviewUnifiedNodeDiffItemV1 = {
  nodeId: 'package:dlc:daoyuan.feature',
  kind: 'package',
  ownerId: 'dlc:daoyuan.feature',
  label: { kind: 'named', name: '功能包' },
  groupId: 'version-changed',
  beforeVersion: '1.0.0',
  afterVersion: '2.0.0',
  beforeRuntimeStatus: 'enabled',
  afterRuntimeStatus: 'disabled',
  beforeInstallationOwnership: 'manual',
  afterInstallationOwnership: 'manual',
  hardPinned: true,
  hardExcluded: false,
  provenance: 'user',
  entryGroups: [],
  status: { kind: 'version-changed' },
};

describe('adjustment words', () => {
  it('words a version change in the active locale', () => {
    expect(versionTransition(versionChange, translator('en'))).toBe('v1.0.0 → v2.0.0');
    expect(nodeStatusText(versionChange, translator('en'))).toBe('Will replace v1.0.0 with v2.0.0');
    expect(nodeStatusText(versionChange, translator('zh'))).toMatch(/从 v1.0.0 更换为 v2.0.0/u);
  });

  it('words an installation and an uninstallation, never an activation', () => {
    const added = { ...versionChange, groupId: 'added' as const, beforeVersion: null, status: { kind: 'added' as const } };
    const removed = { ...versionChange, groupId: 'removed' as const, afterVersion: null, status: { kind: 'removed' as const } };
    expect(versionTransition(added, translator('en'))).toBe('Not installed → v2.0.0');
    expect(nodeStatusText(added, translator('en'))).toBe('Installation prepared v2.0.0');
    expect(nodeStatusText(removed, translator('en'))).toBe('Will uninstall v1.0.0');
    expect(nodeStatusText(removed, translator('zh'))).toBe('将卸载 v1.0.0');
  });

  it('words the core’s runtime change without installation words', () => {
    const core = {
      ...versionChange,
      nodeId: 'core:daoyuan.core',
      kind: 'core' as const,
      ownerId: 'daoyuan.core',
      label: { kind: 'core' as const },
      groupId: 'settings-changed' as const,
      afterVersion: '1.0.0',
      afterRuntimeStatus: 'mixed' as const,
      hardPinned: false,
      provenance: null,
      status: { kind: 'runtime-changed' as const },
    };
    expect(nodeStatusText(core, translator('en'))).toBe('Runtime: Enabled → Partly enabled');
    expect(nodeStatusText(core, translator('zh'))).toMatch(/运行状态/u);
  });
});
