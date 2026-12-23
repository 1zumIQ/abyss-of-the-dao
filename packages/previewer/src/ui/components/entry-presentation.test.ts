import { translate } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import type { LocalPreviewInteractionEntryV1 } from '@daoyuan/previewer/view-model';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import { entryFacts, entryKindLabel } from './entry-presentation';

function scriptEntry(
  overrides: Partial<LocalPreviewInteractionEntryV1> = {},
): LocalPreviewInteractionEntryV1 {
  return {
    entryId: 'entry_018f0000-0000-7000-8000-000000000301',
    title: 'Status panel',
    kind: 'script',
    enabled: { installed: true, next: true, default: true },
    notRunning: false,
    replacesLocalContent: false,
    editable: true,
    canResetSwitchDefault: false,
    content: {
      installedStatus: 'exact',
      nextStatus: 'exact',
      changedFromInstalled: false,
      detailAvailable: true,
      canRestoreOriginal: false,
    },
    originalRestore: null,
    replacement: null,
    ...overrides,
  };
}

const chinese = (key: keyof typeof localPreviewExplorerMessages.en) => (
  translate(localPreviewExplorerMessages, 'zh', key)
);

describe('script entry presentation', () => {
  it('names the script kind in both locales', () => {
    expect(entryKindLabel('script')).toBe('Script');
    expect(entryKindLabel('script', chinese)).toBe('脚本');
  });

  it('separates an enabled script from one Helper is running', () => {
    expect(entryFacts(scriptEntry({ notRunning: true }))).toEqual([{
      label: 'Running',
      value: 'Enabled, not running: character scripts are off in Tavern Helper',
    }]);
    expect(entryFacts(scriptEntry())).toEqual([expect.objectContaining({ summary: true })]);
  });

  it('shows a pending reset but leaves live script values out of the adjusted filter', () => {
    const content = { ...scriptEntry().content, canRestoreOriginal: true };
    expect(entryFacts(scriptEntry({ content }))).toEqual([expect.objectContaining({ summary: true })]);
    expect(entryFacts(scriptEntry({
      content: { ...content, canRestoreOriginal: false, changedFromInstalled: true },
    }))).toEqual([{ label: localPreviewExplorerMessages.en.content, value: localPreviewExplorerMessages.en.content_restored }]);
  });

  it('says a version change replaces local script variables and buttons', () => {
    expect(entryFacts(scriptEntry({
      replacesLocalContent: true,
      content: {
        installedStatus: 'modified',
        nextStatus: 'modified',
        changedFromInstalled: false,
        detailAvailable: true,
        canRestoreOriginal: true,
      },
    }))).toEqual([{
      label: 'Content',
      value: 'Local changes (including script variables and buttons) will be replaced by this version',
    }]);
  });
});

describe('built-in entry content presentation', () => {
  it('names a locally edited built-in entry that the save rewrites from its expected content in both locales', () => {
    const restored = scriptEntry({
      kind: 'regex',
      content: {
        installedStatus: 'modified',
        nextStatus: 'exact',
        changedFromInstalled: true,
        detailAvailable: false,
        canRestoreOriginal: false,
      },
      replacement: {
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.pool_1' },
        status: 'merged',
        change: 'preserved',
        providerCount: 2,
        providers: [],
        pointers: [],
        conflicting: false,
        observation: 'differs',
        restorePending: true,
        canRestore: false,
      },
    });

    expect(entryFacts(restored)).toContainEqual({
      label: 'Content',
      value: 'Local content modified → Matches original',
    });
    expect(entryFacts(restored, chinese)).toContainEqual({
      label: chinese('content'),
      value: '本地内容已修改 → 与原版一致',
    });
  });
});
