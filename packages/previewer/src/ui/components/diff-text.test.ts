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
  componentReplacement: false,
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

  it('names a switch by its authored name, or by a localized fallback without the raw ID', () => {
    const authored = { ...versionChange, status: { kind: 'switch' as const, from: { kind: 'named' as const, name: 'Authored legacy pool' } } };
    const unrecognized = {
      ...versionChange,
      kind: 'component' as const,
      ownerId: 'private.current-role-pool',
      status: { kind: 'switch' as const, from: { kind: 'unrecognized' as const, subject: 'component' as const } },
    };
    expect(nodeStatusText(authored, translator('en'))).toMatch(/Switches from Authored legacy pool/u);
    expect(nodeStatusText(unrecognized, translator('en'))).toMatch(/Switches from Unrecognized card component/u);
    expect(nodeStatusText(authored, translator('zh'))).toMatch(/从 Authored legacy pool 切换/u);
    expect(nodeStatusText(unrecognized, translator('zh'))).toMatch(/从 未识别的角色卡组件 切换/u);
  });
});
