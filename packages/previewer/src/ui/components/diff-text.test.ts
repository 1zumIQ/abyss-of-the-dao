import { translate, type Locale } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import type { LocalPreviewUnifiedNodeDiffItemV1 } from '@daoyuan/previewer/view-model';

import { versionTransition } from './diff-text';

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
  hardPinned: true,
  hardExcluded: false,
  provenance: 'user',
  entryGroups: [],
};

describe('adjustment words', () => {
  it('words a version change', () => {
    expect(versionTransition(versionChange, translator('en'))).toBe('v1.0.0 → v2.0.0');
  });

  it.each([
    ['en', 'Not installed → v2.0.0', 'Will uninstall v1.0.0'],
    ['zh', '未安装 → v2.0.0', '将卸载 v1.0.0'],
  ] as const)('words an installation and an uninstallation, never an activation, in %s', (locale, installing, uninstalling) => {
    const added = { ...versionChange, groupId: 'added' as const, beforeVersion: null };
    const removed = { ...versionChange, groupId: 'removed' as const, afterVersion: null };
    expect(versionTransition(added, translator(locale))).toBe(installing);
    expect(versionTransition(removed, translator(locale))).toBe(uninstalling);
  });
});
