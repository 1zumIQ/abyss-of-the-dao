/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DraftEditorProvider } from '@/modules/authoring/ui/state/draft-editor-provider';

const loadBundle = vi.hoisted(() => vi.fn());
vi.mock('@/app/workshop/_lib/authoring-editor-page', () => ({ loadEditorPageBundle: loadBundle }));

import DraftOpeningPresetsPage from './page';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const firstId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac0';
const secondId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
const packageId = `mod:pub_v1_${'a'.repeat(32)}.openings`;

function bundle(frozen = false) {
  return {
    editor: { package: { packageId }, permissions: { canEdit: true }, draft: { frozen } },
    getBasic: () => ({ version: '1.0.0', displayName: '仙缘合集' }),
    getOpeningPresets: () => ({
      draftId,
      revision: 4,
      openingPresets: {
        [firstId]: { displayName: '第一份预设', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
        [secondId]: { displayName: '第二份预设', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林白' } } },
      },
      openingPresetOrder: [firstId, secondId],
    }),
  };
}

beforeEach(() => { loadBundle.mockResolvedValue(bundle()); });

describe('Opening preset editor page', () => {
  it('opens the validated preset selection with a working authoritative-source preview', async () => {
    const page = await DraftOpeningPresetsPage({ params: Promise.resolve({ draftId }), searchParams: Promise.resolve({ preset: secondId }) });
    render(<DraftEditorProvider draftId={draftId} revision={4}>{page}</DraftEditorProvider>);
    expect(screen.getByRole('textbox', { name: '预设名称' })).toHaveValue('第二份预设');
    expect(screen.getByRole('textbox', { name: '姓名' })).toHaveValue('林白');
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText('林白')).toBeTruthy();
  });

  it('keeps frozen drafts read-only and rejects an invalid preset selector', async () => {
    loadBundle.mockResolvedValue(bundle(true));
    const page = await DraftOpeningPresetsPage({ params: Promise.resolve({ draftId }), searchParams: Promise.resolve({ preset: ['unexpected', firstId] }) });
    render(<DraftEditorProvider draftId={draftId} revision={4}>{page}</DraftEditorProvider>);
    expect(screen.getByRole('textbox', { name: '姓名' })).toHaveValue('林青');
    expect(screen.getByRole('textbox', { name: '姓名' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '新建完整开局' })).toBeDisabled();
  });

  it('returns the existing not-found behavior when the identity-scoped bundle is unavailable', async () => {
    loadBundle.mockResolvedValue(null);
    await expect(DraftOpeningPresetsPage({ params: Promise.resolve({ draftId }), searchParams: Promise.resolve({}) })).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
  });
});
