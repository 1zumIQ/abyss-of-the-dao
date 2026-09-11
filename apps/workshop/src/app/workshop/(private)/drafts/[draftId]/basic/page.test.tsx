/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loader = vi.hoisted(() => ({ loadEditorPageBundle: vi.fn() }));
vi.mock('../../../../_lib/authoring-editor-page', () => loader);
vi.mock('@/modules/authoring/ui/editor/basic/BasicInformationForm', () => ({ BasicInformationForm: () => <section aria-label="基本信息" /> }));
vi.mock('@/modules/authoring/ui/editor/QuickCharacterWorkspace', () => ({ QuickCharacterWorkspace: ({ editable }: { editable: boolean }) => <input aria-label="角色内容" disabled={!editable} /> }));

import DraftBasicPage from './page';
import DraftEntriesPage from '../entries/page';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';

beforeEach(() => {
  vi.clearAllMocks();
});

function bundle(authoringMode: 'full' | 'single_character', frozen = false) {
  return {
    authoringMode,
    editor: { permissions: { canEdit: true }, draft: { frozen } },
    getBasic: () => ({ draftId, revision: 0, displayName: '工坊角色：小雪', version: '1.0.0', summary: '', tags: [] }),
    getEntryList: () => ({ entries: [{ entryId }] }),
    getEntry: () => ({ draftId, entryId, revision: 0, entry: { type: 'character' } }),
    assets: { draftId, revision: 0, assets: [] },
  };
}

const props = { params: Promise.resolve({ draftId }), searchParams: Promise.resolve({}) };

describe('canonical draft page authoring mode', () => {
  it('keeps ordinary drafts in the full basic editor', async () => {
    loader.loadEditorPageBundle.mockResolvedValue(bundle('full'));
    const result = await DraftBasicPage(props);
    render(result);
    expect(screen.getByRole('region', { name: '基本信息' })).toBeInTheDocument();
  });

  it.each([false, true])('reopens persisted character mode and preserves frozen=%s', async (frozen) => {
    loader.loadEditorPageBundle.mockResolvedValue(bundle('single_character', frozen));
    const result = await DraftBasicPage(props);
    render(result);
    const field = screen.getByRole('textbox', { name: '角色内容' });
    if (frozen) expect(field).toBeDisabled();
    else expect(field).toBeEnabled();
  });

  it('keeps a validation entry link in the character editor', async () => {
    loader.loadEditorPageBundle.mockResolvedValue(bundle('single_character'));
    await expect(DraftEntriesPage({
      params: props.params,
      searchParams: Promise.resolve({ entry: entryId, focus: '/content/worldbook/content', line: '2', column: '1' }),
    })).rejects.toMatchObject({ digest: expect.stringContaining(`/workshop/drafts/${draftId}/basic?entry=${entryId}`) });
  });
});
