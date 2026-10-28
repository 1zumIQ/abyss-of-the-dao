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
      value: 'Enabled, but not running: this character\'s scripts are turned off in Tavern Helper',
    }]);
    expect(entryFacts(scriptEntry())).toEqual([expect.objectContaining({ summary: true })]);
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
      value: 'Local changes, including script variables and buttons, are replaced by the selected version',
    }]);
  });
});
